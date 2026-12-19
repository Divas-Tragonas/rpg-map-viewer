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
 */
import type { DMRefs } from '@/hooks/useDMRefs';
import { perf3d, perfReport } from './perf';
import { setCam3D, view3d } from './bridge';

interface Walker { key: string; pts: { x: number; y: number }[]; leg: number; restUntil: number }
interface BenchState {
  walkers: Walker[]; orbit: boolean; until: number; lastT: number; pause: number;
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

function run(o: { walkers?: number; orbit?: boolean; seconds?: number; pause?: number; cells?: number } = {}): Promise<Record<string, unknown>> {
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
  st = { walkers, orbit: o.orbit ?? true, until: now + 1500 + (o.seconds ?? 20) * 1000, lastT: now, pause: o.pause ?? 1000, resolve: null };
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
  if (now > st.until) {
    perf3d.stop();
    const rep = perfReport();
    console.log('[bench3d]', JSON.stringify(rep));
    const r = st.resolve;
    st = null;
    r?.(rep);
  }
}

export function benchInstall(R: DMRefs, broadcast: () => void): () => void {
  host = { R, broadcast };
  const api = { run, stop: () => { st = null; perf3d.stop(); }, report: perfReport };
  (window as unknown as { __bench3d: typeof api }).__bench3d = api;
  return () => { host = null; st = null; };
}
