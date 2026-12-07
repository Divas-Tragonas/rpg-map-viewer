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
}

/**
 * Reparteix les taques entre les identitats. Torna `all[i]` (0 o 1 taca per slot), com espera
 * `FigureTracker.update`, i `owner[j]` = slot de la taca `j` (−1 = de ningú).
 *
 * 1. **Continuïtat**: cada identitat es queda la taca més propera a on era (≤ `maxStep`), de la
 *    parella més propera a la menys.
 * 2. **Sobre la rodona del seu token** (començar, recol·locar): una taca nova a sobre del token
 *    d'una identitat que no es veu (o que encara no s'havia vist) és seva.
 * 3. **En combat, la del torn**: una taca nova en un altre lloc és la del jugador que té el torn
 *    si aquest ha desaparegut d'on era (és l'única que el DM deixaria moure).
 * 4. **Fora de combat**: és de la identitat desapareguda; si n'hi ha més d'una, la que era més a
 *    prop (i, si la fitxa té color, la de color més semblant).
 *
 * Una taca que no és de ningú (un dau, un got) no fa res.
 */
export function assignBlobs(blobs: ShapeBlob[], ctx: AssignCtx): { all: Blob[][]; owner: number[] } {
  const nSlots = ctx.active.length;
  const all: Blob[][] = Array.from({ length: nSlots }, () => []);
  const owner = blobs.map(() => -1);
  const taken = new Array<boolean>(nSlots).fill(false);
  const give = (j: number, i: number) => { owner[j] = i; taken[i] = true; all[i] = [{ ...blobs[j], slot: i }]; };
  const dist = (b: ShapeBlob, r: { x: number; y: number }) => Math.hypot((b.cx - r.x) * ctx.w, (b.cy - r.y) * ctx.h);

  // 1. Continuïtat.
  const pairs: [number, number, number][] = [];
  ctx.active.forEach((on, i) => {
    const r = ctx.ref[i];
    if (!on || !r) return;
    blobs.forEach((b, j) => { const d = dist(b, r); if (d <= ctx.maxStep) pairs.push([d, i, j]); });
  });
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) if (!taken[i] && owner[j] < 0) give(j, i);

  const free = (i: number) => ctx.active[i] && !taken[i] && (ctx.missing[i] || !ctx.ref[i]);
  // 2. Sobre la rodona del seu token.
  blobs.forEach((b, j) => {
    if (owner[j] >= 0) return;
    const i = ctx.onToken(b).find(free);
    if (i !== undefined) give(j, i);
  });
  // 3 i 4. Una taca nova en un altre lloc: només identitats que ja s'havien vist (les que no, s'han
  // de posar sobre la seva rodona primer).
  blobs.forEach((b, j) => {
    if (owner[j] >= 0) return;
    let cands = ctx.active.map((_, i) => i).filter(i => free(i) && ctx.ref[i]);
    if (ctx.turn) cands = cands.filter(i => ctx.turn!.has(i));
    if (cands.length === 0) return;
    const diag = Math.hypot(ctx.w, ctx.h);
    const score = (i: number) => {
      let s = dist(b, ctx.ref[i]!);
      const c = ctx.color[i];
      if (c && c.sat >= 0.15 && b.sat >= 0.12) s += (hueDist(b.hue, c.hue) / 180) * diag * 0.25;
      return s;
    };
    cands.sort((a, c) => score(a) - score(c));
    give(j, cands[0]);
  });
  return { all, owner };
}
