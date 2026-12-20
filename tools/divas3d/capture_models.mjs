// Captures de verificació de /dev/models3d (Fase 3): vista frontal, 3/4 i un full de contactes
// per slot (t = 0, .25, .5, .75). Fa servir el Chromium de Playwright.
//   node capture_models.mjs <modelId> [--base http://localhost:3001] [--out <dir>] [--headless]
//   node capture_models.mjs <modelId> --shot '<query>' <fitxer.png>   (una sola captura, per revisar detalls)
// Escriu <out>/<model>/front.png, 34.png, slots/<slot>_<t>.png, contact.png (via sharp) i log.txt.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const model = args[0];
if (!model) { console.error('ús: node capture_models.mjs <modelId>'); process.exit(2); }
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'http://localhost:3001');
const outRoot = opt('--out', path.join(process.env.DIVAS_WORK ?? 'D:/GAMES/DIVASRPG3D', 'evidence', 'models'));
const headless = args.includes('--headless');
const out = path.join(outRoot, model);
fs.mkdirSync(path.join(out, 'slots'), { recursive: true });
const log = [];
const say = (s) => { console.log(s); log.push(s); };

function findChrome() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(root, d, 'chrome-win64', 'chrome.exe'); if (fs.existsSync(p)) return p; }
  return undefined;
}
const browser = await chromium.launch({ headless, executablePath: process.env.DIVAS_CHROME || findChrome(), args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
page.on('console', m => { const t = m.text(); if (t.includes('[3D]')) say(`console.${m.type()}: ${t}`); });
page.on('pageerror', e => say(`pageerror: ${e.message}`));

async function shot(query, file) {
  await page.goto(`${base}/dev/models3d?model=${model}&${query}`);
  await page.waitForFunction(() => window.__m3dReady === true, null, { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: file });
}

if (args.includes('--shot')) {
  const i = args.indexOf('--shot');
  await shot(args[i + 1], args[i + 2]);
  await browser.close();
  process.exit(0);
}

await shot('slot=idle&t=0&view=front&ui=0', path.join(out, 'front.png'));
await shot('slot=idle&t=0&view=34&ui=0', path.join(out, '34.png'));
await shot('slot=idle&t=0&view=face&ui=0', path.join(out, 'face.png'));
await shot('slot=idle&t=0&view=34&ui=0', path.join(out, 'thumb_src.png'));
const assetsDir = process.env.DIVAS_ASSETS_DIR ?? path.join(process.env.DIVAS_WORK ?? 'D:/GAMES/DIVASRPG3D', 'assets3d');
fs.mkdirSync(path.join(assetsDir, 'thumbs'), { recursive: true });
await sharp(path.join(out, 'thumb_src.png')).resize(256, 256).webp({ quality: 82 }).toFile(path.join(assetsDir, 'thumbs', model + '.webp'));
say('thumb: thumbs/' + model + '.webp');
await shot('slot=idle&t=0&view=34', path.join(out, 'info.png'));
const info = await page.textContent('[data-testid="m3d-info"]');
say(`info: ${info}`);

const cat = await (await fetch(`${base}/api/a3d/catalog.json`)).json();
const m = cat.models.find(x => x.id === model);
const rig = cat.rigs.find(r => r.id === m.rig);
const slots = Object.keys(rig.slots);
const ts = [0, 0.25, 0.5, 0.75];
const tiles = [];
for (const s of slots) {
  for (const t of ts) {
    const f = path.join(out, 'slots', `${s}_${t}.png`);
    await shot(`slot=${s}&t=${t}&view=34&ui=0`, f);
    tiles.push({ s, t, f });
  }
  say(`slot ${s}: ok`);
}
await browser.close();

// Full de contactes: una fila per slot, 4 columnes, 200 px.
const W = 200, H = 200, LBL = 22;
const rows = slots.length;
const comps = [];
for (let r = 0; r < rows; r++) {
  const lbl = Buffer.from(`<svg width="${W * 4}" height="${LBL}"><rect width="100%" height="100%" fill="#222"/><text x="6" y="16" font-size="15" fill="#fff" font-family="sans-serif">${slots[r]}</text></svg>`);
  comps.push({ input: lbl, left: 0, top: r * (H + LBL) });
  for (let c = 0; c < 4; c++) {
    const tile = tiles[r * 4 + c];
    const buf = await sharp(tile.f).resize(W, H).png().toBuffer();
    comps.push({ input: buf, left: c * W, top: r * (H + LBL) + LBL });
  }
}
await sharp({ create: { width: W * 4, height: rows * (H + LBL), channels: 3, background: '#111' } })
  .composite(comps).png().toFile(path.join(out, 'contact.png'));
say(`contact: ${path.join(out, 'contact.png')} (${rows} slots × 4)`);
fs.writeFileSync(path.join(out, 'log.txt'), log.join('\n') + '\n');
