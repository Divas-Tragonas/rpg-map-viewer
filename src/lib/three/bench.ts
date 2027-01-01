/**
 * Mode 3D: banc de proves de fluïdesa (`/?bench=1`, només amb aquest paràmetre). Fa servir el
 * bucle REAL del DM (ritme, camins, LERP, capa 2D, sincronització amb /player), no una escena a part.
 *
 *   __bench3d.run({ walkers: 4, orbit: true, seconds: 20 })  → a la consola, i `__perf3dReport()`
 *
 * Necessita un mapa obert i enemics a l'escena (p. ex. la demo + 10 llops). Col·loca els enemics
 * al centre del mapa: els `walkers` primers fan una volta quadrada de 3 caselles per costat
 * (camí com el del sistema de torns, amb 1 s quiets a cada cantonada: arrencar i aturar-se), la
 * resta es queden quiets. `orbit`: la càmera fa una volta lenta.
 * `spells` (v7.68): cada `spellEvery` ms un dels quiets llança una màgia a un altre, per ordre de
 * `BENCH_SPELLS` (les del joc, les més pesades primer), com si ho fes el DM: mesura el 3D amb màgies. `aim` (ms):
 * abans de llançar-la, l'apunta aquesta estona, com el DM (el 3D la prepara mentre s'apunta).
 */
import type { DMRefs } from '@/hooks/useDMRefs';
import { perf3d, perfReport } from './perf';
import { setCam3D, view3d } from './bridge';

interface Walker { key: string; pts: { x: number; y: number }[]; leg: number; restUntil: number }
/** Màgies del banc (tipus de `GAME_FX_TYPES`, escrits aquí perquè el banc no arrossegui el motor 3D). */
const BENCH_SPELLS = ['fireball', 'lightning', 'cloud', 'thunder', 'ray_of_frost', 'magic_missile', 'entangle', 'hold',
  'breath_fire', 'burning_hands', 'grease', 'bless', 'sleep', 'acid_arrow', 'sacred_flame', 'vanish'];

interface BenchState {
  walkers: Walker[]; orbit: boolean; until: number; lastT: number; pause: number;
  spells: { every: number; aim: number; next: number; i: number; casters: string[]; cast: { t: number; type: string }[]; aiming: number } | null;
  resolve: ((r: Record<string, unknown>) => void) | null;
}

let host: { R: DMRefs; broadcast: () => void } | null = null;
let st: BenchState | null = null;

export function benchEnabled(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('bench');
}

function moveTo(key: string, to: { x: number; y: number }): void {
  const R = host!.R;
  const from = R.rPos.current[key];
  if (from) {
    R.rMovePath.current[key] = { pts: [{ x: from.x, y: from.y }, { ...to }], t: 0 };
    R.visualPosRef.current[key] = { x: from.x, y: from.y };
  }
  R.rPos.current = { ...R.rPos.current, [key]: { ...to } };
  host!.broadcast();
}

function spellPts(from: string, to: string): { x: number; y: number }[] | null {
  const R = host!.R, a = R.rPos.current[from], b = R.rPos.current[to];
  if (!a || !b) return null;
  const rad = (k: string) => R.rTokenSizeOverride.current[k] ?? 22;
  return [{ x: a.x + rad(from), y: a.y + rad(from) }, { x: b.x + rad(to), y: b.y + rad(to) }];
}

/** Apuntar com el DM (`spellPreview`): el 3D la prepara mentre dura, aquí i a la pantalla de jugador. */
function aimSpell(type: string, from: string, to: string): void {
  const p = spellPts(from, to); if (!p) return;
  host!.R.rSpellPreview.current = { mode: 'line', start: p[0], end: p[1], spellType: type };
}

function castSpell(type: string, from: string, to: string): void {
  const R = host!.R, pts = spellPts(from, to);
  R.rSpellPreview.current = null;
  if (!pts) return;
  const sp = { id: `bench_${performance.now().toFixed(0)}`, type: type as import('@/types').Spell['type'], points: pts, startTime: performance.now() };
  R.rActiveSpells.current = [...R.rActiveSpells.current.filter(s => performance.now() - s.startTime < 15000), sp];
  R.bcRef.current?.postMessage({ type: 'SPELL', spell: { ...sp, startTime: 0 } });
}

