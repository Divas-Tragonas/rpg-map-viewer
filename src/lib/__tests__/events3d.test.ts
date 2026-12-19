import { describe, it, expect } from 'vitest';
import { baseSlot, diffEvents, attackerFor, resolveSlot, locomotionTimeScale, type TokenSnap } from '../three/events';
import type { Slot } from '../three/catalog';

const S = (o: Partial<TokenSnap> = {}): TokenSnap => ({ hp: 20, hpMax: 20, defeated: false, conditions: [], combat: false, ...o });

describe('baseSlot', () => {
  it('quiet, en combat, caminant i corrent', () => {
    expect(baseSlot(S(), 0)).toBe('idle');
    expect(baseSlot(S({ combat: true }), 0)).toBe('idle_combat');
    expect(baseSlot(S(), 1)).toBe('walk');
    expect(baseSlot(S(), 4)).toBe('run');
  });
  it('estats que manen sobre el moviment', () => {
    expect(baseSlot(S({ hp: 0 }), 3)).toBe('death');
    expect(baseSlot(S({ defeated: true }), 0)).toBe('death');
    expect(baseSlot(S({ conditions: ['unconscious'] }), 0)).toBe('death');
    expect(baseSlot(S({ conditions: ['prone'] }), 1)).toBe('prone_loop');
    expect(baseSlot(S({ conditions: ['stunned'] }), 0)).toBe('stunned_loop');
  });
  it('sense hp (null) no és mort', () => {
    expect(baseSlot(S({ hp: null, hpMax: null }), 0)).toBe('idle');
  });
});

describe('diffEvents', () => {
  it('dany lleu i fort', () => {
    expect(diffEvents(S(), S({ hp: 17 }))).toEqual([{ slot: 'hit', delay: undefined }]);
    expect(diffEvents(S(), S({ hp: 10 }), 0.4)).toEqual([{ slot: 'hit_heavy', delay: 0.4 }]);
  });
  it('mort i tornar a aixecar-se', () => {
    expect(diffEvents(S(), S({ hp: 0 }))[0]).toMatchObject({ slot: 'death', hold: true });
    expect(diffEvents(S({ hp: 0 }), S({ hp: 5 }))).toEqual([{ slot: 'get_up' }]);
    expect(diffEvents(S({ defeated: true }), S({ defeated: true }))).toEqual([]);
  });
  it('curació', () => {
    expect(diffEvents(S({ hp: 5 }), S({ hp: 12 }))).toEqual([{ slot: 'heal_receive' }]);
  });
  it('a terra i aixecar-se', () => {
    expect(diffEvents(S(), S({ conditions: ['prone'] }))).toEqual([{ slot: 'knockdown', hold: true }]);
    expect(diffEvents(S({ conditions: ['prone'] }), S())).toEqual([{ slot: 'get_up' }]);
  });
  it('cap canvi, cap esdeveniment', () => {
    expect(diffEvents(S(), S())).toEqual([]);
  });
});

describe('attackerFor', () => {
  it('el torn actiu ataca, però no a si mateix', () => {
    expect(attackerFor('lib_1', 'pl_2')).toBe('pl_2');
    expect(attackerFor('pl_2', 'pl_2')).toBeNull();
    expect(attackerFor('pl_2', null)).toBeNull();
  });
});

describe('resolveSlot', () => {
  const has = (set: Slot[]) => (s: Slot) => set.includes(s);
  it('cau a l\'alternativa', () => {
    expect(resolveSlot('idle_combat', has(['idle']))).toBe('idle');
    expect(resolveSlot('attack_melee_3', has(['attack_ranged']))).toBe('attack_ranged');
    expect(resolveSlot('emote_taunt', has(['idle']))).toBeNull();
    expect(resolveSlot('walk', has(['walk']))).toBe('walk');
  });
});

describe('locomotionTimeScale', () => {
  it('ajusta i limita', () => {
    expect(locomotionTimeScale(1, 1)).toBe(1);
    expect(locomotionTimeScale(10, 1)).toBe(2.5);
    expect(locomotionTimeScale(0.01, 1)).toBe(0.4);
    expect(locomotionTimeScale(1, undefined)).toBe(1);
  });
});
