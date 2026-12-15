import { describe, expect, it } from 'vitest';
import { addToTurn, removeFromTurn } from '@/lib/turn';
import type { TurnState } from '@/types';

const base: TurnState = { active: true, order: ['pl_1', 'lib_1', 'pl_2'], turnIndex: 1, round: 2, activeRemainingFt: 100000 };

describe('addToTurn', () => {
  it('afegeix al final sense canviar el torn', () => {
    const t = addToTurn(base, 'lib_2')!;
    expect(t.order).toEqual(['pl_1', 'lib_1', 'pl_2', 'lib_2']);
    expect(t.turnIndex).toBe(1);
    expect(t.round).toBe(2);
  });
  it('no fa res si ja hi és o no hi ha combat', () => {
    expect(addToTurn(base, 'pl_2')).toBeNull();
    expect(addToTurn({ ...base, active: false }, 'lib_2')).toBeNull();
  });
  it('treure i tornar a afegir manté el token del torn', () => {
    const t = removeFromTurn(base, 'pl_1', [], {})!;
    expect(t.order[t.turnIndex]).toBe('lib_1');
    const u = addToTurn(t, 'pl_1')!;
    expect(u.order[u.turnIndex]).toBe('lib_1');
  });
});
