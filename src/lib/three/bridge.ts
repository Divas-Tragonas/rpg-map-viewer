/**
 * Mode 3D: pont entre els bucles de render 2D (`useRafLoop` del DM i el de `PlayerView`) i
 * l'escena 3D. Sense three.js aquí: `Scene3D` es carrega amb importació dinàmica el primer cop
 * que cal (res al servidor ni al paquet de qui no fa servir el 3D).
 *
 * Cada fotograma en 3D:
 *   1. `begin3D()` prepara la càmera i torna el canvas de la capa 2D (coords de mapa, `sc = k`).
 *   2. El bucle hi pinta les fases de sempre (zones, màgies, graella, foscor…).
 *   3. `renderTokens()` corre contra un llenç buit (`sinkCtx`) perquè avancin els camins, els
 *      LERP i les opacitats amb la MATEIXA lògica que en 2D, i omple els noms.
 *   4. `finish3D()` pinta l'escena i els noms (a la pantalla 2D, damunt dels models).
 */
import { diag3d, diag3dOnce } from './diag';
import { drawHpNumbers3D, hpFxBusy, noteHp3D } from './hpFx3d';
import type { FrameInput, Scene3D, TokenInput } from './Scene3D';
import type { FrameContext } from '@/lib/render/types';
import type { NameTag } from '@/lib/render/tokens';
import { DEFAULT_CAM3D, LIFT_MAX, VFOV_DEG, clampPitch, type Cam3D } from './coords';
import { catalogNow, loadCatalog, resolveModelId, type Catalog, type Slot } from './catalog';
import { isLongSpell } from './events';
import { enemySize3d, playerSize3d } from './size';
import { AREA_SPELL_DATA, FORCED_PATH_SPEED, PERSISTENT_SPELLS, SPELL_BY_TYPE } from '@/constants';
import type { HpHit, Spell } from '@/types';
import { doorsGrey, doorsLight, doorsShown, inDarkness } from '@/lib/render/darkrooms';
import { doorOpenById, withoutDoors, type TileLive } from '@/lib/tilemap/render';
import { isTurnToken } from '@/lib/turn';
import { wake } from '@/lib/render/wake';
import { hasCreature } from '@/lib/sprites/draw';

type SceneMod = typeof import('./Scene3D');
let mod: SceneMod | null = null;
let loading = false;
const scenes = new WeakMap<HTMLElement, Scene3D>();
let failReason: string | null = null;
/** L'escena que ha pintat l'últim fotograma (per al raycast de l'entrada); null = 2D. */
let drawing: Scene3D | null = null;

/** Estat local del 3D en aquesta pantalla. `cam` viatja al STATE com a `cam3d` (lleuger). */
export const view3d = {
  cam: { ...DEFAULT_CAM3D } as Cam3D,
  /** Vista cenital (tecla): pitch màxim i sense gir mentre dura. */
  topDown: false,
  /** DM en mode Preparar: es treballa en 2D (sobre la imatge cenital) encara que l'app sigui 3D. */
  dmPrep: false,
  /** Gir amb el botó del mig en curs. */
  rot: null as null | { x: number; y: number; yaw: number; pitch: number },
};

/** Càmera efectiva (la cenital mana mentre és activa): la que es pinta i la que viatja al STATE. */
export function effectiveCam(): Cam3D {
  return view3d.topDown ? { yaw: 0, pitch: Math.PI / 2 - 0.01, lift: view3d.cam.lift } : { ...view3d.cam };
}

export function setCam3D(c: Partial<Cam3D>): void {
  if (c.yaw !== undefined) view3d.cam.yaw = Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw));
  if (c.pitch !== undefined) view3d.cam.pitch = clampPitch(c.pitch);
  if (c.lift !== undefined) view3d.cam.lift = Math.min(LIFT_MAX, Math.max(0, c.lift));
  wake();
}


/** Vista 2D del DM en px de pantalla: el zoom i el pan que es desen (amb la vista privada, ja sumats). */
export interface ViewIn { W: number; H: number; mw: number; mh: number; zoom: number; pan: { x: number; y: number } }

