// Diagnòstic: dues pàgines del mateix navegador (com DM + /player) — són finestres o pestanyes, i
// quin ritme de rAF rep cadascuna (sense l'app: una pàgina buida que només compta rAF).
//   node bench_windows.mjs [--webgl]   (--webgl: cada pàgina pinta un WebGL pesat a cada rAF)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const dir = fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse()[0];
const browser = await chromium.launch({ headless: false, executablePath: path.join(root, dir, 'chrome-win64', 'chrome.exe'),
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const ctx = await browser.newContext({ viewport: { width: 900, height: 600 } });
const html = `<canvas id=c width=900 height=600></canvas><script>
const webgl=${process.argv.includes('--webgl')};let gl=webgl&&c.getContext('webgl2');
window.ts=[];window.wid=Math.random();function f(t){ts.push(t); if(gl){for(let i=0;i<200;i++){gl.clearColor(Math.random(),0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);}} requestAnimationFrame(f);} requestAnimationFrame(f);</script>`;
const pages = [];
const two = !process.argv.includes('--one');
for (let i = 0; i < (two ? 2 : 1); i++) { const p = await ctx.newPage(); await p.setContent(html); pages.push(p);
  if (i === 1 && !process.argv.includes('--same')) { const cdp = await ctx.newCDPSession(p); const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 1950, top: 40, width: 940, height: 700 } }); } }
await pages[0].waitForTimeout(5000);
for (const [i, p] of pages.entries()) {
  const r = await p.evaluate(() => { const t = window.ts.slice(-200); const iv = t.slice(1).map((x, i) => x - t[i]); iv.sort((a, b) => a - b);
    return { vis: document.visibilityState, focus: document.hasFocus(), screenX: window.screenX, screenY: window.screenY, outerW: window.outerWidth, medianMs: iv[iv.length >> 1] }; });
  console.log('page', i, JSON.stringify(r));
}
await browser.close();
