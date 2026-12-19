/**
 * Mode 3D: de l'estat de l'app a animacions (pur, sense three.js; té tests).
 *
 * L'app no té cap missatge «ataca»: el DM entra els danys a mà. Aquí només es reacciona als
 * canvis d'estat que ja viatgen (hp, derrotat, condicions, torn, moviment) — taula a
 * docs/3d/sheets/events.json:
 *   - Moviment → walk / run (segons velocitat), amb la velocitat del clip ajustada.
 *   - Baixa d'hp → hit, o hit_heavy si perd > 25 % de l'hp màxim d'un cop.
 *     Si hi ha un torn actiu d'un altre token, aquest fa attack_melee_N i la víctima reacciona
 *     quan arriba l'impacte del clip.
 *   - Puja d'hp (curació) → heal_receive.
 *   - hp 0 / derrotat / inconscient → death (es queda a l'última posa).
 *   - Torna de derrotat → get_up.
 *   - prone → knockdown + prone_loop; deixa de ser-ho → get_up.
 *   - paralyzed / stunned / petrified → stunned_loop (petrified, a més, congela).
 *   - Combat actiu → idle_combat en lloc d'idle.
 */
import type { Slot } from './catalog';

export interface TokenSnap {
  hp: number | null;      // null = sense punts de vida (no reacciona a danys)
  hpMax: number | null;
  defeated: boolean;
  conditions: readonly string[];
  combat: boolean;
}

export interface OneShot {
  slot: Slot;
  /** Retard en segons abans d'arrencar (impacte de l'atac de l'atacant). */
  delay?: number;
  /** Si és true, en acabar es queda a l'última posa (death, knockdown abans del loop). */
  hold?: boolean;
}

export const RUN_THRESHOLD = 2.6; // m/s: per sobre, corre
export const MOVE_EPS = 0.05;     // m/s: per sota, quiet

const STUN = ['paralyzed', 'stunned', 'petrified'];

export function isDown(s: TokenSnap): boolean {
  return s.defeated || (s.hp !== null && s.hp <= 0) || s.conditions.includes('unconscious') || s.conditions.includes('dying');
}

/** Animació de fons (en bucle) segons l'estat i la velocitat actual en m/s. */
export function baseSlot(s: TokenSnap, speed: number): Slot {
  if (isDown(s)) return 'death';
  if (s.conditions.includes('prone')) return 'prone_loop';
  if (STUN.some(c => s.conditions.includes(c))) return 'stunned_loop';
  if (speed > RUN_THRESHOLD) return 'run';
  if (speed > MOVE_EPS) return 'walk';
  return s.combat ? 'idle_combat' : 'idle';
}

/** Animacions puntuals que provoca el pas d'un estat a l'altre. */
export function diffEvents(prev: TokenSnap, next: TokenSnap, hitDelay = 0): OneShot[] {
  const out: OneShot[] = [];
  const wasDown = isDown(prev), nowDown = isDown(next);
  if (!wasDown && nowDown) {
    out.push({ slot: 'death', hold: true, delay: hitDelay || undefined });
    return out;
  }
  if (wasDown && !nowDown) {
    out.push({ slot: 'get_up' });
    return out;
  }
  if (nowDown) return out;
  if (prev.hp !== null && next.hp !== null && next.hp < prev.hp) {
    const lost = prev.hp - next.hp;
    const heavy = next.hpMax ? lost > 0.25 * next.hpMax : false;
    out.push({ slot: heavy ? 'hit_heavy' : 'hit', delay: hitDelay || undefined });
  } else if (prev.hp !== null && next.hp !== null && next.hp > prev.hp) {
    out.push({ slot: 'heal_receive' });
  }
  const pProne = prev.conditions.includes('prone'), nProne = next.conditions.includes('prone');
  if (!pProne && nProne) out.push({ slot: 'knockdown', hold: true });
  if (pProne && !nProne) out.push({ slot: 'get_up' });
  return out;
}

/**
 * Qui ataca quan un token perd hp: el token del torn actiu, si n'hi ha i no és la víctima.
 * Torna la clau de l'atacant o null.
 */
export function attackerFor(victimKey: string, activeTurnKey: string | null): string | null {
  if (!activeTurnKey || activeTurnKey === victimKey) return null;
  return activeTurnKey;
}

/** Alternativa quan un slot no existeix en un rig (els opcionals poden faltar: «cap»). */
export const SLOT_FALLBACK: Partial<Record<Slot, Slot[]>> = {
  idle_combat: ['idle'],
  run: ['walk'],
  attack_melee_2: ['attack_melee_1', 'attack_ranged'],
  attack_melee_3: ['attack_melee_1', 'attack_ranged'],
  attack_melee_1: ['attack_ranged'],
  attack_ranged: ['attack_melee_1'],
  cast_short: ['cast_long', 'attack_ranged', 'attack_melee_1'],
  cast_long: ['cast_short', 'attack_ranged', 'attack_melee_1'],
  hit_heavy: ['hit'],
  knockdown: ['death'],
  prone_loop: ['death'],
  stunned_loop: ['idle_combat', 'idle'],
  heal_receive: [],
  dodge: [],
  get_up: [],
  emote_ready: [],
  emote_taunt: [],
  emote_victory: [],
  talk: [],
};

export function resolveSlot(slot: Slot, has: (s: Slot) => boolean): Slot | null {
  if (has(slot)) return slot;
  for (const alt of SLOT_FALLBACK[slot] ?? []) if (has(alt)) return alt;
  return null;
}

/** Ajust de velocitat del clip de locomoció perquè els peus no rellisquin. */
export function locomotionTimeScale(speed: number, native: number | undefined): number {
  if (!native || native <= 0) return 1;
  return Math.min(2.5, Math.max(0.4, speed / native));
}
