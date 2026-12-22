// Roba simulada (v6.78): dades per simular a l'app les peces que el joc mou amb NvCloth (faldilles, capes…).
//   node build_cloth.mjs <modelId> [--hi models/<id>.<hash>.hi.glb]   (build_model.py el crida; sense --hi, el GLB del full)
// Escriu assets3d/models/<id>.<hash del GLB hi>.cloth.json (el catàleg el posa a `roba`).
//
// D'on surt cada cosa (vegeu docs/3d.md «Simulació de roba»):
//  - Partícules: la malla de simulació de la peça (`ClothProxyMapping.MapKey`, p. ex. *_Skirt_Cloth_Mesh) del GLB de
//    Divine, soldada per posició. Quantitat de simulació = R del color de vèrtex (0 = va enganxada al cos).
//    Pell (ossos i pesos) de la mateixa malla: on aniria la partícula si no hi hagués simulació.
//  - Restriccions: arestes i plecs (vèrtexs oposats de dos triangles veïns) amb la llargada de repòs; ancoratges
//    (tethers de NvCloth): cada partícula lliure, a la partícula enganxada més propera seguint la malla.
//  - Malla visible: cada vèrtex del GLB final penja del triangle de simulació més proper (baricèntriques + alçada
//    sobre la normal). El `ClosestVertices` del joc no es pot fer servir: els seus índexs no casen amb cap ordre
//    de vèrtexs que puguem llegir (GR2, DAE ni GLB), vegeu docs/3d.md.
//  - Paràmetres: `ClothParams` del joc (molla cap a l'animació, límits d'estirament i compressió, esmorteïment…).
//  - Col·lisió: càpsules de les cames (Hip→Knee→Ankle), amb el radi mesurat a la malla del cos.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import crypto from 'node:crypto';
import { poseAt, worldMatrices, skinnedPrims, skinPositions, floats, mul } from './verify/skin.mjs';

const WORK = process.env.DIVAS_WORK ?? 'D:/GAMES/DIVASRPG3D';
const ASSETS = path.join(WORK, 'assets3d');

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const at = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];

export function invert(m) {
  const inv = new Float64Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}

/** Punt més proper d'un triangle (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTri(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])];
  }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

/** Baricèntriques (sense retallar) de la projecció de p al pla del triangle, i alçada sobre la normal. */
export function baryH(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), n0 = cross(ab, ac), nl = len(n0) || 1;
  const n = [n0[0] / nl, n0[1] / nl, n0[2] / nl];
  const ap = sub(p, a), h = dot(ap, n);
  const q = [ap[0] - h * n[0], ap[1] - h * n[1], ap[2] - h * n[2]];
  const d00 = dot(ab, ab), d01 = dot(ab, ac), d11 = dot(ac, ac), d20 = dot(q, ab), d21 = dot(q, ac);
  const den = d00 * d11 - d01 * d01 || 1;
  const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
  return [1 - v - w, v, w, h];
}

