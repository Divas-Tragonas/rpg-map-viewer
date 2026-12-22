import { describe, it, expect } from 'vitest';
import { closeLoop, seamReport, sampleTrack, loopPeriod, isLoopClip } from '../three/loopSeam.mjs';

type Track = { name: string; kind: 'quat' | 'vec'; times: Float32Array; values: Float32Array };

/** Gir sobre Y d'`a(t)` graus, mostrejat als instants `ts`. */
function rotY(name: string, ts: number[], a: (t: number) => number, flipLast = false): Track {
  const v: number[] = [];
  ts.forEach((t, i) => {
    const h = (a(t) * Math.PI) / 360;
    const q = [0, Math.sin(h), 0, Math.cos(h)];
    v.push(...(flipLast && i === ts.length - 1 ? q.map(x => -x) : q));
  });
  return { name, kind: 'quat', times: Float32Array.from(ts), values: Float32Array.from(v) };
}
function posY(name: string, ts: number[], y: (t: number) => number): Track {
  return { name, kind: 'vec', times: Float32Array.from(ts), values: Float32Array.from(ts.flatMap(t => [0, y(t), 0])) };
}
const keys = (n: number, dt: number) => Array.from({ length: n }, (_, i) => +(i * dt).toFixed(6));
const angleY = (q: number[]) => (2 * Math.atan2(q[1], q[3]) * 180) / Math.PI;

// Idle com el del llop: 7,5 claus/s, cicle de 0,8 s, sense la clau de tancament (com surt de LSLib).
const P = 0.8, dt = P / 6;
const idleTs = keys(6, dt); // 0 … 0,667: la de 0,8 (= la de 0) no hi és
const idle = () => [
  rotY('Spine', idleTs, t => 12 * Math.sin((2 * Math.PI * t) / P)),
  rotY('Head', idleTs, t => 8 * Math.cos((2 * Math.PI * t) / P)),
  posY('Root_M', idleTs, t => 0.9 + 0.02 * Math.sin((2 * Math.PI * t) / P)),
  rotY('Tail_Constant', [0], () => 5),
];

