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

/**
 * Animació de fons (en bucle) segons l'estat i la velocitat actual en m/s. Amb `gait` (la marxa
 * que tria `pickGait`, amb histèresi) mana aquesta i no els llindars fixos.
 */
export function baseSlot(s: TokenSnap, speed: number, gait?: Gait): Slot {
  if (isDown(s)) return 'death';
  if (s.conditions.includes('prone')) return 'prone_loop';
  if (STUN.some(c => s.conditions.includes(c))) return 'stunned_loop';
  if (gait === 'walk' || gait === 'run' || gait === 'sprint') return gait;
  if (gait === undefined && speed > RUN_THRESHOLD) return 'run';
  if (gait === undefined && speed > MOVE_EPS) return 'walk';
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
export function locomotionTimeScale(speed: number, native: number | undefined, lo = 0.4, hi = 2.5): number {
  if (!native || native <= 0) return 1;
  return Math.min(hi, Math.max(lo, speed / native));
}

// ── Locomoció del model 3D ──────────────────────────────────────────────────────────────────
// El model no copia la posició 2D fotograma a fotograma (el 2D avança a cops de fotograma i
// frena en exponencial: arrencades seques, cua lenta i velocitat sorollosa → peus que rellisquen).
// La segueix amb un controlador propi, com un personatge de joc: velocitat de creuer que
// l'animació pot seguir, acceleració i frenada constants i curtes, i arribada exacta al punt.

export type Gait = 'idle' | 'walk' | 'run' | 'sprint';

export interface Loco {
  x: number; z: number;   // posició del model (m)
  v: number;              // velocitat actual (m/s)
  intent: number;         // velocitat de creuer cap on va (m/s), sense la frenada final
  dx: number; dz: number; // direcció de l'últim pas
  vt: number;             // velocitat estimada del punt 2D que segueix (m/s, suavitzada)
  vf: number;             // la mateixa, poc suavitzada (per decidir la marxa en arrencar)
  tx: number; tz: number; // últim punt 2D vist
}

export const LOCO = {
  ACCEL: 9,     // m/s²: de 0 a 3 m/s en ~0,33 s
  BRAKE: 11,    // m/s²: de 3 m/s a 0 en ~0,27 s (0,4 m)
  SNAP: 8,      // m: més lluny que això d'un fotograma a l'altre = salt (teletransport, càrrega)
  VT_TAU: 0.12, // s: suavitzat de la velocitat del punt 2D
  VF_TAU: 0.03, // s: el mateix, ràpid
};

export function newLoco(x: number, z: number): Loco {
  return { x, z, v: 0, intent: 0, dx: 0, dz: 0, vt: 0, vf: 0, tx: x, tz: z };
}

/**
 * Un pas del controlador cap al punt 2D (tx, tz). `vMax`: velocitat màxima que l'animació
 * pot seguir sense lliscar. Independent del ritme de fotogrames (acceleració per dt).
 */
export function locoStep(s: Loco, tx: number, tz: number, dt: number, vMax: number): void {
  if (dt <= 0) return;
  const jump = Math.hypot(tx - s.tx, tz - s.tz);
  if (jump > LOCO.SNAP || Math.hypot(tx - s.x, tz - s.z) > LOCO.SNAP * 2) {
    Object.assign(s, newLoco(tx, tz));
    return;
  }
  // Velocitat del punt 2D (per no frenar en atrapar-lo mentre encara corre).
  s.vt += (jump / dt - s.vt) * (1 - Math.exp(-dt / LOCO.VT_TAU));
  s.vf += (jump / dt - s.vf) * (1 - Math.exp(-dt / LOCO.VF_TAU));
  s.tx = tx; s.tz = tz;
  const ex = tx - s.x, ez = tz - s.z, d = Math.hypot(ex, ez);
  if (d < 1e-3) {
    s.x = tx; s.z = tz;
    // Al punt i el punt quiet: aturat (sense cua de walk mentre la velocitat estimada s'esvaeix).
    s.v = jump < 1e-4 || s.vt < 0.05 ? 0 : Math.min(s.v, s.vt);
    s.intent = s.v > 0 ? Math.max(s.vf, s.v) : 0;
    return;
  }
  // De creuer: el que permet el clip, o el que va el punt si va més a poc a poc i ja s'hi és a
  // tocar (seguir-lo, no avançar-lo). Mentre frena per aturar-se, la intenció no baixa: la marxa
  // es manté fins a parar.
  s.intent = d > 0.6 || s.vf > vMax ? vMax : Math.max(s.vf, Math.min(s.intent, vMax));
  // La velocitat més alta que encara permet aturar-se just al punt, més la del punt mateix.
  // Si el punt està frenant (el 2D s'atura amb una cua exponencial i acaba de cop), no se li
  // suma la seva velocitat: el model fa la seva pròpia frenada fins a l'últim punt i no arriba
  // corrent a un punt que s'atura en sec.
  const follow = s.vf < s.vt - 0.15 ? 0 : Math.min(s.vt, s.vf);
  const want = Math.min(vMax, Math.sqrt(2 * LOCO.BRAKE * d) + follow);
  s.v = want > s.v ? Math.min(want, s.v + LOCO.ACCEL * dt) : Math.max(want, s.v - LOCO.BRAKE * dt);
  const step = Math.min(d, s.v * dt);
  // Ha atrapat el punt: la velocitat és la que s'ha mogut de veritat (si no, l'animació aniria
  // més de pressa que el model i els peus rellisquen).
  if (step < s.v * dt) s.v = step / dt;
  s.x += (ex / d) * step; s.z += (ez / d) * step;
  s.dx = ex; s.dz = ez;
  if (step >= d && s.vt < 0.05) s.v = 0;
}

/** Velocitats natives dels clips de locomoció (m/s), ja a l'escala del model. */
export interface GaitSpeeds { walk: number; run?: number; sprint?: number }

/**
 * Marxa segons la velocitat que es vol portar (`intent`: la de creuer cap on va, no la
 * instantània), amb histèresi: no salta de marxa a cada fotograma quan la velocitat ronda un
 * llindar, i en arrencar o frenar per aturar-se no passa per walk (BG3 tampoc: arrenca i
 * s'atura amb la marxa del desplaçament). `v`: velocitat actual (per saber si està quiet).
 */
export function pickGait(prev: Gait, v: number, intent: number, n: GaitSpeeds): Gait {
  if (v < (prev === 'idle' ? 0.08 : 0.03) && intent < 0.08) return 'idle';
  const order: Gait[] = ['walk'];
  if (n.run && n.run > n.walk) order.push('run');
  if (n.sprint && n.sprint > (n.run ?? n.walk)) order.push('sprint');
  const speed = (g: Gait) => (g === 'sprint' ? n.sprint! : g === 'run' ? n.run! : n.walk);
  // Llindar entre dues marxes consecutives: pujar a la de dalt quan la de baix aniria a ×1,4
  // (o a la seva velocitat nativa, si és més baixa); baixar-hi per sota de ×1,15.
  const upAt = (lo: Gait, hi: Gait) => Math.min(speed(hi), speed(lo) * 1.4);
  const downAt = (lo: Gait, hi: Gait) => Math.min(speed(hi) * 0.9, speed(lo) * 1.15);
  let i = Math.max(0, order.indexOf(prev));
  while (i + 1 < order.length && intent > upAt(order[i], order[i + 1])) i++;
  while (i > 0 && intent < downAt(order[i - 1], order[i])) i--;
  return order[i];
}
