import type { SpotifyRef } from '@/lib/spotify/api';

/** Mida del mapa de fons en píxels. */
export interface MapSize {
  width: number;
  height: number;
}

/**
 * Últim canvi de vida que ha fet el DM (`d` = el que ha demanat, abans de retallar a [0, màx.]).
 * `n` puja a cada canvi. El número del cop a la figureta mostra `d`, no la vida que s'ha perdut de
 * debò: un atac de 6 a un token de 2 de vida surt «-6» (si sortís «-2», els jugadors en
 * deduirien la vida). Viatja dins del token: cap camp de sync nou.
 */
/**
 * `k`: d'on ve el cop (v5). Només el cos a cos (o un canvi sense origen, com el ± del lateral) fa
 * l'envestida del token del torn; un conjur o un atac a distància no l'ha de fer.
 */
export type HitKind = 'melee' | 'ranged' | 'spell';
/** `a`: qui ha fet el cop (clau del token). Mana sobre el token del torn per a l'animació (v5 snapshot 10). */
/** `w` (v6.45): amb què (arma de `lib/three/attackFx`, com «espasa» o «arc», o el tipus de la màgia): l'app 3D la posa a la mà. */
export interface HpHit { d: number; n: number; k?: HitKind; a?: string; w?: string }

/** Èxits i fallades (0–3) de les tirades de salvació contra la mort. */
export interface DeathSaves { s: number; f: number }

export interface Player {
  id: number;
  name: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  hp: number;
  hpMax: number;
  hpHit?: HpHit;
  /** Tirades de salvació contra la mort a 0 de vida (`lib/rules/death-saves.ts`). Absent → cap. */
  deathSaves?: DeathSaves;
  /** Velocitat de moviment en peus (1 casella = 5 ft). Absent → DEFAULT_SPEED_FT. Limita el drag des de /player; el DM no té límit. */
  speed?: number;
  /** false → el token no es pot moure des de /player (el DM sempre pot). Absent → true. */
  canMove?: boolean;
  /** Llum que porta (torxa, llanterna, el conjur Llum), en peus: il·lumina en color dins de sales fosques, també per als altres. Absent → DEFAULT_VISION_FT; 0 → sense llum. */
  visionFt?: number;
  /** Visió a les fosques en peus (v5.46): sense llum, hi veu en gris (només per a ell). Absent → la de la raça de la fitxa, o 0. */
  darkvisionFt?: number;
  /** Estil Píxel: figureta del token (criatura del paquet Oryx, `CREATURES`). Absent → cercle de color. */
  sprite?: string;
  /** Estil Píxel: retrat (dataURL PNG de 48 px fet amb el generador de retrats). */
  portrait?: string;
  /** Fitxa de la API (`/characters`) triada a mà. Absent → la del mateix primer nom (`characterFor`). */
  characterId?: string;
  /** Mode 3D: model del catàleg triat a mà (absent → el del personatge al catàleg, o cartell). */
  model3d?: string;
  /** Mode 3D: multiplicador d'escala del model (absent → 1). */
  model3dScale?: number;
}

/**
 * Fitxa d'un personatge a les pantalles de jugador (camp `sheet` del STATE i del STRUCT; pesat:
 * només s'envia quan canvia; `null` = amagada). És una foto amb només les parts que ha triat
 * el DM (`buildSheetShow` a `lib/characters.ts`): la pantalla no necessita la API.
 */
export interface SheetShow {
  id: string;
  name: string;
  subtitle: string;
  level: number;
  xp: number;
  xpFrom: number;
  xpNext: number | null;
  stats: { label: string; value: string }[];
  abilities: { label: string; score: number; save: boolean }[];
  sections: { title: string; text: string }[];
  color: string;
  sprite?: string;
  portrait?: string;
}

/** Estil de l'app: el clàssic de sempre o el Píxel (sprites, mapes de caselles). */
export type AppStyle = 'classic' | 'pixel' | '3d';
/** Escenari 3D obert (un mapa del catàleg: «Obrir escenari 3D»). null = el pla amb la imatge del mapa. */
export interface Scene3DState {
  mapId: string;
  /** Alçada del tall de sostre (m sobre el terra); per defecte, la de l'escenari o 2,6 m. */
  tallSostre?: number;
  /** false = el DM ha tret el tall (tecla H). Absent = tallat. */
  sostre?: boolean;
}


