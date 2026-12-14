import { describe, expect, it } from 'vitest';
import { emptyTileMap, cellOf, outsideOf, type TileMap } from '@/lib/tilemap/model';

/** Mapa de prova: `.` buit, `g` terra, `#` paret, `d` porta. */
function mapOf(rows: string[]): TileMap {
  const m = emptyTileMap(rows[0].length, rows.length);
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const i = cellOf(m, c, r);
    if (ch !== '.') m.ground[i] = 1;
    if (ch === '#') m.wallSet[i] = 'dungeon';
    if (ch === 'd') m.doors[i] = 'dungeon';
  }));
  return m;
}

describe('exterior d’un mapa d’interior', () => {
  it('un castell gran: la gespa de fora és exterior i les sales no', () => {
    const m = mapOf([
      '..........',
      '.gggggggg.',
      '.g######g.',
      '.g#gggg#g.',
      '.g#gggg#g.',
      '.g###d##g.',
      '.gggggggg.',
      '..........',
    ]);
    const out = outsideOf(m)!;
    expect(out).not.toBeNull();
    expect(out[cellOf(m, 1, 1)]).toBe('1');   // gespa
    expect(out[cellOf(m, 4, 3)]).toBe('0');   // sala
    expect(out[cellOf(m, 2, 2)]).toBe('0');   // paret
    expect(out[cellOf(m, 0, 0)]).toBe('0');   // buit (no cal apagar-lo)
  });
  it('un poble amb una caseta petita no s’apaga', () => {
    const m = mapOf([
      'gggggggggggg',
      'gggggggggggg',
      'gg###ggggggg',
      'gg#g#ggggggg',
      'gg#d#ggggggg',
      'gggggggggggg',
      'gggggggggggg',
    ]);
    expect(outsideOf(m)).toBeNull();
  });
  it('sense exterior pintat no hi ha res a fer', () => {
    expect(outsideOf(mapOf(['....', '.##.', '.##.', '....']))).toBeNull();
  });
});
