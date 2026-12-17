import { describe, expect, it } from 'vitest';
import { playerReachMap } from '@/lib/characters';
import type { ApiCharacter } from '@/lib/api';

const ch = (name: string, attacks: unknown[]) => ({ id: name, name, sheet: { attacks } }) as unknown as ApiCharacter;

describe('playerReachMap', () => {
  it('llegeix els abasts de la fitxa i posa un cos a cos si no en té', () => {
    const chars = [ch('Arnau Pedra', [
      { name: 'Espasa', kind: 'melee' },
      { name: 'Arc curt', kind: 'ranged', rangeFt: 80, longFt: 320 },
      { name: 'Javelina', kind: 'thrown', reachFt: 5, rangeFt: 30, longFt: 120 },
    ])];
    const m = playerReachMap([{ id: 1, name: 'Arnau' }, { id: 2, name: 'Ningú' }], chars);
    expect(m.pl_1).toEqual([
      { name: 'Espasa', normalFt: 5, longFt: undefined },
      { name: 'Arc curt', normalFt: 80, longFt: 320 },
      { name: 'Javelina', normalFt: 30, longFt: 120 },
    ]);
    expect(m.pl_2).toEqual([{ name: 'Cos a cos', normalFt: 5 }]);
  });
});
