/**
 * Mode 3D: traductor entre el mapa 2D (px de mapa) i el món 3D (metres, pla XZ, Y amunt).
 * Pur (sense three.js): el fan servir el renderer, el raycast de l'entrada i els tests.
 *
 *   x_món = (x_px − origen.x) / pxPerMetre
 *   z_món = (y_px − origen.y) / pxPerMetre
 *
 * 1 casella = 1,5 m (5 peus): sense un mapa 3D amb escala pròpia, `pxPerMetre = midaCasella / 1,5`.
 */
export interface Pt { x: number; y: number }
export interface MapFrame { pxPerMetre: number; ox: number; oy: number }

export const CELL_M = 1.5;

export function frameForGrid(gridSize: number, origin: Pt = { x: 0, y: 0 }): MapFrame {
  const gs = gridSize > 0 ? gridSize : 70;
  return { pxPerMetre: gs / CELL_M, ox: origin.x, oy: origin.y };
}

export function mapToWorld(f: MapFrame, p: Pt): { x: number; z: number } {
  return { x: (p.x - f.ox) / f.pxPerMetre, z: (p.y - f.oy) / f.pxPerMetre };
}

export function worldToMap(f: MapFrame, w: { x: number; z: number }): Pt {
  return { x: w.x * f.pxPerMetre + f.ox, y: w.z * f.pxPerMetre + f.oy };
}

/** Mides de criatura de 5e → caselles que ocupa. */
export const SIZE_CELLS: Record<string, number> = { Tiny: 0.5, Small: 1, Medium: 1, Large: 2, Huge: 3, Gargantuan: 4 };

export type Size5e = 'Tiny' | 'Small' | 'Medium' | 'Large' | 'Huge' | 'Gargantuan';
const SIZE_LETTER: Record<string, Size5e> = { T: 'Tiny', S: 'Small', M: 'Medium', L: 'Large', H: 'Huge', G: 'Gargantuan' };

/** Mida de 5e a partir del nom (`Medium`) o de la lletra dels blocs (`M`); `null` si no ho és. */
export function size5e(s: string | null | undefined): Size5e | null {
  if (!s) return null;
  if (s in SIZE_CELLS) return s as Size5e;
  return SIZE_LETTER[s] ?? null;
}

/**
 * Mida de 5e d'un token que el DM ha canviat de mida (radi en px de mapa → peus → caselles), la més
 * propera en escala logarítmica. Diminuta (½ casella) i Mitjana (1) són les úniques per sota de 2.
 */
export function sizeFromRadius(R: number, gridSize: number): Size5e {
  const gs = gridSize > 0 ? gridSize : 70;
  const cells = R / (gs * 0.45);   // `radiusFromFeet`: R = gs · 0,09 · peus; 5 peus = 1 casella
  const opts: [Size5e, number][] = [['Tiny', 0.5], ['Medium', 1], ['Large', 2], ['Huge', 3], ['Gargantuan', 4]];
  let best = opts[1];
  for (const o of opts) if (Math.abs(Math.log(cells / o[1])) < Math.abs(Math.log(cells / best[1]))) best = o;
  return best[0];
}

/**
 * Escala d'un model (v6.50). Els GLB són en metres a la mida real de BG3 i el mapa també (1 casella =
 * 1,5 m): a escala 1, un humà fa ~1,7 m i un goblin ~1,1 m, al costat l'un de l'altre com al joc.
 * Només canvia si la mida de 5e del token (`tokenSize`: la del bloc d'estadístiques, o la que hi ha
 * posat el DM) és d'una altra categoria que la del model (`mida`): un drac Huge com a drac jove Large
 * fa ×2/3. Petita i Mitjana ocupen totes dues una casella: no s'escalen.
 *
 * Abans es feia servir el radi del token en px, que no diu la mida: els jugadors en tenen 22 i els
 * enemics el de la plantilla (35 el bandit), i els personatges sortien al 63 % dels enemics.
 */
export function modelScaleFor(mida: string | undefined, escala = 1, tokenSize?: string | null): number {
  const want = size5e(tokenSize);
  const have = size5e(mida) ?? 'Medium';
  const k = want ? SIZE_CELLS[want] / SIZE_CELLS[have] : 1;
  return Math.min(6, Math.max(0.25, k)) * escala;
}

