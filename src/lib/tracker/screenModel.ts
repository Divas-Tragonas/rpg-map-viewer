import type { Background } from './detect';
import { rgbToHsv } from './detect';
import { applyH, solve, type Homography } from './geometry';

/**
 * El tauler buit **sense polaritzador** (v5.48): la càmera veu el mapa del monitor sencer, i el
 * tauler buit capturat només val mentre la pantalla de figures mostri el mateix. Aquí hi ha el
 * que cal perquè el tracker el refaci sol quan el mapa canvia (pan, zoom, un altre mapa):
 *
 * 1. **Zona del tauler** (`boardRegion`): de cada píxel de la imatge processada, a quin punt de la
 *    pantalla (0..1) correspon i si és dins del monitor. Fora del tauler no es busca cap base.
 * 2. **Imatge de la pantalla** (`warpSnap`): la pantalla de figures envia una foto petita del que
 *    pinta (`FIG_SNAP`); es porta a la geometria de la càmera amb la calibració.
 * 3. **Color pantalla → càmera** (`ScreenModel`): en capturar el tauler buit s'ajusta una
 *    transformació afí de color (3×3 + desplaçament, mínims quadrats), una correcció per franges
 *    de brillantor (la resposta no és lineal: els blancs) i un guany per píxel
 *    (vinyetatge, angle de visió). Quan arriba una foto nova, el fons es refà on la pantalla ha
 *    canviat; on no ha canviat no es toca (conserva el que el fons ja havia après).
 */

/** Foto del que mostra la pantalla de figures (RGBA, tota la finestra). */
export interface ScreenSnap { w: number; h: number; data: Uint8ClampedArray; t: number; seq: number }

export interface BoardRegion {
  key: string;
  w: number;
  h: number;
  /** Coordenada de pantalla (u, v) de cada píxel processat. */
  uv: Float32Array;
  /** 1 = dins del monitor (amb un marge petit). */
  inside: Uint8Array;
  /** Amplada del tauler en píxels processats (per escalar mides de bases). */
  widthPx: number;
}

export function boardRegion(fwd: Homography, inv: Homography, w: number, h: number, key: string, margin = 0.012): BoardRegion {
  const n = w * h;
  const uv = new Float32Array(n * 2);
  const inside = new Uint8Array(n);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const q = applyH(fwd, { x: (x + 0.5) / w, y: (y + 0.5) / h });
      uv[p * 2] = q.x; uv[p * 2 + 1] = q.y;
      if (q.x >= -margin && q.x <= 1 + margin && q.y >= -margin && q.y <= 1 + margin) inside[p] = 1;
    }
  }
  const a = applyH(inv, { x: 0, y: 0.5 }), b = applyH(inv, { x: 1, y: 0.5 });
  return { key, w, h, uv, inside, widthPx: Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) };
}

/**
 * La foto de la pantalla vista des de la càmera: RGB (0..255) per píxel processat, interpolació
 * bilineal i un desenfocament 3×3 (la càmera no veu tan nítid com la pantalla). Fora del tauler, 0.
 */
export function warpSnap(s: ScreenSnap, r: BoardRegion): Float32Array {
  const { w, h, uv, inside } = r;
  const n = w * h;
  const raw = new Float32Array(n * 3);
  const sw = s.w, sh = s.h, d = s.data;
  for (let p = 0; p < n; p++) {
    if (!inside[p]) continue;
    const fx = Math.min(sw - 1, Math.max(0, uv[p * 2] * sw - 0.5));
    const fy = Math.min(sh - 1, Math.max(0, uv[p * 2 + 1] * sh - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
    const ax = fx - x0, ay = fy - y0;
    const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
    for (let c = 0; c < 3; c++) {
      const top = d[i00 + c] * (1 - ax) + d[i10 + c] * ax;
      const bot = d[i01 + c] * (1 - ax) + d[i11 + c] * ax;
      raw[p * 3 + c] = top * (1 - ay) + bot * ay;
    }
  }
  const out = new Float32Array(n * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!inside[p]) continue;
      let r0 = 0, g0 = 0, b0 = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (!inside[q]) continue;
          r0 += raw[q * 3]; g0 += raw[q * 3 + 1]; b0 += raw[q * 3 + 2]; k++;
        }
      }
      out[p * 3] = r0 / k; out[p * 3 + 1] = g0 / k; out[p * 3 + 2] = b0 / k;
    }
  }
  return out;
}

