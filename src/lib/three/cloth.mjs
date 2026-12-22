// Roba simulada (v6.78): solver de posicions (PBD) per a les peces que el joc mou amb NvCloth (faldilles, capes).
// Pur (sense three.js): el fan servir l'app (clothRender.ts) i la verificació del pipeline
// (tools/divas3d/verify/verify_cloth.mjs). Les dades les fa tools/divas3d/build_cloth.mjs (vegeu docs/3d.md).
//
// Unitats: metres i segons, espai del món. `boneWorld` = matrius de món dels ossos de `data.bones` (16 números
// per os, per columnes, com three.js i glTF), al mateix ordre. La posició «animada» d'un punt és la pell lineal
// des del repòs: Σ w · (món_os · repòs_os⁻¹) · p_repòs.
//
// Cada pas (a freqüència fixa, `CLOTH_HZ`):
//  1. objectiu de cada partícula = on la posa l'animació; les enganxades (R = 0) hi van directament;
//  2. inèrcia: les lliures se'n duen (1 − LinearInertia) del moviment del cos (el joc no les deixa enrere del tot);
//  3. velocitat amb gravetat, esmorteïment i molla cap a l'objectiu (AnimDriveSpringForce);
//  4. restriccions (iteracions): arestes cap a la llargada de repòs, dins de [CompressionLimit, StretchLimit];
//     plecs; ancoratges (com a molt la distància de repòs, seguint la malla, fins a la partícula enganxada);
//     càpsules de les cames; radi de moviment al voltant de l'objectiu = R · distància a la cintura.
// La malla visible penja dels triangles de simulació (baricèntriques + alçada sobre la normal interpolada) i es barreja amb
// la pell normal segons la R de cada vèrtex (`clothBlend`, `renderCloth`): a l'app, al shader després de la pell.

export const CLOTH_HZ = 60;
export const GRAVITY = -9.81;
const ITER = 4;
/** Passos sense velocitat per assentar la roba després d'un reinici. */
const SETTLE = 20;

/** Matrius de pell (món_os · repòs⁻¹) de tots els ossos, a `out` (Float64Array nb·16). */
export function skinMatrices(data, boneWorld, out) {
  const nb = data.bones.length;
  for (let b = 0; b < nb; b++) {
    const a = boneWorld, ao = b * 16, r = data.bones[b].restInv;
    for (let c = 0; c < 4; c++) for (let rw = 0; rw < 4; rw++) {
      out[b * 16 + c * 4 + rw] = a[ao + rw] * r[c * 4] + a[ao + 4 + rw] * r[c * 4 + 1] + a[ao + 8 + rw] * r[c * 4 + 2] + a[ao + 12 + rw] * r[c * 4 + 3];
    }
  }
  return out;
}

/** Pell lineal de `n` punts (rest xyz, j/w 4 per punt) amb les matrius `M`: a `out` (xyz). */
export function skinPoints(rest, j, w, M, n, out) {
  for (let i = 0; i < n; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const wt = w[i * 4 + k];
      if (!wt) continue;
      const m = j[i * 4 + k] * 16;
      ox += wt * (M[m] * x + M[m + 4] * y + M[m + 8] * z + M[m + 12]);
      oy += wt * (M[m + 1] * x + M[m + 5] * y + M[m + 9] * z + M[m + 13]);
      oz += wt * (M[m + 2] * x + M[m + 6] * y + M[m + 10] * z + M[m + 14]);
    }
    out[i * 3] = ox; out[i * 3 + 1] = oy; out[i * 3 + 2] = oz;
  }
  return out;
}

/** Passa les llistes del JSON a vectors tipats (un sol cop per fitxer): el solver va ~3 vegades més de pressa. */
export function prepareCloth(data) {
  if (data._typed) return data;
  const F = (a) => Float64Array.from(a), I = (a) => Int32Array.from(a);
  for (const b of data.bones) b.restInv = F(b.restInv);
  for (const p of data.peces) {
    p.particles = { rest: F(p.particles.rest), R: F(p.particles.R), j: I(p.particles.j), w: F(p.particles.w) };
    p.tris = I(p.tris); p.edges = F(p.edges); p.bend = F(p.bend); p.tethers = F(p.tethers);
    const r = p.render;
    p.render = { rest: F(r.rest), j: I(r.j), w: F(r.w), R: F(r.R), tri: I(r.tri), b: F(r.b) };
  }
  data._typed = true;
  return data;
}

/** Estat d'una peça (`data.peces[k]`). */
export function createCloth(data, piece) {
  prepareCloth(data);
  const n = piece.particles.R.length;
  return {
    data, piece, n,
    x: new Float64Array(n * 3), prev: new Float64Array(n * 3),
    s: new Float64Array(n * 3), sPrev: new Float64Array(n * 3),
    inv: Float64Array.from(piece.particles.R, r => (r > 1e-3 ? r : 0)),
    M: new Float64Array(data.bones.length * 16),
    acc: 0, ready: false, resets: 0,
  };
}

