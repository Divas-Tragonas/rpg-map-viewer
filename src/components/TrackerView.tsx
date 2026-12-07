'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useStoredString } from '@/hooks/useStoredFlag';
import { type MoveResult, type TrackerWorld, useTrackerSync } from '@/hooks/useTrackerSync';
import { boardCam } from '@/lib/board';
import type { CamRect, Point } from '@/types';
import { C, FS, RADIUS, FONT_SERIF } from '@/constants';
import { Button } from '@/components/ui/Button';
import {
  type BlobState, type ColorSlot, DEFAULT_SLOTS, FigureTracker, ActivityMeter, Background,
  blobAt, detect, hsvToHex, looksLikeSkin, sampleHsv, slotFromSample, autoColors, baseStats, hueDist, hueName, AUTO_NAMES,
} from '@/lib/tracker/detect';
import {
  CORNER_NAMES, SCREEN_CORNERS, type Homography, applyH, gridInfo, homography, mapToScreen,
  samePlace, screenToMap, tokenPosFor,
} from '@/lib/tracker/geometry';
import { type BoardRegion, ScreenModel, boardRegion, protectBaseLike, warpSnap } from '@/lib/tracker/screenModel';
import { assignBlobs, blendLook, describe, LOOK_MATURE, shapeBlobs } from '@/lib/tracker/shape';
import type { Look } from '@/lib/tracker/shape';
import type { Blob, Track } from '@/lib/tracker/detect';
import type { TurnState } from '@/types';

/**
 * `/tracker` — figuretes físiques amb càmera.
 *
 * Obre una càmera, troba les bases de color i diu si cada figureta és quieta, es mou o
 * s'ha perdut (fase 0). Amb el tauler calibrat (les 4 cantonades del monitor clicades al
 * vídeo) i cada color assignat a un jugador, quan una figureta queda quieta en una altra
 * casella mou el seu token amb `TOKEN_MOVE`, com el drag de la pantalla de jugador (fase 1).
 * Veure «Figuretes físiques amb càmera» a `docs/tokens-i-combat.md`.
 */

const STORE_KEY = 'rpg_tracker_v1';
type ViewMode = 'camera' | 'mix' | 'mask';

interface Settings {
  slots: ColorSlot[];
  procW: number;
  minArea: number;
  view: ViewMode;
  deviceId: string;
  res: 720 | 1080;
  /** Cantonades de la imatge del monitor al vídeo (normalitzades 0..1), en l'ordre de `CORNER_NAMES`. */
  corners: Point[] | null;
  /** Mida (px CSS) de la pantalla de jugador del tauler, triada de les que envien `VIEWPORT`. 0 = cap. */
  screenW: number;
  screenH: number;
  /** Amagar la rodona de la pantalla de figures mentre la seva figureta es mou de debò. */
  hideOnMove: boolean;
  /** Ajustar sols els llindars de cada color als canvis de llum (`baseStats`). */
  adaptLight: boolean;
  /**
   * Orientació del calibratge (0..7): quina de les 4 cantonades clicades és la de dalt a l'esquerra
   * i si la imatge va en mirall (`orientCorners`). Es canvia amb un clic fins que quadra.
   */
  orient: number;
  /** Fer servir el tauler buit capturat (`Background`) per ignorar el que ja hi era. */
  useBg: boolean;
  /**
   * Mida d'una base (v5.50): àrea / (amplada del tauler en px)², independent de la resolució de
   * procés. 0 = encara no se sap. Es pren en clicar una base, en «Detectar els colors» i s'aprèn
   * de les figuretes quietes. Una taca de menys de mitja base no pot ser una figureta nova.
   */
  baseFrac: number;
  /** Exposició i balanç de blancs fixos (v5.50); `null` = automàtics. Temps en unitats de la càmera. */
  expoFix: { time: number; temp: number | null } | null;
  /**
   * Com es troben les figuretes (v5.51): `color` = cada slot pel seu color; `shape` = qualsevol
   * taca nova de mida de base (fitxes de paper, colors apagats), i de qui és per on es posa,
   * per continuïtat i pel torn (`lib/tracker/shape.ts`).
   */
  detectMode: 'color' | 'shape';
}

const DEFAULTS: Settings = {
  slots: DEFAULT_SLOTS, procW: 480, minArea: 40, view: 'camera', deviceId: '', res: 1080,
  corners: null, screenW: 0, screenH: 0, hideOnMove: true, adaptLight: true, orient: 0, useBg: true,
  baseFrac: 0, expoFix: null, detectMode: 'color',
};

/** Una taca de figureta ha de fer almenys aquesta fracció d'una base (la resta poden ser trossos de mapa). */
const ANCHOR_FRAC = 0.45;
/**
 * Mida màxima creïble d'una base (fracció de l'amplada del tauler al quadrat): una de 12 % d'ample.
 * Una base de 25 mm en un monitor de 24" en fa un 5 %. Més grossa és un tros de mapa.
 */
const MAX_BASE_FRAC = Math.PI * 0.06 * 0.06;
/** Brillantor (percentil 95 del canal més alt, dins del tauler; v5.54) que busca l'exposició fixa. */
const EXPO_TARGET = 205;

function parseSettings(raw: string): Settings {
  try {
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw) as Partial<Settings>;
    const baseFrac = typeof s.baseFrac === 'number' && s.baseFrac > 0 && s.baseFrac <= MAX_BASE_FRAC ? s.baseFrac : 0;
    return { ...DEFAULTS, ...s, baseFrac, slots: Array.isArray(s.slots) && s.slots.length ? s.slots : DEFAULTS.slots };
  } catch { return DEFAULTS; }
}

interface Status {
  state: BlobState; area: number; extra: number; cx: number; cy: number;
  /** Hi ha una mà a sobre (activitat al voltant). */
  hand: boolean;
  /** Detecció mixta: ja se'n coneix l'aspecte (per distingir-la de les altres). */
  look: boolean;
  /** Es veu aquest fotograma (una figureta «quieta» pot no veure's uns instants). */
  seen: boolean;
}
interface SlotMsg { text: string; color: string }

/**
 * Mida de la pantalla del tauler: la triada a mà; si no, la oberta amb `?tauler=1`; si no, la
 * única que hi hagi.
 */
function tableScreen(s: Settings, screens: { w: number; h: number; tauler: boolean }[]): { W: number; H: number } | null {
  if (s.screenW > 0 && s.screenH > 0) return { W: s.screenW, H: s.screenH };
  const t = screens.find(x => x.tauler) ?? (screens.length === 1 ? screens[0] : null);
  return t ? { W: t.w, H: t.h } : null;
}

/** Enquadrament que mostra la pantalla del tauler: el del mode tauler si està encès, si no el del DM. */
function tableCam(w: TrackerWorld, scr: { W: number; H: number } | null): CamRect | null {
  return (scr ? boardCam(w.board, scr.W, scr.H, w.gridSize) : null) ?? w.cam;
}

/** L'enquadrament del DM ha canviat (pan o zoom) des de l'última sincronització? */
function camMovedSince(a: CamRect | null, b: CamRect | null): boolean {
  if (!a || !b) return false;
  const tol = 0.005 * Math.max(a.w, 1);
  return Math.abs(a.cx - b.cx) > tol || Math.abs(a.cy - b.cy) > tol || Math.abs(a.w - b.w) > tol || Math.abs(a.h - b.h) > tol;
}

const noSubscribe = () => () => {};

/** Fracció de píxels canviats al voltant d'una figureta a partir de la qual hi ha «una mà a sobre». */
const ACTIVITY_FRAC = 0.18;

/**
 * Les 8 orientacions possibles de les 4 cantonades clicades: 4 girs × amb o sense mirall. La de dalt
 * a l'esquerra de la imatge del monitor passa a ser la cantonada `rot`, i el mirall intercanvia
 * esquerra i dreta (càmera girada cap per avall, o cantonades clicades en un altre sentit).
 */
function orientCorners(c: Point[], o: number): Point[] {
  const base = o >= 4 ? [c[1], c[0], c[3], c[2]] : c;
  const rot = o % 4;
  return [0, 1, 2, 3].map(i => base[(i + rot) % 4]);
}

/** Llindars d'un color ajustats a la llum d'ara (per sobre dels del slot, sense desar). */
interface Adapt { hue: number; satMin: number; valMin: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Diferència de to amb signe (−180..180). */
const hueDelta = (a: number, b: number) => ((a - b + 540) % 360) - 180;

/**
 * Slots del jugador (o grup que juga junt) que té el torn. `null` fora de combat. Si el torn és
 * d'un enemic, un conjunt buit: cap fitxa nova no és de ningú.
 */
function turnSlots(turn: TurnState | null, slots: ColorSlot[]): Set<number> | null {
  if (!turn?.active || !turn.order.length) return null;
  const cur = turn.order[turn.turnIndex];
  if (cur === undefined) return null;
  const grp = turn.together?.[String(cur)];
  const ids = new Set((grp ? turn.order.filter(o => turn.together?.[String(o)] === grp) : [cur]).map(String));
  const out = new Set<number>();
  slots.forEach((sl, i) => { if (sl.playerId != null && (ids.has(`pl_${sl.playerId}`) || ids.has(String(sl.playerId)))) out.add(i); });
  return out;
}

/** Restriccions per fixar l'exposició (temps) i, si es pot, el balanç de blancs i l'enfocament. */
function expoConstraints(caps: Record<string, unknown>, time: number, temp: number | null): MediaTrackConstraintSet {
  const c: Record<string, string | number> = { exposureMode: 'manual', exposureTime: time };
  if ((caps.whiteBalanceMode as string[] | undefined)?.includes('manual')) {
    c.whiteBalanceMode = 'manual';
    if (temp !== null && caps.colorTemperature) c.colorTemperature = temp;
  }
  const f = caps.focusMode as string[] | undefined;
  if (f?.includes('manual')) c.focusMode = 'manual';
  return c as MediaTrackConstraintSet;
}

/**
 * Rellotge del bucle de detecció. **No és `requestAnimationFrame`**: el navegador l'atura quan la
 * finestra del tracker queda darrere de la del DM o minimitzada, i a la partida és on serà. Els
 * temporitzadors normals d'una pestanya de fons també s'alenteixen (1 per segon o menys); els d'un
 * *web worker*, no. El worker només fa tic-tac i el bucle corre al fil principal.
 */
function startTicker(fn: () => void, fps: number): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = () => fn();
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const iv = setInterval(fn, Math.round(1000 / fps));
    return () => clearInterval(iv);
  }
}

const STATE_LABEL: Record<BlobState, string> = { quieta: 'quieta', movent: 'es mou', perduda: 'no es veu' };
const STATE_COLOR: Record<BlobState, string> = { quieta: C.ok, movent: C.warn, perduda: C.dim };

