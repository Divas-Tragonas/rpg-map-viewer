import type { Point } from '@/types';

/**
 * Calibratge automàtic del tracker (v5.57). Abans calia clicar les 4 cantonades de la imatge del
 * monitor al vídeo, en ordre, i després «Girar l'orientació» fins que quadrava (pesat, i al mòbil,
 * amb el dit, poc precís). Ara la pantalla de figures (`FIG_CALIB`) es posa:
 * 1. **negra** i 2. **blanca**: la diferència és la imatge del monitor → les 4 cantonades;
 * 3. negra amb un quadrat blanc **a dalt a l'esquerra** i 4. **a dalt a la dreta**: quina
 *    cantonada és quina (així també es resol la càmera girada o en mirall).
 * Tot amb la lluminositat de fotogrames del vídeo reduïts (`grabLum`).
 */

export interface LumImage { w: number; h: number; lum: Float32Array }

/** Lluminositat (0..255) d'un `ImageData` (o la mitjana de diversos de la mateixa mida). */
export function lumOf(frames: ImageData[]): LumImage | null {
  if (!frames.length) return null;
  const { width: w, height: h } = frames[0];
  const lum = new Float32Array(w * h);
  for (const f of frames) {
    if (f.width !== w || f.height !== h) continue;
    const d = f.data;
    for (let p = 0, k = 0; p < w * h; p++, k += 4) lum[p] += 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
  }
  for (let p = 0; p < w * h; p++) lum[p] /= frames.length;
  return { w, h, lum };
}

/** Percentil `q` (0..1) d'una diferència positiva (histograma de 256). */
function percentile(d: Float32Array, q: number): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i++) hist[Math.max(0, Math.min(255, Math.round(d[i])))]++;
  let acc = 0;
  const target = d.length * q;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
  return 255;
}

/** Component connex més gran d'una màscara (4 veïns). Retorna els índexs dels píxels. */
function largestComponent(mask: Uint8Array, w: number, h: number): Int32Array {
  const lab = new Int32Array(w * h);
  let best: number[] = [], cur = 0;
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s]) continue;
    cur++;
    const px: number[] = [];
    stack.push(s); lab[s] = cur;
    while (stack.length) {
      const p = stack.pop()!;
      px.push(p);
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cur; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cur; stack.push(p + w); }
    }
    if (px.length > best.length) best = px;
  }
  return Int32Array.from(best);
}

