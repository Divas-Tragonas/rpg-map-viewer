// Captures de la roba simulada (v6.78): una seqüència del model animant-se a /dev/models3d amb la roba i sense
// (`?cloth=0`, només els pesos), en temps real. Fa una tira de fotogrames (abans a dalt, ara a baix) i un GIF.
//   node capture_cloth.mjs <modelId> [--slot walk] [--view side] [--n 10] [--every 100] [--base http://localhost:3001]
//        [--crop x,y,w,h] [--out <dir>] [--headless]
// Escriu <out>/<model>_<slot>_<view>_tira.png i .gif (per defecte a WORK/evidence/roba/).
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const model = args[0];
if (!model) { console.error('ús: node capture_cloth.mjs <modelId> [--slot walk] [--view side]'); process.exit(2); }
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'http://localhost:3001');
const slot = opt('--slot', 'walk'), view = opt('--view', 'side');
const n = Number(opt('--n', 10)), every = Number(opt('--every', 100));
const out = opt('--out', path.join(process.env.DIVAS_WORK ?? 'D:/GAMES/DIVASRPG3D', 'evidence', 'roba'));
const crop = opt('--crop', '150,260,340,300').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });

function findChrome() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(root, d, 'chrome-win64', 'chrome.exe'); if (fs.existsSync(p)) return p; }
  return undefined;
}
const browser = await chromium.launch({ headless: args.includes('--headless'), executablePath: process.env.DIVAS_CHROME || findChrome(), args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
const log = [];
page.on('console', m => { if (m.text().includes('[3D]')) log.push(m.text()); });

async function seq(cloth) {
  log.length = 0;
  await page.goto(`${base}/dev/models3d?model=${model}&slot=${slot}&view=${view}&ui=0${cloth ? '' : '&cloth=0'}`);
  await page.waitForFunction(() => window.__m3dReady === true, null, { timeout: 120000 });
  await page.waitForTimeout(1500);   // que la roba s'assenti i el clip agafi ritme
  const frames = [];
  for (let k = 0; k < n; k++) {
    const t0 = Date.now();
    frames.push(await sharp(await page.screenshot()).extract({ left: crop[0], top: crop[1], width: crop[2], height: crop[3] }).png().toBuffer());
    await page.waitForTimeout(Math.max(0, every - (Date.now() - t0)));
  }
  console.log(cloth ? 'amb roba' : 'sense roba', log.filter(l => /roba/.test(l)).join(' | ') || '(sense missatge de roba)');
  return frames;
}

const before = await seq(false);
const after = await seq(true);
await browser.close();
const [w, h] = [crop[2], crop[3]];
const label = async (txt) => sharp({ create: { width: 120, height: h, channels: 3, background: '#1e1e1e' } })
  .composite([{ input: Buffer.from(`<svg width="120" height="${h}"><text x="8" y="${h / 2}" font-size="20" fill="#ddd" font-family="sans-serif">${txt}</text></svg>`), top: 0, left: 0 }]).png().toBuffer();
const comps = [{ input: await label('pesos'), left: 0, top: 0 }, { input: await label('roba'), left: 0, top: h }];
before.forEach((f, k) => comps.push({ input: f, left: 120 + k * w, top: 0 }));
after.forEach((f, k) => comps.push({ input: f, left: 120 + k * w, top: h }));
const stem = path.join(out, `${model}_${slot}_${view}`);
await sharp({ create: { width: 120 + n * w, height: 2 * h, channels: 3, background: '#1e1e1e' } }).composite(comps).png().toFile(stem + '_tira.png');
// GIF: abans | ara, costat a costat
const pairs = await Promise.all(before.map((f, k) => sharp({ create: { width: 2 * w, height: h, channels: 3, background: '#1e1e1e' } })
  .composite([{ input: f, left: 0, top: 0 }, { input: after[k], left: w, top: 0 }]).png().toBuffer()));
await sharp(pairs, { join: { animated: true } }).gif({ delay: Array(n).fill(every), loop: 0 }).toFile(stem + '.gif');
console.log('tira:', stem + '_tira.png');
console.log('gif:', stem + '.gif');