/** Normals de vèrtex (mitjana de les cares, ponderada per l'àrea) d'una malla de partícules. */
export function vertexNormals(tris, X) {
  const N = new Float64Array(X.length);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const n = cross(sub(at(X, b), at(X, a)), sub(at(X, c), at(X, a)));
    for (const v of [a, b, c]) { N[v * 3] += n[0]; N[v * 3 + 1] += n[1]; N[v * 3 + 2] += n[2]; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

/**
 * Com penja un punt d'un triangle amb normals de vèrtex (com el skinning de roba de NvCloth/APEX): p = Σ bᵢ·xᵢ +
 * h·normalitza(Σ bᵢ·nᵢ). Amb la normal interpolada, dos vèrtexs veïns que pengen de triangles diferents es
 * mouen igual on els triangles es pleguen. Retorna [b0, b1, b2, h, error de reconstrucció en repòs].
 */
export function hangOf(p, A, B, C, nA, nB, nC) {
  let [u, v, w] = baryH(p, A, B, C);
  let h = 0;
  for (let it = 0; it < 4; it++) {
    const n0 = [0, 1, 2].map(k => u * nA[k] + v * nB[k] + w * nC[k]), nl = len(n0) || 1, n = n0.map(x => x / nl);
    const nf0 = cross(sub(B, A), sub(C, A)), nfl = len(nf0) || 1, nf = nf0.map(x => x / nfl);
    const dn = dot(n, nf);
    h = Math.abs(dn) > 0.2 ? dot(sub(p, A), nf) / dn : dot(sub(p, A), nf);
    const q = [p[0] - h * n[0], p[1] - h * n[1], p[2] - h * n[2]];
    [u, v, w] = baryH(q, A, B, C);
  }
  const n0 = [0, 1, 2].map(k => u * nA[k] + v * nB[k] + w * nC[k]), nl = len(n0) || 1;
  const r = [0, 1, 2].map(k => u * A[k] + v * B[k] + w * C[k] + h * n0[k] / nl);
  return [u, v, w, h, len(sub(r, p))];
}

/** Solda vèrtexs per posició: {map: vèrtex → partícula, first: partícula → primer vèrtex}. */
export function weld(P, eps = 1e-5) {
  const key = (i) => [0, 1, 2].map(k => Math.round(P[i * 3 + k] / eps)).join(',');
  const seen = new Map(), map = new Int32Array(P.length / 3), first = [];
  for (let i = 0; i < P.length / 3; i++) {
    const k = key(i);
    if (!seen.has(k)) { seen.set(k, first.length); first.push(i); }
    map[i] = seen.get(k);
  }
  return { map, first };
}

/** Arestes, plecs i distàncies seguint la malla (Dijkstra) fins a les partícules enganxades. */
export function topology(tris, rest, pinned) {
  const n = rest.length / 3, E = new Map(), opp = new Map();
  const ek = (a, b) => a < b ? a * 65536 + b : b * 65536 + a;
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
      if (a === b) continue;
      const key = ek(a, b);
      E.set(key, [Math.min(a, b), Math.max(a, b)]);
      if (!opp.has(key)) opp.set(key, []);
      opp.get(key).push(c);
    }
  }
  const dist = (a, b) => len(sub(at(rest, a), at(rest, b)));
  const edges = [...E.values()].map(([a, b]) => [a, b, dist(a, b)]);
  const bend = [];
  for (const [key, cs] of opp) if (cs.length === 2 && cs[0] !== cs[1] && !E.has(ek(cs[0], cs[1]))) bend.push([cs[0], cs[1], dist(cs[0], cs[1])]);
  // ancoratges: Dijkstra multi-origen des de les enganxades
  const adj = Array.from({ length: n }, () => []);
  for (const [a, b, l] of edges) { adj[a].push([b, l]); adj[b].push([a, l]); }
  const best = new Float64Array(n).fill(Infinity), src = new Int32Array(n).fill(-1);
  const q = [];
  for (let i = 0; i < n; i++) if (pinned[i]) { best[i] = 0; src[i] = i; q.push(i); }
  while (q.length) {
    let bi = 0;
    for (let k = 1; k < q.length; k++) if (best[q[k]] < best[q[bi]]) bi = k;
    const u = q.splice(bi, 1)[0];
    for (const [v, l] of adj[u]) if (best[u] + l < best[v] - 1e-12) { best[v] = best[u] + l; src[v] = src[u]; q.push(v); }
  }
  const tethers = [];
  for (let i = 0; i < n; i++) tethers.push(pinned[i] || src[i] < 0 ? [-1, 0] : [src[i], best[i]]);
  return { edges, bend, tethers };
}

function segDist(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return len(sub(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]));
}