/** Envolupant convexa (cadena monòtona) de punts. */
function hull(pts: Point[]): Point[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Point[] = [], up: Point[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** Distància (amb signe) del punt `p` a la recta `a`→`b`. */
const side = (a: Point, b: Point, p: Point) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);

export interface ScreenQuad {
  /** Les 4 cantonades (normalitzades 0..1 del vídeo), en ordre circular. */
  corners: Point[];
  /** Fracció del vídeo que ocupa la imatge del monitor. */
  area: number;
  /** Contrast blanc − negre (mediana dins), per saber si s'ha vist bé. */
  contrast: number;
}

/**
 * Les 4 cantonades de la imatge del monitor a partir dels fotogrames amb la pantalla negra i
 * blanca. `null` si no es veu cap rectangle prou gran i prou clar.
 */
export function findScreenQuad(black: LumImage, white: LumImage): ScreenQuad | null {
  const { w, h } = white;
  if (black.w !== w || black.h !== h) return null;
  const d = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) d[p] = Math.max(0, white.lum[p] - black.lum[p]);
  const top = percentile(d, 0.98);
  if (top < 25) return null;
  const thr = Math.max(15, top * 0.5);
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) mask[p] = d[p] >= thr ? 1 : 0;
  const comp = largestComponent(mask, w, h);
  if (comp.length < w * h * 0.03) return null;
  // Vores de la taca: el primer i l'últim píxel de cada fila (prou per a l'envolupant).
  const rowMin = new Int32Array(h).fill(w), rowMax = new Int32Array(h).fill(-1);
  const vals: number[] = [];
  for (let i = 0; i < comp.length; i++) {
    const p = comp[i], x = p % w, y = (p / w) | 0;
    if (x < rowMin[y]) rowMin[y] = x;
    if (x > rowMax[y]) rowMax[y] = x;
    if (i % 7 === 0) vals.push(d[p]);
  }
  const edge: Point[] = [];
  for (let y = 0; y < h; y++) if (rowMax[y] >= 0) { edge.push({ x: rowMin[y], y }, { x: rowMax[y] + 1, y }, { x: rowMin[y], y: y + 1 }, { x: rowMax[y] + 1, y: y + 1 }); }
  const H = hull(edge);
  if (H.length < 4) return null;
  // Quadrilàter: el més allunyat del centre, el més allunyat d'aquest, i el més allunyat de la
  // recta que els uneix a cada banda.
  const cx = H.reduce((a, p) => a + p.x, 0) / H.length, cy = H.reduce((a, p) => a + p.y, 0) / H.length;
  const far = (from: Point) => H.reduce((b, p) => (Math.hypot(p.x - from.x, p.y - from.y) > Math.hypot(b.x - from.x, b.y - from.y) ? p : b), H[0]);
  const a = far({ x: cx, y: cy }), b = far(a);
  let c = H[0], e = H[0], sc = 0, se = 0;
  for (const p of H) { const s = side(a, b, p); if (s > sc) { sc = s; c = p; } if (s < se) { se = s; e = p; } }
  if (sc < 2 || -se < 2) return null;
  const quad = [a, c, b, e];
  // Ordre circular al voltant del centre.
  const qx = (a.x + b.x + c.x + e.x) / 4, qy = (a.y + b.y + c.y + e.y) / 4;
  quad.sort((p, q) => Math.atan2(p.y - qy, p.x - qx) - Math.atan2(q.y - qy, q.x - qx));
  vals.sort((x, y) => x - y);
  return { corners: quad.map(p => ({ x: p.x / w, y: p.y / h })), area: comp.length / (w * h), contrast: vals[vals.length >> 1] ?? 0 };
}

/** On és la marca (quadrat blanc) d'un fotograma respecte del de la pantalla negra (normalitzat). */
export function markerAt(black: LumImage, mark: LumImage): Point | null {
  const { w, h } = mark;
  if (black.w !== w || black.h !== h) return null;
  const d = new Float32Array(w * h);
  let mx = 0;
  for (let p = 0; p < w * h; p++) { d[p] = Math.max(0, mark.lum[p] - black.lum[p]); if (d[p] > mx) mx = d[p]; }
  if (mx < 25) return null;
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) mask[p] = d[p] >= mx * 0.5 ? 1 : 0;
  const comp = largestComponent(mask, w, h);
  if (comp.length < 4) return null;
  let sx = 0, sy = 0;
  for (const p of comp) { sx += p % w; sy += (p / w) | 0; }
  return { x: sx / comp.length / w, y: sy / comp.length / h };
}

/**
 * Posa les cantonades en l'ordre de `CORNER_NAMES` (dalt esquerra, dalt dreta, baix dreta, baix
 * esquerra) a partir d'on han sortit les marques de dalt a l'esquerra i de dalt a la dreta. `null`
 * si les dues marques no cauen a cantonades veïnes.
 */
export function orderCorners(quad: Point[], tl: Point, tr: Point): Point[] | null {
  const near = (p: Point) => quad.reduce((bi, q, i) => (Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(quad[bi].x - p.x, quad[bi].y - p.y) ? i : bi), 0);
  const i = near(tl), j = near(tr);
  const dir = (j - i + 4) % 4 === 1 ? 1 : (j - i + 4) % 4 === 3 ? -1 : 0;
  if (!dir) return null;
  return [0, 1, 2, 3].map(k => quad[(i + dir * k + 8) % 4]);
}