/**
 * Càmera estil BG3 a partir del rectangle de mapa que enquadra la vista 2D (el mateix `cam`
 * que viatja als jugadors): mira al centre del rectangle i s'allunya prou perquè l'amplada (o
 * l'alçada) del rectangle hi càpiga (regla contain). `yaw` en radians (0 = mirant cap a +Z del
 * mapa, és a dir, «avall» del mapa 2D: la càmera es col·loca al nord), `pitch` en radians sobre
 * l'horitzontal. Amb yaw = 0 la càmera és al sud mirant al nord: el nord del mapa (y = 0) queda
 * a dalt de la pantalla, com en 2D.
 */
export interface Cam3D {
  yaw: number; pitch: number;
  /** Alçada (m) del punt que mira la càmera sobre el terra (v7.49): el botó del mig la puja i la baixa quan la càmera és gairebé horitzontal. */
  lift?: number;
}
/** Camp de visió vertical de la càmera 3D (graus); `Scene3D.VFOV` és el mateix. */
export const VFOV_DEG = 40;
/** Alçada màxima del punt que mira la càmera (m). */
export const LIFT_MAX = 30;
// Inclinació: de 3° (gairebé arran de terra) fins a gairebé vertical. Abans (v6.40) el mínim era 20°
// fix; des de la v7.44 el que limita de debò és el terra: la càmera no hi pot baixar a menys de
// `CAM_CLEAR_M`, i com més a prop (zoom) més s'ha d'inclinar (`Scene3D.minPitch`).
export const PITCH_MIN = (3 * Math.PI) / 180;
/** Alçada mínima de la càmera sobre el terra que té a sota (m). */
export const CAM_CLEAR_M = 0.6;
export const PITCH_MAX = Math.PI / 2 - 0.01;
export const DEFAULT_CAM3D: Cam3D = { yaw: 0, pitch: (55 * Math.PI) / 180 };

export function clampPitch(p: number): number {
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, p));
}

/** Vista cenital: gairebé vertical (exactament 90° deixaria la càmera sense «amunt»). */
export const PITCH_TOP = Math.PI / 2 - 0.01;

export function cameraFromRect(
  f: MapFrame, rect: { cx: number; cy: number; w: number; h: number }, viewAspect: number,
  cam: Cam3D, vfovDeg = 40, groundY = 0,
): { target: [number, number, number]; position: [number, number, number]; distance: number } {
  const c = mapToWorld(f, { x: rect.cx, y: rect.cy });
  const wM = rect.w / f.pxPerMetre, hM = rect.h / f.pxPerMetre;
  const vf = (vfovDeg * Math.PI) / 180;
  const hf = 2 * Math.atan(Math.tan(vf / 2) * Math.max(0.2, viewAspect));
  // La perspectiva inclinada escurça la profunditat: amb pitch, l'alçada visible del terra creix ~1/sin(pitch).
  const pitch = cam.pitch >= PITCH_TOP ? PITCH_TOP : clampPitch(cam.pitch);
  const dW = wM / 2 / Math.tan(hf / 2);
  const dH = (hM * Math.sin(pitch)) / 2 / Math.tan(vf / 2);
  const distance = Math.max(2, Math.max(dW, dH));
  const ty = groundY + Math.min(LIFT_MAX, Math.max(0, cam.lift ?? 0));
  const target: [number, number, number] = [c.x, ty, c.z];
  const horiz = distance * Math.cos(pitch);
  const position: [number, number, number] = [
    c.x + Math.sin(cam.yaw) * horiz,
    ty + distance * Math.sin(pitch),
    c.z + Math.cos(cam.yaw) * horiz,
  ];
  return { target, position, distance };
}

/**
 * Arrossegar en 3D: el desplaçament de pantalla (dx, dy) convertit al pan 2D equivalent tenint en
 * compte el gir de la càmera (i l'escurçament de la inclinació en vertical).
 */
export function panDelta3D(dx: number, dy: number, cam: Cam3D): { x: number; y: number } {
  const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
  const dyg = dy / Math.max(0.5, Math.sin(Math.min(cam.pitch, PITCH_TOP)));
  return { x: dx * c + dyg * s, y: -dx * s + dyg * c };
}

/**
 * Clic sobre un token en 3D (v6.67): el raig toca el cos del model, una càpsula vertical de radi `r`
 * (el del token, en metres) des de terra fins a l'alçada `h`. Abans era una esfera de radi mig model: amb
 * els models a la mida real (v6.50) feia ~1 m i el terra fins a 1,3 m darrere d'un token es convertia en
 * el centre del token (el token arrossegat i la fletxa d'atac quedaven lluny del ratolí).
 * Retorna la distància al llarg del raig (per triar el més proper) o null si no el toca.
 * `o`/`d`: origen i direcció (unitària) del raig; `base`: peus del token (x, z) a terra (y = 0).
 */
