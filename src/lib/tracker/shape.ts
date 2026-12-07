import type { Blob } from './detect';
import { hueDist, rgbToHsv } from './detect';

/**
 * Detecció **per forma** (v5.51): fitxes de paper o bases de colors apagats, que el color no
 * distingeix del mapa. Separa les dues feines que el color feia alhora:
 *
 * 1. **On hi ha una fitxa** (`shapeBlobs`): el tauler buit (que segueix la pantalla) ja diu què hi
 *    ha de nou; una fitxa és una taca nova de mida de base, compacta i sense forats grossos, de
 *    qualsevol color.
 * 2. **De qui és** (`assignBlobs`): per continuïtat (la taca d'ara és la de fa un moment, a prop),
 *    per la rodona del token on es posa (començar, recol·locar) i, en combat, pel torn. El color
 *    només desfà empats.
 */

export interface ShapeBlob extends Blob {
  /** To i saturació mitjans de la taca (per desfer empats si la fitxa té color). */
  hue: number;
  sat: number;
}

let bufComp = new Int32Array(0);
let bufStack = new Int32Array(0);
let bufClose = new Uint8Array(0);
let bufTmp = new Uint8Array(0);

/**
 * Tanca forats d'1 píxel del primer pla (dilatació i erosió 3×3): una fitxa de paper sobre la
 * rodona blanca de la pantalla pot tenir trossos que s'assemblen al que hi ha a sota i la taca
 * es partia en bocins.
 */
