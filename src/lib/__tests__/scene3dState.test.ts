import { describe, it, expect } from 'vitest';
import { cutOf, DEFAULT_CUT_M } from '@/lib/three/scene3dState';

describe('cutOf (tall de sostre)', () => {
  it('sense escenari no hi ha tall', () => {
    expect(cutOf(null)).toBeNull();
    expect(cutOf(undefined)).toBeNull();
  });
  it('per defecte talla a 2,6 m', () => {
    expect(cutOf({})).toBe(DEFAULT_CUT_M);
    expect(cutOf({ tallSostre: 0 })).toBe(DEFAULT_CUT_M);
  });
  it("fa servir l'alçada de l'escenari", () => {
    expect(cutOf({ tallSostre: 3.4 })).toBe(3.4);
  });
  it('sostre: false treu el tall (tecla H)', () => {
    expect(cutOf({ tallSostre: 3.4, sostre: false })).toBeNull();
    expect(cutOf({ sostre: true })).toBe(DEFAULT_CUT_M);
  });
});
