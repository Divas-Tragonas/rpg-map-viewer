import { describe, it, expect } from 'vitest';
import { evalCurve, sampleCurve, alignQuats, controlsFromKeys } from '../three/grannyCurve.mjs';

const rotY = (deg: number) => { const h = (deg * Math.PI) / 360; return [0, Math.sin(h), 0, Math.cos(h)]; };
const angY = (q: ArrayLike<number>) => (2 * Math.atan2(q[1], q[3]) * 180) / Math.PI;
const qAngle = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180) / Math.PI;

describe('evalCurve (convenció de Granny: knots[i] amb controls[i], extrems pinçats)', () => {
  const knots = [0, 0, 0.3, 0.7, 1.0];
  const K = (i: number) => knots[Math.min(Math.max(i, 0), knots.length - 1)];

  it('reprodueix una recta si els controls són a les abscisses de Greville', () => {
    // grau 2: el control i «viu» a (K(i) + K(i+1)) / 2 → la corba és exactament t
    const controls = knots.flatMap((_, i) => [(K(i) + K(i + 1)) / 2, 0, 0]);
    for (const t of [0, 0.05, 0.3, 0.42, 0.7, 0.99, 1]) {
      expect(evalCurve({ knots, controls, dim: 3, degree: 2 }, t)[0]).toBeCloseTo(t, 6);
    }
  });

  it('comença al primer control i acaba a l\'últim; fora de rang, els extrems', () => {
    const controls = [1, 0, 0, 5, 0, 0, -2, 0, 0, 3, 0, 0, 7, 0, 0];
    const c = { knots, controls, dim: 3, degree: 2 };
    expect(evalCurve(c, 0)[0]).toBeCloseTo(1, 6);
    expect(evalCurve(c, 1)[0]).toBeCloseTo(7, 6);
    expect(evalCurve(c, -1)[0]).toBeCloseTo(1, 6);
    expect(evalCurve(c, 2)[0]).toBeCloseTo(7, 6);
  });

  it('controls iguals → constant; grau 0 → graó; un sol knot → constant', () => {
    expect(evalCurve({ knots, controls: knots.flatMap(() => [2, 3, 4]), dim: 3, degree: 2 }, 0.55)).toEqual([2, 3, 4].map(x => expect.closeTo(x, 9)));
    expect(evalCurve({ knots: [0, 0.5, 1], controls: [1, 0, 0, 2, 0, 0, 3, 0, 0], dim: 3, degree: 0 }, 0.6)[0]).toBe(2);
    expect(evalCurve({ knots: [0], controls: [9, 8, 7], dim: 3, degree: 2 }, 0.4)).toEqual([9, 8, 7]);
  });

  it('la corba no passa pels controls del mig (no són mostres): queda per dins del polígon', () => {
    const controls = [0, 0, 0, 10, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0, 0];
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => evalCurve({ knots, controls, dim: 3, degree: 2 }, i / 100)[0]));
    expect(peak).toBeLessThan(10);
    expect(peak).toBeGreaterThan(3);
  });
});