function targets(st, boneWorld) {
  skinMatrices(st.data, boneWorld, st.M);
  const p = st.piece.particles;
  st.sPrev.set(st.s);
  skinPoints(p.rest, p.j, p.w, st.M, st.n, st.s);
}

/**
 * Torna a la posa animada (teletransport, canvi brusc de clip, primer fotograma) i hi assenta la roba: la pell de
 * la malla de simulació sola també s'esquinça en algunes poses, i el joc mai no ensenya la roba sense resoldre.
 */
export function resetCloth(st, boneWorld, scale = st.scale ?? 1) {
  targets(st, boneWorld);
  st.sPrev.set(st.s);
  st.x.set(st.s); st.prev.set(st.s);
  for (let k = 0; k < SETTLE; k++) { substep(st, boneWorld, 1 / CLOTH_HZ, scale); st.prev.set(st.x); }
  st.acc = 0; st.ready = true; st.resets++;
}

function project(x, inv, a, b, L, lo, hi, k) {
  const wa = inv[a], wb = inv[b], ws = wa + wb;
  if (!ws) return;
  const dx = x[b * 3] - x[a * 3], dy = x[b * 3 + 1] - x[a * 3 + 1], dz = x[b * 3 + 2] - x[a * 3 + 2];
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-9) return;
  let t = d + (L - d) * k;
  if (t < L * lo) t = L * lo; else if (t > L * hi) t = L * hi;
  const c = (d - t) / (d * ws);
  x[a * 3] += dx * c * wa; x[a * 3 + 1] += dy * c * wa; x[a * 3 + 2] += dz * c * wa;
  x[b * 3] -= dx * c * wb; x[b * 3 + 1] -= dy * c * wb; x[b * 3 + 2] -= dz * c * wb;
}

function capsules(st, boneWorld, scale) {
  const { x, inv, n } = st, caps = st.data.capsules;
  for (const c of caps) {
    const A = c.a * 16, B = c.b * 16;
    const ax = boneWorld[A + 12], ay = boneWorld[A + 13], az = boneWorld[A + 14];
    const bx = boneWorld[B + 12] - ax, by = boneWorld[B + 13] - ay, bz = boneWorld[B + 14] - az;
    const bb = bx * bx + by * by + bz * bz || 1, r = c.r * scale;
    for (let i = 0; i < n; i++) {
      if (!inv[i]) continue;
      const px = x[i * 3] - ax, py = x[i * 3 + 1] - ay, pz = x[i * 3 + 2] - az;
      const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / bb));
      let qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
      let d = Math.sqrt(qx * qx + qy * qy + qz * qz);
      if (d >= r) continue;
      if (d < 1e-6) {
        // just a l'eix: cap a on vol anar l'animació (o +x)
        qx = st.s[i * 3] - ax - bx * t; qy = st.s[i * 3 + 1] - ay - by * t; qz = st.s[i * 3 + 2] - az - bz * t;
        d = Math.sqrt(qx * qx + qy * qy + qz * qz);
        if (d < 1e-6) { qx = 1; qy = 0; qz = 0; d = 1; }
        const f = r / d; x[i * 3] = ax + bx * t + qx * f; x[i * 3 + 1] = ay + by * t + qy * f; x[i * 3 + 2] = az + bz * t + qz * f;
        continue;
      }
      const f = (r - d) / d; x[i * 3] += qx * f; x[i * 3 + 1] += qy * f; x[i * 3 + 2] += qz * f;
    }
  }
}

