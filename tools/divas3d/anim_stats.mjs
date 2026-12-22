// Qualitat de les animacions convertides (hipòtesi «la conversió LSLib fa salts»): per clip,
// claus per segon, interpolació, quaternions amb el signe girat entre claus consecutives (en
// LINEAR, three.js interpola pel camí llarg → gir brusc), salt angular màxim entre claus i si el
// bucle tanca (primera ≈ última clau).
//   node anim_stats.mjs <anims.glb> [--write-sheet RIG]   (--write-sheet: afegeix les columnes a animations.json)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const file = process.argv[2];
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(file);
const out = [];
for (const anim of doc.getRoot().listAnimations()) {
  let keys = 0, dur = 0, interp = new Set(), flips = 0, maxDeg = 0, loopGapDeg = 0, rotCh = 0;
  for (const ch of anim.listChannels()) {
    const s = ch.getSampler();
    const t = s.getInput().getArray(), v = s.getOutput().getArray();
    keys = Math.max(keys, t.length);
    dur = Math.max(dur, t[t.length - 1] - t[0]);
    interp.add(s.getInterpolation());
    if (ch.getTargetPath() !== 'rotation') continue;
    rotCh++;
    for (let i = 1; i < t.length; i++) {
      const a = i * 4 - 4, b = i * 4;
      const dot = v[a] * v[b] + v[a + 1] * v[b + 1] + v[a + 2] * v[b + 2] + v[a + 3] * v[b + 3];
      if (dot < 0) flips++;
      const deg = 2 * Math.acos(Math.min(1, Math.abs(dot))) * 180 / Math.PI;
      if (deg > maxDeg) maxDeg = deg;
    }
    const n = t.length - 1;
    const dot = Math.abs(v[0] * v[n * 4] + v[1] * v[n * 4 + 1] + v[2] * v[n * 4 + 2] + v[3] * v[n * 4 + 3]);
    loopGapDeg = Math.max(loopGapDeg, 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI);
  }
  out.push({ clip: anim.getName(), dur: +dur.toFixed(3), keys, keysPerS: dur > 0 ? +((keys - 1) / dur).toFixed(1) : 0,
    interp: [...interp].join('+'), rotChannels: rotCh, quatFlips: flips, maxStepDeg: +maxDeg.toFixed(1), loopGapDeg: +loopGapDeg.toFixed(1) });
}
console.log(JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{'));

const wi = process.argv.indexOf('--write-sheet');
if (wi > 0) {
  const rig = process.argv[wi + 1];
  const sheet = path.join(process.env.DIVAS_WORK ?? 'D:/DIVAS/DIVASRPG3D', 'sheets', 'animations.json');
  const raw = JSON.parse(fs.readFileSync(sheet, 'utf8').replace(/^\uFEFF/, ''));
  const rows = raw.rows ?? raw;
  const by = new Map(out.map(o => [o.clip, o]));
  for (const r of rows) {
    if (r.rig !== rig) continue;
    const o = by.get(r.clip_glb);
    r.claus_per_s = o ? o.keysPerS : 'cap';
    r.interpolacio = o ? o.interp : 'cap';
    r.girs_signe_quat = o ? o.quatFlips : 'cap';
    r.salt_max_graus = o ? o.maxStepDeg : 'cap';
    r.bucle_tanca_graus = o && r.bucle ? o.loopGapDeg : 'n/a';
    r.transicio_entrada = ['walk', 'run', 'sprint'].includes(r.slot) ? 'fos 0,2 s + fase sincronitzada' : r.slot === 'death' || r.slot === 'knockdown' ? 'fos 0,1 s' : 'fos 0,2 s';
  }
  fs.writeFileSync(sheet, JSON.stringify(raw, null, 1));
  console.error('animations.json actualitzat per a', rig);
}
