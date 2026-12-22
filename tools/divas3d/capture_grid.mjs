// Fulla de captures d'un o més models: vistes (front, side, back) × poses (idle, walk, atac) a
// /dev/models3d, amb un sol navegador. Per revisar parts que falten (mans, braços, peus), forats i
// pell que travessa l'equip.
//
//   node capture_grid.mjs <id> [<id> ...] --out <dir> [--base http://localhost:3001]
//
// Escriu <dir>/<id>/<pose>_<vista>.png i <dir>/<id>.png (fulla 3×3 amb sharp).
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'http://localhost:3001');
const out = opt('--out', null);
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!out || !ids.length) { console.error('ús: node capture_grid.mjs <id>... --out <dir>'); process.exit(2); }

const POSES = [['idle', 'slot=idle&t=0'], ['walk', 'slot=walk&t=0.25'], ['atac', 'slot=attack_melee_1&t=0.45']];
const VIEWS = ['front', 'side', 'back'];
const S = 480;

const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const exe = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse()
  .map(d => path.join(root, d, 'chrome-win64', 'chrome.exe')).find(p => fs.existsSync(p)) : undefined;
const browser = await chromium.launch({ headless: true, executablePath: process.env.DIVAS_CHROME || exe, args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: S, height: S } });
page.on('console', m => { if (m.type() === 'error' && m.text().includes('[3D]')) console.log(m.text()); });

for (const id of ids) {
  const dir = path.join(out, id);
  fs.mkdirSync(dir, { recursive: true });
  const tiles = [];
  for (const [pose, q] of POSES) {
    for (const view of VIEWS) {
      const f = path.join(dir, `${pose}_${view}.png`);
      await page.goto(`${base}/dev/models3d?model=${id}&${q}&view=${view}&ui=0&bg=8a8f99`, { timeout: 180000 });
      await page.waitForFunction(() => window.__m3dReady === true, null, { timeout: 180000 });
      await page.waitForTimeout(300);
      await page.screenshot({ path: f });
      tiles.push(f);
    }
  }
  await sharp({ create: { width: S * 3, height: S * 3, channels: 3, background: '#8a8f99' } })
    .composite(tiles.map((f, i) => ({ input: f, left: (i % 3) * S, top: Math.floor(i / 3) * S })))
    .png().toFile(path.join(out, `${id}.png`));
  console.log(`${id}: ${path.join(out, `${id}.png`)}`);
}
await browser.close();