/** Rectangle de mapa que enquadra la vista (el mateix càlcul que `useRafLoop`) i la seva escala. */
function rectOfView(v: ViewIn): { sc: number; rect: { cx: number; cy: number; w: number; h: number } } {
  const sc = Math.min(v.W / v.mw, v.H / v.mh) * v.zoom;
  const ox = (v.W - v.mw * sc) / 2 + v.pan.x, oy = (v.H - v.mh * sc) / 2 + v.pan.y;
  return { sc, rect: { cx: (v.W / 2 - ox) / sc, cy: (v.H / 2 - oy) / sc, w: v.W / sc, h: v.H / sc } };
}

/** Punt de mapa sota el píxel (sx, sy) del canvas, amb l'alçada del terra (m); null si no toca res. */
export function groundPoint3D(sx: number, sy: number, groundOnly = true): { x: number; y: number; h: number } | null {
  const s = drawing; if (!s) return null;
  const p = s.pick(sx, sy, groundOnly);
  return p ? { x: p.mx, y: p.my, h: s.groundYAtMap({ x: p.mx, y: p.my }) } : null;
}

/**
 * El pan que deixa el punt de mapa `P` (a l'alçada `P.h`) just al píxel (sx, sy), amb el zoom de `v` i
 * el gir `cam` (v7.50). Exacte: desplaçar el centre de la vista d px de mapa desplaça d tot el que hi ha
 * sota qualsevol píxel. És la base del gir al voltant d'un punt, del desplaçament amb el botó del mig
 * (el punt agafat segueix el cursor) i de la roda (el punt de sota el ratolí no es mou), com a Houdini.
 */
export function panKeeping3D(v: ViewIn, cam: Cam3D, P: { x: number; y: number; h: number }, sx: number, sy: number): { x: number; y: number } | null {
  const s = drawing, gs = s?.lastView?.gridSize;
  if (!s || gs == null) return null;
  const { sc, rect } = rectOfView(v);
  const g = s.groundUnder({ W: v.W, H: v.H, rect, cam, gridSize: gs }, sx, sy, P.h);
  if (!g) return null;
  // El centre del rectangle és (W/2 − ox)/sc, amb ox = … + pan: el pan va al revés i en px de pantalla.
  return { x: v.pan.x - (P.x - g.x) * sc, y: v.pan.y - (P.y - g.y) * sc };
}

/** Radians per píxel del gir (mitja volta en ~400 px d'arrossegar). */
const TUMBLE_YAW = 0.008, TUMBLE_PITCH = 0.005;

/**
 * Gir de la càmera (botó esquerre en buit, o Espai + botó esquerre). L'escena segueix el ratolí:
 * arrossegar a la dreta la gira a la dreta i avall la mira més des de dalt. Sempre gira al voltant del
 * punt que mira la càmera (el centre de la pantalla), sense moure el mapa. Amb un token seleccionat
 * (v7.52), aquest punt passa a ser el centre del cos del token (`orbitTarget3D`, amb una transició
 * curta a `useMouseHandlers`) i el token es queda al centre durant tot el gir. La v7.49 el mantenia on
 * era a la pantalla, pels peus, i en girar quedava a sota del centre.
 */
/**
 * On ha d'anar la càmera perquè el centre del cos del token `key` quedi al centre de la vista: el pan
 * total (amb el zoom de `view`) i l'alçada del punt que mira (`lift`). Null si el token no hi és o si
 * no cal tornar-hi (ja s'hi va centrar i el token no s'ha mogut).
 */
let snapped: { key: string; x: number; y: number } | null = null;
/**
 * El DM ha mogut la vista a mà (botó del mig o roda) amb `key` seleccionat: el gir ja no s'hi ha de
 * centrar, ni tan sols el primer cop; es gira al voltant del que enquadra (v7.56).
 */
export function viewMoved3D(key: string | number | null | undefined): void {
  if (key == null) return;
  const p = drawing?.tokenPivot(String(key));
  if (p) snapped = { key: String(key), x: p.x, y: p.y };
}
export function orbitTarget3D(key: string, view: ViewIn): { pan: { x: number; y: number }; lift: number } | null {
  const p = drawing?.tokenPivot(key);
  if (!p) return null;
  // Només el primer cop per a aquest token (v7.55): si ja s'hi ha centrat i el DM després ha mogut la
  // vista (amunt fins al cap, per exemple), es respecta i es gira al voltant del que enquadra. Torna a
  // centrar-s'hi si se selecciona un altre token o si aquest s'ha mogut.
  if (snapped && snapped.key === key && Math.hypot(snapped.x - p.x, snapped.y - p.y) < 1) return null;
  snapped = { key, x: p.x, y: p.y };
  const sc = Math.min(view.W / view.mw, view.H / view.mh) * view.zoom;
  // El centre del rectangle és mw/2 − pan/sc (vegeu `rectOfView`).
  return { pan: { x: (view.mw / 2 - p.x) * sc, y: (view.mh / 2 - p.y) * sc }, lift: Math.min(LIFT_MAX, Math.max(0, p.y3)) };
}

