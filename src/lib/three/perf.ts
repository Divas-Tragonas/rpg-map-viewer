/**
 * Mode 3D: mesura de rendiment i de FLUÏDESA (banc de proves, `?bench=1` o `?perf=1`, o
 * `window.__perf3d.start()`). Apagat no fa res (un `if` per fotograma).
 *
 * Per a cada fotograma pintat desa: instant, CPU del tick sencer, de la capa 2D projectada, de
 * l'escena (sense el render), del mixer, del `renderer.render` (inclou pujar textures), GPU
 * (EXT_disjoint_timer_query_webgl2, asíncron), `dt` donat als mixers i, per al token seguit, la
 * posició del model, la velocitat, el timeScale i el temps del clip. A més es compten TOTS els
 * callbacks de rAF (per saber quants fotogrames del monitor es salta el ritme de l'app).
 */
export interface TrackRec { x: number; z: number; ts: number; clip: string; at: number; dur: number; native: number; lag?: number; pose?: number }
export interface FrameRec {
  t: number; tick: number; overlay: number; scene: number; mixer: number; render: number; dt: number;
  gpu: number | null; calls: number; tris: number; track: TrackRec | null; loop: 'dm' | 'player';
}

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;

/**
 * Interruptors de diagnòstic (només per URL, per al banc): `shadow=0`, `q=lo|hi`, `pr=<pixelRatio>`,
 * `aa=0` (sense MSAA), `ov=0` (la capa 2D no es torna a pujar), `gq=0` (sense temporitzador de GPU),
 * `ovcs=1` (capa 2D en sRGB, el camí lent d'abans), `ovk=<n>` (capa 2D n vegades més gran, per
 * simular un mapa gran). Serveixen per mesurar què pesa; els valors per defecte de l'app no canvien.
 */
export const knobs = {
  shadow: q?.get('shadow') !== '0',
  quality: (q?.get('q') as 'hi' | 'lo' | null) ?? null,
  pixelRatio: q?.get('pr') ? Number(q.get('pr')) : null,
  aa: q?.get('aa') !== '0',
  overlay: q?.get('ov') !== '0',
  gpuTimer: q?.get('gq') !== '0',
  ovSrgb: q?.get('ovcs') === '1',
  stepInterp: q?.get('interp') === 'step',
  ovScale: q?.get('ovk') ? Number(q.get('ovk')) : 1,
  /** `?cloth=0`: sense roba simulada (comparar; v6.78). */
  cloth: q?.get('cloth') !== '0',
};

export const perf3d = {
  on: !!q && (q.has('bench') || q.has('perf')),
  frames: [] as FrameRec[],
  rafs: [] as number[],
  track: null as string | null,
  cur: null as FrameRec | null,
  tickStart: 0,
  sceneStart: 0,
  info: {} as Record<string, unknown>,
  start(track?: string) { this.frames = []; this.rafs = []; this.on = true; if (track) this.track = track; },
  stop() { this.on = false; },
};

if (typeof window !== 'undefined') (window as unknown as { __perf3d: typeof perf3d }).__perf3d = perf3d;

/** Callback de rAF (tant si es pinta com si no). */
export function perfRaf(): void {
  if (perf3d.on) perf3d.rafs.push(performance.now());
}

/** Comença un fotograma que SÍ es pinta. */
export function perfFrameStart(loop: 'dm' | 'player'): void {
  if (!perf3d.on) return;
  const now = performance.now();
  perf3d.tickStart = now;
  perf3d.cur = { t: now, tick: 0, overlay: 0, scene: 0, mixer: 0, render: 0, dt: 0, gpu: null, calls: 0, tris: 0, track: null, loop };
}

/** La capa 2D ja és pintada (de l'inici del tick fins a `finish3D`). */
export function perfOverlayDone(): void {
  const c = perf3d.cur; if (!c) return;
  c.overlay = performance.now() - perf3d.tickStart;
}

export function perfFrameEnd(): void {
  const c = perf3d.cur; if (!c) return;
  c.tick = performance.now() - perf3d.tickStart;
  perf3d.frames.push(c);
  perf3d.cur = null;
  if (perf3d.frames.length > 20000) perf3d.frames.splice(0, 5000);
}

// ── estadística ──────────────────────────────────────────────────────────────────────────────
function pct(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
}
const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const std = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const r2 = (x: number) => Math.round(x * 100) / 100;