export interface Point {
  x: number;
  y: number;
}

export interface BBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface PaintedZone {
  id: string;
  element: string;
  points: Point[];
  bbox: BBox;
}

// Un tram de paret dibuixat pel DM. Les sales fosques es deriven del conjunt de parets.
export interface Wall {
  a: Point;
  b: Point;
  /** Generada pel mapa de caselles (es regenera sola; les dibuixades a mà no la porten). */
  tile?: boolean;
}

// Porta: un tram SOBRE una paret (segment a–b alineat amb la paret). Una porta OBERTA
// s'exclou de les "parets efectives" (llum i col·lisió hi passen); una porta TANCADA
// deixa la paret sencera (torna a bloquejar). La paret sencera segueix sempre al graf
// de detecció de sales (la porta no parteix la sala).
export interface Door {
  id: string;
  a: Point;
  b: Point;
  /** false → porta tancada (bloqueja llum i moviment). Absent → oberta. */
  open?: boolean;
}

// Sala detectada (una cara tancada del graf de parets). El polígon `points` es recalcula
// a cada canvi de parets; `dark`/`revealed` els controla el DM.
export interface Room {
  id: string;
  points: Point[];
  bbox: BBox;
  name: string;
  dark: boolean;      // true → habitació fosca (overlay de foscor + ull, com Photoshop)
  revealed: boolean;  // true → revelada als jugadors (només aplica quan dark)
  /** Música de la sala (v6.30, Spotify): mana sobre la del mapa quan el grup hi és. */
  music?: SpotifyRef;
}

export type SpellType =
  | 'fireball' | 'lightning' | 'magic_beam' | 'magic_missile' | 'hideous_laughter' | 'burning_hands' | 'sleep' | 'grease'
  // Grimoris dels personatges (Notion): veure `SPELLBOOKS` a constants
  | 'ray_of_frost' | 'shocking_grasp' | 'mage_hand' | 'prestidigitation' | 'mage_armor' | 'shield' | 'detect_magic'
  | 'light' | 'sacred_flame' | 'thaumaturgy' | 'bless' | 'cure_wounds' | 'charm_person'
  // Efectes de les criatures (v5 snapshot 9): alès, rajos, mirades… (veure `lib/monster-powers.ts`).
  | 'breath_fire' | 'breath_cold' | 'breath_poison' | 'breath_acid' | 'fire_bolt' | 'necrotic_ray' | 'eye_ray'
  | 'hold' | 'dread' | 'cloud' | 'vanish' | 'thunder' | 'entangle' | 'radiant_bolt' | 'acid_arrow'
  // Ona d'una criatura invisible (v5.45, `render/ripple.ts`): no és cap màgia.
  | 'ripple';

export interface Spell {
  id: string;
  type: SpellType;
  points: Point[];
  startTime: number;
  /** Radi de l'àrea en peus (poders de les criatures: un núvol de 15 ft, un xiscle de 20…). */
  aoeFt?: number;
}

/** Token que el cursor assenyala mentre s'apunta una acció: només el veu el DM (no viatja). */
export interface ReachHover { x: number; y: number; R: number; ft: number | null; out: boolean; long?: boolean }

/** Zona d'un atac: dins de l'abast, a l'abast llarg (desavantatge) o fora. */
export type ReachZone = 'in' | 'long' | 'out';

