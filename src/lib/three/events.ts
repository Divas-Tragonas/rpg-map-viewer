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
 * I entre tokens (`frameCues`, v6.37): atac amb l'atacant del cop del DM (`HpHit`), a distància,
 * conjur, gest de torn, empenta i victòria.
 */
import { CELL_M } from './coords';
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
  // Sense velocitat del clip, o una que no és creïble (voladors): el clip al seu ritme.
  if (!native || native < 0.3) return 1;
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
  LOST: 40,     // m: el model tan lluny del punt que l'ha perdut (canvi de mapa…): s'hi col·loca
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
  // Només salta si el punt fa un salt d'un fotograma a l'altre o si el model l'ha perdut del tot. Que el
  // model quedi enrere mentre el DM arrossega de pressa no és un salt (v7.03: abans, a 16 m saltava, i
  // amb la velocitat del joc passava a cada arrossegament).
  if (jump > LOCO.SNAP || Math.hypot(tx - s.x, tz - s.z) > LOCO.LOST) {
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

/**
 * Velocitats de marxa del joc (catàleg `marxes`, `build_speeds.py`): m/s del món, de la plantilla
 * de BG3 de la criatura. `vola`: es desplaça volant (els peus no diuen res de la velocitat).
 */
export interface Marxes { walk?: number; run?: number; sprint?: number; vola?: boolean; font?: string }

/** Velocitats de caminar i córrer amb què es mou el model; `vola`: els peus no diuen res. */
export interface Gaits extends GaitSpeeds { vola: boolean }

/**
 * Caminar i córrer del motor de BG3 (m/s): les plantilles del joc gairebé mai els porten (només
 * Stroll i, algunes, Sprint) i els posa el motor. 2 i 3,75 són els d'un humà (dades de mods; no
 * surten a cap fitxer extret).
 */
export const HUMAN_GAITS = { walk: 2, run: 3.75 };

/**
 * Marxes del model: les del joc (`marxes`) on n'hi ha, i les del motor (humà) on no. La mesura dels
 * peus del clip NO decideix la velocitat (sortia a 0 en els voladors, córrer més lent que caminar
 * en nans i elfs, 0,8 en halflings): només ajusta el ritme del clip (`credibleClipSpeeds`).
 */
export function gameGaits(m: Marxes | null | undefined): Gaits {
  const walk = m?.walk && m.walk >= 0.5 ? m.walk : HUMAN_GAITS.walk;
  const run = m?.run && m.run > walk ? m.run : Math.max(HUMAN_GAITS.run, walk * (HUMAN_GAITS.run / HUMAN_GAITS.walk));
  return { walk, run, sprint: m?.sprint && m.sprint > run ? m.sprint : undefined, vola: !!m?.vola };
}

/**
 * Velocitats natives dels clips (mesurades als peus) que es poden creure per ajustar-ne el ritme:
 * caminar ≥ 0,9 m/s, córrer més ràpid que caminar (×1,2) i esprintar més que córrer. Les altres,
 * absents (el clip va a ritme 1). Voladors: cap.
 */
export function credibleClipSpeeds(n: GaitSpeeds | null, vola: boolean): Partial<GaitSpeeds> {
  if (!n || vola) return {};
  const walk = n.walk >= 0.9 ? n.walk : undefined;
  const run = n.run && n.run >= 1.6 && (!walk || n.run > walk * 1.2) ? n.run : undefined;
  const sprint = n.sprint && run && n.sprint > run * 1.1 ? n.sprint : undefined;
  return { walk, run, sprint };
}

/** Caselles a partir de les quals el model corre en lloc de caminar (en combat i fora). */
export const RUN_FROM_CELLS = { combat: 3, calma: 5 };

/**
 * Velocitat de creuer per a un desplaçament de `distM` metres: caminant si és curt, corrent si és
 * llarg (fora de combat camina més sovint).
 */
export function cruiseFor(g: GaitSpeeds, distM: number, combat: boolean): number {
  const cells = distM / CELL_M;
  return cells < (combat ? RUN_FROM_CELLS.combat : RUN_FROM_CELLS.calma) ? g.walk : (g.run ?? g.walk);
}

/** Llargada d'un camí (m). */
export function routeLength(pts: readonly { x: number; z: number }[]): number {
  let d = 0;
  for (let k = 1; k < pts.length; k++) d += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
  return d;
}

/** Camí que segueix el model (vorejant parets): punts en m i el següent per on ha de passar. */
export interface LocoRoute { pts: { x: number; z: number }[]; i: number; /** Velocitat de creuer triada en començar (`cruiseFor`). */ v?: number }

/**
 * Un pas pel camí: avança `v·dt` per la polilínia (sense retallar cantonades), a `vMax` de
 * creuer, i frena per aturar-se just al final. Torna `true` quan hi ha arribat.
 */
export function locoRoute(s: Loco, r: LocoRoute, dt: number, vMax: number): boolean {
  const end = r.pts[r.pts.length - 1];
  s.tx = end.x; s.tz = end.z; s.vt = 0; s.vf = 0;
  if (dt <= 0) return false;
  let rem = Math.hypot(r.pts[r.i].x - s.x, r.pts[r.i].z - s.z);
  for (let k = r.i + 1; k < r.pts.length; k++) rem += Math.hypot(r.pts[k].x - r.pts[k - 1].x, r.pts[k].z - r.pts[k - 1].z);
  if (rem < 1e-3) { s.x = end.x; s.z = end.z; s.v = 0; s.intent = 0; return true; }
  s.intent = vMax;
  const want = Math.min(vMax, Math.sqrt(2 * LOCO.BRAKE * rem));
  s.v = want > s.v ? Math.min(want, s.v + LOCO.ACCEL * dt) : Math.max(want, s.v - LOCO.BRAKE * dt);
  let step = Math.min(rem, Math.max(s.v, 0.05) * dt);
  while (step > 0) {
    const to = r.pts[r.i], ex = to.x - s.x, ez = to.z - s.z, d = Math.hypot(ex, ez);
    if (d > 1e-6) { s.dx = ex; s.dz = ez; }
    if (d <= step) {
      s.x = to.x; s.z = to.z; step -= d;
      if (r.i >= r.pts.length - 1) break;
      r.i++;
    } else {
      s.x += (ex / d) * step; s.z += (ez / d) * step; step = 0;
    }
  }
  if (r.i >= r.pts.length - 1 && Math.hypot(end.x - s.x, end.z - s.z) < 1e-3) { s.v = 0; s.intent = 0; return true; }
  return false;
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

// ── Esdeveniments d'escena (v6.37): el que passa entre tokens d'un fotograma a l'altre ──────────

/** El que cal saber d'un token per decidir els esdeveniments d'escena (posició i radi en m). */
export interface CueToken {
  key: string;
  x: number; z: number; r: number;
  side: 'pl' | 'enemy' | 'ally';
  hp: number | null;
  down: boolean;
  /** Últim cop del DM (`HpHit`): comptador, tipus i qui l'ha fet. */
  hitN?: number; hitK?: 'melee' | 'ranged' | 'spell'; hitA?: string;
  /** Amb què (v6.45): arma (`WeaponKind`) o tipus de màgia (`HpHit.w`). */
  hitW?: string;
  /** Empès o estirat ara mateix (camí a `FORCED_PATH_SPEED`). */
  forced?: boolean;
}

/** Efecte de màgia actiu: origen (m) i si és de les llargues (àrea, concentració). */
export interface CueSpell { id: string; x: number; z: number; long: boolean }

export interface CueFrame {
  combat: boolean;
  activeKey: string | null;
  tokens: CueToken[];
  spells: CueSpell[];
}

export type AttackKind = 'melee' | 'ranged' | 'cast' | 'cast_long';

/** Un token ataca (o llança): `victim` null = conjur sense víctima (l'efecte sol). */
export interface CueAttack {
  attacker: string; victim: string | null; kind: AttackKind;
  /** Amb què (v6.45): l'arma o el tipus de màgia del cop del DM. */
  weapon?: string;
  /** Efecte de màgia que ha fet llançar (id de `CueSpell`). */
  spell?: string;
}
/** Una animació puntual sense víctima (gest de torn, victòria, empenta). */
export interface CueOne { key: string; slot: Slot }

/** Abast del cos a cos de vora a vora (5 peus ≈ 1,5 m) amb una mica de marge. */
export const MELEE_REACH_M = 1.6;

/** Efectes llargs (àrea o concentració): `cast_long`; la resta, `cast_short`. */
const LONG_SPELLS = new Set(['fireball', 'sleep', 'grease', 'hideous_laughter', 'bless', 'charm_person', 'burning_hands']);
export function isLongSpell(type: string, aoeFt?: number): boolean {
  return (aoeFt ?? 0) > 0 || LONG_SPELLS.has(type) || type.startsWith('breath_');
}

/** El token que hi ha en un punt (m): dels que el tenen a dins, el més proper; null si no n'hi ha cap. */
export function tokenAtPoint(tokens: readonly Pick<CueToken, 'key' | 'x' | 'z' | 'r'>[], x: number, z: number, reach: (r: number) => number = r => r): string | null {
  let best: string | null = null, bd = Infinity;
  for (const t of tokens) {
    const d = Math.hypot(t.x - x, t.z - z);
    if (d <= reach(t.r) && d < bd) { best = t.key; bd = d; }
  }
  return best;
}

/**
 * Què ha passat entre dos fotogrames (taula `events.json`): atacs (qui, a qui, de quin tipus),
 * conjurs llançats, gest d'inici de torn, empentes i victòria. Pur: es prova sense three.js.
 */
export function frameCues(prev: CueFrame | null, cur: CueFrame): { attacks: CueAttack[]; ones: CueOne[]; loose: string[] } {
  const attacks: CueAttack[] = [], ones: CueOne[] = [], loose: string[] = [];
  if (!prev) return { attacks, ones, loose };
  const before = new Map(prev.tokens.map(t => [t.key, t]));
  const byKey = new Map(cur.tokens.map(t => [t.key, t]));
  // Torn nou.
  if (cur.combat && cur.activeKey && cur.activeKey !== prev.activeKey) {
    const t = byKey.get(cur.activeKey);
    if (t && !t.down) ones.push({ key: t.key, slot: 'emote_ready' });
  }
  // Conjurs: un efecte nou que neix damunt d'un token → aquest el llança; lluny de cap (un parany, un traç lliure) → `loose`.
  // Van abans que els cops: si el conjur i el seu dany arriben al mateix fotograma, el cop és d'aquest conjur i no un altre.
  const seen = new Set(prev.spells.map(s => s.id));
  for (const s of cur.spells) {
    if (seen.has(s.id)) continue;
    const by = tokenAtPoint(cur.tokens.filter(t => !t.down), s.x, s.z, r => Math.max(r * 1.3, 0.8));
    if (by) attacks.push({ attacker: by, victim: null, kind: s.long ? 'cast_long' : 'cast', spell: s.id });
    else loose.push(s.id);
  }
  // Cops: la vida baixa. Qui ataca: el que diu el cop del DM; si no, el token del torn.
  for (const t of cur.tokens) {
    const p = before.get(t.key);
    if (!p || p.hp === null || t.hp === null || t.hp >= p.hp) continue;
    const fresh = t.hitN !== undefined && t.hitN !== p.hitN;
    const by = fresh && t.hitA && t.hitA !== t.key ? t.hitA : attackerFor(t.key, cur.activeKey);
    const a = by ? byKey.get(by) : undefined;
    if (!a || a.down) continue;
    let kind: AttackKind = fresh && t.hitK === 'spell' ? 'cast' : fresh && t.hitK === 'ranged' ? 'ranged' : 'melee';
    if (kind === 'melee' && Math.hypot(t.x - a.x, t.z - a.z) - t.r - a.r > MELEE_REACH_M) kind = 'ranged';
    attacks.push({ attacker: a.key, victim: t.key, kind, ...(fresh && t.hitW ? { weapon: t.hitW } : {}) });
  }
  // Empentes: en començar el moviment forçat, el cop.
  for (const t of cur.tokens) if (t.forced && !before.get(t.key)?.forced && !t.down) ones.push({ key: t.key, slot: 'hit' });
  // Victòria: s'acaba el combat amb tots els enemics a terra → els jugadors drets celebren.
  if (prev.combat && !cur.combat) {
    const foes = cur.tokens.filter(t => t.side === 'enemy');
    if (foes.length && foes.every(t => t.down))
      for (const t of cur.tokens) if (t.side === 'pl' && !t.down) ones.push({ key: t.key, slot: 'emote_victory' });
  }
  return { attacks, ones, loose };
}

/**
 * Cops seguits (v6.38): el DM sovint treu el dany clic a clic al «−», i cada clic és un canvi de vida.
 * Sense fusionar, 7 clics feien 7 atacs i 7 cops en fila, i la mort arribava segons tard.
 */
export const ATTACK_MERGE_S = 1.2;   // un atac de fa menys d'això no es torna a començar
export const HIT_MERGE_S = 0.45;     // un cop (o curació) de fa menys d'això absorbeix el nou

export interface Queued { slot: Slot; t: number; hold?: boolean }

const isHit = (s: Slot): boolean => s === 'hit' || s === 'hit_heavy';

/**
 * Afegeix `ev` a la cua d'un token fusionant cops i curacions seguits. `recent`: el que fa ara i des
 * de quan (s). Retorna la cua nova (no toca l'original).
 *   · cop amb un altre cop a la cua → un de sol (el dur guanya, i el moment més aviat);
 *   · cop just després d'un altre que ja ha començat → res;
 *   · curació amb una altra a la cua o just començada → res;
 *   · mort → fora els cops pendents (arriba al primer impacte, no després de tots).
 */
export function mergeQueued(queue: Queued[], ev: Queued, recent: { slot: Slot; age: number } | null): Queued[] {
  const q = queue.slice();
  if (isHit(ev.slot)) {
    const i = q.findIndex(p => isHit(p.slot));
    if (i >= 0) {
      q[i] = { ...q[i], slot: q[i].slot === 'hit_heavy' || ev.slot === 'hit_heavy' ? 'hit_heavy' : 'hit', t: Math.min(q[i].t, ev.t) };
      return q;
    }
    if (q.some(p => p.slot === 'death')) return q;
    if (recent && isHit(recent.slot) && recent.age < HIT_MERGE_S) return q;
    q.push(ev);
    return q;
  }
  if (ev.slot === 'heal_receive') {
    if (q.some(p => p.slot === 'heal_receive') || (recent?.slot === 'heal_receive' && recent.age < HIT_MERGE_S)) return q;
    q.push(ev);
    return q;
  }
  if (ev.slot === 'death') {
    const hits = q.filter(p => isHit(p.slot));
    const t = hits.length ? Math.min(ev.t, ...hits.map(p => p.t)) : ev.t;
    return [...q.filter(p => !isHit(p.slot)), { ...ev, t }];
  }
  q.push(ev);
  return q;
}