export function perfReport(): Record<string, unknown> {
  const f = perf3d.frames;
  if (f.length < 3) return { error: 'pocs fotogrames' };
  const iv = f.slice(1).map((x, i) => x.t - f[i].t);
  const ri = perf3d.rafs.slice(1).map((x, i) => x - perf3d.rafs[i]);
  const refresh = pct(ri, 0.5);
  const dur = (f[f.length - 1].t - f[0].t) / 1000;
  const fpsSeries = iv.map(x => 1000 / x);
  // «Fotograma tard»: l'interval entre dos fotogrames pintats és més d'1,5 vegades el del monitor.
  const late = iv.filter(x => x > refresh * 1.5).length;
  // Irregularitat: diferència entre intervals consecutius (un ritme 33-16-33-16 té mitjana bona i és horrible).
  const jitter = iv.slice(1).map((x, i) => Math.abs(x - iv[i]));
  const gpu = f.map(x => x.gpu).filter((x): x is number => x != null);
  // ── fluïdesa del token seguit ──
  const tr = f.filter(x => x.track);
  const sp: number[] = [], slide: number[] = [], steps: number[] = [];
  let restarts = 0, walkFrames = 0, clipChanges = 0, prevClip = '';
  const accel: number[] = [];
  const lag = tr.map(x => x.track!.lag ?? 0);
  // Gir per fotograma de l'os de la pota mentre camina: fotogrames quiets (STEP) i variació.
  const pose = tr.filter(x => x.track!.clip !== 'idle' && x.track!.clip !== 'idle_combat').map(x => x.track!.pose ?? 0).slice(1);
  for (let i = 1; i < tr.length; i++) {
    const a = tr[i - 1].track!, b = tr[i].track!;
    const dt = (tr[i].t - tr[i - 1].t) / 1000;
    if (dt <= 0) continue;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const v = d / dt;
    if (b.clip !== prevClip) { clipChanges++; prevClip = b.clip; }
    if (b.clip === a.clip && b.at < a.at - 1e-3 && a.at < a.dur * 0.9) restarts++;
    if (v > 0.05) {
      walkFrames++;
      sp.push(v); steps.push(d);
      if (b.native > 0 && (b.clip === 'walk' || b.clip === 'run' || b.clip === 'sprint')) slide.push(v / (b.ts * b.native));
    }
    if (i > 1) {
      const a0 = tr[i - 2].track!, dt0 = (tr[i - 1].t - tr[i - 2].t) / 1000;
      if (dt0 > 0) accel.push(Math.abs(v - Math.hypot(a.x - a0.x, a.z - a0.z) / dt0) / ((dt + dt0) / 2));
    }
  }
  return {
    frames: f.length, seconds: r2(dur), refreshMs: r2(refresh), rafs: perf3d.rafs.length,
    fpsMean: r2(f.length / dur), fpsLow1: r2(pct(fpsSeries, 0.01)),
    frameMs: { mean: r2(mean(iv)), p50: r2(pct(iv, 0.5)), p95: r2(pct(iv, 0.95)), p99: r2(pct(iv, 0.99)), max: r2(Math.max(...iv)) },
    jitterMs: { mean: r2(mean(jitter)), p95: r2(pct(jitter, 0.95)) },
    lateFrames: late, lateRatio: r2(late / iv.length),
    cpuMs: {
      tick: r2(mean(f.map(x => x.tick))), tickP95: r2(pct(f.map(x => x.tick), 0.95)),
      overlay2d: r2(mean(f.map(x => x.overlay))), scene: r2(mean(f.map(x => x.scene))),
      mixer: r2(mean(f.map(x => x.mixer))), render: r2(mean(f.map(x => x.render))), renderP95: r2(pct(f.map(x => x.render), 0.95)),
    },
    gpuMs: gpu.length ? { mean: r2(mean(gpu)), p95: r2(pct(gpu, 0.95)), n: gpu.length } : 'no disponible',
    dt: { mean: r2(mean(f.map(x => x.dt * 1000))), p95: r2(pct(f.map(x => x.dt * 1000), 0.95)), max: r2(Math.max(...f.map(x => x.dt * 1000))) },
    drawCalls: Math.round(mean(f.map(x => x.calls))), triangles: Math.round(mean(f.map(x => x.tris))),
    track: perf3d.track && tr.length ? {
      frames: tr.length, walkFrames,
      speed: { mean: r2(mean(sp)), cv: r2(std(sp) / (mean(sp) || 1)) },
      stepCv: r2(std(steps) / (mean(steps) || 1)),
      accelP95: r2(pct(accel, 0.95)),
      footSlide: slide.length ? { mean: r2(mean(slide)), p05: r2(pct(slide, 0.05)), p95: r2(pct(slide, 0.95)), off15: r2(slide.filter(x => Math.abs(x - 1) > 0.15).length / slide.length) } : null,
      lagM: { mean: r2(mean(lag)), max: r2(Math.max(0, ...lag)) },
      poseDeg: pose.length ? { mean: r2(mean(pose)), cv: r2(std(pose) / (mean(pose) || 1)), frozen: r2(pose.filter(x => x < 1e-3).length / pose.length) } : null,
      clipRestarts: restarts, clipChanges,
    } : null,
    info: perf3d.info,
  };
}

if (typeof window !== 'undefined') (window as unknown as { __perf3dReport: typeof perfReport }).__perf3dReport = perfReport;
