/**
 * Bucles nets (pur, sense three.js; el fan servir l'app en carregar, build_anims.mjs i check_loops.mjs).
 *
 * Al joc (Granny), una animació té una durada pròpia (`Animation.Duration`) i en bucle la corba és
 * periòdica: de l'última clau es passa a la primera DINS d'aquesta durada. LSLib exporta només les claus
 * (el glTF no té durada): three.js agafa l'última clau com a final i, en fer la volta, salta de cop a la
 * primera. Amb claus cada 0,13 s (idle del llop) es veu com un cop a cada cicle. A més, hi ha clips que
 * no tanquen del tot (primera ≠ última posa, p. ex. el walk del llop, 15,5°).
 *
 * `closeLoop` deixa cada pista acabant al període amb el valor del començament:
 *   - «clau»: falta el tram de tancament (període > última clau) → s'hi afegeix la clau de tancament.
 *   - «deriva»: la pista no tanca → la diferència es reparteix al llarg del clip (correcció lineal), i
 *     el tram de tancament va a la velocitat del començament del clip.
 *   - «tancat»: ja tanca: no es toca res (idempotent: passar-lo dos cops no canvia res).
 * `seamReport` mesura la costura tal com la veu three.js (de P − h a h) i la compara amb el
 * moviment del mateix clip: és la comprovació automàtica.
 *
 * Una pista: `{ name, kind: 'quat' | 'vec', times, values }` (valors plans, 4 o 3 per clau).
 */

/** Slots que es reprodueixen en bucle a l'app (`Token3D`: LoopRepeat). */
export const LOOP_SLOTS = ['idle', 'idle_combat', 'walk', 'run', 'sprint', 'prone_loop', 'stunned_loop'];
/** Clips de la llibreria que són bucles: els dels slots i l'esprint (`extra_sprint`), també els d'un
 * subconjunt d'arma (`Sword2H:idle`, catàleg `rigs[].subconjunts`). Els extres (`x:…`) no. */
export function isLoopClip(name) {
  const base = name.includes(':') && !name.startsWith('x:') ? name.slice(name.lastIndexOf(':') + 1) : name;
  return LOOP_SLOTS.includes(base) || base === 'extra_sprint';
}

const EPS_T = 1e-4;
const DEG = 180 / Math.PI;
/** Per sota d'això (graus / metres) una pista ja tanca. */
const CLOSED_DEG = 0.05, CLOSED_POS = 1e-4;

/** @typedef {{ name: string, kind: 'quat' | 'vec', times: ArrayLike<number>, values: ArrayLike<number> }} Track */

const stride = (/** @type {Track} */ tr) => (tr.kind === 'quat' ? 4 : 3);
const get = (/** @type {Track} */ tr, /** @type {number} */ i) => Array.prototype.slice.call(tr.values, i * stride(tr), (i + 1) * stride(tr));
const n = (/** @type {Track} */ tr) => tr.times.length;

// ── quaternions [x, y, z, w] ──
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(x => x / l); };
const qangle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(qdot(qnorm(a), qnorm(b))))) * DEG;
const qconj = q => [-q[0], -q[1], -q[2], q[3]];
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** q^k (pel camí curt). */
function qpow(q, k) {
  let [x, y, z, w] = qnorm(q);
  if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const s = Math.hypot(x, y, z);
  if (s < 1e-9) return [0, 0, 0, 1];
  const half = Math.atan2(s, w) * k;
  const f = Math.sin(half) / s;
  return [x * f, y * f, z * f, Math.cos(half)];
}
function qslerp(a, b, t) {
  const bb = qdot(a, b) < 0 ? b.map(x => -x) : b;
  return qnorm(qmul(a, qpow(qmul(qconj(a), bb), t)));
}
/** Mateix hemisferi que `ref` (three.js interpola pel camí curt igualment; així les dades queden netes). */
const qalign = (q, ref) => (qdot(q, ref) < 0 ? q.map(x => -x) : q);

const dist = (/** @type {Track} */ tr, a, b) => (tr.kind === 'quat' ? qangle(a, b) : Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));

/** Valor d'una pista a l'instant t (interpolació LINEAR, com three.js; fora del rang, el valor de la vora). */
export function sampleTrack(/** @type {Track} */ tr, /** @type {number} */ t) {
  const T = tr.times, k = n(tr);
  if (k === 1 || t <= T[0]) return get(tr, 0);
  if (t >= T[k - 1]) return get(tr, k - 1);
  let lo = 0, hi = k - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
  const u = (t - T[lo]) / (T[hi] - T[lo] || 1);
  const a = get(tr, lo), b = get(tr, hi);
  return tr.kind === 'quat' ? qslerp(a, b, u) : a.map((x, i) => x + (b[i] - x) * u);
}