export function rotate3DStart(x: number, y: number): void {
  // Des de la vista cenital: el gir en surt amb la mateixa inclinació.
  if (view3d.topDown) { view3d.cam = effectiveCam(); view3d.topDown = false; }
  // Parteix de la inclinació que es veu: el terra la pot haver aixecat en apropar-se (v7.44).
  const v = drawing?.lastView;
  if (drawing && v) view3d.cam.pitch = Math.max(view3d.cam.pitch, drawing.minPitch({ ...v, cam: { ...view3d.cam } }));
  view3d.rot = { x, y, yaw: view3d.cam.yaw, pitch: view3d.cam.pitch };
}

/** Segueix el gir; torna el pan nou (el pivot no es mou de la pantalla) o null si no n'hi ha cap en curs. */
export function rotate3DMove(x: number, y: number): { pan: { x: number; y: number } | null } | null {
  const r0 = view3d.rot; if (!r0) return null;
  const yaw = r0.yaw - (x - r0.x) * TUMBLE_YAW;
  let pitch = r0.pitch + (y - r0.y) * TUMBLE_PITCH;
  // No més avall del que deixa el terra amb aquest zoom (v7.44): si no, la inclinació desada baixaria
  // per sota de la que es veu i, en tornar amunt, el ratolí faria un tros en buit.
  const v = drawing?.lastView;
  if (drawing && v) pitch = Math.max(pitch, drawing.minPitch({ ...v, cam: { ...view3d.cam, yaw, pitch } }));
  setCam3D({ yaw, pitch });
  return { pan: null };
}
export function rotate3DEnd(): void { view3d.rot = null; }

/**
 * Desplaçament amb el botó del mig (v7.49): la càmera es mou en el pla de la pantalla, com el «track»
 * de Houdini, a la velocitat del punt que mira la càmera (més fina com més zoom). Arrossegar amunt o avall amb la
 * càmera gairebé horitzontal la puja o la baixa (`lift`, el punt que mira s'enlaira); des de dalt és
 * el desplaçament de sempre pel terra. Abans (v7.48) només es podia moure pel terra i, arran de terra,
 * «amunt» la feia avançar.
 */
let track: null | { right: [number, number, number]; up: [number, number, number]; mpp: number; ppm: number; sc: number; view: ViewIn; lift0: number } = null;

export function track3DStart(sx: number, sy: number, view: ViewIn): boolean {
  track = null;
  const s = drawing; if (!s) return false;
  const b = s.viewBasis();
  // Velocitat a la distància del punt que mira la càmera (el pivot), com Houdini (v7.63): la distància
  // depèn del zoom, o sigui que amb zoom el desplaçament és més fi, i no depèn d'on es clica. Abans es
  // feia servir la profunditat del punt clicat: amb la càmera baixa, clicar cap a l'horitzó era clicar
  // un terra llunyà i el desplaçament anava 5 vegades més de pressa que clicant a prop, amb zoom o sense.
  void sx; void sy;
  const depth = Math.max(0.5, b.dist);
  const mpp = (2 * depth * Math.tan((VFOV_DEG * Math.PI) / 360)) / b.H;
  const sc = Math.min(view.W / view.mw, view.H / view.mh) * view.zoom;
  track = { right: [b.right.x, b.right.y, b.right.z], up: [b.up.x, b.up.y, b.up.z], mpp, ppm: b.ppm, sc, view: { ...view, pan: { ...view.pan } }, lift0: view3d.cam.lift ?? 0 };
  return true;
}

/** Segueix el desplaçament (dx, dy: px des del clic); torna el pan total nou, o null. */
export function track3DMove(dx: number, dy: number): { x: number; y: number } | null {
  const t = track; if (!t) return null;
  // L'escena segueix el cursor: la càmera va al revés (a la dreta del cursor, càmera a l'esquerra;
  // avall, càmera amunt).
  const k = t.mpp;
  const mx = (-dx * t.right[0] + dy * t.up[0]) * k, my = (-dx * t.right[1] + dy * t.up[1]) * k, mz = (-dx * t.right[2] + dy * t.up[2]) * k;
  setCam3D({ lift: t.lift0 + my });
  // El centre de la vista es mou (mx, mz) m: el pan va al revés i en px de pantalla.
  return { x: t.view.pan.x - mx * t.ppm * t.sc, y: t.view.pan.y - mz * t.ppm * t.sc };
}