function run(o: { walkers?: number; orbit?: boolean; seconds?: number; pause?: number; cells?: number; spells?: boolean; spellEvery?: number; aim?: number } = {}): Promise<Record<string, unknown>> {
  if (!host) return Promise.resolve({ error: 'sense DM' });
  const R = host.R;
  const keys = R.rLibEnemies.current.map(e => `lib_${e.id}`);
  if (!keys.length) return Promise.resolve({ error: 'cap enemic a l\'escena' });
  const media = R.mediaRef.current as HTMLImageElement | null;
  const mw = media?.naturalWidth || 1920, mh = media?.naturalHeight || 1080;
  const gs = R.rGridSize.current > 0 ? R.rGridSize.current : 70;
  const cx = mw / 2, cy = mh / 2;
  const nw = Math.min(o.walkers ?? 4, keys.length);
  const side = (o.cells ?? 3) * gs;
  const walkers: Walker[] = [];
  const pos = { ...R.rPos.current };
  keys.forEach((k, i) => {
    if (i < nw) {
      // Quadrats separats, un per caminant, a l'esquerra del centre.
      const ox = cx - 2.2 * side + (i % 2) * 1.6 * side, oy = cy - 1.6 * side + Math.floor(i / 2) * 1.6 * side;
      const pts = [{ x: ox, y: oy }, { x: ox + side, y: oy }, { x: ox + side, y: oy + side }, { x: ox, y: oy + side }];
      pos[k] = { ...pts[0] };
      walkers.push({ key: k, pts, leg: 0, restUntil: 0 });
    } else {
      const j = i - nw;
      pos[k] = { x: cx + 1.2 * gs + (j % 3) * 1.3 * gs, y: cy - 1.5 * gs + Math.floor(j / 3) * 1.3 * gs };
    }
  });
  R.rPos.current = pos;
  for (const k of keys) { delete R.rMovePath.current[k]; delete R.visualPosRef.current[k]; }
  host.broadcast();
  const now = performance.now();
  const still = keys.slice(nw);
  st = { walkers, orbit: o.orbit ?? true, until: now + 1500 + (o.seconds ?? 20) * 1000, lastT: now, pause: o.pause ?? 1000, resolve: null,
    spells: o.spells && still.length >= 2 ? { every: o.spellEvery ?? 2500, aim: o.aim ?? 0, next: now + 2000, i: 0, casters: still, cast: [], aiming: 0 } : null };
  // 1,5 s perquè els models carreguin i es col·loquin; després es comença a mesurar.
  for (const w of walkers) w.restUntil = now + 1500;
  setTimeout(() => perf3d.start(walkers[0]?.key ?? keys[0]), 1500);
  return new Promise(res => { st!.resolve = res; });
}

/** Un pas del banc (cada callback de rAF del DM, abans del ritme). */
export function benchStep(now: number): void {
  if (!st || !host) return;
  const dt = Math.min(0.1, (now - st.lastT) / 1000);
  st.lastT = now;
  if (st.orbit) setCam3D({ yaw: view3d.cam.yaw + dt * 0.12 });
  for (const w of st.walkers) {
    if (host.R.rMovePath.current[w.key]) continue;       // encara camina
    if (!w.restUntil) { w.restUntil = now + st.pause; continue; }
    if (now < w.restUntil) continue;
    w.restUntil = 0;
    w.leg = (w.leg + 1) % w.pts.length;
    moveTo(w.key, w.pts[w.leg]);
  }
  const sp = st.spells;
  if (sp && sp.aim > 0 && !sp.aiming && now >= sp.next - sp.aim) {
    const n = sp.casters.length;
    sp.aiming = 1; aimSpell(BENCH_SPELLS[sp.i % BENCH_SPELLS.length], sp.casters[sp.i % n], sp.casters[(sp.i + 1 + Math.floor(n / 2)) % n]);
  }
  if (sp && now >= sp.next) {
    const type = BENCH_SPELLS[sp.i % BENCH_SPELLS.length], n = sp.casters.length;
    sp.aiming = 0;
    castSpell(type, sp.casters[sp.i % n], sp.casters[(sp.i + 1 + Math.floor(n / 2)) % n]);
    sp.cast.push({ t: perf3d.frames.length ? now - perf3d.frames[0].t : 0, type });
    sp.i++; sp.next = now + sp.every;
  }
  if (now > st.until) {
    perf3d.stop();
    const rep: Record<string, unknown> = { ...perfReport() };
    if (sp) rep.spells = spellSlices(sp.cast, sp.every);
    console.log('[bench3d]', JSON.stringify(rep));
    const r = st.resolve;
    st = null;
    r?.(rep);
  }
}

/** Pitjors fotogrames (DM) de cada màgia, des que surt fins a la següent. */
function spellSlices(cast: { t: number; type: string }[], every: number) {
  const fr = perf3d.frames, t0 = fr[0]?.t ?? 0;
  return cast.map(c => {
    const d = fr.filter(f => f.t - t0 >= c.t && f.t - t0 < c.t + every).map(f => f.tick);
    const gaps = fr.filter(f => f.t - t0 >= c.t && f.t - t0 < c.t + every).map((f, i, a) => i ? f.t - a[i - 1].t : 0).slice(1);
    const q = (xs: number[], p: number) => xs.length ? [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : 0;
    return { type: c.type, frames: d.length, tickP50: +q(d, 0.5).toFixed(2), tickMax: +Math.max(0, ...d).toFixed(2),
      gapP95: +q(gaps, 0.95).toFixed(1), gapMax: +Math.max(0, ...gaps).toFixed(1) };
  });
}

export function benchInstall(R: DMRefs, broadcast: () => void): () => void {
  host = { R, broadcast };
  const api = { run, stop: () => { st = null; perf3d.stop(); }, report: perfReport };
  (window as unknown as { __bench3d: typeof api }).__bench3d = api;
  return () => { host = null; st = null; };
}