export type SpellPreview =
  /**
   * `rangeFt`: abast màxim (es pinta un cercle d'abast al voltant de `start`). `outOfRange`:
   * el cursor és fora de l'abast → tot es pinta en vermell, però el clic s'accepta igualment.
   */
  | { mode: 'line'; start: Point; end: Point; /** Màgia que s'apunta (el mode 3D la prepara abans que surti). */ spellType?: string; rangeFt?: number; outOfRange?: boolean; hover?: ReachHover; /** Peus mesurats (per caselles si hi ha graella). */ ft?: number | null;
      /** Alè d'una criatura: la forma que es pinta (con o línia de llargada fixa cap al cursor). */ breath?: { shape: 'cone' | 'line'; lengthFt: number; color: string } }
  | { mode: 'area_place'; origin: Point; center: Point; spellType: string; outOfRange?: boolean; hover?: ReachHover; /** Poders de criatures: radi i abast propis. */ aoeFt?: number; rangeFt?: number }
  /**
   * Atac d'un token (menú «Atacs»): línia de la vora del token al cursor, anell de l'abast i,
   * si en té, de l'abast llarg. Distàncies vora a vora. Només avís: el clic s'accepta sempre.
   */
  | { mode: 'attack'; key?: string; start: Point; startR: number; end: Point; label: string; normalFt: number; longFt?: number; zone: ReachZone; ft: number | null; hover?: ReachHover;
      /** Pantalles de jugador: només l'anell de l'abast i el nom, sense la línia cap on apunta (`previewForPlayers`). */
      ringOnly?: boolean };

/** Atac triat al menú d'un token que espera l'objectiu (veure `aimAttack`). */
export interface AttackPending {
  /** Token que ataca (`pl_*`/`lib_*`): la posició es llegeix a cada moviment (el menú flotant pot ser vell). */
  key: string;
  label: string; normalFt: number; longFt?: number;
  /** Tipus de dany de l'arma: el pop-up de dany el proposa. */
  damageType?: import('@/lib/characters').DamageType;
  /** Cos a cos, a distància o llançadissa: decideix si el cop fa l'envestida. */
  kind?: import('@/lib/characters').AttackKind;
  /** Pila de munició que gasta el tret (`SheetAttack.ammo`). */
  ammo?: string;
  /** Bonus d'atac («+5») i tirades de dany (principal + extra) i opcionals, per a la guia de tirada. */
  bonus?: string;
  rolls?: import('@/lib/characters').DamageRoll[];
  riders?: import('@/lib/characters').DamageRoll[];
}

/** Pop-up de dany obert al costat del token objectiu (`DamagePopup`). */
export interface DamagePrompt {
  targetKey: string;
  label: string;
  damageType?: import('@/lib/characters').DamageType;
  /** Capsa del token objectiu a la finestra (px de client), per col·locar-lo al costat. */
  anchor: { l: number; r: number; t: number; b: number };
  /** Cos a cos (el token del torn fa l'envestida) o a distància (sense envestida). */
  hitKind?: HitKind;
  /** Qui ataca i si era fora d'abast (per a l'historial del combat). */
  attackerKey?: string;
  outOfRange?: boolean;
  /** A l'abast llarg (desavantatge). */
  longRange?: boolean;
  /** Bonus d'atac i tirades de dany de l'arma (v5.43): una fila per tipus al pop-up i la guia de tirada. */
  bonus?: string;
  rolls?: import('@/lib/characters').DamageRoll[];
  riders?: import('@/lib/characters').DamageRoll[];
}

/**
 * Màgia triada que espera el clic de destí. `mode: 'line'` → el clic fixa la punta del
 * raig; `'area'` (o absent) → el centre de l'àrea. En tots dos casos el destí es limita a
 * l'abast del conjur (`spellRangeFt`) mesurat des d'`origin`.
 */
export interface AreaSpellPending {
  type: SpellType;
  origin: Point;
  mode?: 'line' | 'area';
  /** Poder d'una criatura (encanteri o acció): el seu abast, àrea i efecte manen sobre els del tipus. */
  power?: CastPower;
}

/** Poder d'una criatura a punt de llançar-se (v5 snapshot 9): `lib/monster-powers.ts`. */
export interface CastPower {
  /** Token que el llança i id del poder (per a la recàrrega). */
  key: string;
  powerId: string;
  title: string;
  fx: import('@/lib/rules/spell-effects').SpellEffect | null;
  rangeFt: number;
  aoeFt?: number;
  /** Con o línia de longitud fixa que surt del llançador (alès). */
  lineFt?: number;
  dc?: number;
  attack?: number;
  dice?: string;
  recharge?: number;
  /** Habilitat de jugador que torna amb un descans, i la clau de `powerSpent` (els que comparteixen ús, la mateixa). */
  rest?: 'short' | 'long';
  spentKey?: string;
}