export function track3DEnd(): void { track = null; }

/** Comença a carregar el catàleg (la pantalla de jugador, en rebre `appStyle: '3d'`). */
export function loadCatalog3D(): void { void loadCatalog(); }

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

/**
 * Comprova que el 3D pot arrencar (v7.13): només cal WebGL i el motor. Els models i les animacions es
 * busquen a la carpeta d'assets (`catalog.json` del servidor local); si no hi són, el 3D funciona igual
 * amb **miniatures de taula** (base i figureta de l'app Píxel, `miniature.ts`), sigui quin sigui el
 * dispositiu. Torna el motiu si no pot arrencar (per avisar i tornar a Clàssica).
 */
export async function check3D(): Promise<string | null> {
  if (!webglAvailable()) { diag3d('sense WebGL'); return 'Aquest navegador no té WebGL: el mode 3D no hi pot funcionar.'; }
  if (!mod) { try { mod = await import('./Scene3D'); } catch { diag3d('motor 3D: no carrega'); return 'No s\'ha pogut carregar el motor 3D.'; } }
  diag3d(`3D a punt · ${navigator.userAgent}`);
  return null;
}

/**
 * Busca els models 3D (el catàleg de la carpeta d'assets), amb un segon intent per si el servidor local
 * encara arrencava. Torna true si n'hi ha; false → el 3D anirà amb miniatures.
 */
export async function models3DFound(): Promise<boolean> {
  let c = await loadCatalog();
  if (!c) { await new Promise(r => setTimeout(r, 1500)); c = await loadCatalog(true); }
  return !!c && c.models.length > 0;
}

/** Escena 3D d'aquest escenari (creada el primer cop); null mentre es carrega el mòdul o si falla. */
export function scene3dFor(stage: HTMLElement | null, before: Element | null): Scene3D | null {
  if (!stage || failReason) return null;
  if (!mod) {
    if (!loading) {
      loading = true;
      loadCatalog();
      import('./Scene3D').then(m => { mod = m; wake(); }).catch(() => { failReason = 'No s\'ha pogut carregar el motor 3D.'; });
    }
    return null;
  }
  let s = scenes.get(stage);
  if (!s) {
    try {
      s = new mod.Scene3D(stage, before); scenes.set(stage, s);
      // Depuració i captures automàtiques (només en desenvolupament).
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __scene3d?: unknown }).__scene3d = s;
    }
    catch (err) { failReason = 'No s\'ha pogut crear el context WebGL.'; console.error('[3D]', err); return null; }
  }
  return s;
}

/** Amaga el 3D d'aquest escenari (en sortir del mode o en passar a Preparar). */
export function hide3D(stage: HTMLElement | null): void {
  const s = stage ? scenes.get(stage) : undefined;
  s?.setVisible(false);
  if (drawing === s) drawing = null;
}

/** Escena que ha pintat l'últim fotograma (per a l'entrada); null si la pantalla és en 2D. */
export function drawing3D(): Scene3D | null { return drawing; }

export { cutOf } from './scene3dState';

/** Hi ha alguna cosa animant-se en 3D (per a `wake.ts`: ritme ple). */
/** Cap on miren els models quiets del DM (`face3d` del STATE): el DM l'envia, la pantalla de jugador el segueix. */
export function faces3D(): Record<string, number | null> | null { return drawing?.faces() ?? null; }
let remoteFaces: Record<string, number | null> | null = null;
/** Pantalla de jugador: `face3d` rebut del DM (es fusiona: el DM només n'envia dels models que té). */
export function setFaces3D(f: Record<string, number | null>): void { remoteFaces = { ...remoteFaces, ...f }; }

export function busy3D(): boolean { return !!drawing && (drawing.busy() || hpFxBusy()); }

/**
 * L'escena 3D pinta aquesta màgia amb els efectes del joc: la capa 2D, que es projecta a terra, no la dibuixa (`FrameContext.spellIn3D`)
 * i la seva sacsejada tampoc no compta (el joc porta la seva). Fora del 3D, mai.
 */
