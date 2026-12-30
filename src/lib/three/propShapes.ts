/**
 * De dibuix a cubets (v7.26): la forma 3D de cada peça de la paleta. Pur, sense three.js ni DOM.
 *
 * El pixel art té la perspectiva forçada (tapes aixafades, línies i ombres pintades que fan de volum), així
 * que copiar-lo tal qual queda malament. El dibuix hi posa els COLORS i les MIDES; la forma es construeix:
 * un barril és un cilindre amb la tapa rodona i enfonsada, una taula té potes. Què és cada peça: `propOf`.
 *
 * Reixeta (`Grid`): x cap a la dreta, y amunt, z = 0 és la cara de davant i creix cap enrere. Un cubet és
 * un píxel de l'art (1/48 de casella), o dos a les peces grosses (`Model.unit`).
 */
import type { PropSpec } from '@/lib/tilemap/props';

export interface Art { w: number; h: number; d: Uint32Array; g(x: number, y: number): number }
export interface Grid { w: number; h: number; d: number; v: Uint32Array; set(x: number, y: number, z: number, c: number): void; get(x: number, y: number, z: number): number }
export interface Model {
  grid: Grid;
  /** Píxels de l'art per cubet. */
  unit: number;
  /** Planta que ocupa a terra, en píxels de l'art: amplada i fons (el tronc d'un arbre, no la capçada). */
  base: [number, number];
  /** S'hi poden posar coses a sobre (taules, caixes, altars): files de l'art que són la cara de dalt. */
  top?: number;
}

