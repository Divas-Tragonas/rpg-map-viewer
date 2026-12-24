/**
 * Tirades de salvació contra la mort (5e), només dels jugadors. **L'app no tira daus**: el jugador tira a
 * taula i el DM apunta el resultat (`DeathSavesPanel`). A 0 de vida el jugador està «Morint» i conserva el
 * torn i la visió; `defeated` (la X) vol dir mort de debò, i només s'hi posa quan el DM ho confirma.
 */
import type { DeathSaves, DefeatedMap, Player } from '@/types';

export type DeathSaveAction = 'ok' | 'ko' | 'nat20' | 'nat1' | 'stable' | 'die' | 'spare';
export type DeathPhase = 'up' | 'dying' | 'stable' | 'confirm' | 'dead';

const ZERO: DeathSaves = { s: 0, f: 0 };
type Vital = Pick<Player, 'hp' | 'hpMax' | 'deathSaves'>;

export const isDown = (p: Pick<Player, 'hp' | 'hpMax'>): boolean => p.hpMax > 0 && p.hp <= 0;

export function deathPhase(p: Vital, dead: boolean): DeathPhase {
  if (dead) return 'dead';
  if (!isDown(p)) return 'up';
  const d = p.deathSaves ?? ZERO;
  return d.f >= 3 ? 'confirm' : d.s >= 3 ? 'stable' : 'dying';
}

/** Estats que toquen segons la fase: «Morint», «Inconscient» (estable) o cap dels dos. */
export function deathConditions(conds: readonly string[], phase: DeathPhase): string[] {
  const rest = conds.filter(c => c !== 'dying' && c !== 'unconscious');
  if (phase === 'dying' || phase === 'confirm') return [...rest, 'dying'];
  if (phase === 'stable') return [...rest, 'unconscious'];
  return rest;
}

/**
 * Canvi de vida d'un jugador. `hit`: ve d'un atac o d'una màgia; els botons ± de vida no compten mai com a
 * cop (corregir la vida no ha d'apuntar cap fallada). Un cop a 0 de vida és una fallada, o dues si és
 * crític; si el dany que sobra iguala la vida màxima, tres (el DM confirma la mort).
 */
export function applyHp(p: Vital, delta: number, o: { hit?: boolean; crit?: boolean } = {}): { hp: number; deathSaves?: DeathSaves } {
  const before = p.hp ?? p.hpMax;
  const hp = Math.max(0, Math.min(p.hpMax, before + delta));
  if (p.hpMax <= 0 || hp > 0) return { hp };
  if (before > 0) return { hp, deathSaves: o.hit && -(before + delta) >= p.hpMax ? { s: 0, f: 3 } : ZERO };
  const cur = p.deathSaves ?? ZERO;
  if (!o.hit || delta >= 0) return { hp, deathSaves: cur };
  const from = cur.s >= 3 ? ZERO : cur;   // un cop a un estable: torna a començar
  return { hp, deathSaves: { s: from.s, f: -delta >= p.hpMax ? 3 : Math.min(3, from.f + (o.crit ? 2 : 1)) } };
}

/** Resultat d'una tirada (o decisió del DM) a 0 de vida. */
export function applyDeathSave(p: Vital, a: DeathSaveAction): { hp: number; deathSaves?: DeathSaves; dead?: boolean } {
  const d = p.deathSaves ?? ZERO;
  switch (a) {
    case 'nat20': return { hp: Math.min(1, p.hpMax) };
    case 'ok': return { hp: 0, deathSaves: { s: Math.min(3, d.s + 1), f: d.f } };
    case 'ko': return { hp: 0, deathSaves: { s: d.s, f: Math.min(3, d.f + 1) } };
    case 'nat1': return { hp: 0, deathSaves: { s: d.s, f: Math.min(3, d.f + 2) } };
    case 'stable': return { hp: 0, deathSaves: { s: 3, f: 0 } };
    case 'spare': return { hp: 0, deathSaves: { s: d.s, f: 2 } };
    case 'die': return { hp: 0, deathSaves: { s: d.s, f: 3 }, dead: true };
  }
}

/** Qui se salta el torn: els derrotats i els jugadors estables a 0 de vida (ja no tiren). */
export function turnSkips(defeated: DefeatedMap, players: readonly Player[]): DefeatedMap {
  const out = { ...defeated };
  for (const p of players) if (deathPhase(p, false) === 'stable') out[`pl_${p.id}`] = true;
  return out;
}

/**
 * Partides d'abans de la v7.10: un jugador a 0 de vida s'hi desava com a derrotat. Es passa a «Morint»
 * (una mort confirmada sempre porta `deathSaves`, i la X posada a mà a 0 de vida conserva l'estat «Morint»).
 */
export function migrateDown(players: readonly Player[], defeated: DefeatedMap, conditions: Record<string, string[]>) {
  let def = defeated, cond = conditions;
  for (const p of players) {
    const k = `pl_${p.id}`;
    if (!isDown(p) || !def[k] || p.deathSaves || cond[k]?.includes('dying')) continue;
    def = { ...def }; delete def[k];
    cond = { ...cond, [k]: deathConditions(cond[k] ?? [], 'dying') };
  }
  return { defeated: def, conditions: cond };
}
