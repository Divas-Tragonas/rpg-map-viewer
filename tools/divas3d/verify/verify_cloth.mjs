// Verificació de la roba simulada (v6.78): estirament de la malla visible amb la simulació de l'app
// (src/lib/three/cloth.mjs) i sense (només pesos), clip a clip, a 60 Hz.
//   node verify/verify_cloth.mjs <model.hi.glb> <model.cloth.json> --anims <rig.glb> [--clips idle,walk,…] [--json out.json]
//        [--frames <dir> --clip walk]   (a més, desa les posicions de la falda fotograma a fotograma per a captures)
// Estirament = llargada de cada aresta de la malla visible / llargada de repòs; p99 i màxim al pitjor fotograma.
// El joc limita les arestes de la simulació a ×StretchLimit (1,2 a la falda del hobgoblin).
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { poseAt, worldMatrices, skinnedPrims, skinPositions, edges, clipDuration } from './skin.mjs';
import { createCloth, stepCloth, renderCloth, clothBlend, skinPoints, CLOTH_HZ } from '../../../src/lib/three/cloth.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [glbPath, clothPath] = args;
const animsPath = opt('--anims');
const DEFAULT_CLIPS = ['idle', 'idle_combat', 'walk', 'run', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3', 'hit', 'death', 'knockdown'];

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(glbPath);
const anims = animsPath ? await io.read(animsPath) : doc;
const data = JSON.parse(fs.readFileSync(clothPath, 'utf-8'));
const nodeByName = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));
const prims = skinnedPrims(doc);
const clipList = (opt('--clips') ?? DEFAULT_CLIPS.join(',')).split(',');
const animByName = new Map(anims.getRoot().listAnimations().map(a => [a.getName(), a]));

function boneWorldOf(world) {
  const out = new Float64Array(data.bones.length * 16);
  data.bones.forEach((b, k) => out.set(world.get(nodeByName.get(b.name)), k * 16));
  return out;
}

function ratios(P, E, L, keep = null) {
  const r = [];
  for (let e = 0; e < E.length; e++) {
    if (L[e] < 1e-4 || (keep && !keep[e])) continue;
    const [u, v] = E[e];
    r.push(Math.hypot(P[u * 3] - P[v * 3], P[u * 3 + 1] - P[v * 3 + 1], P[u * 3 + 2] - P[v * 3 + 2]) / L[e]);
  }
  r.sort((a, b) => a - b);
  let over = 0; for (const x of r) if (x > 1.2) over++;
  return { p99: r[Math.floor(r.length * 0.99)] ?? 1, max: r[r.length - 1] ?? 1, over: r.length ? over / r.length : 0 };
}

