// Banc de proves de fluïdesa del mode 3D (Chromium de Playwright, finestra visible).
//   node bench3d.mjs --label base-dev [--base http://localhost:3001] [--player] [--seconds 20]
//                    [--walkers 4] [--no-orbit] [--trace] [--video] [--shot] [--n 10]
//                    [--qs 'shadow=0&ovk=4'] (interruptors de perf.ts) [--profile dm|player] [--tab] [--stacked]
//                    [--spells [--spell-every 2500] [--aim 1500]] (els quiets es llancen màgies del joc, apuntant-les abans --aim ms)
// Obre el DM a /?bench=1, carrega la demo, hi posa N llops i executa `__bench3d.run()` (bucle REAL de
// l'app: ritme, camins, LERP, capa 2D, sincronització). Amb --player obre també /player en una altra
// finestra del mateix navegador (BroadcastChannel) i en mesura el bucle. Escriu
// WORK/evidence/perf/<label>/{dm.json,player.json,trace.json,video/…}.
// Indicadors: sense escanyar finestres tapades ni en segon pla (si no, la mesura no val res).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const has = k => args.includes(k);
const base = opt('--base', 'http://localhost:3001');
const label = opt('--label', 'run');
const seconds = Number(opt('--seconds', 20));
const walkers = Number(opt('--walkers', 4));
const n = Number(opt('--n', 10));
const qs = opt('--qs', '') ? '&' + opt('--qs', '') : '';
const out = path.join(process.env.DIVAS_WORK ?? 'D:/DIVAS/DIVASRPG3D', 'evidence', 'perf', label);
fs.mkdirSync(out, { recursive: true });

function findChrome() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) { const p = path.join(root, d, 'chrome-win64', 'chrome.exe'); if (fs.existsSync(p)) return p; }
  return undefined;
}
const browser = await chromium.launch({
  headless: false, executablePath: process.env.DIVAS_CHROME || findChrome(),
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--force-gpu-mem-available-mb=4096'],
});
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 860 },
  ...(has('--video') ? { recordVideo: { dir: path.join(out, 'video'), size: { width: 1400, height: 860 } } } : {}),
});
// App 3D desada (com si el DM l'hagués triat al menú) i sense la guia de primers passos.
await ctx.addInitScript((CLASSIC) => { try { localStorage.setItem('rpg_3d_v1', CLASSIC ? '0' : '1'); } catch { /* */ } }, has('--classic'));
const dm = await ctx.newPage();

const logs = [];
dm.on('console', m => { const t = m.text(); if (/\[bench3d\]|\[3D\]|error/i.test(t)) logs.push(`dm ${m.type()}: ${t.slice(0, 300)}`); });
await dm.goto(`${base}/?bench=1${qs}`, { waitUntil: 'load' });
await dm.waitForFunction(() => !!window.__bench3d, null, { timeout: 60000 });
await dm.waitForTimeout(1500);
// Demo + N llops (amb pausa: dos clics al mateix mil·lisegon donarien el mateix id).
await dm.evaluate(async ([n, cre]) => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const btn = re => [...document.querySelectorAll('button')].find(x => re.test(x.textContent.trim()));
  btn(/Provar la demo/)?.click(); await sleep(3000);
  btn(/^Biblioteca$/)?.click(); await sleep(800);
  const b = btn(new RegExp(cre));
  for (let i = 0; i < n; i++) { b.click(); await sleep(60); }
  btn(/^En joc$/)?.click();
}, [n, opt('--creature', '^Llop')]);

let player = null;
if (has('--player')) {
  // /player en una finestra pròpia (finestra emergent, com quan el DM l'obre per a la TV) al segon
  // monitor. Amb --tab, en una pestanya de la mateixa finestra (llavors només se'n veu una).
  const url = `${base}/player?perf=1${qs}`;
  if (has('--tab')) { player = await ctx.newPage(); await player.goto(url, { waitUntil: 'load' }); }
  else {
    const [pg] = await Promise.all([ctx.waitForEvent('page'), dm.evaluate(u => { window.open(u, 'divasplayer', 'popup,width=1280,height=720'); }, url)]);
    player = pg; await player.waitForLoadState('load');
    if (!has('--stacked')) {
      const cdp = await ctx.newCDPSession(player);
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: Number(opt('--player-x', 1950)), top: 40, width: 1296, height: 760 } });
    }
  }
  player.on('console', m => { const t = m.text(); if (/\[3D\]|error/i.test(t)) logs.push(`player ${m.type()}: ${t.slice(0, 300)}`); });
  await player.waitForTimeout(3000);
  await dm.bringToFront();
}
// Que els models carreguin.
await dm.waitForTimeout(8000);
const vis = { dm: await dm.evaluate(() => document.visibilityState), player: player ? await player.evaluate(() => document.visibilityState) : null };

