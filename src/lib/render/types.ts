import type { MutableRefObject } from 'react';
import type {
  PosMap, Player, PaintedZone, Spell, SpellPreview,
  ConditionsMap, DefeatedMap, TokenSizeMap, StrokeAnimState, Point, DrawTool,
  Wall, Room, Door, TurnState,
} from '@/types';

export interface GridCalib {
  sx: number;
  sy: number;
}

export interface GridCalibCurr {
  cx: number;
  cy: number;
}

export interface GridCalibHover {
  hx: number;
  hy: number;
}

export interface CinematicCamera {
  active: boolean;
  tgtZoom: number;
  curZoom: number;
  tgtPan: { x: number; y: number };
  curPan: { x: number; y: number };
}

export interface FrameContext {
  sc: number;
  ox: number;
  oy: number;
  mw: number;
  mh: number;
  isDM: boolean;
  /**
   * Escala del nom sota els tokens (`nameScaleFor` a `render/tokens.ts`). Només la posa la pantalla
   * de jugador; al DM és 1 (les seves barres de vida van just a sota del nom i el tocarien).
   */
  labelScale?: number;
  /**
   * Pantalla de jugador: els noms dels tokens s'hi apunten (en lloc de pintar-se) i `renderNameTags`
   * els pinta tots junts, sense encavalcar-se. Una llista nova a cada frame. Al DM, absent.
   */
  nameTags?: import('./tokens').NameTag[];
  /** Màscara de siluetes dels tokens (`renderTokenScene`): on els noms s'esvaeixen. */
  figMask?: CanvasRenderingContext2D;
  pp: PosMap;

  rPaintedZones:    MutableRefObject<PaintedZone[]>;
  rContextMenu:     MutableRefObject<unknown>;
  zoneAppearRef:    MutableRefObject<Record<string, number>>;

  isShapeDrawingRef: MutableRefObject<boolean>;
  shapePointsRef:    MutableRefObject<{ x: number; y: number }[]>;

  activeStrokeAnim: MutableRefObject<StrokeAnimState | null>;
  strokeQueueRef:   MutableRefObject<StrokeAnimState[]>;
  drawCanvasRef:    MutableRefObject<HTMLCanvasElement | null>;

  rActiveSpells:    MutableRefObject<Spell[]>;
  setActiveSpells:  (spells: Spell[]) => void;
  rSpellPreview?:   MutableRefObject<SpellPreview | null>;

  rConditions:      MutableRefObject<ConditionsMap>;
  rDefeated:        MutableRefObject<DefeatedMap>;
  defeatedAnimRef:  MutableRefObject<Record<string, number>>;
  invisAlphaRef:    MutableRefObject<Record<string, number>>;

  rEnemyHighlight:  MutableRefObject<boolean>;
  rHighlightAlpha:  MutableRefObject<number>;
  rHighlightLocked: MutableRefObject<boolean>;
  highlightStartRef:MutableRefObject<number | null>;

  visualPosRef:     MutableRefObject<PosMap>;
  rPlayers:         MutableRefObject<Player[]>;
  rTokenSizeOverride: MutableRefObject<TokenSizeMap>;
  // Previsualització del moviment del token de jugador durant el drag (pantalla de jugador):
  // { id, x, y } (cantonada sup-esq, com rPos). El token real es queda quiet fins a deixar
  // anar; mentrestant es pinta un ghost semitransparent a aquesta posició.
  rDragPreview?:    MutableRefObject<{ id: string; x: number; y: number } | null>;
  // Camí de moviment pendent per token (pantalla de jugador): polilínia (cantonada sup-esq,
  // origen inclòs com a `pts[0]`) que el token recorre vorejant les parets (forma d'L) amb
  // progrés per longitud d'arc `t` (ease-out), en lloc de línia recta.
  rMovePath?:       MutableRefObject<Record<string, { pts: { x: number; y: number }[]; t: number; speed?: number }>>;

  rGridVisible:     MutableRefObject<boolean>;
  rGridSize:        MutableRefObject<number>;
  rGridLineWidth:   MutableRefObject<number>;
  rGridOriginX:     MutableRefObject<number>;
  rGridOriginY:     MutableRefObject<number>;
  rGridCalibrating: MutableRefObject<boolean>;
  rGridDmAlpha:     MutableRefObject<number>;

