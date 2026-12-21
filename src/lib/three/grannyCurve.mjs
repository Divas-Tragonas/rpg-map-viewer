/**
 * Corbes de Granny (GR2 de BG3) avaluades de debò. Pur, sense three.js: el fa servir el pipeline
 * (tools/divas3d/build_anims.mjs) amb node; tests a src/lib/__tests__/grannyCurve.test.ts.
 *
 * Al GR2, cada pista animada és una B-spline (gairebé sempre de grau 2) amb pocs punts de control:
 * a l'idle del llop, un cada ~0,33 s. L'export a glTF de LSLib escriu els PUNTS DE CONTROL com si fossin
 * claus. Unint-los amb rectes surt un moviment poligonal: la velocitat salta a cada clau, l'amplitud
 * és un 20–30 % més gran i la fase va avançada. Diagnosi: WORK/evidence/idle-diagnosi/INFORME.md.
 *
 * Convenció de Granny: `knots[i]` va amb `controls[i]` (tants knots com controls). El tram
 * [knots[k-1], knots[k]) fa servir els controls k-grau … k i els knots k-grau … k+grau-1. Fora de rang
 * es repeteix el knot i el control de l'extrem (corba pinçada: comença al primer control i acaba
 * a l'últim). Grau 0: graó.
 *
 * Quaternions [x, y, z, w]: s'alineen els signes dels controls (cada un al mateix hemisferi que
 * l'anterior), es combinen per components i es normalitza el resultat.
 */

/** @param {ArrayLike<number>} a @param {number} t primer índex amb a[i] > t */
function upper(a, t) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] > t) hi = m; else lo = m + 1; }
  return lo;
}

/**
 * Controls amb el signe dels quaternions alineat (còpia).
 * @param {ArrayLike<number>} controls valors plans, 4 per control
 */
export function alignQuats(controls) {
  const out = Float64Array.from(controls);
  for (let i = 4; i < out.length; i += 4) {
    const d = out[i] * out[i - 4] + out[i + 1] * out[i - 3] + out[i + 2] * out[i - 2] + out[i + 3] * out[i - 1];
    if (d < 0) for (let j = 0; j < 4; j++) out[i + j] = -out[i + j];
  }
  return out;
}

/**
 * Valor de la corba a l'instant t (sense normalitzar).
 * @param {{ knots: ArrayLike<number>, controls: ArrayLike<number>, dim: number, degree: number }} c
 * @param {number} t
 * @returns {number[]}
 */
export function evalCurve(c, t) {
  const { knots, controls, dim } = c;
  const n = knots.length;
  const P = (/** @type {number} */ i) => { const k = Math.min(Math.max(i, 0), n - 1) * dim; return Array.prototype.slice.call(controls, k, k + dim); };
  if (n <= 1) return P(0);
  if (c.degree <= 0) return P(Math.max(0, upper(knots, t) - 1));
  if (t >= knots[n - 1]) return P(n - 1);
  if (t < knots[0]) t = knots[0];
  const p = c.degree;
  const m = upper(knots, t); // tram [knots[m-1], knots[m])
  const U = (/** @type {number} */ j) => knots[Math.min(Math.max(j - 1, 0), n - 1)];
  /** @type {number[][]} */
  const d = [];
  for (let j = m - p; j <= m; j++) d[j - (m - p)] = P(j);
  for (let r = 1; r <= p; r++) {
    for (let j = m; j >= m - p + r; j--) {
      const den = U(j + p - r + 1) - U(j);
      const al = den <= 1e-9 ? 0 : (t - U(j)) / den;
      const a = d[j - 1 - (m - p)], b = d[j - (m - p)];
      for (let k = 0; k < dim; k++) b[k] = (1 - al) * a[k] + al * b[k];
    }
  }
  return d[p];
}

/**
 * Mostreja la corba de 0 a `duration` (inclosos) a `hz` (per defecte 60): claus uniformes i denses
 * que three.js pot interpolar en LINEAR sense que es noti.
 * @param {{ knots: ArrayLike<number>, controls: ArrayLike<number>, kind: 'quat' | 'vec', degree: number }} c
 * @param {number} duration
 * @param {number} [hz]
 * @returns {{ times: Float32Array, values: Float32Array }}
 */
