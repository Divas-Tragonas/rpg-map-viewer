/**
 * Relleu dels mapes de caselles en 3D (v7.11): la part pura, sense three.js ni DOM. El pintat és a
 * `walls3d.ts`. Totes les mides són en caselles (1 casella = `CELL_M` metres).
 */
import type { TileLive } from '@/lib/tilemap/render';

/** Alçada de les parets: mitja casella (triat per l'usuari), els 24 px de la «cara» de l'art. */
export const WALL_H = 0.5;
/** Alçada d'una porta. */
export const DOOR_H = 0.86;
/** La paret es torna tramada quan tapa aquesta part del cos d'algú, i es refà quan baixa de `COVER_OFF`. */
export const COVER_ON = 0.3, COVER_OFF = 0.22;

const POINTS = 10, STEP = 0.05;

/** Paret (1) o res per casella, i la porta de cada casella: el que tapa la vista. */
export interface ReliefMap { cols: number; rows: number; wall: Uint8Array;
  /** Buit del mapa (sense terra ni paret). */
  empty: Uint8Array; door: Map<number, { id: string; ax: 'h' | 'v' }> }

export function reliefMap(live: TileLive): ReliefMap | null {
  const s = live.solid;
  if (!s || !live.relief) return null;
  const wall = new Uint8Array(s.cols * s.rows);
  for (let k = 0; k < live.relief.cells.length; k += 3) wall[live.relief.cells[k]] = 1;
  const empty = new Uint8Array(s.cols * s.rows);
  for (let i = 0; i < empty.length; i++) empty[i] = live.out?.charCodeAt(i) === 49 ? 1 : 0;
  const door: ReliefMap['door'] = new Map();
  for (const d of live.relief.doors) door.set(d.i, { id: d.id, ax: d.ax });
  return { cols: s.cols, rows: s.rows, wall, empty, door };
}

/** Objecte amb volum que pot tapar algú: centre, mitges mides, base i dalt. */
export interface CoverBox { x: number; z: number; hw: number; hd: number; y0: number; y1: number }

/**
 * Quina part del cos (0–1) queda tapada per parets i portes tancades mirant-lo des de la càmera.
 * `p`: peus del token; `body`: alçada del cos; `cam`: càmera. Tot en caselles (x, z del mapa, y amunt).
 */
export function coverOf(m: ReliefMap, closed: (id: string) => boolean, p: { x: number; z: number }, body: number, cam: { x: number; y: number; z: number }, boxes: readonly CoverBox[] = []): number {
  const vx = cam.x - p.x, vz = cam.z - p.z, L = Math.hypot(vx, vz);
  if (L < 1e-3 || body <= 0) return 0;
  const top = m.door.size ? Math.max(WALL_H, DOOR_H) : WALL_H;
  let hid = 0;
  // Només els objectes que són a prop de la línia de visió, i el camí que hi fa.
  const near = boxes.filter(b => {
    const t = Math.max(0, Math.min(1, ((b.x - p.x) * vx + (b.z - p.z) * vz) / (L * L)));
    return Math.hypot(b.x - p.x - vx * t, b.z - p.z - vz * t) < b.hw + b.hd;
  });
  const crosses = (y: number, b: CoverBox) => {
    let a = 0.12 / L, e = 1;
    for (const [o, d, lo, hi] of [[p.x, vx, b.x - b.hw, b.x + b.hw], [y, cam.y - y, b.y0, b.y1], [p.z, vz, b.z - b.hd, b.z + b.hd]]) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return false; continue; }
      const q = (lo - o) / d, r = (hi - o) / d;
      a = Math.max(a, Math.min(q, r)); e = Math.min(e, Math.max(q, r));
    }
    return a < e;
  };
  for (let n = 0; n < POINTS; n++) {
    const y = body * (n + 0.5) / POINTS, slope = (cam.y - y) / L;
    if (near.some(b => crosses(y, b))) { hid++; continue; }
    if (slope <= 0) continue;
    for (let s = STEP; s < L; s += STEP) {
      const h = y + slope * s;
      if (h > top) break;
      const x = p.x + vx / L * s, z = p.z + vz / L * s, c = Math.floor(x), r = Math.floor(z);
      if (c < 0 || r < 0 || c >= m.cols || r >= m.rows) break;
      const i = r * m.cols + c;
      if (m.wall[i]) { if (h < WALL_H) { hid++; break; } continue; }
      const d = h < DOOR_H ? m.door.get(i) : undefined;
      if (d && closed(d.id) && Math.abs((d.ax === 'h' ? z - r : x - c) - 0.5) < 0.08) { hid++; break; }
    }
  }
  return hid / POINTS;
}