export type DrawTool = 'none' | 'pen' | 'eraser' | 'shape' | 'pointer' | 'wall' | 'light' | 'tiles' | 'terrain';

// Punt de llum (torxa/llàntia) col·locat pel DM dins d'una sala. Només s'activa (i els
// jugadors veuen la seva zona) si un token de jugador és dins de la mateixa sala.
export interface LightSource {
  id: string;
  x: number;
  y: number;
  radiusFt: number;
}

export interface StrokeData {
  points: Point[];
  color: string;
  size: number;
  tool: DrawTool;
}

export interface StrokeAnimState extends StrokeData {
  idx: number;
  ptsPerFrame: number;
}

export interface LibEnemy {
  id: number;
  templateId: string;
  name: string;
  color: string;
  hpMax: number;
  hp: number;
  hpHit?: HpHit;
  /** XP que dona en ser derrotat (de la plantilla o de la BD). Absent/0 = cap. */
  xp?: number;
  R: number;
  visible: boolean;
  imageData: string | null;
  /** Estil Píxel: figureta del token (criatura del paquet Oryx). */
  sprite?: string;
  /** Aliat/NPC: surt a «Aliats» de l'escena i el «ressaltar enemics» no el marca. */
  ally?: boolean;
  /**
   * Abast i defenses de dany (de la BD, v5). Copiades en afegir-lo; NO viatgen als jugadors
   * (`libEnemiesForPlayers`): delatarien les debilitats de l'enemic.
   */
  defenses?: import('@/lib/rules/damage').Defenses;
  /** Bloc de 5e de la BD copiat en afegir-lo (v5 snapshot 7). Com `defenses`, NO viatja als jugadors. */
  block?: import('@/lib/monsters').Monster;
  /** Mode 3D: model del catàleg triat a mà (absent → el de la plantilla al catàleg, o cartell). */
  model3d?: string;
  /** Mode 3D: multiplicador d'escala del model (absent → 1). */
  model3dScale?: number;
}

export interface ContextMenuState {
  id: number | string;
  name: string;
  x: number;
  y: number;
  isPaintedZone?: boolean;
  isAreaSpell?: boolean;
  isLibEnemy?: boolean;
  libEnemyId?: number;
  tokenPos?: Point | null;
  isMultiSelect?: boolean;
  ids?: (number | string)[];
  /** Group the token/selection currently belongs to (fully), if any. */
  existingGroupId?: string;
  /**
   * Capsa del token a la finestra (px de client) quan el menú s'obre des del mapa: el menú es
   * col·loca al costat, centrat verticalment, en lloc de sota el cursor (veure `ContextMenuOverlay`).
   */
  anchor?: { l: number; r: number; t: number; b: number };
  /** Set when the right-click landed on a detected room (walls tool). */
  isRoom?: boolean;
  roomDark?: boolean;
  roomRevealed?: boolean;
  /** Centre del token de jugador (coords de mapa): origen dels conjurs del seu grimori. */
  casterPos?: Point;
  /** Hi ha atacs al menú (jugadors i enemics). */
  canAttack?: boolean;
  /**
   * Menú senzill d'un element del mapa (paret, porta, llum): una etiqueta de tipus i les accions.
   * El clic dret obre sempre un menú i mai esborra directament (v5.79); Alt + clic dret, sí.
   */
  kindLabel?: string;
  items?: { label: string; danger?: boolean; run: () => void }[];
}

export interface SceneConfigMenuState {
  id: number | string;
  name: string;
  tokenPos: Point | null;
  menuX: number;
  menuY: number;
}

export interface ShapeMenuState {
  points: Point[];
  bbox: BBox;
  cx: number;
  cy: number;
}

export interface SpellMenuState {
  points: Point[];
  cx: number;
  cy: number;
  mode?: 'path' | 'line' | 'area';
}

/**
 * Estat (condició) de D&D que es pot aplicar a un token.
 * L'isotip vectorial corresponent viu a `src/lib/conditions/icons.ts` (mateixa `id`).
 */