type Box4 = [number, number, number, number];
const OP = 0x1000000;
export const rgb = (r: number, g: number, b: number) => (OP | r << 16 | g << 8 | b) >>> 0;
const hx = (n: number) => (OP | n) >>> 0;
const R = (c: number) => c >> 16 & 255, Gn = (c: number) => c >> 8 & 255, B = (c: number) => c & 255;
const mul = (c: number, k: number) => (c ? rgb(Math.min(255, R(c) * k), Math.min(255, Gn(c) * k), Math.min(255, B(c) * k)) : 0);
const lum = (c: number) => R(c) * 0.35 + Gn(c) * 0.5 + B(c) * 0.15;
/** Atzar fix per posició: el mateix objecte surt sempre igual, a totes les pantalles. */
const rnd = (a: number, b = 0, c = 0) => {
  let n = Math.imul(a + 11, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 3, 1274126177);
  n = Math.imul(n ^ n >>> 13, 1274126177);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
};
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function artOf(w: number, h: number, d: Uint32Array): Art {
  return { w, h, d, g: (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]) };
}
function grid(w: number, h: number, d: number): Grid {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); d = Math.max(1, Math.round(d));
  const v = new Uint32Array(w * h * d);
  return {
    w, h, d, v,
    set(x, y, z, c) { if (x >= 0 && y >= 0 && z >= 0 && x < w && y < h && z < d) v[(z * h + y) * w + x] = c; },
    get: (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d ? 0 : v[(z * h + y) * w + x]),
  };
}
/** Tros del dibuix, amb la llum multiplicada per `k` (l'ombra pintada no s'ha de sumar a la de l'escena). */
function sub(s: Art, [a, b, c, d]: Box4, k = 1): Art {
  const w = Math.max(1, c - a), h = Math.max(1, d - b), o = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = mul(s.g(a + x, b + y), k);
  return artOf(w, h, o);
}
/** Canvia la mida repetint o traient les files més semblants: no deforma marcs ni línies. */
function pick(n: number, m: number, df: (a: number, b: number) => number): number[] {
  const I = range(n);
  if (n < 3) return range(m).map(i => Math.min(n - 1, Math.floor(i * n / m)));
  if (m < n) {
    const cost = I.map(i => (i ? df(i, i - 1) : 0));
    while (I.length > Math.max(2, m)) {
      let b = 1, bd = Infinity;
      for (let i = 1; i < I.length - 1; i++) if (cost[i] < bd) { bd = cost[i]; b = i; }
      I.splice(b, 1); cost.splice(b, 1);
      if (b < I.length) cost[b] = df(I[b], I[b - 1]);
    }
    return I.slice(0, m);
  }
  const cnt = I.map(() => 1), cost = I.map(i => (i === 0 || i === n - 1 ? 1e6 : 4 + df(i, i - 1) + df(i, i + 1)));
  for (let k = n; k < m; k++) { let b = 0; for (let i = 1; i < n; i++) if (cost[i] * cnt[i] < cost[b] * cnt[b]) b = i; cnt[b]++; }
  return I.flatMap(i => Array<number>(cnt[i]).fill(i));
}
function fit(s: Art, w: number, h: number): Art {
  const dc = (a: number, b: number) => (a && b ? Math.abs(lum(a) - lum(b)) : a || b ? 200 : 0);
  const ry = pick(s.h, h, (a, b) => { let t = 0; for (let x = 0; x < s.w; x++) t += dc(s.g(x, a), s.g(x, b)); return t / s.w; });
  const rx = pick(s.w, w, (a, b) => { let t = 0; for (let y = 0; y < s.h; y++) t += dc(s.g(a, y), s.g(b, y)); return t / s.h; });
  const d = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = s.g(rx[x], ry[y]);
  return artOf(w, h, d);
}
function avg(s: Art): number {
  let r = 0, g = 0, b = 0, n = 0;
  for (const c of s.d) if (c) { r += R(c); g += Gn(c); b += B(c); n++; }
  return n ? rgb(r / n | 0, g / n | 0, b / n | 0) : hx(0x5a4a38);
}
const solid = (w: number, h: number, c: number) => artOf(w, h, new Uint32Array(w * h).fill(c));
/** El color d'un punt del dibuix, o `or` si allà és transparent. */
const at = (s: Art, x: number, y: number, or: number) => s.g(x, y) || hx(or);
/** Els costats d'un moble: la vora esquerra del davant, emmirallada (sense panys ni llibres repetits). */
function mir(s: Art, n: number): Art {
  n = Math.max(1, n);
  const d = new Uint32Array(2 * n * s.h);
  for (let y = 0; y < s.h; y++) for (let i = 0; i < n; i++) d[y * 2 * n + i] = d[y * 2 * n + 2 * n - 1 - i] = s.g(i, y);
  return artOf(2 * n, s.h, d);
}
/** Caixa amb la cara de davant (`f`), la de dalt (`t`) i les dels costats (`l`). */
function bx(G: Grid, x: number, y: number, z: number, w: number, h: number, d: number, f: Art, t: Art | null, l = f) {
  const F = fit(f, w, h), L = fit(l, d, h), Q = t && fit(t, w, d), inn = mul(avg(f), 0.8);
  for (let k = 0; k < d; k++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let c = inn;
    if (k === 0 || k === d - 1) c = F.g(i, h - 1 - j);
    else if (i === 0 || i === w - 1) c = L.g(k, h - 1 - j) || F.g(i, h - 1 - j);
    if (j === h - 1 && Q) c = Q.g(i, d - 1 - k) || c;
    G.set(x + i, y + j, z + k, c);
  }
}
/** Enfonsa un rectangle de la cara de dalt `n` cubets. */
function sinkT(G: Grid, x: number, z: number, w: number, d: number, y: number, n: number, c: (i: number, k: number) => number) {
  for (let k = 0; k < d; k++) for (let i = 0; i < w; i++) {
    for (let j = 0; j < n; j++) G.set(x + i, y - j, z + k, 0);
    G.set(x + i, y - n, z + k, c(i, k));
  }
}
/** Caixa de fusta: tapa enfonsada dins del marc i posts un cubet endins de les cantoneres. */
function crateAt(G: Grid, s: Art, x: number, y: number, z: number, w: number, h: number, d: number, T: Box4, Fr: Box4, P: Box4) {
  const b = w > 30 ? 5 : 4;
  bx(G, x, y, z, w, h, d, sub(s, Fr, 1.5), sub(s, T));
  const q = fit(sub(s, P), w - 2 * b, d - 2 * b);
  sinkT(G, x + b, z + b, w - 2 * b, d - 2 * b, y + h - 1, 2, (i, k) => q.g(i, q.h - 1 - k) || avg(q));
  for (const [a, e] of [[0, 1], [d - 1, -1]]) for (let j = 2; j < h - 4; j++) for (let i = 3; i < w - 3; i++) {
    const c = G.get(x + i, y + j, z + a); G.set(x + i, y + j, z + a, 0); G.set(x + i, y + j, z + a + e, mul(c, 0.9));
  }
  for (const [a, e] of [[0, 1], [w - 1, -1]]) for (let j = 2; j < h - 4; j++) for (let i = 3; i < d - 3; i++) {
    const c = G.get(x + a, y + j, z + i); G.set(x + a, y + j, z + i, 0); G.set(x + a + e, y + j, z + i, mul(c, 0.9));
  }
}
function disc(G: Grid, cx: number, cz: number, y: number, r: number, f: (dx: number, dz: number, q: number) => number) {
  for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(G.d - 1, cz + r); z++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(G.w - 1, cx + r); x++) {
    const dx = x - cx, dz = z - cz, q = Math.hypot(dx, dz);
    if (q <= r) { const c = f(dx, dz, q); if (c) G.set(x, y, z, c); }
  }
}
/** Barril: panxa, dogues, cèrcols i la tapa rodona enfonsada (o aigua). */
function cask(o: { r: number; h: number; wood: number; rim: number; lid: number; hoop: number; hoops: number[]; water?: boolean }): Grid {
  const H = o.h, N = Math.ceil(o.r * 2) + 1, G = grid(N, H, N), c = (N - 1) / 2, wood = mul(o.wood, 1.5), dark = mul(wood, 0.68), ns = 16;
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1), r = o.r - 2.6 * (2 * t - 1) ** 2, hoop = o.hoops.some(h => Math.abs(y - h * H) < 1.6);
    disc(G, c, c, y, r + (hoop ? 0.8 : -0.3), (dx, dz, q) => {
      if (q < r - 3) return y < H - 3 ? dark : 0;
      if (y > H - 4 && q < r - 2.2) return 0;
      const a = (Math.atan2(dx, dz) / (2 * Math.PI) + 0.5) * ns, k = Math.floor(a), e = Math.abs(a - Math.round(a)) * 2 * Math.PI * r / ns;
      if (y === H - 1) return e < 0.45 ? mul(o.rim, 0.8) : o.rim;
      if (hoop) return o.hoop;
      return e < 0.5 ? dark : mul(wood, 0.92 + 0.16 * rnd(k, 3) + (rnd(k, y >> 2, 5) < 0.08 ? -0.12 : 0));
    });
  }
  const lr = o.r - 2.6;
  disc(G, c, c, H - 4, lr, (dx, dz, q) => {
    if (o.water) return q > lr - 3.2 ? mul(o.lid, 0.72) : rnd(Math.round(dx / 3), Math.round(dz), 2) > 0.93 ? hx(0x7fe0f5) : o.lid;
    return (dx + 40) % 5 < 1 ? mul(o.lid, 0.7) : mul(o.lid, 0.94 + 0.12 * rnd(Math.floor((dx + 40) / 5), 9));
  });
  if (!o.water) for (const [i, j] of [[5, -3], [6, -3], [5, -2], [7, -3]]) G.set(c + i, H - 4, c + j, mul(o.lid, 0.55));
  return G;
}
/** Volum rodó a partir de la silueta: cada tros de fila és mig cilindre, amb `cap` de radi com a molt. */
function round(s: Art, cap: number, G: Grid = grid(s.w, s.h, cap * 2 + 1), ox = 0, oy = 0, cz = cap): Grid {
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w;) {
    if (!s.g(x, y)) { x++; continue; }
    let e = x; while (s.g(e, y)) e++;
    const m = (x + e - 1) / 2, r = (e - x) / 2;
    for (let i = x; i < e; i++) {
      const q = Math.floor(Math.min(cap, r) * Math.sqrt(Math.max(0.05, 1 - ((i - m) / r) ** 2)));
      for (let k = -q; k <= q; k++) G.set(ox + i, oy + s.h - 1 - y, cz + k, s.g(i, y));
    }
    x = e;
  }
  return G;
}
function ball(G: Grid, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, f: (a: number, b: number, c: number, x: number, y: number, z: number) => number) {
  for (let y = Math.max(0, Math.floor(cy - ry)); y <= cy + ry; y++) for (let z = Math.floor(cz - rz); z <= cz + rz; z++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz;
    if (a * a + b * b + c * c <= 1) { const v = f(a, b, c, x, y, z); if (v) G.set(x, y, z, v); }
  }
}
/** Fa girar el perfil del dibuix (gerros, sacs, avets). `mouth`: files de dalt que són la boca; `fill`: de què és plena. */
function lathe(s: Art, mouth = 0, fill = hx(0x1d1b22)): Grid {
  // El forat de la boca és pintat (una el·lipse fosca): no ha de fer la volta com si fos la paret del gerro.
  let end = mouth >> 1;
  if (mouth) { const l = lum(avg(s)); for (let y = 0; y < s.h * 0.4; y++) { const c = s.g(s.w >> 1, y); if (c && lum(c) < l * 0.5) end = Math.max(end, y + 1); } }
  const H = s.h - (mouth >> 1), prof = range(H).map(h => {
    const y = s.h - 1 - h; let a = -1, c = -1;
    for (let x = 0; x < s.w; x++) if (s.g(x, y)) { if (a < 0) a = x; c = x; }
    return [a, c];
  });
  const rm = Math.max(1, ...prof.map(([a, c]) => (a < 0 ? 0 : (c - a + 1) / 2))), N = Math.ceil(rm * 2) + 1, q = (N - 1) / 2, G = grid(N, H, N);
  for (let h = 0; h < H; h++) {
    const [a, c1] = prof[h]; if (a < 0) continue;
    const r = (c1 - a + 1) / 2, m = (a + c1) / 2, y = s.h - 1 - h;
    disc(G, q, q, h, r, (dx, dz, D) => {
      if (mouth && h > H - 4 && D < r - 1.6) return h === H - 3 || H < 4 ? fill : 0;
      if (mouth && y <= end) {
        for (let k = 1; k < 5; k++) { const c = s.g(Math.round(dx < 0 ? a + k : c1 - k), y); if (c && lum(c) > 40) return c; }
        return avg(s);
      }
      // El dibuix es reparteix en quatre cares: així el dibuix es reconeix des de tots els costats.
      const e = Math.abs(dz) >= Math.abs(dx) ? dx : dz;
      let x = Math.round(m + e * 0.95), t = 0;
      while (!s.g(x, y) && t++ < s.w) x += x > m ? -1 : 1;
      return s.g(x, y);
    });
  }
  return G;
}
/** Ajagut a terra: més gruix com més lluny de la vora, fins a `t` cubets. */
function lie(s: Art, t: number): Grid {
  const W = s.w, H = s.h, ds = new Float32Array(W * H).fill(99), G = grid(W, t, H);
  for (let p = 0; p < 2; p++) for (let i = 0; i < W * H; i++) {
    const j = p ? W * H - 1 - i : i, x = j % W, y = j / W | 0, o = p ? 1 : -1;
    if (!s.d[j]) { ds[j] = 0; continue; }
    const g = (a: number, b: number) => (a < 0 || b < 0 || a >= W || b >= H ? 0 : ds[b * W + a]);
    ds[j] = Math.min(ds[j], g(x + o, y) + 1, g(x, y + o) + 1, g(x + o, y + o) + 1.4, g(x - o, y + o) + 1.4);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = s.g(x, y);
    if (c) for (let h = 0; h < Math.min(t, Math.ceil(ds[y * W + x] * 0.8)); h++) G.set(x, h, H - 1 - y, c);
  }
  return G;
}
function slab(s: Art, t: number): Grid {
  const G = grid(s.w, s.h, t);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) for (let z = 0; z < t; z++) G.set(x, s.h - 1 - y, z, s.g(x, y));
  return G;
}
/** Dues siluetes creuades, amb gruix: plantes i arbres pelats, que des de cap costat queden plans. */
function cross(s: Art): Grid {
  const cap = 2, G = grid(s.w, s.h, s.w), c = (s.w - 1) >> 1;
  for (const turn of [0, 1]) for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const v = s.g(x, y); if (!v) continue;
    const thick = s.g(x - 1, y) && s.g(x + 1, y) ? s.g(x - 2, y) && s.g(x + 2, y) ? cap : 1 : 0;
    for (let k = -thick; k <= thick; k++) { if (turn) G.set(c + k, s.h - 1 - y, x, v); else G.set(x, s.h - 1 - y, c + k, v); }
  }
  return G;
}
/** Fila on s'acaba la cara de dalt i comença la de davant: el salt de clar a fosc més gros. */
export function foldRow(s: Art): number {
  const med = (a: number, b: number) => {
    const v: number[] = [];
    for (let y = a; y < b; y++) for (let x = 0; x < s.w; x++) { const c = s.g(x, y); if (c) v.push(lum(c)); }
    v.sort((p, q) => p - q);
    // La mediana no es deixa enganyar pels claus i les esquerdes; un polsim de mitjana desfà els empats.
    return v.length ? v[v.length >> 1] + 0.2 * v.reduce((p, q) => p + q, 0) / v.length : 0;
  };
  let best = 0, row = Math.round(s.h * 0.45);
  const w = Math.max(2, Math.min(6, s.h >> 2));
  for (let y = Math.max(w, Math.round(s.h * 0.18)); y <= s.h - Math.max(w, s.h * 0.15); y++) {
    const d = med(y - w, y) - med(y, y + w);
    if (d > best + 0.5) { best = d; row = y; }
  }
  return best < 8 ? Math.round(s.h * 0.45) : row;
}
/** Arbre: la capçada és un núvol de boles amb els verds (o taronges, o liles) del dibuix; el tronc, els de baix. */
function tree(s: Art): { g: Grid; trunk: number } {
  const wide = range(s.h).map(y => range(s.w).filter(x => s.g(x, y)).length), max = Math.max(...wide);
  let low = s.h - 1; while (low > s.h * 0.5 && wide[low] < max * 0.55) low--;
  const trunk = Math.max(4, Math.round((s.h - 1 - low) * 0.8)), Rd = Math.max(5, Math.round(max / 2 * 0.98)), seed = s.w % 7;
  const crown: number[] = [], stem: number[] = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const c = s.g(x, y); if (c) { if (y < low - 2) crown.push(c); else if (y > low + 1 && Gn(c) < R(c) * 1.05) stem.push(c); } }
  // Fruites o flors: el color que destaca i n'hi ha poc.
  const mean = avg(artOf(crown.length, 1, Uint32Array.from(crown)));
  const far = (c: number) => Math.abs((R(c) - Gn(c)) - (R(mean) - Gn(mean))) + Math.abs((B(c) - Gn(c)) - (B(mean) - Gn(mean))) > 110 && lum(c) > 45;
  const dots = crown.filter(far), leaf = (dots.length < crown.length * 0.15 ? crown.filter(c => !far(c)) : crown).sort((a, b) => lum(a) - lum(b));
  const fruit = dots.length > 12 && dots.length < crown.length * 0.15;
  const N = Rd * 2 + 9, G = grid(N, trunk + Rd * 2 + 6, N), c = N >> 1, cy = trunk + Rd * 0.95, tr = Math.max(2, Rd * 0.12);
  for (let y = 0; y < trunk + Rd * 0.4; y++) disc(G, c, c, y, tr + Math.max(0, 4 - y) * 0.9, (dx, dz, q) =>
    y < 4 && q > tr + 0.2 && Math.sin(Math.atan2(dx, dz) * 5) < 0.1 ? 0 : stem[Math.floor(rnd(Math.round(dx), y >> 2, Math.round(dz)) * stem.length)] || hx(0x6b4326));
  const L: [number, number, number, number][] = [[0, 0, 0, Rd * 0.72]];
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4 + seed, u = 1 - 1.55 * (i + 0.5) / 22, q = Math.sqrt(Math.max(0, 1 - u * u));
    L.push([Math.cos(a) * q * Rd * 0.62, u * Rd * 0.55, Math.sin(a) * q * Rd * 0.62, Rd * (0.34 + 0.1 * rnd(i, seed))]);
  }
  const best = new Float32Array(G.v.length).fill(9);
  for (const [a, b, e, r] of L) ball(G, c + a, cy + b, c + e, r, r * 0.9, r, (p, q, t, x, y, z) => {
    const m = p * p + q * q + t * t, i = (z * G.h + y) * G.w + x;
    if (y < 0 || y >= G.h || m >= best[i]) return 0;
    best[i] = m;
    const v = 0.42 + q * 0.34 + (y - cy) / Rd * 0.16 + (rnd(x >> 1, y >> 1, z >> 1) - 0.5) * 0.3 - (m < 0.6 ? 0.3 : 0);
    return leaf[Math.max(0, Math.min(leaf.length - 1, Math.floor(v * leaf.length)))] ?? 0;
  });
  if (fruit) {
    dots.sort((a, b) => lum(a) - lum(b));
    const lo = dots[Math.floor(dots.length * 0.35)], hi = dots[Math.floor(dots.length * 0.8)], fr = Math.max(1.2, Rd * 0.075);
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, u = 0.9 - 1.5 * i / 26, q = Math.sqrt(1 - u * u);
      const pt = (p: number) => [c + Math.cos(a) * q * p, cy + u * p * 0.9, c + Math.sin(a) * q * p].map(Math.round) as [number, number, number];
      let p = Rd * 1.2; while (p > 0 && !G.get(...pt(p))) p -= 0.5;
      ball(G, ...pt(p), fr, fr, fr, (_, b) => (b > 0.3 ? hi : lo));
    }
  }
  return { g: G, trunk: Math.round(tr * 2 + 6) };
}
/** Potes quadrades a les quatre cantonades. */
function legs(G: Grid, w: number, d: number, h: number, t: number, c: number) {
  for (const x of [1, w - 1 - t]) for (const z of [1, d - 1 - t]) for (let y = 0; y < h; y++) for (let i = 0; i < t; i++) for (let k = 0; k < t; k++) {
    G.set(x + i, y, z + k, mul(c, i === 0 || i === t - 1 ? 0.8 : 1));
  }
}
function table(s: Art): Model {
  const cut = foldRow(s), w = s.w, D = Math.max(6, Math.round(cut * 1.4)), H = Math.max(6, Math.min(20, Math.round((s.h - cut) * 1.6 + 2))), t = Math.max(2, Math.round(H * 0.16));
  const G = grid(w, H, D), front = sub(s, [0, cut, w, Math.min(s.h, cut + Math.max(2, t))], 1.45), lt = w > 40 ? 6 : w > 20 ? 4 : 2;
  bx(G, 0, H - t, 0, w, t, D, front, sub(s, [0, 0, w, cut]));
  const leg = mul(at(s, Math.min(6, w >> 2), s.h - 3, 0x44361c), 1.35);
  legs(G, w, D, H - t, lt, leg);
  if (w > 90) for (const z of [1, D - 1 - lt]) for (let y = 0; y < H - t; y++) for (let i = 0; i < lt; i++) for (let k = 0; k < lt; k++) G.set((w - lt >> 1) + i, y, z + k, leg);
  for (const z of [3, D - 5]) for (let x = lt; x < w - lt; x++) for (let y = Math.round(H * 0.6); y < H - t; y++) if (D > 16) G.set(x, y, z, mul(leg, 0.85));
  // Unes estovalles pintades al davant pengen fins on arriba el dibuix.
  const c = s.g(w >> 1, cut + t + 2), wood = at(s, 1, cut + 1, 0x44361c);
  if (c && Math.max(Math.abs(R(c) - R(wood)), Math.abs(Gn(c) - Gn(wood)), Math.abs(B(c) - B(wood))) > 60) {
    const F = sub(s, [0, cut, w, s.h], 1.3);
    for (let y = 0; y < Math.min(H, F.h); y++) for (let x = 0; x < w; x++) { const v = F.g(x, y); if (v && F.g(x, 3) && Math.abs(lum(F.g(x, 3)) - lum(mul(wood, 1.3))) > 12) { G.set(x, H - 1 - y, 0, v); G.set(x, H - 1 - y, D - 1, v); } }
  }
  return { grid: G, unit: 1, base: [w, D], top: cut };
}
/** Caixa genèrica: dalt i davant del dibuix; el que sobresurt de la vora (fruita, pots) hi queda a sobre. */
function block(s: Art, deep?: number): Model {
  const cut = foldRow(s), H = Math.max(3, s.h - cut), D = Math.round(Math.max(6, Math.min(s.w * 1.3, 44, deep ? s.w * deep : cut * 1.35))), w = s.w;
  const top = sub(s, [0, 0, w, cut]), front = sub(s, [0, cut, w, s.h], 1.35), G = grid(w, H + 3, D);
  // Les files de dalt amb forats a les vores no són la cara: són coses que treuen el cap.
  bx(G, 0, 0, 0, w, H, D, front, top, mir(front, Math.max(2, w >> 3)));
  const edge = lum(avg(sub(top, [0, 0, 3, cut])));
  const T = fit(top, w, D);
  for (let z = 2; z < D - 2; z++) for (let x = 3; x < w - 3; x++) {
    const c = T.g(x, D - 1 - z); if (!c) continue;
    const l = lum(c), sat = Math.max(R(c), Gn(c), B(c)) - Math.min(R(c), Gn(c), B(c));
    if (l < edge * 0.45) G.set(x, H - 1, z, mul(c, 0.9)); else if (sat > 95 && l > 40) for (let y = 0; y < 2 + (rnd(x >> 1, z >> 1) > 0.5 ? 1 : 0); y++) G.set(x, H + y, z, c);
  }
  return { grid: G, unit: 1, base: [w, D], top: cut };
}
function auto(s: Art): Model {
  let n = 0; for (const c of s.d) if (c) n++;
  return n > s.w * s.h * 0.85 && s.w >= 12 && s.h >= 12 ? block(s) : { grid: round(s, Math.max(2, Math.min(12, Math.round(s.w * 0.34)))), unit: 1, base: [s.w, Math.min(25, Math.round(s.w * 0.7))] };
}
function chest(s: Art): Model {
  const big = s.w > 28, cut = big ? Math.round(s.h * 0.47) : Math.min(s.h - 5, s.h > 16 ? 11 : 10), w = s.w, d = Math.round(w * (big ? 0.7 : 0.75)), h = Math.max(5, Math.min(s.h - cut, Math.round(w * 0.45)));
  const lr = d / 2, L = Math.round(d * 0.36), G = grid(w, h + L, d), f = sub(s, [0, cut, w, s.h], 1.25);
  bx(G, 0, 0, 0, w, h, d, f, null, mir(f, w >> 2));
  const T = fit(sub(s, [0, 0, w, cut], 1.1), w, d);
  for (let z = 0; z < d; z++) {
    const q = (z + 0.5 - lr) / lr, t = Math.max(1, Math.round(L * Math.sqrt(1 - q * q)));
    for (let j = 0; j < t; j++) for (let x = 0; x < w; x++) G.set(x, h + j, z, T.g(x, z < lr ? d - 1 - z : z) || T.g(w >> 1, d >> 1));
  }
  for (let x = 0; x < w; x++) for (const z of [0, d - 1]) G.set(x, h, z, mul(G.get(x, h, z), 0.6));
  return { grid: G, unit: 1, base: [w, d], top: cut };
}
/** Cofre obert: la caixa buida (o amb monedes) i la tapa dreta al darrere. */
function chestOpen(s: Art): Model {
  const w = s.w, h = Math.max(5, Math.round(s.h * 0.4)), lid = Math.max(3, Math.round(s.h * 0.3)), d = Math.round(w * 0.7), G = grid(w, h + Math.round(d * 0.75), d + 4);
  const f = sub(s, [0, s.h - h, w, s.h], 1.25), b = w > 28 ? 3 : 2, inn = sub(s, [b, lid, w - b, s.h - h]);
  bx(G, 0, 0, 0, w, h, d, f, null, mir(f, w >> 2));
  const q = fit(inn, w - 2 * b, d - 2 * b), gold = avg(inn), full = R(gold) > 110 && Gn(gold) > 80;
  sinkT(G, b, b, w - 2 * b, d - 2 * b, h - 1, full ? 1 : h - 3, (i, k) => (full ? q.g(i, q.h - 1 - k) || gold : mul(avg(f), 0.35)));
  if (full) for (let k = 0; k < q.h; k++) for (let i = 0; i < q.w; i++) if (rnd(i >> 1, k >> 1) > 0.45) G.set(b + i, h - 1 + (rnd(i, k >> 1) > 0.7 ? 1 : 0), b + k, q.g(i, q.h - 1 - k) || gold);
  const L = fit(sub(s, [0, 0, w, lid], 1.1), w, G.h - h), dark = mul(avg(f), 0.4);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
    const rim = x < b || x >= w - b || y >= L.h - b;
    if (k > 0 || rim) G.set(x, h + y, d - 1 + k, k === 1 && !rim ? dark : L.g(x, L.h - 1 - y) || avg(f));
  }
  return { grid: G, unit: 1, base: [w, d + 3] };
}
function pot(s: Art): Model {
  const cap = Math.max(3, Math.round(s.w * 0.42)), G = round(s, cap), top = range(s.w).filter(x => s.g(x, 1)), r = Math.max(1, top.length / 2 - 1.4), cx = top.length ? (top[0] + top[top.length - 1]) / 2 : s.w / 2;
  for (let y = s.h - 3; y < s.h; y++) disc({ ...G, set: (x, _, z, c) => G.set(x, y, z, c) }, cx, cap, y, r, () => (y === s.h - 3 ? hx(0x1d1b22) : OP));
  for (let i = 0; i < G.v.length; i++) if (G.v[i] === OP) G.v[i] = 0;
  return { grid: G, unit: 1, base: [s.w, cap * 2] };
}
function shelf(s: Art): Model {
  const cut = Math.max(2, Math.min(foldRow(s), Math.round(s.h * 0.24))), w = s.w, H = s.h - cut + 4, D = Math.max(8, Math.round(w * 0.42)), G = grid(w, H, D), F = fit(sub(s, [0, cut, w, s.h], 1.15), w, H);
  const wood = at(s, 1, s.h >> 1, 0x6b5426);
  bx(G, 0, 0, 0, w, H, D, F, sub(s, [0, 0, w, cut]), solid(D, H, mul(wood, 1.15)));
  // Prestatges: el fosc és el fons, enfonsat; els llibres i pots, una mica endins i cada un a la seva fondària.
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < w - 2; x++) {
    const c = F.g(x, H - 1 - y), side = F.g(1, H - 1 - y) || wood;
    if (!c) continue;
    const plank = lum(c) > 45 && Math.abs(R(c) - R(side)) + Math.abs(Gn(c) - Gn(side)) + Math.abs(B(c) - B(side)) < 40;
    const n = lum(c) <= 45 ? Math.min(6, D - 2) : plank ? 0 : 2 + Math.floor(rnd(x >> 2, y / 12 | 0) * 2);
    for (let k = 0; k < n; k++) G.set(x, y, k, 0);
    if (n) G.set(x, y, n, c);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) G.set(x, y, D - 1, mul(wood, 0.8));
  return { grid: G, unit: 1, base: [w, D] };
}
function chair(s: Art): Model {
  // Respatller (dalt), seient (la zona clara del mig) i potes.
  const w = s.w, seat = Math.round(s.h * 0.45), D = Math.round(w * 0.95), H = Math.round(s.h * 0.3), G = grid(w, H + 3 + seat, D), leg = mul(at(s, 1, s.h - 3, 0x5a4422), 1.35), t = w > 16 ? 3 : 2;
  bx(G, 0, H, 0, w, 3, D, solid(w, 3, leg), sub(s, [0, seat, w, Math.round(s.h * 0.75)], 1.05));
  legs(G, w, D, H, t, leg);
  const b = sub(s, [0, 0, w, seat], 1.1);
  for (let y = 0; y < seat; y++) for (let x = 0; x < w; x++) for (let k = 0; k < t; k++) G.set(x, H + 2 + seat - y, D - 1 - k, b.g(x, y));
  return { grid: G, unit: 1, base: [w, D] };
}
function rtable(s: Art): Model {
  const wide = range(s.h).map(y => range(s.w).filter(x => s.g(x, y)).length), max = Math.max(...wide);
  let e = s.h - 1; while (e > 3 && wide[e] < max * 0.8) e--;
  const r = s.w / 2, H = Math.max(9, Math.min(20, s.h - (e >> 1))), N = s.w, G = grid(N, H, N), c = (N - 1) / 2, top = sub(s, [0, 0, s.w, Math.max(3, e - 2)]), leg = mul(at(s, s.w >> 1, e + 3, 0x5a4422), 1.4);
  for (let y = 0; y < 3; y++) disc(G, c, c, H - 1 - y, r - (y === 2 ? 1 : 0), (dx, dz, q) => (y || q > r - 1.3 ? mul(leg, y ? 0.85 : 1.1) : top.g(Math.round(c + dx), Math.round((top.h - 1) / 2 + dz / r * (top.h - 1) / 2)) || leg));
  if (r > 14) { for (let y = 0; y < H - 3; y++) disc(G, c, c, y, y < 2 ? r * 0.5 : y < 4 ? r * 0.3 : r * 0.17, () => leg); } else for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5; for (let y = 0; y < H - 3; y++) disc(G, c + Math.cos(a) * r * (0.75 - y / H * 0.2), c + Math.sin(a) * r * (0.75 - y / H * 0.2), y, 1.5, () => leg);
  }
  return { grid: G, unit: 1, base: [N, N], top: e };
}
function bed(s: Art): Model {
  const w = s.w, k = s.h / 80, D = Math.round(s.h * 0.88), G = grid(w, 30, D), wd = at(s, w >> 1, 4, 0x957639), dk = mul(at(s, w >> 1, 12, 0x5a4422), 1.5), y0 = Math.round(20 * k), t = 4;
  const sheets = at(s, w >> 1, Math.round(26 * k), 0xdcdcd4), quilt = at(s, w >> 1, Math.round(60 * k), 0x802020);
  bx(G, 1, 3, 3, w - 2, 5, D - 6, solid(w - 2, 5, mul(wd, 0.85)), null);
  bx(G, 3, 8, 4, w - 6, 4, D - 8, solid(w - 6, 4, mul(quilt, 0.8)), sub(s, [3, y0, w - 3, s.h - Math.round(6 * k)]), solid(D - 8, 4, mul(quilt, 0.8)));
  for (let z = D - 24; z < D - 4; z++) for (const x of [3, w - 4]) for (let y = 8; y < 11; y++) G.set(x, y, z, mul(sheets, 0.95));
  bx(G, 7, 12, D - 19, w - 14, 3, 12, solid(w - 14, 3, mul(sheets, 0.95)), solid(w - 14, 12, sheets));
  for (const [z, h] of [[D - t, 26], [0, 12]]) {
    bx(G, 1, 0, z, w - 2, h, t, solid(w - 2, h, wd), null);
    if (h > 20) for (let x = 5; x < w - 5; x++) for (let y = 14; y < 22; y++) { G.set(x, y, z, 0); G.set(x, y, z + 1, dk); }
    for (const x of [0, w - 4]) bx(G, x, 0, z, 4, h + 3, t, solid(4, h + 3, mul(wd, 1.08)), null);
  }
  return { grid: G, unit: 1, base: [w, D] };
}
function throne(s: Art): Model {
  const G = grid(38, 46, 32), st = mul(at(s, 4, 30, 0x6a645c), 1.5), a = (x0: number, y0: number, x1: number, y1: number, k = 1) => sub(s, [x0, y0, x1, y1], k);
  bx(G, 0, 0, 0, 38, 3, 32, a(0, 41, 38, 44, 1.35), a(0, 39, 38, 41));
  bx(G, 2, 3, 4, 34, 8, 27, solid(34, 8, st), solid(34, 27, s.g(10, 40) || st));
  for (let x = 2; x < 36; x++) G.set(x, 10, 4, s.g(20, 35) || st);
  bx(G, 8, 11, 5, 22, 4, 20, a(8, 31, 30, 35), a(8, 25, 30, 35));
  for (const x of [2, 30]) {
    bx(G, x, 11, 4, 6, 10, 22, solid(6, 10, st), solid(6, 22, hx(0x6a645c)));
    bx(G, x + 1, 19, 3, 4, 3, 5, solid(4, 3, hx(0xd9b530)), solid(4, 5, hx(0xfff29a)));
  }
  const cloth = at(s, 18, 28, 0x8a1010), like = (c: number) => Math.abs(R(c) - R(cloth)) + Math.abs(Gn(c) - Gn(cloth)) + Math.abs(B(c) - B(cloth)) < 110;
  const Q = fit(a(5, 3, 33, 25, 1.15), 28, 29);
  for (let k = 0; k < 6; k++) for (let y = 0; y < 29; y++) for (let x = 0; x < 28; x++) {
    const c = Q.g(x, 28 - y); if (!c) continue;
    const inn = x > 3 && x < 24 && y > 1 && y < 25;
    G.set(5 + x, 11 + y, 25 + k, k === 0 && inn && like(c) ? 0 : k < 2 ? c : k === 5 || x === 0 || x === 27 || y === 28 ? mul(st, 1.05) : st);
  }
  const C = a(5, 0, 33, 3);
  for (let k = 1; k < 5; k++) for (let y = 0; y < 3; y++) for (let x = 0; x < 28; x++) G.set(5 + x, 40 + y, 25 + k, C.g(x, 2 - y));
  return { grid: G, unit: 1, base: [38, 32] };
}
function statue(s: Art): Model {
  const G = grid(48, 52, 30), tp = hx(0x6b6b6b), rm = hx(0x8f8f8f), sd = hx(0x4b4b4b);
  const tier = (r: number, y0: number, h: number, cz: number) => {
    for (let y = y0; y < y0 + h; y++) for (let z = 0; z < 30; z++) for (let x = 0; x < 48; x++) {
      const q = Math.hypot(x - 23.5, z - cz);
      if (z <= cz && q <= r) G.set(x, y, z, y === y0 + h - 1 ? (q > r - 1.6 ? rm : rnd(x >> 2, z >> 2) > 0.8 ? mul(tp, 0.93) : tp) : y === y0 ? mul(sd, 0.85) : sd);
    }
  };
  tier(24, 0, 5, 27); tier(18.5, 5, 4, 27);
  const F = sub(s, [9, 0, 42, 28], 1.12), g2 = hx(0x7d7d7d);
  for (let y = 18; y < 28; y++) for (let x = 0; x < 33; x++) if (!(y < 21 && lum(F.d[y * 33 + x]) > 82)) F.d[y * 33 + x] = 0;
  for (const lx of [11, 18]) for (let y = 18; y < 28; y++) for (let x = 0; x < 4; x++) F.d[y * 33 + lx + x - (y > 25 ? 1 : 0)] = mul(g2, y > 24 ? 0.75 : x === 0 ? 0.8 : 1);
  round(F, 5, G, 9, 9, 15);
  for (let y = 9; y <= 19; y++) for (let x = 0; x < 11; x++) { const c = F.g(x, y); if (c && Math.hypot(x - 5, y - 14.5) < 6) for (const k of [8, 9]) G.set(9 + x, 36 - y, k, c); }
  return { grid: G, unit: 1, base: [48, 30] };
}
function banner(s: Art): Model {
  const G = grid(s.w, 48, 13), cz = 7, p = hx(0x7a5a28);
  for (let y = 0; y < 48; y++) for (let x = 14; x < 17; x++) for (let k = -1; k < 2; k++) if (Math.abs(x - 15) + Math.abs(k) < 2) G.set(x, y, cz + k, y > 45 ? hx(0xd8d2c0) : p);
  for (let x = 0; x < s.w; x++) for (let k = -1; k < 2; k++) for (let y = 41; y < 43; y++) G.set(x, y, cz - 1 + k, p);
  for (let y = 7; y < 36; y++) for (let x = 0; x < s.w; x++) {
    let c = s.g(x, y); if (!c) continue;
    if (x > 13 && x < 18 && R(c) < 140 && Gn(c) > 60 && lum(c) < 110) c = s.g(10, y) || c;   // el pal pintat damunt de la tela
    const w = Math.round(Math.sin(x * 0.42) * 1.3 * (y - 6) / 24);
    G.set(x, 47 - y, cz - 3 + w, c); G.set(x, 47 - y, cz - 2 + w, mul(c, 0.85));
  }
  for (let i = 0; i < 7; i++) { const a = i * 0.9; ball(G, 15 + Math.cos(a) * 4, 1, cz + Math.sin(a) * 4, 3, 3, 2.4, (_, b) => hx(b > 0.4 ? 0x9a9a94 : 0x74746e)); }
  return { grid: G, unit: 1, base: [18, 12] };
}
/** Pedestal o altar: base i llosa que surten, cos que entra, i el requadre de dalt enfonsat. */
function plinth(s: Art): Model {
  const w = s.w, D = Math.max(12, Math.round(foldRow(s) * 1.5)), G = grid(w, 18, D), S = mul(at(s, w >> 1, Math.round(s.h * 0.8), 0x6a7aa0), 1), T = fit(sub(s, [0, 0, w, Math.round(s.h * 0.72)]), w - 2, D - 2);
  bx(G, 0, 0, 0, w, 4, D, solid(w, 4, mul(S, 0.6)), solid(w, D, mul(S, 0.8)));
  bx(G, 2, 4, 2, w - 4, 9, D - 4, solid(w - 4, 9, mul(S, 0.88)), null);
  bx(G, 1, 13, 1, w - 2, 4, D - 2, solid(w - 2, 4, S), T);
  for (let i = 5; i < w - 5; i++) for (let y = 6; y < 11; y++) for (const [z, e] of [[2, 1], [D - 3, -1]]) { G.set(i, y, z, 0); G.set(i, y, z + e, mul(S, 0.75)); }
  const b = 5;
  if (w > 24) sinkT(G, b, b, w - 2 * b, D - 2 * b, 16, 1, (i, k) => T.g(b - 1 + i, D - 2 - b - k) || S);
  return { grid: G, unit: 1, base: [w, D], top: Math.round(s.h * 0.72) };
}
function campfire(lit: boolean): Model {
  const G = grid(42, lit ? 26 : 9, 42), c = 20.5;
  disc(G, c, c, 0, 14, (x, z, q) => (q < 13 - 3 * rnd(Math.round(x), Math.round(z)) ? hx(rnd(Math.round(x) >> 1, Math.round(z) >> 1) > 0.5 ? 0x45444a : 0x38373c) : 0));
  for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283; ball(G, c + Math.cos(a) * 17, 1, c + Math.sin(a) * 17, 2.6 + rnd(i) * 1.6, 2.4 + rnd(i, 2) * 1.6, 2.4 + rnd(i, 5) * 1.4, (_, b) => hx(b > 0.45 ? 0x7d7d7a : b > 0 ? 0x646462 : 0x4c4c4a)); }
  for (const [a, y] of [[0.6, 2], [-0.65, 4], [1.5, 3]]) for (let t = -12; t <= 12; t++) for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) {
    if (Math.abs(u) + Math.abs(v) < 2) G.set(Math.round(c + Math.cos(a) * t - Math.sin(a) * u), y + v, Math.round(c + Math.sin(a) * t + Math.cos(a) * u), rnd(t, y, u) > (lit ? 0.6 : 0.9) ? hx(0xff7a2a) : Math.abs(t) === 12 ? hx(0x8a6a38) : hx(v > 0 ? 0x5a4422 : 0x3c2c14));
  }
  if (lit) for (let y = 4; y < 26; y++) disc(G, c + Math.sin(y * 0.5) * 1.2, c + Math.cos(y * 0.4) * 1.2, y, Math.max(0.6, 7.5 * (1 - (y - 4) / 22) ** 0.8 + rnd(y) * 1.2), (_, __, q) => hx(y > 19 ? 0xf0641e : q < 2.5 ? 0xffe680 : y < 12 ? 0xffb52e : 0xff8a24));
  return { grid: G, unit: 1, base: [42, 42] };
}
/** Un barril ajagut: cada columna del dibuix és una rodella. */
function roll(s: Art): Model {
  const D = s.h, G = grid(s.w, D, D), c = (D - 1) / 2;
  for (let x = 0; x < s.w; x++) {
    let a = -1, b = -1; for (let y = 0; y < s.h; y++) if (s.g(x, y)) { if (a < 0) a = y; b = y; }
    if (a < 0) continue;
    const r = (b - a + 1) / 2;
    for (let y = 0; y < D; y++) for (let z = 0; z < D; z++) if (Math.hypot(y - c, z - c) <= r) G.set(x, y, z, mul(s.g(x, Math.max(a, Math.min(b, Math.round((a + b) / 2 - (y - c))))), 1.15));
  }
  return { grid: G, unit: 1, base: [s.w, Math.round(D * 0.8)] };
}
/** Mida de les peces a partir de la qual cada cubet són dos píxels de l'art. */
const BIG = 84;
function half(s: Art): Art {
  const w = s.w + 1 >> 1, h = s.h + 1 >> 1, d = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = [s.g(2 * x, 2 * y), s.g(2 * x + 1, 2 * y), s.g(2 * x, 2 * y + 1), s.g(2 * x + 1, 2 * y + 1)].filter(Boolean).sort((a, b) => lum(a) - lum(b));
    if (q.length > 1) d[y * w + x] = q[q.length >> 1];
  }
  return artOf(w, h, d);
}
/** Treu les vores buides (la caixa que l'art ocupa de debò). */
export function trim(s: Art): { art: Art; x: number; y: number } | null {
  let x0 = s.w, y0 = s.h, x1 = 0, y1 = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.d[y * s.w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return x1 > x0 ? { art: sub(s, [x0, y0, x1, y1]), x: x0, y: y0 } : null;
}

/** Ossos: treu el halo fosc opac que porten pintat al voltant (l'ombra), des de fora cap endins. */
function noHalo(s: Art): Art {
  let d = s.d;
  // Dues passades i prou: més endins, el fosc ja són els ulls de la calavera.
  for (let pass = 0; pass < 2; pass++) {
    const q = artOf(s.w, s.h, d), n = d.slice();
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (lum(q.g(x, y)) < 62 && !(q.g(x - 1, y) && q.g(x + 1, y) && q.g(x, y - 1) && q.g(x, y + 1))) n[y * s.w + x] = 0;
    }
    d = n;
  }
  return d.some(Boolean) ? artOf(s.w, s.h, d) : s;
}