function closeMask(fg: Uint8Array, w: number, h: number): Uint8Array {
  const n = w * h;
  if (bufClose.length !== n) { bufClose = new Uint8Array(n); bufTmp = new Uint8Array(n); }
  const dil = bufTmp, out = bufClose;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && fg[yy * w + xx]) { v = 1; break; }
        }
      }
      dil[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 1;
      for (let dy = -1; dy <= 1 && v; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && !dil[yy * w + xx]) { v = 0; break; }
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/**
 * Taques del primer pla (`fg`, ja limitat al tauler) que poden ser una fitxa: àrea entre `minA` i
 * `maxA`, no gaire allargades (≤ 1,8:1) i que omplin almenys el 40 % de la seva caixa (una mà
 * o un braç fan taques grosses o allargades). `comp[p]` = índex + 1 de la taca del píxel (0 = cap).
 */
export function shapeBlobs(fg: Uint8Array, data: Uint8ClampedArray, w: number, h: number, minA: number, maxA: number): { blobs: ShapeBlob[]; comp: Int32Array } {
  const n = w * h;
  if (bufComp.length !== n) { bufComp = new Int32Array(n); bufStack = new Int32Array(n); }
  const comp = bufComp, stack = bufStack;
  comp.fill(0);
  const m = closeMask(fg, w, h);
  const blobs: ShapeBlob[] = [];
  // Marca provisional (negativa) mentre es recorre; després, índex + 1 si es queda o 0 si no.
  let mark = 0;
  for (let s = 0; s < n; s++) {
    if (!m[s] || comp[s] !== 0) continue;
    mark--;
    let sp = 0, area = 0, sx = 0, sy = 0, hx = 0, hy = 0, ss = 0;
    let minX = w, maxX = 0, minY = h, maxY = 0;
    stack[sp++] = s; comp[s] = mark;
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      area++; sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const [hh, sat] = rgbToHsv(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
      const a = (hh * Math.PI) / 180;
      hx += Math.cos(a) * sat; hy += Math.sin(a) * sat; ss += sat;
      if (x > 0 && m[p - 1] && comp[p - 1] === 0) { comp[p - 1] = mark; stack[sp++] = p - 1; }
      if (x < w - 1 && m[p + 1] && comp[p + 1] === 0) { comp[p + 1] = mark; stack[sp++] = p + 1; }
      if (y > 0 && m[p - w] && comp[p - w] === 0) { comp[p - w] = mark; stack[sp++] = p - w; }
      if (y < h - 1 && m[p + w] && comp[p + w] === 0) { comp[p + w] = mark; stack[sp++] = p + w; }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const keep = area >= minA && area <= maxA && Math.max(bw, bh) <= 1.8 * Math.min(bw, bh) && area >= 0.4 * bw * bh;
    if (keep) {
      let hue = (Math.atan2(hy, hx) * 180) / Math.PI; if (hue < 0) hue += 360;
      blobs.push({ slot: -1, area, x: sx / area, y: sy / area, cx: sx / area / w, cy: sy / area / h, minX, minY, maxX, maxY, hue, sat: ss / area });
    }
    // Marca definitiva (la taca no surt de la seva caixa). Una de descartada queda a 0, i com que
    // els píxels a 0 del tauler es tornarien a recórrer, se'ls posa una marca que no es fa servir.
    const val = keep ? blobs.length : -1;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) { const p = y * w + x; if (comp[p] === mark) comp[p] = val; }
  }
  for (let p = 0; p < n; p++) if (comp[p] < 0) comp[p] = 0;
  return { blobs, comp };
}

/**
 * **Aspecte d'una fitxa** (v5.52): el que la fa diferent de les altres encara que siguin de la
 * mateixa mida i color apagat. Tot és independent de la rotació (una fitxa es torna a posar girada).
 * - `lum`: histograma de brillantor (8 franges);
 * - `chroma`: on cau el tint (vermellós / verdós × groguenc / blavós, 3×3), amb marge per al blanc;
 * - `ring`: brillantor de 4 anells concèntrics respecte la mitjana (un dibuix fosc al mig i vora
 *   clara no s'assembla a l'invers);
 * - `edge`: quanta "textura" té (proporció de píxels amb vora marcada: un dibuix detallat contra
 *   un paper llis);
 * - `area`: mida en píxels.
 * `n` = quants fotogrames s'hi han barrejat (la memòria no es fa servir fins que és prou madura).
 */
export interface Look {
  n: number;
  area: number;
  lum: number[];
  chroma: number[];
  ring: number[];
  edge: number;
}

/** Fotogrames d'una fitxa quieta que cal veure abans de fiar-se del seu aspecte. */
export const LOOK_MATURE = 10;

/** Descriu l'aspecte de la taca `j1` (índex + 1 a `comp`) de `shapeBlobs`. */
export function describe(data: Uint8ClampedArray, w: number, comp: Int32Array, j1: number, b: Blob): Look {
  const lum = new Array<number>(8).fill(0), chroma = new Array<number>(9).fill(0);
  const ringS = [0, 0, 0, 0], ringN = [0, 0, 0, 0];
  const R = Math.max(1, Math.sqrt(b.area / Math.PI));
  const L = (p: number) => (data[p * 4] + data[p * 4 + 1] + data[p * 4 + 2]) / 3;
  let n = 0, sum = 0, edges = 0, edgeN = 0;
  for (let y = b.minY; y <= b.maxY; y++) {
    for (let x = b.minX; x <= b.maxX; x++) {
      const p = y * w + x;
      if (comp[p] !== j1) continue;
      const r = data[p * 4], g = data[p * 4 + 1], bl = data[p * 4 + 2];
      const l = (r + g + bl) / 3;
      n++; sum += l;
      lum[Math.min(7, Math.floor(l / 32))]++;
      const a = r - g, o = (r + g) / 2 - bl;
      chroma[(a < -12 ? 0 : a > 12 ? 2 : 1) * 3 + (o < -12 ? 0 : o > 12 ? 2 : 1)]++;
      const k = Math.min(3, Math.floor((Math.hypot(x - b.x, y - b.y) / R) * 3.5));
      ringS[k] += l; ringN[k]++;
      if (x < b.maxX && y < b.maxY && comp[p + 1] === j1 && comp[p + w] === j1) {
        edgeN++;
        if (Math.abs(L(p + 1) - l) + Math.abs(L(p + w) - l) > 40) edges++;
      }
    }
  }
  const mean = n ? sum / n : 1;
  return {
    n: 1,
    area: b.area,
    lum: lum.map(v => (n ? v / n : 0)),
    chroma: chroma.map(v => (n ? v / n : 0)),
    ring: ringS.map((s, k) => (ringN[k] && mean > 0 ? s / ringN[k] / mean : 1)),
    edge: edgeN ? edges / edgeN : 0,
  };
}

/** Barreja un aspecte nou a la memòria (mitjana que, un cop madura, avança a poc a poc). */
export function blendLook(prev: Look | null, cur: Look, rate = 0.1): Look {
  if (!prev) return { ...cur, n: 1 };
  const k = Math.max(rate, 1 / (prev.n + 1));
  const mix = (a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * k);
  return {
    n: prev.n + 1,
    area: prev.area + (cur.area - prev.area) * k,
    lum: mix(prev.lum, cur.lum),
    chroma: mix(prev.chroma, cur.chroma),
    ring: mix(prev.ring, cur.ring),
    edge: prev.edge + (cur.edge - prev.edge) * k,
  };
}

/** Distància entre dos aspectes: 0 = iguals, 1 = res a veure. */
export function lookDist(a: Look, b: Look): number {
  const l1 = (x: number[], y: number[]) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0);
  const lum = l1(a.lum, b.lum) / 2;
  const chr = l1(a.chroma, b.chroma) / 2;
  const ring = Math.min(1, (2 * l1(a.ring, b.ring)) / a.ring.length);
  const edge = Math.min(1, 3 * Math.abs(a.edge - b.edge));
  const area = Math.min(1, Math.abs(Math.log(Math.max(1, a.area) / Math.max(1, b.area))));
  return 0.25 * lum + 0.25 * chr + 0.2 * ring + 0.15 * edge + 0.15 * area;
}

/** Aspecte tan diferent que la taca segur que no és aquesta fitxa (un dau, un got, una altra cosa). */
const LOOK_REJECT = 0.6;

