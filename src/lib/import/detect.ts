/**
 * Importar qualsevol fitxer des d'un sol lloc: es mira què és (per l'extensió i, si és un JSON,
 * pel contingut) i el DM ho carrega on toca. Veure «Importar» a `docs/ui-dm.md`.
 */
import { MODULE_FORMAT } from '@/lib/modules';
import { isUvtt } from './uvtt';

export type ImportKind =
  /** Imatge o vídeo: un mapa nou. */
  | 'map'
  /** Partida desada de l'app (`.json`). */
  | 'session'
  /** Mapa de Tiled (`.tmx`): mapa de caselles. */
  | 'tmx'
  /** Universal VTT (`.dd2vtt`, `.uvtt`, `.df2vtt`): mapa amb parets, portes i llums. */
  | 'uvtt'
  /** Mòduls de la història (`rpg-module`). */
  | 'module';

/** El que accepta el selector de fitxers d'«Importar». */
export const IMPORT_ACCEPT = 'image/*,video/*,.json,application/json,.tmx,.dd2vtt,.uvtt,.df2vtt';

/** Resum per als textos («Imatge o vídeo, partida, Tiled, Universal VTT o mòdul»). */
export const IMPORT_FORMATS = 'imatge o vídeo (mapa), partida (.json), Tiled (.tmx), Universal VTT (.dd2vtt, .uvtt) o aventura (escenes)';

const UVTT_EXT = /\.(dd2vtt|uvtt|df2vtt)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isModule = (v: unknown) => isObj(v) && v.format === MODULE_FORMAT;

/** Què és un JSON ja llegit. */
export function jsonKind(raw: unknown): ImportKind | null {
  if (isUvtt(raw)) return 'uvtt';
  if (isModule(raw) || (Array.isArray(raw) && raw.length > 0 && raw.every(isModule))
    || (isObj(raw) && Array.isArray(raw.modules))) return 'module';
  if (isObj(raw)) return 'session';
  return null;
}

/**
 * Què és el fitxer només pel nom i el tipus. `'json'` vol dir que cal llegir-lo per saber-ho
 * (partida, Universal VTT o mòdul); `null`, que no s'accepta.
 */
export function kindByName(name: string, type: string): ImportKind | 'json' | null {
  const n = name.toLowerCase();
  if (UVTT_EXT.test(n)) return 'uvtt';
  if (n.endsWith('.tmx')) return 'tmx';
  if (n.endsWith('.json') || type === 'application/json') return 'json';
  if (type.startsWith('image/') || type.startsWith('video/') || IMAGE_EXT.test(n) || VIDEO_EXT.test(n)) return 'map';
  return null;
}