/** Desenfocament de caixa (radi `rad`) d'un camp escalar, amb imatge integral. */
function boxBlur(src: Float32Array, w: number, h: number, rad: number): Float32Array {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1);
      out[y * w + x] = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
    }
  }
  return out;
}

/** Diferència (suma dels 3 canals) a partir de la qual un píxel de pantalla «ha canviat» i el fons es torna a predir. */
const CHANGED = 30;
/** Incertesa (nivells de color) que s'afegeix al llindar del primer pla on el fons és predit. */
const PRED_UNCERT = 18;
/** Franges de brillantor de la pantalla per a la correcció no lineal (v5.54). */
const LUT_BINS = 16;

export class ScreenModel {
  /** Per canal de sortida c: [a_r, a_g, a_b, desplaçament]. */
  M = new Float64Array(12);
  /** Guany per píxel (vinyetatge). */
  gain: Float32Array | null = null;
  /** Foto (ja vista des de la càmera) a la qual correspon el fons d'ara. */
  prev: Float32Array | null = null;
  regionKey = '';
  /** Error mitjà del model en ajustar-lo (nivells 0..255 per canal). */
  err = 0;
  /**
   * Correcció segons la brillantor de la pantalla (v5.54), per canal: el que l'afí s'equivoca de
   * mitjana en cada franja. La resposta pantalla → càmera no és lineal: ajustada amb el mapa (fosc),
   * l'afí predeia la rodona blanca d'un token com un gris fosc (càmera 169,211,236; predit
   * 90,131,151) i, per forma, cada rodona buida passava per una fitxa.
   */
  lut = new Float32Array(LUT_BINS * 3);

  get ready() { return !!this.gain && !!this.prev; }
  clear() { this.gain = null; this.prev = null; this.regionKey = ''; this.err = 0; this.lut.fill(0); }

  private lin(S: Float32Array, p: number, c: number): number {
    const m = this.M, o = c * 4;
    return m[o] * S[p * 3] + m[o + 1] * S[p * 3 + 1] + m[o + 2] * S[p * 3 + 2] + m[o + 3];
  }

  /** Color predit a la càmera (sense el guany) del píxel `p` de la foto `S`. */
  pred(S: Float32Array, p: number, c: number): number {
    // Franja de brillantor (interpolada entre centres).
    const f = Math.min(LUT_BINS - 1, Math.max(0, ((S[p * 3] + S[p * 3 + 1] + S[p * 3 + 2]) / 3) * (LUT_BINS / 256) - 0.5));
    const b0 = Math.floor(f), b1 = Math.min(LUT_BINS - 1, b0 + 1), t = f - b0;
    return this.lin(S, p, c) + this.lut[b0 * 3 + c] * (1 - t) + this.lut[b1 * 3 + c] * t;
  }

