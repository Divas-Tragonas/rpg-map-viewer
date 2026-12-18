import { pointInPolygon } from '@/lib/geometry';
import type { SpotifyRef } from '@/lib/spotify/api';
import type { Point, Room } from '@/types';

/**
 * Música de la partida amb Spotify (v6.30): què ha de sonar segons on és el grup, si hi ha
 * combat i si el DM ha llançat un «moment». Lògica pura (amb tests a `__tests__/audio-music.test.ts`);
 * qui fa sonar és `hooks/useMusic.ts`.
 */

/** Un botó de moment (escena tensa, divertida…) amb la seva música. */
export interface Moment { id: string; label: string; ref: SpotifyRef | null }

/** Configuració del DM (es recorda al navegador: no depèn de la partida). */
export interface MusicConfig {
  /** Música per defecte fora de combat, si el mapa i la sala no en tenen. */
  explore: SpotifyRef | null;
  combat: SpotifyRef | null;
  moments: Moment[];
  /** Música de cada localització (mapa), pel nom del fitxer del mapa. */
  maps: Record<string, SpotifyRef>;
  /** Transicions soles (combat i localització). Apagat = només el que el DM toca a mà. */
  auto: boolean;
}

export const DEFAULT_MOMENTS: Moment[] = [
  { id: 'tensio', label: 'Tensió', ref: null },
  { id: 'divertit', label: 'Divertit', ref: null },
  { id: 'epic', label: 'Èpic', ref: null },
  { id: 'misteri', label: 'Misteri', ref: null },
  { id: 'trist', label: 'Trist', ref: null },
  { id: 'calma', label: 'Calma', ref: null },
];

export const DEFAULT_CONFIG: MusicConfig = { explore: null, combat: null, moments: DEFAULT_MOMENTS, maps: {}, auto: true };

export type SourceKind = 'moment' | 'combat' | 'sala' | 'mapa' | 'exploracio';

export interface Source { kind: SourceKind; ref: SpotifyRef; label: string }

/**
 * La sala on és el grup: la que té més centres de token de jugador a dins (empat → la primera).
 * `null` si cap jugador és dins de cap sala.
 */
export function partyRoom(rooms: readonly Room[], centers: readonly Point[]): Room | null {
  let best: Room | null = null, bestN = 0;
  for (const r of rooms) {
    const b = r.bbox;
    let n = 0;
    for (const c of centers) {
      if (c.x < b.left || c.y < b.top || c.x > b.right || c.y > b.bottom) continue;
      if (pointInPolygon(c.x, c.y, r.points)) n++;
    }
    if (n > bestN) { best = r; bestN = n; }
  }
  return best;
}

/**
 * Què ha de sonar. Ordre: el moment que el DM ha llançat, el combat, la sala del grup, el mapa
 * i la música per defecte. Amb l'automàtic apagat només mana el moment. `null` = res a canviar
 * (es deixa sonar el que soni).
 */
export function pickSource(o: {
  config: MusicConfig; moment: Moment | null; combat: boolean; room: Room | null; mapName: string | null;
}): Source | null {
  const { config: c } = o;
  if (o.moment?.ref) return { kind: 'moment', ref: o.moment.ref, label: o.moment.label };
  if (!c.auto) return null;
  if (o.combat && c.combat) return { kind: 'combat', ref: c.combat, label: 'Combat' };
  if (o.room?.music) return { kind: 'sala', ref: o.room.music, label: o.room.name };
  const map = o.mapName ? c.maps[o.mapName] : undefined;
  if (map) return { kind: 'mapa', ref: map, label: 'Aquest mapa' };
  if (c.explore) return { kind: 'exploracio', ref: c.explore, label: 'Exploració' };
  return null;
}

/** Llegeix la configuració desada, omplint el que hi falti (versions noves). */
export function parseConfig(raw: string | null): MusicConfig {
  if (!raw) return DEFAULT_CONFIG;
  try {
    const j = JSON.parse(raw) as Partial<MusicConfig>;
    return {
      explore: j.explore ?? null, combat: j.combat ?? null,
      moments: Array.isArray(j.moments) ? j.moments.filter(m => m && typeof m.id === 'string') : DEFAULT_MOMENTS,
      maps: j.maps && typeof j.maps === 'object' ? j.maps : {}, auto: j.auto !== false,
    };
  } catch { return DEFAULT_CONFIG; }
}
