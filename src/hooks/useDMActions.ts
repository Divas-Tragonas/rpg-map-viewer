'use client';
import type { SpotifyRef } from '@/lib/spotify/api';
import { useCallback, useRef } from 'react';
import { pushUndo, stepUndo, clearHistory, snapCmd, type UndoCmd, type UndoDir } from '@/lib/undo';
import { replayStroke } from '@/lib/render/drawing';
import { getBBox, simplifyPolygon } from '@/lib/geometry';
import { detectRooms, reconcileRooms, roomMinArea } from '@/lib/rooms/detect';
import { pruneDoors } from '@/lib/rooms/doors';
import { gapClosures } from '@/lib/rooms/gaps';
import { addEnemyNumbered } from '@/lib/enemy-naming';
import { removeFromTurn } from '@/lib/turn';
import { applyDeathSave, applyHp, deathConditions, deathPhase, isDown, migrateDown, turnSkips, type DeathSaveAction } from '@/lib/rules/death-saves';
import type { DeathSaves } from '@/types';
import { nextHpHit } from '@/lib/sprites/hitfx';
import { bgFingerprint } from '@/lib/autosave';
import { DEFAULT_PARTY, DEFAULT_SPEED_FT, DEFAULT_PLAYER_SPRITE, ENEMY_IMAGES, partySprite, radiusFromFeet } from '@/constants';
import type { PartyMember } from '@/lib/characters';
import { findTemplate, type EnemyTemplate } from '@/lib/bestiary';
import type { PosMap, LibEnemy, Wall, Room, Door, Point, CamRect, Notify, Player, StrokeData, LightSource } from '@/types';
import { viewRect, clampCamToMap, mediaSize } from '@/lib/camera';
import { api } from '@/lib/api';
import type { ApiEnemy } from '@/lib/api';
import type { DMRefs } from './useDMRefs';
import { previewForPlayers } from '@/lib/spellcast';
import { defensesOf, libEnemiesForPlayers } from '@/lib/rules/damage';
import { wake } from '@/lib/render/wake';
import { reduceBgForPlayers, type BgCopy } from '@/lib/bg-reduce';
import { monsterFromApi } from '@/lib/db-enemies';
import { snapTokenCenter } from '@/lib/rules/cells';
import { reviveTileMap, sameTiles, TILE, type TileMap } from '@/lib/tilemap/model';
import { roomFloorCell } from '@/lib/tilemap/geometry';
import { effectiveCam, faces3D } from '@/lib/three/bridge';

interface Setters {
  setBgLoaded: (v: boolean) => void;
  setBgName: (v: string) => void;
  setPos: (v: PosMap | ((prev: PosMap) => PosMap)) => void;
  setZoom: (v: number | ((prev: number) => number)) => void;
  setPlayers: (v: import('@/types').Player[] | ((prev: import('@/types').Player[]) => import('@/types').Player[])) => void;
  setConditions: (v: import('@/types').ConditionsMap) => void;
  setDefeated: (v: import('@/types').DefeatedMap) => void;
  setPaintedZones: (v: import('@/types').PaintedZone[]) => void;
  /** Les piles de desfer han canviat: el «Desfer» de la barra ha de tornar a mirar què desfaria. */
  onUndoChange: () => void;
  /** Els diàlegs preparats han canviat (s'ha carregat una partida). */
  onDialogsChange?: () => void;
  setActiveSpells: (v: import('@/types').Spell[]) => void;
  setGridSize: (v: number) => void;
  setGridSnap: (v: boolean) => void;
  setGridLineWidth: (v: number) => void;
  setGridOriginX: (v: number) => void;
  setGridOriginY: (v: number) => void;
  setGridCalibrating: (v: boolean) => void;
  setTokenSizeOverride: (v: import('@/types').TokenSizeMap) => void;
  setGridVisible: (v: boolean) => void;
  setGridAutoSize: (v: boolean) => void;
  setLibEnemies: (v: LibEnemy[] | ((prev: LibEnemy[]) => LibEnemy[])) => void;
  setWalls: (v: Wall[]) => void;
  setRooms: (v: Room[]) => void;
  setDoors: (v: Door[]) => void;
  setLights: (v: import('@/types').LightSource[]) => void;
  setTurn: (v: import('@/types').TurnState) => void;
  /** Publica un avís a la pantalla (errors de càrrega i coses que abans només anaven a la consola). */
  notify: Notify;
}

/** Tot el que és d'un token, per desfer-ne qualsevol canvi (també eliminar-lo). */
interface TokSnap {
  key: string;
  pl?: Player; plIdx: number;
  en?: LibEnemy; enIdx: number;
  pos?: Point; cond?: string[]; def?: boolean; size?: number; group?: string;
  /** Lloc a la cua d'iniciativa (−1 si no hi era) i l'element tal com hi era. */
  turnIdx: number; turnEl?: number | string;
}

/** Geometria del mapa per referència (veure `_captureGeo`). */
interface GeoSnap { walls: Wall[]; rooms: Room[]; doors: Door[]; lights: LightSource[]; tileMap: TileMap | null }

/**
 * Traços de ploma que es conserven com a objectes. A diferència de l'historial de mapa,
 * aquests SÍ que pesen: viatgen sencers dins de cada STRUCT (late join, reconnexió de la
 * tablet) i de cada UNDO_DRAW, i entren a cada desat automàtic. Sense límit, una sessió
 * llarga de dibuix els feia créixer indefinidament i degradava les tres coses alhora.
 * Els que passen del límit es rasteritzen a `strokeBaseRef` i surten de la llista.
 */
const STROKE_HISTORY_MAX = 120;

/**
 * Límits del fitxer de fons. El fons es guarda sencer a memòria, es passa per base64 a cada
 * desat .json i s'envia pel WebSocket sense control de flux: sense sostre, un vídeo de mig
 * giga tomba la pestanya i satura la sincronització sense dir-ne res a ningú.
 */
