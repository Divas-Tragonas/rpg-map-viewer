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

/**
 * Escala d'un model segons el token: el radi del token (px de mapa) diu quantes caselles ocupa a
 * l'app; el model, quantes n'ocupa per la seva mida de 5e. Un token de mida normal (R ≈ 0,45 casella)
 * deixa el model a la seva escala natural. Limitat a [0,25, 6].
 */
export function modelScaleFor(R: number, gridSize: number, mida: string | undefined, escala = 1): number {
  const gs = gridSize > 0 ? gridSize : 70;
  const tokenCells = (2 * R) / (gs * 0.9);
  const modelCells = SIZE_CELLS[mida ?? 'Medium'] ?? 1;
  const k = tokenCells / modelCells;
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
export interface Cam3D { yaw: number; pitch: number }
export const PITCH_MIN = (35 * Math.PI) / 180;
export const PITCH_MAX = (70 * Math.PI) / 180;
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
  const target: [number, number, number] = [c.x, groundY, c.z];
  const horiz = distance * Math.cos(pitch);
  const position: [number, number, number] = [
    c.x + Math.sin(cam.yaw) * horiz,
    groundY + distance * Math.sin(pitch),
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
 * Escala equivalent (px de pantalla per px de mapa) a una distància de la càmera: la fan servir
 * els gestors del DM com a `sc` (marges de clic en px de pantalla) quan el clic ve d'un raycast.
 */
export function screenScaleAt(f: MapFrame, distanceM: number, viewH: number, vfovDeg = 40): number {
  const visibleM = 2 * distanceM * Math.tan(((vfovDeg * Math.PI) / 180) / 2);
  return viewH / (visibleM * f.pxPerMetre);
}
