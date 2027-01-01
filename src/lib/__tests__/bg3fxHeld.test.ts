import { describe, expect, it } from 'vitest';
import { isHeld, phaseTime } from '@/lib/three/bg3fx/player';

// fases de VFX_Status_Invisible_Overlay_01
const fases = [{ d: 0.25, n: 1 }, { d: 0.1, n: -1 }, { d: 1.4, n: 1 }];

describe('efecte que s’aguanta amb un bucle curt', () => {
  it('ho és des del començament fins que el deixen anar', () => {
    expect(isHeld(fases, 0.1, 4)).toBe(true);
    expect(isHeld(fases, 3.9, 4)).toBe(true);
    expect(isHeld(fases, 4, 4)).toBe(false);
  });
  it('un bucle llarg és un batec: es toca tal com és', () => {
    expect(isHeld([{ d: 0.5, n: 1 }, { d: 1, n: -1 }], 1, Infinity)).toBe(false);
    expect(isHeld([], 1, Infinity)).toBe(false);
  });
  it('el temps de l’efecte segueix voltant dins del bucle', () => {
    expect(phaseTime(fases, 2.07, 4)).toBeCloseTo(0.27, 5);
  });
});
