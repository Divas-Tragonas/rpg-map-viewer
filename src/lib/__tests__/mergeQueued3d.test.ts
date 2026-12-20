import { describe, expect, it } from 'vitest';
import { mergeQueued, type Queued } from '@/lib/three/events';

describe('mergeQueued (cops seguits)', () => {
  it('dos cops a la cua en fan un, i el dur guanya', () => {
    let q: Queued[] = [];
    q = mergeQueued(q, { slot: 'hit', t: 0.4 }, null);
    q = mergeQueued(q, { slot: 'hit_heavy', t: 0.5 }, null);
    expect(q).toEqual([{ slot: 'hit_heavy', t: 0.4 }]);
  });
  it('un cop just després d\'un que ja ha començat no es repeteix', () => {
    expect(mergeQueued([], { slot: 'hit', t: 0 }, { slot: 'hit', age: 0.2 })).toEqual([]);
    expect(mergeQueued([], { slot: 'hit', t: 0 }, { slot: 'hit', age: 1 })).toHaveLength(1);
  });
  it('la mort treu els cops pendents i arriba al primer impacte', () => {
    const q = mergeQueued([{ slot: 'hit', t: 0.3 }], { slot: 'death', t: 0.6, hold: true }, null);
    expect(q).toEqual([{ slot: 'death', t: 0.3, hold: true }]);
    expect(mergeQueued(q, { slot: 'hit', t: 0.2 }, null)).toEqual(q);
  });
  it('curacions seguides en fan una', () => {
    const q = mergeQueued([], { slot: 'heal_receive', t: 0 }, null);
    expect(mergeQueued(q, { slot: 'heal_receive', t: 0 }, null)).toHaveLength(1);
    expect(mergeQueued([], { slot: 'heal_receive', t: 0 }, { slot: 'heal_receive', age: 0.1 })).toEqual([]);
  });
  it('la resta passa igual', () => {
    expect(mergeQueued([{ slot: 'hit', t: 0 }], { slot: 'get_up', t: 0 }, null)).toHaveLength(2);
  });
});
