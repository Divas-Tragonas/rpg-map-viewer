/**
 * Universal VTT (`.dd2vtt`, `.uvtt`, `.df2vtt`): el format obert que exporten Dungeondraft,
 * Dungeon Alchemist, DungeonFog, Arkenforge i d'altres, i que llegeixen Foundry, Roll20 (amb
 * mòduls), Encounter+, Owlbear… Un sol JSON amb la imatge del mapa (base64), la graella, les
 * parets (`line_of_sight`), les portes (`portals`) i les llums.
 *
 * Les coordenades del fitxer són en caselles; aquí es passen a píxels del mapa
 * (`(x − origen) × pixels_per_grid`). El resultat té la forma d'una partida desada perquè
 * `applySessionState` el pugui carregar tal qual.
 */
import type { Door, LightSource, Point, Room, Wall } from '@/types';
import { detectRooms, reconcileRooms, roomMinArea } from '@/lib/rooms/detect';
import { gapClosures } from '@/lib/rooms/gaps';

interface UvttPoint { x: number; y: number }
interface UvttPortal { position?: UvttPoint; bounds?: UvttPoint[]; closed?: boolean }
interface UvttLight { position?: UvttPoint; range?: number }
export interface UvttFile {
  format?: number;
  resolution?: { map_origin?: UvttPoint; map_size?: UvttPoint; pixels_per_grid?: number };
  line_of_sight?: UvttPoint[][];
  objects_line_of_sight?: UvttPoint[][];
  portals?: UvttPortal[];
  lights?: UvttLight[];
  image?: string;
}

/** Peus per casella (D&D 5e): el radi de les llums ve en caselles. */
const FT_PER_CELL = 5;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isPt = (v: unknown): v is UvttPoint => isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y);

/** Té pinta de Universal VTT? (Alguns programes l'exporten amb extensió `.json`.) */
export function isUvtt(raw: unknown): raw is UvttFile {
  if (!isObj(raw) || !isObj(raw.resolution)) return false;
  const r = raw.resolution;
  return Number.isFinite(r.pixels_per_grid) && isPt(r.map_size)
    && (Array.isArray(raw.line_of_sight) || typeof raw.image === 'string');
}

/** El tipus de la imatge a partir dels primers bytes (el format no ho diu i n'hi ha de PNG i de WebP). */
export function sniffImageMime(b64: string): string {
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('R0lGOD')) return 'image/gif';
  return 'image/png';
}

export interface UvttSession {
  bgData: string;
  bgMimeType: string;
  bgName: string;
  mapSize: { width: number; height: number };
  gridSize: number;
  gridOriginX: number;
  gridOriginY: number;
  gridSnap: boolean;
  walls: Wall[];
  rooms: Room[];
  doors: Door[];
  lights: LightSource[];
  difficult: [];
  tileMap: null;
}

/**
 * Converteix un Universal VTT en una partida nova: fons, graella, parets, portes, llums i les
 * sales que en surten (detectades com si el DM hagués dibuixat les parets; neixen fosques).
 * Llança un `Error` amb un missatge per al DM si al fitxer li falta el que cal.
 */
export function uvttToSession(raw: unknown, fileName: string): UvttSession {
  if (!isUvtt(raw)) throw new Error('no és un fitxer Universal VTT');
  const res = raw.resolution!;
  const ppg = Number(res.pixels_per_grid);
  if (!(ppg > 0)) throw new Error('la mida de la casella (pixels_per_grid) no és vàlida');
  const image = typeof raw.image === 'string' ? raw.image.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : '';
  if (!image) throw new Error('no porta la imatge del mapa (cal exportar-lo amb la imatge inclosa)');

  const ox = isPt(res.map_origin) ? res.map_origin.x : 0;
  const oy = isPt(res.map_origin) ? res.map_origin.y : 0;
  const px = (p: UvttPoint): Point => ({ x: Math.round((p.x - ox) * ppg * 100) / 100, y: Math.round((p.y - oy) * ppg * 100) / 100 });
  const size = res.map_size!;

  // Parets: cada polilínia es parteix en trams. Les dels objectes (columnes, roques) també fan
  // ombra. Es descarten els trams de menys d'un píxel i els repetits.
  const walls: Wall[] = [];
  const seen = new Set<string>();
  const addWall = (a: Point, b: Point) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return;
    const k1 = `${a.x},${a.y},${b.x},${b.y}`, k2 = `${b.x},${b.y},${a.x},${a.y}`;
    if (seen.has(k1) || seen.has(k2)) return;
    seen.add(k1); walls.push({ a, b });
  };
  const lines = [...(Array.isArray(raw.line_of_sight) ? raw.line_of_sight : []), ...(Array.isArray(raw.objects_line_of_sight) ? raw.objects_line_of_sight : [])];
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    const pts = line.filter(isPt).map(px);
    for (let i = 1; i < pts.length; i++) addWall(pts[i - 1], pts[i]);
  }

  // Portes: al format són un forat entre parets. Aquí una porta és un tram SOBRE una paret, així
  // que cada portal posa la paret i la porta a sobre (tancada si el fitxer ho diu).
  const doors: Door[] = [];
  (Array.isArray(raw.portals) ? raw.portals : []).forEach((p, i) => {
    if (!isObj(p) || !Array.isArray(p.bounds) || p.bounds.length < 2 || !isPt(p.bounds[0]) || !isPt(p.bounds[1])) return;
    const a = px(p.bounds[0]), b = px(p.bounds[1]);
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return;
    addWall(a, b);
    doors.push({ id: `door_uvtt_${i}`, a, b, open: p.closed === false });
  });

  const lights: LightSource[] = [];
  (Array.isArray(raw.lights) ? raw.lights : []).forEach((l, i) => {
    if (!isObj(l) || !isPt(l.position)) return;
    const range = Number(l.range);
    if (!(range > 0)) return;
    const p = px(l.position);
    lights.push({ id: `light_uvtt_${i}`, x: p.x, y: p.y, radiusFt: Math.round(range * FT_PER_CELL) });
  });

  const rooms = reconcileRooms([], detectRooms([...walls, ...gapClosures(walls, ppg)], roomMinArea(ppg)));
  return {
    bgData: image,
    bgMimeType: sniffImageMime(image),
    bgName: fileName.replace(/\.(dd2vtt|uvtt|df2vtt|json)$/i, ''),
    mapSize: { width: Math.round(size.x * ppg), height: Math.round(size.y * ppg) },
    gridSize: ppg, gridOriginX: 0, gridOriginY: 0, gridSnap: true,
    walls, rooms, doors, lights, difficult: [], tileMap: null,
  };
}
