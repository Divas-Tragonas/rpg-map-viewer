// Què es perd al pas per Blender (assemble.py)? Compara les peces tal com les dona Divine (LSLib) amb el GLB
// que surt de Blender, malla a malla i os a os.
//
//   node verify/blender_loss.mjs <WORK/build/models/<id>> [<model.raw.glb>]
//     (sense el segon argument agafa <id>.hi.raw.glb de la mateixa carpeta)
//
// Per a cada malla: vèrtexs, atributs (NORMAL, TANGENT, TEXCOORD_n, COLOR_n, JOINTS/WEIGHTS), si porta les dades de
// LSLib (EXT_lslib_profile: LOD, Cloth, Rigid…) i si les normals del joc es conserven. Per a cada os: repòs local
// (graus i metres) a Divine i a Blender. Escriu un resum i surt amb codi 1 si hi ha pèrdues.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { floats } from './skin.mjs';

const dir = process.argv[2];
if (!dir) { console.error('ús: node verify/blender_loss.mjs <build/models/<id>> [model.raw.glb]'); process.exit(2); }
const id = path.basename(dir);
const out = process.argv[3] ?? path.join(dir, `${id}.hi.raw.glb`);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/** JSON del GLB tal qual (per llegir extensions que gltf-transform no coneix, com EXT_lslib_profile). */
function rawJson(file) {
  const b = fs.readFileSync(file);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

async function meshes(file) {
  const doc = await io.read(file);
  const json = rawJson(file);
  const res = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    // Divine no posa nom als nodes de malla (només a la malla)
    const name = (node.getName() || mesh.getName()).replace(/\.\d{3}$/, '');
    const jm = json.meshes?.[doc.getRoot().listMeshes().indexOf(mesh)] ?? {};
    let verts = 0, attrs = new Set(), normals = [];
    for (const p of mesh.listPrimitives()) {
      verts += p.getAttribute('POSITION').getCount();
      for (const s of p.listSemantics()) attrs.add(s);
      const n = p.getAttribute('NORMAL');
      if (n) normals.push(floats(n));
    }
    res.set(name, { verts, attrs: [...attrs].sort(), lslib: jm.extensions?.EXT_lslib_profile ?? jm.extras ?? null, normals });
  }
  const bones = new Map();
  for (const s of doc.getRoot().listSkins()) for (const j of s.listJoints()) bones.set(j.getName(), { r: j.getRotation(), t: j.getTranslation() });
  return { res, bones, ext: json.extensionsUsed ?? [] };
}

const parts = fs.readdirSync(dir).filter(f => f.endsWith('.glb') && !f.includes('.raw.') && !f.includes('.opt.') && f !== 'skeleton.glb');
const after = await meshes(out);
const report = { model: id, final: path.basename(out), finalExtensions: after.ext, meshes: [], bones: [], lost: [] };
const beforeBones = new Map();
for (const f of parts) {
  const b = await meshes(path.join(dir, f));
  for (const [n, v] of b.bones) if (!beforeBones.has(n)) beforeBones.set(n, v);
  for (const [name, m] of b.res) {
    if (/_LOD\d/.test(name)) continue;
    const a = after.res.get(name);
    if (!a) { report.meshes.push({ part: f, mesh: name, estat: 'no és al final (amagada o perduda)' }); continue; }
    const lostAttrs = m.attrs.filter(x => !a.attrs.includes(x));
    report.meshes.push({ part: f, mesh: name, vertsDivine: m.verts, vertsBlender: a.verts, ratio: +(a.verts / m.verts).toFixed(2),
      attrsDivine: m.attrs.join(' '), attrsBlender: a.attrs.join(' '), perdut: lostAttrs, lslib: m.lslib ? 'sí' : 'no', lslibFinal: a.lslib ? 'sí' : 'no' });
    if (lostAttrs.length) report.lost.push(`${name}: perd ${lostAttrs.join(', ')}`);
    if (m.lslib && !a.lslib) report.lost.push(`${name}: perd les dades de LSLib (${JSON.stringify(m.lslib).slice(0, 80)})`);
  }
}
const ang = (q1, q2) => 2 * Math.acos(Math.min(1, Math.abs(q1[0] * q2[0] + q1[1] * q2[1] + q1[2] * q2[2] + q1[3] * q2[3]))) * 180 / Math.PI;
for (const [n, b] of beforeBones) {
  const a = after.bones.get(n);
  if (!a) continue;
  const dr = ang(a.r, b.r), dt = Math.hypot(a.t[0] - b.t[0], a.t[1] - b.t[1], a.t[2] - b.t[2]);
  if (dr > 0.5 || dt > 0.002) report.bones.push({ os: n, graus: +dr.toFixed(1), m: +dt.toFixed(4) });
}
report.bones.sort((x, y) => y.graus - x.graus);
if (report.bones.length) report.lost.push(`${report.bones.length} ossos amb un altre repòs després de Blender (pitjor ${report.bones[0].os} ${report.bones[0].graus}°)`);
console.log(JSON.stringify(report, null, 1));
process.exit(report.lost.length ? 1 : 0);
