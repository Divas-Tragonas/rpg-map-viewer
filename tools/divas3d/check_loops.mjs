// Comprovació automàtica dels bucles (idle, idle_combat, walk, run, esprint, prone_loop, stunned_loop):
// per a cada clip en bucle, el salt de la volta (posa del final → posa del començament) comparat amb el
// que el clip es mou en un fotograma de 60 Hz. Mira el clip tal com és al GLB («glb») i tal com el
// reproduirà l'app després de tancar-lo en carregar («app», loader.ts → loopSeam.mjs).
//
//   node check_loops.mjs                      tots els rigs del catàleg (DIVAS_ASSETS_DIR o WORK/assets3d)
//   node check_loops.mjs <rig.glb> [...]      llibreries concretes
//   --strict                                  també falla si el GLB no ve tancat de fàbrica (build_rig.py)
//   --json                                    resultat en JSON
// Surt amb codi 1 si algun bucle salta (a l'app; amb --strict, també al GLB).
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { closeLoop, isLoopClip, seamReport } from '../../src/lib/three/loopSeam.mjs';

const args = process.argv.slice(2);
const strict = args.includes('--strict'), asJson = args.includes('--json');
const files = args.filter(a => !a.startsWith('--'));

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/** [{ rig, file, periodes }] */
let jobs;
if (files.length) jobs = files.map(f => ({ rig: path.basename(f).split('.')[0], file: f, periodes: {} }));
else {
  const assets = process.env.DIVAS_ASSETS_DIR ?? path.join(process.env.DIVAS_WORK ?? 'D:/DIVAS/DIVASRPG3D', 'assets3d');
  const cat = JSON.parse(fs.readFileSync(path.join(assets, 'catalog.json'), 'utf8').replace(/^\uFEFF/, ''));
  jobs = (cat.rigs ?? []).map(r => ({ rig: r.id, file: path.join(assets, r.hi), periodes: r.periodes ?? {} }));
}

const rows = [];
let failed = 0;
for (const j of jobs) {
  const doc = await io.read(j.file);
  for (const anim of doc.getRoot().listAnimations()) {
    const clip = anim.getName();
    if (!isLoopClip(clip)) continue;
    const tracks = anim.listChannels()
      .filter(ch => ch.getTargetPath() !== 'weights' && ch.getSampler())
      .map(ch => ({
        name: `${ch.getTargetNode()?.getName()}.${ch.getTargetPath()}`,
        kind: ch.getTargetPath() === 'rotation' ? 'quat' : 'vec',
        times: ch.getSampler().getInput().getArray(),
        values: ch.getSampler().getOutput().getArray(),
      }));
    const glb = seamReport(tracks);
    const slot = clip === 'extra_sprint' ? 'sprint' : clip;
    const fixed = closeLoop(tracks, { period: j.periodes[slot] ?? null });
    const app = seamReport(fixed.tracks);
    const bad = !app.ok || (strict && !glb.ok);
    if (bad) failed++;
    rows.push({ rig: j.rig, clip, glb_ok: glb.ok, app_ok: app.ok, tancament: fixed.mode, periode: +fixed.period.toFixed(4),
      salt_glb: glb.worst, salt_app: app.worst, pistes_que_salten_glb: glb.bad.length });
  }
}

if (asJson) console.log(JSON.stringify(rows, null, 1));
else {
  const f = w => (w ? `${w.name} ${w.jump}${w.name.endsWith('rotation') ? '°' : ' m'} (límit ${w.limit})` : '—');
  for (const r of rows) {
    const st = !r.app_ok ? 'SALTA' : !r.glb_ok ? 'ok (tancat en carregar)' : 'ok';
    console.log(`${r.rig.padEnd(14)} ${r.clip.padEnd(13)} ${st.padEnd(24)} GLB: ${r.glb_ok ? 'net' : `salta, ${r.pistes_que_salten_glb} pistes; pitjor ${f(r.salt_glb)}`}` +
      (r.app_ok ? '' : ` · app: pitjor ${f(r.salt_app)}`));
  }
  console.log(`${rows.length} bucles, ${failed} amb salt${strict ? ' (--strict)' : ''}`);
}
process.exit(failed ? 1 : 0);
