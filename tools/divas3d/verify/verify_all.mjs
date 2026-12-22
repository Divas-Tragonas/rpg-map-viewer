// Passa verify_model.mjs a tots els models del catàleg (o als que es diguin) i check_loops.mjs a tots els rigs.
//
//   node verify/verify_all.mjs [id ...] [--all-sheet] [--no-anims]
//     sense ids: tots els models de catalog.json; --all-sheet: tots els de WORK/sheets/models.json (també «fet»)
//
// Escriu WORK/evidence/verify/verify-AAAAMMDD-HHMM.md (taula per model) i .json, i
// WORK/evidence/verify/last.json (id → resultat), que fa servir `pipeline.py verify` per no deixar marcar
// com a verificat un model amb errors. Surt amb codi 1 si algun model té cap ERROR.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyModel, toMarkdown } from './verify_model.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.DIVAS_WORK ?? 'D:/DIVAS/DIVASRPG3D';
const ASSETS = process.env.DIVAS_ASSETS_DIR ?? path.join(WORK, 'assets3d');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const args = process.argv.slice(2);
const ids = args.filter(a => !a.startsWith('--'));

const cat = read(path.join(ASSETS, 'catalog.json'));
const rigs = new Map(cat.rigs.map(r => [r.id, r]));
let models = cat.models.map(m => ({ id: m.id, rig: m.rig, hi: m.hi }));
if (args.includes('--all-sheet')) {
  const sheet = read(path.join(WORK, 'sheets', 'models.json'));
  models = (sheet.rows ?? sheet).map(m => ({ id: m.id, rig: m.rig, hi: m.glb_hi }));
  for (const f of fs.readdirSync(path.join(WORK, 'sheets')).filter(f => /^anims_.*\.json$/.test(f))) {
    const a = read(path.join(WORK, 'sheets', f));
    if (!rigs.has(a.rig)) rigs.set(a.rig, { id: a.rig, hi: a.hi });
  }
}
if (ids.length) models = models.filter(m => ids.includes(m.id));

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const outDir = path.join(WORK, 'evidence', 'verify');
fs.mkdirSync(outDir, { recursive: true });
const results = [];
for (const m of models) {
  const file = path.join(ASSETS, m.hi ?? '');
  if (!m.hi || !fs.existsSync(file)) { results.push({ id: m.id, result: 'ERROR', checks: [{ check: 'fitxer', level: 'ERROR', msg: `no hi ha ${m.hi}` }] }); continue; }
  const planFile = path.join(WORK, 'build', 'plans', `${m.id}.tex.json`);
  const rig = rigs.get(m.rig);
  const anims = !args.includes('--no-anims') && rig?.hi && fs.existsSync(path.join(ASSETS, rig.hi)) ? path.join(ASSETS, rig.hi) : undefined;
  // una llibreria d'animacions que el catàleg diu i no existeix és un error (l'app no animaria el model), no un salt
  const animMissing = !args.includes('--no-anims') && (!rig?.hi || !anims) ? `el rig ${m.rig} no té llibreria d'animacions (${rig?.hi ?? 'cap'})` : null;
  process.stderr.write(`${m.id}… `);
  try {
    const r = await verifyModel(file, { plan: fs.existsSync(planFile) ? read(planFile) : null, anims });
    r.id = m.id; r.rig = m.rig;
    if (animMissing) { r.checks.push({ check: 'animacions', level: 'ERROR', msg: animMissing }); r.result = 'ERROR'; }
    results.push(r);
    process.stderr.write(`${r.result}\n`);
  } catch (e) {
    results.push({ id: m.id, result: 'ERROR', checks: [{ check: 'lectura', level: 'ERROR', msg: e.message }] });
    process.stderr.write(`ERROR ${e.message}\n`);
  }
}

// bucles: l'eina del fil dels idles (loopSeam.mjs), sense tornar-los a mesurar aquí
const loops = spawnSync(process.execPath, [path.join(HERE, '..', 'check_loops.mjs'), '--json'], { encoding: 'utf8', env: process.env });

const md = [`# Verificació automàtica dels models 3D — ${stamp}`, '',
  `| Model | Rig | Resultat | Errors |`, '|---|---|---|---|',
  ...results.map(r => `| ${r.id} | ${r.rig ?? ''} | ${r.result} | ${r.checks.filter(c => c.level === 'ERROR').map(c => c.check).join(', ')} |`),
  '', ...results.filter(r => r.file).map(r => toMarkdown(r) + '\n'),
  '## Bucles (check_loops.mjs)', '', '```', (loops.stdout || loops.stderr || '').slice(0, 20000), '```'].join('\n');
fs.writeFileSync(path.join(outDir, `verify-${stamp}.md`), md);
fs.writeFileSync(path.join(outDir, `verify-${stamp}.json`), JSON.stringify(results, null, 1));
const lastFile = path.join(outDir, 'last.json');
const last = fs.existsSync(lastFile) ? read(lastFile) : {};
for (const r of results) last[r.id] = { result: r.result, when: stamp, errors: r.checks.filter(c => c.level === 'ERROR').map(c => c.msg) };
fs.writeFileSync(lastFile, JSON.stringify(last, null, 1));
console.log(md.split('\n## ')[0].split('\n\n### ')[0]);
console.log(`\nInforme: ${path.join(outDir, `verify-${stamp}.md`)}`);
process.exit(results.some(r => r.result === 'ERROR') || loops.status === 1 ? 1 : 0);
