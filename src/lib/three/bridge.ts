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
import type { Scene3D, TokenInput } from './Scene3D';
import type { FrameContext } from '@/lib/render/types';
import { tokenJumpPhase, type NameTag } from '@/lib/render/tokens';
import { DEFAULT_CAM3D, clampPitch, type Cam3D } from './coords';
import { catalogNow, loadCatalog, resolveModelId, type Slot } from './catalog';
import { isLongSpell } from './events';
import { enemySize3d, playerSize3d } from './size';
import { AREA_SPELL_DATA, DEFAULT_SPEED_FT, FORCED_PATH_SPEED, PERSISTENT_SPELLS, SPELL_BY_TYPE } from '@/constants';
import type { HpHit, Spell } from '@/types';
import { inDarkness } from '@/lib/render/darkrooms';
import { isTurnToken } from '@/lib/turn';
import { wake } from '@/lib/render/wake';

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
  return view3d.topDown ? { yaw: 0, pitch: Math.PI / 2 - 0.01 } : { ...view3d.cam };
}

export function setCam3D(c: Partial<Cam3D>): void {
  if (c.yaw !== undefined) view3d.cam.yaw = Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw));
  if (c.pitch !== undefined) view3d.cam.pitch = clampPitch(c.pitch);
  wake();
}

/**
 * Gir de la càmera (botó esquerre en buit, v6.65): començar, seguir i acabar. Des de la v6.81 gira
 * al voltant del punt de terra on s'ha clicat, com els programes 3D: a cada moviment es calcula on
 * cauria el clic amb el gir nou i es corregeix el pan perquè el punt clicat no es mogui de la
 * pantalla. Arrossegar cap a la dreta gira l'escena cap a la dreta (abans, al revés).
 */
let orbit: null | {
  sx: number; sy: number; pivot: { x: number; y: number; h: number } | null;
  view: NonNullable<Scene3D['lastView']>; pan: { x: number; y: number };
} = null;

/** `clientX/Y` i `r`: el clic i el rectangle del canvas; `pan`: el pan 2D que es mourà (compartit o privat). */
export function rotate3DStart(x: number, y: number, r?: DOMRect, pan?: { x: number; y: number }): void {
  // Des de la vista cenital: el gir en surt amb la mateixa inclinació.
  if (view3d.topDown) { view3d.cam = effectiveCam(); view3d.topDown = false; }
  view3d.rot = { x, y, yaw: view3d.cam.yaw, pitch: view3d.cam.pitch };
  orbit = null;
  const s = drawing, v = s?.lastView;
  if (!s || !v || !r || !pan) return;
  const sx = x - r.left, sy = y - r.top;
  const p = s.pick(sx, sy, true);
  orbit = { sx, sy, pivot: p ? { x: p.mx, y: p.my, h: s.groundYAtMap({ x: p.mx, y: p.my }) } : null, view: v, pan: { ...pan } };
}

/** Segueix el gir; torna el pan nou (perquè el punt clicat no es mogui) o null si no n'hi ha cap a corregir. */
export function rotate3DMove(x: number, y: number): { pan: { x: number; y: number } | null } | null {
  const r0 = view3d.rot; if (!r0) return null;
  setCam3D({ yaw: r0.yaw - (x - r0.x) * 0.008, pitch: r0.pitch + (y - r0.y) * 0.005 });
  const o = orbit, s = drawing;
  if (!o?.pivot || !s) return { pan: null };
  const g = s.groundUnder({ ...o.view, cam: effectiveCam() }, o.sx, o.sy, o.pivot.h);
  if (!g) return { pan: null };
  // Moure el centre de la vista d (px de mapa) mou el punt de sota el clic d: d = pivot − g.
  // El centre del rectangle és (W/2 − ox)/sc, amb ox = … + pan: el pan va al revés i en px de pantalla.
  const sc = o.view.W / Math.max(1e-6, o.view.rect.w);
  return { pan: { x: o.pan.x - (o.pivot.x - g.x) * sc, y: o.pan.y - (o.pivot.y - g.y) * sc } };
}
export function rotate3DEnd(): void { view3d.rot = null; orbit = null; }

/** Comença a carregar el catàleg (la pantalla de jugador, en rebre `appStyle: '3d'`). */
export function loadCatalog3D(): void { void loadCatalog(); }

/** Per què el 3D no pot funcionar en aquesta pantalla (null = cap problema conegut). */
export function fail3D(): string | null { return failReason; }

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

/**
 * Comprova que el 3D pot arrencar: WebGL i catàleg d'assets. Torna el motiu si no (per avisar i
 * tornar a Clàssica).
 */