function substep(st, boneWorld, h, scale) {
  const P = st.piece.params, { x, prev, s, sPrev, inv, n } = st;
  const damp = Math.exp(-P.damping * P.solverHz * h);
  // molla cap a l'animació com a correcció de posició per pas (la de NvCloth es resol dins del solver: amb una molla
  // de velocitat, k = 20 deixaria caure la roba g/k ≈ 0,5 m i la falda es desenganxaria de les cames)
  const carry = 1 - P.inertia, pull = 1 - Math.exp(-P.animSpring * h);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    if (!inv[i]) { x[o] = s[o]; x[o + 1] = s[o + 1]; x[o + 2] = s[o + 2]; prev[o] = x[o]; prev[o + 1] = x[o + 1]; prev[o + 2] = x[o + 2]; continue; }
    for (let c = 0; c < 3; c++) {
      const mv = (s[o + c] - sPrev[o + c]) * carry;
      let v = (x[o + c] - prev[o + c]) / h * damp;
      if (c === 1) v += GRAVITY * scale * h;
      prev[o + c] = x[o + c] + mv;
      x[o + c] = prev[o + c] + v * h;
      x[o + c] += (s[o + c] - x[o + c]) * pull;
    }
  }
  const E = st.piece.edges, B = st.piece.bend, T = st.piece.tethers;
  const lin = Math.min(1, P.linear), bend = Math.min(1, P.bending) * 0.25, lo = P.compression, hi = P.stretch;
  for (let it = 0; it < ITER; it++) {
    for (let i = 0; i < n; i++) {
      const a = T[i * 2];
      if (a < 0 || !inv[i]) continue;
      const L = T[i * 2 + 1] * scale * P.tetherScale;
      const dx = x[i * 3] - s[a * 3], dy = x[i * 3 + 1] - s[a * 3 + 1], dz = x[i * 3 + 2] - s[a * 3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > L && d > 1e-9) { const f = 1 - (1 - L / d) * P.tetherStiffness; x[i * 3] = s[a * 3] + dx * f; x[i * 3 + 1] = s[a * 3 + 1] + dy * f; x[i * 3 + 2] = s[a * 3 + 2] + dz * f; }
    }
    capsules(st, boneWorld, scale);
    // radi de moviment (motion constraint de NvCloth): R · (distància a la cintura per la malla)
    for (let i = 0; i < n; i++) {
      if (!inv[i]) continue;
      const rho = inv[i] * Math.max(T[i * 2 + 1], 0.05) * scale;
      const dx = x[i * 3] - s[i * 3], dy = x[i * 3 + 1] - s[i * 3 + 1], dz = x[i * 3 + 2] - s[i * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > rho * rho) { const f = rho / Math.sqrt(d2); x[i * 3] = s[i * 3] + dx * f; x[i * 3 + 1] = s[i * 3 + 1] + dy * f; x[i * 3 + 2] = s[i * 3 + 2] + dz * f; }
    }
    // arestes i plecs al final: el que surt de la iteració respecta els límits d'estirament
    for (let e = 0; e < B.length; e += 3) project(x, inv, B[e], B[e + 1], B[e + 2] * scale, 0, 1e9, bend);
    for (let e = 0; e < E.length; e += 3) project(x, inv, E[e], E[e + 1], E[e + 2] * scale, lo, hi, lin);
  }
  // la col·lisió té l'última paraula (com a NvCloth): la roba no travessa la cama encara que s'estiri una mica
  capsules(st, boneWorld, scale);
}

/**
 * Avança la simulació `dt` segons (a passos fixos de 1/CLOTH_HZ; com a molt 4 per crida). `teleport` (m): si una
 * partícula enganxada salta més que això en un pas, es torna a la posa (salt del token, canvi brusc de clip).
 * Retorna el nombre de passos fets.
 */
export function stepCloth(st, boneWorld, dt, { scale = 1, teleport = 0.35 } = {}) {
  st.scale = scale;
  if (!st.ready) { resetCloth(st, boneWorld, scale); return 0; }
  st.acc = Math.min(st.acc + dt, 4 / CLOTH_HZ);
  const h = 1 / CLOTH_HZ;
  let steps = 0;
  if (st.acc < h) return 0;
  // l'animació es mostreja un cop per fotograma: es reparteix el moviment de l'objectiu entre els passos
  const old = (st._old ??= new Float64Array(st.s.length)); old.set(st.s);
  targets(st, boneWorld);
  const fresh = (st._fresh ??= new Float64Array(st.s.length)); fresh.set(st.s);
  let jump = 0;
  for (let i = 0; i < st.n; i++) if (!st.inv[i]) { const dx = fresh[i * 3] - old[i * 3], dy = fresh[i * 3 + 1] - old[i * 3 + 1], dz = fresh[i * 3 + 2] - old[i * 3 + 2]; jump = Math.max(jump, dx * dx + dy * dy + dz * dz); }
  if (Math.sqrt(jump) > teleport * scale) { resetCloth(st, boneWorld, scale); return 0; }
  const total = Math.floor(st.acc / h);
  for (let k = 1; k <= total; k++) {
    const u = k / total;
    st.sPrev.set(st.s);
    for (let i = 0; i < st.s.length; i++) st.s[i] = old[i] + (fresh[i] - old[i]) * u;
    if (k === 1) for (let i = 0; i < st.s.length; i++) st.sPrev[i] = old[i];
    substep(st, boneWorld, h, scale);
    st.acc -= h; steps++;
  }
  return steps;
}

