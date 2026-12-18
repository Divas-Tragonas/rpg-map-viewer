import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, parseConfig, partyRoom, pickSource, type MusicConfig } from '@/lib/audio/music';
import { parseSpotifyLink } from '@/lib/spotify/api';
import { getBBox } from '@/lib/geometry';
import type { Room } from '@/types';

const sq = (id: string, x: number, y: number, s: number, extra: Partial<Room> = {}): Room => {
  const points = [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
  return { id, name: id, points, bbox: getBBox(points), dark: false, revealed: false, ...extra };
};
const ref = (n: string) => ({ uri: `spotify:playlist:${n}xxxxxxxxxxxx`, name: n });

describe('partyRoom', () => {
  const a = sq('a', 0, 0, 100), b = sq('b', 200, 0, 100);
  it('tria la sala amb més jugadors', () => {
    expect(partyRoom([a, b], [{ x: 50, y: 50 }, { x: 250, y: 50 }, { x: 260, y: 60 }])?.id).toBe('b');
  });
  it('null si ningú és dins de cap sala', () => {
    expect(partyRoom([a, b], [{ x: 150, y: 50 }])).toBeNull();
    expect(partyRoom([a, b], [])).toBeNull();
  });
});

describe('pickSource', () => {
  const config: MusicConfig = { ...DEFAULT_CONFIG, explore: ref('explora'), combat: ref('combat'), maps: { 'cova.png': ref('cova') } };
  const base = { config, moment: null, combat: false, room: null, mapName: 'bosc.png' };
  it('per defecte, la d\'exploració', () => {
    expect(pickSource(base)).toMatchObject({ kind: 'exploracio', ref: { name: 'explora' } });
  });
  it('el mapa mana sobre la d\'exploració, i la sala sobre el mapa', () => {
    expect(pickSource({ ...base, mapName: 'cova.png' })?.kind).toBe('mapa');
    const room = sq('Taverna', 0, 0, 10, { music: ref('taverna') });
    expect(pickSource({ ...base, mapName: 'cova.png', room })).toMatchObject({ kind: 'sala', label: 'Taverna' });
  });
  it('el combat mana sobre la sala', () => {
    const room = sq('Taverna', 0, 0, 10, { music: ref('taverna') });
    expect(pickSource({ ...base, combat: true, room })?.kind).toBe('combat');
  });
  it('sense música de combat, continua la del lloc', () => {
    expect(pickSource({ ...base, combat: true, config: { ...config, combat: null } })?.kind).toBe('exploracio');
  });
  it('un moment mana sobre tot; un moment sense música no fa res', () => {
    expect(pickSource({ ...base, combat: true, moment: { id: 'x', label: 'Tensió', ref: ref('tensio') } })).toMatchObject({ kind: 'moment', label: 'Tensió' });
    expect(pickSource({ ...base, combat: true, moment: { id: 'x', label: 'Tensió', ref: null } })?.kind).toBe('combat');
  });
  it('amb l\'automàtic apagat només mana el moment', () => {
    expect(pickSource({ ...base, combat: true, config: { ...config, auto: false } })).toBeNull();
  });
  it('res configurat → null', () => {
    expect(pickSource({ ...base, config: DEFAULT_CONFIG })).toBeNull();
  });
});

describe('parseConfig', () => {
  it('omple el que falta i resisteix JSON trencat', () => {
    expect(parseConfig('{"combat":{"uri":"spotify:album:1","name":"x"}}')).toMatchObject({ combat: { name: 'x' }, auto: true, maps: {} });
    expect(parseConfig('{nope')).toBe(DEFAULT_CONFIG);
  });
});

describe('parseSpotifyLink', () => {
  it('enllaços de compartir i uris', () => {
    expect(parseSpotifyLink('https://open.spotify.com/playlist/37i9dQZF1DX8NTLI2TtZa6?si=abc')?.uri).toBe('spotify:playlist:37i9dQZF1DX8NTLI2TtZa6');
    expect(parseSpotifyLink('https://open.spotify.com/intl-es/album/4aawyAB9vmqN3uQ7FjRGTy')?.kind).toBe('album');
    expect(parseSpotifyLink('spotify:track:6rqhFgbbKwnb9MLmUQDhG6')?.kind).toBe('track');
    expect(parseSpotifyLink('taverna medieval')).toBeNull();
  });
});