export function spellIn3D(sp: Spell): boolean { return !!drawing && drawing.playsSpell(sp.id); }

/** Segons que falten perquè arribi una màgia que l'escena 3D ha llançat (la veu al fotograma següent de sortir); null si no la fa ella. */
export function landsIn3D(id: string): number | null { return drawing?.landsIn(id) ?? null; }

let _sink: CanvasRenderingContext2D | null = null;
/** Llenç d'1 px on els tokens 2D «es pinten» només perquè avanci la seva lògica. */
export function sinkCtx(): CanvasRenderingContext2D | null {
  if (!_sink && typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    _sink = c.getContext('2d');
  }
  return _sink;
}

/**
 * Comença un fotograma 3D. `rect`: el tros de mapa que la vista 2D mostraria (ja amb la càmera
 * de cinemàtica, la vista privada o la local del mòbil). Torna el context de la capa 2D.
 */
export function begin3D(s: Scene3D, o: {
  W: number; H: number; mw: number; mh: number; gridSize: number;
  rect: { cx: number; cy: number; w: number; h: number }; cam?: Cam3D | null; maxPx?: number;
}): CanvasRenderingContext2D | null {
  const cam = o.cam ?? effectiveCam();
  s.setView({ W: o.W, H: o.H, rect: o.rect, cam, gridSize: o.gridSize });
  s.setVisible(true);
  drawing = s;
  return s.beginOverlay(o.mw, o.mh, o.maxPx ?? 4096);
}

/**
 * On ha d'anar el model: amb un camí actiu (vorejant parets), el punt del camí; si no, la
 * posició real del token i no la visual. La visual és el LERP exponencial del 2D (`TOKEN_LERP`,
 * pantalla de jugador): el model ja té la seva locomoció (`locoStep`), i seguir la cua lenta
 * del LERP el feia arrossegar-se a 0,1 m/s durant mig segon abans d'aturar-se.
 */
function target3D(fc: FrameContext, key: string): { x: number; y: number } | undefined {
  const vp = fc.visualPosRef.current[key] as { x: number; y: number } | undefined;
  const mp = fc.rMovePath?.current[key];
  if (vp && mp && (mp.speed === FORCED_PATH_SPEED || !fc.pp[key])) return vp;
  return (fc.pp[key] as { x: number; y: number } | undefined) ?? vp;
}

/**
 * Camí del moviment (vorejant parets) per al model 3D, desplaçat `off` px (els jugadors el porten
 * per la cantonada): l'escena el segueix al pas del token, encara que el 2D l'acabi abans.
 */
function path3D(fc: FrameContext, key: string, off: number): { x: number; y: number }[] | null {
  const mp = fc.rMovePath?.current[key];
  if (!mp || mp.speed === FORCED_PATH_SPEED || mp.pts.length < 2 || !fc.pp[key]) return null;
  return mp.pts.map(p => ({ x: p.x + off, y: p.y + off }));
}

/** Camps del cop del DM i de l'empenta que l'escena 3D fa servir per als esdeveniments. */
function hitOf(fc: FrameContext, key: string, h: HpHit | undefined): Pick<TokenInput, 'hitN' | 'hitD' | 'hitK' | 'hitA' | 'hitW' | 'forced'> {
  return {
    hitN: h?.n, hitD: h?.d, hitK: h?.k, hitA: h?.a, hitW: h?.w,
    forced: fc.rMovePath?.current[key]?.speed === FORCED_PATH_SPEED,
  };
}

/**
 * Gestos demanats des de fora del fotograma (la cinemàtica de boss fa `emote_taunt`): es
 * guarden aquí i el pròxim `finish3D` els passa a l'escena. Sense escena 3D es perden (2D).
 */
let pendingCues: { key: string; slot: Slot }[] = [];
export function cue3D(key: string | number, slot: Slot): void {
  const k = String(key);
  if (!k.startsWith('pl_') && !k.startsWith('lib_')) return;
  pendingCues.push({ key: k, slot });
  if (pendingCues.length > 16) pendingCues = pendingCues.slice(-16);
  wake();
}

/** El ratolí és damunt d'aquesta màgia al menú d'un token: que estigui a punt si la llancen (les personals surten a l'instant). */
let hovered: string | null = null;
export function soon3D(type: string): void {
  if (type === hovered) return;
  hovered = type;
  wake();
}