/** Els cubets d'una peça. `s`: el dibuix retallat (`trim`); `sack`: el dibuix d'un sac sol, per a la pila. */
export function propModel(spec: PropSpec, s0: Art, sack?: Art | null): Model {
  const unit = Math.max(s0.w, s0.h) > BIG && !['table', 'bed', 'lie'].includes(spec.s) ? 2 : 1;
  let s = unit === 2 ? half(s0) : s0;
  if (spec.s === 'bones') s = noHalo(s);
  const m = shape(spec, s, sack);
  return unit === 1 ? m : { ...m, unit, base: [m.base[0] * 2, m.base[1] * 2], ...(m.top ? { top: m.top * 2 } : {}) };
}
function shape(spec: PropSpec, s: Art, sack?: Art | null): Model {
  const w = s.w, h = s.h, all = (g: Grid, top?: number): Model => ({ grid: g, unit: 1, base: [g.w, g.d], ...(top ? { top } : {}) });
  switch (spec.s) {
    case 'crate': {
      const cut = w === 34 && h === 39 ? 21 : foldRow(s), H = Math.max(6, Math.round((h - cut) * 1.35)), D = w, G = grid(w, H, D), b = w > 30 ? 6 : 4;
      crateAt(G, s, 0, 0, 0, w, H, D, [0, 0, w, cut], [0, cut, w, h], [b, b, w - b, cut - b]);
      return all(G, cut);
    }
    case 'stack': {
      const G = grid(44, 32, 24);
      for (const [x, y, z] of [[0, 0, 0], [22, 0, 1], [10, 16, 1]]) crateAt(G, s, x, y, z, 22, 16, 22, [11, 0, 33, 13], [11, 13, 33, 25], [16, 4, 28, 9]);
      return all(G);
    }
    case 'barrel': return all(cask({ r: 14.5, h: 35, wood: at(s, 12, 28, 0x5a4422), rim: at(s, 15, 14, 0x8a6a38), lid: at(s, 12, 9, 0x6b5426), hoops: [0.16, 0.8], hoop: mul(at(s, 12, 28, 0x5a4422), 0.95) }), 14);
    case 'cask': return all(cask({ r: 14.5, h: 35, wood: mul(at(s, 12, 28, 0x5a4422), 1.1), rim: mul(at(s, 12, 28, 0x8a6a38), 1.9), lid: at(s, 15, 8, 0x6b5426), hoops: [0.18, 0.78], hoop: hx(0x7d7d80) }), 14);
    case 'water': return all(cask({ r: 14.5, h: 36, wood: at(s, 12, 28, 0x5a4422), rim: at(s, 15, 28, 0x8a6a38), lid: at(s, 15, 8, 0x3aa0d0), hoops: [0.18, 0.78], hoop: hx(0x7d7d80), water: true }));
    case 'roll': return roll(s);
    case 'table': return table(s);
    case 'rtable': return rtable(s);
    case 'chair': return chair(s);
    case 'throne': return throne(s);
    case 'bed': return w < 30 ? block(s, 1.7) : bed(s);
    case 'shelf': return shelf(s);
    case 'block': return block(s, spec.n);
    case 'statue': return statue(s);
    case 'banner': return banner(s);
    case 'plinth': return plinth(s);
    case 'chest': return chest(s);
    case 'chestopen': return chestOpen(s);
    case 'pot': return pot(s);
    case 'campfire': return campfire(false);
    case 'fire': return campfire(true);
    case 'cauldron': {
      const q = [...s.d].filter(c => c && Gn(c) > R(c) * 1.15 && lum(c) > 60);
      return all(lathe(sub(s, [Math.round(w * 0.12), h >> 2, Math.round(w * 0.88), h]), 4, q.length ? avg(artOf(q.length, 1, Uint32Array.from(q))) : hx(0x1d1b22)));
    }
    case 'grave': { const t = Math.max(3, Math.min(8, Math.round(w * 0.28))); return all(slab(s, t)); }
    case 'coffin': {
      // Pla a terra: la silueta sencera pujada; el que hi ha de fosc a dins és el forat.
      const n = h - 5, G = grid(w, 11, n);
      for (let y = 0; y < n; y++) for (let x = 0; x < w; x++) {
        const c = s.g(x, y); if (!c) continue;
        const rim = !s.g(x - 2, y) || !s.g(x + 2, y) || !s.g(x, y - 2) || y > n - 3, t = lum(c) < 78 && !rim ? 4 : 11;
        for (let j = 0; j < t; j++) G.set(x, j, n - 1 - y, j === t - 1 ? mul(c, t < 11 ? 0.8 : 1) : mul(c, 0.75));
      }
      return all(G);
    }
    case 'sacks': {
      const A = lathe(sack ?? s), G = grid(56, 48, 48);
      if (!sack) return all(round(s, 12));
      for (const [x, y, z] of [[0, 0, 2], [28, 0, 0], [13, 0, 20], [14, 18, 8]]) for (let k = 0; k < A.d; k++) for (let j = 0; j < A.h; j++) for (let i = 0; i < A.w; i++) { const c = A.get(i, j, k); if (c) G.set(x + i, y + j, z + k, c); }
      return all(G);
    }
    case 'tree': { const t = tree(s); return { grid: t.g, unit: 1, base: [t.trunk, t.trunk] }; }
    case 'lathe': { const g = lathe(s, spec.n); return { grid: g, unit: 1, base: [Math.round(g.w * 0.7), Math.round(g.d * 0.7)] }; }
    case 'lie': return all(lie(s, Math.max(1, Math.min(spec.n ?? 3, 24))));
    case 'cross': { const g = cross(s), b = Math.max(4, Math.min(16, w >> 1)); return { grid: g, unit: 1, base: [b, b] }; }
    case 'slab': return all(slab(s, spec.n ?? 5));
    case 'auto': return auto(s);
    case 'bones': {
      // El fosc (ulls, dents, esquerdes) només és a la cara de davant: allargat cap enrere feia ratlles.
      const cap = Math.max(2, Math.min(26, Math.round(w * (spec.n ?? 0.8) / 2))), G = round(s, cap), pale = [...s.d].filter(c => lum(c) > 120);
      if (pale.length) for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) {
        let seen = 0;
        for (let z = 0; z < G.d; z++) { const c = G.get(x, y, z); if (c && ++seen > 2 && lum(c) < 110) G.set(x, y, z, pale[Math.floor(rnd(x >> 1, y >> 1, z >> 1) * pale.length)]); }
      }
      return { grid: G, unit: 1, base: [w, Math.max(3, Math.round(cap * 1.7))] };
    }
    case 'round': { const cap = Math.max(1, Math.min(26, Math.round(w * (spec.n ?? 0.6) / 2))); return { grid: round(s, cap), unit: 1, base: [w, Math.max(3, Math.round(cap * 1.7))] }; }
  }
}