export type Rgb = readonly [number, number, number];
/** Cubets d'una peça: «x,y,z» (píxels de l'art) → color sRGB 0–255. */
export type Voxels = Map<string, Rgb>;

const lumOf = (c: Rgb) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

/**
 * Porta feta de cubets, un per píxel de la porta del joc de paret (peça 48×48 RGBA). Dues fulles que
 * giren pel muntant (x = 0 a la frontissa) i el muntant. Les juntes queden enfonsades, les anelles
 * sobresurten i la vora clara de dalt fa de gruix. Una reixa té els forats de debò.
 */
export function doorVoxels(px: ArrayLike<number>, bars: boolean): { left: Voxels; right: Voxels; post: Voxels } {
  const at = (x: number, y: number): Rgb | null => {
    const k = (y * 48 + x) * 4;
    return px[k + 3] > 200 ? [px[k], px[k + 1], px[k + 2]] : null;
  };
  let bot = 47;
  while (bot > 0 && !at(20, bot) && !at(12, bot)) bot--;
  const lums: number[] = [];
  for (let x = 3; x < 45; x++) for (let y = 0; y <= bot; y++) { const c = at(x, y); if (c) lums.push(lumOf(c)); }
  lums.sort((a, b) => a - b);
  const mid = lums[lums.length >> 1] ?? 60;
  const grey = (c: Rgb) => Math.max(...c) - Math.min(...c) < 14;
  const base: number[] = [0, 0, 0], cap: number[] = [0, 0, 0];
  let nb = 0, nc = 0;
  const leaf = (a: number, b: number, hinge: number): Voxels => {
    const m: Voxels = new Map();
    for (let x = a; x < b; x++) {
      const top: Rgb[] = [];
      let first = true, high = -1;
      for (let y = 0; y <= bot; y++) {
        const c = at(x, y);
        if (!c) continue;
        const Y = bot - y;
        if (bars) { for (let z = -1; z <= 1; z++) m.set(`${x - hinge},${Y},${z}`, c); continue; }
        if (first && top.length < 6 && lumOf(c) > mid * 1.45) { top.push(c); for (let q = 0; q < 3; q++) cap[q] += c[q]; nc++; continue; }
        first = false;
        high = Math.max(high, Y);
        const ring = grey(c) && lumOf(c) > mid * 1.6;
        if (!ring) { for (let q = 0; q < 3; q++) base[q] += c[q]; nb++; }
        const under: Rgb = ring ? [base[0] / Math.max(1, nb), base[1] / Math.max(1, nb), base[2] / Math.max(1, nb)] : c;
        for (let z = -2; z <= 2; z++) {
          if (Math.abs(z) === 2 && !ring && lumOf(c) < mid * 0.72 && Y > 1) continue;
          m.set(`${x - hinge},${Y},${z}`, under);
        }
        if (ring) for (const z of [-3, 3]) m.set(`${x - hinge},${Y},${z}`, c);
      }
      if (top.length && high >= 0) for (let z = -2; z <= 2; z++) {
        m.set(`${x - hinge},${high + 1},${z}`, top[Math.min(top.length - 1, z + 2)]);
        m.set(`${x - hinge},${high + 2},${z}`, top[Math.min(top.length - 1, 1)]);
      }
    }
    return m;
  };
  const left = leaf(3, 24, 3), right = leaf(24, 45, 45);
  const b: Rgb = bars ? [62, 62, 60] : [base[0] / Math.max(1, nb), base[1] / Math.max(1, nb), base[2] / Math.max(1, nb)];
  const t: Rgb = nc ? [cap[0] / nc, cap[1] / nc, cap[2] / nc] : [Math.min(255, b[0] * 1.45), Math.min(255, b[1] * 1.45), Math.min(255, b[2] * 1.45)];
  const mul = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
  const post: Voxels = new Map();
  for (let x = 0; x < 4; x++) for (let y = 0; y < 44; y++) for (let z = -4; z <= 4; z++) {
    post.set(`${x},${y},${z}`, y > 40 ? mul(t, y % 2 ? 0.85 : 1) : mul(b, y % 9 === 0 ? 0.8 : 1));
  }
  return { left, right, post };
}