const rows = [];
const framesDir = opt('--frames'), framesClip = opt('--clip', 'walk');
for (const piece of data.peces) {
  const item = prims.find(p => p.mesh.getName() === piece.malla);
  const E = edges(item.prim);
  const rest = skinPositions(item, worldMatrices(doc, poseAt(doc, null, 0)));
  // arestes de la zona simulada (els dos vèrtexs amb R > 0) i de la vora amb la part enganxada (R = 0 / R > 0):
  // la vora ja s'estira amb la pell del joc sola, i no és cosa de la simulació
  const simE = E.map(([a, b]) => piece.render.R[a] > 0 && piece.render.R[b] > 0);
  const vora = E.map(([a, b]) => (piece.render.R[a] > 0) !== (piece.render.R[b] > 0));
  const L = E.map(([a, b]) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]));
  // consistència: la pell de cloth.mjs (repòs + ossos) ha de donar el mateix que la del GLB
  {
    const st = createCloth(data, piece);
    const w = worldMatrices(doc, poseAt(doc, animByName.get('walk') ?? null, 0.3));
    const bw = boneWorldOf(w);
    stepCloth(st, bw, 0);
    const sk = skinPoints(piece.render.rest, piece.render.j, piece.render.w, st.M, piece.n, new Float64Array(piece.n * 3));
    const g = skinPositions(item, w);
    let d = 0; for (let i = 0; i < sk.length; i++) d = Math.max(d, Math.abs(sk[i] - g[i]));
    rows.push({ peca: piece.malla, clip: '(pell cloth.mjs vs GLB)', difMax_m: +d.toFixed(5) });
  }
  for (const name of clipList) {
    const anim = animByName.get(name);
    if (!anim) continue;
    const D = clipDuration(anim);
    const loop = /^(idle|walk|run|sprint)/.test(name);
    const st = createCloth(data, piece);
    const off = new Float64Array(piece.n * 3), alpha = clothBlend(data, piece);
    let base = { p99: 0, max: 0 }, sim = { p99: 0, max: 0 }, zb = { p99: 0, max: 0 }, zs = { p99: 0, max: 0 }, vb = { p99: 0, max: 0 }, vs = { p99: 0, max: 0 }, tSim = 0, resets = 0, steps = 0;
    const ov = { b: 0, s: 0, bMax: 0, sMax: 0, n: 0 };   // % d'arestes > ×1,2: mitjana i pitjor fotograma
    const upd = (acc, x) => { if (x.p99 > acc.p99) acc.p99 = x.p99; if (x.max > acc.max) acc.max = x.max; };
    const total = loop ? D * 2 : D + 0.5;
    const nFrames = Math.ceil(total * CLOTH_HZ);
    const frames = [];
    for (let f = 0; f <= nFrames; f++) {
      const t = loop ? (f / CLOTH_HZ) % D : Math.min(f / CLOTH_HZ, D);
      const w = worldMatrices(doc, poseAt(doc, anim, t));
      const bw = boneWorldOf(w);
      const t0 = performance.now();
      steps += stepCloth(st, bw, f === 0 ? 0 : 1 / CLOTH_HZ);
      renderCloth(st, off);
      tSim += performance.now() - t0;
      if (loop && f / CLOTH_HZ < D) continue;   // els bucles es mesuren a la segona volta (ja assentats)
      const P = skinPositions(item, w);
      const b = ratios(P, E, L);
      const Q = Float64Array.from(P, (v, i) => v * alpha[Math.floor(i / 3)] + off[i]);
      const s = ratios(Q, E, L);
      upd(base, b); upd(sim, s);
      ov.b += b.over; ov.s += s.over; ov.n++; ov.bMax = Math.max(ov.bMax, b.over); ov.sMax = Math.max(ov.sMax, s.over);
      upd(zb, ratios(P, E, L, simE)); upd(zs, ratios(Q, E, L, simE)); upd(vb, ratios(P, E, L, vora)); upd(vs, ratios(Q, E, L, vora));
      if (framesDir && name === framesClip && f % 2 === 0) frames.push({ t: +t.toFixed(3), skin: Array.from(P, v => +v.toFixed(4)), sim: Array.from(Q, v => +v.toFixed(4)) });
    }
    resets = st.resets;
    const f2 = (v) => +v.toFixed(2);
    rows.push({ peca: piece.malla, clip: name, pesos_p99: f2(base.p99), pesos_max: f2(base.max), sim_p99: f2(sim.p99), sim_max: f2(sim.max),
      zona_pesos: [f2(zb.p99), f2(zb.max)], zona_sim: [f2(zs.p99), f2(zs.max)], vora_pesos: [f2(vb.p99), f2(vb.max)], vora_sim: [f2(vs.p99), f2(vs.max)], sobre12_pesos: [+(100 * ov.b / ov.n).toFixed(1), +(100 * ov.bMax).toFixed(1)], sobre12_sim: [+(100 * ov.s / ov.n).toFixed(1), +(100 * ov.sMax).toFixed(1)], ms_pas: +(tSim / Math.max(1, steps)).toFixed(3), reinicis: resets - 1 });
    if (frames.length) {
      fs.mkdirSync(framesDir, { recursive: true });
      const idx = item.prim.getIndices().getArray();
      fs.writeFileSync(path.join(framesDir, `${piece.malla}.${name}.json`), JSON.stringify({ tris: Array.from(idx), frames }));
    }
  }
}
console.log('| peça | clip | tota: pesos p99/màx | tota: sim p99/màx | zona simulada: pesos | zona simulada: sim | vora R=0: pesos | vora R=0: sim | % >×1,2 pesos (mitj./pitjor) | % >×1,2 sim | ms/pas | reinicis |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  if (r.difMax_m !== undefined) console.log(`| ${r.peca} | ${r.clip} | dif. màx ${r.difMax_m} m ||||||||`);
  else console.log(`| ${r.peca} | ${r.clip} | ${r.pesos_p99} / ${r.pesos_max} | ${r.sim_p99} / ${r.sim_max} | ${r.zona_pesos.join(' / ')} | ${r.zona_sim.join(' / ')} | ${r.vora_pesos.join(' / ')} | ${r.vora_sim.join(' / ')} | ${r.sobre12_pesos.join(' / ')} | ${r.sobre12_sim.join(' / ')} | ${r.ms_pas} | ${r.reinicis} |`);
}
const jo = opt('--json');
if (jo) fs.writeFileSync(jo, JSON.stringify(rows, null, 1));