  /**
   * Ajusta el model amb el tauler buit acabat de capturar (`bgMean`) i la foto de la pantalla
   * d'aquell moment. Torna `false` si no hi ha prou píxels.
   */
  fit(bgMean: Float32Array, S: Float32Array, r: BoardRegion): boolean {
    const { w, h, inside } = r;
    // Mínims quadrats per canal, sense les vores (on un píxel d'error de calibratge ho espatlla).
    const XtX = new Float64Array(16), Xty = [new Float64Array(4), new Float64Array(4), new Float64Array(4)];
    let n = 0;
    for (let y = 1; y < h - 1; y += 2) {
      for (let x = 1; x < w - 1; x += 2) {
        const p = y * w + x;
        if (!inside[p] || !inside[p + 1] || !inside[p + w]) continue;
        let grad = 0;
        for (let c = 0; c < 3; c++) grad += Math.abs(S[p * 3 + c] - S[(p + 1) * 3 + c]) + Math.abs(S[p * 3 + c] - S[(p + w) * 3 + c]);
        if (grad > 40) continue;
        const v = [S[p * 3], S[p * 3 + 1], S[p * 3 + 2], 1];
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 4; j++) XtX[i * 4 + j] += v[i] * v[j];
          for (let c = 0; c < 3; c++) Xty[c][i] += v[i] * bgMean[p * 3 + c];
        }
        n++;
      }
    }
    if (n < 200) return false;
    // Regularització petita (una pantalla gairebé d'un sol color no deixa el sistema singular).
    const A: number[][] = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => XtX[i * 4 + j] + (i === j && i < 3 ? n * 4 : 0)));
    for (let c = 0; c < 3; c++) {
      const b = [0, 1, 2, 3].map(i => Xty[c][i] + (i === c ? n * 4 : 0));
      const sol = solve(A.map(row => [...row]), b);
      if (!sol) return false;
      for (let i = 0; i < 4; i++) this.M[c * 4 + i] = sol[i];
    }
    // Correcció per franges de brillantor: mitjana del que l'afí no encerta (mateixos píxels
    // plans). Les franges amb poques mostres agafen la de la veïna més propera que en tingui.
    const lsum = new Float64Array(LUT_BINS * 3), lcnt = new Float64Array(LUT_BINS);
    for (let y = 1; y < h - 1; y += 2) {
      for (let x = 1; x < w - 1; x += 2) {
        const p = y * w + x;
        if (!inside[p] || !inside[p + 1] || !inside[p + w]) continue;
        let grad = 0;
        for (let c = 0; c < 3; c++) grad += Math.abs(S[p * 3 + c] - S[(p + 1) * 3 + c]) + Math.abs(S[p * 3 + c] - S[(p + w) * 3 + c]);
        if (grad > 40) continue;
        const b = Math.min(LUT_BINS - 1, Math.floor(((S[p * 3] + S[p * 3 + 1] + S[p * 3 + 2]) / 3) * (LUT_BINS / 256)));
        for (let c = 0; c < 3; c++) lsum[b * 3 + c] += bgMean[p * 3 + c] - this.lin(S, p, c);
        lcnt[b]++;
      }
    }
    const ok = Array.from(lcnt, v => v >= 15);
    for (let b = 0; b < LUT_BINS; b++) {
      let src = -1;
      for (let d = 0; d < LUT_BINS && src < 0; d++) { if (b - d >= 0 && ok[b - d]) src = b - d; else if (b + d < LUT_BINS && ok[b + d]) src = b + d; }
      for (let c = 0; c < 3; c++) this.lut[b * 3 + c] = src < 0 ? 0 : lsum[src * 3 + c] / lcnt[src];
    }
    // Guany per píxel: brillantor capturada / brillantor predita, molt suavitzades.
    const num = new Float32Array(w * h), den = new Float32Array(w * h);
    for (let p = 0; p < w * h; p++) {
      if (!inside[p]) continue;
      num[p] = bgMean[p * 3] + bgMean[p * 3 + 1] + bgMean[p * 3 + 2];
      den[p] = Math.max(0, this.pred(S, p, 0)) + Math.max(0, this.pred(S, p, 1)) + Math.max(0, this.pred(S, p, 2));
    }
    const rad = Math.max(3, Math.round(r.widthPx / 40));
    const nb = boxBlur(num, w, h, rad), db = boxBlur(den, w, h, rad);
    const gain = new Float32Array(w * h);
    let errSum = 0, errN = 0;
    for (let p = 0; p < w * h; p++) {
      gain[p] = inside[p] && db[p] > 1 ? Math.min(1.6, Math.max(0.6, nb[p] / db[p])) : 1;
      if (!inside[p]) continue;
      for (let c = 0; c < 3; c++) errSum += Math.abs(bgMean[p * 3 + c] - gain[p] * this.pred(S, p, c));
      errN += 3;
    }
    this.gain = gain;
    this.prev = S;
    this.regionKey = r.key;
    this.err = errN ? errSum / errN : 0;
    return true;
  }

  /**
   * Píxels del primer pla que en realitat són **la pantalla**: la càmera hi veu el que el model
   * prediu de la foto d'ara (diferència ≤ `tol` en cada canal). Passa quan el fons s'ha quedat
   * enrere (l'exposició automàtica ha canviat en acostar-se algú, una animació del mapa…). Una
   * base de debò és un objecte a sobre de la pantalla: no s'assembla al que hi ha pintat a sota.
   * Marca `out[p] = 1`; torna quants n'ha marcat.
   */
  screenLike(data: Uint8ClampedArray, fg: Uint8Array, r: BoardRegion, out: Uint8Array, tol = 34): number {
    const S = this.prev, gain = this.gain;
    out.fill(0);
    if (!S || !gain || this.regionKey !== r.key) return 0;
    let k = 0;
    for (let p = 0; p < r.w * r.h; p++) {
      if (!fg[p] || !r.inside[p]) continue;
      const g = gain[p];
      if (Math.abs(data[p * 4] - g * this.pred(S, p, 0)) <= tol
        && Math.abs(data[p * 4 + 1] - g * this.pred(S, p, 1)) <= tol
        && Math.abs(data[p * 4 + 2] - g * this.pred(S, p, 2)) <= tol) { out[p] = 1; k++; }
    }
    return k;
  }

  /**
   * La pantalla mostra una cosa nova (`S`): on ha canviat molt, el fons passa a ser el predit pel
   * model (i de moment amb més marge, `uncert`); on ha canviat poc, se li suma només la diferència.
   * Torna la fracció del tauler que ha canviat.
   */
  apply(bg: Background, S: Float32Array, r: BoardRegion): number {
    const mean = bg.mean, prev = this.prev, gain = this.gain;
    if (!mean || !prev || !gain || this.regionKey !== r.key || mean.length !== S.length) return 0;
    const uncert = bg.ensureUncert();
    const { inside } = r;
    const m = this.M;
    let changed = 0, total = 0;
    for (let p = 0; p < r.w * r.h; p++) {
      if (!inside[p]) continue;
      total++;
      const d0 = S[p * 3] - prev[p * 3], d1 = S[p * 3 + 1] - prev[p * 3 + 1], d2 = S[p * 3 + 2] - prev[p * 3 + 2];
      const dS = Math.abs(d0) + Math.abs(d1) + Math.abs(d2);
      if (dS < 1) continue;
      const g = gain[p];
      if (dS > CHANGED) {
        changed++;
        for (let c = 0; c < 3; c++) mean[p * 3 + c] = Math.min(255, Math.max(0, g * this.pred(S, p, c)));
        uncert[p] = Math.max(uncert[p], PRED_UNCERT);
      } else {
        for (let c = 0; c < 3; c++) {
          const o = c * 4;
          mean[p * 3 + c] = Math.min(255, Math.max(0, mean[p * 3 + c] + g * (m[o] * d0 + m[o + 1] * d1 + m[o + 2] * d2)));
        }
        uncert[p] = Math.max(uncert[p], dS * 0.4);
      }
    }
    this.prev = S;
    return total ? changed / total : 0;
  }
}

