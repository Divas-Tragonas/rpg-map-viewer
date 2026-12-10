import { describe, expect, it } from 'vitest';
import { movementLimit } from '@/lib/rules/conditions';

describe('movementLimit', () => {
  it('sense estats, el pressupost sencer', () => {
    expect(movementLimit(30, [])).toEqual({ ft: 30, reason: null, immobile: false });
    expect(movementLimit(30, undefined)).toEqual({ ft: 30, reason: null, immobile: false });
  });
  it('un estat que immobilitza deixa 0 peus i diu quin és', () => {
    const r = movementLimit(30, ['blessed', 'grappled']);
    expect(r.ft).toBe(0);
    expect(r.immobile).toBe(true);
    expect(r.reason).toBeTruthy();
  });
  it('a terra: la meitat, a passos de 5 ft', () => {
    expect(movementLimit(30, ['prone']).ft).toBe(15);
    expect(movementLimit(25, ['prone']).ft).toBe(10);
    expect(movementLimit(5, ['prone'])).toMatchObject({ ft: 0, immobile: true });
  });
  it('immobilitzar mana sobre la meitat', () => {
    expect(movementLimit(30, ['prone', 'stunned']).ft).toBe(0);
  });
});
