import { describe, it, expect } from 'vitest';
import { LOCO, locoRoute, locoStep, newLoco, pickGait, baseSlot, speedFromFeet, type Gait } from '../three/events';

const DT = 1 / 60;

/** Simula el controlador seguint un punt que salta a (tx, 0) i s'hi queda. */
function runTo(tx: number, vMax: number, seconds: number, dt = DT) {
  const s = newLoco(0, 0);
  const v: number[] = [];
  for (let t = 0; t < seconds; t += dt) { locoStep(s, tx, 0, dt, vMax); v.push(s.v); }
  return { s, v };
}

describe('locoStep', () => {
  it('arriba exactament al punt i s’atura', () => {
    const { s } = runTo(3, 4, 3);
    expect(s.x).toBeCloseTo(3, 6);
    expect(s.v).toBe(0);
  });

  it('no passa mai de la velocitat de creuer', () => {
    const { v } = runTo(5, 2.5, 4);
    expect(Math.max(...v)).toBeLessThanOrEqual(2.5 + 1e-9);
  });

  it('acceleració i frenada limitades (sense salts de velocitat)', () => {
    const { v } = runTo(5, 4, 4);
    for (let i = 1; i < v.length; i++) {
      const a = (v[i] - v[i - 1]) / DT;
      // L'últim pas (posar el peu a terra) pot passar a 0 des de molt poc.
      if (v[i] === 0) { expect(v[i - 1]).toBeLessThan(1.3); continue; }
      expect(a).toBeLessThanOrEqual(LOCO.ACCEL + 1e-6);
      expect(a).toBeGreaterThanOrEqual(-LOCO.BRAKE - 1e-6);
    }
  });

  it('no depèn del ritme de fotogrames (30 i 60 fps arriben igual)', () => {
    const a = runTo(4, 3, 3, 1 / 60), b = runTo(4, 3, 3, 1 / 30);
    expect(a.s.x).toBeCloseTo(4, 6);
    expect(b.s.x).toBeCloseTo(4, 6);
    // Temps fins arribar: dins d'un fotograma de 30 fps.
    const tA = a.v.findIndex((x, i) => i > 0 && x === 0) / 60, tB = b.v.findIndex((x, i) => i > 0 && x === 0) / 30;
    expect(Math.abs(tA - tB)).toBeLessThan(1 / 30 + 1e-9);
  });

  it('un salt gran és un teletransport, no una correguda', () => {
    const s = newLoco(0, 0);
    locoStep(s, LOCO.SNAP + 1, 0, DT, 4);
    expect(s.x).toBe(LOCO.SNAP + 1);
    expect(s.v).toBe(0);
  });

  it('segueix un punt que es mou a velocitat constant sense anar a batzegades', () => {
    const s = newLoco(0, 0);
    const v: number[] = [];
    for (let i = 0; i < 240; i++) { locoStep(s, (i + 1) * DT * 2, 0, DT, 4); v.push(s.v); }
    const tail = v.slice(120);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThan(0.05);
    expect(tail[tail.length - 1]).toBeCloseTo(2, 1);
  });
});

describe('pickGait', () => {
  const n = { walk: 1, run: 1.8, sprint: 3.8 };
  it('tria la marxa per la velocitat de creuer, amb histèresi', () => {
    expect(pickGait('idle', 0, 0, n)).toBe('idle');
    expect(pickGait('idle', 0.1, 5, n)).toBe('sprint');      // arrenca directament en esprint
    expect(pickGait('idle', 0.1, 1, n)).toBe('walk');
    expect(pickGait('walk', 1.3, 1.3, n)).toBe('walk');      // encara no (llindar 1,4)
    expect(pickGait('walk', 1.5, 1.5, n)).toBe('run');
    expect(pickGait('run', 1.2, 1.2, n)).toBe('run');        // histèresi: baixa per sota d'1,15
    expect(pickGait('run', 1.1, 1.1, n)).toBe('walk');
  });
  it('frenant per aturar-se manté la marxa fins a parar', () => {
    let g: Gait = 'sprint';
    for (const v of [4, 3, 2, 1, 0.5, 0.1]) g = pickGait(g, v, 5, n);
    expect(g).toBe('sprint');
    expect(pickGait(g, 0, 0, n)).toBe('idle');
  });
  it('sense run ni sprint, walk', () => {
    expect(pickGait('idle', 1, 5, { walk: 1 })).toBe('walk');
  });
  it('baseSlot fa servir la marxa', () => {
    const S = { hp: 10, hpMax: 10, defeated: false, conditions: [], combat: false };
    expect(baseSlot(S, 0.5, 'sprint')).toBe('sprint');
    expect(baseSlot(S, 5, 'idle')).toBe('idle');
    expect(baseSlot({ ...S, hp: 0 }, 5, 'sprint')).toBe('death');
  });
});

describe('velocitat per peus (un torn = 6 s)', () => {
  it('30 ft → 1,5 m/s ×1,75; 60 ft el doble; sense velocitat, 30 ft', () => {
    expect(speedFromFeet(30)).toBeCloseTo(1.5 * 1.75);
    expect(speedFromFeet(60)).toBeCloseTo(3 * 1.75);
    expect(speedFromFeet(undefined)).toBeCloseTo(1.5 * 1.75);
  });

  it('recorre els seus peus en 6 s / 1,75 (~3,4 s) per un camí', () => {
    for (const ft of [25, 30, 60]) {
      const v = speedFromFeet(ft), metres = (ft / 5) * 1.5;
      let t = 0;
      const s2 = newLoco(0, 0);
      // camí en L de la mateixa llargada
      const r = { pts: [{ x: 0, z: 0 }, { x: metres / 2, z: 0 }, { x: metres / 2, z: metres / 2 }], i: 0 };
      while (!locoRoute(s2, r, DT, v) && t < 20) t += DT;
      expect(t).toBeGreaterThan(6 / 1.75 - 0.1);
      expect(t).toBeLessThan(6 / 1.75 + 0.6); // + arrencada i frenada
      expect(s2.x).toBeCloseTo(metres / 2);
      expect(s2.z).toBeCloseTo(metres / 2);
    }
  });
});