export function TrackerView() {
  // Desat al navegador amb `useStoredString` (lectura al client, sense error d'hidratació).
  const [stored, setStored] = useStoredString(STORE_KEY, '');
  const settings = useMemo(() => parseSettings(stored), [stored]);
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  const setSettings = useCallback((fn: (p: Settings) => Settings) => {
    const next = fn(settingsRef.current);
    settingsRef.current = next;
    setStored(JSON.stringify(next));
  }, [setStored]);
  // La càmera només s'obre en una pàgina segura (https o localhost).
  const secure = useSyncExternalStore(noSubscribe, () => window.isSecureContext, () => true);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState<Status[]>([]);
  const [perf, setPerf] = useState({ fps: 0, ms: 0, vw: 0, vh: 0, pw: 0, ph: 0 });
  const [expo, setExpo] = useState<'cap' | 'auto' | 'fix'>('cap');
  const [expoBusy, setExpoBusy] = useState(false);
  const [expoMsg, setExpoMsg] = useState('');
  /** Aprenentatge de la mida de base: candidata d'ara i des de quan és estable. */
  const baseLearnRef = useRef<{ area: number; since: number; ema: number; saved: number }>({ area: 0, since: 0, ema: 0, saved: 0 });
  /** Seguiments del fotograma anterior (detecció per forma: on era cada fitxa i si es veia). */
  const prevTracksRef = useRef<Track[]>([]);
  const shapeLabelsRef = useRef<Uint8Array>(new Uint8Array(0));
  /** Taques de mida de base que no són de ningú (detecció per forma), per a la UI. */
  const strayRef = useRef(0);
  /**
   * Detecció mixta (v5.52): aspecte après de cada fitxa, per slot. Es buida si canvia el jugador
   * del slot o la mida de la imatge processada (les àrees deixen de ser comparables).
   */
  const looksRef = useRef<{ pw: number; who: (number | null)[]; looks: (Look | null)[] }>({ pw: 0, who: [], looks: [] });
  const frameNoRef = useRef(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const procRef = useRef<HTMLCanvasElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<ImageData | null>(null);
  const trackerRef = useRef(new FigureTracker());
  const activityRef = useRef(new ActivityMeter());
  /** Tauler buit (sostracció de fons). Només a la memòria: cal capturar-lo a cada sessió. */
  const bgRef = useRef(new Background());
  const [bgState, setBgState] = useState<{ ready: boolean; capturing: boolean; progress: number }>({ ready: false, capturing: false, progress: 0 });
  const excludeRef = useRef<Uint8Array>(new Uint8Array(0));
  /** Zona del tauler calibrat a la imatge processada (fora d'aquí no es busca res). */
  const regionRef = useRef<BoardRegion | null>(null);
  const regionHomRef = useRef<unknown>(null);
  const fgEffRef = useRef<Uint8Array>(new Uint8Array(0));
  /** Primer pla que en realitat és la pantalla (el model el prediu de la foto d'ara). */
  const screenLikeRef = useRef<Uint8Array>(new Uint8Array(0));
  const fgUpdRef = useRef<Uint8Array>(new Uint8Array(0));
  /**
   * Model pantalla → càmera (v5.48): amb la foto de la pantalla de figures (`FIG_SNAP`), el tauler
   * buit es refà sol quan el mapa canvia. S'ajusta en capturar el tauler buit.
   */
  const modelRef = useRef(new ScreenModel());
  const snapSeqRef = useRef(0);
  const [modelInfo, setModelInfo] = useState<{ ok: boolean; err: number; changed: number; snapAge: number }>({ ok: false, err: 0, changed: 0, snapAge: -1 });
  /** Fins quan es considera que hi ha «una mà a sobre» de cada figureta (ms, `performance.now`). */
  const activityUntilRef = useRef<number[]>([]);
  /** Període de gràcia després de tornar a ensenyar una rodona: que la rodona que apareix no compti com a mà. */
  const graceUntilRef = useRef<number[]>([]);
  const prevHiddenRef = useRef<Set<string>>(new Set());
  /** Adaptació a la llum de cada color (`null` = els llindars del slot). */
  const adaptRef = useRef<(Adapt | null)[]>([]);
  const [adaptView, setAdaptView] = useState<(Adapt | null)[]>([]);
  /** Mode recol·locació: els jugadors posen cada figureta a sobre de la seva rodona; no es mou cap token. */
  const [recol, setRecolState] = useState(false);
  const recolRef = useRef(false);
  const [recolOff, setRecolOff] = useState<string[]>([]);
  const [autoMsg, setAutoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const recolSentRef = useRef(0);
  const recolOkSinceRef = useRef(0);
  /** Rellotge del bucle (`startTicker`): s'atura amb `stopTickRef.current()`. */
  const stopTickRef = useRef<() => void>(() => {});

  // ── Tauler i connexió amb el DM (fase 1) ──────────────────────────────────
  /** Índex de la cantonada que s'espera en calibrar (`null` = no s'està calibrant). */
  const [calibrating, setCalibratingState] = useState<number | null>(null);
  const calibratingRef = useRef<number | null>(null);
  const setCalibrating = useCallback((v: number | null) => { calibratingRef.current = v; setCalibratingState(v); }, []);
  /** Última detecció (per a «Posar els tokens on són les figuretes»). */
  const lastRef = useRef<{ best: (import('@/lib/tracker/detect').Blob | null)[]; states: BlobState[]; anchors: (Point | null)[] } | null>(null);
  const [draftCorners, setDraftCorners] = useState<Point[]>([]);
  const draftRef = useRef<Point[]>([]);
  // Enviar moviments: no es desa (cada sessió comença apagat, per no moure res per sorpresa).
  // «Moure tokens» comença encès (v5.41): la primera posició de cada figureta només és la referència.
  const [sendOn, setSendOn] = useState(true);
  const sendOnRef = useRef(true);
  const [slotMsg, setSlotMsg] = useState<Record<number, SlotMsg>>({});
  const [boardOn, setBoardOn] = useState(false);
  /** On era cada figureta (càmera, 0..1) l'últim cop que es va donar per bona. `null` = encara no se sap. */
  const settledRef = useRef<(Point | null)[]>([]);
  /** Enquadrament del DM quan figuretes i tokens coincidien (per avisar si el DM fa pan o zoom). */
  const camAtSyncRef = useRef<CamRect | null>(null);

  const flashSlot = useCallback((i: number, msg: SlotMsg) => {
    setSlotMsg(p => ({ ...p, [i]: msg }));
    setTimeout(() => setSlotMsg(p => {
      if (p[i] !== msg) return p;
      const rest = { ...p };
      delete rest[i];
      return rest;
    }), 6000);
  }, []);

  const onResult = useCallback((id: string, result: MoveResult) => {
    const i = settingsRef.current.slots.findIndex(sl => sl.playerId != null && `pl_${sl.playerId}` === id);
    if (i < 0) return;
    flashSlot(i, result === 'ok' ? { text: 'token mogut', color: C.ok }
      : result === 'rebutjat' ? { text: 'el DM no ho permet: torna la figureta on era', color: C.enemy }
      : { text: 'el DM no respon', color: C.warn });
  }, [flashSlot]);

  const { world, connected, players, screens, available, moveToken, hideTokens, isPending, placeStatus, snapRef } = useTrackerSync(onResult);
  /** Figuretes vistes almenys un cop des que es va engegar «Moure tokens» (una que no hi és mai no amaga res). */
  const seenRef = useRef<boolean[]>([]);
  const hideSentRef = useRef({ key: '', t: 0 });
  /**
   * Mode recol·locació: s'hi entra sol quan el tauler canvia de lloc (el DM centra el tauler, o fa
   * pan sense mode tauler) i amb el botó. Mentrestant no es mou cap token: la pantalla de figures
   * diu a cada jugador on ha de posar la figureta («Posa-la aquí») i marca les que ja hi són. En
   * sortir, la posició de cada figureta torna a ser la referència.
   */
  const recolOffRef = useRef<string[]>([]);
  const setRecol = useCallback((on: boolean) => {
    recolRef.current = on;
    setRecolState(on);
    recolOkSinceRef.current = 0;
    if (!on) { settledRef.current = []; placeStatus([], [], {}); recolOffRef.current = []; setRecolOff([]); }
  }, [placeStatus]);
  const screensRef = useRef(screens);
  useEffect(() => { screensRef.current = screens; }, [screens]);

  /** Homografia càmera → pantalla (i la inversa, per pintar el tauler sobre el vídeo). */
  const hom = useMemo(() => {
    const c = settings.corners && settings.corners.length === 4 ? orientCorners(settings.corners, settings.orient ?? 0) : null;
    if (!c) return null;
    const fwd = homography(c, SCREEN_CORNERS), inv = homography(SCREEN_CORNERS, c);
    return fwd && inv ? { fwd, inv } : null;
  }, [settings.corners, settings.orient]);
  const homRef = useRef<{ fwd: Homography; inv: Homography } | null>(null);
  useEffect(() => { homRef.current = hom; }, [hom]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices(all.filter(d => d.kind === 'videoinput'));
  }, []);

  const stop = useCallback(() => {
    stopTickRef.current();
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setRunning(false);
    // Sense càmera no es veu cap figureta: la pantalla de figures torna a ensenyar tots els tokens.
    hideTokens([]);
    hideSentRef.current = { key: '', t: 0 };
  }, [hideTokens]);

  useEffect(() => stop, [stop]);

  const loop = useCallback(() => {
    const video = videoRef.current, overlay = overlayRef.current;
    let frames = 0, acc = 0, t0 = performance.now(), lastUi = 0;
    const step = () => {
      if (!video || !overlay || video.readyState < 2 || !video.videoWidth) return;
      const s = settingsRef.current;
      const vw = video.videoWidth, vh = video.videoHeight;
      const pw = Math.min(s.procW, vw), ph = Math.round((pw * vh) / vw);
      const proc = (procRef.current ??= document.createElement('canvas'));
      if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
      const pctx = proc.getContext('2d', { willReadFrequently: true });
      if (!pctx) return;

      const tStart = performance.now();
      pctx.drawImage(video, 0, 0, pw, ph);
      const img = pctx.getImageData(0, 0, pw, ph);
      frameRef.current = img;
      // Llindars efectius: els del slot, ajustats a la llum d'ara si l'adaptació està encesa.
      const eff = s.slots.map((sl, i) => (s.adaptLight && adaptRef.current[i] ? { ...sl, ...adaptRef.current[i]! } : sl));
      // Zona del tauler calibrat (es refà si canvia la calibració o la resolució de procés).
      const hmNow = homRef.current;
      if (!hmNow) { regionRef.current = null; regionHomRef.current = null; }
      else if (regionHomRef.current !== hmNow || regionRef.current?.w !== pw || regionRef.current?.h !== ph) {
        regionRef.current = boardRegion(hmNow.fwd, hmNow.inv, pw, ph, `${pw}x${ph}|${hmNow.fwd.join(',')}`);
        regionHomRef.current = hmNow;
        if (modelRef.current.regionKey && modelRef.current.regionKey !== regionRef.current.key) modelRef.current.clear();
      }
      const region = regionRef.current;
      // Tauler buit: mentre es captura, s'hi afegeix el fotograma; si ja n'hi ha, el primer pla.
      const bg = bgRef.current;
      const snap = snapRef.current;
      if (bg.capturing && bg.feed(img.data, pw, ph, tStart)) {
        setBgState({ ready: true, capturing: false, progress: 1 });
        // El que s'havia seguit abans (potser coses del mapa) ja no val: es torna a començar.
        trackerRef.current = new FigureTracker();
        settledRef.current = [];
        // Model pantalla → càmera amb la foto de la pantalla d'aquest moment (si n'hi ha de recent).
        const model = modelRef.current;
        model.clear();
        if (region && snap && Date.now() - snap.t < 10_000 && bg.mean) {
          model.fit(bg.mean, warpSnap(snap, region), region);
          snapSeqRef.current = snap.seq;
        }
      }
      // La pantalla mostra una altra cosa: el tauler buit es refà on ha canviat.
      let changedNow = -1;
      if (region && snap && bg.ready && !bg.capturing && modelRef.current.ready && snap.seq !== snapSeqRef.current) {
        snapSeqRef.current = snap.seq;
        changedNow = modelRef.current.apply(bg, warpSnap(snap, region), region);
        // El mapa canvia sota les figuretes (pan, zoom): això també canvia píxels al voltant de
        // cada base, però no és cap mà. Gràcia com quan torna a sortir una rodona.
        if (changedNow > 0.003) s.slots.forEach((_, i) => { graceUntilRef.current[i] = Math.max(graceUntilRef.current[i] ?? 0, tStart + 1500); });
      }
      const fg = s.useBg && bg.ready && !bg.capturing ? bg.mask(img.data, pw, ph) : null;
      // Primer pla que és la pantalla mateixa (fons endarrerit): ni compta ni es protegeix.
      let screenLike: Uint8Array | null = null;
      if (fg && region && modelRef.current.ready) {
        if (screenLikeRef.current.length !== pw * ph) screenLikeRef.current = new Uint8Array(pw * ph);
        screenLike = screenLikeRef.current;
        modelRef.current.screenLike(img.data, fg, region, screenLike);
      }
      // Fora del tauler calibrat no hi pot haver cap base (la taula, la mà que espera…).
      let fgEff = fg;
      if (region) {
        const n = pw * ph;
        if (fgEffRef.current.length !== n) fgEffRef.current = new Uint8Array(n);
        const out = fgEffRef.current, ins = region.inside;
        if (fg && screenLike) for (let p = 0; p < n; p++) out[p] = fg[p] & ins[p] & (screenLike[p] ^ 1);
        else if (fg) for (let p = 0; p < n; p++) out[p] = fg[p] & ins[p];
        else out.set(ins);
        fgEff = out;
      }
      // Càmera → mapa (també per saber quin token hi ha sota una fitxa).
      const w = world.current;
      const hm = homRef.current;
      const scr = tableScreen(s, screensRef.current);
      const cam = tableCam(w, scr);
      const g = gridInfo(w.gridSize, w.gridOriginX, w.gridOriginY, w.gridSnap);
      const toMap = hm && scr && cam
        ? (p: Point) => { const q = applyH(hm.fwd, p); return { map: screenToMap(q.x, q.y, scr.W, scr.H, cam), inside: q.x >= -0.02 && q.x <= 1.02 && q.y >= -0.02 && q.y <= 1.02 }; }
        : null;
      const shape = s.detectMode === 'shape';
      const isId = s.slots.map(sl => sl.enabled && sl.playerId != null && w.players.some(p => p.id === sl.playerId));
      // Mida d'una base en px d'aquesta imatge (si se sap): les taques de menys de mitja base no
      // poden començar una figureta (trossos de mapa del mateix color). Per forma i sense mida
      // apresa: la de la rodona d'un token a la pantalla (les fitxes hi van a sobre).
      let baseArea = region && s.baseFrac > 0 ? s.baseFrac * region.widthPx * region.widthPx : 0;
      if (!baseArea && shape && region && scr && cam) {
        const i = isId.findIndex(Boolean);
        if (i >= 0) {
          const R = w.tokenSize[`pl_${s.slots[i].playerId}`] ?? 22;
          const sc = Math.min(scr.W / Math.max(cam.w, 1e-6), scr.H / Math.max(cam.h, 1e-6));
          const d = ((2 * R * sc) / scr.W) * region.widthPx;
          // Una fitxa sol ser més petita que la rodona (els papers de la prova real, la meitat): 0,6×.
          baseArea = Math.min(0.6 * (Math.PI / 4) * d * d, MAX_BASE_FRAC * region.widthPx * region.widthPx);
        }
      }
      const minAnchor = baseArea * ANCHOR_FRAC;
      let res: { all: Blob[][]; extra: number[]; labels: Uint8Array };
      // Taques i propietaris d'aquest fotograma (detecció mixta), per aprendre'n l'aspecte.
      let shapeRes: { sb: ReturnType<typeof shapeBlobs>; owner: number[] } | null = null;
      const LK = looksRef.current;
      if (LK.pw !== pw) { LK.pw = pw; LK.who = []; LK.looks = []; }
      s.slots.forEach((sl, i) => { if (LK.who[i] !== (sl.playerId ?? null)) { LK.who[i] = sl.playerId ?? null; LK.looks[i] = null; } });
      if (!shape) res = detect(img.data, pw, ph, eff, s.minArea, { fg: fgEff });
      else {
        const n = pw * ph;
        if (shapeLabelsRef.current.length !== n) shapeLabelsRef.current = new Uint8Array(n);
        const labels = shapeLabelsRef.current;
        labels.fill(0);
        res = { all: s.slots.map(() => []), extra: s.slots.map(() => 0), labels };
        strayRef.current = 0;
        // Sense tauler buit no se sap què és nou: per forma no es pot buscar res.
        if (fg && fgEff && region && baseArea > 0) {
          const sb = shapeBlobs(fgEff, img.data, pw, ph, minAnchor, baseArea * 2.5);
          const prev = prevTracksRef.current;
          const onToken = (b: { cx: number; cy: number }) => {
            if (!toMap) return [];
            const m = toMap({ x: b.cx, y: b.cy });
            if (!m.inside) return [];
            const out: number[] = [];
            s.slots.forEach((sl, i) => {
              if (!isId[i]) return;
              const id = `pl_${sl.playerId}`, at = w.pos[id], R = w.tokenSize[id] ?? 22;
              if (at && Math.hypot(m.map.x - (at.x + R), m.map.y - (at.y + R)) < R * 1.2) out.push(i);
            });
            return out;
          };
          const { all, owner } = assignBlobs(sb.blobs, {
            w: pw, h: ph, active: isId,
            ref: s.slots.map((_, i) => prev[i]?.pos ?? prev[i]?.anchor ?? null),
            missing: s.slots.map((_, i) => !prev[i]?.blob),
            onToken, turn: turnSlots(w.turn, s.slots),
            color: s.slots.map(sl => ({ hue: sl.hue, sat: sl.satMin })),
            maxStep: Math.max(6, 1.2 * Math.sqrt(baseArea)),
            looks: s.slots.map((_, i) => { const l = LK.looks[i]; return l && l.n >= LOOK_MATURE ? l : null; }),
            look: j => describe(img.data, pw, sb.comp, j + 1, sb.blobs[j]),
          });
          shapeRes = { sb, owner };
          res.all = all;
          strayRef.current = owner.filter(o => o < 0).length;
          for (let p = 0; p < n; p++) { const c = sb.comp[p]; if (c > 0 && owner[c - 1] >= 0) labels[p] = owner[c - 1] + 1; }
        }
      }
      const tracks = trackerRef.current.update(res.all, tStart, minAnchor);
      prevTracksRef.current = tracks;
      const chosen = tracks.map(t => t.blob);
      const states = tracks.map(t => t.state);
      lastRef.current = { best: chosen, states, anchors: tracks.map(t => t.anchor) };
      // Mà (o figureta agafada) al voltant de cada figureta assignada: canvis bruscos de brillantor.
      const act = activityRef.current.measure(img.data, pw, ph, s.slots.map((sl, i) => {
        const a = tracks[i].anchor ?? tracks[i].pos;
        if (!a || !sl.enabled || sl.playerId == null) return null;
        return { x: a.x, y: a.y, r: Math.max(Math.sqrt(Math.max(tracks[i].area, 1) / Math.PI) * 2.5, pw * 0.04) };
      }), tStart);
      act.forEach((f, i) => {
        if (f !== null && f > ACTIVITY_FRAC && (graceUntilRef.current[i] ?? 0) < tStart) activityUntilRef.current[i] = tStart + 700;
      });
      const active = s.slots.map((_, i) => (activityUntilRef.current[i] ?? 0) > tStart);
      // Aspecte de cada fitxa (detecció mixta): s'aprèn de les quietes, sense mà a sobre i de mida
      // de base (ni tapades a mitges ni enganxades a una altra), un de cada 3 fotogrames.
      if (shapeRes && frameNoRef.current++ % 3 === 0) {
        const { sb, owner } = shapeRes;
        owner.forEach((i, j) => {
          if (i < 0 || tracks[i]?.state !== 'quieta' || active[i]) return;
          const b = sb.blobs[j];
          if (b.area < baseArea * 0.6 || b.area > baseArea * 1.6) return;
          LK.looks[i] = blendLook(LK.looks[i], describe(img.data, pw, sb.comp, j + 1, b));
        });
      }

      // ── El tauler buit s'adapta a poc a poc (llum, pantalla), menys on hi ha figuretes ──
      if (fg) {
        const n = pw * ph;
        if (excludeRef.current.length !== n) excludeRef.current = new Uint8Array(n);
        const ex = excludeRef.current;
        ex.fill(0);
        tracks.forEach((tr, i) => {
          if (!s.slots[i]?.enabled) return;
          // Una taca més petita que mitja base no es protegeix: si és un tros de mapa, el fons
          // l'ha de poder aprendre (abans quedava protegit i continuava sortint per sempre).
          if (minAnchor > 0 && tr.area < minAnchor) return;
          const a = tr.anchor ?? tr.pos;
          if (!a) return;
          const r = Math.max(Math.sqrt(Math.max(tr.area, 1) / Math.PI) * 2.5, pw * 0.04) + 3;
          const cx = a.x * pw, cy = a.y * ph;
          for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(ph - 1, Math.ceil(cy + r)); y++)
            for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(pw - 1, Math.ceil(cx + r)); x++)
              if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) ex[y * pw + x] = 1;
        });
        // El que és la pantalla mateixa s'aprèn de pressa (com si no fos primer pla), encara que
        // un color s'hi hagi enganxat: si no, una taca del mapa presa per figureta no marxava mai.
        let fgUpd = fg;
        if (screenLike) {
          if (fgUpdRef.current.length !== n) fgUpdRef.current = new Uint8Array(n);
          fgUpd = fgUpdRef.current;
          for (let p = 0; p < n; p++) { fgUpd[p] = fg[p] & (screenLike[p] ^ 1); if (screenLike[p]) ex[p] = 0; }
        }
        // I tampoc les taques noves que semblen una base, encara que no siguin de cap color
        // configurat: si no, el fons se les menjava i ja no es podien detectar mai més.
        // Per forma, també les taques sense color (una fitxa de paper que encara no és de ningú).
        if (region) protectBaseLike(fgUpd, img.data, region, s.minArea, ex, baseArea, shape ? 0 : 0.15);
        // Primer pla no protegit (ni figureta ni cosa de mida de base): s'aprèn en ~10 s.
        bg.update(img.data, pw, ph, fgUpd, ex, 0.01, 0.003);
      }

      // ── Mida de base (v5.50) ──
      // De les figuretes quietes, a la vista, sense mà i rodones. Si encara no se sap, la més grossa
      // que es mantingui 1,5 s; si ja se sap, només afina amb les que s'hi assemblen (±40 %). Només
      // amb el tauler buit capturat: sense, tot el terra del mapa pot ser una «taca» enorme.
      if (region && fg) {
        const L = baseLearnRef.current;
        const learned = s.baseFrac > 0 ? s.baseFrac * region.widthPx * region.widthPx : 0;
        let cand = 0;
        tracks.forEach((tr, i) => {
          const b = tr.blob;
          if (!b || tr.state !== 'quieta' || active[i] || !s.slots[i]?.enabled) return;
          const bw = b.maxX - b.minX + 1, bh = b.maxY - b.minY + 1;
          if (Math.max(bw, bh) > 1.5 * Math.min(bw, bh) || b.area < 0.5 * bw * bh) return;
          // (Per forma, sense mida apresa `baseArea` és la provisional de la rodona: no compta com a sabuda.)
          if (learned > 0 ? b.area < learned * 0.6 || b.area > learned * 1.4 : b.area < Math.max(30, s.minArea * 2)) return;
          if (b.area > MAX_BASE_FRAC * region.widthPx * region.widthPx) return;
          cand = Math.max(cand, b.area);
        });
        const W2 = region.widthPx * region.widthPx;
        if (!(learned > 0)) {
          if (cand && L.area && Math.abs(cand - L.area) < L.area * 0.25) {
            if (tStart - L.since > 1500) { L.ema = cand; L.saved = cand / W2; L.area = 0; setSettings(p => ({ ...p, baseFrac: cand / W2 })); }
          } else { L.area = cand; L.since = tStart; }
        } else if (cand) {
          L.ema = L.ema > 0 ? L.ema * 0.995 + cand * 0.005 : learned;
          const f = L.ema / W2;
          if (Math.abs(f - s.baseFrac) > s.baseFrac * 0.1 && tStart - L.since > 5000) { L.since = tStart; setSettings(p => ({ ...p, baseFrac: f })); }
        }
      }

      // ── Adaptació a la llum (v5.40) ──
      // Amb la figureta quieta, a la vista i sense cap mà a sobre, es mira com es veu ara la seva base
      // i els llindars s'hi acosten a poc a poc: saturació i brillantor mínimes al 55 % i 45 % del que
      // es veu, i el to a ±8° com a màxim del triat (no pot anar derivant cap al color del mapa).
      if (s.adaptLight && !shape) {
        tracks.forEach((tr, i) => {
          const base = s.slots[i];
          if (!base?.enabled || tr.state !== 'quieta' || !tr.blob || active[i]) return;
          const st = baseStats(img.data, pw, ph, tr.blob, eff[i]);
          if (!st) return;
          const cur = adaptRef.current[i] ?? { hue: base.hue, satMin: base.satMin, valMin: base.valMin };
          const k = 0.03;
          const hueT = (base.hue + clamp(hueDelta(st.hue, base.hue), -8, 8) + 360) % 360;
          adaptRef.current[i] = {
            hue: (cur.hue + hueDelta(hueT, cur.hue) * k + 360) % 360,
            satMin: cur.satMin + (clamp(st.sat * 0.55, 0.15, 0.8) - cur.satMin) * k,
            valMin: cur.valMin + (clamp(st.val * 0.45, 0.08, 0.8) - cur.valMin) * k,
          };
        });
      }
      const ms = performance.now() - tStart;

      // ── Enviament de moviments ──
      if (toMap && sendOnRef.current && !recolRef.current) {
        tracks.forEach((tr, i) => {
          const sl = s.slots[i];
          // Només figuretes quietes i a la vista (si s'ha perdut, encara és «quieta» però sense taca).
          if (!tr.blob || !tr.anchor || !sl?.enabled || sl.playerId == null || tr.state !== 'quieta') return;
          const id = `pl_${sl.playerId}`;
          if (!w.players.some(p => p.id === sl.playerId)) return;
          const cur = { x: tr.anchor.x, y: tr.anchor.y };
          const now = toMap(cur);
          if (!now.inside) return; // fora del tauler (a la vora de la taula, a la mà…)
          const R = w.tokenSize[id] ?? 22;
          const prev = settledRef.current[i];
          settledRef.current[i] = cur;
          // Primer cop que es veu quieta: només es pren com a referència. Es mou el token quan
          // la figureta canvia de casella respecte d'on era (no quan el DM mou el token a mà).
          if (!prev || samePlace(toMap(prev).map, now.map, g, R)) return;
          const target = tokenPosFor(now.map, R, g);
          // S'envia encara que el token ja hi sigui: si el DM l'havia rebutjat, la figureta que
          // torna al seu lloc li treu l'avís de moviment pendent.
          moveToken(id, target.x, target.y);
        });
      }

      // ── Pantalla de figures: amagar el token d'una figureta que es mou ──
      // Només quan hi ha moviment DE DEBÒ: la taca s'ha allunyat de la seva àncora, o hi ha una mà
      // a sobre (molts píxels canvien de cop), i fins que el DM contesta. Una figureta que la
      // càmera perd uns instants sense que res es mogui NO amaga la rodona (abans parpellejava).
      {
        const hide: string[] = [];
        if (sendOnRef.current && s.hideOnMove && !recolRef.current) {
          chosen.forEach((b, i) => { if (b) seenRef.current[i] = true; });
          s.slots.forEach((sl, i) => {
            if (!sl.enabled || sl.playerId == null || !seenRef.current[i]) return;
            const id = `pl_${sl.playerId}`;
            // Una fitxa que és a sobre de la seva pròpia rodona (començar, recol·locar, o just després
            // que el token l'hagi seguit) no l'amaga: una fitxa de paper deixa veure el que té a sota i,
            // en treure-li la rodona, canviava d'aspecte, semblava que es movia i la rodona anava i
            // venia sense parar (v5.53).
            const b = chosen[i], at = w.pos[id];
            if (states[i] === 'movent' && !active[i] && !isPending(id) && b && at && toMap) {
              const m = toMap({ x: b.cx, y: b.cy }), R = w.tokenSize[id] ?? 22;
              if (m.inside && Math.hypot(m.map.x - (at.x + R), m.map.y - (at.y + R)) < R * 1.2) return;
            }
            if (states[i] === 'movent' || active[i] || isPending(id)) hide.push(id);
          });
        }
        // Una rodona que torna a sortir canvia píxels sota la figureta: gràcia d'1 s per a la mà.
        const nowHidden = new Set(hide);
        s.slots.forEach((sl, i) => {
          const id = sl.playerId != null ? `pl_${sl.playerId}` : '';
          if (id && prevHiddenRef.current.has(id) && !nowHidden.has(id)) graceUntilRef.current[i] = tStart + 1000;
        });
        prevHiddenRef.current = nowHidden;
        const key = hide.sort().join(',');
        const now = performance.now();
        if (key !== hideSentRef.current.key || (hide.length > 0 && now - hideSentRef.current.t > 1000)) {
          hideTokens(hide);
          hideSentRef.current = { key, t: now };
        }
      }

      // ── Recol·locació: quines figuretes ja són a sobre de la seva rodona ──
      if (recolRef.current) {
        const off: string[] = [], ok: string[] = [];
        const where: Record<string, { x: number; y: number }> = {};
        s.slots.forEach((sl, i) => {
          if (!sl.enabled || sl.playerId == null || !w.players.some(p => p.id === sl.playerId)) return;
          const id = `pl_${sl.playerId}`, at = w.pos[id];
          if (!at) return;
          const R = w.tokenSize[id] ?? 22, tc = { x: at.x + R, y: at.y + R };
          const tr = tracks[i];
          let good = false;
          if (toMap && tr.state === 'quieta' && tr.anchor) {
            const m = toMap(tr.anchor);
            good = m.inside && samePlace(m.map, tc, g, R);
            if (!good && m.inside) where[id] = m.map;
          }
          (good ? ok : off).push(id);
        });
        recolOffRef.current = off;
        if (tStart - recolSentRef.current > 400) { placeStatus(off, ok, where); recolSentRef.current = tStart; }
        // Totes al seu lloc durant 1 s: s'ha acabat.
        if (off.length === 0 && ok.length > 0) {
          if (!recolOkSinceRef.current) recolOkSinceRef.current = tStart;
          else if (tStart - recolOkSinceRef.current > 1000) setRecol(false);
        } else recolOkSinceRef.current = 0;
      }

      // Capa de dibuix a 2× la imatge processada (prou nítida per a les etiquetes).
      const ow = pw * 2, oh = ph * 2;
      if (overlay.width !== ow || overlay.height !== oh) { overlay.width = ow; overlay.height = oh; }
      const octx = overlay.getContext('2d');
      if (!octx) return;
      octx.clearRect(0, 0, ow, oh);
      if (s.view !== 'camera') {
        const mask = (maskRef.current ??= document.createElement('canvas'));
        if (mask.width !== pw || mask.height !== ph) { mask.width = pw; mask.height = ph; }
        const mctx = mask.getContext('2d');
        if (mctx) {
          const out = mctx.createImageData(pw, ph);
          const rgb = s.slots.map(sl => [1, 3, 5].map(i => parseInt(sl.swatch.slice(i, i + 2), 16)));
          for (let p = 0, k = 0; p < res.labels.length; p++, k += 4) {
            const lab = res.labels[p];
            if (lab === 0) {
              // Primer pla sense color de base (mans, coses noves): gris fosc, per veure què hi ha de «nou».
              if (fg && fg[p]) { out.data[k] = 70; out.data[k + 1] = 70; out.data[k + 2] = 70; out.data[k + 3] = 255; }
              else out.data[k + 3] = s.view === 'mask' ? 255 : 0;
              continue;
            }
            const c = rgb[lab - 1];
            out.data[k] = c[0]; out.data[k + 1] = c[1]; out.data[k + 2] = c[2]; out.data[k + 3] = 255;
          }
          mctx.putImageData(out, 0, 0);
          octx.imageSmoothingEnabled = false;
          if (s.view === 'mix') { octx.fillStyle = 'rgba(0,0,0,0.55)'; octx.fillRect(0, 0, ow, oh); }
          octx.drawImage(mask, 0, 0, ow, oh);
        }
      }
      drawBoard(octx, ow, oh, {
        corners: calibratingRef.current !== null ? draftRef.current : s.corners && s.corners.length === 4 ? orientCorners(s.corners, s.orient ?? 0) : s.corners,
        closed: calibratingRef.current === null,
        inv: hm?.inv ?? null, scr, cam, g,
        tokens: w.players.filter(p => p.visible !== false).map(p => {
          const id = `pl_${p.id}`, at = w.pos[id], R = w.tokenSize[id] ?? 22;
          return at ? { name: p.name, color: p.color, c: { x: at.x + R, y: at.y + R } } : null;
        }).filter(t => t !== null),
      });
      octx.lineWidth = 3;
      octx.lineJoin = 'round';
      octx.font = `bold ${FS.xl}px sans-serif`;
      // Cercle taronja: «mà a sobre» d'aquesta figureta (activitat).
      tracks.forEach((tr, i) => {
        const a = tr.anchor ?? tr.pos;
        if (!active[i] || !a) return;
        octx.strokeStyle = C.warn; octx.lineWidth = 3; octx.setLineDash([6, 6]);
        const r = Math.max(Math.sqrt(Math.max(tr.area, 1) / Math.PI) * 2.5, pw * 0.04) * 2;
        octx.beginPath(); octx.arc(a.x * ow, a.y * oh, r, 0, Math.PI * 2); octx.stroke();
        octx.setLineDash([]);
      });
      chosen.forEach((b, i) => {
        if (!b) return;
        const sl = s.slots[i];
        const st = states[i];
        octx.strokeStyle = sl.swatch;
        octx.setLineDash(st === 'quieta' ? [] : [8, 6]);
        octx.strokeRect(b.minX * 2 - 4, b.minY * 2 - 4, (b.maxX - b.minX) * 2 + 8, (b.maxY - b.minY) * 2 + 8);
        octx.setLineDash([]);
        octx.beginPath(); octx.arc(b.x * 2, b.y * 2, 5, 0, Math.PI * 2);
        octx.fillStyle = '#fff'; octx.fill();
        octx.fillStyle = sl.swatch;
        octx.strokeStyle = '#000'; octx.lineWidth = 4;
        const who = sl.playerId != null ? w.players.find(p => p.id === sl.playerId)?.name : undefined;
        const label = `${who ?? sl.name}${res.extra[i] ? ` +${res.extra[i]}` : ''}`;
        octx.strokeText(label, b.maxX * 2 + 10, b.minY * 2 + FS.xl);
        octx.fillText(label, b.maxX * 2 + 10, b.minY * 2 + FS.xl);
        octx.lineWidth = 3;
      });

      frames++; acc += ms;
      const now = performance.now();
      if (now - lastUi > 200) {
        lastUi = now;
        if (bg.capturing) setBgState({ ready: bg.ready, capturing: true, progress: bg.progress });
        // Només en desenvolupament: quina part del tauler és primer pla (per a les proves automàtiques).
        if (process.env.NODE_ENV !== 'production' && region && fgEff) {
          let f = 0, t = 0;
          for (let p = 0; p < fgEff.length; p++) if (region.inside[p]) { t++; f += fgEff[p]; }
          (window as unknown as { __tracker?: unknown }).__tracker = { fgFrac: t ? f / t : 0, model: modelRef.current.ready, err: modelRef.current.err };
        }
        {
          const md = modelRef.current, sn = snapRef.current;
          const nx = { ok: md.ready, err: Math.round(md.err * 10) / 10, changed: changedNow >= 0 ? changedNow : -1, snapAge: sn ? Math.round((Date.now() - sn.t) / 1000) : -1 };
          setModelInfo(p => (p.ok === nx.ok && p.err === nx.err && (nx.changed < 0 || p.changed === nx.changed) && p.snapAge === nx.snapAge ? p : { ...nx, changed: nx.changed >= 0 ? nx.changed : p.changed }));
        }
        setStatus(chosen.map((b, i) => ({ state: states[i], area: b?.area ?? 0, extra: res.extra[i], cx: b?.cx ?? 0, cy: b?.cy ?? 0, hand: active[i], seen: !!b, look: (looksRef.current.looks[i]?.n ?? 0) >= LOOK_MATURE })));
        if (sendOnRef.current && !camAtSyncRef.current && cam && scr) camAtSyncRef.current = cam;
        // El tauler ha canviat de lloc: les figuretes ja no són a sobre dels seus tokens → recol·locació.
        if (sendOnRef.current && !recolRef.current && camMovedSince(camAtSyncRef.current, cam)) { camAtSyncRef.current = cam; setRecol(true); }
        setRecolOff(prev => (prev.join() === recolOffRef.current.join() ? prev : recolOffRef.current));
        setAdaptView(prev => {
          const nx = adaptRef.current.map(a => (a ? { ...a } : null));
          return prev.length === nx.length && prev.every((p, i) => (!p && !nx[i]) || (p && nx[i] && Math.abs(p.satMin - nx[i]!.satMin) < 0.005 && Math.abs(p.valMin - nx[i]!.valMin) < 0.005)) ? prev : nx;
        });
        setBoardOn(!!w.board?.on);
      }
      if (now - t0 > 1000) {
        setPerf({ fps: Math.round((frames * 1000) / (now - t0)), ms: Math.round((acc / frames) * 10) / 10, vw, vh, pw, ph });
        frames = 0; acc = 0; t0 = now;
      }
    };
    stopTickRef.current();
    stopTickRef.current = startTicker(step, 30);
  }, [world, moveToken, hideTokens, isPending, placeStatus, setRecol, snapRef, setSettings]);

  const start = useCallback(async () => {
    setError('');
    stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Aquest navegador no deixa obrir la càmera aquí. Obre la pàgina per http://localhost:3001/tracker al PC on hi ha la càmera.');
      return;
    }
    const s = settingsRef.current;
    const size = s.res === 1080 ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { ...size, ...(s.deviceId ? { deviceId: { exact: s.deviceId } } : {}) },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setRunning(true);
      await refreshDevices();
      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
      const modes = caps.exposureMode as string[] | undefined;
      setExpo(modes?.includes('single-shot') || modes?.includes('manual') ? 'auto' : 'cap');
      // Exposició fixada en una sessió anterior: es torna a posar igual (el tauler buit capturat
      // amb aquesta exposició continua valent).
      if (s.expoFix && modes?.includes('manual') && caps.exposureTime) {
        try {
          await track.applyConstraints({ advanced: [expoConstraints(caps, s.expoFix.time, s.expoFix.temp)] });
          setExpo('fix');
        } catch { /* es queda en automàtica */ }
      }
      const id = track.getSettings().deviceId;
      if (id && id !== s.deviceId) setSettings(p => ({ ...p, deviceId: id }));
      trackerRef.current = new FigureTracker();
      activityRef.current = new ActivityMeter();
      loop();
    } catch (e) {
      const name = (e as Error).name;
      setError(
        name === 'NotAllowedError' ? 'Permís de càmera denegat. Torna-l\'hi a donar a la icona de la barra d\'adreces.'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No es troba aquesta càmera. Tria\'n una altra a la llista.'
        : name === 'NotReadableError' ? 'La càmera la fa servir una altra aplicació.'
        : `No s'ha pogut obrir la càmera (${name}).`,
      );
    }
  }, [stop, loop, refreshDevices, setSettings]);

  /** Brillantor del tauler: percentil 99 del canal més alt dels píxels de dins (o de tota la imatge). */
  const boardBrightness = useCallback((): number | null => {
    const img = frameRef.current;
    if (!img) return null;
    const r = regionRef.current, ins = r && r.w === img.width && r.h === img.height ? r.inside : null;
    const hist = new Uint32Array(256);
    let n = 0;
    for (let p = 0, k = 0; p < img.width * img.height; p++, k += 4) {
      if (ins && !ins[p]) continue;
      hist[Math.max(img.data[k], img.data[k + 1], img.data[k + 2])]++; n++;
    }
    if (!n) return null;
    // Percentil 95 (v5.54; abans 99): l'1–3 % més clar són les rodones blanques dels tokens i, si
    // manen elles, la resta queda tan fosca (terra a ~50) que un paper sobre el mapa només en
    // difereix ~15 nivells i el tauler buit no el veu. Que les rodones cremin no fa res: un paper a sobre
    // continua sent molt més fosc que la rodona.
    let acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.05) return v; }
    return 0;
  }, []);

  /**
   * Exposició i balanç de blancs. Si la càmera ajusta sola, els colors de les bases canvien quan
   * entra una mà o canvia el mapa. A més, en automàtica la càmera mira tota la imatge (la taula
   * fosca) i **crema la pantalla**: el mapa i les bases surten gairebé blancs, amb colors pàl·lids
   * que s'assemblen (la fusta del mapa passava per una base groga). «Fixa» (v5.50) busca el temps
   * d'exposició amb què el tauler queda clar però sense cremar (`EXPO_TARGET`) i fixa també el
   * balanç de blancs. Com que la imatge canvia, el tauler buit s'ha de tornar a capturar.
   */
  const setExposure = useCallback(async (fix: boolean) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
    const modes = (caps.exposureMode as string[] | undefined) ?? [];
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const resetBg = () => {
      bgRef.current.clear(); modelRef.current.clear();
      setBgState({ ready: false, capturing: false, progress: 0 });
      trackerRef.current = new FigureTracker();
      settledRef.current = [];
      looksRef.current = { pw: 0, who: [], looks: [] };
    };
    setError('');
    try {
      if (!fix) {
        const c: Record<string, string> = {};
        for (const k of ['exposureMode', 'whiteBalanceMode', 'focusMode']) if ((caps[k] as string[] | undefined)?.includes('continuous')) c[k] = 'continuous';
        await track.applyConstraints({ advanced: [c as MediaTrackConstraintSet] });
        setSettings(p => ({ ...p, expoFix: null }));
        setExpo('auto');
        if (bgRef.current.ready) { resetBg(); setExpoMsg('Exposició automàtica. Torna a capturar el tauler buit (sense figuretes).'); }
        return;
      }
      const range = caps.exposureTime as { min: number; max: number; step?: number } | undefined;
      if (!modes.includes('manual') || !range) {
        // Sense temps manual: que s'ajusti un cop i es quedi (com abans de la v5.50).
        const c: Record<string, string> = {};
        for (const k of ['exposureMode', 'whiteBalanceMode', 'focusMode']) {
          const l = caps[k] as string[] | undefined;
          const m = l?.includes('single-shot') ? 'single-shot' : l?.includes('manual') ? 'manual' : undefined;
          if (m) c[k] = m;
        }
        await track.applyConstraints({ advanced: [c as MediaTrackConstraintSet] });
        setExpo('fix');
        return;
      }
      setExpoBusy(true);
      setExpoMsg('Buscant l\'exposició…');
      const cur = track.getSettings() as MediaTrackSettings & { exposureTime?: number; colorTemperature?: number };
      const temp = typeof cur.colorTemperature === 'number' ? cur.colorTemperature : null;
      const step = range.step || 1;
      const snapT = (t: number) => clamp(Math.round(t / step) * step, range.min, range.max);
      let t = snapT(cur.exposureTime ?? (range.min + range.max) / 8);
      let got: number | null = null;
      for (let it = 0; it < 7; it++) {
        await track.applyConstraints({ advanced: [expoConstraints(caps, t, temp)] });
        await sleep(700);
        got = boardBrightness();
        if (got === null) break;
        if (got >= EXPO_TARGET - 20 && got <= EXPO_TARGET + 15) break;
        // Cremat (255): no se sap quant sobra, es parteix per la meitat. Si no, proporcional.
        const nt = snapT(t * (got >= 250 ? 0.5 : clamp(EXPO_TARGET / Math.max(got, 1), 0.5, 2)));
        if (nt === t) break;
        t = nt;
      }
      // La càmera arrodoneix el temps als seus valors (sovint potències de 2): es desa el que fa servir.
      const real = (track.getSettings() as { exposureTime?: number }).exposureTime;
      if (typeof real === 'number' && real > 0) t = real;
      setSettings(p => ({ ...p, expoFix: { time: t, temp } }));
      setExpo('fix');
      const had = bgRef.current.ready;
      resetBg();
      setExpoMsg(`Exposició fixada (temps ${Math.round(t)}${got !== null ? `, brillantor del tauler ${got}` : ''}).${had ? ' Ara torna a capturar el tauler buit (sense figuretes)' : ' Ara captura el tauler buit (sense figuretes)'} i, si els colors de les bases han canviat, torna a detectar-los.`);
    } catch {
      setError('La càmera no ha acceptat fixar l\'exposició. Fixa-la des de l\'app de la càmera (Camo, DroidCam…).');
    } finally {
      setExpoBusy(false);
    }
  }, [boardBrightness, setSettings]);

  const onVideoClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const img = frameRef.current;
    if (!img) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (calibratingRef.current !== null) {
      const pt = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      const next = [...draftRef.current, pt];
      draftRef.current = next;
      setDraftCorners(next);
      if (next.length < 4) { setCalibrating(next.length); return; }
      setCalibrating(null);
      if (!homography(next, SCREEN_CORNERS)) {
        setError('Aquestes 4 cantonades no formen un rectangle vàlid (n\'hi ha tres en línia?). Torna a calibrar.');
        return;
      }
      setError('');
      setSettings(p => ({ ...p, corners: next, orient: 0 }));
      settledRef.current = [];
      return;
    }
    const x = Math.round(((e.clientX - r.left) / r.width) * img.width);
    const y = Math.round(((e.clientY - r.top) / r.height) * img.height);
    const hsv = sampleHsv(img.data, img.width, img.height, x, y, 2);
    if (hsv[1] < 0.12) {
      setError('Aquest punt gairebé no té color (gris, blanc o negre). Clica just a sobre de la pintura de la base.');
      return;
    }
    setError('');
    adaptRef.current[selected] = null;
    const th = slotFromSample(hsv);
    // La base clicada també diu quant fa una base (v5.50).
    const region = regionRef.current, b = blobAt(img.data, img.width, img.height, x, y, hsv);
    const bf = region && b && region.w === img.width ? b.area / (region.widthPx * region.widthPx) : 0;
    const baseFrac = bf <= MAX_BASE_FRAC ? bf : 0;
    if (baseFrac > 0) baseLearnRef.current = { area: 0, since: 0, ema: 0, saved: baseFrac };
    setSettings(p => ({
      ...p,
      ...(baseFrac > 0 ? { baseFrac } : {}),
      slots: p.slots.map((sl, i) => (i === selected ? { ...sl, ...th, enabled: true, swatch: hsvToHex(th.hue, Math.max(0.6, hsv[1]), Math.max(0.7, hsv[2])) } : sl)),
    }));
  }, [selected, setSettings, setCalibrating]);

  const startCalibration = useCallback(() => {
    draftRef.current = [];
    setDraftCorners([]);
    setCalibrating(0);
  }, [setCalibrating]);

  const toggleSend = useCallback((on: boolean) => {
    sendOnRef.current = on;
    setSendOn(on);
    // En engegar, la posició actual de cada figureta és la referència: no es mou res fins
    // que algú en mogui una.
    settledRef.current = [];
    seenRef.current = [];
    // La referència de l'enquadrament es pren al bucle, quan ja se sap la pantalla del tauler.
    camAtSyncRef.current = null;
  }, []);

  /** Mou cada token assignat a on hi ha ara la seva figureta (per començar o després d'un pan del DM). */
  const syncAll = useCallback(() => {
    if (recolRef.current) setRecol(false);
    const s = settingsRef.current, w = world.current, hm = homRef.current, last = lastRef.current;
    const scr = tableScreen(s, screensRef.current);
    const cam = tableCam(w, scr);
    if (!hm || !scr || !cam || !last) return;
    const g = gridInfo(w.gridSize, w.gridOriginX, w.gridOriginY, w.gridSnap);
    let n = 0;
    last.best.forEach((b, i) => {
      const sl = s.slots[i];
      const a = last.anchors[i];
      if (!b || !a || last.states[i] !== 'quieta' || !sl?.enabled || sl.playerId == null || !w.players.some(p => p.id === sl.playerId)) return;
      const q = applyH(hm.fwd, a);
      if (q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1) return;
      const id = `pl_${sl.playerId}`, R = w.tokenSize[id] ?? 22;
      const t = tokenPosFor(screenToMap(q.x, q.y, scr.W, scr.H, cam), R, g);
      settledRef.current[i] = { x: a.x, y: a.y };
      const at = w.pos[id];
      if (at && Math.hypot(at.x - t.x, at.y - t.y) < 1) return;
      moveToken(id, t.x, t.y);
      n++;
    });
    camAtSyncRef.current = cam;
    setError(n === 0 ? 'Cap token per moure: o ja són al seu lloc, o no hi ha cap figureta assignada dins del tauler.' : '');
  }, [world, moveToken, setRecol]);

  const patchSlot = (i: number, patch: Partial<ColorSlot>) => {
    // Llindars tocats a mà: l'adaptació a la llum torna a començar des d'aquí.
    if (patch.hue !== undefined || patch.hueTol !== undefined || patch.satMin !== undefined || patch.valMin !== undefined) adaptRef.current[i] = null;
    setSettings(p => ({
      ...p,
      slots: p.slots.map((sl, j) => {
        if (j !== i) return sl;
        const next = { ...sl, ...patch };
        if (patch.hue !== undefined) next.swatch = hsvToHex(next.hue, 0.8, 0.95);
        return next;
      }),
    }));
  };

  /**
   * Punt 3 (v5.40): amb totes les figuretes al tauler, troba els seus colors d'un sol clic. Cada
   * color trobat va al slot de to més semblant (així el jugador assignat a «Verd» continua al verd);
   * el marge de to es fa tan ample com es pot sense tocar el color veí.
   */
  const autoDetect = useCallback(() => {
    const img = frameRef.current;
    if (!img) return;
    const s = settingsRef.current;
    const hm = homRef.current;
    // Tants colors com slots encesos o amb jugador (si un intent anterior n'havia desactivat
    // algun, que no es quedi buscant-ne només un).
    const want = s.slots.filter(sl => sl.enabled || sl.playerId != null).length || s.slots.length;
    // Amb el tauler buit capturat, només el que és nou (v5.50): sense filtre, el mapa té colors
    // tan vius com les bases i en sortien trossos (un cofre groc, un bassal turquesa).
    const fgE = bgRef.current.ready && fgEffRef.current.length === img.width * img.height ? fgEffRef.current : null;
    const inside = hm || fgE ? (x: number, y: number) => {
      if (fgE && !fgE[y * img.width + x]) return false;
      if (!hm) return true;
      const q = applyH(hm.fwd, { x: x / img.width, y: y / img.height }); return q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;
    } : undefined;
    const found = autoColors(img.data, img.width, img.height, want, Math.max(8, s.minArea * 0.6), inside, fgE ? 0.2 : 0.35);
    const region = regionRef.current;
    if (found.length && region && region.w === img.width) {
      const areas = found.map(f => f.area).sort((a, b) => a - b);
      const baseFrac = areas[Math.floor(areas.length / 2)] / (region.widthPx * region.widthPx);
      if (baseFrac <= MAX_BASE_FRAC) {
        baseLearnRef.current = { area: 0, since: 0, ema: 0, saved: baseFrac };
        setSettings(p => ({ ...p, baseFrac }));
      }
    }
    if (found.length === 0) { setAutoMsg({ ok: false, text: 'No s\'ha trobat cap base de color. Hi ha les figuretes al tauler i es veuen bé (no massa pàl·lides)?' }); return; }
    // Aparellar slots i colors trobats pel to més proper (de la parella més semblant a la menys).
    // Un color que ja mou un jugador té preferència (+25° als que no): si no, un slot sense
    // jugador amb el mateix to es quedava la base i el del jugador quedava desactivat.
    const pairs: [number, number, number][] = [];
    s.slots.forEach((sl, i) => found.forEach((f, j) => pairs.push([hueDist(sl.hue, f.hue) + (sl.playerId == null ? 25 : 0), i, j])));
    pairs.sort((a, b) => a[0] - b[0]);
    const slotOf = new Map<number, number>(), usedSlot = new Set<number>();
    for (const [, i, j] of pairs) { if (usedSlot.has(i) || slotOf.has(j)) continue; usedSlot.add(i); slotOf.set(j, i); }
    setSettings(p => ({
      ...p,
      slots: p.slots.map((sl, i) => {
        const j = [...slotOf.entries()].find(([, si]) => si === i)?.[0];
        if (j === undefined) return { ...sl, enabled: false };
        const f = found[j];
        const nearest = Math.min(180, ...found.filter((_, k) => k !== j).map(o => hueDist(o.hue, f.hue)));
        adaptRef.current[i] = null;
        return {
          ...sl, enabled: true,
          hue: Math.round(f.hue),
          hueTol: Math.round(clamp(nearest / 2 - 2, 8, 22)),
          satMin: Math.round(Math.max(0.2, f.sat * 0.55) * 100) / 100,
          valMin: Math.round(Math.max(0.12, f.val * 0.45) * 100) / 100,
          swatch: hsvToHex(f.hue, Math.max(0.6, f.sat), Math.max(0.7, f.val)),
          name: AUTO_NAMES.has(sl.name) ? hueName(f.hue) : sl.name,
        };
      }),
    }));
    setAutoMsg(found.length >= want
      ? { ok: true, text: `Trobades ${found.length} bases de color. Comprova que cada color tingui el jugador bo.` }
      : { ok: false, text: `Només s'han trobat ${found.length} bases de ${want}. Els colors que falten s'han desactivat: mira que totes les figuretes siguin al tauler i es vegin bé.` });
    setTimeout(() => setAutoMsg(null), 9000);
  }, [setSettings]);

  const aspect = perf.vw && perf.vh ? `${perf.vw} / ${perf.vh}` : '16 / 9';

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, display: 'flex', fontSize: FS.md, fontFamily: 'system-ui, sans-serif' }}>
      <main style={{ flex: 1, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
        <header style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ fontFamily: FONT_SERIF, fontSize: 24, margin: 0, color: C.bright }}>Figuretes amb càmera</h1>
          <span style={{ color: sendOn ? C.ok : C.dim }}>
            {sendOn ? '● Les figuretes mouen els tokens dels jugadors' : 'Enviament aturat: les figuretes no mouen cap token'}
          </span>
        </header>

        {!secure && (
          <Notice color={C.warn}>
            Aquesta pàgina no és segura (<code>http</code> fora de <code>localhost</code>) i el navegador no hi deixarà obrir la càmera.
            Obre-la al PC on hi ha connectada la càmera: <code>http://localhost:3001/tracker</code>.
          </Notice>
        )}
        {error && <Notice color={C.enemy}>{error}</Notice>}
        {calibrating !== null && (
          <Notice color={C.accent}>
            Calibratge: clica al vídeo la cantonada <b>{calibrating + 1} de 4</b>, la de <b>{CORNER_NAMES[calibrating]}</b> de la
            imatge del monitor (tal com la veu el DM, no com la veu la càmera).
          </Notice>
        )}
        {recol && (
          <Notice color={C.warn}>
            <b>Recol·locació</b>: poseu cada figureta a sobre de la seva rodona (la pantalla de figures diu «Posa-la aquí» i marca les
            que ja hi són). Mentrestant no es mou cap token.{' '}
            {recolOff.length > 0
              ? <>Falten: {recolOff.map(id => players.find(p => `pl_${p.id}` === id)?.name ?? id).join(', ')}.</>
              : <>Totes al seu lloc.</>}
            {!boardOn && <> Amb el «Tauler de figuretes» encès (menú Pantalles del DM), el pan i el zoom del DM no mouen el tauler.</>}
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <Button size="sm" onClick={syncAll} title="Al revés: els tokens van on són ara les figuretes">Posar els tokens on són les figuretes</Button>
              <Button size="sm" variant="ghost" onClick={() => setRecol(false)}>Ja està</Button>
            </div>
          </Notice>
        )}
        {autoMsg && <Notice color={autoMsg.ok ? C.ok : C.warn}>{autoMsg.text}</Notice>}

        <div
          onClick={onVideoClick}
          title={calibrating !== null ? `Clica la cantonada ${calibrating + 1}` : "Clica la base d'una figureta per agafar-ne el color"}
          style={{ position: 'relative', width: '100%', maxHeight: 'calc(100vh - 140px)', aspectRatio: aspect, background: '#000', borderRadius: RADIUS.lg, overflow: 'hidden', cursor: running ? 'crosshair' : 'default', border: `1px solid ${C.border}`, alignSelf: 'center' }}
        >
          <video ref={videoRef} playsInline muted style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', visibility: settings.view === 'mask' ? 'hidden' : 'visible' }} />
          <canvas ref={overlayRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
          {!running && (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: C.dim, textAlign: 'center', padding: 24 }}>
              Tria la càmera a la dreta i prem «Engegar».
            </div>
          )}
        </div>

        <footer style={{ color: C.dim, fontSize: FS.sm, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <span>{running ? `${perf.fps} fps · ${perf.ms} ms per fotograma` : 'aturada'}</span>
          {running && <span>Càmera {perf.vw}×{perf.vh} · es processa a {perf.pw}×{perf.ph}</span>}
          <span>Clica una base al vídeo per donar el seu color al slot seleccionat. Les línies blanques són la graella del mapa i els cercles discontinus, on són ara els tokens.</span>
        </footer>
      </main>

      <aside style={{ width: 340, flexShrink: 0, background: C.panel, borderLeft: `1px solid ${C.border}`, padding: 14, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto', maxHeight: '100vh' }}>
        <Section title="Càmera">
          <select
            value={settings.deviceId}
            onChange={e => setSettings(p => ({ ...p, deviceId: e.target.value }))}
            onFocus={refreshDevices}
            style={inputStyle}
          >
            <option value="">Per defecte</option>
            {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Càmera ${i + 1}`}</option>)}
          </select>
          <Row label="Resolució">
            <Seg value={settings.res} options={[[720, '720p'], [1080, '1080p']]} onChange={v => setSettings(p => ({ ...p, res: v }))} />
          </Row>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button variant="primary" onClick={start}>{running ? 'Reiniciar' : 'Engegar'}</Button>
            {running && <Button onClick={stop}>Aturar</Button>}
          </div>
          {running && (
            <Row label="Exposició">
              {expo === 'cap'
                ? <span style={{ color: C.dim, fontSize: FS.sm }}>no es pot fixar des d&apos;aquí</span>
                : <Seg value={expo} options={[['auto', 'Automàtica'], ['fix', expoBusy ? 'Fixant…' : 'Fixa']]} onChange={v => { if (!expoBusy) setExposure(v === 'fix'); }} />}
            </Row>
          )}
          {running && expo === 'auto' && !expoMsg && (
            <span style={{ color: C.warn, fontSize: FS.xs }}>
              Recomanat: «Fixa». En automàtica la càmera crema la pantalla (el mapa surt gairebé blanc) i trossos del mapa s&apos;assemblen a les bases.
            </span>
          )}
          {expoMsg && <span style={{ color: expoBusy ? C.dim : C.ok, fontSize: FS.xs }}>{expoMsg}</span>}
        </Section>

        <Section title="Tauler">
          <Row label={hom ? 'Calibrat' : 'Sense calibrar'}>
            <div style={{ display: 'flex', gap: 4 }}>
              <Button size="sm" variant={hom ? 'secondary' : 'primary'} disabled={!running} onClick={startCalibration}>
                {calibrating !== null ? `Cantonada ${calibrating + 1}/4…` : hom ? 'Tornar a calibrar' : 'Calibrar'}
              </Button>
              {calibrating !== null && <Button size="sm" variant="ghost" onClick={() => { setCalibrating(null); setDraftCorners([]); draftRef.current = []; }}>Cancel·lar</Button>}
            </div>
          </Row>
          {draftCorners.length > 0 && calibrating !== null && <span style={{ color: C.dim, fontSize: FS.xs }}>{draftCorners.length} de 4 cantonades</span>}
          {hom && calibrating === null && (
            <>
              <Row label={`Orientació ${(settings.orient ?? 0) + 1}/8`}>
                <Button size="sm" onClick={() => { settledRef.current = []; setSettings(p => ({ ...p, orient: ((p.orient ?? 0) + 1) % 8 })); }}
                  title="Gira (i, a la segona volta, posa en mirall) el calibratge. Clica fins que la graella i els cercles discontinus caiguin sobre la pantalla">
                  Girar l&apos;orientació
                </Button>
              </Row>
              <span style={{ color: C.dim, fontSize: FS.xs }}>
                Clica fins que la línia «DALT» sigui el costat de dalt de la imatge del monitor i els cercles discontinus caiguin sobre les rodones de la pantalla de figures.
              </span>
            </>
          )}
          <span style={{ fontSize: FS.sm }}>Pantalla de figures</span>
          <select
            value={settings.screenW > 0 ? `${settings.screenW}x${settings.screenH}` : ''}
            onChange={e => {
              const [W, H] = e.target.value.split('x').map(Number);
              setSettings(p => ({ ...p, screenW: W || 0, screenH: H || 0 }));
            }}
            style={inputStyle}
          >
            <option value="">{(() => { const t = screens.find(x => x.tauler) ?? (screens.length === 1 ? screens[0] : null); return t ? `Automàtica (${t.w}×${t.h}${t.tauler ? ', la de figures' : ''})` : 'Tria-la…'; })()}</option>
            {settings.screenW > 0 && !screens.some(x => x.w === settings.screenW && x.h === settings.screenH) && (
              <option value={`${settings.screenW}x${settings.screenH}`}>{settings.screenW}×{settings.screenH} (ara no es veu)</option>
            )}
            {screens.map(x => <option key={x.id} value={`${x.w}x${x.h}`}>Pantalla de {x.w}×{x.h}{x.tauler ? ' (figures)' : ''}</option>)}
          </select>
          {screens.length === 0 && (
            <span style={{ color: C.warn, fontSize: FS.xs }}>No es veu la pantalla de figures. Obre-la des del DM (Pantalles → «Obrir la pantalla de figures») i posa-la a pantalla completa al monitor del tauler, en aquest mateix PC.</span>
          )}
        </Section>

        <Section title="Tauler buit">
          <span style={{ color: bgState.ready ? C.ok : C.dim, fontSize: FS.sm }}>
            ● {bgState.capturing ? `Capturant… ${Math.round(bgState.progress * 100)} %` : bgState.ready ? 'Capturat: el que ja hi era no compta' : 'Sense capturar'}
          </span>
          <Button size="sm" variant={bgState.ready ? 'secondary' : 'primary'} disabled={!running || bgState.capturing}
            onClick={() => { bgRef.current.startCapture(30); setBgState(b => ({ ...b, capturing: true, progress: 0 })); }}
            title="Traieu les figuretes i les mans del tauler i premeu: durant un segon la càmera aprèn com és el tauler sense res">
            {bgState.ready ? 'Tornar a capturar el tauler buit' : 'Capturar el tauler buit'}
          </Button>
          <span style={{ color: C.dim, fontSize: FS.xs }}>
            Sense figuretes ni mans al tauler. Després només es busquen bases on hi ha alguna cosa nova (a la vista «Màscara», en gris).
            Amb la pantalla de figures oberta, segueix sol els canvis del mapa; si la llum o la càmera canvien molt, torneu-lo a capturar.
          </span>
          {bgState.ready && !bgState.capturing && (
            modelInfo.ok
              ? <span style={{ color: C.ok, fontSize: FS.xs }}>● Segueix la pantalla de figures: si el mapa canvia (pan, zoom, un altre mapa), el tauler buit es refà sol. Error del model: {modelInfo.err}</span>
              : <span style={{ color: C.warn, fontSize: FS.xs }}>
                  {modelInfo.snapAge < 0 || modelInfo.snapAge > 10
                    ? 'No arriben fotos de la pantalla de figures (obre-la en aquest PC): si el mapa canvia, cal tornar a capturar el tauler buit.'
                    : 'Torna a capturar el tauler buit perquè segueixi els canvis del mapa.'}
                </span>
          )}
          {bgState.ready && (
            <Row label="Fer-lo servir">
              <Seg value={settings.useBg ? 'on' : 'off'} options={[['off', 'No'], ['on', 'Sí']]} onChange={v => setSettings(p => ({ ...p, useBg: v === 'on' }))} />
            </Row>
          )}
        </Section>

        <Section title="Dungeon Master">
          {!available ? (
            <span style={{ color: C.enemy, fontSize: FS.sm }}>Aquest navegador no pot parlar amb el DM (sense BroadcastChannel).</span>
          ) : (
            <span style={{ color: connected ? C.ok : C.warn, fontSize: FS.sm }}>
              ● {connected ? `Connectat · ${players.length} jugador${players.length === 1 ? '' : 's'}` : 'Esperant el DM (obre l\'app del DM en aquest PC)'}
            </span>
          )}
          {connected && (
            <span style={{ color: boardOn ? C.dim : C.warn, fontSize: FS.xs }}>
              {boardOn ? 'Tauler de figuretes encès: escala fixa d’1 casella = 1 polzada; el DM pot moure la seva càmera lliurement.'
                : 'Tauler de figuretes apagat: cada pan o zoom del DM desquadra les figuretes. Encén-lo al DM (Pantalles → Tauler de figuretes).'}
            </span>
          )}
          <Row label="Amagar la rodona en moure-la">
            <Seg value={settings.hideOnMove ? 'on' : 'off'} options={[['off', 'No'], ['on', 'Sí']]} onChange={v => setSettings(p => ({ ...p, hideOnMove: v === 'on' }))} />
          </Row>
          <Row label="Moure tokens">
            <Seg value={sendOn ? 'on' : 'off'} options={[['off', 'No'], ['on', 'Sí']]} onChange={v => toggleSend(v === 'on')} />
          </Row>
          {sendOn && (!hom || !tableScreen(settings, screens) || !connected) && (
            <span style={{ color: C.warn, fontSize: FS.xs }}>
              Encara no es pot moure res: {[!connected && 'falta el DM', !hom && 'falta calibrar el tauler', !tableScreen(settings, screens) && 'falta la pantalla de figures'].filter(Boolean).join(', ')}.
            </span>
          )}
          <Button size="sm" disabled={!hom || !connected || !running || !tableScreen(settings, screens)} onClick={syncAll} title="Mou cada token assignat a on hi ha ara la seva figureta">
            Posar els tokens on són les figuretes
          </Button>
          <Button size="sm" disabled={!hom || !connected || !running || recol} onClick={() => { camAtSyncRef.current = null; setRecol(true); }}
            title="Els jugadors posen cada figureta a sobre de la seva rodona; la pantalla de figures els guia. No es mou cap token.">
            Recol·locar les figuretes
          </Button>
          <span style={{ color: C.dim, fontSize: FS.xs }}>
            Quan una figureta queda quieta mig segon en una altra casella, el seu token s&apos;hi mou. El DM ho valida com si el jugador
            l&apos;hagués arrossegat: en combat, només el del torn i dins dels peus que li queden.
          </span>
        </Section>

        <Section title="Vista">
          <Seg value={settings.view} options={[['camera', 'Càmera'], ['mix', 'Barrejat'], ['mask', 'Màscara']]} onChange={v => setSettings(p => ({ ...p, view: v }))} />
          <Row label={`Processar a ${settings.procW} px`}>
            <Seg value={settings.procW} options={[[320, '320'], [480, '480'], [640, '640']]} onChange={v => { if (v !== settingsRef.current.procW) { bgRef.current.clear(); setBgState({ ready: false, capturing: false, progress: 0 }); } setSettings(p => ({ ...p, procW: v })); }} />
          </Row>
          <Slider label="Taca mínima" value={settings.minArea} min={5} max={400} step={5} unit=" px" onChange={v => setSettings(p => ({ ...p, minArea: v }))} />
          <Row label="Mida d'una base">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: FS.sm, color: settings.baseFrac > 0 ? C.text : C.dim }}>
              {settings.baseFrac > 0 && perf.pw ? `≈ ${Math.round(settings.baseFrac * (regionRef.current?.widthPx ?? 0) ** 2)} px` : 'encara no se sap'}
            </span>
            {settings.baseFrac > 0 && <Button size="sm" variant="ghost" onClick={() => { baseLearnRef.current = { area: 0, since: 0, ema: 0, saved: 0 }; setSettings(p => ({ ...p, baseFrac: 0 })); }} title="Oblidar-la: es tornarà a aprendre de les figuretes quietes">Oblidar</Button>}
            </div>
          </Row>
          <span style={{ color: C.dim, fontSize: FS.xs }}>
            Una taca de menys de mitja base no pot ser una figureta (els trossos de mapa del mateix color). S&apos;aprèn sola de les figuretes quietes, en clicar una base o amb «Detectar els colors».
          </span>
        </Section>

        <Section title={settings.detectMode === 'shape' ? 'Fitxes' : 'Colors de les bases'}>
          <Row label="Detecció">
            <Seg value={settings.detectMode} options={[['color', 'Per color'], ['shape', 'Mixta']]}
              onChange={v => { trackerRef.current = new FigureTracker(); prevTracksRef.current = []; settledRef.current = []; adaptRef.current = []; looksRef.current = { pw: 0, who: [], looks: [] }; setSettings(p => ({ ...p, detectMode: v })); }} />
          </Row>
          {settings.detectMode === 'shape' ? (
            <>
              <span style={{ color: C.dim, fontSize: FS.xs }}>
                Per a fitxes de paper o bases de colors apagats: qualsevol cosa nova de la mida d&apos;una base és una fitxa, del color
                que sigui. De qui és: posa cada fitxa a sobre de la rodona del seu token (en començar o en recol·locar) i després
                se la segueix. Mentre és quieta se n&apos;aprèn l&apos;aspecte (brillantor, tint, dibuix); si l&apos;aixeques i la deixes
                en un altre lloc, es tria de qui és combinant l&apos;aspecte, on era, el color i, en combat, el torn. Així dues fitxes
                aixecades alhora no s&apos;intercanvien. Cada fila de sota és un jugador.
              </span>
              {!bgState.ready && <span style={{ color: C.warn, fontSize: FS.xs }}>Cal capturar el tauler buit: per forma només es veu el que és nou.</span>}
              {strayRef.current > 0 && <span style={{ color: C.warn, fontSize: FS.xs }}>{strayRef.current} {strayRef.current > 1 ? 'fitxes' : 'fitxa'} sense jugador: posa-la sobre la rodona del seu token.</span>}
            </>
          ) : (
            <Button variant="secondary" disabled={!running} onClick={autoDetect}
              title="Amb totes les figuretes al tauler: troba'n els colors i ajusta'n els marges d'un sol clic">
              Detectar els colors de les figuretes
            </Button>
          )}
          {settings.slots.map((sl, i) => {
            const st = status[i];
            const isSel = i === selected;
            return (
              <div
                key={sl.id}
                onClick={() => setSelected(i)}
                style={{ border: `1px solid ${isSel ? C.accent : C.border}`, borderRadius: RADIUS.md, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, background: isSel ? C.bg : 'transparent', cursor: 'pointer', opacity: sl.enabled ? 1 : 0.55 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={sl.enabled} onChange={e => patchSlot(i, { enabled: e.target.checked })} onClick={e => e.stopPropagation()} title="Buscar aquest color" />
                  <span style={{ width: 16, height: 16, borderRadius: RADIUS.pill, background: sl.swatch, flexShrink: 0, border: `1px solid ${C.border}` }} />
                  <input value={sl.name} onChange={e => patchSlot(i, { name: e.target.value })} style={{ ...inputStyle, flex: 1, padding: '2px 6px' }} />
                  {st && sl.enabled && (
                    <span style={{ color: st.hand ? C.warn : STATE_COLOR[st.state], fontSize: FS.sm, whiteSpace: 'nowrap' }}
                      title={st.state === 'quieta' && !st.seen ? 'Ara no es veu, però no s\'ha mogut: es manté quieta' : undefined}>
                      ● {st.hand ? 'mà a sobre' : STATE_LABEL[st.state]}{st.state === 'quieta' && !st.seen ? ' (no es veu)' : ''}
                    </span>
                  )}
                  {st && sl.enabled && settings.detectMode === 'shape' && (
                    <span style={{ color: st.look ? C.ok : C.dim, fontSize: FS.xs, whiteSpace: 'nowrap' }}
                      title={st.look ? 'Ja se’n coneix l’aspecte: es distingeix de les altres fitxes' : 'Encara n’aprèn l’aspecte (cal que estigui quieta uns segons)'}>
                      {st.look ? '◆' : '◇'}
                    </span>
                  )}
                </div>
                <select
                  value={sl.playerId ?? ''}
                  onClick={e => e.stopPropagation()}
                  onChange={e => patchSlot(i, { playerId: e.target.value === '' ? null : Number(e.target.value) })}
                  style={{ ...inputStyle, padding: '2px 6px' }}
                  title="Quin token mou aquesta figureta"
                >
                  <option value="">No mou cap token</option>
                  {sl.playerId != null && !players.some(p => p.id === sl.playerId) && <option value={sl.playerId}>Jugador {sl.playerId} (no és a la partida)</option>}
                  {players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                {slotMsg[i] && <span style={{ color: slotMsg[i].color, fontSize: FS.xs }}>{slotMsg[i].text}</span>}
                {isSel && settings.detectMode !== 'shape' && (
                  <>
                    <Slider label="To" value={sl.hue} min={0} max={359} step={1} unit="°" onChange={v => patchSlot(i, { hue: v })} />
                    <Slider label="Marge de to" value={sl.hueTol} min={3} max={40} step={1} unit="°" onChange={v => patchSlot(i, { hueTol: v })} />
                    <Slider label="Saturació mín." value={sl.satMin} min={0.05} max={1} step={0.01} onChange={v => patchSlot(i, { satMin: v })} />
                    <Slider label="Brillantor mín." value={sl.valMin} min={0.02} max={1} step={0.01} onChange={v => patchSlot(i, { valMin: v })} />
                  </>
                )}
                {st && sl.enabled && st.area > 0 && (
                  <span style={{ color: C.dim, fontSize: FS.xs }}>
                    {st.area} px · ({Math.round(st.cx * 100)} %, {Math.round(st.cy * 100)} %)
                    {st.extra > 0 && settings.detectMode !== 'shape' && <span style={{ color: C.warn }}> · {st.extra} {st.extra > 1 ? 'taques' : 'taca'} més del mateix color</span>}
                  </span>
                )}
                {settings.adaptLight && settings.detectMode !== 'shape' && adaptView[i] && sl.enabled && (
                  <span style={{ color: C.dim, fontSize: FS.xs }} title="Llindars ajustats a la llum d'ara (no es desen; tornen a començar si toques el color)">
                    Llum: to {Math.round(adaptView[i]!.hue)}° · sat. ≥ {adaptView[i]!.satMin.toFixed(2)} · brill. ≥ {adaptView[i]!.valMin.toFixed(2)}
                  </span>
                )}
                {looksLikeSkin(sl) && sl.enabled && settings.detectMode !== 'shape' && (
                  <span style={{ color: C.warn, fontSize: FS.xs }}>Aquest to s&apos;assembla al de la pell: les mans es poden confondre amb la base.</span>
                )}
              </div>
            );
          })}
          {settings.detectMode !== 'shape' && (
            <>
              <Row label="Adaptar-se a la llum">
                <Seg value={settings.adaptLight ? 'on' : 'off'} options={[['off', 'No'], ['on', 'Sí']]} onChange={v => { adaptRef.current = []; setSettings(p => ({ ...p, adaptLight: v === 'on' })); }} />
              </Row>
              <Button size="sm" variant="ghost" onClick={() => setSettings(p => ({ ...p, slots: DEFAULT_SLOTS }))}>Tornar als colors per defecte</Button>
            </>
          )}
        </Section>

        <Section title="Què cal provar">
          <ul style={{ margin: 0, paddingLeft: 18, color: C.dim, fontSize: FS.sm, lineHeight: 1.5 }}>
            <li>Amb el tauler buit capturat, la vista «Màscara» ha de quedar negra on no hi ha figuretes, també després d&apos;un pan o un zoom del DM (el fons es refà sol amb la foto de la pantalla de figures).</li>
            <li>Totes les figuretes, cadascuna «quieta» i sense «+N» al costat del nom.</li>
            <li>Passar la mà per sobre: no ha de sortir cap taca nova.</li>
            <li>Moure una figureta: «es mou» i, en deixar-la, «quieta» en mig segon.</li>
          </ul>
        </Section>
      </aside>
    </div>
  );
}

interface BoardDraw {
  corners: Point[] | null;
  closed: boolean;
  inv: Homography | null;
  scr: { W: number; H: number } | null;
  cam: CamRect | null;
  g: ReturnType<typeof gridInfo>;
  tokens: { name: string; color: string; c: Point }[];
}

/**
 * Pinta damunt del vídeo el que el tracker creu que hi ha al tauler: el contorn calibrat,
 * la graella del mapa i on són ara els tokens de jugador. Si la graella pintada no cau
 * sobre la del monitor, el calibratge (o la pantalla triada) no és bo.
 */
function drawBoard(ctx: CanvasRenderingContext2D, ow: number, oh: number, d: BoardDraw) {
  const P = (p: Point) => ({ x: p.x * ow, y: p.y * oh });
  if (d.inv && d.scr && d.cam && d.g.gs > 0) {
    const { inv, scr, cam, g } = d;
    const a = screenToMap(0, 0, scr.W, scr.H, cam), b = screenToMap(1, 1, scr.W, scr.H, cam);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    let n = 0;
    for (let x = g.gox + Math.ceil((a.x - g.gox) / g.gs) * g.gs; x <= b.x && n < 300; x += g.gs, n++) {
      const u = mapToScreen({ x, y: 0 }, scr.W, scr.H, cam).x;
      const p0 = P(applyH(inv, { x: u, y: 0 })), p1 = P(applyH(inv, { x: u, y: 1 }));
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
    }
    for (let y = g.goy + Math.ceil((a.y - g.goy) / g.gs) * g.gs; y <= b.y && n < 600; y += g.gs, n++) {
      const v = mapToScreen({ x: 0, y }, scr.W, scr.H, cam).y;
      const p0 = P(applyH(inv, { x: 0, y: v })), p1 = P(applyH(inv, { x: 1, y: v }));
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
    }
    ctx.stroke();
  }
  if (d.inv && d.scr && d.cam) {
    ctx.font = `${FS.md}px sans-serif`;
    for (const t of d.tokens) {
      const q = mapToScreen(t.c, d.scr.W, d.scr.H, d.cam);
      if (q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1) continue;
      const p = P(applyH(d.inv, q));
      ctx.strokeStyle = t.color; ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = t.color;
      ctx.fillText(t.name, p.x - 14, p.y + 30);
    }
  }
  const c = d.corners;
  if (c && c.length > 0) {
    ctx.strokeStyle = C.accent; ctx.lineWidth = 2;
    ctx.beginPath();
    c.forEach((p, i) => { const q = P(p); if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y); });
    if (d.closed && c.length === 4) ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = C.accent;
    ctx.font = `bold ${FS.lg}px sans-serif`;
    c.forEach((p, i) => {
      const q = P(p);
      ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(String(i + 1), q.x + 9, q.y - 9);
    });
    // Quin costat és el de dalt de la imatge del monitor (per triar l'orientació).
    if (d.closed && c.length === 4) {
      const a = P(c[0]), b = P(c[1]);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ctr = P({ x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 });
      const dx = mid.x - ctr.x, dy = mid.y - ctr.y, len = Math.hypot(dx, dy) || 1;
      const lp = { x: mid.x - (dx / len) * 22, y: mid.y - (dy / len) * 22 };
      ctx.lineWidth = 6; ctx.strokeStyle = C.accent;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.lineWidth = 4; ctx.strokeStyle = '#000';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeText('DALT', lp.x, lp.y); ctx.fillText('DALT', lp.x, lp.y);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
  }
}

const inputStyle: React.CSSProperties = {
  background: C.dark, color: C.text, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '5px 8px', fontSize: FS.sm, width: '100%',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: FS.sm, color: C.dim, textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <span style={{ fontSize: FS.sm }}>{label}</span>
      {children}
    </div>
  );
}

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {options.map(([v, l]) => (
        <Button key={String(v)} size="sm" variant={v === value ? 'tint' : 'secondary'} active={v === value} color={C.accent} onClick={() => onChange(v)}>{l}</Button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, step, unit = '', onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: FS.sm }} onClick={e => e.stopPropagation()}>
      <span style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{label}</span>
        <span style={{ color: C.bright }}>{value}{unit}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

function Notice({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div style={{ border: `1px solid ${color}`, borderRadius: RADIUS.md, padding: '8px 12px', color: C.text, background: C.panel, fontSize: FS.sm }}>
      {children}
    </div>
  );
}