/** Diagnòstic (`?diag3d=1`): quin model surt per a cada token, i per què cap. */
function diagModel(key: string, name: string | undefined, cat: Catalog | null, id: string | null, why: string): string | null {
  diag3dOnce(`tok:${key}`, `${name ?? key}: ${id ?? `MINIATURA (${cat ? why : 'sense catàleg'})`}`);
  return id;
}

/** Tokens de l'estat 2D (mateixa posició visual, opacitat i visibilitat que el pintat 2D). */
export function tokensFrom(fc: FrameContext): TokenInput[] {
  const cat = catalogNow();
  // Sense models (miniatures): si la carpeta d'assets apareix més tard (servidor que arrenca), es torna a
  // mirar (`loadCatalog` no ho fa més d'un cop cada 20 s).
  if (!cat) void loadCatalog();
  const out: TokenInput[] = [];
  const cond = fc.rConditions.current, def = fc.rDefeated.current;
  const turn = fc.rTurn?.current;
  const sel = fc.rSelectedToken.current, multi = fc.rMultiSelected.current;
  const ov = fc.rTokenSizeOverride.current;
  const hl = fc.rHighlightAlpha.current;
  for (const en of fc.rLibEnemies.current) {
    const key = `lib_${en.id}`;
    const p = (target3D(fc, key) ?? { x: 0, y: 0 }) as { x: number; y: number };
    const R = ov[key] ?? en.R;
    const cs = cond[key] ?? [];
    let alpha: number;
    if (fc.isDM) alpha = en.visible === false || cs.includes('invisible') ? 0.3 : 1;
    else alpha = (fc.invisAlphaRef.current[key] as number | undefined) ?? (en.visible === false ? 0 : 1);
    out.push({
      key, x: p.x, y: p.y, R,
      modelId: diagModel(key, en.name, cat, resolveModelId(cat, { model3d: en.model3d, key, templateId: en.templateId }), `model3d=${en.model3d ?? '-'} plantilla=${en.templateId ?? '-'}`),
      scale: en.model3dScale ?? 1, size: enemySize3d(en, ov[key], fc.rGridSize.current),
      color: en.color, image: en.imageData ?? null, sprite: hasCreature(en.sprite) ? en.sprite : null, side: en.ally ? 'ally' : 'enemy',
      hp: en.hpMax > 0 ? en.hp : null, hpMax: en.hpMax > 0 ? en.hpMax : null,
      defeated: !!def[key], conditions: cs, alpha,
      selected: sel === key || multi.has(key), activeTurn: isTurnToken(turn, key),
      // Halos com al 2D (`renderLibEnemyTokens`): el ressaltar enemics i el torn fan resplendir el color.
      glow: Math.max(
        hl > 0.01 && en.visible !== false && !def[key] && alpha > 0.3 && !en.ally ? hl : 0,
        isTurnToken(turn, key) && !def[key] && alpha > 0.3 ? 1 : 0),
      phase: isTurnToken(turn, key) ? 0 : en.id * 0.43,
      invis: cs.includes('invisible') && (fc.isDM || !cs.includes('outlined')),
      showStates: fc.isDM || !cs.includes('invisible'),
      ...hitOf(fc, key, en.hpHit),
      path: path3D(fc, key, 0),
    });
  }
  for (const pl of fc.rPlayers.current) {
    const key = `pl_${pl.id}`;
    const R = ov[key] ?? 22;
    // Recol·locat pel DM a la pantalla de jugador (`rTokenJump`, v6.23): el 2D el fa saltar perquè la
    // visió no destapi les sales del mig, però el model 3D hi camina (v7.07: saltava a cada moviment
    // del DM). La visió continua sent la del 2D.
    const corner = (target3D(fc, key) ?? { x: pl.x, y: pl.y }) as { x: number; y: number };
    const c = { x: corner.x + R, y: corner.y + R };
    const cs = cond[key] ?? [];
    let alpha = 1;
    if (fc.isDM) alpha = pl.visible === false || cs.includes('invisible') ? 0.3 : 1;
    else {
      if (fc.rHiddenTokens?.current.has(key) || inDarkness(fc, c.x, c.y)) alpha = 0;
      else if (cs.includes('invisible') && !cs.includes('outlined')) alpha = 0.55;
    }
    out.push({
      key, x: c.x, y: c.y, R,
      modelId: diagModel(key, pl.name, cat, resolveModelId(cat, { model3d: pl.model3d, key, name: pl.name }), `model3d=${pl.model3d ?? '-'}`),
      scale: pl.model3dScale ?? 1, size: playerSize3d(ov[key], fc.rGridSize.current),
      color: pl.color, image: pl.portrait ?? null, sprite: hasCreature(pl.sprite) ? pl.sprite : null, side: 'pl',
      hp: pl.hpMax > 0 ? pl.hp : null, hpMax: pl.hpMax > 0 ? pl.hpMax : null,
      defeated: !!def[key], conditions: cs, alpha,
      selected: sel === key || multi.has(key), activeTurn: isTurnToken(turn, key),
      glow: isTurnToken(turn, key) && !def[key] ? 1 : 0, phase: 0,
      invis: cs.includes('invisible'), showStates: true,
      ...hitOf(fc, key, pl.hpHit),
      path: path3D(fc, key, R),
    });
  }
  return out;
}