/** Pista que es mou (més d'una clau i algun canvi). */
function animated(/** @type {Track} */ tr) {
  if (n(tr) < 2) return false;
  const a = get(tr, 0);
  for (let i = 1; i < n(tr); i++) if (dist(tr, a, get(tr, i)) > (tr.kind === 'quat' ? 1e-3 : 1e-6)) return true;
  return false;
}
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

/** Velocitat típica d'una pista (p95 de les velocitats entre claus, unitats/s). */
function typicalRate(/** @type {Track} */ tr) {
  const r = [];
  for (let i = 1; i < n(tr); i++) {
    const dt = tr.times[i] - tr.times[i - 1];
    if (dt > EPS_T) r.push(dist(tr, get(tr, i - 1), get(tr, i)) / dt);
  }
  return pct(r, 0.95);
}

/**
 * Període del bucle. Amb el de BG3 (`known`), aquest. Si no: si totes les pistes ja tanquen, l'última
 * clau; si la diferència entre l'última i la primera clau és com un pas normal (falta el tram de
 * tancament), l'última clau + l'interval típic; si és més gran (el clip no tanca), l'última clau.
 * @param {Track[]} tracks @param {number | null | undefined} known
 * @returns {{ period: number, inferred: boolean }}
 */
export function loopPeriod(tracks, known) {
  const tEnd = Math.max(0, ...tracks.map(tr => tr.times[n(tr) - 1] ?? 0));
  if (known && known > 0) return { period: Math.max(known, tEnd), inferred: false };
  const anim = tracks.filter(animated);
  const ratios = [];
  let dense = null;
  for (const tr of anim) {
    if (!dense || n(tr) > n(dense)) dense = tr;
    if (tr.kind !== 'quat') continue;
    const gap = dist(tr, get(tr, 0), get(tr, n(tr) - 1));
    if (gap < CLOSED_DEG) continue;
    const steps = [];
    for (let i = 1; i < n(tr); i++) steps.push(dist(tr, get(tr, i - 1), get(tr, i)));
    const s = median(steps.filter(x => x > 1e-4));
    if (s > 0) ratios.push(gap / s);
  }
  if (!ratios.length || !dense) return { period: tEnd, inferred: true };
  if (median(ratios) > 1.75) return { period: tEnd, inferred: true };
  const dts = [];
  for (let i = 1; i < n(dense); i++) dts.push(dense.times[i] - dense.times[i - 1]);
  return { period: tEnd + median(dts), inferred: true };
}

/**
 * Tanca el bucle d'un clip. Retorna pistes noves (no toca les d'entrada) i què s'ha fet.
 * @param {Track[]} tracks @param {{ period?: number | null }} [opts]
 * @returns {{ tracks: Track[], period: number, inferred: boolean, mode: 'tancat' | 'clau' | 'deriva', fixed: string[] }}
 */
export function closeLoop(tracks, opts = {}) {
  const { period: P, inferred } = loopPeriod(tracks, opts.period);
  const out = [];
  const fixed = [];
  let appended = 0, drifted = 0;
  for (const tr of tracks) {
    const k = n(tr);
    const tl = tr.times[k - 1];
    const first = get(tr, 0), last = get(tr, k - 1);
    const w = P - tl;
    if (!animated(tr) || tr.times[0] > EPS_T) {
      // Constant (o sense clau a 0, que build_anims no fa): n'hi ha prou que arribi al període.
      if (k >= 1 && w > EPS_T && animated(tr)) { out.push(append(tr, P, first)); appended++; }
      else out.push(tr);
      continue;
    }
    const gap = dist(tr, first, last);
    const closedEps = tr.kind === 'quat' ? CLOSED_DEG : CLOSED_POS;
    // On hauria de ser l'última clau perquè el tram de tancament (w) vagi a la velocitat del començament.
    let target = first;
    if (w > EPS_T && k > 1) {
      const dt1 = tr.times[1] - tr.times[0] || w;
      const second = get(tr, 1);
      target = tr.kind === 'quat'
        ? qnorm(qmul(first, qpow(qmul(qconj(first), qalign(second, first)), -w / dt1)))
        : first.map((x, i) => x - (second[i] - x) * (w / dt1));
    }
    let needDrift;
    if (w <= EPS_T) needDrift = gap > closedEps;
    else {
      const rate = typicalRate(tr);
      const floor = tr.kind === 'quat' ? 20 : 0.02;
      needDrift = gap / w > 2.5 * rate + floor;
    }
    let cur = tr;
    if (needDrift && tl > EPS_T) {
      const vals = Float32Array.from(tr.values);
      if (tr.kind === 'quat') {
        const d = qmul(qconj(last), qalign(target, last));
        let prev = null;
        for (let i = 0; i < k; i++) {
          let q = qnorm(qmul(get(tr, i), qpow(d, tr.times[i] / tl)));
          if (prev) q = qalign(q, prev);
          prev = q;
          for (let j = 0; j < 4; j++) vals[i * 4 + j] = q[j];
        }
      } else {
        for (let i = 0; i < k; i++) {
          const f = tr.times[i] / tl;
          for (let j = 0; j < 3; j++) vals[i * 3 + j] += (target[j] - last[j]) * f;
        }
      }
      cur = { ...tr, values: vals };
      drifted++;
      fixed.push(tr.name);
    }
    if (w > EPS_T) {
      cur = append(cur, P, first);
      appended++;
      if (!needDrift && gap > closedEps) fixed.push(tr.name);
    }
    out.push(cur);
  }
  const mode = drifted ? 'deriva' : appended ? 'clau' : 'tancat';
  return { tracks: mode === 'tancat' ? tracks : out, period: P, inferred, mode, fixed };
}

