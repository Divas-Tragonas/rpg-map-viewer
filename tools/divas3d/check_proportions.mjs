// Comprovació de proporcions (v6.46): mesura cada model del catàleg a la pàgina de proves
// (`/dev/models3d?lineup=…`, three.js amb la malla deformada) i avisa si l'alçada final a l'app
// surt de la franja de la seva raça. Fa també les captures de la filera (personatges al costat
// d'enemics, mateixa càmera). Cal el servidor de desenvolupament engegat.
//
//   node check_proportions.mjs [--base http://localhost:3001] [--out <dir>] [--label despres] [--old] [--headless]
//
// --old fa servir la fórmula d'abans (radi del token en px) per comparar.
// Escriu <out>/<label>/mesures.json, mesures.md, filera.png i tots_NN.png. Codi 1 si algun humanoide surt de la franja.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'http://localhost:3001');
const old = args.includes('--old');
const label = opt('--label', old ? 'abans' : 'despres');
const work = process.env.DIVAS_WORK ?? 'D:/GAMES/DIVASRPG3D';
const out = path.join(opt('--out', path.join(work, 'evidence', 'proporcions')), label);
fs.mkdirSync(out, { recursive: true });
const cat = JSON.parse(fs.readFileSync(path.join(work, 'assets3d', 'catalog.json'), 'utf8'));

// Franja d'alçada a l'app (m, de terra al punt més alt: cabells i casc inclosos) per esquelet. És la mida
// real de BG3 (un humà ~1,95 m amb els cabells; un goblin ~1,5 m amb les orelles): serveix per caçar
// escales equivocades (×0,7 als jugadors i ×1,11 als enemics abans de la v6.46), no per jutjar el model.
const RANGE = [
  [/^(HUM_M|HUM_MS|ELF_M|HOB_M|HUM_F|ELF_F)$/, [1.6, 2.35], 'humanoide Medium'],
  [/^(DWR_M|DWR_F)$/, [1.3, 1.7], 'nan (Medium baix)'],
  [/^(HFL_M|HFL_F|GOB_M|GOB_F|GNO_M|GNO_F)$/, [1.1, 1.7], 'Small'],
];
const rangeOf = rig => RANGE.find(([re]) => re.test(rig)) ?? null;

// Radi en px i mida de 5e del token tal com els posa l'app: jugadors R 22 i sense mida; enemics, la plantilla.
const PL = Object.values(cat.personatges ?? {}).map(id => `${id}@22`);
const ROW_ENEMIES = ['npc_bandit:M@35', 'hobgoblin:M@35', 'goblin_melee:S@25', 'npc_knight:M@35', 'ogre:L@53'];
const ALL = cat.models.map(m => `${m.id}:${m.mida}@${m.mida === 'Large' ? 46 : m.mida === 'Huge' ? 68 : 22}`);

const findChrome = () => {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(root, d, 'chrome-win64', 'chrome.exe'); if (fs.existsSync(p)) return p; }
  return undefined;
};
const browser = await chromium.launch({ headless: args.includes('--headless'), executablePath: process.env.DIVAS_CHROME || findChrome(), args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 640 }, deviceScaleFactor: 2 });
page.on('pageerror', e => console.log('pageerror', e.message));
page.on('console', m => { if (m.text().includes('[3D]') && m.type() === 'error') console.log(m.text()); });

async function lineup(spec, png, h = 4) {
  await page.goto(`${base}/dev/models3d?lineup=${encodeURIComponent(spec.join(','))}&gs=70&h=${h}${old ? '&old=1' : ''}`, { timeout: 180000 });
  await page.waitForFunction(() => window.__m3dReady === true, null, { timeout: 180000 });
  await page.waitForTimeout(600);
  if (png) await page.screenshot({ path: path.join(out, png) });
  return page.evaluate(() => window.__lineup);
}

const row = await lineup([...PL, ...ROW_ENEMIES], 'filera.png', 4.2);
const rows = [];
for (let i = 0; i < ALL.length; i += 10) rows.push(...await lineup(ALL.slice(i, i + 10), `tots_${String(i / 10).padStart(2, '0')}.png`, 6));
await browser.close();

const head = ['| model | rig | mida token → model | alçada malla repòs (m) | alçada idle (m) | escala | alçada a l\'app (m) | franja | |', '|---|---|---|---|---|---|---|---|---|'];
const check = r => {
  const m = cat.models.find(x => x.id === r.id);
  const rg = rangeOf(m?.rig ?? '');
  return { m, rg, ok: !rg || (r.appH >= rg[1][0] && r.appH <= rg[1][1]) };
};
const fmt = r => {
  const { m, rg, ok } = check(r);
  return `| ${r.id} | ${m?.rig} | ${r.tokenSize ?? '—'} → ${r.mida} | ${r.restH.toFixed(2)} | ${r.idleH.toFixed(2)} | ${r.scale.toFixed(2)} | ${r.appH.toFixed(2)} | ${rg ? rg[1].join('–') : '—'} | ${ok ? '' : '⚠'} |`;
};
const md = ['**Filera (jugadors R 22, enemics R de la plantilla)**', '', ...head, ...row.map(fmt), '', '**Tots els models**', '', ...head, ...rows.map(fmt)];
let bad = 0;
for (const r of rows) { const c = check(r); if (!c.ok) { bad++; console.log(`AVÍS ${r.id}: ${r.appH.toFixed(2)} m fora de ${c.rg[1].join('–')} (${c.rg[2]})`); } }
// Alçades reals (repòs) per al catàleg: pipeline.py catalog les fa servir com a lcada.
if (!old) fs.writeFileSync(path.join(work, 'sheets', 'alcades.json'), JSON.stringify(Object.fromEntries(rows.map(r => [r.id, +r.restH.toFixed(2)])), null, 1));
fs.writeFileSync(path.join(out, 'mesures.json'), JSON.stringify({ row, rows }, null, 1));
fs.writeFileSync(path.join(out, 'mesures.md'), md.join('\n') + '\n');
console.log([...head, ...row.map(fmt)].join('\n'));
console.log(`${rows.length} models mesurats, ${bad} fora de franja → ${out}`);
process.exit(bad ? 1 : 0);