/** Parets i portes del mapa de caselles per a l'escena; les portes, com les veu aquesta pantalla. */
function reliefOf(fc: FrameContext): FrameInput['relief'] {
  const live = fc.rTileLive?.current, doors = fc.rDoors?.current ?? [];
  if (!live?.relief) return null;
  const open = doorOpenById(doors);
  return { live, doors: fc.isDM
    ? { open, shown: () => true, light: () => 1, grey: () => 0 }
    : { open, shown: doorsShown(fc, doors), light: doorsLight(fc, doors), grey: doorsGrey(fc, doors) } };
}

/** El mapa de caselles tal com l'ha de pintar la capa 2D: sense les portes si l'escena ja les fa amb relleu. */
export function flatLive(live: TileLive | null): TileLive | null {
  return live && drawing?.hasWalls(live) ? withoutDoors(live) : live;
}

/** L'escena pinta aquest mapa amb parets amb relleu. */
export function relief3D(live: TileLive | null): boolean { return !!drawing?.hasWalls(live); }

/** Clau del token que té el torn (el primer, si juguen en grup). */
export function activeKeyOf(fc: FrameContext): string | null {
  const t = fc.rTurn?.current;
  if (!t?.active || !t.order.length) return null;
  return String(t.order[t.turnIndex]);
}

/**
 * Acaba el fotograma: pinta l'escena i, damunt (a la pantalla 2D), els noms que la lògica 2D ha
 * decidit mostrar, col·locats sota els peus de cada model.
 */
export function finish3D(s: Scene3D, screen: CanvasRenderingContext2D, fc: FrameContext, o: {
  W: number; H: number; mw: number; mh: number; gridSize: number;
  media: HTMLImageElement | HTMLVideoElement | null;
  renderNames: (ctx: CanvasRenderingContext2D, fc: FrameContext) => void;
  /** Escenari 3D obert (id del catàleg; `scene3d` del STATE). */
  map3d?: string | null;
  /** Tall de sostre (m) de l'escenari; null = sense tall. */
  cut?: number | null;
  /** Token que parla ara (diàleg). */
  talkKey?: string | null;
}): void {
  const tokens = tokensFrom(fc);
  const spells = fc.rActiveSpells.current.filter(sp => sp.points.length > 0)
    .map(sp => ({
      id: sp.id, x: sp.points[0].x, y: sp.points[0].y, long: isLongSpell(sp.type, sp.aoeFt),
      type: sp.type, to: sp.points[sp.points.length - 1], color: SPELL_BY_TYPE.get(sp.type)?.color,
      keep: PERSISTENT_SPELLS.has(sp.type), areaFt: sp.aoeFt ?? AREA_SPELL_DATA[sp.type]?.aoeRadiusFt,
      // Al 2D la foscor tapa les màgies d'una sala fosca; els efectes 3D no els taparia, i delatarien qui hi ha a dins.
      dark: !fc.isDM && inDarkness(fc, sp.points[0].x, sp.points[0].y) && inDarkness(fc, sp.points[sp.points.length - 1].x, sp.points[sp.points.length - 1].y),
    }));
  const cues = pendingCues; pendingCues = [];
  const pv = fc.rSpellPreview?.current;
  const aimed = pv && pv.mode !== 'attack' ? pv.spellType : null;
  s.render({
    W: o.W, H: o.H, rect: { cx: 0, cy: 0, w: 1, h: 1 }, cam: view3d.cam, mw: o.mw, mh: o.mh,
    gridSize: o.gridSize, media: o.media, tokens,
    combat: !!fc.rTurn?.current?.active, activeKey: activeKeyOf(fc), isDM: fc.isDM, map3d: o.map3d ?? null,
    cut: o.cut ?? null, lights: fc.rLights?.current ?? [],
    spells, soon: [aimed, hovered].filter((t): t is string => !!t), talkKey: o.talkKey ?? null, cues,
    relief: reliefOf(fc), faces: fc.isDM ? null : remoteFaces,
  });
  // Vida (v7.50, `hpFx3d.ts`): els números del cop i de la curació damunt del cap.
  const now = performance.now();
  noteHp3D(tokens, now);
  const tags = fc.nameTags;
  screen.save();
  screen.setTransform(1, 0, 0, 1, 0, 0);
  if (tags?.length) {
    const moved: NameTag[] = [];
    for (const t of tags) {
      const sp = s.screenOf(t.key);
      if (!sp) continue;
      moved.push({ ...t, cx: sp.x, cy: sp.y, r: Math.max(6, sp.r), fig: false, head: true });
    }
    const sfc = { ...fc, sc: 1, ox: 0, oy: 0, nameTags: moved } as FrameContext;
    o.renderNames(screen, sfc);
  }
  const shown = new Set(tokens.filter(t => t.alpha > 0.01).map(t => t.key));
  drawHpNumbers3D(screen, key => {
    if (!shown.has(key)) return null;
    const sp = s.screenOf(key);
    return sp ? { x: sp.x, y: sp.headY, r: sp.r } : null;
  }, now, (fc.labelScale ?? 1) * Math.min(1, Math.max(0.6, o.W / 1100)), reducedMotion());  // al mòbil, més petits
  screen.restore();
}

