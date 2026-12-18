/**
 * Efectes de so (v6.32): el catàleg i les regles pures (quin so toca per a cada cosa).
 * Qui fa sonar és `lib/audio/sfx.ts`; la interfície, `components/dm/SoundMenu.tsx`.
 *
 * Els fitxers són a `public/sfx/<id>-<n>.mp3` (CC0, vegeu `public/sfx/LLICENCIES.md`). Quan un
 * so en té més d'un, se'n tria un a l'atzar: dos cops seguits no sonen idèntics.
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export interface SoundDef {
  id: string;
  label: string;
  icon: string;
  /** Quantes variants té a `public/sfx/` (0 = so del DM, sense fitxer de l'app). */
  n: number;
  /** So fort o llarg: la música baixa un moment mentre sona. */
  duck?: boolean;
}

export const SOUNDS: SoundDef[] = [
  { id: 'daus', label: 'Daus', icon: '🎲', n: 3 },
  { id: 'cop', label: 'Cop', icon: '🗡️', n: 3 },
  { id: 'fallada', label: 'Fallada', icon: '💨', n: 3 },
  { id: 'magia', label: 'Màgia', icon: '✨', n: 3 },
  { id: 'rugit', label: 'Rugit', icon: '🐉', n: 3, duck: true },
  { id: 'trampa', label: 'Trampa', icon: '🪤', n: 1 },
  { id: 'monedes', label: 'Monedes', icon: '💰', n: 4 },
  { id: 'tro', label: 'Tro', icon: '⚡', n: 1, duck: true },
  { id: 'passos', label: 'Passos', icon: '👣', n: 1 },
  { id: 'espasa', label: 'Desenvainar', icon: '⚔️', n: 2 },
  { id: 'campana', label: 'Campana', icon: '🔔', n: 1 },
  { id: 'taverna', label: 'Brindis', icon: '🍺', n: 2 },
  { id: 'foc', label: 'Foc', icon: '🔥', n: 2 },
  { id: 'explosio', label: 'Explosió', icon: '💥', n: 1, duck: true },
  { id: 'cura', label: 'Curació', icon: '💚', n: 2 },
  { id: 'derrotat', label: 'Enemic derrotat', icon: '💀', n: 1 },
  { id: 'caure', label: 'Jugador cau', icon: '🩸', n: 1 },
  { id: 'porta-obrir', label: 'Obrir porta', icon: '🚪', n: 1 },
  { id: 'porta-tancar', label: 'Tancar porta', icon: '🚪', n: 2 },
  { id: 'gong', label: 'Gong', icon: '🥁', n: 1, duck: true },
  { id: 'torn', label: 'Torn', icon: '⏳', n: 1 },
];

export const SOUNDS_BY_ID = new Map(SOUNDS.map(s => [s.id, s]));

/** Botons del tauler per defecte (els 9 primers, amb Maj+1…9). */
export const DEFAULT_BOARD = ['daus', 'cop', 'fallada', 'magia', 'rugit', 'trampa', 'monedes', 'tro', 'passos', 'espasa', 'campana', 'taverna'];

/** Sons que l'app fa sola. Cadascun es pot apagar. */
export type AutoId = 'atac' | 'derrotat' | 'conjurs' | 'portes' | 'boss' | 'combat' | 'torn';

export const AUTOS: { id: AutoId; label: string; hint: string; icon: string; on: boolean }[] = [
  { id: 'atac', label: 'Atacs', hint: "Un cop quan apliques el dany d'un atac", icon: '🗡️', on: true },
  { id: 'derrotat', label: 'Derrotats', hint: 'Un enemic derrotat o un jugador a 0 PV', icon: '💀', on: true },
  { id: 'conjurs', label: 'Conjurs', hint: 'Bola de foc, raig, alè de drac… (els que tenen animació)', icon: '🔥', on: true },
  { id: 'portes', label: 'Portes', hint: 'En obrir-les i tancar-les', icon: '🚪', on: true },
  { id: 'boss', label: 'Cinemàtica del boss', hint: 'Un rugit quan surt el boss', icon: '🐉', on: true },
  { id: 'combat', label: 'Comença el combat', hint: 'Un gong en iniciar els torns', icon: '🥁', on: false },
  { id: 'torn', label: 'Cada torn', hint: 'Un toc suau en passar el torn', icon: '⏳', on: false },
];

export const DEFAULT_AUTO = Object.fromEntries(AUTOS.map(a => [a.id, a.on])) as Record<AutoId, boolean>;

const FIRE = new Set(['burning_hands', 'breath_fire', 'fire_bolt', 'breath_acid', 'breath_poison', 'breath_cold', 'acid_arrow']);
const STORM = new Set(['lightning', 'shocking_grasp', 'thunder']);
const HOLY = new Set(['cure_wounds', 'bless', 'light', 'sacred_flame', 'radiant_bolt']);

/** El so de l'animació d'un conjur (`Spell.type`). `null` = cap (l'ona d'un invisible no és màgia). */
export function spellSound(type: string): string | null {
  if (type === 'ripple') return null;
  if (type === 'fireball') return 'explosio';
  if (FIRE.has(type)) return 'foc';
  if (STORM.has(type)) return 'tro';
  if (HOLY.has(type)) return 'cura';
  return 'magia';
}

/** Fitxers d'un so de l'app (`/sfx/cop-1.mp3`…). */
export function soundFiles(def: SoundDef): string[] {
  return Array.from({ length: def.n }, (_, i) => `${BASE}/sfx/${def.id}-${i + 1}.mp3`);
}