const firstKey = await dm.evaluate(() => window.__perf3d && null);
void firstKey;
if (has('--trace')) await browser.startTracing(dm, { path: path.join(out, 'trace.json'), screenshots: false, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink', 'gpu', 'viz', 'benchmark'] });
// Tauleta simulada: CPU n vegades més lenta (--cpu 4), només durant la mesura.
if (opt('--cpu', null)) { const c = await ctx.newCDPSession(dm); await c.send('Emulation.setCPUThrottlingRate', { rate: Number(opt('--cpu')) }); }
const runP = dm.evaluate(o => window.__bench3d.run(o), { walkers, orbit: !has('--no-orbit'), seconds, spells: has('--spells'), spellEvery: Number(opt('--spell-every', 2500)), aim: Number(opt('--aim', 0)) });
// Seqüència de fotogrames tal com els compon Chrome (screencast, fins a 60/s): --frames <s>.
// Es desen a frames/ amb el temps de cada un (frames.json) per muntar-ne una tira.
let shots = null;
if (opt('--frames', null)) {
  const fdir = path.join(out, 'frames'); fs.mkdirSync(fdir, { recursive: true });
  const sc = await ctx.newCDPSession(dm); shots = [];
  sc.on('Page.screencastFrame', async f => {
    const i = shots.length; shots.push({ i, t: f.metadata.timestamp });
    fs.writeFileSync(path.join(fdir, String(i).padStart(4, '0') + '.jpg'), Buffer.from(f.data, 'base64'));
    await sc.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await dm.waitForTimeout(Number(opt('--frames-at', 3000)));
  await sc.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 });
  await dm.waitForTimeout(Number(opt('--frames')) * 1000);
  await sc.send('Page.stopScreencast');
  fs.writeFileSync(path.join(fdir, 'frames.json'), JSON.stringify(shots));
}
// El jugador mesura el mateix interval i segueix el mateix llop.
if (player) {
  await dm.waitForTimeout(1600);
  const track = await dm.evaluate(() => window.__perf3d.track);
  await player.evaluate(t => window.__perf3d.start(t), track);
}
// Perfil de CPU (JS) d'una de les pàgines: --profile dm|player → profile_<pàgina>.json + top de funcions.
let prof = null;
if (opt('--profile', null)) {
  const pg = opt('--profile') === 'player' ? player : dm;
  prof = await ctx.newCDPSession(pg);
  await prof.send('Profiler.enable');
  await prof.send('Profiler.setSamplingInterval', { interval: 200 });
  await prof.send('Profiler.start');
}
const rep = await runP;
if (prof) {
  const { profile } = await prof.send('Profiler.stop');
  fs.writeFileSync(path.join(out, `profile_${opt('--profile')}.cpuprofile`), JSON.stringify(profile));
  // Temps propi per funció (mostres × interval).
  const self = new Map(); const byId = new Map(profile.nodes.map(nd => [nd.id, nd]));
  const dts = profile.timeDeltas; let total = 0;
  profile.samples.forEach((id, i) => { const nd = byId.get(id); const k = `${nd.callFrame.functionName || '(anon)'} ${nd.callFrame.url.split('/').pop()}:${nd.callFrame.lineNumber}`; const d = (dts[i] ?? 0) / 1000; self.set(k, (self.get(k) ?? 0) + d); total += d; });
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
  fs.writeFileSync(path.join(out, `profile_${opt('--profile')}_top.txt`), top.join('\n'));
  console.error(top.join('\n'));
}
let prep = null;
if (player) prep = await player.evaluate(() => { window.__perf3d.stop(); return window.__perf3dReport(); });
if (has('--trace')) await browser.stopTracing();
// Sèries crues del token seguit (per a les gràfiques de fluïdesa).
const raw = await dm.evaluate(() => window.__perf3d.frames.map(f => ({ t: +f.t.toFixed(2), dt: +(f.dt * 1000).toFixed(2), tick: +f.tick.toFixed(2), ov: +f.overlay.toFixed(2), r: +f.render.toFixed(2), g: f.gpu == null ? null : +f.gpu.toFixed(2), tr: f.track })));
const praw = player ? await player.evaluate(() => window.__perf3d.frames.map(f => ({ t: +f.t.toFixed(2), tr: f.track }))) : null;
if (has('--shot')) { await dm.screenshot({ path: path.join(out, 'dm.png') }); if (player) await player.screenshot({ path: path.join(out, 'player.png') }); }
fs.writeFileSync(path.join(out, 'dm.json'), JSON.stringify({ label, base, seconds, walkers, n, vis, report: rep, logs }, null, 1));
fs.writeFileSync(path.join(out, 'dm_frames.json'), JSON.stringify(raw));
if (player) { fs.writeFileSync(path.join(out, 'player.json'), JSON.stringify(prep, null, 1)); fs.writeFileSync(path.join(out, 'player_frames.json'), JSON.stringify(praw)); }
console.log(JSON.stringify({ label, vis, dm: rep, player: prep }, null, 1));
await ctx.close();
await browser.close();
