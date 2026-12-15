import { describe, expect, it } from 'vitest';
import { partyFromCharacters, type PartyMember } from '@/lib/characters';
import type { ApiCharacter } from '@/lib/api';

const ch = (id: string, name: string, extra: Partial<ApiCharacter> = {}) =>
  ({ id, name, hpMax: 20, speed: 30, sheet: {}, ...extra }) as ApiCharacter;
const fallback: PartyMember[] = [{ name: 'Liriandor', color: '#00f', hpMax: 8, speed: 30, sprite: 'wizard' }];

describe('partyFromCharacters', () => {
  it('sense fitxes, el grup per defecte', () => {
    expect(partyFromCharacters([], [], fallback, ['#111'])).toEqual(fallback);
  });
  it('treu el grup de les fitxes, amb l’aspecte desat i el que falta del grup per defecte', () => {
    const chars = [
      ch('a', 'Liriandor Líadon', { hpMax: 14 }),
      ch('b', 'Nova', { sheet: { look: { color: '#f00', sprite: 'knight', portrait: 'p.png' } } }),
    ];
    const [l, n] = partyFromCharacters(chars, [], fallback, ['#111', '#222']);
    expect(l).toMatchObject({ name: 'Liriandor', characterId: 'a', hpMax: 14, color: '#00f', sprite: 'wizard' });
    expect(n).toMatchObject({ name: 'Nova', characterId: 'b', color: '#f00', sprite: 'knight', portrait: 'p.png' });
  });
  it('no torna a afegir qui ja és al mapa', () => {
    const out = partyFromCharacters([ch('a', 'Liriandor Líadon'), ch('b', 'Nova')], [{ name: 'Liriandor' }], fallback, ['#111']);
    expect(out.map(m => m.characterId)).toEqual(['b']);
  });
});