/** Normals de vèrtex de les partícules `X` (mitjana de les cares ponderada per l'àrea), a `N`. */
export function particleNormals(T, X, N) {
  N.fill(0);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2];
    const vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    N[a] += nx; N[a + 1] += ny; N[a + 2] += nz; N[b] += nx; N[b + 1] += ny; N[b + 2] += nz; N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.sqrt(N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

/** Punt que penja d'un triangle de partícules (`X`, normals `N`): Σ b·x + h·normalitza(Σ b·n), a `out[o..o+2]`. */
function hang(X, N, a, b, c, ba, bb, bc, h, out, o) {
  let nx = ba * N[a] + bb * N[b] + bc * N[c], ny = ba * N[a + 1] + bb * N[b + 1] + bc * N[c + 1], nz = ba * N[a + 2] + bb * N[b + 2] + bc * N[c + 2];
  const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  out[o] = ba * X[a] + bb * X[b] + bc * X[c] + h * nx;
  out[o + 1] = ba * X[a + 1] + bb * X[b + 1] + bc * X[c + 1] + h * ny;
  out[o + 2] = ba * X[a + 2] + bb * X[b + 2] + bc * X[c + 2] + h * nz;
}

/**
 * Com es barreja cada vèrtex visible amb la pell (estàtic, un cop per peça). Un vèrtex simulat (R > 0) va on el
 * posa el seu triangle de partícules; prop de la cintura (triangle amb partícules poc simulades) conserva el que
 * la pell de la malla visible fa diferent de la de simulació (λ = Σ baricèntrica · (1 − R) de les partícules), perquè
 * no s'obri cap esquerda amb els vèrtexs que van enganxats al cos (R = 0):
 *   final = pell · α + R · (penjat(x) − λ · penjat(objectiu)),   α = 1 − R + R·λ
 * Retorna α (Float32Array n) i desa λ a la peça.
 */
export function clothBlend(data, piece) {
  prepareCloth(data);
  if (piece._alpha) return piece._alpha;
  const r = piece.render, T = piece.tris, n = piece.n, R = piece.particles.R;
  const inv = (k) => (R[k] > 1e-3 ? R[k] : 0);
  const lam = new Float64Array(n), alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = r.tri[i] * 3;
    let l = r.b[i * 4] * (1 - inv(T[t])) + r.b[i * 4 + 1] * (1 - inv(T[t + 1])) + r.b[i * 4 + 2] * (1 - inv(T[t + 2]));
    l = l < 0 ? 0 : l > 1 ? 1 : l;
    lam[i] = l;
    alpha[i] = r.R[i] > 0 ? 1 - r.R[i] + r.R[i] * l : 1;
  }
  piece._lambda = lam; piece._alpha = alpha;
  return alpha;
}

/**
 * Part de la roba de cada vèrtex visible: R · (m·penjat(x) − λ · m·penjat(objectiu)), a `out` (xyz). `m` (16, per
 * columnes; opcional) passa del món a l'espai on s'aplica (l'local de la malla, a l'app). El vèrtex final és
 * pell · α + out (`clothBlend`).
 */
export function renderCloth(st, out, m = null) {
  const piece = st.piece, r = piece.render, n = piece.n, x = st.x, s = st.s, T = piece.tris;
  clothBlend(st.data, piece);
  const lam = piece._lambda;
  const tmp = st._tmp ??= new Float64Array(6);
  const NX = particleNormals(T, x, st._nx ??= new Float64Array(x.length)), NS = particleNormals(T, s, st._ns ??= new Float64Array(x.length));
  const sc = st.scale ?? 1;
  for (let i = 0; i < n; i++) {
    const R = r.R[i], o = i * 3;
    if (!(R > 0)) { out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; continue; }
    const t = r.tri[i] * 3, ia = T[t] * 3, ib = T[t + 1] * 3, ic = T[t + 2] * 3;
    const ba = r.b[i * 4], bb = r.b[i * 4 + 1], bc = r.b[i * 4 + 2], h = r.b[i * 4 + 3] * sc, l = lam[i];
    hang(x, NX, ia, ib, ic, ba, bb, bc, h, tmp, 0);
    if (l > 0) hang(s, NS, ia, ib, ic, ba, bb, bc, h, tmp, 3); else { tmp[3] = 0; tmp[4] = 0; tmp[5] = 0; }
    let px = tmp[0] - l * tmp[3], py = tmp[1] - l * tmp[4], pz = tmp[2] - l * tmp[5];
    if (m) {
      const wsum = 1 - l;   // els punts es combinen amb pesos que sumen 1 − λ: la translació va amb aquest pes
      const qx = m[0] * px + m[4] * py + m[8] * pz + m[12] * wsum;
      const qy = m[1] * px + m[5] * py + m[9] * pz + m[13] * wsum;
      const qz = m[2] * px + m[6] * py + m[10] * pz + m[14] * wsum;
      px = qx; py = qy; pz = qz;
    }
    out[o] = R * px; out[o + 1] = R * py; out[o + 2] = R * pz;
  }
  return out;
}