/** Pista amb una clau més al final (valor del començament, al mateix hemisferi que l'anterior). */
function append(/** @type {Track} */ tr, /** @type {number} */ t, /** @type {number[]} */ v) {
  const k = n(tr), S = stride(tr);
  const times = new Float32Array(k + 1); times.set(Array.from(tr.times)); times[k] = t;
  const vals = new Float32Array((k + 1) * S); vals.set(Array.from(tr.values));
  const vv = tr.kind === 'quat' ? qalign(v, get(tr, k - 1)) : v;
  for (let j = 0; j < S; j++) vals[k * S + j] = vv[j];
  return { ...tr, times, values: vals };
}

/**
 * Comprovació de la costura tal com la reprodueix three.js (LoopRepeat amb durada = última clau): el
 * salt entre la posa del final i la del començament, comparat amb el que el clip es mou en un fotograma.
 * `seamRate`/`typRate`: velocitat a la costura (de P − h a h) i típica (p95), en unitats/s.
 * @param {Track[]} tracks
 * @returns {{ ok: boolean, duration: number, worst: { name: string, seamRate: number, typRate: number, ratio: number, jump: number, limit: number } | null, bad: string[] }}
 */
export function seamReport(tracks) {
  const P = Math.max(0, ...tracks.map(tr => tr.times[n(tr) - 1] ?? 0));
  const h = Math.min(1 / 60, P / 20);
  let worst = null;
  const bad = [];
  if (!(P > 0)) return { ok: true, duration: P, worst, bad };
  for (const tr of tracks) {
    if (!animated(tr)) continue;
    // Velocitats a pas h al llarg del cicle (sense la costura) i a la costura.
    const r = [];
    let prev = sampleTrack(tr, 0);
    for (let t = h; t <= P - h + 1e-9; t += h) { const v = sampleTrack(tr, t); r.push(dist(tr, prev, v) / h); prev = v; }
    const typ = pct(r, 0.95);
    const seam = dist(tr, sampleTrack(tr, P - h), sampleTrack(tr, h)) / (2 * h);
    const ratio = seam / (typ || 1e-9);
    // El salt de la volta (three.js passa de la posa de P a la de 0 en un sol fotograma) no s'ha de
    // notar: com a molt el que el clip es mou en un fotograma de 60 Hz (× 1,5), o 0,5° / 2 mm.
    const jump = dist(tr, sampleTrack(tr, P), sampleTrack(tr, 0));
    const limit = Math.max(1.5 * typ / 60, tr.kind === 'quat' ? 0.5 : 0.002);
    if (jump > limit) bad.push(tr.name);
    const score = jump / limit;
    if (!worst || score > worst._s) worst = { name: tr.name, seamRate: +seam.toFixed(2), typRate: +typ.toFixed(2), ratio: +ratio.toFixed(2), jump: +jump.toFixed(tr.kind === 'quat' ? 2 : 4), limit: +limit.toFixed(tr.kind === 'quat' ? 2 : 4), _s: score };
  }
  if (worst) delete worst._s;
  return { ok: bad.length === 0, duration: P, worst, bad };
}