export interface Condition {
  id: string;
  /** Nom en català — l'únic que es pinta a la UI. */
  label: string;
  /** Traducció castellana (finestreta d'ajuda del menú). */
  es: string;
  /** Traducció anglesa (finestreta d'ajuda del menú). */
  en: string;
  /** Color identificatiu de l'estat: badge, segment de l'anell i ressaltat del menú. */
  color: string;
  /** Benefici d'una màgia (Escut, Beneït…), no un estat de 5e. */
  buff?: true;
}

export interface Element {
  id: string;
  label: string;
  color: string;
  glow: string;
  emoji: string;
}

// Sistema per torns (iniciativa). El DM és la font de veritat; el jugador el rep
// sincronitzat per limitar el moviment del token actiu segons el saldo restant.
export interface TurnState {
  active: boolean;               // combat en curs
  order: (number | string)[];    // ordre de torn: ids plans de token (pl_*, lib_*)
  turnIndex: number;             // índex dins `order` del token que té el torn
  round: number;                 // ronda actual (comença a 1)
  activeRemainingFt: number;     // peus de moviment que li queden al token actiu
  // Saldo de peus amb què va acabar cada token que ja ha passat aquesta ronda (per poder
  // "recuperar" el seu torn tal com havia quedat). Es neteja a cada ronda nova.
  remaining?: Record<string, number>;
  /**
   * Tokens que juguen junts: clau del token → id del grup. Els membres d'un grup tenen UN sol torn
   * (tots actius alhora). Un token que no hi és juga sol.
   */
  together?: Record<string, string>;
  /** Nom de cada grup de `together` (per al rètol de torn i la barra). */
  groupNames?: Record<string, string>;
}

export type PosMap = Record<number | string, Point>;
export type ConditionsMap = Record<string, string[]>;
export type DefeatedMap = Record<string, boolean>;
export type TokenSizeMap = Record<string, number>;

/**
 * Enquadrament de la càmera en coordenades de MAPA (centre + extensió visible).
 * Independent de la mida i el format de la finestra: veure `src/lib/camera.ts`.
 */
export interface CamRect { cx: number; cy: number; w: number; h: number }

/**
 * Mode tauler (figuretes físiques, `lib/board.ts`): la pantalla de jugador oberta amb
 * `?tauler=1` no segueix l'enquadrament del DM sinó una escala fixa (1 casella = 1 polzada
 * física) centrada a (`cx`, `cy`) del mapa. Camp lleuger del STATE i del STRUCT.
 */
/** Què mostra la pantalla de figures durant el calibratge automàtic del tracker (`FIG_CALIB`). */
export type FigCalibMode = 'white' | 'black' | 'tl' | 'tr' | null;

export interface BoardView {
  on: boolean;
  /** Amplada física de la imatge de la pantalla del tauler, en cm. */
  widthCm: number;
  /** Centre del tauler en coordenades de mapa. */
  cx: number;
  cy: number;
}

// ── Diàlegs de personatges (veure `lib/dialog/`) ──────────────────────────────
/** Com es diu una línia: canvia el color, la velocitat i la finestra. */
export type DialogStyle = 'normal' | 'crit' | 'xiuxiueig' | 'pensament';
/** Què fa la càmera en una línia d'escena. */
export type DialogCamMode = 'auto' | 'enfoca' | 'dos' | 'quiet';

/** Diàleg preparat, desat a un token (dins de la partida i del desat automàtic). */
export interface SavedDialog {
  id: string;
  title: string;
  /** Guió en format teatre (`Nom (opcions): text`), veure `lib/dialog/script.ts`. */
  script: string;
  /** Nom del guió → token de l'escena (`pl_3`, `lib_7`) o `null` = veu sense token. */
  cast: Record<string, string | null>;
  /** Començar just després de la cinemàtica de boss del token que el té desat. */
  afterBoss?: boolean;
}

/**
 * Diàleg que es veu ara mateix a totes les pantalles: camp lleuger `dialog` del STATE i del
 * STRUCT (`null` = cap). El retrat NO viatja: cada pantalla el treu del token (`tokenId`).
 */
