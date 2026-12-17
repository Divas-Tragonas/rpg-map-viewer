'use client';
import { useRef } from 'react';
import type {
  PosMap, Player, Spell, PaintedZone,
  ConditionsMap, DefeatedMap, TokenSizeMap, StrokeAnimState, StrokeData,
  Point, DrawTool, MapSize, BBox, LibEnemy, SpellPreview, AreaSpellPending,
  Wall, Room, Door, TurnState, CamRect, AppStyle, DialogSync, SavedDialog, BoardView,
} from '@/types';
import type { PhysPending } from '@/lib/board';
import type { TileMap } from '@/lib/tilemap/model';
import type { SheetShow } from '@/types';
import type { ReachAttack } from '@/lib/characters';
import type { TileLive } from '@/lib/tilemap/render';
import type { TileBrush } from '@/lib/tilemap/editor';
import type { TileItem } from '@/lib/tilemap/layers';
import { newCinematicCam, type BossIntro, type CinematicCam } from '@/lib/cinematic';
import type { SyncSocket } from '@/lib/ws';
import { emptyHistory, type UndoHistory, type UndoCmd } from '@/lib/undo';
import type { DialogHost } from '@/lib/dialog/host';

export function useDMRefs() {
  const stageRef  = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaRef  = useRef<HTMLImageElement | HTMLVideoElement | null>(null);

  // State mirror refs
  const rPos          = useRef<PosMap>({});
  const rZoom         = useRef(1);
  const rPlayers      = useRef<Player[]>([]);
  const rLibEnemies   = useRef<LibEnemy[]>([]);
  const rDrawTool     = useRef<DrawTool>('none');
  const rDrawColor    = useRef('#f85149');
  const rDrawSize     = useRef(6);
  const rConditions   = useRef<ConditionsMap>({});
  const rPaintedZones = useRef<PaintedZone[]>([]);
  // Parets + sales fosques (eina "Parets"). rWalls és la font de veritat del DM (no es
  // sincronitza); rRooms se'n deriva per detecció de cares i sí que viatja al jugador.
  const rWalls          = useRef<Wall[]>([]);
  const rRooms          = useRef<Room[]>([]);
  // Portes: forats a les parets per on passen llum i moviment. Sincronitzades al jugador.
  const rDoors          = useRef<Door[]>([]);
  // Punts de llum (torxes/llànties) col·locats pel DM. S'activen quan un token de jugador
  // és dins de la mateixa sala. Sincronitzats al jugador i persistits.
  const rLights         = useRef<import('@/types').LightSource[]>([]);
  // Terreny difícil: caselles "col,fila" (immutable: una llista nova a cada canvi, perquè el STATE ho detecti)
  const rDifficult      = useRef<readonly string[]>([]);
  const rTerrainDrag    = useRef<{ erase: boolean } | null>(null);
  // Mòbil: el dit no té botó dret; l'interruptor «Esborrar» del panell del terreny en fa les vegades.
  const rTerrainErase   = useRef(false);
  // Atac triat al menú d'un token, esperant l'objectiu (`aimAttack`).
  const rAttackPending  = useRef<import('@/types').AttackPending | null>(null);
  // Moviment forçat triat al menú d'un token (v5.44): el ratolí tria la direcció, el clic l'aplica.
  const rForcedPending  = useRef<{ key: string; ft: number } | null>(null);
  // Durades en combat dels estats i beneficis de les màgies (`lib/rules/timed-effects.ts`).
  const rTimedEffects   = useRef<import('@/lib/rules/timed-effects').TimedEffect[]>([]);
  // Mode del DM (Preparar · Jugar). El render l'usa per amagar les línies d'ajuda jugant.
  const rDmMode         = useRef<import('@/lib/dm-mode').DMMode>('jugar');
  const rLightSelected  = useRef<string | null>(null);   // llum seleccionada (per editar-ne el radi)
  const rNewLightRadiusFt = useRef(15);                  // radi per defecte de les llums noves (peus)
  const rLightDrag      = useRef<{ id: string; ox: number; oy: number } | null>(null); // drag d'una llum
  // Mode de col·locació de porta (s'activa sol en tancar una sala nova; Esc l'omet).
  // `anchor` = primer clic (inici de la porta) sobre una paret; el segon clic en fixa
  // l'amplada. Sense anchor, el proper clic marca l'inici.
  const rDoorPlacement  = useRef<{ roomId: string | null; anchor?: { wall: Wall; s: number } } | null>(null);
  const rDoorPreview    = useRef<{ a: Point; b: Point } | null>(null);
  // Porta sota el cursor en mode selecció (hover reactiu; clic = obrir/tancar).
  const rHoveredDoorId  = useRef<string | null>(null);
  const rWallPenLast    = useRef<Point | null>(null);   // últim vèrtex de la cadena activa (null = ploma amunt)
  const rWallChain      = useRef<Wall[]>([]);            // parets afegides a la cadena oberta actual (per cancel·lar amb Esc)
  const rWallCursor     = useRef<{ x: number; y: number; onVertex: boolean } | null>(null); // preview de la paret en curs
  // Edició de parets (eina Parets, sense cap cadena en curs): vèrtex sota el cursor i
  // vèrtex que s'està arrossegant. `base` és el conjunt de parets d'abans del drag, per
  // recalcular la posició a cada frame sense acumular errors.
  const rWallVertexHover = useRef<Point | null>(null);
  const rWallVertexDrag  = useRef<{ orig: Point; base: Wall[] } | null>(null);
  const rHoveredRoomId  = useRef<string | null>(null);  // sala sota el cursor (ull, mode selecció)
  const roomRevealAnimRef = useRef<Record<string, number>>({}); // 1 = fosca opaca, 0 = revelada
  const rContextMenu  = useRef<unknown>(null);
  const rDefeated     = useRef<DefeatedMap>({});
  const rGridVisible  = useRef(false);
  const rGridSize     = useRef(70);
  const rGridSnap     = useRef(false);
  const rGridAutoSize = useRef(false);
  const rTokenSizeOverride = useRef<TokenSizeMap>({});
  const rGridLineWidth = useRef(1.5);
  const rGridOriginX   = useRef(0);
  const rGridOriginY   = useRef(0);
  const rGridCalibrating = useRef(false);
  const rEnemyHighlight  = useRef(false);
  const rHighlightLocked = useRef(false);
  const rSelectedToken   = useRef<number | string | null>(null);
  const rMultiSelected   = useRef<Set<number | string>>(new Set());
  // Token groups — tokenId -> groupId. A token belongs to at most one group.
  const rTokenGroups     = useRef<Map<number | string, string>>(new Map());
  // Nom de cada grup (groupId → nom).
  const rGroupNames      = useRef<Map<string, string>>(new Map());
  // Comptador intern dels grups creats (només puja): en surt el nom per defecte «Grup N+1».
  const rGroupSeq        = useRef(0);
  // Sistema per torns (iniciativa). Mirall de l'estat `turn`; el tick i el drag el llegeixen.
  const rTurn            = useRef<TurnState>({ active: false, order: [], turnIndex: 0, round: 1, activeRemainingFt: 0 });
  // Desfer / refer únic (veure `lib/undo.ts`): una sola pila d'ordres reversibles. DM-only,
  // no es sincronitza ni es desa a la partida.
  const rUndo            = useRef<UndoHistory>(emptyHistory());
  // Puja a cada canvi de torn: les ordres de moviment de combat (que tornen els peus gastats)
  // caduquen quan el torn canvia, com abans.
  const rTurnGen         = useRef(0);
  // Gest en curs que acabarà apilant una ordre (arrossegar tokens, una llum o una zona): es
  // crea en prémer (captura l'«abans») i s'apila en deixar anar només si ha canviat res.
  const rUndoGesture     = useRef<{ cmd: UndoCmd; changed: () => boolean } | null>(null);
  // Desat automàtic: hi ha canvis sense desar? El posa `_broadcastState` (per on passa
  // tota mutació d'estat) i el consumeix `useAutosave`, que només escriu si està a true.
  const rAutosaveDirty   = useRef(false);
  // Area (marquee) selection — RTS-style box select, toggled with "A"
  const rAreaSelectMode  = useRef(false);
  const rAreaSelectRect  = useRef<{ x0: number; y0: number; x1: number; y1: number; add?: boolean } | null>(null);
  const groupDragRef     = useRef<Map<number | string, { ox: number; oy: number }> | null>(null);
  const pendingDeselectRef = useRef<{ id: number | string; mx: number; my: number; only?: boolean } | null>(null);
  const rHighlightAlpha  = useRef(0);
  const rGridDmAlpha     = useRef(0);
  // Opacitat del mapa de fons NOMÉS a la pantalla del DM (ajuda visual per veure millor
  // sales/tokens/màgies; no afecta el que veuen els jugadors). 1 = opac.
  const rBgDmOpacity     = useRef(1);
  const rActiveSpells    = useRef<Spell[]>([]);
  // Mida del mapa de fons; `null` = encara no hi ha mapa llest (el render loop no pinta res).
  // Mida del mapa de fons; `null` = encara no hi ha mapa llest (el render loop no pinta res).
  const rMapSize         = useRef<MapSize | null>(null);
  const rDMPreviewActive = useRef(false);
  const rDMPreviewZoom   = useRef(1);
  const rDMPreviewPan    = useRef<Point>({ x: 0, y: 0 });

  // Interaction refs
  const dragRef         = useRef<{ id: number | string; ox: number; oy: number } | null>(null);
  const rafRef          = useRef<number>(0);
  const drawCanvasRef   = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef    = useRef(false);
  const lastDrawRef     = useRef<{ mx: number; my: number } | null>(null);
  const bcRef           = useRef<BroadcastChannel | null>(null);
  const wsRef           = useRef<SyncSocket | null>(null);
  // Pan en curs (botó central, Espai+arrossegar o arrossegar en buit amb l'eina de selecció).
  // `onClick` és el que faria el clic si al final no s'arrossega (p. ex. revelar una sala):
  // així començar un pan damunt d'una sala fosca no la revela sense voler.
  const panDragRef      = useRef<{ startX: number; startY: number; startPanX: number; startPanY: number; private?: boolean; moved?: boolean; onClick?: () => void } | null>(null);
  // Espai premut: qualsevol eina passa a arrossegar el mapa (convenció de Photoshop/Figma).
  const rSpaceHeld      = useRef(false);
  const rPanOffset      = useRef<Point>({ x: 0, y: 0 });
  const visualPosRef    = useRef<PosMap>({});
  // Camí pendent d'animar per token (tokenId → polilínia + distància recorreguda). Al DM
  // només s'omple amb els moviments que arriben d'una pantalla de jugador, perquè el vegi
  // desplaçar-se (vorejant les parets) en lloc de saltar de cop. El que mou el DM no hi entra.
  const rMovePath       = useRef<Record<string, { pts: Point[]; t: number; speed?: number }>>({});
  const currentStrokeRef  = useRef<Point[]>([]);
  const strokeQueueRef    = useRef<StrokeAnimState[]>([]);
  const activeStrokeAnim  = useRef<StrokeAnimState | null>(null);
  const shapePointsRef    = useRef<Point[]>([]);
  const isShapeDrawingRef = useRef(false);
  const bgBufferRef       = useRef<{ buffer: ArrayBuffer; mimeType: string } | null>(null);
  const drawChangedRef    = useRef(false);
  const dmLocalPan        = useRef<Point>({ x: 0, y: 0 });
  const dmLocalZoom       = useRef(1);
  const dmPrivateReturnAnim = useRef(false);
  const dmShiftReturnAnim   = useRef(false);
  const visualZoomRef     = useRef(1);
  const visualPanRef      = useRef<Point>({ x: 0, y: 0 });
  const zoneDragRef       = useRef<{ zoneId: string; startMx: number; startMy: number; origPoints: Point[]; origBbox: BBox } | null>(null);
  const areaSpellDragRef  = useRef<{ spellId: string; startMx: number; startMy: number; origCx: number; origCy: number } | null>(null);
  const defeatedAnimRef   = useRef<Record<string, number>>({});
  const _ctx2dRef         = useRef<CanvasRenderingContext2D | null>(null);
  const invisAlphaRef     = useRef<Record<string, number>>({});
  const strokeHistoryRef  = useRef<StrokeData[]>([]);
  // Traços ja "cuits": quan l'historial supera el límit, els més antics es rasteritzen aquí
  // i surten de la llista. El dibuix es reconstrueix sempre com a base + historial, així que
  // ni l'historial ni els missatges que el porten creixen sense fre. Veure `_capStrokeHistory`.
  const strokeBaseRef     = useRef<HTMLCanvasElement | null>(null);
  // Versió de la base: puja a cada rasterització. Serveix per no reenviar-ne la imatge quan
  // no ha canviat (un Ctrl+Z seguit no la toca).
  const strokeBaseVerRef  = useRef(0);
  const rPointerPos       = useRef<Point | null>(null);
  // Measuring ruler (tool 4/"Senyal"): click cycle a(start) -> b(fixed end) -> clear.
  const rMeasure          = useRef<{ a: Point | null; b: Point | null }>({ a: null, b: null });
  const rShiftHeld          = useRef(false);
  /** Tipus de màgia triat al flyout de l'eina (v5.88): 'auto' = el gest decideix. */
  const rSpellKind          = useRef<'auto' | 'path' | 'line' | 'zone' | 'area'>('auto');
  const rHoveredPaintedZoneId    = useRef<string | null>(null);
  const rSelectedPaintedZoneId   = useRef<string | null>(null);
  const rCursorScreenPos  = useRef<{ x: number; y: number } | null>(null);
  const pointerThrottleRef = useRef(0);
  const bgTransitionRef   = useRef<HTMLDivElement | null>(null);
  const gridCalibRef      = useRef<{ sx: number; sy: number } | null>(null);
  const gridCalibCurrRef  = useRef<{ cx: number; cy: number } | null>(null);
  const gridCalibHoverRef = useRef<{ hx: number; hy: number } | null>(null);
  const highlightStartRef = useRef<number | null>(null);
  const dmPreviewBcastRef = useRef(0);
  // Enquadrament COMPARTIT del DM en coords de mapa (sense la vista privada Ctrl):
  // el recalcula `useRafLoop` cada frame i és el que viatja al jugador dins `cam`.
  const rDmCam            = useRef<CamRect | null>(null);
  // Pantalles de jugador connectades (missatge VIEWPORT): id → format i últim contacte.
  // Serveix per avisar el DM de quant de mapa veuen fora del seu marc.
  const rPlayerScreens    = useRef<Record<string, { w: number; h: number; ts: number; tauler?: boolean }>>({});
  // Mode tauler de les figuretes físiques (`lib/board.ts`) i moviments de figuretes que el DM
  // ha rebutjat i esperen que decideixi (silueta al canvas + panell).
  const rBoard            = useRef<BoardView | null>(null);
  const rPhysPending      = useRef<Record<string, PhysPending>>({});
  const zoneAppearRef     = useRef<Record<string, number>>({});
  // Pan toggle modes (tap key once to activate, tap again to deactivate + restore)
  const rCtrlPanToggle   = useRef(false);
  const rCtrlPanSnapshot = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const rShiftPanToggle  = useRef(false);

  // Spell drawing refs
  const isSpellLineDrawingRef  = useRef(false);
  const spellLineStartRef      = useRef<Point | null>(null);
  const rSpellPreview          = useRef<SpellPreview | null>(null);
  const rAreaPlacementPending  = useRef<AreaSpellPending | null>(null);

  // Estil Píxel i mapa de caselles (veure `lib/sprites` i `lib/tilemap`).
  const rAppStyle      = useRef<AppStyle>('pixel');
  // Mode Fòsfor de les pantalles de jugador (TV de tub antiga): viatja dins de cada STATE.
  const rPhosphor      = useRef(false);
  const rTileMap       = useRef<TileMap | null>(null);
  // Cuinat del mapa (part estàtica): es repinta per caselles mentre s'edita i passa a ser el fons.
  const rTileCanvas    = useRef<HTMLCanvasElement | null>(null);
  const rTileLive      = useRef<TileLive | null>(null);
  const rTileBrush     = useRef<TileBrush>({ kind: 'room', floor: 'dirt', wall: 'dungeon' });
  // Traç en curs de l'eina Caselles (pintar arrossegant o rectangle amb Maj / eina Sala).
  // `move`: pinzell «Moure», objecte arrossegat (índex a `objects`) i on s'ha agafat respecte del centre de l'àncora.
  const rTileDrag      = useRef<{ start: { c: number; r: number }; last: { c: number; r: number }; erase: boolean; rect: boolean; before: TileMap;
    move?: { idx: number; gx: number; gy: number };
    // «Moure» del menú de capes: l'objecte segueix el cursor sense cap botó premut fins al clic que el deixa
    // (el clic dret o Esc ho cancel·len). `grabbed`: ja s'ha fixat per on s'agafa (primer moviment del cursor).
    sticky?: boolean; grabbed?: boolean;
    // Pinzell «Moure» ha agafat un decorat (l'ha convertit en objecte, `decorToObject`): casella d'origen, per desfer-ho si no es mou.
    converted?: number;
    // Clic dret sobre un objecte o un decorat encara sense arrossegar: en deixar anar, menú de capes (`sx`/`sy`: pantalla).
    menu?: { item: TileItem; sx: number; sy: number } } | null>(null);
  const rTileHover     = useRef<{ c: number; r: number } | null>(null);
  // Cursor en px de mapa (pinzell «Moure»: ressaltar l'objecte de sota).
  const rTileHoverPx   = useRef<{ x: number; y: number } | null>(null);
  // Objecte triat amb el pinzell «Moure» (índex a `rTileMap.objects`): la R el gira.
  const rTileSel       = useRef<number | null>(null);
  // Element del menú de capes obert (es ressalta al mapa mentre el menú és obert).
  const rTileFocus     = useRef<TileItem | null>(null);
  // El mapa de caselles ha canviat per fora de l'editor (desfer, carregar partida): cal
  // tornar a cuinar el fons i regenerar parets/portes/llums. L'assigna `useTileMap`.
  const rTileRestore   = useRef<(opts?: { rebake?: boolean }) => void>(() => {});
  // Torna a fer parets/portes/llums/sales des del mapa de caselles SENSE cuinar el fons (les
  // caselles no han canviat: una paret dibuixada a mà, una sala eliminada). L'assigna `useTileMap`.
  const rTileRegen     = useRef<() => void>(() => {});

  // Cinematic refs
  const cinematicActiveRef   = useRef(false);
  const cinematicRef         = useRef<BossIntro | null>(null);
  const cinematicCamRef      = useRef<CinematicCam>(newCinematicCam());
  // Diàleg en curs (el que viatja als jugadors dins del STATE) i quan ha començat la línia
  // (`performance.now()`, per enviar l'`age` real a qui es connecta a mitja línia).
  const rDialog              = useRef<DialogSync | null>(null);
  const rDialogT0            = useRef(0);
  // Diàlegs preparats, per token (`pl_3`, `lib_7`, ). Es desen a la partida.
  const rDialogs             = useRef<Record<string, SavedDialog[]>>({});
  // Pantalla del DM: vista del diàleg i objectiu de la càmera (veure `lib/dialog/host.ts`).
  const dialogHostRef        = useRef<DialogHost | null>(null);

  // Fitxa d'un personatge a les pantalles de jugador (camp pesat `sheet` del STATE; null = cap).
  const rSheetShow           = useRef<SheetShow | null>(null);
  // Abast dels atacs de cada token de jugador (camp pesat `playerReach`; el calcula `DMView` de les fitxes).
  const rPlayerReach         = useRef<Record<string, ReachAttack[]>>({});

  return {
    stageRef, canvasRef, mediaRef,
    rPos, rZoom, rPlayers, rLibEnemies, rDrawTool, rDrawColor, rDrawSize,
    rConditions, rPaintedZones, rContextMenu, rDefeated,
    rWalls, rRooms, rDoors, rLights, rDifficult, rTerrainDrag, rTerrainErase, rAttackPending, rForcedPending, rTimedEffects, rDmMode, rLightSelected, rNewLightRadiusFt, rLightDrag, rDoorPlacement, rDoorPreview, rHoveredDoorId, rWallPenLast, rWallChain, rWallCursor, rWallVertexHover, rWallVertexDrag, rHoveredRoomId, roomRevealAnimRef,
    rGridVisible, rGridSize, rGridSnap, rGridAutoSize, rTokenSizeOverride, rGridLineWidth,
    rGridOriginX, rGridOriginY, rGridCalibrating, rEnemyHighlight, rHighlightLocked,
    rSelectedToken, rMultiSelected, rTokenGroups, rGroupNames, rGroupSeq, rTurn, rUndo, rTurnGen, rUndoGesture, rAutosaveDirty, rAreaSelectMode, rAreaSelectRect, groupDragRef, pendingDeselectRef, rHighlightAlpha, rGridDmAlpha, rBgDmOpacity, rActiveSpells, rMapSize,
    rDMPreviewActive, rDMPreviewZoom, rDMPreviewPan,
    dragRef, rafRef, drawCanvasRef, isDrawingRef, lastDrawRef, bcRef, wsRef,
    panDragRef, rPanOffset, visualPosRef, rMovePath, currentStrokeRef, strokeQueueRef,
    activeStrokeAnim, shapePointsRef, isShapeDrawingRef, bgBufferRef,
    drawChangedRef, dmLocalPan, dmLocalZoom, dmPrivateReturnAnim, dmShiftReturnAnim,
    visualZoomRef, visualPanRef,
    zoneDragRef, areaSpellDragRef, defeatedAnimRef, _ctx2dRef, invisAlphaRef, strokeHistoryRef, strokeBaseRef, strokeBaseVerRef,
    rPointerPos, rMeasure, rShiftHeld, rSpellKind, rHoveredPaintedZoneId, rSelectedPaintedZoneId, rCursorScreenPos, pointerThrottleRef, bgTransitionRef, gridCalibRef, gridCalibCurrRef,
    gridCalibHoverRef, highlightStartRef, dmPreviewBcastRef, rDmCam, rPlayerScreens, zoneAppearRef,
    isSpellLineDrawingRef, spellLineStartRef, rSpellPreview, rAreaPlacementPending,
    cinematicActiveRef, cinematicRef, cinematicCamRef,
    rCtrlPanToggle, rCtrlPanSnapshot, rShiftPanToggle, rSpaceHeld,
    rAppStyle, rPhosphor, rTileMap, rTileCanvas, rTileLive, rTileBrush, rTileDrag, rTileHover, rTileHoverPx, rTileSel, rTileFocus, rTileRestore, rTileRegen,
    rDialog, rDialogT0, rDialogs, dialogHostRef,
    rSheetShow, rPlayerReach, rBoard, rPhysPending,
  };
}

export type DMRefs = ReturnType<typeof useDMRefs>;
