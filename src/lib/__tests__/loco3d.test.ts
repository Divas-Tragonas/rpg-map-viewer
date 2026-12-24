import { describe, it, expect } from 'vitest';
import { LOCO, credibleClipSpeeds, cruiseFor, gameGaits, locoRoute, locoStep, newLoco, pickGait, baseSlot, type Gait } from '../three/events';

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

describe('velocitats del joc', () => {
  it('fa servir les del joc i, on no n\'hi ha, les del motor (humà)', () => {
    expect(gameGaits(undefined)).toMatchObject({ walk: 2, run: 3.75, vola: false });
    expect(gameGaits({ sprint: 8 })).toMatchObject({ walk: 2, run: 3.75, sprint: 8 });
    expect(gameGaits({ run: 2.6, sprint: 10 })).toMatchObject({ walk: 2, run: 2.6, sprint: 10 });
    expect(gameGaits({ walk: 1, run: 2, sprint: 3.75 })).toMatchObject({ walk: 1, run: 2, sprint: 3.75 });
    expect(gameGaits({ vola: true })).toMatchObject({ walk: 2, run: 3.75, vola: true });
  });

  it('el ritme del clip només es refia de mesures creïbles', () => {
    // nan: córrer més lent que caminar → el clip de córrer va al seu ritme
    expect(credibleClipSpeeds({ walk: 1.84, run: 1.21, sprint: 1.54 }, false)).toEqual({ walk: 1.84, run: undefined, sprint: undefined });
    // halfling: caminar 0,83 → no
    expect(credibleClipSpeeds({ walk: 0.83 }, false).walk).toBeUndefined();
    expect(credibleClipSpeeds({ walk: 2.08, run: 3.52, sprint: 7.34 }, false)).toEqual({ walk: 2.08, run: 3.52, sprint: 7.34 });
    expect(credibleClipSpeeds({ walk: 1.5, run: 3 }, true)).toEqual({});
  });

  it('camina en desplaçaments curts i corre en els llargs (fora de combat, més tard)', () => {
    const g = { walk: 2, run: 3.75 };
    expect(cruiseFor(g, 2 * 1.5, true)).toBe(2);
    expect(cruiseFor(g, 3 * 1.5, true)).toBe(3.75);
    expect(cruiseFor(g, 4 * 1.5, false)).toBe(2);
    expect(cruiseFor(g, 6 * 1.5, false)).toBe(3.75);
  });

  it('segueix un camí en L sencer a la velocitat triada', () => {
    const v = 3.75, metres = 9;
    let t = 0;
    const s = newLoco(0, 0);
    const r = { pts: [{ x: 0, z: 0 }, { x: metres / 2, z: 0 }, { x: metres / 2, z: metres / 2 }], i: 0 };
    while (!locoRoute(s, r, DT, v) && t < 20) t += DT;
    expect(t).toBeGreaterThan(metres / v - 0.1);
    expect(t).toBeLessThan(metres / v + 0.6); // + arrencada i frenada
    expect(s.x).toBeCloseTo(metres / 2);
    expect(s.z).toBeCloseTo(metres / 2);
  });
});

describe('arrossegar de pressa (v7.03)', () => {
  it('el model que queda enrere no salta: camina fins al punt', () => {
    const s = newLoco(0, 0);
    // el DM arrossega 20 m en 1 s (més ràpid que córrer)
    for (let i = 1; i <= 60; i++) {
      locoStep(s, (20 * i) / 60, 0, DT, 3.75);
      expect(s.x).toBeLessThan(3.75 * (i * DT) + 0.01);
    }
    let t = 0;
    while (s.x < 19.99 && t < 10) { locoStep(s, 20, 0, DT, 3.75); t += DT; }
    expect(s.x).toBeCloseTo(20);
  });
});