export interface DialogSync {
  /** Id de l'execució (canvia a cada llançament). */
  id: string;
  /** Línia del guió (canvia a cada intervenció, també en tornar enrere). */
  line: number;
  /** Escena (barres, càmera, caixa) o globus sobre el token (combat). */
  kind: 'scene' | 'bubble';
  tokenId: string | null;
  /** Nom que es veu (buit = veu sense nom, «???»). */
  name: string;
  /** Sense retrat ni càmera: narrador, «???» o algú que els jugadors no poden veure. */
  voice: boolean;
  text: string;
  style: DialogStyle;
  cps: number;
  /** Mil·lisegons que feia que havia començat la línia quan el DM ha enviat el missatge. */
  age: number;
  /** El DM ha completat la línia: totes les pantalles la mostren sencera. */
  done: boolean;
  bars: boolean;
  /** Enquadrament de la càmera (coords de mapa) o `null` = vista normal. */
  cam: CamRect | null;
  /** Opcions de resposta numerades (quan la línia en té). */
  options?: string[];
}

export interface BCStateMessage {
  type: 'STATE';
  pos?: PosMap;
  /** @deprecated Càmera en píxels de pantalla del DM: només per a clients antics. Usa `cam`. */
  zoom?: number;
  /** @deprecated Càmera en píxels de pantalla del DM: només per a clients antics. Usa `cam`. */
  panOffset?: Point;
  /** Enquadrament autoritatiu del DM en coords de mapa (mana sobre `zoom`/`panOffset`). */
  cam?: CamRect;
  players?: Player[];
  conditions?: ConditionsMap;
  defeated?: DefeatedMap;
  paintedZones?: PaintedZone[];
  gridVisible?: boolean;
  gridSize?: number;
  gridSnap?: boolean;
  gridOriginX?: number;
  gridOriginY?: number;
  gridLineWidth?: number;
  enemyHighlight?: boolean;
  highlightLocked?: boolean;
  tokenSizeOverride?: TokenSizeMap;
  appMode?: string;
  dmPreviewActive?: boolean;
  dmPreviewZoom?: number;
  dmPreviewPan?: Point;
  libEnemies?: LibEnemy[];
  rooms?: Room[];
  // Parets (camp pesat): el jugador NO les dibuixa, però les necessita per a la línia de
  // visió de la llum dels tokens i per a la col·lisió de moviment (no travessar parets).
  walls?: Wall[];
  // Portes (camp pesat): forats a les parets per on passen la llum i el moviment.
  doors?: Door[];
  // Punts de llum (camp pesat): torxes/llànties col·locades pel DM dins de sales.
  lights?: LightSource[];
  // Terreny difícil (camp pesat): caselles "col,fila" que costen el doble de moviment.
  difficult?: readonly string[];
  // Spells d'àrea actius (dormir/grasa) i regla de mesura: es reconcilien al STATE
  // perquè un DELETE_SPELL o un MEASURE de neteja perduts (reconnexió WS) no deixin
  // l'estat obsolet a la pantalla del jugador (camp pesat: només quan canvia la ref).
  activeSpells?: Spell[];
  measure?: { a: Point | null; b: Point | null };
  // Estat del sistema per torns (camp lleuger: petit i s'envia sempre).
  turn?: TurnState;
  // Màgia que el DM està apuntant (radi, abast, punta del raig): els jugadors la veuen en
  // viu. Camp lleuger, s'envia sempre (`null` = cap). Absent → DM antic, no tocar res.
  spellPreview?: SpellPreview | null;
  // Estil Píxel (camp lleuger, sempre): les pantalles de jugador pinten sprites i el rètol píxel.
  appStyle?: AppStyle;
  // Mode 3D: gir i inclinació de la càmera del DM (lleuger, ~20 Hz). Absent → per defecte.
  cam3d?: { yaw: number; pitch: number; lift?: number };
  // Mode 3D: cap on mira cada model quiet a la pantalla del DM (radians del món; `null` = camina). Lleuger.
  face3d?: Record<string, number | null>;
  // Mode 3D: escenari obert (pesat, només quan canvia; `null` = cap). Absent → no tocar res.
  scene3d?: Scene3DState | null;
  // Mode Fòsfor (lleuger, sempre): les pantalles de jugador es veuen com una TV de tub antiga.
  phosphor?: boolean;
  // Mode tauler de les figuretes físiques (lleuger, sempre; `null` = apagat). Veure `BoardView`.
  board?: BoardView | null;
  // Pantalla de figures: tokens de jugador amb un moviment de figureta rebutjat (lleuger, sempre).
  figBack?: string[];
  // Parts vives del mapa de caselles (aigua, torxes, portes): camp pesat (per referència).
  tileLive?: import('@/lib/tilemap/render').TileLive | null;
  // Diàleg en curs (camp lleuger, sempre; `null` = cap). Absent → DM antic, no tocar res.
  dialog?: DialogSync | null;
  // Fitxa d'un personatge a les pantalles (pesat: només quan canvia; `null` = amagada).
  sheet?: SheetShow | null;
  // Escena (imatge + subtítols, `lib/scene`): `scene` només quan canvia (`null` = amagada);
  // `sceneSync` (~30 fps) va en un STATE que no porta res més.
  scene?: import('@/lib/scene').SceneShow | null;
  sceneSync?: import('@/lib/scene').SceneSync;
}