const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function main(mid, hiRel = null) {
  await MeshoptDecoder.ready;
  const planPath = [path.join(WORK, 'build', 'plans', `${mid}.tex.json`), path.join(WORK, 'build', 'plans', `${mid}.json`)].find(f => fs.existsSync(f));
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf-8'));
  // el GLB hi: el que diu build_model (--hi, encara no és al full) o el del full de models
  const row = JSON.parse(fs.readFileSync(path.join(WORK, 'sheets', 'models.json'), 'utf-8')).find(r => r.id === mid);
  const hi = hiRel ?? row?.glb_hi;
  if (!hi) throw new Error(`${mid}: no té GLB hi al full de models`);
  const hiPath = path.join(ASSETS, hi);
  const outPath = hiPath.replace(/\.hi\.glb$/, '.cloth.json');
  for (const old of fs.readdirSync(path.dirname(hiPath))) if (old.startsWith(mid + '.') && old.endsWith('.cloth.json')) fs.rmSync(path.join(path.dirname(hiPath), old));
  const clothParts = plan.parts.filter(p => p.cloth);
  if (!clothParts.length) { console.log(`${mid}: cap peça amb roba simulada`); return null; }

  const fin = await io().read(hiPath);
  const fw = worldMatrices(fin, poseAt(fin, null, 0));
  const finPrims = skinnedPrims(fin);
  const boneNode = new Map(fin.getRoot().listNodes().map(n => [n.getName(), n]));
  const bones = [], boneIx = new Map();
  const bone = (name) => {
    if (!boneIx.has(name)) {
      const node = boneNode.get(name);
      if (!node) throw new Error(`os ${name} no és al GLB final`);
      boneIx.set(name, bones.length);
      bones.push({ name, restInv: Array.from(invert(fw.get(node))).map(x => +x.toPrecision(7)) });
    }
    return boneIx.get(name);
  };
  const skinOf = (item, i, J, W, names) => {
    const js = [], ws = [];
    for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]; if (w > 1e-4) { js.push(bone(names[J[i * 4 + k]])); ws.push(w); } }
    const s = ws.reduce((a, b) => a + b, 0) || 1;
    while (js.length < 4) { js.push(0); ws.push(0); }
    return [js, ws.map(w => r4(w / s))];
  };

  const peces = [];
  for (const part of clothParts) {
    const c = part.cloth;
    const glb = path.join(WORK, 'build', 'models', mid, path.basename(part.gr2).replace(/\.GR2$/i, '.glb'));
    const src = await io().read(glb);
    const sw = worldMatrices(src, poseAt(src, null, 0));
    const sp = skinnedPrims(src);
    for (const proxyKey of c.proxies) {
      const proxyName = proxyKey.split('.')[1];
      const map = c.mapping.find(m => m.proxy === proxyKey);
      const renderName = (map?.render ?? c.render[0]).split('.')[1];
      const px = sp.find(x => x.mesh.getName() === proxyName), rd = sp.find(x => x.mesh.getName() === renderName);
      const fr = finPrims.find(x => x.mesh.getName() === renderName);
      if (!px || !rd || !fr) { console.log(`${mid}: falta ${proxyName} / ${renderName}`); continue; }
      // partícules
      const PP = skinPositions(px, sw), PC = floats(px.prim.getAttribute('COLOR_0'));
      const pcs = px.prim.getAttribute('COLOR_0').getElementSize();
      const wd = weld(PP);
      const np = wd.first.length, rest = new Float64Array(np * 3), R = new Float64Array(np);
      for (let i = 0; i < PP.length / 3; i++) { const p = wd.map[i]; rest.set(at(PP, i), p * 3); R[p] = Math.max(R[p], PC[i * pcs]); }
      const pJ = px.prim.getAttribute('JOINTS_0').getArray(), pW = floats(px.prim.getAttribute('WEIGHTS_0'));
      const pNames = px.skin.listJoints().map(j => j.getName());
      const pSkin = wd.first.map(i => skinOf(px, i, pJ, pW, pNames));
      const idx = px.prim.getIndices().getArray();
      const tris = Array.from(idx, i => wd.map[i]);
      const pinned = Array.from(R, r => r <= 1e-3);
      const topo = topology(tris, rest, pinned);
      // malla visible (GLB final): repòs, pell, R (de la malla de Divine, per posició) i triangle on penja
      const FP = skinPositions(fr, fw), nf = FP.length / 3;
      const fJ = fr.prim.getAttribute('JOINTS_0').getArray(), fW = floats(fr.prim.getAttribute('WEIGHTS_0'));
      const fNames = fr.skin.listJoints().map(j => j.getName());
      const RP = skinPositions(rd, sw), RC = floats(rd.prim.getAttribute('COLOR_0')), rcs = rd.prim.getAttribute('COLOR_0').getElementSize();
      const grid = new Map(), cell = 0.02, gk = (p) => p.map(v => Math.floor(v / cell)).join(',');
      for (let i = 0; i < RP.length / 3; i++) { const k = gk(at(RP, i)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
      const near = (p) => {
        let bi = -1, bd = Infinity;
        const [x, y, z] = p.map(v => Math.floor(v / cell));
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
          for (const i of grid.get(`${x + dx},${y + dy},${z + dz}`) ?? []) { const d = len(sub(at(RP, i), p)); if (d < bd) { bd = d; bi = i; } }
        return [bi, bd];
      };
      const render = { rest: [], j: [], w: [], R: [], tri: [], b: [] };
      const PN = vertexNormals(tris, rest);
      let worstMatch = 0, worstAttach = 0, worstHang = 0;
      for (let i = 0; i < nf; i++) {
        const p = at(FP, i);
        const [ri, rdist] = near(p);
        worstMatch = Math.max(worstMatch, rdist);
        const r = ri >= 0 ? RC[ri * rcs] : 0;
        let bt = 0, bd = Infinity;
        for (let t = 0; t < tris.length; t += 3) {
          const q = closestOnTri(p, at(rest, tris[t]), at(rest, tris[t + 1]), at(rest, tris[t + 2]));
          const d = len(sub(q, p));
          if (d < bd) { bd = d; bt = t / 3; }
        }
        if (r > 0) worstAttach = Math.max(worstAttach, bd);
        const [ia, ib, ic] = [tris[bt * 3], tris[bt * 3 + 1], tris[bt * 3 + 2]];
        const hg = hangOf(p, at(rest, ia), at(rest, ib), at(rest, ic), at(PN, ia), at(PN, ib), at(PN, ic));
        if (r > 0) worstHang = Math.max(worstHang, hg[4]);
        const bh = hg.slice(0, 4);
        const [js, ws] = skinOf(fr, i, fJ, fW, fNames);
        render.rest.push(...p.map(r4)); render.j.push(...js); render.w.push(...ws); render.R.push(r4(r));
        render.tri.push(bt); render.b.push(...bh.map(r4));
      }
      const prm = (c.params[proxyKey] ?? Object.values(c.params)[0]) || {};
      const num = (k, d) => { const v = prm[k]; const x = typeof v === 'string' ? Number(v.split(' ')[0]) : v; return Number.isFinite(x) ? x : d; };
      peces.push({
        malla: renderName, proxy: proxyName, n: nf,
        params: {
          animSpring: num('AnimDriveSpringForce', 20), animDamping: num('AnimDriveDampingForce', 0),
          stretch: num('StretchLimit', 1.2), compression: num('CompressionLimit', 0.8), linear: num('LinearStiffness', 1),
          bending: num('BendingStiffness', 1), damping: num('Damping', 0.02), inertia: num('LinearInertia', 0.5),
          tetherScale: num('TetherConstraintScale', 1), tetherStiffness: num('TetherConstraintStiffness', 1),
          solverHz: num('SolverFrequency', 30), friction: num('Friction', 0.1), drag: num('DragCoefficient', 0.4),
        },
        particles: { rest: Array.from(rest, r4), R: Array.from(R, r4), j: pSkin.flatMap(s => s[0]), w: pSkin.flatMap(s => s[1]) },
        tris, edges: topo.edges.flatMap(([a, b, l]) => [a, b, r4(l)]), bend: topo.bend.flatMap(([a, b, l]) => [a, b, r4(l)]),
        tethers: topo.tethers.flatMap(([a, l]) => [a, r4(l)]),
        render,
        comprovacio: {
          particules: np, vertexsProxy: PP.length / 3, vertexsVisibles: nf, vertexsDivine: RP.length / 3,
          casamentMax_m: +worstMatch.toFixed(5), distanciaTriangleMax_m: +worstAttach.toFixed(4), errorPenjarRepos_m: +worstHang.toFixed(5),
          simulats: render.R.filter(r => r > 0).length, joc: map ? { entrades: map.vertices, indexMax: map.max_index } : null,
        },
      });
    }
  }
  if (!peces.length) return null;

  // col·lisió: càpsules de les cames, radi = percentil 95 de la distància (+1 cm de gruix) dels vèrtexs del cos a l'os
  const capsules = [];
  const body = finPrims.filter(x => /NKD_Body/.test(x.mesh.getName()));
  for (const side of ['L', 'R']) {
    for (const [a, b, own] of [[`Hip_${side}`, `Knee_${side}`, new RegExp(`^Hip_${side}`)], [`Knee_${side}`, `Ankle_${side}`, new RegExp(`^Knee_${side}`)]]) {
      if (!boneNode.has(a) || !boneNode.has(b)) continue;
      const A = fw.get(boneNode.get(a)), B = fw.get(boneNode.get(b));
      const pa = [A[12], A[13], A[14]], pb = [B[12], B[13], B[14]];
      const ds = [];
      for (const it of body) {
        const P = skinPositions(it, fw), J = it.prim.getAttribute('JOINTS_0').getArray(), W = floats(it.prim.getAttribute('WEIGHTS_0'));
        const names = it.skin.listJoints().map(j => j.getName());
        for (let i = 0; i < P.length / 3; i++) {
          let bk = 0; for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + bk]) bk = k;
          if (W[i * 4 + bk] > 0.5 && own.test(names[J[i * 4 + bk]])) ds.push(segDist(at(P, i), pa, pb));
        }
      }
      ds.sort((x, y) => x - y);
      const r = (ds.length ? ds[Math.floor(ds.length * 0.95)] : 0.06) + 0.01;   // + gruix de la roba
      capsules.push({ a: bone(a), b: bone(b), r: r4(r) });
    }
  }
  const out = { versio: 1, model: mid, hi, bones, capsules, peces };
  const txt = JSON.stringify(out);
  fs.writeFileSync(outPath, txt);
  for (const p of peces) console.log(`${mid}: ${p.malla} ← ${p.proxy}`, JSON.stringify(p.comprovacio));
  console.log(`${mid}: càpsules`, capsules.map(c => `${bones[c.a].name}→${bones[c.b].name} r=${c.r}`).join(', '));
  console.log(`${mid}: ${path.relative(ASSETS, outPath).replace(/\\/g, '/')} (${(txt.length / 1024).toFixed(0)} KB)`);
  return outPath;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const mid = process.argv[2], i = process.argv.indexOf('--hi');
  if (!mid) { console.error('ús: node build_cloth.mjs <modelId> [--hi models/<id>.<hash>.hi.glb]'); process.exit(2); }
  main(mid, i > 0 ? process.argv[i + 1] : null).catch(e => { console.error(e); process.exit(1); });
}
export { main as buildCloth };
