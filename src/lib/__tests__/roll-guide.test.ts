import { describe, expect, it } from 'vitest';
import { advShort, hitShort } from '@/lib/rules/roll-guide';

describe('hitShort', () => {
  it('dona el número del d20 amb bonus i CA', () => {
    expect(hitShort('+5', 15)).toBe('toca amb 10+');
    expect(hitShort(10, 11)).toBe('toca amb 2+');
    expect(hitShort(-1, 25)).toBe('toca només amb 20');
  });
  it('sense CA, el bonus; sense bonus, la CA', () => {
    expect(hitShort('+3', undefined)).toBe('+3 per tocar');
    expect(hitShort(undefined, 14)).toBe('CA 14');
    expect(hitShort(undefined, undefined)).toBeNull();
  });
});

describe('advShort', () => {
  it('es compensen', () => {
    expect(advShort(['invisible'], ['tombat'])).toBeNull();
    expect(advShort(['invisible'], [])).toBe('avantatge (invisible)');
    expect(advShort([], ['abast llarg'])).toBe('desavantatge (abast llarg)');
  });
});