export function sampleCurve(c, duration, hz = 60) {
  const dim = c.kind === 'quat' ? 4 : 3;
  const controls = c.kind === 'quat' ? alignQuats(c.controls) : c.controls;
  const N = Math.max(1, Math.ceil(duration * hz - 1e-6));
  const times = new Float32Array(N + 1);
  const values = new Float32Array((N + 1) * dim);
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const t = (i * duration) / N;
    times[i] = t;
    let v = evalCurve({ knots: c.knots, controls, dim, degree: c.degree }, t);
    if (dim === 4) {
      const l = Math.hypot(v[0], v[1], v[2], v[3]) || 1;
      v = v.map(x => x / l);
      if (prev && v[0] * prev[0] + v[1] * prev[1] + v[2] * prev[2] + v[3] * prev[3] < 0) v = v.map(x => -x);
      prev = v;
    }
    for (let k = 0; k < dim; k++) values[i * dim + k] = v[k];
  }
  return { times, values };
}

/**
 * Punts de control d'una pista a partir de les claus que va escriure LSLib (`times`/`values`, ja
 * passades pel conform de Divine) i dels del GR2 (`gr2`: knots i controls). LSLib escriu un control per
 * clau, en ordre, però:
 *   - de dos knots al mateix instant (sovint a t = 0) en desa només un (l'últim);
 *   - ajunta les claus de rotació i de posició d'un os en una sola llista de temps: un knot de posició
 *     pot sortir uns mil·lisegons desplaçat (0,0669 → 0,0687 s; fins a ~7 ms), al de la rotació més propera.
 * S'aparellen per ordre (tolerància `tol` en el temps) i es tornen els knots del GR2. Un control que
 * LSLib no va desar es recupera del GR2 aplicant-hi la mateixa transformació que el conform ha fet a la
 * clau més propera (per als quaternions, la rotació de diferència; per als vectors, el desplaçament).
 * Sense el GR2 o si no s'aparellen, les claus tal qual (`matched: false`).
 * @param {ArrayLike<number>} times @param {ArrayLike<number>} values @param {'quat' | 'vec'} kind
 * @param {{ knots: ArrayLike<number>, controls: ArrayLike<number> } | null | undefined} gr2
 * @param {number} [tol]
 * @returns {{ knots: number[], controls: number[], restored: number, matched: boolean }}
 */
export function controlsFromKeys(times, values, kind, gr2, tol = 0.015) {
  const dim = kind === 'quat' ? 4 : 3;
  const keys = Array.from(times);
  const vals = Array.from(values);
  const asIs = { knots: keys, controls: vals, restored: 0, matched: false };
  if (!gr2 || gr2.knots.length < keys.length) return asIs;
  const K = Array.from(gr2.knots), C = Array.from(gr2.controls);
  if (C.length !== K.length * dim) return asIs;
  // aparellament en ordre: keyOf[i] = clau del glTF del control i (o -1 si LSLib no el va desar)
  const keyOf = new Array(K.length).fill(-1);
  let j = 0;
  for (let i = 0; i < K.length; i++) {
    if (i + 1 < K.length && K[i + 1] - K[i] < 1e-4) continue; // repetit: LSLib es queda l'últim
    if (j < keys.length && Math.abs(K[i] - keys[j]) <= tol) { keyOf[i] = j++; continue; }
    if (j < keys.length && keys[j] < K[i] - tol) return asIs; // una clau que no és de cap knot
  }
  if (j !== keys.length || keyOf.every(k => k < 0)) return asIs;
  const knots = [], controls = [];
  let restored = 0;
  for (let i = 0; i < K.length; i++) {
    knots.push(K[i]);
    if (keyOf[i] >= 0) { for (let k = 0; k < dim; k++) controls.push(vals[keyOf[i] * dim + k]); continue; }
    let best = -1;
    for (let d = 1; d < K.length && best < 0; d++) {
      if (i + d < K.length && keyOf[i + d] >= 0) best = i + d;
      else if (i - d >= 0 && keyOf[i - d] >= 0) best = i - d;
    }
    const g = C.slice(i * dim, i * dim + dim);
    const src = C.slice(best * dim, best * dim + dim), dst = vals.slice(keyOf[best] * dim, keyOf[best] * dim + dim);
    if (kind === 'quat') controls.push(...qmul(qmul(dst, qconj(src)), g)); // dst = delta · src
    else controls.push(...g.map((x, k) => x + dst[k] - src[k]));
    restored++;
  }
  return { knots, controls, restored, matched: true };
}

const qconj = (/** @type {number[]} */ q) => [-q[0], -q[1], -q[2], q[3]];
function qmul(/** @type {number[]} */ a, /** @type {number[]} */ b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