export interface BCStructMessage {
  type: 'STRUCT';
  pos: PosMap;
  zoom: number;
  players: Player[];
  mapSize: MapSize | null;
  /** Mida real del fons del DM (coordenades de mapa): el jugador pot tenir-ne una còpia reduïda. */
  bgSize?: MapSize | null;
  conditions: ConditionsMap;
  defeated: DefeatedMap;
  paintedZones: PaintedZone[];
  panOffset: Point;
  /** Enquadrament autoritatiu del DM en coords de mapa (mana sobre `zoom`/`panOffset`). */
  cam?: CamRect;
  gridVisible: boolean;
  gridSize: number;
  gridSnap: boolean;
  gridOriginX: number;
  gridOriginY: number;
  gridLineWidth: number;
  enemyHighlight: boolean;
  highlightLocked: boolean;
  tokenSizeOverride: TokenSizeMap;
  libEnemies: LibEnemy[];
  rooms?: Room[];
  walls?: Wall[];
  doors?: Door[];
  lights?: LightSource[];
  difficult?: readonly string[];
  // Spells d'àrea actius: al STRUCT perquè un jugador que es connecta tard els vegi.
  activeSpells?: Spell[];
  // Punter i regla de mesura del DM: es reenvien al STRUCT perquè una reconnexió
  // del WS (Safari en tablet suspèn el socket sovint) no els perdi.
  measure?: { a: Point | null; b: Point | null };
  pointerPos?: Point | null;
  turn?: TurnState;
  spellPreview?: SpellPreview | null;
  appStyle?: AppStyle;
  cam3d?: { yaw: number; pitch: number; lift?: number };
  face3d?: Record<string, number | null>;
  scene3d?: Scene3DState | null;
  phosphor?: boolean;
  // Mode tauler de les figuretes físiques (lleuger, sempre; `null` = apagat). Veure `BoardView`.
  board?: BoardView | null;
  // Pantalla de figures: tokens de jugador amb un moviment de figureta rebutjat (lleuger, sempre).
  figBack?: string[];
  tileLive?: import('@/lib/tilemap/render').TileLive | null;
  dialog?: DialogSync | null;
  sheet?: SheetShow | null;
  /**
   * Dibuix a ploma per a qui es connecta tard o carrega una partida. Els traços més antics
   * surten de `strokeHistory` i viatgen ja rasteritzats a `strokeBaseline` (PNG en dataURL),
   * així que el dibuix es reconstrueix sempre com a base + historial. Veure `_capStrokeHistory`.
   */
  strokeHistory?: StrokeData[];
  strokeBaseline?: string | null;
}

