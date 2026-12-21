// Matemàtica mínima per verificar models sense navegador: matrius 4×4 (columnes, com glTF), mostreig
// d'animacions glTF i pell per CPU (la mateixa fórmula que three.js: v' = Σ w · (món_os · IBM) · v).
// Sense dependències: només fa servir els objectes de @gltf-transform/core.

export const I4 = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

export function compose(t, q, s) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float64Array([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}

export function apply(m, x, y, z) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/** Mostra un canal (LINEAR o STEP; CUBICSPLINE es llegeix només pels valors) al temps t. */
export function sampleChannel(sampler, t) {
  const inp = floats(sampler.getInput()), out = floats(sampler.getOutput());
  const n = inp.length, size = out.length / n, cubic = sampler.getInterpolation() === 'CUBICSPLINE';
  const stride = cubic ? size / 3 : size, off = cubic ? stride : 0, el = cubic ? size : size;
  const at = (i) => Array.from(out.slice(i * el + off, i * el + off + stride));
  if (t <= inp[0]) return at(0);
  if (t >= inp[n - 1]) return at(n - 1);
  let i = 1;
  while (inp[i] < t) i++;
  if (sampler.getInterpolation() === 'STEP') return at(i - 1);
  const a = at(i - 1), b = at(i), u = (t - inp[i - 1]) / (inp[i] - inp[i - 1]);
  if (stride === 4) {   // quaternió: nlerp pel camí curt (prou precís entre claus a 30-60 Hz)
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const sg = d < 0 ? -1 : 1;
    const q = a.map((v, k) => v * (1 - u) + sg * b[k] * u);
    const l = Math.hypot(...q) || 1;
    return q.map(v => v / l);
  }
  return a.map((v, k) => v * (1 - u) + b[k] * u);
}

export function clipDuration(anim) {
  let d = 0;
  for (const ch of anim.listChannels()) {
    const inp = ch.getSampler().getInput().getArray();
    d = Math.max(d, inp[inp.length - 1]);
  }
  return d;
}

/**
 * Posa: nom de node → {t, r, s}. Sense anim, la de repòs del document. Amb anim (pot ser d'un altre
 * document: es lliga per nom de node, com fa l'app), es mostreja al temps t.
 */
export function poseAt(doc, anim, t) {
  const pose = new Map();
  for (const n of doc.getRoot().listNodes()) pose.set(n.getName(), { t: n.getTranslation(), r: n.getRotation(), s: n.getScale() });
  if (anim) {
    for (const ch of anim.listChannels()) {
      const name = ch.getTargetNode()?.getName();
      const p = pose.get(name);
      if (!p) continue;
      const v = sampleChannel(ch.getSampler(), t);
      const path = ch.getTargetPath();
      if (path === 'translation') p.t = v; else if (path === 'rotation') p.r = v; else if (path === 'scale') p.s = v;
    }
  }
  return pose;
}

/** Matrius de món de tots els nodes per a una posa. */
export function worldMatrices(doc, pose) {
  const world = new Map();
  const visit = (node, parent) => {
    const p = pose.get(node.getName()) ?? { t: node.getTranslation(), r: node.getRotation(), s: node.getScale() };
    const m = mul(parent, compose(p.t, p.r, p.s));
    world.set(node, m);
    for (const c of node.listChildren()) visit(c, m);
  };
  for (const scene of doc.getRoot().listScenes()) for (const n of scene.listChildren()) visit(n, I4());
  return world;
}

/**
 * Valors reals d'un accessor (Float32Array). Els GLB optimitzats (gltf_post.mjs: meshopt + quantització) guarden
 * posicions, pesos i colors com a enters normalitzats: sense desfer-ho, les alçades sortien de milions de metres.
 */
export function floats(acc) {
  const a = acc.getArray();
  if (a instanceof Float32Array) return a;
  if (!acc.getNormalized()) return Float32Array.from(a);
  const div = a instanceof Int8Array ? 127 : a instanceof Uint8Array ? 255 : a instanceof Int16Array ? 32767 : a instanceof Uint16Array ? 65535 : 1;
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.max(-1, a[i] / div);
  return out;
}

/** Primitives amb pell: [{node, mesh, prim, skin}] (una per primitiva). */
export function skinnedPrims(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) out.push({ node, mesh, prim, skin: node.getSkin() });
  }
  return out;
}

/** Posicions deformades d'una primitiva (Float32Array xyz) amb les matrius de món donades. */
export function skinPositions(item, world) {
  const pos = floats(item.prim.getAttribute('POSITION'));
  const n = pos.length / 3;
  const out = new Float32Array(pos.length);
  if (!item.skin) {
    const m = world.get(item.node);
    for (let i = 0; i < n; i++) out.set(apply(m, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), i * 3);
    return out;
  }
  const joints = item.skin.listJoints();
  const ibm = item.skin.getInverseBindMatrices()?.getArray();
  const jm = joints.map((j, k) => mul(world.get(j), ibm ? Float64Array.from(ibm.slice(k * 16, k * 16 + 16)) : I4()));
  const J = item.prim.getAttribute('JOINTS_0').getArray(), W = floats(item.prim.getAttribute('WEIGHTS_0'));
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[i * 4 + k];
      if (!w) continue;
      const p = apply(jm[J[i * 4 + k]], pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      x += w * p[0]; y += w * p[1]; z += w * p[2];
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}

/** Arestes úniques dels triangles (fins a `max`, mostrejades de manera uniforme). */
export function edges(prim, max = 30000) {
  const idx = prim.getIndices()?.getArray();
  const n = prim.getAttribute('POSITION').getCount();
  const tri = idx ?? Uint32Array.from({ length: n }, (_, i) => i);
  const set = new Set();
  const step = Math.max(1, Math.floor(tri.length / 3 / max));
  for (let f = 0; f < tri.length / 3; f += step) {
    const a = tri[f * 3], b = tri[f * 3 + 1], c = tri[f * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) set.add(u < v ? u * 4294967296 + v : v * 4294967296 + u);
  }
  return [...set].map(k => [Math.floor(k / 4294967296), k % 4294967296]);
}