export interface AssignCtx {
  w: number;
  h: number;
  /** Slot que és una identitat (encès i amb jugador). */
  active: boolean[];
  /** On és ara (o on era quieta) cada identitat, normalitzat; `null` = encara no se sap. */
  ref: ({ x: number; y: number } | null)[];
  /** Identitats que el fotograma anterior no es veien (aixecades, tapades). */
  missing: boolean[];
  /** Slots el token dels quals és a sota d'aquesta taca (rodona de la pantalla de figures). */
  onToken: (b: ShapeBlob) => number[];
  /** En combat: slots del jugador (o grup) que té el torn. `null` = fora de combat. */
  turn: Set<number> | null;
  /** Color de cada slot (per desfer empats), si en té un de configurat. */
  color: ({ hue: number; sat: number } | null)[];
  /** Distància màxima (px de la imatge processada) per seguir una taca d'un fotograma a l'altre. */
  maxStep: number;
  /** Aspecte après de cada identitat (només si és madur; `null` = encara no se sap). */
  looks: (Look | null)[];
  /** Aspecte de la taca `j` (es calcula només si cal). */
  look: (j: number) => Look | null;
}

/**
 * Reparteix les taques entre les identitats. Torna `all[i]` (0 o 1 taca per slot), com espera
 * `FigureTracker.update`, i `owner[j]` = slot de la taca `j` (−1 = de ningú). Eina mixta (v5.52):
 *
 * 1. **Continuïtat**: una identitat que el fotograma anterior es veia es queda la taca més propera
 *    a on era (≤ `maxStep`), de la parella més propera a la menys (lliscar-la sense aixecar-la).
 * 2. **Reaparicions** (s'havia aixecat o tapat, o comença): cada parella taca–identitat lliure té
 *    un cost que barreja
 *    - l'**aspecte** (`lookDist` amb la memòria de la fitxa; si encara no n'hi ha, un valor neutre),
 *    - la **distància** a on era,
 *    - el **color** (si la fitxa en té),
 *    - un descompte si la taca és **sobre la rodona del seu token** (començar, recol·locar);
 *    i es reparteix de la parella més barata a la més cara. Així dues fitxes aixecades i posades
 *    creuades no s'intercanvien: cadascuna s'assembla a si mateixa més que a l'altra.
 *    Una identitat que no s'ha vist mai només pot començar sobre la seva rodona; en combat, fora de
 *    la rodona només es pot moure la del torn (és l'única que el DM deixaria moure).
 *
 * Una taca que no és de ningú (un dau, un got, o tan diferent de la fitxa que no pot ser ella) no fa res.
 */
export function assignBlobs(blobs: ShapeBlob[], ctx: AssignCtx): { all: Blob[][]; owner: number[] } {
  const nSlots = ctx.active.length;
  const all: Blob[][] = Array.from({ length: nSlots }, () => []);
  const owner = blobs.map(() => -1);
  const taken = new Array<boolean>(nSlots).fill(false);
  const give = (j: number, i: number) => { owner[j] = i; taken[i] = true; all[i] = [{ ...blobs[j], slot: i }]; };
  const dist = (b: ShapeBlob, r: { x: number; y: number }) => Math.hypot((b.cx - r.x) * ctx.w, (b.cy - r.y) * ctx.h);

  // 1. Continuïtat (només les que es veien).
  const pairs: [number, number, number][] = [];
  ctx.active.forEach((on, i) => {
    const r = ctx.ref[i];
    if (!on || !r || ctx.missing[i]) return;
    blobs.forEach((b, j) => { const d = dist(b, r); if (d <= ctx.maxStep) pairs.push([d, i, j]); });
  });
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) if (!taken[i] && owner[j] < 0) give(j, i);

  // 2. Reaparicions, per cost combinat.
  const diag = Math.hypot(ctx.w, ctx.h);
  const cost: [number, number, number][] = [];
  blobs.forEach((b, j) => {
    if (owner[j] >= 0) return;
    const on = ctx.onToken(b);
    let bl: Look | null | undefined;
    ctx.active.forEach((act, i) => {
      if (!act || taken[i] || !(ctx.missing[i] || !ctx.ref[i])) return;
      const onTok = on.includes(i);
      const r = ctx.ref[i];
      if (!onTok && (!r || (ctx.turn && !ctx.turn.has(i)))) return;
      let c = 0;
      const mem = ctx.looks[i];
      if (mem) {
        if (bl === undefined) bl = ctx.look(j);
        const ld = bl ? lookDist(mem, bl) : 0.3;
        if (ld > LOOK_REJECT) return;
        c += ld;
      } else c += 0.3;
      c += r ? (0.6 * dist(b, r)) / diag : 0.3;
      const col = ctx.color[i];
      if (col && col.sat >= 0.15 && b.sat >= 0.12) c += (0.4 * hueDist(b.hue, col.hue)) / 180;
      if (onTok) c -= 0.2;
      cost.push([c, i, j]);
    });
  });
  cost.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of cost) if (!taken[i] && owner[j] < 0) give(j, i);
  return { all, owner };
}
