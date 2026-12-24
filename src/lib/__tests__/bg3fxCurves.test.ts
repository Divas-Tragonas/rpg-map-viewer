import { describe, expect, it } from 'vitest';
import { grad, gradRaw, num, num4 } from '@/lib/three/bg3fx/curves';

describe('corbes dels efectes del joc (bg3fx)', () => {
  it('lineal: interpola entre claus i s’aguanta als extrems', () => {
    const v = { k: [[0, 1], [0.5, 3], [1, 3]] as [number, number][] };
    expect(num(v, 0.25)).toBeCloseTo(2);
    expect(num(v, -1)).toBe(1);
    expect(num(v, 2)).toBe(3);
  });
  it('cúbica: cada tram comença a la clau anterior i acaba al D de la següent', () => {
    // tram 1: de 0 a 0,5, v = −8·dt³ + 4·dt² + 0·dt + 1 → a dt = 0,5: −1 + 1 + 1 = 1
    const v = { c: [[0.5, -8, 4, 0, 1], [1, 0, 0, 2, 1]] as [number, number, number, number, number][] };
    expect(num(v, 0)).toBeCloseTo(1);
    expect(num(v, 0.5)).toBeCloseTo(1);
    expect(num(v, 0.75)).toBeCloseTo(1.5);
  });
  it('mín/màx: l’aleatori de la partícula tria entre les dues corbes', () => {
    const v = { mm: [{ k: [[0, 0], [1, 0]] }, { k: [[0, 10], [1, 10]] }] as [{ k: [number, number][] }, { k: [number, number][] }] };
    expect(num(v, 0.3, 0, 0.25)).toBeCloseTo(2.5);
  });
  it('quatre corbes (Dynamic Value) → quatre canals', () => {
    const c = (x: number) => ({ k: [[0, x], [1, x]] as [number, number][] });
    expect(num4({ xyzw: [c(1), c(2), c(3), c(4)] }, 0.5)).toEqual([1, 2, 3, 4]);
  });
  it('gradients: s’interpolen en pantalla i després passen a lineal (x^2,2); l’alfa no es toca', () => {
    const g = { g: [[0, 0, 1, 0.5, 0], [1, 1, 1, 0.5, 1]] as [number, number, number, number, number][] };
    const raw = gradRaw(g, 0.5, [0, 0, 0, 0]), lin = grad(g, 0.5, [0, 0, 0, 0]);
    expect(raw).toEqual([0.5, 1, 0.5, 0.5]);
    expect(lin[0]).toBeCloseTo(0.5 ** 2.2);
    expect(lin[1]).toBeCloseTo(1);
    expect(lin[3]).toBeCloseTo(0.5);
  });
  it('gradients HDR (> 1) i sense dades', () => {
    expect(grad({ g: [[0, 4, 0, 0, 1]] }, 0, [0, 0, 0, 0])[0]).toBeCloseTo(4 ** 2.2);
    expect(grad(undefined, 0, [0, 0, 0, 0])).toEqual([1, 1, 1, 1]);
  });
});