describe('sampleCurve', () => {
  // canell del llop (forma real): knots cada ~0,17–0,33 s, i un control repetit a 0,0021 s amb 2,2° de diferència
  const knots = [0, 0.0021, 0.1686, 0.3351, 0.5017, 0.6682, 1.0013, 1.3344, 1.6675, 2.0005, 2.3336, 2.6667];
  const degs = [0, 2.2, 6, 14, 16, 12, 2, -1, 8, 15, 6, 0];
  const controls = degs.flatMap((d, i) => (i === 5 ? rotY(d).map(x => -x) : rotY(d))); // un signe girat

  it('claus uniformes a 60 Hz de 0 a la durada (incloses), quaternions unitaris i alineats', () => {
    const s = sampleCurve({ knots, controls, kind: 'quat', degree: 2 }, 2.6667);
    const n = s.times.length;
    expect(s.times[0]).toBe(0);
    expect(s.times[n - 1]).toBeCloseTo(2.6667, 5);
    expect(n).toBe(Math.ceil(2.6667 * 60) + 1);
    for (let i = 0; i < n; i++) {
      const q = s.values.subarray(i * 4, i * 4 + 4);
      expect(Math.hypot(...q)).toBeCloseTo(1, 5);
      if (i) expect(q[0] * s.values[i * 4 - 4] + q[1] * s.values[i * 4 - 3] + q[2] * s.values[i * 4 - 2] + q[3] * s.values[i * 4 - 1]).toBeGreaterThan(0);
    }
  });

  it('sense salts: ni el control repetit de 0,0021 s ni les claus fan saltar la velocitat', () => {
    const s = sampleCurve({ knots, controls, kind: 'quat', degree: 2 }, 2.6667);
    const q = (i: number) => s.values.subarray(i * 4, i * 4 + 4);
    const dt = s.times[1] - s.times[0];
    let maxStep = 0, maxDW = 0, prevW = 0;
    for (let i = 1; i < s.times.length; i++) {
      const step = qAngle(q(i - 1), q(i));
      maxStep = Math.max(maxStep, step);
      const w = (angY(q(i)) - angY(q(i - 1))) / dt;
      if (i > 1) maxDW = Math.max(maxDW, Math.abs(w - prevW));
      prevW = w;
    }
    // el polígon de control salta 2,2° en 2 ms (1.000 °/s); la corba, menys d'1° per fotograma
    expect(maxStep).toBeLessThan(1);
    // canvi de velocitat entre fotogrames petit (el polígon: desenes de °/s a cada clau)
    expect(maxDW).toBeLessThan(6);
  });

  it('vectors: mateixa mida i extrems', () => {
    const s = sampleCurve({ knots: [0, 0.5, 1], controls: [0, 0, 0, 1, 2, 3, 0, 0, 1], kind: 'vec', degree: 2 }, 1, 30);
    expect(s.times.length).toBe(31);
    expect(Array.from(s.values.subarray(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(s.values.subarray(90, 93)).map(x => +x.toFixed(6))).toEqual([0, 0, 1]);
  });
});

describe('alignQuats', () => {
  it('posa cada control al mateix hemisferi que l\'anterior', () => {
    const a = alignQuats([...rotY(10), ...rotY(20).map(x => -x), ...rotY(30)]);
    expect(a[7]).toBeGreaterThan(0);
    expect(a[11]).toBeGreaterThan(0);
  });
});

describe('controlsFromKeys (controls que LSLib no escriu)', () => {
  it('recupera el control d\'un knot repetit amb la transformació del conform', () => {
    // GR2: knots [0, 0, 0.5, 1]; LSLib en desa 3 claus (es queda l'últim dels dos de t = 0)
    const gr2 = { knots: [0, 0, 0.5, 1], controls: [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0] };
    // el conform hi ha sumat (10, 0, 0)
    const r = controlsFromKeys([0, 0.5, 1], [11, 0, 0, 12, 0, 0, 13, 0, 0], 'vec', gr2);
    expect(r.restored).toBe(1);
    expect(r.knots).toEqual([0, 0, 0.5, 1]);
    expect(r.controls).toEqual([10, 0, 0, 11, 0, 0, 12, 0, 0, 13, 0, 0]);
  });

  it('quaternions: hi aplica la rotació de diferència', () => {
    const gr2 = { knots: [0, 0, 1], controls: [...rotY(0), ...rotY(5), ...rotY(9)] };
    const conf = (d: number) => rotY(d + 30);
    const r = controlsFromKeys([0, 1], [...conf(5), ...conf(9)], 'quat', gr2);
    expect(r.restored).toBe(1);
    expect(angY(r.controls.slice(0, 4))).toBeCloseTo(30, 4);
  });

  it('knot desplaçat per LSLib (temps compartit amb la rotació): es torna el knot del GR2', () => {
    const gr2 = { knots: [0, 0, 0.0669, 0.1004], controls: [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0] };
    const r = controlsFromKeys([0, 0.0687, 0.1004], [1, 0, 0, 2, 0, 0, 3, 0, 0], 'vec', gr2);
    expect(r.matched).toBe(true);
    expect(r.knots).toEqual([0, 0, 0.0669, 0.1004]);
    expect(r.controls).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
  });

  it('sense GR2 o si no casa, les claus tal qual', () => {
    expect(controlsFromKeys([0, 1], [1, 0, 0, 2, 0, 0], 'vec', null).restored).toBe(0);
    const r = controlsFromKeys([0, 0.7], [1, 0, 0, 2, 0, 0], 'vec', { knots: [0, 0, 0.5], controls: new Array(9).fill(0) });
    expect(r.matched).toBe(false);
    expect(r.knots).toEqual([0, 0.7]);
  });
});