  gridCalibRef:     MutableRefObject<GridCalib | null>;
  gridCalibCurrRef: MutableRefObject<GridCalibCurr | null>;
  gridCalibHoverRef:MutableRefObject<GridCalibHover | null>;

  rPointerPos:      MutableRefObject<{ x: number; y: number } | null>;
  rMeasure?:        MutableRefObject<{ a: Point | null; b: Point | null }>;
  rDrawTool?:       MutableRefObject<DrawTool>;
  rSelectedToken:   MutableRefObject<number | string | null>;
  rMultiSelected:   MutableRefObject<Set<number | string>>;
  rTurn?:           MutableRefObject<TurnState>;

  rLibEnemies:         MutableRefObject<import('@/types').LibEnemy[]>;

  zoneDragRef?: MutableRefObject<{ zoneId: string; startMx: number; startMy: number; origPoints: { x: number; y: number }[]; origBbox: { left: number; top: number; right: number; bottom: number; cx: number; cy: number; w: number; h: number } } | null>;
  rHoveredPaintedZoneId?: MutableRefObject<string | null>;
  rSelectedPaintedZoneId?: MutableRefObject<string | null>;

  // Parets + sales fosques (eina "Parets")
  rWalls?:            MutableRefObject<Wall[]>;
  rRooms?:            MutableRefObject<Room[]>;
  rDoors?:            MutableRefObject<Door[]>;
  rDoorPlacement?:    MutableRefObject<{ roomId: string | null; anchor?: { wall: Wall; s: number } } | null>;
  rDoorPreview?:      MutableRefObject<{ a: Point; b: Point } | null>;
  rHoveredDoorId?:    MutableRefObject<string | null>;
  rWallPenLast?:      MutableRefObject<Point | null>;
  rWallCursor?:       MutableRefObject<{ x: number; y: number; onVertex: boolean } | null>;
  /** Vèrtex de paret sota el cursor (o el que s'està arrossegant): es pinta com a nansa. */
  rWallVertexHover?:  MutableRefObject<Point | null>;
  rWallVertexDrag?:   MutableRefObject<{ orig: Point; base: Wall[] } | null>;
  rHoveredRoomId?:    MutableRefObject<string | null>;
  /**
   * Pantalla de jugador (v6.23): tokens de jugador que el DM ha recol·locat i que SALTEN (no
   * llisquen): d'on surten i quan. Veure `tokenJumpPhase` (`render/tokens.ts`).
   */
  rTokenJump?:        MutableRefObject<Record<string, { from: Point; at: number }>>;
  roomRevealAnimRef?: MutableRefObject<Record<string, number>>;
  // Punts de llum (torxes) col·locats pel DM; il·luminen la seva sala quan hi ha un token dins.
  rLights?:           MutableRefObject<import('@/types').LightSource[]>;
  rLightSelected?:    MutableRefObject<string | null>;
  /** Mode del DM: a «jugar» s'amaguen les línies d'ajuda de preparar (radi de les llums, contorn de les sales normals). */
  rDmMode?:           MutableRefObject<import('@/lib/dm-mode').DMMode>;
  // Element de fons (mapa) per pintar el terreny memoritzat a les zones explorades.
  mediaEl?:           HTMLImageElement | HTMLVideoElement | null;
  // Estil Píxel: tokens amb figureta (sprites del paquet Oryx) i parts vives del mapa de caselles.
  rAppStyle?:         MutableRefObject<import('@/types').AppStyle>;
  rTileLive?:         MutableRefObject<import('@/lib/tilemap/render').TileLive | null>;
  // Pantalla de figures (`/player?tauler=1`): tokens de jugador que no es pinten mentre el tracker
  // veu la seva figureta en moviment (`FIG_HIDE`), perquè la càmera no els confongui amb la base.
  rHiddenTokens?:     MutableRefObject<Set<string>>;
  /** Mode 3D: l'escena ja pinta aquesta màgia amb els efectes del joc (`lib/three/bridge.ts`), aquí no s'ha de dibuixar. */
  spellIn3D?:         (sp: import('@/types').Spell) => boolean;
}