export async function check3D(): Promise<string | null> {
  if (!webglAvailable()) return 'Aquest navegador no té WebGL: el mode 3D no hi pot funcionar.';
  let c = await loadCatalog();
  // Un segon intent: el servidor local pot estar compilant o acabant d'arrencar.
  if (!c) { await new Promise(r => setTimeout(r, 1500)); c = await loadCatalog(); }
  if (!c || !c.models.length) {
    const h = location.hostname, local = h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    return local
      ? 'No s\'ha pogut llegir la llista de models 3D del servidor local. Comprova que la finestra «Divas - servidor» és oberta i torna-ho a provar.'
      : 'Els assets 3D només estan disponibles al PC del DM (obre l\'app des de DivasRPG).';
  }
  if (!mod) { try { mod = await import('./Scene3D'); } catch { return 'No s\'ha pogut carregar el motor 3D.'; } }
  return null;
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
export function busy3D(): boolean { return !!drawing && drawing.busy(); }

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
function hitOf(fc: FrameContext, key: string, h: HpHit | undefined): Pick<TokenInput, 'hitN' | 'hitK' | 'hitA' | 'hitW' | 'forced'> {
  return {
    hitN: h?.n, hitK: h?.k, hitA: h?.a, hitW: h?.w,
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

/** Tokens de l'estat 2D (mateixa posició visual, opacitat i visibilitat que el pintat 2D). */
export function tokensFrom(fc: FrameContext): TokenInput[] {
  const cat = catalogNow();
  const out: TokenInput[] = [];
  const cond = fc.rConditions.current, def = fc.rDefeated.current;
  const turn = fc.rTurn?.current;
  const sel = fc.rSelectedToken.current, multi = fc.rMultiSelected.current;
  const ov = fc.rTokenSizeOverride.current;
  const hl = fc.rHighlightAlpha.current;
  for (const en of fc.rLibEnemies.current) {
    const key = `lib_${en.id}`;
    const jp = tokenJumpPhase(fc, key);
    const p = (jp?.at ?? target3D(fc, key) ?? { x: 0, y: 0 }) as { x: number; y: number };
    const R = ov[key] ?? en.R;
    const cs = cond[key] ?? [];
    let alpha: number;
    if (fc.isDM) alpha = en.visible === false || cs.includes('invisible') ? 0.3 : 1;
    else alpha = (fc.invisAlphaRef.current[key] as number | undefined) ?? (en.visible === false ? 0 : 1);
    out.push({
      key, x: p.x, y: p.y, R,
      modelId: resolveModelId(cat, { model3d: en.model3d, key, templateId: en.templateId }),
      scale: en.model3dScale ?? 1, size: enemySize3d(en, ov[key], fc.rGridSize.current),
      color: en.color, image: en.imageData ?? null, side: en.ally ? 'ally' : 'enemy',
      hp: en.hpMax > 0 ? en.hp : null, hpMax: en.hpMax > 0 ? en.hpMax : null,
      defeated: !!def[key], conditions: cs, alpha: jp ? alpha * jp.alpha : alpha, snap: !!jp,
      selected: sel === key || multi.has(key), activeTurn: isTurnToken(turn, key),
      // Halos com al 2D (`renderLibEnemyTokens`): el ressaltar enemics i el torn fan resplendir el color.
      glow: Math.max(
        hl > 0.01 && en.visible !== false && !def[key] && alpha > 0.3 && !en.ally ? hl : 0,
        isTurnToken(turn, key) && !def[key] && alpha > 0.3 ? 1 : 0),
      phase: isTurnToken(turn, key) ? 0 : en.id * 0.43,
      invis: cs.includes('invisible') && (fc.isDM || !cs.includes('outlined')),
      showStates: fc.isDM || !cs.includes('invisible'),
      ...hitOf(fc, key, en.hpHit),
      speedFt: en.block?.speed, path: path3D(fc, key, 0),
    });
  }
  for (const pl of fc.rPlayers.current) {
    const key = `pl_${pl.id}`;
    const R = ov[key] ?? 22;
    const jp = tokenJumpPhase(fc, key);
    const corner = (jp?.at ?? target3D(fc, key) ?? { x: pl.x, y: pl.y }) as { x: number; y: number };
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
      modelId: resolveModelId(cat, { model3d: pl.model3d, key, name: pl.name }),
      scale: pl.model3dScale ?? 1, size: playerSize3d(ov[key], fc.rGridSize.current),
      color: pl.color, image: pl.portrait ?? null, side: 'pl',
      hp: pl.hpMax > 0 ? pl.hp : null, hpMax: pl.hpMax > 0 ? pl.hpMax : null,
      defeated: !!def[key], conditions: cs, alpha: jp ? alpha * jp.alpha : alpha, snap: !!jp,
      selected: sel === key || multi.has(key), activeTurn: isTurnToken(turn, key),
      glow: isTurnToken(turn, key) && !def[key] ? 1 : 0, phase: 0,
      invis: cs.includes('invisible'), showStates: true,
      ...hitOf(fc, key, pl.hpHit),
      speedFt: pl.speed ?? DEFAULT_SPEED_FT, path: path3D(fc, key, R),
    });
  }
  return out;
}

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
  });
  const tags = fc.nameTags;
  if (!tags?.length) return;
  const moved: NameTag[] = [];
  for (const t of tags) {
    const sp = s.screenOf(t.key);
    if (!sp) continue;
    moved.push({ ...t, cx: sp.x, cy: sp.y, r: Math.max(6, sp.r), fig: false, head: true });
  }
  const sfc = { ...fc, sc: 1, ox: 0, oy: 0, nameTags: moved } as FrameContext;
  screen.save();
  screen.setTransform(1, 0, 0, 1, 0, 0);
  o.renderNames(screen, sfc);
  screen.restore();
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
