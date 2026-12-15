import { describe, expect, it } from 'vitest';
import { jsonKind, kindByName } from '@/lib/import/detect';
import { isUvtt, sniffImageMime, uvttToSession } from '@/lib/import/uvtt';
import { detectRooms, roomMinArea } from '@/lib/rooms/detect';
import { gapClosures } from '@/lib/rooms/gaps';

// Una sala de 4×3 caselles amb una porta a la paret de baix i una llum al mig.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const room = {
  format: 0.3,
  resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 6, y: 5 }, pixels_per_grid: 100 },
  line_of_sight: [[{ x: 1, y: 4 }, { x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }, { x: 3.5, y: 4 }], [{ x: 2.5, y: 4 }, { x: 1, y: 4 }]],
  objects_line_of_sight: [],
  portals: [{ position: { x: 3, y: 4 }, bounds: [{ x: 2.5, y: 4 }, { x: 3.5, y: 4 }], rotation: 0, closed: true, freestanding: false }],
  lights: [{ position: { x: 3, y: 2.5 }, range: 6, intensity: 1, color: 'ffffffff', shadows: true }],
  image: PNG,
};

describe('importar', () => {
  it('reconeix el fitxer pel nom', () => {
    expect(kindByName('cova.dd2vtt', '')).toBe('uvtt');
    expect(kindByName('cova.UVTT', '')).toBe('uvtt');
    expect(kindByName('castell.tmx', '')).toBe('tmx');
    expect(kindByName('mapa.webp', 'image/webp')).toBe('map');
    expect(kindByName('mapa.mp4', '')).toBe('map');
    expect(kindByName('partida.json', 'application/json')).toBe('json');
    expect(kindByName('notes.txt', 'text/plain')).toBeNull();
  });
  it('reconeix un JSON pel contingut', () => {
    expect(jsonKind(room)).toBe('uvtt');
    expect(jsonKind({ format: 'rpg-module', title: 'x' })).toBe('module');
    expect(jsonKind([{ format: 'rpg-module' }])).toBe('module');
    expect(jsonKind({ modules: [] })).toBe('module');
    expect(jsonKind({ players: [], walls: [] })).toBe('session');
    expect(jsonKind(3)).toBeNull();
  });
  it('tipus de la imatge', () => {
    expect(sniffImageMime(PNG)).toBe('image/png');
    expect(sniffImageMime('UklGRiQAAABXRUJQ')).toBe('image/webp');
    expect(sniffImageMime('/9j/4AAQ')).toBe('image/jpeg');
  });
  it('Universal VTT → partida', () => {
    expect(isUvtt(room)).toBe(true);
    const s = uvttToSession(room, 'Cova.dd2vtt');
    expect(s.bgName).toBe('Cova');
    expect(s.bgMimeType).toBe('image/png');
    expect(s.mapSize).toEqual({ width: 600, height: 500 });
    expect(s.gridSize).toBe(100);
    // 4 trams de la primera línia + 1 de la segona + el de la porta.
    expect(s.walls).toHaveLength(6);
    expect(s.doors).toEqual([{ id: 'door_uvtt_0', a: { x: 250, y: 400 }, b: { x: 350, y: 400 }, open: false }]);
    expect(s.lights).toEqual([{ id: 'light_uvtt_0', x: 300, y: 250, radiusFt: 30 }]);
    // La paret de la porta tanca la sala.
    expect(s.rooms).toHaveLength(1);
    expect(s.rooms[0].dark).toBe(true);
  });
  it('sense imatge avisa', () => {
    expect(() => uvttToSession({ ...room, image: '' }, 'x.dd2vtt')).toThrow(/imatge/);
  });
});

describe('forats que tanquen sala', () => {
  const W = (a: number, b: number, c: number, d: number) => ({ a: { x: a, y: b }, b: { x: c, y: d } });
  // Una sala de 4×4 caselles (50 px) amb una arcada d'1 casella a la paret de baix.
  const open = [W(0, 0, 200, 0), W(200, 0, 200, 200), W(200, 200, 125, 200), W(75, 200, 0, 200), W(0, 200, 0, 0)];
  it('una arcada curta tanca la sala', () => {
    expect(detectRooms(open)).toHaveLength(0);
    const gaps = gapClosures(open, 50);
    expect(gaps).toEqual([{ a: { x: 125, y: 200 }, b: { x: 75, y: 200 } }]);
    expect(detectRooms([...open, ...gaps])).toHaveLength(1);
  });
  it('un forat massa ample no', () => {
    expect(gapClosures(open, 20)).toHaveLength(0);
  });
  it('la punta de la cadena en curs no tanca res', () => {
    expect(gapClosures(open, 50, { x: 75, y: 200 })).toHaveLength(0);
  });
  it('les escletxes de menys de mitja casella no són sales', () => {
    // 40×40 px: més de mitja casella de 50 px, menys de mitja de 60.
    const tiny = [W(0, 0, 40, 0), W(40, 0, 40, 40), W(40, 40, 0, 40), W(0, 40, 0, 0)];
    expect(detectRooms(tiny, roomMinArea(60))).toHaveLength(0);
    expect(detectRooms(tiny, roomMinArea(50))).toHaveLength(1);
  });
});