export type BCMessage =
  | BCStateMessage
  | BCStructMessage
  | { type: 'BG'; buffer: ArrayBuffer; mimeType: string; withFade?: boolean }
  | { type: 'STROKE'; points: Point[]; color: string; size: number; tool: DrawTool }
  | { type: 'CLEAR_DRAW' }
  // `strokeBaseline` només s'inclou quan la base ha canviat des de l'últim cop que es va
  // enviar: durant una tanda de Ctrl+Z no es toca, i és una imatge de la mida del mapa.
  | { type: 'UNDO_DRAW'; strokeHistory: StrokeData[]; strokeBaseline?: string | null }
  | { type: 'POINTER'; pos: Point | null }
  | { type: 'MEASURE'; a: Point | null; b: Point | null }
  | { type: 'SPELL'; spell: Omit<Spell, 'startTime'> & { startTime: number } }
  | { type: 'DELETE_SPELL'; id: string }
  | { type: 'BOSS_INTRO'; tokenId: number | string; bossName: string; tokenPos: Point | null; cam?: CamRect | null; portraitDataUrl: string | null;
      /** Estil (`BossIntroStyle`); absent = la clàssica. Les de pixel art porten la figureta i la colla. */
      style?: string; sprite?: string | null; party?: { name: string; sprite?: string }[];
      /** Cinemàtica de grup: els altres enemics (`img` = dataURL petit si no tenen figureta). */
      extras?: { name: string; sprite?: string | null; img?: string | null }[];
      /** Missatge escrit pel DM (`{nom}` = nom de l'enemic o del grup). */
      message?: string | null }
  | { type: 'BOSS_INTRO_SKIP' }
  | { type: 'PLAYER_READY' }
  // Format de pantalla d'un client (jugador→DM): el DM llista les pantalles connectades
  // i avisa de quant de mapa veuen fora del seu enquadrament.
  | { type: 'VIEWPORT'; id: string; w: number; h: number; tauler?: boolean }
  // Només BroadcastChannel (mateix PC): una pantalla de jugador es tanca / el tracker amaga tokens a la de figures.
  | { type: 'SCREEN_BYE'; id: string }
  | { type: 'FIG_HIDE'; ids: string[] }
  | { type: 'FIG_PLACE'; off: string[]; ok: string[]; at?: Record<string, { x: number; y: number }> }
  // Tracker sense polaritzador (v5.48, només BroadcastChannel): el tracker demana fotos de la
  // pantalla de figures (cada segon) i aquesta n'envia una quan el que mostra canvia.
  | { type: 'FIG_SNAP_WANT' }
  | { type: 'FIG_SNAP'; w: number; h: number; data: Uint8ClampedArray }
  // Calibratge automàtic del tracker (v5.57): la pantalla de figures es posa blanca, negra o amb
  // una marca a una cantonada (`null` = normal). Caduca als 4 s sense renovar.
  | { type: 'FIG_CALIB'; mode: FigCalibMode }
  | { type: 'TOKEN_MOVE'; id: number | string; x: number; y: number; src?: 'figureta' }
  | { type: 'TOKEN_RELAY'; id: number | string; x: number; y: number; /** Moviment forçat (v5.44): línia recta i ràpida. */ fast?: boolean }
  // Reset de la memòria d'explorat d'una sala: torna a ser negra del tot (fog of war).
  | { type: 'RESET_EXPLORED'; points: Point[] }
  | { type: 'BG_META'; mimeType: string; withFade?: boolean }
  // Capçalera del binari de l'Escena pel WS (nom heretat de l'antic Expositor, que el servidor
  // ja reenvia): sempre amb `target: 'scene'`.
  | { type: 'EXPOSITOR_SHOW_META'; mimeType: string; target?: 'scene'; id?: string }
  // Mèdia de l'Escena pel BroadcastChannel (pel WS va amb la capçalera de dalt).
  | { type: 'SCENE_MEDIA'; id: string; buffer: ArrayBuffer; mimeType: string };

/**
 * Avís visible a la pantalla del DM. Fins ara, una càrrega que fallava (fons il·legible,
 * partida corrupta, desat automàtic sense espai) només deixava rastre a la consola: l'app
 * es quedava igual i no hi havia cap manera de saber què havia passat.
 */
export interface Notice {
  id: number;
  kind: 'error' | 'warn' | 'info';
  text: string;
}

/** Publica un avís a la pantalla del DM. `kind` per defecte: 'error'. */
export type Notify = (text: string, kind?: Notice['kind']) => void;

/**
 * Línia de l'historial del combat (v5 snapshot 7): el que ha passat (atacs, conjurs, estats, rondes).
 * `tone` en tria el color. No és un avís: només es veu al botó d'historial de la barra de torns.
 */
export interface CombatLogEntry { id: number; round: number; text: string; tone: 'hit' | 'spell' | 'effect' | 'heal' | 'info' }
