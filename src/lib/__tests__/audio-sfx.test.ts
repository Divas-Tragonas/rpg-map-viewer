import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AUTOS, DEFAULT_BOARD, SOUNDS, SOUNDS_BY_ID, soundFiles, spellSound } from '@/lib/audio/sfx-catalog';

describe('efectes de so: catàleg', () => {
  it('cada so té els seus fitxers a public/sfx', () => {
    for (const s of SOUNDS) {
      for (const f of soundFiles(s)) expect(existsSync(join(process.cwd(), 'public', f)), f).toBe(true);
    }
  });
  it('el tauler per defecte només té sons que existeixen', () => {
    for (const id of DEFAULT_BOARD) expect(SOUNDS_BY_ID.has(id), id).toBe(true);
  });
  it('cada conjur té un so que existeix (i l\'ona d\'un invisible no en fa)', () => {
    expect(spellSound('ripple')).toBeNull();
    expect(spellSound('fireball')).toBe('explosio');
    expect(spellSound('burning_hands')).toBe('foc');
    expect(spellSound('lightning')).toBe('tro');
    expect(spellSound('cure_wounds')).toBe('cura');
    expect(spellSound('magic_missile')).toBe('magia');
    for (const t of ['sleep', 'breath_cold', 'necrotic_ray', 'thunder']) expect(SOUNDS_BY_ID.has(spellSound(t)!)).toBe(true);
  });
  it('combat i cada torn venen apagats', () => {
    const off = AUTOS.filter(a => !a.on).map(a => a.id).sort();
    expect(off).toEqual(['combat', 'torn']);
  });
});
