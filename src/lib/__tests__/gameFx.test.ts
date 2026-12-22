import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { curveAt, gradAt } from '../three/gameFx';

describe('gameFx: corbes i gradients del joc (v6.89)', () => {
  it('corbes: constant, buida i lineal per trams', () => {
    expect(curveAt(0.5, 0.3)).toBe(0.5);
    expect(curveAt(undefined, 0.3, 2)).toBe(2);
    expect(curveAt([[0, 0.5], [1, 0.75]], 0.5)).toBeCloseTo(0.625);
    expect(curveAt([[0.2, 1], [0.6, 3]], 0.1)).toBe(1);
    expect(curveAt([[0.2, 1], [0.6, 3]], 0.9)).toBe(3);
  });
  it('gradient: color i alfa interpolats', () => {
    const c = new THREE.Color();
    const a = gradAt([[0, '#ff0000', 1], [1, '#0000ff', 0]], 0.5, c);
    expect(a).toBeCloseTo(0.5);
    expect(c.r).toBeGreaterThan(0.1);
    expect(c.b).toBeGreaterThan(0.1);
    expect(gradAt(undefined, 0.5, c)).toBe(1);
  });
});