/** Quads de les cares visibles: posició (cubets), cara (0–5) i color; els veïns del mateix color, junts. */
export function meshGrid(G: Grid): { pos: Float32Array; col: Uint8Array; index: Uint32Array; quads: number } {
  const P: number[] = [], C: number[] = [], dim = [G.w, G.h, G.d], v = G.v;
  const idx = (p: number[]) => (p[2] * G.h + p[1]) * G.w + p[0];
  for (let face = 0; face < 6; face++) {
    const a = face >> 1, s = face & 1 ? -1 : 1, u = a === 0 ? 2 : 0, w = a === 1 ? 2 : 1, U = dim[u], W = dim[w], mask = new Uint32Array(U * W);
    for (let k = 0; k < dim[a]; k++) {
      if (face === 3 && k === 0) continue;   // la cara que toca a terra no es veu mai
      const p = [0, 0, 0]; p[a] = k;
      let any = false;
      for (let j = 0; j < W; j++) for (let i = 0; i < U; i++) {
        p[u] = i; p[w] = j;
        let c = v[idx(p)];
        if (c) { const q = k + s; if (q >= 0 && q < dim[a]) { p[a] = q; if (v[idx(p)]) c = 0; p[a] = k; } }
        mask[j * U + i] = c; if (c) any = true;
      }
      if (!any) continue;
      for (let j = 0; j < W; j++) for (let i = 0; i < U;) {
        const c = mask[j * U + i];
        if (!c) { i++; continue; }
        let iw = 1; while (i + iw < U && mask[j * U + i + iw] === c) iw++;
        let jh = 1;
        grow: while (j + jh < W) { for (let q = 0; q < iw; q++) if (mask[(j + jh) * U + i + q] !== c) break grow; jh++; }
        for (let y = 0; y < jh; y++) mask.fill(0, (j + y) * U + i, (j + y) * U + i + iw);
        const e = s > 0 ? k + 1 : k;
        // z del món: 0 és la cara de davant i creix cap enrere (−z).
        for (const [x, y] of [[i, j], [i + iw, j], [i + iw, j + jh], [i, j + jh]]) {
          const o = [0, 0, 0]; o[a] = e; o[u] = x; o[w] = y;
          P.push(o[0] - G.w / 2, o[1], G.d / 2 - o[2]);
          C.push(R(c), Gn(c), B(c), face);
        }
        i += iw;
      }
    }
  }
  const quads = P.length / 12, index = new Uint32Array(quads * 6);
  // Sentit de cada cara, vist des de fora (el material no és de doble cara).
  const FLIP = [false, true, false, true, true, false];
  for (let q = 0; q < quads; q++) {
    const b = q * 4, f = FLIP[C[q * 16 + 3]];
    index.set(f ? [b, b + 2, b + 1, b, b + 3, b + 2] : [b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
  }
  return { pos: Float32Array.from(P), col: Uint8Array.from(C), index, quads };
}
