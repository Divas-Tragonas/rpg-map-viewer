// Resum d'una o més passades del banc: node summ.mjs <label>...
import fs from 'node:fs';
const W = 'D:/GAMES/DIVASRPG3D/evidence/perf/';
const s = r => r && ({ fps: r.fpsMean, low1: r.fpsLow1, p95: r.frameMs.p95, p99: r.frameMs.p99, jit: r.jitterMs.mean, late: r.lateFrames, cpu: r.cpuMs.tick, rnd: r.cpuMs.render, gpu: r.gpuMs.mean, calls: r.drawCalls, tris: r.triangles,
  trk: r.track && { cv: r.track.speed.cv, v: r.track.speed.mean, slide: r.track.footSlide && [r.track.footSlide.p05, r.track.footSlide.mean, r.track.footSlide.p95, r.track.footSlide.off15], lag: r.track.lagM, pose: r.track.poseDeg, acc95: r.track.accelP95, ch: r.track.clipChanges, rs: r.track.clipRestarts } });
for (const l of process.argv.slice(2)) {
  const d = JSON.parse(fs.readFileSync(W + l + '/dm.json'));
  let p = null; try { p = JSON.parse(fs.readFileSync(W + l + '/player.json')); } catch { /* */ }
  console.log(l, JSON.stringify({ dm: s(d.report), pl: s(p) }));
}