let _calm: MediaQueryList | null = null;
function reducedMotion(): boolean {
  if (typeof matchMedia === 'undefined') return false;
  _calm ??= matchMedia('(prefers-reduced-motion: reduce)');
  return _calm.matches;
}

/**
 * Entrada en 3D: clic de pantalla → mapa amb raycast. Null si la pantalla no és en 3D (el codi
 * de sempre fa la conversió 2D).
 */
export function pick3D(clientX: number, clientY: number, r: DOMRect, groundOnly = false): { mx: number; my: number; sc: number } | null {
  if (!drawing) return null;
  const p = drawing.pick(clientX - r.left, clientY - r.top, groundOnly);
  return p ? { mx: p.mx, my: p.my, sc: p.sc } : null;
}

/**
 * Token clicat en 3D, mirant la malla del model tal com es veu (v7.44); undefined si la pantalla no
 * és en 3D, null si el clic no toca cap model. En 3D substitueix el `tokenAt` del 2D (que mirava un
 * cercle al terra del radi del token i agafava el token clicant el terra del costat).
 */
export function tokenKey3D(clientX: number, clientY: number, r: DOMRect): string | null | undefined {
  if (!drawing) return undefined;
  return drawing.pick(clientX - r.left, clientY - r.top, false, true)?.key ?? null;
}

/**
 * Agafar un token en 3D (v6.67): alçada (y del món) del punt del model clicat, o null si el clic no
 * és sobre el cos. Mentre s'arrossega, el cursor es projecta a aquesta alçada (`dragPick3D`) i el
 * model queda agafat pel punt clicat. Abans es feia servir el terra sota el cursor: amb els models a
 * la mida real (v6.50) i la càmera baixa, agafar-lo pel cap donava un terra metres enrere i el token
 * anava molt lluny del ratolí.
 */
export function grabY3D(clientX: number, clientY: number, r: DOMRect, p: { x: number; y: number }): number | null {
  return drawing ? drawing.grabY(clientX - r.left, clientY - r.top, p) : null;
}

/** Arrossegant en 3D: el terra sota el cursor o, si s'ha agafat el model per un punt (`grabY3D`), el pla d'aquella alçada. */
export function dragPick3D(clientX: number, clientY: number, r: DOMRect, gy: number | null | undefined): { mx: number; my: number; sc: number } | null {
  if (!drawing) return null;
  if (gy != null) {
    const p = drawing.pickAtY(clientX - r.left, clientY - r.top, gy);
    if (p) return p;
  }
  return pick3D(clientX, clientY, r, true);
}

/** Map → pantalla en 3D (diàlegs, globus). Null si no és en 3D. */
export function project3D(p: { x: number; y: number }): { x: number; y: number } | null {
  return drawing ? drawing.project(p) : null;
}
