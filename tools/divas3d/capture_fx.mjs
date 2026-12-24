// Grava les màgies del joc a /dev/models3d amb el rellotge pas a pas (`rec=1`): el vídeo surt a 30 fps justos encara que
// l'ordinador vagi lent. Després, `compare_fx.py` les compara amb els vídeos del joc.
//   node capture_fx.mjs --out <dir> --model <qui llança> --diana <qui la rep> [--base http://localhost:3011]
//        [--nomes fireball,grease] [--mida 960x540] [--min 2.5] [--max 7] [--fils 2] [--llavor 1] [--extra fxbloom=0] [--headless]
// Escriu <out>/videos/<tipus>.mp4, posters/<tipus>.jpg, quadres/<tipus>.jpg (12 fotogrames per segon en un full, per als
// mòbils que no engeguen els vídeos) amb quadres/index.json, i gravacio.json (durada i errors de la consola de cada una).
// --llavor: els efectes tiren daus; amb la mateixa llavor, dues gravacions es poden comparar fotograma a fotograma.
// ffmpeg: el del PATH, o el de DIVAS_FFMPEG.
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const out = opt('--out');
if (!out) { console.error('ús: node capture_fx.mjs --out <dir> --model <id> --diana <id> [--nomes a,b] …'); process.exit(2); }
const base = opt('--base', 'http://localhost:3011');
const [W, H] = opt('--mida', '960x540').split('x').map(Number);
const FPS = 30, MIN = Number(opt('--min', 2.5)), MAX = Number(opt('--max', 7)), CALMA = 0.4;
const FFMPEG = process.env.DIVAS_FFMPEG || 'ffmpeg';
for (const d of ['videos', 'posters', 'quadres']) fs.mkdirSync(path.join(out, d), { recursive: true });

function findChrome() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(root, d, 'chrome-win64', 'chrome.exe'); if (fs.existsSync(p)) return p; }
  return undefined;
}

const spells = await (await fetch(`${base}/api/a3d/fx/spells.json`)).json();
const tipus = opt('--nomes') ? opt('--nomes').split(',') : Object.keys(spells.spells ?? spells).sort();
const query = [`view=magia&ui=0&rec=1`, opt('--model') && `model=${opt('--model')}`, opt('--diana') && `diana=${opt('--diana')}`, opt('--extra')].filter(Boolean).join('&');

const browser = await chromium.launch({
  headless: args.includes('--headless'), executablePath: process.env.DIVAS_CHROME || findChrome(),
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu'] : [],
});
const resum = {};

async function grava(page, t) {
  const errors = [];
  const sent = m => { if (m.type() === 'error' || m.text().includes('[3D]')) errors.push(m.text().slice(0, 300)); };
  const peta = e => errors.push(`pageerror: ${e.message}`);
  page.on('console', sent); page.on('pageerror', peta);
  await page.goto(`${base}/dev/models3d?${query}&magia=${t}`);
  await page.waitForFunction(() => window.__m3dRec === true, null, { timeout: 180000 });
  const mp4 = path.join(out, 'videos', `${t}.mp4`);
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fi = once(ff, 'close');
  let n = 0, calma = 0, millor = null;
  while (n / FPS < MAX && !(n / FPS >= MIN && calma >= CALMA)) {
    const r = await page.evaluate(dt => {
      window.__m3dStep(dt);
      return { f: document.querySelector('canvas').toDataURL('image/jpeg', 0.95).slice(23), busy: window.__m3dBusy?.() ?? true };
    }, 1 / FPS);
    const b = Buffer.from(r.f, 'base64');
    if (!millor || b.length > millor.length) millor = b;      // el fotograma amb més coses, per a la portada
    calma = r.busy ? 0 : calma + 1 / FPS;
    if (!ff.stdin.write(b)) await once(ff.stdin, 'drain');
    n++;
  }
  ff.stdin.end();
  const [codi] = await fi;
  if (codi) throw new Error(`ffmpeg ha tornat ${codi}`);
  fs.writeFileSync(path.join(out, 'posters', `${t}.jpg`), millor);
  const q = Math.max(1, Math.floor(n / FPS * 12));
  const full = spawnSync(FFMPEG, ['-v', 'error', '-y', '-i', mp4, '-an', '-vf', `fps=12,scale=560:315,tile=7x${Math.ceil(q / 7)}:nb_frames=${q}`,
    '-frames:v', '1', '-q:v', '7', path.join(out, 'quadres', `${t}.jpg`)], { stdio: 'inherit' });
  if (full.status) throw new Error('el full de quadres no ha sortit');
  page.off('console', sent); page.off('pageerror', peta);
  return { durada: +(n / FPS).toFixed(2), acabada: calma >= CALMA, quadres: q, errors: [...new Set(errors)] };
}

const cua = [...tipus];
await Promise.all(Array.from({ length: Math.min(cua.length, Number(opt('--fils', 2))) }, async () => {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.addInitScript(a => {
    Math.random = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  }, Number(opt('--llavor', 1)));
  for (let t; (t = cua.shift());) {
    try { resum[t] = await grava(page, t); } catch (e) { resum[t] = { error: String(e.message ?? e).slice(0, 300) }; }
    const r = resum[t];
    console.log(`${t}: ${r.error ? 'ERROR ' + r.error : `${r.durada} s${r.acabada ? '' : ' (tallada)'}${r.errors.length ? ` · ${r.errors.length} avisos` : ''}`}`);
  }
}));
await browser.close();

const llegeix = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
const fi = path.join(out, 'quadres', 'index.json'), fg = path.join(out, 'gravacio.json');
fs.writeFileSync(fi, JSON.stringify({ ...llegeix(fi), ...Object.fromEntries(Object.entries(resum).filter(([, r]) => r.quadres).map(([t, r]) => [t, r.quadres])) }));
fs.writeFileSync(fg, JSON.stringify({ ...llegeix(fg), ...resum }, null, 1));
const mal = Object.values(resum).filter(r => r.error).length;
console.log(`${tipus.length - mal} de ${tipus.length} gravades a ${out}`);
process.exit(mal ? 1 : 0);