const MAX_BG_BYTES  = 256 * 1024 * 1024;
const WARN_BG_BYTES = 40 * 1024 * 1024;

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(0)} MB`;

export function useDMActions(R: DMRefs, S: Setters) {
  const {
    bcRef, wsRef, rPos, rZoom, rPanOffset, rPlayers, rLibEnemies, rConditions, rDefeated,
    rPaintedZones, rGridVisible, rGridSize, rGridSnap, rGridAutoSize, rTokenSizeOverride,
    rGridLineWidth, rGridOriginX, rGridOriginY, rEnemyHighlight, rHighlightLocked, rActiveSpells, dmLocalPan, dmLocalZoom, rDmCam,
    stageRef, canvasRef, mediaRef, bgBufferRef, rMapSize, drawCanvasRef, strokeHistoryRef,
    strokeBaseRef, strokeBaseVerRef,
    rMeasure, rPointerPos, rWalls, rRooms, rDoors, rLights, rDoorPlacement, rDoorPreview,
    rWallPenLast, rWallChain, rWallCursor, rTurn, rSpellPreview,
  } = R;

  /** Còpia reduïda del fons per a les pantalles de jugador (`lib/bg-reduce.ts`); `src` és el
   *  fitxer original de què surt, per saber si encara val. */
  const bgPlayerRef = useRef<(BgCopy & { src: ArrayBuffer }) | null>(null);
  /** El que s'envia als jugadors: la còpia reduïda si és la del fons d'ara, o l'original. */
  const _playerBg = (): BgCopy | null => {
    const bg = bgBufferRef.current;
    if (!bg) return null;
    const cp = bgPlayerRef.current;
    return cp && cp.src === bg.buffer ? cp : bg;
  };
  /** Mida real del fons del DM (coordenades de mapa), per al `bgSize` del STRUCT. */
  const _bgSize = () => {
    const m = mediaRef.current as (HTMLImageElement & HTMLVideoElement) | null;
    if (!m || !(m.naturalWidth || m.videoWidth)) return null;
    const { mw, mh } = mediaSize(m);
    return { width: mw, height: mh };
  };
  /** Imatge de cada enemic que les pantalles de jugador ja tenen (veure `_leanEnemies`). */
  const sentEnemyImgRef = useRef(new Map<number | string, string | null>());
  /**
   * Enemics per a un STATE, sense la `imageData` (base64) dels que el jugador ja té: cada
   * canvi de vida reenviava la llista sencera amb TOTES les imatges. El jugador conserva la
   * que tenia quan el camp no ve (`_keepEnemyImages` a `PlayerView`); el STRUCT les porta totes.
   */
  const _leanEnemies = (list: LibEnemy[]): LibEnemy[] => {
    const known = sentEnemyImgRef.current, next = new Map<number | string, string | null>();
    const out = list.map(e => {
      next.set(e.id, e.imageData ?? null);
      if (!e.imageData || known.get(e.id) !== e.imageData) return e;
      const { imageData: _img, ...rest } = e; void _img;
      return rest as LibEnemy;
    });
    sentEnemyImgRef.current = next;
    return out;
  };

  /** Object URL del fons actual, per poder-lo revocar quan se'n carrega un altre. */
  const bgUrlRef = useRef<string | null>(null);

  // ── Base de traços "cuits" ────────────────────────────────────────────────
  // El dibuix es reconstrueix sempre com a BASE + HISTORIAL. Quan l'historial passa de
  // STROKE_HISTORY_MAX, els traços més antics es pinten a la base i surten de la llista:
  // el resultat a la pantalla és idèntic, però ni l'historial ni els missatges que el
  // porten (STRUCT, UNDO_DRAW) ni el desat automàtic creixen sense fre.
  const strokeBaseUrlRef = useRef<{ ver: number; url: string | null }>({ ver: -1, url: null });
  /** Últim `strokeBaseVerRef` que ha rebut el jugador: per no reenviar la imatge si no ha canviat. */
  const sentBaseVerRef = useRef(-1);

  /** Base actual com a dataURL (null si encara no s'hi ha cuit cap traç). Cachejada per versió. */
  const _strokeBaseline = useCallback((): string | null => {
    const base = strokeBaseRef.current;
    if (!base || strokeBaseVerRef.current === 0) return null;
    const cache = strokeBaseUrlRef.current;
    if (cache.ver === strokeBaseVerRef.current) return cache.url;
    let url: string | null = null;
    try { url = base.toDataURL('image/png'); } catch { url = null; }
    strokeBaseUrlRef.current = { ver: strokeBaseVerRef.current, url };
    return url;
  }, []);

  /**
   * Treu de l'historial els traços que passen del límit i els rasteritza a la base.
   * Es crida just després d'afegir-n'hi un (`useMouseHandlers`) i en carregar una partida.
   */
  const _capStrokeHistory = useCallback(() => {
    const hist = strokeHistoryRef.current;
    if (hist.length <= STROKE_HISTORY_MAX) return;
    const oc = drawCanvasRef.current;
    // Sense canvas no es pot rasteritzar res: escapçar aquí perdria els traços de debò.
    // Es deixa l'historial com està i ja es caparà al proper traç (el canvas existeix
    // sempre que hi hagi mapa carregat, que és l'únic moment en què es pot dibuixar).
    if (!oc) return;
    let base = strokeBaseRef.current;
    if (!base || base.width !== oc.width || base.height !== oc.height) {
      const grown = document.createElement('canvas');
      grown.width = oc.width; grown.height = oc.height;
      // Canvi de mida del mapa: el que ja hi havia cuit es reescala a la mida nova en lloc
      // de perdre's (si no, el dibuix antic desapareixeria en carregar un mapa d'una altra mida).
      if (base && base.width > 1 && base.height > 1) {
        grown.getContext('2d')?.drawImage(base, 0, 0, grown.width, grown.height);
      }
      base = grown; strokeBaseRef.current = grown;
    }
    const bctx = base.getContext('2d');
    if (!bctx) return;
    for (const stroke of hist.splice(0, hist.length - STROKE_HISTORY_MAX)) replayStroke(bctx, stroke);
    strokeBaseVerRef.current++;
  }, []);

  /** Repinta el canvas de dibuix des de zero: base + historial. */
  const _repaintDrawCanvas = useCallback(() => {
    const oc = drawCanvasRef.current; if (!oc) return;
    const ctx2 = oc.getContext('2d'); if (!ctx2) return;
    ctx2.clearRect(0, 0, oc.width, oc.height);
    const base = strokeBaseRef.current;
    if (base && strokeBaseVerRef.current > 0) ctx2.drawImage(base, 0, 0, oc.width, oc.height);
    for (const stroke of strokeHistoryRef.current) replayStroke(ctx2, stroke);
  }, []);

  // Camps pesats del STATE (arrays grans i imatges base64: MBs si hi ha retrats custom).
  // Cada mutació d'aquests valors crea un objecte/array nou, així que la identitat de la
  // referència és un detector de canvis fiable: només s'inclouen al missatge quan han
  // canviat des de l'últim enviament. El jugador ja tracta tots aquests camps com a
  // opcionals (`if (msg.X)`), i el STRUCT inicial sempre porta l'estat complet.
  const lastSentHeavyRef = useRef<Record<string, unknown>>({});
  const _syncHeavySent = useCallback(() => {
    lastSentHeavyRef.current = {
      players: rPlayers.current, conditions: rConditions.current, defeated: rDefeated.current,
      paintedZones: rPaintedZones.current, tokenSizeOverride: rTokenSizeOverride.current,
      libEnemies: rLibEnemies.current,
      rooms: rRooms.current, walls: rWalls.current, doors: rDoors.current, lights: rLights.current, difficult: R.rDifficult.current,
      activeSpells: rActiveSpells.current, tileLive: R.rTileLive.current,
      sheet: R.rSheetShow.current,
      // Mode 3D: escenari obert (pesat: només quan canvia, sempre un objecte nou).
      scene3d: R.rScene3d.current,
    };
  }, []);

  // Enquadrament compartit en coords de mapa, calculat AL MOMENT D'ENVIAR.
  // ⚠️ No llegir `rDmCam` directament al missatge: el tick l'escriu un cop per frame i les
  // interaccions (roda del ratolí, pan) broadcastegen de forma síncrona DINS del seu propi
  // handler, així que s'enviava l'enquadrament del frame ANTERIOR. Com que després d'una
  // roda de zoom no arriba cap altre missatge, el jugador es quedava un pas de zoom enrere
  // per sempre (mesurat: ~12% de diferència d'enquadrament).
  const _currentCam = useCallback((): CamRect | undefined => {
    const c = canvasRef.current;
    const W = c?.clientWidth ?? 0, H = c?.clientHeight ?? 0;
    if (!W || !H) return rDmCam.current ?? undefined;
    const { mw, mh } = mediaSize(mediaRef.current);
    const cam = clampCamToMap(viewRect(W, H, mw, mh, rZoom.current, rPanOffset.current), mw, mh);
    rDmCam.current = cam;
    return cam;
  }, []);

  // Diàleg en curs amb l'`age` d'ara: una pantalla que l'agafa a mitja línia continua
  // l'efecte d'escriure des d'on va, no des del començament.
  const _dialogNow = () => {
    const d = R.rDialog.current;
    return d ? { ...d, age: Math.round(performance.now() - R.rDialogT0.current) } : null;
  };

  const _broadcastState = useCallback((extra: Record<string, unknown> = {}) => {
    // Tota mutació d'estat del DM passa per aquí, o sigui que és el lloc natural per
    // marcar que hi ha canvis sense desar (`useAutosave` no escriu res si això és false).
    R.rAutosaveDirty.current = true;
    // …i que el que es pinta pot haver canviat: el bucle torna al ritme ple (`lib/render/wake.ts`).
    wake();
    const _isDMPrev = dmLocalPan.current.x !== 0 || dmLocalPan.current.y !== 0 || dmLocalZoom.current !== 1;
    const msg: Record<string, unknown> = {
      type: 'STATE',
      pos: rPos.current, zoom: rZoom.current,
      panOffset: rPanOffset.current,
      // Enquadrament en coords de mapa: és el que mana al jugador. `zoom`/`panOffset`
      // (píxels de la pantalla del DM) es mantenen només per compatibilitat.
      cam: _currentCam(),
      gridVisible: rGridVisible.current, gridSize: rGridSize.current,
      gridSnap: rGridSnap.current,
      gridOriginX: rGridOriginX.current, gridOriginY: rGridOriginY.current,
      gridLineWidth: rGridLineWidth.current, enemyHighlight: rEnemyHighlight.current,
      highlightLocked: rHighlightLocked.current,
      dmPreviewActive: _isDMPrev,
      dmPreviewZoom: rZoom.current * dmLocalZoom.current,
      dmPreviewPan: { x: rPanOffset.current.x + dmLocalPan.current.x, y: rPanOffset.current.y + dmLocalPan.current.y },
      // La regla de mesura es reconcilia a cada STATE (tiny): recupera un MEASURE de
      // neteja perdut perquè no quedi una distància obsoleta a la pantalla del jugador.
      measure: rMeasure.current,
      // Estat per torns (petit): s'envia sempre perquè el jugador limiti el moviment
      // del token actiu segons el saldo restant.
      turn: rTurn.current,
      // Màgia que s'està apuntant: el tick (`useRafLoop`) envia un STATE quan canvia. Va
      // dins del STATE (que el servidor reenvia opac) i no en un missatge propi: així no
      // cal que la API conegui cap tipus nou.
      spellPreview: previewForPlayers(rSpellPreview.current),
      // Estil de l'app (Clàssic / Píxel): lleuger, s'envia sempre.
      appStyle: R.rAppStyle.current,
      // Mode 3D: gir i inclinació de la càmera (lleuger, sempre).
      cam3d: effectiveCam(),
      // Mode 3D: cap on mira cada model quiet (lleuger, sempre; el tick envia un STATE quan canvia).
      face3d: faces3D() ?? undefined,
      // Mode Fòsfor de les pantalles de jugador: lleuger, s'envia sempre.
      phosphor: R.rPhosphor.current,
      // Mode tauler de les figuretes físiques (lleuger, sempre).
      board: R.rBoard.current,
      // Figuretes amb un moviment rebutjat: la pantalla de figures hi pinta «Torna-la aquí».
      figBack: Object.keys(R.rPhysPending.current),
      // Diàleg en curs (lleuger, sempre): així qui es connecta o reconnecta a mitja
      // conversa veu la línia d'ara mateix. Veure `useDialog`.
      dialog: _dialogNow(),
    };
    const heavy: Record<string, unknown> = {
      players: rPlayers.current, conditions: rConditions.current, defeated: rDefeated.current,
      paintedZones: rPaintedZones.current, tokenSizeOverride: rTokenSizeOverride.current,
      libEnemies: rLibEnemies.current,
      rooms: rRooms.current, walls: rWalls.current, doors: rDoors.current, lights: rLights.current, difficult: R.rDifficult.current,
      activeSpells: rActiveSpells.current, tileLive: R.rTileLive.current,
      sheet: R.rSheetShow.current,
      // Escenari 3D (id i tall de sostre): pesant, només quan canvia l'objecte.
      scene3d: R.rScene3d.current,
    };
    for (const k of Object.keys(heavy)) {
      if (lastSentHeavyRef.current[k] !== heavy[k]) { msg[k] = heavy[k]; lastSentHeavyRef.current[k] = heavy[k]; }
    }
    Object.assign(msg, extra);
    if (Array.isArray(msg.libEnemies)) msg.libEnemies = _leanEnemies(libEnemiesForPlayers(msg.libEnemies as LibEnemy[]));
    bcRef.current?.postMessage(msg);
    wsRef.current?.send(JSON.stringify(msg));
  }, []);

  const _sendStructState = useCallback(() => {
    const structMsg = {
      type: 'STRUCT',
      pos: rPos.current, zoom: rZoom.current,
      players: rPlayers.current, mapSize: rMapSize.current,
      conditions: rConditions.current, defeated: rDefeated.current,
      paintedZones: rPaintedZones.current, panOffset: rPanOffset.current,
      cam: _currentCam(),
      gridVisible: rGridVisible.current, gridSize: rGridSize.current,
      gridSnap: rGridSnap.current,
      gridOriginX: rGridOriginX.current, gridOriginY: rGridOriginY.current,
      gridLineWidth: rGridLineWidth.current, enemyHighlight: rEnemyHighlight.current,
      highlightLocked: rHighlightLocked.current,
      tokenSizeOverride: rTokenSizeOverride.current,
      libEnemies: libEnemiesForPlayers(rLibEnemies.current),
      rooms: rRooms.current,
      walls: rWalls.current,
      doors: rDoors.current,
      lights: rLights.current,
      difficult: R.rDifficult.current,
      activeSpells: rActiveSpells.current,
      measure: rMeasure.current,
      pointerPos: rPointerPos.current,
      turn: rTurn.current,
      spellPreview: previewForPlayers(rSpellPreview.current),
      appStyle: R.rAppStyle.current,
      cam3d: effectiveCam(),
      face3d: faces3D() ?? undefined,
      scene3d: R.rScene3d.current,
      phosphor: R.rPhosphor.current,
      board: R.rBoard.current,
      figBack: Object.keys(R.rPhysPending.current),
      tileLive: R.rTileLive.current,
      dialog: _dialogNow(),
      sheet: R.rSheetShow.current,
      // Dibuix a ploma: perquè el jugador reconstrueixi el drawCanvas en connectar-se (late
      // join) o en carregar una partida (els STROKE són incrementals i un jugador que no hi
      // era quan es van dibuixar no els tenia). Els traços vells van rasteritzats a la base.
      strokeHistory: strokeHistoryRef.current,
      strokeBaseline: _strokeBaseline(),
      // Mida real del fons (coordenades de mapa): el jugador pot tenir-ne una còpia reduïda.
      bgSize: _bgSize(),
    };
    sentBaseVerRef.current = strokeBaseVerRef.current;
    // El STRUCT porta totes les imatges dels enemics: a partir d'ara el STATE les pot ometre.
    sentEnemyImgRef.current = new Map(rLibEnemies.current.map(e => [e.id, e.imageData ?? null]));
    bcRef.current?.postMessage(structMsg);
    wsRef.current?.send(JSON.stringify(structMsg));
    // El STRUCT ja porta l'estat complet: sincronitza el detector de canvis del STATE.
    _syncHeavySent();
  }, [_syncHeavySent, _strokeBaseline]);

  const _sendFullState = useCallback(() => {
    const bg = _playerBg();
    if (bg) {
      bcRef.current?.postMessage({ type: 'BG', buffer: bg.buffer, mimeType: bg.mimeType });
      wsRef.current?.send(JSON.stringify({ type: 'BG_META', mimeType: bg.mimeType, withFade: false }));
      wsRef.current?.sendBinary(bg.buffer);
    }
    _sendStructState();
  }, [_sendStructState]);

  // ── Mida del mapa ───────────────────────────────────────────────────────────
  // El render loop (DM i jugador) no pinta res fins que sap la mida del mapa de fons.
  // S'aplica quan el mèdia és llest (`load`/`loadedmetadata` de `loadBg`) i s'envia al
  // jugador al STRUCT perquè surti també del seu «encara no hi ha mapa».
  const _applyMapSize = useCallback(() => {
    const m = mediaRef.current; if (!m) return;
    const w = m.tagName === 'VIDEO' ? (m as HTMLVideoElement).videoWidth : (m as HTMLImageElement).naturalWidth;
    const h = m.tagName === 'VIDEO' ? (m as HTMLVideoElement).videoHeight : (m as HTMLImageElement).naturalHeight;
    if (w > 1 && h > 1) {
      const info = { width: w, height: h };
      rMapSize.current = info;
    }
    _sendStructState();
  }, [_sendStructState]);

  // ── Desfer / refer únic (veure `lib/undo.ts`) ───────────────────────────────
  // Totes les accions desfeibles apilen aquí una ordre. Cada ordre guarda només el que toca
  // (uns tokens, una porta, la geometria del mapa…) i el desfer/refer passa per les mateixes
  // vies que l'acció (`_broadcastState`, `UNDO_DRAW`): el jugador rep l'estat resultant.
  const _record = useCallback((cmd: UndoCmd) => { pushUndo(R.rUndo.current, cmd); S.onUndoChange(); }, []);

  /** Gest en curs (arrossegar): l'ordre es crea en prémer i s'apila en deixar anar si ha canviat res. */
  const beginUndoGesture = useCallback((cmd: UndoCmd, changed: () => boolean) => {
    R.rUndoGesture.current = { cmd, changed };
  }, []);
  const endUndoGesture = useCallback(() => {
    const g = R.rUndoGesture.current; R.rUndoGesture.current = null;
    if (g && g.changed()) _record(g.cmd);
  }, [_record]);

  // Tokens: tot el que és d'un token (fitxa, posició, estats, derrotat, mida, grup i lloc a la
  // cua d'iniciativa). Serveix per a moure, PV, estats, mida i també per eliminar-lo.
  const _snapTokens = useCallback((keys: string[]): TokSnap[] => keys.map(key => {
    const plIdx = key.startsWith('pl_') ? rPlayers.current.findIndex(p => `pl_${p.id}` === key) : -1;
    const enIdx = key.startsWith('lib_') ? rLibEnemies.current.findIndex(e => `lib_${e.id}` === key) : -1;
    const t = rTurn.current;
    const turnIdx = t.order.findIndex(o => String(o) === key);
    return {
      key, plIdx, enIdx,
      pl: plIdx >= 0 ? rPlayers.current[plIdx] : undefined,
      en: enIdx >= 0 ? rLibEnemies.current[enIdx] : undefined,
      pos: rPos.current[key], cond: rConditions.current[key], def: rDefeated.current[key],
      size: rTokenSizeOverride.current[key], group: R.rTokenGroups.current.get(key),
      turnIdx, turnEl: turnIdx >= 0 ? t.order[turnIdx] : undefined,
    };
  }), []);

  const _restoreTokens = useCallback((snaps: TokSnap[]) => {
    let players = rPlayers.current, enemies = rLibEnemies.current, pos = rPos.current;
    let cond = rConditions.current, def = rDefeated.current, size = rTokenSizeOverride.current, turn = rTurn.current;
    const put = <T,>(obj: Record<string, T>, k: string, v: T | undefined): Record<string, T> => {
      if (obj[k] === v) return obj;
      const n = { ...obj }; if (v === undefined) delete n[k]; else n[k] = v; return n;
    };
    const putIn = <T extends { id: number }>(list: T[], pre: string, k: string, v: T | undefined, at: number): T[] => {
      const i = list.findIndex(x => `${pre}${x.id}` === k);
      if (v) {
        if (i >= 0) { if (list[i] === v) return list; const n = list.slice(); n[i] = v; return n; }
        const n = list.slice(); n.splice(Math.max(0, Math.min(at, n.length)), 0, v); return n;
      }
      return i >= 0 ? list.filter((_, j) => j !== i) : list;
    };
    for (const s of snaps) {
      const k = s.key;
      const wasThere = rPlayers.current.some(p => `pl_${p.id}` === k) || rLibEnemies.current.some(e => `lib_${e.id}` === k);
      if (k.startsWith('pl_')) players = putIn(players, 'pl_', k, s.pl, s.plIdx);
      else if (k.startsWith('lib_')) enemies = putIn(enemies, 'lib_', k, s.en, s.enIdx);
      pos = put(pos, k, s.pos); cond = put(cond, k, s.cond); def = put(def, k, s.def); size = put(size, k, s.size);
      if (s.group === undefined) R.rTokenGroups.current.delete(k); else R.rTokenGroups.current.set(k, s.group);
      delete R.rMovePath.current[k];  // desfer és instantani: res d'animació de camí pendent
      const exists = !!(s.pl || s.en);
      if (wasThere && !exists) {
        // Torna a desaparèixer (refer d'un «eliminar»): la mateixa neteja que en eliminar-lo.
        const nt = removeFromTurn(turn, k, players, turnSkips(def, players)); if (nt) turn = nt;
        if (R.rSelectedToken.current === k) R.rSelectedToken.current = null;
        R.rMultiSelected.current.delete(k);
      } else if (!wasThere && exists && turn.active && s.turnEl !== undefined && !turn.order.some(o => String(o) === k)) {
        // Torna a aparèixer (desfer un «eliminar»): recupera el seu lloc a la cua d'iniciativa.
        const order = turn.order.slice(); const at = Math.min(s.turnIdx, order.length);
        order.splice(at, 0, s.turnEl);
        turn = { ...turn, order, turnIndex: at <= turn.turnIndex && order.length > 1 ? turn.turnIndex + 1 : turn.turnIndex };
      }
    }
    if (players !== rPlayers.current) { rPlayers.current = players; S.setPlayers(players); }
    if (enemies !== rLibEnemies.current) { rLibEnemies.current = enemies; S.setLibEnemies(enemies); }
    if (pos !== rPos.current) { rPos.current = pos; S.setPos(pos); }
    if (cond !== rConditions.current) { rConditions.current = cond; S.setConditions(cond); }
    if (def !== rDefeated.current) { rDefeated.current = def; S.setDefeated(def); }
    if (size !== rTokenSizeOverride.current) { rTokenSizeOverride.current = size; S.setTokenSizeOverride(size); }
    if (turn !== rTurn.current) { rTurn.current = turn; S.setTurn(turn); }
  }, []);

  /** Nom d'un token per a l'etiqueta del desfer («moure Liriandor»). */
  const _tokName = useCallback((key: string): string =>
    rPlayers.current.find(p => `pl_${p.id}` === key)?.name
    ?? rLibEnemies.current.find(e => `lib_${e.id}` === key)?.name ?? 'un token', []);

  /** Ordre sobre uns tokens (crear-la ABANS del canvi). */
  const tokensCmd = useCallback((label: string, keys: string[], opts: { mergeKey?: string; alive?: (d: UndoDir) => boolean } = {}) =>
    snapCmd(label, () => _snapTokens(keys), s => { _restoreTokens(s); _broadcastState({}); }, opts),
  [_snapTokens, _restoreTokens, _broadcastState]);
  const _recordTokens = useCallback((label: string, keys: string[], mergeKey?: string) =>
    _record(tokensCmd(label, keys, { mergeKey })), [_record, tokensCmd]);

  /** Arrossegar tokens el DM: un gest = una entrada (també en grup). */
  const beginTokenDrag = useCallback((keys: string[]) => {
    const before = keys.map(k => rPos.current[k]);
    const label = keys.length > 1 ? `moure ${keys.length} tokens` : `moure ${_tokName(keys[0])}`;
    beginUndoGesture(tokensCmd(label, keys), () => keys.some((k, i) => rPos.current[k] !== before[i]));
  }, [beginUndoGesture, tokensCmd, _tokName]);

  // Geometria del mapa: parets, sales, portes, llums i mapa de caselles, per referència (tota
  // mutació crea arrays nous: desar-les no costa cap còpia).
  const _captureGeo = useCallback((): GeoSnap => ({
    walls: rWalls.current, rooms: rRooms.current, doors: rDoors.current, lights: rLights.current, tileMap: R.rTileMap.current,
  }), []);
  const _restoreGeo = useCallback((g: GeoSnap) => {
    // Els estats de JOC (sala fosca/revelada, porta oberta) no són de la geometria: tenen les
    // seves pròpies ordres. Es conserven els actuals per id; si no, desfer una paret tornaria
    // a amagar una sala que el DM ha revelat després.
    const curR = new Map(rRooms.current.map(r => [r.id, r]));
    const rooms = g.rooms.map(r => { const c = curR.get(r.id); return c && (c.dark !== r.dark || c.revealed !== r.revealed) ? { ...r, dark: c.dark, revealed: c.revealed } : r; });
    const curD = new Map(rDoors.current.map(d => [d.id, d]));
    const doors = g.doors.map(d => { const c = curD.get(d.id); return c && c.open !== d.open ? { ...d, open: c.open } : d; });
    rWalls.current = g.walls; S.setWalls(g.walls);
    rRooms.current = rooms; S.setRooms(rooms);
    rDoors.current = doors; S.setDoors(doors);
    rLights.current = g.lights; S.setLights(g.lights);
    if (g.tileMap !== R.rTileMap.current) {
      const cur = R.rTileMap.current;
      R.rTileMap.current = g.tileMap;
      // Només han canviat les sales eliminades (eliminar sala): sense tornar a cuinar ni enviar el fons.
      if (g.tileMap && cur && sameTiles(g.tileMap, cur)) R.rTileRegen.current();
      else R.rTileRestore.current();
    }
    _broadcastState({});
  }, [_broadcastState]);
  const mapCmd = useCallback((label: string, mergeKey?: string) => snapCmd(label, _captureGeo, _restoreGeo, { mergeKey }), [_captureGeo, _restoreGeo]);
  /** Desa la geometria a la pila ABANS d'un canvi del mapa (parets, sales, portes, llums, caselles). */
  const _pushMapEdit = useCallback((label: string, mergeKey?: string) => _record(mapCmd(label, mergeKey)), [_record, mapCmd]);
  /** Arrossegar una llum: s'apila en deixar anar, si s'ha mogut. */
  const beginMapGesture = useCallback((label: string) => {
    const before = _captureGeo();
    beginUndoGesture(mapCmd(label), () => rLights.current !== before.lights || rWalls.current !== before.walls);
  }, [beginUndoGesture, mapCmd, _captureGeo]);
  /** Pintar terreny difícil (arrossegar): s'apila en deixar anar, si s'ha pintat res. */
  const beginTerrainGesture = useCallback(() => {
    const before = R.rDifficult.current;
    beginUndoGesture(snapCmd('terreny difícil', () => R.rDifficult.current, v => { R.rDifficult.current = v; _broadcastState({}); }),
      () => R.rDifficult.current !== before);
  }, [beginUndoGesture, _broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Estats de joc d'una sala o d'una porta, per id.
  const _recordRoomFlags = useCallback((label: string, id: string) => _record(snapCmd(label,
    () => { const r = rRooms.current.find(x => x.id === id); return r ? { dark: r.dark, revealed: r.revealed } : null; },
    s => {
      if (!s) return;
      const nr = rRooms.current.map(r => r.id === id ? { ...r, dark: s.dark, revealed: s.revealed } : r);
      rRooms.current = nr; S.setRooms(nr); _broadcastState({});
    },
    { alive: () => rRooms.current.some(r => r.id === id) })), [_record, _broadcastState]);
  const _recordDoorOpen = useCallback((label: string, id: string) => _record(snapCmd(label,
    () => rDoors.current.find(d => d.id === id)?.open !== false,
    open => {
      const nd = rDoors.current.map(d => d.id === id ? { ...d, open } : d);
      rDoors.current = nd; S.setDoors(nd); _broadcastState({});
    },
    { alive: () => rDoors.current.some(d => d.id === id) })), [_record, _broadcastState]);

  // Zones màgiques pintades.
  const zonesCmd = useCallback((label: string) => snapCmd(label, () => rPaintedZones.current, z => {
    rPaintedZones.current = z; S.setPaintedZones(z); _broadcastState({});
  }), [_broadcastState]);
  const beginZoneDrag = useCallback(() => {
    const before = rPaintedZones.current;
    beginUndoGesture(zonesCmd('moure zona màgica'), () => rPaintedZones.current !== before);
  }, [beginUndoGesture, zonesCmd]);

  // Traços de dibuix: l'historial viatja sencer al jugador (`UNDO_DRAW`), tant per desfer com
  // per refer. Un traç que s'ha cuit a la base ja no es pot treure (caduca), com abans.
  const drawEpochRef = useRef(0);
  const _sendDrawHistory = useCallback(() => {
    // La base només canvia quan es dibuixa, mai en desfer: durant una tanda de desfers
    // s'envia una sola vegada i prou (és una imatge de la mida del mapa).
    const baseline = strokeBaseVerRef.current !== sentBaseVerRef.current ? _strokeBaseline() : undefined;
    if (baseline !== undefined) sentBaseVerRef.current = strokeBaseVerRef.current;
    const msg = { type: 'UNDO_DRAW' as const, strokeHistory: [...strokeHistoryRef.current], ...(baseline !== undefined ? { strokeBaseline: baseline } : {}) };
    bcRef.current?.postMessage(msg);
    wsRef.current?.send(JSON.stringify(msg));
    R.rAutosaveDirty.current = true;
  }, [_strokeBaseline]);
  /** Afegeix un traç acabat de dibuixar a l'historial i a la pila de desfer. */
  const commitStroke = useCallback((stroke: StrokeData) => {
    strokeHistoryRef.current.push(stroke);
    // Els traços que passen del límit es rasteritzen i surten de la llista: el dibuix es veu
    // igual, però l'historial deixa de créixer sense fre.
    _capStrokeHistory();
    const epoch = drawEpochRef.current, baseVer = strokeBaseVerRef.current;
    const hist = () => strokeHistoryRef.current;
    _record({
      label: 'traç de dibuix', at: Date.now(),
      alive: dir => drawEpochRef.current === epoch && strokeBaseVerRef.current === baseVer
        && (dir === 'undo' ? hist()[hist().length - 1] === stroke : !hist().includes(stroke)),
      undo() { hist().pop(); _repaintDrawCanvas(); _sendDrawHistory(); },
      redo() { hist().push(stroke); _repaintDrawCanvas(); _sendDrawHistory(); },
    });
  }, [_record, _capStrokeHistory, _repaintDrawCanvas, _sendDrawHistory]);

  /** Res a mig fer té sentit després de desfer o refer (cadena de parets, porta a mig col·locar). */
  const _dropInProgress = useCallback(() => {
    rWallPenLast.current = null; rWallChain.current = []; rWallCursor.current = null;
    rDoorPlacement.current = null; rDoorPreview.current = null;
    R.rUndoGesture.current = null;
  }, []);
  const undo = useCallback(() => { _dropInProgress(); stepUndo(R.rUndo.current, 'undo'); S.onUndoChange(); }, [_dropInProgress]);
  const redo = useCallback(() => { _dropInProgress(); stepUndo(R.rUndo.current, 'redo'); S.onUndoChange(); }, [_dropInProgress]);
  /** Carregar una partida o canviar d'escena: la pila d'abans ja no té sentit. */
  const resetUndo = useCallback(() => { clearHistory(R.rUndo.current); drawEpochRef.current++; S.onUndoChange(); }, []);

  const loadBg = useCallback(async (file: File) => {
    if (!file) return;
    // Un tipus buit es tracta com a imatge: les partides desades des de versions antigues
    // porten el fons amb el MIME que tingués el fitxer original, que a vegades no n'és cap.
    const mime = file.type || 'image/png';
    const isVid = mime.startsWith('video/');
    if (!isVid && !mime.startsWith('image/')) {
      S.notify(`«${file.name}» no és una imatge ni un vídeo (${file.type || 'tipus desconegut'}).`);
      return;
    }
    if (file.size > MAX_BG_BYTES) {
      S.notify(`«${file.name}» fa ${mb(file.size)} i el màxim són ${mb(MAX_BG_BYTES)}. Redueix-ne la mida o la durada.`);
      return;
    }
    // Un fons nou deixa enrere l'escenari 3D (`openScene3D` el torna a posar després de carregar la cenital).
    R.rScene3d.current = null;
    if (file.size > WARN_BG_BYTES) {
      S.notify(`El fons fa ${mb(file.size)}: les altres pantalles poden trigar a rebre'l.`, 'warn');
    }
    const buf = await file.arrayBuffer();
    bgBufferRef.current = { buffer: buf, mimeType: mime };
    const stage = stageRef.current; if (!stage) return;
    if (mediaRef.current) { mediaRef.current.remove(); (mediaRef as React.MutableRefObject<HTMLImageElement | HTMLVideoElement | null>).current = null; }
    // L'URL del fons anterior s'ha de revocar a mà: si no, cada canvi de mapa deixa penjada
    // a memòria la imatge o el vídeo sencers (mateix patró que `PlayerView` i `/expositor`).
    if (bgUrlRef.current) URL.revokeObjectURL(bgUrlRef.current);
    const blob = new Blob([buf], { type: mime });
    const url = URL.createObjectURL(blob);
    bgUrlRef.current = url;
    const el = document.createElement(isVid ? 'video' : 'img') as HTMLImageElement | HTMLVideoElement;
    el.style.cssText = 'position:absolute;pointer-events:none;display:block;top:0;left:0;';
    if (isVid) { (el as HTMLVideoElement).autoplay = true; (el as HTMLVideoElement).loop = true; (el as HTMLVideoElement).muted = true; (el as HTMLVideoElement).playsInline = true; }
    (el as HTMLImageElement).src = url;
    stage.appendChild(el);
    (mediaRef as React.MutableRefObject<HTMLImageElement | HTMLVideoElement | null>).current = el;
    // Resize draw canvas to match BG dimensions i anota la mida del mapa
    const onMediaReady = () => {
      const oc = drawCanvasRef.current;
      const w = isVid ? (el as HTMLVideoElement).videoWidth : (el as HTMLImageElement).naturalWidth;
      const h = isVid ? (el as HTMLVideoElement).videoHeight : (el as HTMLImageElement).naturalHeight;
      if (oc && w > 1 && h > 1 && (oc.width !== w || oc.height !== h)) { oc.width = w; oc.height = h; }
      // Un fons més nou ja l'ha substituït: aquest `load` és obsolet.
      if (mediaRef.current !== el) return;
      _applyMapSize();
    };
    // Fitxer corrupte o còdec no suportat: sense això, l'event `load` no arriba mai, però
    // `setBgLoaded(true)` ja s'ha executat — l'app deia que hi havia mapa, la pantalla es
    // quedava negra i no hi havia cap pista de què havia passat.
    const onMediaError = () => {
      if (mediaRef.current !== el) return;
      el.remove();
      (mediaRef as React.MutableRefObject<HTMLImageElement | HTMLVideoElement | null>).current = null;
      if (bgUrlRef.current === url) { URL.revokeObjectURL(url); bgUrlRef.current = null; }
      bgBufferRef.current = null;
      S.setBgLoaded(false); S.setBgName('');
      S.notify(isVid
        ? `No s'ha pogut reproduir «${file.name}»: el navegador no admet aquest vídeo. Prova-ho amb un MP4 (H.264) o un WebM.`
        : `No s'ha pogut obrir «${file.name}»: el fitxer està malmès o no és una imatge vàlida.`);
    };
    el.addEventListener('error', onMediaError, { once: true });
    if (isVid) { (el as HTMLVideoElement).addEventListener('loadedmetadata', onMediaReady, { once: true }); }
    else { (el as HTMLImageElement).addEventListener('load', onMediaReady, { once: true }); }
    S.setBgLoaded(true); S.setBgName(file.name);
    _broadcastState({});
    // Les pantalles de jugador reben una còpia reduïda de les imatges grosses (`lib/bg-reduce.ts`).
    // A l'app Píxel no: el mapa és pixel art i reduir-lo o recomprimir-lo l'embrutaria.
    let out: BgCopy = { buffer: buf, mimeType: mime };
    bgPlayerRef.current = null;
    if (!isVid && R.rAppStyle.current !== 'pixel') {
      const copy = await reduceBgForPlayers(buf, mime);
      // Mentre es preparava la còpia s'ha carregat un altre fons: aquest ja no s'ha d'enviar.
      if (bgBufferRef.current?.buffer !== buf) return;
      if (copy) { bgPlayerRef.current = { ...copy, src: buf }; out = copy; }
    }
    bcRef.current?.postMessage({ type: 'BG', buffer: out.buffer, mimeType: out.mimeType, withFade: true });
    wsRef.current?.send(JSON.stringify({ type: 'BG_META', mimeType: out.mimeType, withFade: true }));
    wsRef.current?.sendBinary(out.buffer);
  }, [_broadcastState, _applyMapSize]);

  // Canvia la imatge del fons sense refer res més (mapa de caselles mentre s'edita): mateix
  // element <img>, sense fosa a les pantalles de jugador i sense tocar l'estructura.
  const replaceBgImage = useCallback(async (blob: Blob) => {
    const el = mediaRef.current;
    if (!el || el.tagName !== 'IMG') return false;
    const buf = await blob.arrayBuffer();
    bgBufferRef.current = { buffer: buf, mimeType: blob.type || 'image/png' };
    const prev = (el as HTMLImageElement).src;
    (el as HTMLImageElement).src = URL.createObjectURL(blob);
    if (prev.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(prev), 2000);
    // Si la imatge nova és d'una altra mida (el llenç del mapa de caselles s'ha ajustat), cal
    // esperar que es carregui per posar la mida nova del mapa i del canvas de dibuix.
    await new Promise<void>(res => {
      const done = () => res();
      el.addEventListener('load', done, { once: true }); el.addEventListener('error', done, { once: true });
    });
    const nw = (el as HTMLImageElement).naturalWidth, nh = (el as HTMLImageElement).naturalHeight;
    const cur = rMapSize.current;
    const resized = nw > 1 && nh > 1 && (!cur || cur.width !== nw || cur.height !== nh);
    if (resized) {
      const oc = drawCanvasRef.current;
      if (oc && (oc.width !== nw || oc.height !== nh)) { oc.width = nw; oc.height = nh; _repaintDrawCanvas(); }
      rMapSize.current = { width: nw, height: nh };
    }
    R.rAutosaveDirty.current = true;
    bcRef.current?.postMessage({ type: 'BG', buffer: buf, mimeType: blob.type || 'image/png', withFade: false });
    wsRef.current?.send(JSON.stringify({ type: 'BG_META', mimeType: blob.type || 'image/png', withFade: false }));
    wsRef.current?.sendBinary(buf);
    if (resized) _sendStructState();
    return true;
  }, [_repaintDrawCanvas, _sendStructState]);

  /**
   * El llenç del mapa de caselles s'ha ajustat: l'origen es desplaça `dc`/`dr` caselles i la mida
   * passa de `from` a `to` (cols, px). Mou tot el que viu en coordenades de mapa (tokens, parets,
   * portes i llums fets a mà, sales, zones, terreny difícil, màgies, dibuix) i la càmera, perquè a
   * la pantalla res no es mogui. Per desfer-ho, es crida amb `-dc`, `-dr` i `from`/`to` girats.
   * El mapa de caselles i les parets que se'n deriven els posa qui crida.
   */
  const shiftWorld = useCallback((dc: number, dr: number,
    from: { cols: number; w: number; h: number }, to: { cols: number; w: number; h: number }) => {
    const dx = dc * TILE, dy = dr * TILE;
    const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
    const bb = <B extends { left: number; top: number; right: number; bottom: number; cx: number; cy: number }>(b: B): B =>
      ({ ...b, left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy, cx: b.cx + dx, cy: b.cy + dy });

    // Càmera (abans de tocar res): el que es veia a la pantalla es queda on era.
    const cv = canvasRef.current;
    if (cv && cv.clientWidth > 0 && cv.clientHeight > 0) {
      const W = cv.clientWidth, H = cv.clientHeight;
      const sc = Math.min(W / from.w, H / from.h) * rZoom.current;
      const ox = (W - from.w * sc) / 2 + rPanOffset.current.x, oy = (H - from.h * sc) / 2 + rPanOffset.current.y;
      const z = Math.min(10, Math.max(0.2, sc / Math.min(W / to.w, H / to.h)));
      const nsc = Math.min(W / to.w, H / to.h) * z;
      rZoom.current = z; S.setZoom(z);
      rPanOffset.current = { x: ox - dx * nsc - (W - to.w * nsc) / 2, y: oy - dy * nsc - (H - to.h * nsc) / 2 };
    }
    // Tokens
    const pos: PosMap = {};
    for (const [id, p] of Object.entries(rPos.current)) pos[id] = mv(p);
    rPos.current = pos; S.setPos(pos);
    const vis: PosMap = {};
    for (const [id, p] of Object.entries(R.visualPosRef.current)) vis[id] = mv(p);
    R.visualPosRef.current = vis;
    // Geometria (les parets del mapa de caselles es tornen a derivar del mapa nou)
    const walls = rWalls.current.map(w => ({ ...w, a: mv(w.a), b: mv(w.b) }));
    const rooms = rRooms.current.map(r => ({ ...r, points: r.points.map(mv), bbox: bb(r.bbox) }));
    const doors = rDoors.current.map(d => {
      let id = d.id;
      if (id.startsWith('td_')) {
        const i = +id.slice(3);
        id = `td_${(Math.floor(i / from.cols) + dr) * to.cols + ((i % from.cols) + dc)}`;
      }
      return { ...d, id, a: mv(d.a), b: mv(d.b) };
    });
    const lights = rLights.current.map(l => {
      const m = /^tl_(\d+)_(\d+)(_\d+)?$/.exec(l.id);
      return { ...l, id: m ? `tl_${+m[1] + dc}_${+m[2] + dr}${m[3] ?? ''}` : l.id, x: l.x + dx, y: l.y + dy };
    });
    rWalls.current = walls; S.setWalls(walls);
    rRooms.current = rooms; S.setRooms(rooms);
    rDoors.current = doors; S.setDoors(doors);
    rLights.current = lights; S.setLights(lights);
    // Terreny difícil (caselles "col,fila")
    R.rDifficult.current = R.rDifficult.current.map(key => { const [c, r] = key.split(',').map(Number); return `${c + dc},${r + dr}`; });
    // Zones màgiques i màgies en curs
    const zones = rPaintedZones.current.map(z => ({ ...z, points: z.points.map(mv), bbox: bb(z.bbox) }));
    rPaintedZones.current = zones; S.setPaintedZones(zones);
    const spells = rActiveSpells.current.map(sp => ({ ...sp, points: sp.points.map(mv) }));
    rActiveSpells.current = spells; S.setActiveSpells(spells);
    // Dibuix: l'historial es mou i la base cuita es redibuixa a la mida nova
    strokeHistoryRef.current = strokeHistoryRef.current.map(st => ({ ...st, points: st.points.map(mv) }));
    const base = strokeBaseRef.current;
    if (base && strokeBaseVerRef.current > 0) {
      const nb = document.createElement('canvas');
      nb.width = to.w; nb.height = to.h;
      const c2 = nb.getContext('2d');
      if (c2) { c2.drawImage(base, dx, dy); strokeBaseRef.current = nb; strokeBaseVerRef.current++; }
    }
  }, []);

  /** Afegeix passos al desfer/refer de la darrera ordre apilada (un sol «Desfer» per a tot el gest). */
  const extendLastUndo = useCallback((extra: { undo: () => void; redo: () => void }) => {
    const last = R.rUndo.current.past[R.rUndo.current.past.length - 1];
    if (!last) return;
    const u = last.undo.bind(last), r = last.redo.bind(last);
    last.undo = () => { extra.undo(); u(); };
    last.redo = () => { r(); extra.redo(); };
  }, []);

  const loadDemo = useCallback(async () => {
    try {
      const bgRes = await fetch('/demo_bg.png');
      const bgBlob = await bgRes.blob();
      await loadBg(new File([bgBlob], 'demo_bg.png', { type: 'image/png' }));
    } catch (err) {
      console.error('Error carregant la demo:', err);
      S.notify("No s'ha pogut carregar el mapa de demostració. Comprova la connexió i torna-ho a provar.");
    }
  }, [loadBg]);

  const snapAllTokens = useCallback(() => {
    const gs = rGridSize.current; if (gs <= 0) return;
    const gox = ((rGridOriginX.current % gs) + gs) % gs;
    const goy = ((rGridOriginY.current % gs) + gs) % gs;
    const newPos = { ...rPos.current };
    for (const [id, p] of Object.entries(newPos)) {
      if (String(id).startsWith('pl_')) {
        const Rv = rTokenSizeOverride.current[id] ?? 22;
        newPos[id] = { x: snapTokenCenter(p.x + Rv, gox, gs, Rv) - Rv, y: snapTokenCenter(p.y + Rv, goy, gs, Rv) - Rv };
      } else {
        const Rl = rTokenSizeOverride.current[id] ?? rLibEnemies.current.find(e => `lib_${e.id}` === id)?.R ?? 22;
        newPos[id] = { x: snapTokenCenter(p.x, gox, gs, Rl), y: snapTokenCenter(p.y, goy, gs, Rl) };
      }
    }
    rPos.current = newPos; S.setPos(newPos); _broadcastState({});
  }, [_broadcastState]);

  // Amb AutoSize apagat, torna les mides per defecte (`{}`). Els jugadors es desen per la cantonada
  // (centre = pos + R): en canviar-los el radi es mou la cantonada perquè el centre no es mogui de
  // la casella (com `setTokenSize`); sense això quedaven descentrats en activar o treure «Mida».
  const sizeAllTokens = useCallback(() => {
    const gs = rGridSize.current; if (gs <= 0) return;
    const Rv = Math.round(gs * 0.45);
    const overrides: Record<string, number> = {};
    if (rGridAutoSize.current) {
      rPlayers.current.forEach(pl => { overrides[`pl_${pl.id}`] = Rv; });
      rLibEnemies.current.forEach(en => {
        const tmpl = findTemplate(en.templateId);
        const sm = tmpl?.sm ?? 0.90;
        overrides[`lib_${en.id}`] = Math.max(8, Math.round(gs * sm / 2));
      });
    }
    const prev = rTokenSizeOverride.current, newPos = { ...rPos.current };
    rPlayers.current.forEach(pl => {
      const k = `pl_${pl.id}`, d = (overrides[k] ?? 22) - (prev[k] ?? 22), p = newPos[k];
      if (d && p) newPos[k] = { x: p.x - d, y: p.y - d };
    });
    rPos.current = newPos; S.setPos(newPos);
    rTokenSizeOverride.current = overrides;
    S.setTokenSizeOverride(overrides);
    _broadcastState({ tokenSizeOverride: overrides });
  }, [_broadcastState]);

  const addPlayer = useCallback((name: string, color: string, hpMax: number) => {
    if (!name.trim()) return;
    const m = mediaRef.current;
    let mw = 1920, mh = 1080;
    if (m?.tagName === 'IMG' && (m as HTMLImageElement).naturalWidth) { mw = (m as HTMLImageElement).naturalWidth; mh = (m as HTMLImageElement).naturalHeight; }
    if (m?.tagName === 'VIDEO' && (m as HTMLVideoElement).videoWidth) { mw = (m as HTMLVideoElement).videoWidth; mh = (m as HTMLVideoElement).videoHeight; }
    const plR = rGridAutoSize.current ? Math.round(rGridSize.current * 0.45) : 22;
    const hp = Math.max(1, hpMax || 20);
    const pl = { id: Date.now(), name: name.trim(), color, x: mw / 2 - plR, y: mh / 2 - plR, visible: true, hp, hpMax: hp, speed: DEFAULT_SPEED_FT, sprite: DEFAULT_PLAYER_SPRITE };
    const ns = [...rPlayers.current, pl];
    rPlayers.current = ns; S.setPlayers(ns);
    rPos.current[`pl_${pl.id}`] = { x: pl.x, y: pl.y };
    S.setPos(p => ({ ...p, [`pl_${pl.id}`]: { x: pl.x, y: pl.y } }));
    if (rGridAutoSize.current) {
      const ov = { ...rTokenSizeOverride.current, [`pl_${pl.id}`]: plR };
      rTokenSizeOverride.current = ov; S.setTokenSizeOverride(ov);
      _broadcastState({ tokenSizeOverride: ov });
    } else { _broadcastState({}); }
  }, [_broadcastState]);

  // Neteja totes les entrades associades a una clau de token (condicions, derrotat, mida).
  // Sense això, en eliminar un token les seves entrades òrfenes viatjaven a cada broadcast.
  const _cleanupTokenKey = useCallback((key: string) => {
    if (rConditions.current[key]) { const nc = { ...rConditions.current }; delete nc[key]; rConditions.current = nc; S.setConditions(nc); }
    if (rDefeated.current[key]) { const nd = { ...rDefeated.current }; delete nd[key]; rDefeated.current = nd; S.setDefeated(nd); }
    if (rTokenSizeOverride.current[key] !== undefined) { const no = { ...rTokenSizeOverride.current }; delete no[key]; rTokenSizeOverride.current = no; S.setTokenSizeOverride(no); }
    if (R.rSelectedToken.current === key) R.rSelectedToken.current = null;
    R.rMultiSelected.current.delete(key);
    R.rTokenGroups.current.delete(key);
    // Cua d'iniciativa: sense això, eliminar un token durant el combat deixava el seu xip a
    // la barra (nom «?»), l'aro daurat no es pintava enlloc quan li arribava el torn i calia
    // passar-lo a mà. El camp `turn` és lleuger i sempre viatja al STATE, o sigui que el
    // `_broadcastState` que fan les funcions que criden aquesta ja el propaga.
    const nt = removeFromTurn(rTurn.current, key, rPlayers.current, turnSkips(rDefeated.current, rPlayers.current));
    if (nt) { rTurn.current = nt; S.setTurn(nt); }
  }, []);

  const removePlayer = useCallback((id: number) => {
    const key = `pl_${id}`;
    _recordTokens(`eliminar ${_tokName(key)}`, [key]);
    const ns = rPlayers.current.filter(p => p.id !== id);
    rPlayers.current = ns; S.setPlayers(ns);
    const np = { ...rPos.current }; delete np[key];
    rPos.current = np; S.setPos(np);
    _cleanupTokenKey(key);
    _broadcastState({});
  }, [_broadcastState, _cleanupTokenKey, _recordTokens, _tokName]);

  /** Desa un jugador amb la vida i les tirades de salvació noves, i hi quadra els estats i la X. */
  const _putVitals = useCallback((id: number, next: { hp: number; deathSaves?: DeathSaves; dead?: boolean }, hit?: import('@/types').HpHit) => {
    const key = `pl_${id}`;
    const old = rPlayers.current.find(p => p.id === id);
    if (!old) return;
    const pl = { ...old, hp: next.hp, deathSaves: next.deathSaves, ...(hit ? { hpHit: hit } : {}) };
    if (!pl.deathSaves) delete pl.deathSaves;
    const updated = rPlayers.current.map(p => (p.id === id ? pl : p));
    rPlayers.current = updated; S.setPlayers(updated);
    // La X d'un jugador és la mort confirmada: només la treu tornar a tenir vida.
    const wasDead = !!rDefeated.current[key], dead = next.dead || (wasDead && isDown(pl));
    if (dead !== wasDead) {
      const nd = { ...rDefeated.current };
      if (dead) nd[key] = true; else delete nd[key];
      rDefeated.current = nd; S.setDefeated(nd);
    }
    if (isDown(old) || isDown(pl)) {
      const nc = { ...rConditions.current, [key]: deathConditions(rConditions.current[key] ?? [], deathPhase(pl, dead)) };
      rConditions.current = nc; S.setConditions(nc);
    }
    _broadcastState({});
  }, [_broadcastState]);

  const adjustPlayerHp = useCallback((id: number, delta: number, kind?: import('@/types').HitKind, by?: string, w?: string | null, crit?: boolean) => {
    const pl = rPlayers.current.find(p => p.id === id);
    if (!pl) return;
    // Clics seguits al mateix token (−1 cinc cops) = un sol desfer.
    _recordTokens(`PV de ${_tokName(`pl_${id}`)}`, [`pl_${id}`], `hp:pl_${id}`);
    _putVitals(id, applyHp(pl, delta, { hit: !!(kind || by), crit }), nextHpHit(pl.hpHit, delta, kind, by, w));
  }, [_putVitals, _recordTokens, _tokName]);

  /** El DM apunta una tirada de salvació contra la mort (el dau es tira a taula). */
  const recordDeathSave = useCallback((id: number, action: DeathSaveAction) => {
    const pl = rPlayers.current.find(p => p.id === id);
    if (!pl || !isDown(pl)) return;
    _recordTokens(`salvació de ${_tokName(`pl_${id}`)}`, [`pl_${id}`]);
    _putVitals(id, applyDeathSave(pl, action), action === 'nat20' ? nextHpHit(pl.hpHit, 1) : undefined);
  }, [_putVitals, _recordTokens, _tokName]);

  const setPlayerHpMax = useCallback((id: number, hpMax: number) => {
    const max = Math.max(1, hpMax);
    const updated = rPlayers.current.map(pl =>
      pl.id === id ? { ...pl, hpMax: max, hp: Math.min(pl.hp ?? max, max) } : pl
    );
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  /**
   * Vida màxima dels jugadors presa de la seva fitxa (v4.68). Qui era ple es queda ple amb la
   * vida nova; qui estava ferit conserva la que tenia (retallada a la màxima nova).
   */
  const syncPlayersHpMax = useCallback((pairs: { id: number; hpMax: number }[]) => {
    let changed = false;
    const updated = rPlayers.current.map(pl => {
      const want = pairs.find(x => x.id === pl.id)?.hpMax;
      if (!want || want < 1 || want === pl.hpMax) return pl;
      changed = true;
      const hp = pl.hp ?? pl.hpMax;
      return { ...pl, hpMax: want, hp: hp >= pl.hpMax ? want : Math.min(hp, want) };
    });
    if (!changed) return;
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  /** Fitxa de la API lligada a un jugador (undefined = la del mateix primer nom). */
  const setPlayerCharacter = useCallback((id: number, characterId: string | undefined) => {
    const updated = rPlayers.current.map(pl => {
      if (pl.id !== id) return pl;
      const { characterId: _old, ...rest } = pl;
      void _old;
      return characterId ? { ...rest, characterId } : rest;
    });
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  const setPlayerSpeed = useCallback((id: number, speed: number) => {
    const sp = Math.max(0, Math.min(995, Math.round(speed) || 0));
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, speed: sp } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  const setPlayerVision = useCallback((id: number, visionFt: number) => {
    const v = Math.max(0, Math.min(995, Math.round(visionFt) || 0));
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, visionFt: v } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  /** Visió a les fosques (v5.46): en gris dins de sales fosques, sense il·luminar. */
  const setPlayerDarkvision = useCallback((id: number, ft: number) => {
    const v = Math.max(0, Math.min(995, Math.round(ft) || 0));
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, darkvisionFt: v } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);
  /** Omple la visió a les fosques dels jugadors que encara no en tenen (per la raça de la fitxa). */
  const fillPlayersDarkvision = useCallback((pairs: { id: number; ft: number }[]) => {
    let changed = false;
    const updated = rPlayers.current.map(pl => {
      const want = pairs.find(x => x.id === pl.id)?.ft;
      if (want === undefined || pl.darkvisionFt !== undefined) return pl;
      changed = true;
      return { ...pl, darkvisionFt: want };
    });
    if (!changed) return;
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  // Estil Píxel: figureta i retrat del jugador (viatgen dins de `players`, cap camp nou de sync).
  const setPlayerLook = useCallback((id: number, look: { sprite?: string; portrait?: string | undefined }) => {
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, ...look } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  const setPlayerCanMove = useCallback((id: number, canMove: boolean) => {
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, canMove } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  const renamePlayer = useCallback((id: number, name: string) => {
    // Es desa el valor tal qual (permet espais i buit mentre s'edita); el component
    // valida al perdre el focus i restaura un nom per defecte si queda buit.
    const updated = rPlayers.current.map(pl => pl.id === id ? { ...pl, name } : pl);
    rPlayers.current = updated; S.setPlayers(updated); _broadcastState({});
  }, [_broadcastState]);

  /** `members`: el grup tret de les fitxes (`partyFromCharacters`); sense, el grup per defecte. */
  const loadParty = useCallback((members?: PartyMember[]) => {
    // Només els que encara no hi són (per nom): prémer-lo dos cops ja no duplica el grup.
    const have = new Set(rPlayers.current.map(pl => pl.name.trim().toLowerCase()));
    const party = (members ?? DEFAULT_PARTY as PartyMember[]).filter(def => !have.has(def.name.trim().toLowerCase()));
    if (!party.length) return;
    const plR = rGridAutoSize.current ? Math.round(rGridSize.current * 0.45) : 22;
    const spacing = plR * 2 + 12;
    const totalW = spacing * (party.length - 1);
    const m = mediaRef.current;
    let mw = 1920, mh = 1080;
    if (m?.tagName === 'IMG' && (m as HTMLImageElement).naturalWidth) { mw = (m as HTMLImageElement).naturalWidth; mh = (m as HTMLImageElement).naturalHeight; }
    const now = Date.now();
    const newPlayers = party.map((def, i) => ({
      id: now + i, name: def.name, color: def.color,
      x: mw / 2 - totalW / 2 + i * spacing - plR, y: mh / 2 - plR,
      visible: true, hp: def.hpMax, hpMax: def.hpMax, speed: def.speed ?? DEFAULT_SPEED_FT, sprite: def.sprite,
      ...(def.portrait ? { portrait: def.portrait } : {}), ...(def.characterId ? { characterId: def.characterId } : {}),
    }));
    const ns = [...rPlayers.current, ...newPlayers];
    rPlayers.current = ns; S.setPlayers(ns);
    const newPos: Record<string, { x: number; y: number }> = {};
    newPlayers.forEach(pl => { newPos[`pl_${pl.id}`] = { x: pl.x, y: pl.y }; });
    rPos.current = { ...rPos.current, ...newPos };
    S.setPos(p => ({ ...p, ...newPos }));
    if (rGridAutoSize.current) {
      const ov = { ...rTokenSizeOverride.current };
      newPlayers.forEach(pl => { ov[`pl_${pl.id}`] = plR; });
      rTokenSizeOverride.current = ov; S.setTokenSizeOverride(ov);
      _broadcastState({ tokenSizeOverride: ov });
    } else { _broadcastState({}); }
  }, [_broadcastState]);

  const _clearDrawingNow = useCallback(() => {
    const oc = drawCanvasRef.current; if (!oc) return;
    oc.getContext('2d')!.clearRect(0, 0, oc.width, oc.height);
    strokeHistoryRef.current = []; drawEpochRef.current++; S.onUndoChange();
    // La base guarda els traços vells ja rasteritzats: si no es buida, reapareixerien al
    // primer Ctrl+Z després d'esborrar-ho tot.
    strokeBaseRef.current = null; strokeBaseVerRef.current = 0; sentBaseVerRef.current = -1;
    bcRef.current?.postMessage({ type: 'CLEAR_DRAW' });
    wsRef.current?.send(JSON.stringify({ type: 'CLEAR_DRAW' }));
    _broadcastState({});
  }, [_broadcastState]);
  /** «Esborrar tot el dibuix», desfeible (v5.74): desfer torna l'historial i la base com eren. */
  const clearDrawing = useCallback(() => {
    if (!drawCanvasRef.current) return;
    const snap = () => ({ hist: [...strokeHistoryRef.current], base: strokeBaseRef.current, ver: strokeBaseVerRef.current, epoch: drawEpochRef.current });
    const before = snap();
    if (!before.hist.length && !before.base) return;
    _clearDrawingNow();
    _record({
      label: 'esborrar el dibuix', at: Date.now(),
      undo() {
        strokeHistoryRef.current = [...before.hist]; strokeBaseRef.current = before.base;
        strokeBaseVerRef.current = before.ver; drawEpochRef.current = before.epoch;
        sentBaseVerRef.current = -1;  // la base s'ha de tornar a enviar
        _repaintDrawCanvas(); _sendDrawHistory();
      },
      redo() { _clearDrawingNow(); },
    });
  }, [_clearDrawingNow, _record, _repaintDrawCanvas, _sendDrawHistory]);

  // Nucli de l'estat de la partida: tot menys el fons, que cada consumidor adjunta a la
  // seva manera (base64 al fitxer .json i al servidor; Blob al desat automàtic, que no es
  // pot permetre el cost de base64 cada 30 segons — veure `lib/autosave.ts`).
  const _buildSessionCore = useCallback(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const state: Record<string, any> = {
      version: '2.2',
      pos: rPos.current, zoom: rZoom.current,
      panOffset: rPanOffset.current, players: rPlayers.current,
      conditions: rConditions.current, defeated: rDefeated.current,
      paintedZones: rPaintedZones.current, strokeHistory: strokeHistoryRef.current,
      // Traços vells ja rasteritzats: sense això, carregar una partida amb molt dibuix en
      // perdria el gruix (només tornarien els STROKE_HISTORY_MAX últims traços).
      strokeBaseline: _strokeBaseline(),
      gridVisible: rGridVisible.current, gridSize: rGridSize.current, gridSnap: rGridSnap.current,
      gridLineWidth: rGridLineWidth.current, gridOriginX: rGridOriginX.current, gridOriginY: rGridOriginY.current,
      // Tokens a la mida de la casella: sense això, carregar la partida (o obrir una missió) i
      // afegir un enemic de la biblioteca el posava amb la mida de la plantilla.
      gridAutoSize: rGridAutoSize.current,
      tokenSizeOverride: rTokenSizeOverride.current,
      libEnemies: rLibEnemies.current,
      walls: rWalls.current, rooms: rRooms.current, doors: rDoors.current, lights: rLights.current,
      difficult: R.rDifficult.current,
      turn: rTurn.current,
      // Els grups de tokens són efímers dins d'una sessió, però perdre'ls en tornar a
      // carregar una partida desada és una sorpresa, no una decisió de l'usuari. Com a
      // parells perquè un Map no sobreviu al JSON.
      tokenGroups: [...R.rTokenGroups.current],
      groupNames: [...R.rGroupNames.current],
      groupSeq: R.rGroupSeq.current,
      // Durades en combat dels estats de les màgies (Dormir, Escut…).
      timedEffects: R.rTimedEffects.current,
      // Diàlegs preparats de cada token.
      dialogs: R.rDialogs.current,
      // Estil Píxel: l'estil amb què es jugava i el mapa de caselles (per poder-lo seguir editant).
      appStyle: R.rAppStyle.current,
      tileMap: R.rTileMap.current,
      // Mode 3D: l'escenari del catàleg obert sobre aquest mapa (la cenital és el fons).
      scene3d: R.rScene3d.current,
    };
    state.mapSize = rMapSize.current;
    return state;
  }, [_strokeBaseline]);

  // Estat complet amb el fons en base64: desat a .json (saveSession) i al servidor.
  const buildSessionState = useCallback(() => {
    const state = _buildSessionCore();
    // `drawCanvas` es desa per compatibilitat amb els fitxers antics: qui reconstrueix el
    // dibuix és `strokeHistory` (applySessionState no llegeix mai aquest camp).
    const oc = drawCanvasRef.current;
    state.drawCanvas = oc && oc.width > 1 ? oc.toDataURL('image/png') : null;
    if (bgBufferRef.current) {
      const u8 = new Uint8Array(bgBufferRef.current.buffer);
      let bin = ''; const CHUNK = 8192;
      for (let i = 0; i < u8.length; i += CHUNK) bin += String.fromCharCode(...u8.subarray(i, i + CHUNK));
      state.bgData = btoa(bin); state.bgMimeType = bgBufferRef.current.mimeType;
    }
    return state;
  }, [_buildSessionCore]);

  // Estat per al desat automàtic: mateix nucli, amb el fons com a Blob (sense base64 ni
  // `toDataURL` del canvas de dibuix, que bloquejarien el fil principal a cada desat).
  const buildAutosaveRecord = useCallback(() => {
    const bg = bgBufferRef.current;
    return {
      state: _buildSessionCore(),
      bg: bg
        ? { blob: new Blob([bg.buffer], { type: bg.mimeType }), fingerprint: bgFingerprint(bg.buffer, bg.mimeType) }
        : null,
    };
  }, [_buildSessionCore]);

  const saveSession = useCallback(() => {
    const state = buildSessionState();
    const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'partida-rpg.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [buildSessionState]);

  // Aplica un objecte d'estat (de .json o del servidor) a l'estat viu del DM.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applySessionState = useCallback(async (state: Record<string, any>) => {
    try {
      // Restore BG image. El desat automàtic el porta com a Blob (veure `lib/autosave.ts`);
      // els fitxers .json i les partides del servidor, en base64.
      if (state.bgBlob instanceof Blob) {
        const blob: Blob = state.bgBlob;
        await loadBg(new File([blob], state.bgName || (state.tileMap ? 'mapa de caselles.png' : 'background.png'), { type: blob.type || 'image/png' }));
      } else if (state.bgData) {
        const bin = atob(state.bgData); const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await loadBg(new File([arr], state.bgName || (state.tileMap ? 'mapa de caselles.png' : 'background.png'), { type: state.bgMimeType || 'image/png' }));
      }
      // Mida del mapa (les partides antigues la porten com a `psdInfo`). Si no hi és, la
      // dedueix `loadBg` del fons.
      const savedSize = state.mapSize ?? state.psdInfo;
      if (savedSize?.width > 1 && savedSize?.height > 1) { rMapSize.current = savedSize; }
      const normPlayers = (state.players || []).map((pl: import('@/types').Player) => ({ ...pl, hpMax: pl.hpMax || 0, hp: pl.hp ?? (pl.hpMax || 0), sprite: partySprite(pl.name, pl.sprite) }));
      if (state.pos)           { rPos.current = state.pos;       S.setPos(state.pos); }
      if (state.zoom)          { rZoom.current = state.zoom;     S.setZoom(state.zoom); }
      if (state.panOffset)     { rPanOffset.current = state.panOffset; }
      if (normPlayers.length)  { rPlayers.current = normPlayers; S.setPlayers(normPlayers); }
      const vit = migrateDown(normPlayers, state.defeated ?? {}, state.conditions ?? {});
      if (state.conditions || vit.conditions !== state.conditions) { rConditions.current = vit.conditions; S.setConditions(vit.conditions); }
      if (state.defeated)      { rDefeated.current = vit.defeated; S.setDefeated(vit.defeated); }
      if (state.paintedZones)  { rPaintedZones.current = state.paintedZones; S.setPaintedZones(state.paintedZones); }
      if (state.strokeHistory) strokeHistoryRef.current = state.strokeHistory;
      // La pila de desfer d'abans no té res a veure amb la partida que es carrega.
      resetUndo();
      // Base de traços vells. Les partides anteriors a aquest camp no en porten: llavors
      // l'historial ja ho és tot i la base es queda buida (comportament de sempre).
      strokeBaseRef.current = null; strokeBaseVerRef.current = 0; sentBaseVerRef.current = -1;
      if (typeof state.strokeBaseline === 'string' && state.strokeBaseline) {
        await new Promise<void>(res => {
          const img = new Image();
          img.onload = () => {
            const bc = document.createElement('canvas');
            bc.width = img.naturalWidth; bc.height = img.naturalHeight;
            bc.getContext('2d')?.drawImage(img, 0, 0);
            strokeBaseRef.current = bc; strokeBaseVerRef.current = 1;
            res();
          };
          img.onerror = () => res();
          img.src = state.strokeBaseline;
        });
      }
      if (state.gridVisible !== undefined) { rGridVisible.current = state.gridVisible; S.setGridVisible(state.gridVisible); }
      if (state.gridSize)      { rGridSize.current = state.gridSize; S.setGridSize(state.gridSize); }
      if (state.gridSnap !== undefined)     { rGridSnap.current = state.gridSnap; S.setGridSnap(state.gridSnap); }
      if (state.gridLineWidth !== undefined){ rGridLineWidth.current = state.gridLineWidth; S.setGridLineWidth(state.gridLineWidth); }
      if (state.gridOriginX !== undefined)  { rGridOriginX.current = state.gridOriginX; S.setGridOriginX(state.gridOriginX); }
      if (state.gridOriginY !== undefined)  { rGridOriginY.current = state.gridOriginY; S.setGridOriginY(state.gridOriginY); }
      if (state.gridAutoSize !== undefined) { rGridAutoSize.current = !!state.gridAutoSize; S.setGridAutoSize(!!state.gridAutoSize); }
      if (state.tokenSizeOverride) { rTokenSizeOverride.current = state.tokenSizeOverride; S.setTokenSizeOverride(state.tokenSizeOverride); }
      if (state.libEnemies)    { rLibEnemies.current = state.libEnemies; S.setLibEnemies(state.libEnemies); }
      if (state.walls)         { rWalls.current = state.walls; S.setWalls(state.walls); }
      if (state.rooms)         { rRooms.current = state.rooms; S.setRooms(state.rooms); }
      if (state.doors)         { rDoors.current = state.doors; S.setDoors(state.doors); }
      if (state.lights)        { rLights.current = state.lights; S.setLights(state.lights); }
      R.rDifficult.current = Array.isArray(state.difficult) ? state.difficult : [];
      if (state.turn)          { rTurn.current = state.turn; S.setTurn(state.turn); }
      if (Array.isArray(state.tokenGroups)) R.rTokenGroups.current = new Map(state.tokenGroups);
      R.rGroupNames.current = Array.isArray(state.groupNames) ? new Map(state.groupNames) : new Map();
      R.rGroupSeq.current = typeof state.groupSeq === 'number' ? state.groupSeq : new Set(R.rTokenGroups.current.values()).size;
      R.rTimedEffects.current = Array.isArray(state.timedEffects) ? state.timedEffects : [];
      R.rDialogs.current = state.dialogs && typeof state.dialogs === 'object' ? state.dialogs : {};
      S.onDialogsChange?.();
      // Mapa de caselles: el fons ja ve cuinat i les parets ja hi són; només cal tornar-lo a
      // tenir per editar-lo i per a les parts vives (aigua, torxes, portes).
      R.rTileMap.current = state.tileMap ? reviveTileMap(state.tileMap) : null;
      R.rTileRestore.current({ rebake: false });
      // Escenari 3D (partides antigues: no en porten → cap).
      R.rScene3d.current = state.scene3d && typeof state.scene3d.mapId === 'string'
        ? { mapId: state.scene3d.mapId, ...(typeof state.scene3d.tallSostre === 'number' ? { tallSostre: state.scene3d.tallSostre } : {}), ...(state.scene3d.sostre === false ? { sostre: false } : {}) }
        : null;
      if ((state.strokeHistory && state.strokeHistory.length > 0) || strokeBaseRef.current) {
        const oc = drawCanvasRef.current;
        if (oc) {
          const w = savedSize?.width || oc.width, h = savedSize?.height || oc.height;
          if (oc.width !== w || oc.height !== h) { oc.width = w; oc.height = h; }
          _repaintDrawCanvas();
        }
      }
      _broadcastState({});
      if (bcRef.current) setTimeout(() => _sendFullState(), 150);
    } catch (err) {
      console.error('Error carregant la partida:', err);
      S.notify(`No s'ha pogut carregar la partida: ${err instanceof Error ? err.message : 'fitxer no vàlid'}`);
    }
  }, [_broadcastState, _sendFullState, loadBg, _repaintDrawCanvas, resetUndo]);

  const loadSession = useCallback(async (file: File) => {
    let state: unknown;
    try {
      state = JSON.parse(await file.text());
    } catch {
      S.notify(`«${file.name}» no és un fitxer de partida vàlid (no es pot llegir com a JSON).`);
      return;
    }
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      S.notify(`«${file.name}» no és un fitxer de partida vàlid.`);
      return;
    }
    await applySessionState(state as Record<string, unknown>);
  }, [applySessionState]);

  // ── Partides al servidor (back office) ──────────────────────────────────
  // Requereixen NEXT_PUBLIC_API_URL configurat + DM loguejat (cookie admin_token).
  // Si no, la app segueix usant saveSession/loadSession (.json).
  const serverSaveSession = useCallback(async (name: string, id?: string) => {
    const data = buildSessionState();
    return id ? api.sessions.update(id, { name, data }) : api.sessions.create(name, data);
  }, [buildSessionState]);

  const serverLoadSession = useCallback(async (id: string) => {
    const session = await api.sessions.get(id);
    await applySessionState(session.data);
  }, [applySessionState]);

  const addSpell = useCallback((type: string, points: { x: number; y: number }[], setSpellMenu: (v: null) => void, aoeFt?: number) => {
    const sp = { id: Date.now().toString(), type: type as import('@/types').Spell['type'], points, startTime: performance.now(), ...(aoeFt ? { aoeFt } : {}) };
    const ns = [...rActiveSpells.current, sp];
    rActiveSpells.current = ns; S.setActiveSpells(ns);
    bcRef.current?.postMessage({ type: 'SPELL', spell: { ...sp, startTime: 0 } });
    wsRef.current?.send(JSON.stringify({ type: 'SPELL', spell: { ...sp, startTime: 0 } }));
    setSpellMenu(null);
    return sp.id;
  }, []);

  const addPaintedZone = useCallback((element: string, shapeMenu: { points: { x: number; y: number }[]; bbox: import('@/types').BBox } | null, setShapeMenu: (v: null) => void) => {
    if (!shapeMenu) return;
    // Freehand drag can produce thousands of raw points on large zones; simplify to keep
    // per-frame path rebuilds and the player-side texture mask cheap regardless of zone size.
    const diag = Math.hypot(shapeMenu.bbox.w, shapeMenu.bbox.h);
    let points = simplifyPolygon(shapeMenu.points, Math.max(2, diag * 0.003));
    const MAX_POINTS = 200;
    let tolerance = Math.max(2, diag * 0.003);
    while (points.length > MAX_POINTS) {
      tolerance *= 1.6;
      points = simplifyPolygon(shapeMenu.points, tolerance);
    }
    const bbox = getBBox(points);
    const zone: import('@/types').PaintedZone = { id: Date.now().toString(), element, points, bbox };
    _record(zonesCmd('zona màgica'));
    const nz = [...rPaintedZones.current, zone];
    rPaintedZones.current = nz; S.setPaintedZones(nz); setShapeMenu(null); _broadcastState({});
  }, [_broadcastState, _record, zonesCmd]);

  const deletePaintedZone = useCallback((id: string) => {
    _record(zonesCmd('eliminar zona màgica'));
    const nz = rPaintedZones.current.filter(z => z.id !== id);
    rPaintedZones.current = nz; S.setPaintedZones(nz); _broadcastState({});
  }, [_broadcastState, _record, zonesCmd]);

  const deleteAreaSpell = useCallback((id: string) => {
    const ns = rActiveSpells.current.filter(s => s.id !== id);
    rActiveSpells.current = ns; S.setActiveSpells(ns);
    bcRef.current?.postMessage({ type: 'DELETE_SPELL', id });
    wsRef.current?.send(JSON.stringify({ type: 'DELETE_SPELL', id }));
    _broadcastState({});
  }, [_broadcastState]);

  const clearPaintedZones = useCallback(() => {
    if (rPaintedZones.current.length) _record(zonesCmd('esborrar les zones màgiques'));
    rPaintedZones.current = []; S.setPaintedZones([]); _broadcastState({});
  }, [_broadcastState, _record, zonesCmd]);

  const toggleCondition = useCallback((tokenId: string, condId: string) => {
    _recordTokens(`estat de ${_tokName(tokenId)}`, [tokenId]);
    const cur = rConditions.current[tokenId] || [];
    const nc = { ...rConditions.current, [tokenId]: cur.includes(condId) ? cur.filter(x => x !== condId) : [...cur, condId] };
    rConditions.current = nc; S.setConditions(nc); _broadcastState({});
  }, [_broadcastState, _recordTokens, _tokName]);

  const openPlayerWindow = useCallback((tauler?: boolean) => {
    window.open(tauler ? '/player?tauler=1' : '/player', '_blank', 'width=1280,height=720');
  }, []);

  /**
   * Lloc lliure per a un enemic nou (v5.75): el més a prop de (cx, cy) on no toca cap token.
   * Abans tots queien exactament al centre de la vista, apilats damunt dels jugadors. Amb
   * graella busca caselles (i, si s'imanta, el centre de la casella); sense, en anells.
   */
  const _freeSpot = useCallback((cx: number, cy: number, r: number): { x: number; y: number } => {
    const bodies: { x: number; y: number; r: number }[] = [];
    for (const p of rPlayers.current) {
      const k = `pl_${p.id}`, at = rPos.current[k]; if (!at) continue;
      const pr = rTokenSizeOverride.current[k] ?? 22;
      bodies.push({ x: at.x + pr, y: at.y + pr, r: pr });
    }
    for (const e of rLibEnemies.current) {
      const k = `lib_${e.id}`, at = rPos.current[k]; if (!at) continue;
      bodies.push({ x: at.x, y: at.y, r: rTokenSizeOverride.current[k] ?? e.R ?? 22 });
    }
    const gs = rGridSize.current;
    const step = gs > 0 ? gs : r * 2 + 6;
    const snap = (x: number, y: number) => {
      if (!(gs > 0 && rGridSnap.current)) return { x, y };
      const gox = ((R.rGridOriginX.current % gs) + gs) % gs, goy = ((R.rGridOriginY.current % gs) + gs) % gs;
      return { x: gox + (Math.floor((x - gox) / gs) + 0.5) * gs, y: goy + (Math.floor((y - goy) / gs) + 0.5) * gs };
    };
    const free = (pt: { x: number; y: number }) => bodies.every(b => Math.hypot(b.x - pt.x, b.y - pt.y) >= (b.r + r) * 0.9);
    const c0 = snap(cx, cy);
    if (free(c0)) return c0;
    for (let ring = 1; ring <= 12; ring++) {
      // Anell quadrat: primer els del mateix costat (més a prop), en ordre de distància.
      const cands: { x: number; y: number }[] = [];
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        cands.push(snap(c0.x + i * step, c0.y + j * step));
      }
      cands.sort((a, b) => Math.hypot(a.x - c0.x, a.y - c0.y) - Math.hypot(b.x - c0.x, b.y - c0.y));
      const hit = cands.find(free);
      if (hit) return hit;
    }
    return c0;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Punt del mapa on va una criatura nova: on s'ha deixat anar (`at`, coordenades de pantalla,
   * arrossegant-la des de la Biblioteca, v5.84) o el centre de la vista.
   */
  const _dropPoint = useCallback((at?: { x: number; y: number }): { x: number; y: number } => {
    const canvas = R.canvasRef.current;
    if (!canvas) return { x: 480, y: 360 };
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const mw = rMapSize.current?.width || 960; const mh = rMapSize.current?.height || 720;
    const sc2 = Math.min(W / mw, H / mh) * rZoom.current;
    const pan = rPanOffset.current;
    const ox2 = (W - mw * sc2) / 2 + pan.x; const oy2 = (H - mh * sc2) / 2 + pan.y;
    const r = canvas.getBoundingClientRect();
    const sx = at ? at.x - r.left : W / 2, sy = at ? at.y - r.top : H / 2;
    return { x: (sx - ox2) / sc2, y: (sy - oy2) / sc2 };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addLibEnemy = useCallback((tmpl: EnemyTemplate, at?: { x: number; y: number }) => {
    const { x: cx, y: cy } = _dropPoint(at);
    const _imgs = ENEMY_IMAGES[tmpl.id] || [];
    const imageData = _imgs.length > 0 ? _imgs[Math.floor(Math.random() * _imgs.length)] : null;
    const _sm = tmpl.sm || 0.90;
    const _libR = rGridAutoSize.current && rGridSize.current > 0 ? Math.max(8, Math.round(rGridSize.current * _sm / 2)) : tmpl.R;
    const newEn: LibEnemy = { id: Date.now(), templateId: tmpl.id, name: tmpl.name, color: tmpl.color, hpMax: tmpl.hpMax, hp: tmpl.hpMax, R: _libR, visible: true, imageData, sprite: tmpl.sprite, xp: tmpl.ally ? 0 : tmpl.xp, ...(tmpl.ally ? { ally: true } : {}) };
    // Numeració automàtica: el primer Goblin és "Goblin"; en crear el segon, el primer
    // passa a "Goblin 1" i el nou a "Goblin 2" (i així ascendint).
    const ns = addEnemyNumbered(rLibEnemies.current, newEn);
    rLibEnemies.current = ns; S.setLibEnemies(ns);
    const np = { ...rPos.current, [`lib_${newEn.id}`]: _freeSpot(cx, cy, _libR) };
    rPos.current = np; S.setPos(np);
    _broadcastState({});
  }, [_broadcastState, _freeSpot, _dropPoint]);

  const addDbEnemy = useCallback((enemy: ApiEnemy, at?: { x: number; y: number }) => {
    const { x: cx, y: cy } = _dropPoint(at);
    const _sm = enemy.sm || 0.90;
    const _libR = rGridAutoSize.current && rGridSize.current > 0 ? Math.max(8, Math.round(rGridSize.current * _sm / 2)) : enemy.R;
    const newEn: LibEnemy = { id: Date.now(), templateId: enemy.id, name: enemy.name, color: enemy.color, hpMax: enemy.hpMax, hp: enemy.hpMax, R: _libR, visible: true, imageData: enemy.imageData ?? null, xp: enemy.xp ?? 0,
      ...(defensesOf(enemy) ? { defenses: defensesOf(enemy) } : {}),
      ...(monsterFromApi(enemy) ? { block: monsterFromApi(enemy)! } : {}) };
    const ns = addEnemyNumbered(rLibEnemies.current, newEn);
    rLibEnemies.current = ns; S.setLibEnemies(ns);
    const np = { ...rPos.current, [`lib_${newEn.id}`]: _freeSpot(cx, cy, _libR) };
    rPos.current = np; S.setPos(np);
    _broadcastState({});
  }, [_broadcastState, _freeSpot, _dropPoint]);

  const adjustLibEnemyHp = useCallback((id: number, delta: number, kind?: import('@/types').HitKind, by?: string, w?: string | null) => {
    _recordTokens(`PV de ${_tokName(`lib_${id}`)}`, [`lib_${id}`], `hp:lib_${id}`);
    const updated = rLibEnemies.current.map(en =>
      en.id === id ? { ...en, hp: Math.max(0, Math.min(en.hpMax, (en.hp ?? en.hpMax) + delta)), hpHit: nextHpHit(en.hpHit, delta, kind, by, w) } : en
    );
    rLibEnemies.current = updated; S.setLibEnemies(updated);
    const changed = updated.find(en => en.id === id);
    if (changed) {
      const key = `lib_${id}`;
      const isNowDefeated = changed.hp <= 0;
      const wasDefeated = !!rDefeated.current[key];
      if (isNowDefeated !== wasDefeated) {
        const nd = { ...rDefeated.current };
        if (isNowDefeated) nd[key] = true; else delete nd[key];
        rDefeated.current = nd; S.setDefeated({ ...nd });
      }
    }
    _broadcastState({});
  }, [_broadcastState, _recordTokens, _tokName]);

  // Sets a token's diameter in feet (converted to the pixel radius used for rendering/hit-testing).
  // Player tokens are stored as a top-left corner + radius, so their position is compensated to
  // keep the visual center fixed when the radius changes; lib enemies are stored center-based.
  const setTokenSize = useCallback((id: string, feet: number) => {
    _recordTokens(`mida de ${_tokName(id)}`, [id], `size:${id}`);
    const newR = radiusFromFeet(feet, rGridSize.current);
    const oldR = rTokenSizeOverride.current[id] ?? 22;
    const ov = { ...rTokenSizeOverride.current, [id]: newR };
    rTokenSizeOverride.current = ov; S.setTokenSizeOverride(ov);
    if (id.startsWith('pl_')) {
      const p = rPos.current[id];
      if (p) {
        const delta = oldR - newR;
        const np = { ...rPos.current, [id]: { x: p.x + delta, y: p.y + delta } };
        rPos.current = np; S.setPos(np);
      }
    }
    _broadcastState({ tokenSizeOverride: ov });
  }, [_broadcastState, _recordTokens, _tokName]);

  const setLibEnemyProps = useCallback((id: number, props: Partial<LibEnemy>) => {
    const updated = rLibEnemies.current.map(en => en.id === id ? { ...en, ...props } : en);
    rLibEnemies.current = updated; S.setLibEnemies(updated);
    _broadcastState({});
  }, [_broadcastState]);

  const removeLibEnemy = useCallback((id: number) => {
    _recordTokens(`eliminar ${_tokName(`lib_${id}`)}`, [`lib_${id}`]);
    const updated = rLibEnemies.current.filter(en => en.id !== id);
    rLibEnemies.current = updated; S.setLibEnemies(updated);
    const np = { ...rPos.current }; delete np[`lib_${id}`];
    rPos.current = np; S.setPos(np);
    _cleanupTokenKey(`lib_${id}`);
    _broadcastState({});
  }, [_broadcastState, _cleanupTokenKey, _recordTokens, _tokName]);

  const toggleLibEnemyVisibility = useCallback((id: number) => {
    _recordTokens(`visibilitat de ${_tokName(`lib_${id}`)}`, [`lib_${id}`]);
    const updated = rLibEnemies.current.map(en => en.id === id ? { ...en, visible: !en.visible } : en);
    rLibEnemies.current = updated; S.setLibEnemies(updated);
    _broadcastState({});
  }, [_broadcastState, _recordTokens, _tokName]);

  // ── Parets → sales fosques ──────────────────────────────────────────────────
  // Re-detecta les cares tancades del graf de parets i reconcilia amb les sales
  // existents (preserva id/nom/estat). Es crida a cada canvi de parets.
  const redetectRooms = useCallback(() => {
    // Amb mapa de caselles, el mateix camí que en pintar: les parets de les caselles es refan,
    // les dibuixades a mà es conserven i les cares passen pel filtre de sales (`tileRoomFaces`).
    if (R.rTileMap.current) { R.rTileRegen.current(); return; }
    // Els forats curts entre parets també tanquen sala (`gapClosures`): una arcada sense porta.
    const gs = rGridSize.current;
    const faces = detectRooms([...rWalls.current, ...gapClosures(rWalls.current, gs, rWallPenLast.current)], roomMinArea(gs));
    const rooms = reconcileRooms(rRooms.current, faces);
    rRooms.current = rooms; S.setRooms(rooms);
    // Les portes que han perdut la seva paret (esborrada/modificada) cauen soles.
    const doors = pruneDoors(rWalls.current, rDoors.current);
    if (doors !== rDoors.current) { rDoors.current = doors; S.setDoors(doors); }
    _broadcastState({});
  }, [_broadcastState]);

  // ── Portes ──────────────────────────────────────────────────────────────────
  // Les portes noves neixen TANCADES (bloquegen llum i moviment fins que el DM les obre
  // amb un clic en mode selecció).
  const addDoor = useCallback((a: Point, b: Point) => {
    _pushMapEdit('afegir porta');
    const door: Door = { id: `door_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, a, b, open: false };
    const nd = [...rDoors.current, door];
    rDoors.current = nd; S.setDoors(nd);
    _broadcastState({});
  }, [_broadcastState]);

  const removeDoor = useCallback((id: string) => {
    const nd = rDoors.current.filter(d => d.id !== id);
    if (nd.length === rDoors.current.length) return;
    _pushMapEdit('eliminar porta');
    rDoors.current = nd; S.setDoors(nd);
    _broadcastState({});
  }, [_broadcastState]);

  // Obre/tanca una porta (tancada → bloqueja llum i moviment com la paret sencera).
  const toggleDoor = useCallback((id: string) => {
    const d0 = rDoors.current.find(d => d.id === id); if (!d0) return;
    _recordDoorOpen(d0.open === false ? 'obrir porta' : 'tancar porta', id);
    const nd = rDoors.current.map(d => d.id === id ? { ...d, open: d.open === false } : d);
    rDoors.current = nd; S.setDoors(nd);
    _broadcastState({});
  }, [_broadcastState, _recordDoorOpen]);

  // Activa el mode de col·locació de porta (el mateix que s'obre sol en tancar una sala).
  const startDoorPlacement = useCallback((roomId: string | null) => {
    rDoorPlacement.current = { roomId };
    rDoorPreview.current = null;
  }, []);

  const setRoomDark = useCallback((id: string, dark: boolean) => {
    _recordRoomFlags(dark ? 'posar boira' : 'treure la boira', id);
    const nr = rRooms.current.map(r => r.id === id ? { ...r, dark, revealed: dark ? r.revealed : false } : r);
    rRooms.current = nr; S.setRooms(nr); _broadcastState({});
  }, [_broadcastState, _recordRoomFlags]);

  /** Revela o amaga una sala fosca (l'ull: clic a la sala ressaltada, menú i panell). */
  const setRoomRevealed = useCallback((id: string, revealed: boolean) => {
    const r0 = rRooms.current.find(r => r.id === id);
    if (!r0 || !!r0.revealed === revealed) return;
    _recordRoomFlags(revealed ? `revelar ${r0.name}` : `amagar ${r0.name}`, id);
    const nr = rRooms.current.map(r => r.id === id ? { ...r, revealed } : r);
    rRooms.current = nr; S.setRooms(nr); _broadcastState({});
  }, [_broadcastState, _recordRoomFlags]);

  const toggleRoomReveal = useCallback((id: string) => {
    const r0 = rRooms.current.find(r => r.id === id);
    if (r0) setRoomRevealed(id, !r0.revealed);
  }, [setRoomRevealed]);

  const renameRoom = useCallback((id: string, name: string) => {
    // El camp del menú també l'aplica en perdre el focus (i en tancar el menú): sense canvi
    // de nom no hi ha res a desar ni a desfer.
    if (rRooms.current.find(r => r.id === id)?.name === name) return;
    _pushMapEdit('reanomenar sala');
    const nr = rRooms.current.map(r => r.id === id ? { ...r, name } : r);
    rRooms.current = nr; S.setRooms(nr); _broadcastState({});
  }, [_broadcastState]);

  /** Música de la sala (v6.30, Spotify): `null` la treu (torna a la del mapa). */
  const setRoomMusic = useCallback((id: string, music: SpotifyRef | null) => {
    _pushMapEdit(music ? 'música de la sala' : 'treure la música de la sala');
    const nr = rRooms.current.map(r => {
      if (r.id !== id) return r;
      const { music: _old, ...rest } = r; void _old;
      return music ? { ...rest, music } : rest;
    });
    rRooms.current = nr; S.setRooms(nr); _broadcastState({});
  }, [_broadcastState]);

  // Elimina les parets exclusives d'aquesta sala (les que no comparteix amb cap altra),
  // i re-detecta. Per una sala aïllada això n'esborra tot el contorn; per una sala
  // subdividida, les parets compartides es conserven i les dues sales es fusionen.
  // Només es toquen les parets DIBUIXADES A MÀ: les del mapa de caselles surten de les caselles
  // (esborrar-ne trossos deixava el graf obert i totes les sales es tornaven boges, i a la
  // regeneració següent tornaven igualment). Amb mapa de caselles, la sala es marca a més com a
  // eliminada al mapa (`TileMap.noRoom`) i ja no torna.
  const deleteRoom = useCallback((id: string) => {
    const room = rRooms.current.find(r => r.id === id);
    if (!room) return;
    _pushMapEdit('eliminar sala');
    const onOutline = (p: { x: number; y: number }, poly: { x: number; y: number }[], tol: number) => {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
        let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        if (Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= tol) return true;
      }
      return false;
    };
    const others = rRooms.current.filter(r => r.id !== id);
    const wallOnRoom = (w: Wall, poly: { x: number; y: number }[]) =>
      onOutline(w.a, poly, 9) && onOutline(w.b, poly, 9);
    const keep = rWalls.current.filter(w => {
      if (w.tile || !wallOnRoom(w, room.points)) return true;
      // paret compartida amb una altra sala → conservar (fusiona les sales)
      return others.some(o => wallOnRoom(w, o.points));
    });
    const m = R.rTileMap.current;
    if (keep.length !== rWalls.current.length) { rWalls.current = keep; S.setWalls(keep); }
    if (m) {
      // Amb mapa de caselles, SEMPRE es marca la sala com a eliminada (`noRoom`), encara que s'hagin
      // tret parets a mà: les de les caselles hi continuen fent la mateixa cara i la sala tornava a
      // sortir igual (al castell de la Fumarola no se'n podia eliminar cap, ni la «Sala 99»). I es
      // treu de la llista abans de redetectar perquè la reconciliació no la torni a aparellar.
      const cell = roomFloorCell(m, room.points);
      if (cell !== null) R.rTileMap.current = { ...m, noRoom: [...(m.noRoom ?? []), cell] };
      rRooms.current = others;
    }
    rWallPenLast.current = null;
    redetectRooms();
  }, [redetectRooms, _pushMapEdit]);

  // Cancel·la la cadena de parets en curs (Esc): treu del graf les parets afegides des
  // de l'últim cop que es va abaixar la ploma i que encara no formen cap geometria.
  // Esc amb una cadena de parets a mig fer: l'acaba i les parets es queden (abans les esborrava
  // totes i no hi havia manera de deixar una paret oberta sense canviar d'eina). Cada tram ja és
  // al «Desfer». En acabar, la punta deixa de ser «en curs» i pot tancar un forat (`gapClosures`).
  const finishWallChain = useCallback(() => {
    const had = !!rWallPenLast.current || rWallChain.current.length > 0;
    rWallPenLast.current = null; rWallCursor.current = null; rWallChain.current = [];
    if (had) redetectRooms();
  }, [redetectRooms]);

  const clearWalls = useCallback(() => {
    _pushMapEdit('esborrar totes les parets');
    rWalls.current = []; rRooms.current = []; rDoors.current = []; rWallPenLast.current = null;
    rWallChain.current = []; rWallCursor.current = null;
    rDoorPlacement.current = null; rDoorPreview.current = null;
    S.setWalls([]); S.setRooms([]); S.setDoors([]);
    _broadcastState({});
  }, [_broadcastState]);

  return {
    _broadcastState, _sendFullState, loadBg, loadDemo, snapAllTokens, sizeAllTokens,
    addPlayer, removePlayer, adjustPlayerHp, recordDeathSave, setPlayerHpMax, setPlayerSpeed, setPlayerCharacter, syncPlayersHpMax, setPlayerVision, setPlayerDarkvision, fillPlayersDarkvision, setPlayerCanMove, setPlayerLook, replaceBgImage, shiftWorld, extendLastUndo, renamePlayer, loadParty, clearDrawing, _capStrokeHistory,
    saveSession, loadSession, serverSaveSession, serverLoadSession, addSpell,
    buildAutosaveRecord, applySessionState, _pushMapEdit,
    undo, redo, resetUndo, commitStroke, beginTokenDrag, beginMapGesture, beginTerrainGesture, beginZoneDrag, endUndoGesture,
    tokensCmd, _record, _recordTokens, setRoomRevealed,
    addPaintedZone, deletePaintedZone, deleteAreaSpell, clearPaintedZones, toggleCondition, openPlayerWindow,
    addLibEnemy, addDbEnemy, adjustLibEnemyHp, setLibEnemyProps,
    removeLibEnemy, toggleLibEnemyVisibility, setTokenSize,
    redetectRooms, setRoomDark, toggleRoomReveal, renameRoom, setRoomMusic, deleteRoom, clearWalls, finishWallChain,
    addDoor, removeDoor, toggleDoor, startDoorPlacement,
  };
}