/**
 * Taques «noves» del primer pla que semblen una base (compactes, de mida de base i amb color):
 * el fons no les ha d'aprendre mai. Sense això, una figureta que encara no té el seu color
 * configurat (o que la càmera veu massa pàl·lida) quedava absorbida pel fons en mig minut i ja
 * no es podia detectar. Marca els píxels a `out` (amb un marge de 2 px).
 *
 * `baseArea` (v5.50): mida d'una base, si se sap. Llavors només es protegeixen les taques d'entre
 * 0,45× i 2,5× una base: un tros de mapa petit mal predit sí que s'aprèn (abans quedava protegit
 * per sempre i continuava sortint com a figureta).
 */
export function protectBaseLike(fg: Uint8Array, data: Uint8ClampedArray, r: BoardRegion, minArea: number, out: Uint8Array, baseArea = 0, minSat = 0.15) {
  const { w, h, inside } = r;
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const maxD = Math.max(6, r.widthPx * 0.12);
  const maxArea = baseArea > 0 ? baseArea * 2.5 : Math.PI * (maxD / 2) ** 2;
  const minA = baseArea > 0 ? baseArea * 0.45 : Math.max(6, minArea * 0.4);
  for (let s = 0; s < n; s++) {
    if (seen[s] || !fg[s] || !inside[s]) continue;
    let sp = 0, area = 0, satSum = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp > 0) {
      const p = stack[--sp];
      area++;
      const x = p % w, y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      satSum += rgbToHsv(data[p * 4], data[p * 4 + 1], data[p * 4 + 2])[1];
      if (x > 0 && !seen[p - 1] && fg[p - 1] && inside[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && fg[p + 1] && inside[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && !seen[p - w] && fg[p - w] && inside[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && !seen[p + w] && fg[p + w] && inside[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (area < minA || area > maxArea || Math.max(bw, bh) / Math.min(bw, bh) > 2.5 || satSum / area < minSat) continue;
    const x0 = Math.max(0, minX - 2), x1 = Math.min(w - 1, maxX + 2), y0 = Math.max(0, minY - 2), y1 = Math.min(h - 1, maxY + 2);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out[y * w + x] = 1;
  }
}