describe('loopSeam: bucles nets', () => {
  it('sap quins clips són bucles', () => {
    for (const c of ['idle', 'idle_combat', 'walk', 'run', 'sprint', 'extra_sprint', 'prone_loop', 'stunned_loop']) expect(isLoopClip(c)).toBe(true);
    for (const c of ['death', 'hit', 'attack_melee_1', 'x:Idle_Fidget_01']) expect(isLoopClip(c)).toBe(false);
    // clips d'un subconjunt d'arma (catàleg rigs[].subconjunts)
    for (const c of ['Sword2H:idle', 'Bow2H:walk', 'Slashing1H+Shield1H:run']) expect(isLoopClip(c)).toBe(true);
    for (const c of ['Sword2H:attack_melee_1', 'x:idle']) expect(isLoopClip(c)).toBe(false);
  });

  it('detecta el salt de l\'idle tal com surt de LSLib', () => {
    const r = seamReport(idle());
    expect(r.ok).toBe(false);
    expect(r.bad).toContain('Spine');
  });

  it('dedueix el període que falta i hi afegeix la clau de tancament', () => {
    expect(loopPeriod(idle(), null).period).toBeCloseTo(P, 4);
    const c = closeLoop(idle());
    expect(c.mode).toBe('clau');
    expect(c.period).toBeCloseTo(P, 4);
    expect(seamReport(c.tracks).ok).toBe(true);
    // La pista acaba al període amb el valor del començament, i la resta de claus no canvien.
    const spine = c.tracks[0];
    expect(spine.times.length).toBe(7);
    expect(angleY(sampleTrack(spine, P))).toBeCloseTo(0, 3);
    expect(angleY(sampleTrack(spine, 2 * dt))).toBeCloseTo(12 * Math.sin((2 * Math.PI * 2 * dt) / P), 3);
    const root = c.tracks[2];
    expect(sampleTrack(root, P)[1]).toBeCloseTo(0.9, 5);
  });

  it('amb la durada de BG3 fa servir aquesta', () => {
    const c = closeLoop(idle(), { period: P });
    expect(c.inferred).toBe(false);
    expect(c.period).toBeCloseTo(P, 5);
    expect(seamReport(c.tracks).ok).toBe(true);
  });

  it('un clip que no tanca (walk del llop, 15°) es corregeix repartint la diferència', () => {
    const W = 1, ts = keys(31, W / 30); // 0 … 1 amb la clau final, però 15° desplaçada
    const walk = [rotY('Leg', ts, t => 25 * Math.sin((2 * Math.PI * t) / W) + 15 * t)];
    expect(seamReport(walk).ok).toBe(false);
    const c = closeLoop(walk);
    expect(c.mode).toBe('deriva');
    expect(c.period).toBeCloseTo(W, 4);
    const leg = c.tracks[0];
    expect(angleY(sampleTrack(leg, W))).toBeCloseTo(angleY(sampleTrack(leg, 0)), 2);
    expect(seamReport(c.tracks).ok).toBe(true);
    // A mig cicle la correcció és la meitat.
    expect(angleY(sampleTrack(leg, 0.5))).toBeCloseTo(0, 0);
  });

  it('un bucle que ja tanca no es toca (i passar-lo dos cops no canvia res)', () => {
    const ts = keys(25, 1 / 24);
    const ok = [rotY('Spine', ts, t => 10 * Math.sin(2 * Math.PI * t)), posY('Root_M', ts, t => 0.02 * Math.cos(2 * Math.PI * t))];
    const c = closeLoop(ok);
    expect(c.mode).toBe('tancat');
    expect(c.tracks).toBe(ok);
    expect(seamReport(ok).ok).toBe(true);
    const twice = closeLoop(closeLoop(idle()).tracks);
    expect(twice.mode).toBe('tancat');
  });

  it('un quaternió amb el signe girat a l\'última clau no és un salt', () => {
    const ts = keys(25, 1 / 24);
    const t = [rotY('Spine', ts, x => 10 * Math.sin(2 * Math.PI * x), true)];
    expect(seamReport(t).ok).toBe(true);
    expect(closeLoop(t).mode).toBe('tancat');
  });

  it('un clip quiet (totes les pistes constants) passa', () => {
    const t = [rotY('A', [0, 0.5, 1], () => 3), posY('B', [0], () => 1)];
    expect(seamReport(t).ok).toBe(true);
    expect(closeLoop(t).mode).toBe('tancat');
  });
});

describe('loopSeam a l\'app (loader.ts)', () => {
  it('tanca en carregar un clip de three.js d\'una llibreria d\'abans', async () => {
    const THREE = await import('three');
    const { closedLoopClip } = await import('../three/loader');
    const [spine, , root] = idle();
    const clip = new THREE.AnimationClip('idle', -1, [
      new THREE.QuaternionKeyframeTrack('Spine.quaternion', spine.times, spine.values),
      new THREE.VectorKeyframeTrack('Root_M.position', root.times, root.values),
    ]);
    expect(clip.duration).toBeCloseTo(4 * dt + dt, 4); // 0,667: l'última clau
    const rig = { id: 'T', hi: '', lo: '', slots: {}, velocitats: {}, impacte: {}, durades: {}, extres: [] };
    const fixed = closedLoopClip(clip, rig);
    expect(fixed.duration).toBeCloseTo(P, 4);
    expect(fixed.tracks[0]).toBeInstanceOf(THREE.QuaternionKeyframeTrack);
    expect(fixed.tracks[0].times.length).toBe(7);
    // Ja tancat: el mateix clip, sense còpia.
    expect(closedLoopClip(fixed, rig)).toBe(fixed);
  });
});
