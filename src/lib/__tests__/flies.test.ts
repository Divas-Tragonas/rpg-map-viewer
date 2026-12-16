import { describe, it, expect } from 'vitest';
import { tileLiveMoves } from '@/lib/tilemap/flies';
import { TILE } from '@/lib/tilemap/model';

describe('tileLiveMoves (ritme del bucle amb peces animades i mosques)', () => {
  const live = { anims: [{ x: 0, y: 0 }], flies: [{ x: 5 * TILE, y: 5 * TILE }] };
  it('sense `still` (DM): es mou si hi ha alguna peça animada o mosca', () => {
    expect(tileLiveMoves(null)).toBe(false);
    expect(tileLiveMoves({ anims: [] })).toBe(false);
    expect(tileLiveMoves({ anims: [], flies: [{ x: 1, y: 1 }] })).toBe(true);
    expect(tileLiveMoves(live)).toBe(true);
  });
  it('pantalla de jugador: tot a la foscor o a la memòria → quiet (el bucle es pot adormir)', () => {
    expect(tileLiveMoves(live, () => true)).toBe(false);
  });
  it('n\'hi ha prou amb una mosca a la vista', () => {
    expect(tileLiveMoves(live, (x) => x < TILE)).toBe(true);   // la peça (centre a TILE/2) es veu
    expect(tileLiveMoves(live, (x) => x > TILE)).toBe(true);   // la mosca es veu
  });
});