export function rayHitsToken(
  o: [number, number, number], d: [number, number, number], base: { x: number; z: number }, h: number, r: number,
): number | null {
  const c = rayAxis(o, d, base, h);
  return c.dist <= r ? c.s : null;
}

/**
 * Punts més propers entre el raig o + s·d (s ≥ 0) i l'eix vertical del token (x, u, z), u ∈ [0, h]:
 * `u` és l'alçada del cos que hi ha sota el cursor (per agafar el model per aquell punt, v6.67).
 */
export function rayAxis(
  o: [number, number, number], d: [number, number, number], base: { x: number; z: number }, h: number,
): { u: number; s: number; dist: number } {
  const w = [o[0] - base.x, o[1], o[2] - base.z];
  const b = d[1], dd = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], e = w[1];
  const den = 1 - b * b;
  let u = den > 1e-9 ? (e - b * dd) / den : e;
  u = Math.min(Math.max(u, 0), h);
  // amb u fix, el punt del raig més proper
  const s = Math.max(0, d[0] * (base.x - o[0]) + d[1] * (u - o[1]) + d[2] * (base.z - o[2]));
  const px = o[0] + s * d[0] - base.x, py = o[1] + s * d[1] - u, pz = o[2] + s * d[2] - base.z;
  return { u, s, dist: Math.hypot(px, py, pz) };
}

/**
 * Escala equivalent (px de pantalla per px de mapa) a una distància de la càmera: la fan servir
 * els gestors del DM com a `sc` (marges de clic en px de pantalla) quan el clic ve d'un raycast.
 */
export function screenScaleAt(f: MapFrame, distanceM: number, viewH: number, vfovDeg = 40): number {
  const visibleM = 2 * distanceM * Math.tan(((vfovDeg * Math.PI) / 180) / 2);
  return viewH / (visibleM * f.pxPerMetre);
}

// ── Navegació estil Maya (v6.40): dolly i enquadrar sobre la vista 2D (zoom + pan) ─────────────

/** Vista 2D compartida: el 3D en treu la càmera (`cameraFromRect`). */
export interface View2D { zoom: number; pan: { x: number; y: number } }
export interface ViewBox { W: number; H: number; mw: number; mh: number }
export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 10;

const baseScale = (b: ViewBox) => Math.min(b.W / b.mw, b.H / b.mh);

/**
 * Dolly: multiplica el zoom per `k` mantenint fix el punt de pantalla `anchor` (px dins del
 * canvas). Maya fa el dolly cap al centre d'interès: s'hi passa el centre del canvas.
 */
export function dollyView(v: View2D, k: number, anchor: { x: number; y: number }, b: ViewBox): View2D {
  const base = baseScale(b);
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * k));
  const sc0 = base * v.zoom, sc1 = base * zoom;
  const ux = (anchor.x - ((b.W - b.mw * sc0) / 2 + v.pan.x)) / sc0;
  const uy = (anchor.y - ((b.H - b.mh * sc0) / 2 + v.pan.y)) / sc0;
  return { zoom, pan: { x: anchor.x - ux * sc1 - (b.W - b.mw * sc1) / 2, y: anchor.y - uy * sc1 - (b.H - b.mh * sc1) / 2 } };
}

/** Factor de zoom d'un arrossegament Alt + botó dret: a la dreta o avall apropa (com Maya). */
export function dollyFactor(dx: number, dy: number): number {
  return Math.exp((dx + dy) * 0.005);
}

/**
 * Enquadrar (F de Maya): vista que centra la caixa de mapa i la fa cabre amb `margin` px de mapa
 * a cada costat.
 */
export function frameView(box: { x0: number; y0: number; x1: number; y1: number }, margin: number, b: ViewBox): View2D {
  const w = Math.max(1, box.x1 - box.x0 + margin * 2), h = Math.max(1, box.y1 - box.y0 + margin * 2);
  const base = baseScale(b);
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(b.W / w, b.H / h) / base));
  const sc = base * zoom;
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  return { zoom, pan: { x: (b.mw / 2 - cx) * sc, y: (b.mh / 2 - cy) * sc } };
}
