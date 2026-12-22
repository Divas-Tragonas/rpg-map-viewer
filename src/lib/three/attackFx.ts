/**
 * Mode 3D (v6.45): què porta a la mà un atac i com es veu una màgia. Lògica pura (sense three.js):
 * el DM tria un atac pel nom («Espasa curta», «Arc llarg», «Mossegada») i aquí se'n treu el tipus
 * d'arma; una màgia (`SpellType`) es tradueix en un aspecte (color, projectil, aura…).
 *
 * El resultat viatja dins del cop del DM (`HpHit.w`, cap camp de sync nou): una arma
 * (`WeaponKind`) o el tipus de la màgia (`SpellType`).
 */

export type WeaponKind =
  | 'espasa' | 'espasa_gran' | 'cimitarra' | 'daga' | 'destral' | 'destral_gran' | 'maça' | 'martell'
  | 'llança' | 'alabarda' | 'basto' | 'garrot' | 'arc' | 'ballesta' | 'fona' | 'javelina' | 'escut';

export const WEAPON_KINDS: readonly WeaponKind[] = [
  'espasa', 'espasa_gran', 'cimitarra', 'daga', 'destral', 'destral_gran', 'maça', 'martell',
  'llança', 'alabarda', 'basto', 'garrot', 'arc', 'ballesta', 'fona', 'javelina', 'escut',
];

/** Atac natural o a mans nues (mossegada, urpes, puny): `HpHit.w` = 'mans' → es guarda l'arma (v6.68). */
export const NO_WEAPON = 'mans';

/** A distància: l'arma va a la mà esquerra (arc) o a la dreta (ballesta, fona) i dispara un projectil. */
export const RANGED_WEAPONS: ReadonlySet<WeaponKind> = new Set(['arc', 'ballesta', 'fona']);
/** Es llancen: la mateixa arma fa de projectil (una daga llançada, una javelina). */
export const THROWN_WEAPONS: ReadonlySet<WeaponKind> = new Set(['daga', 'javelina', 'llança', 'destral']);

/**
 * Paraules (català i anglès, sense accents ni majúscules) → arma. L'ordre mana: «espasa gran»
 * abans que «espasa», «ballesta» abans que «arc» (no n'hi ha cap que contingui l'altra, però
 * «arc» és curt i va al final), «destral gran» abans que «destral».
 */
const RULES: readonly [RegExp, WeaponKind][] = [
  [/\b(espasa (gran|bastarda|a dues mans)|montant|greatsword|great sword|bastard sword)\b/, 'espasa_gran'],
  [/\b(cimitarra|scimitar|falcata|sabre|saber)\b/, 'cimitarra'],
  [/\b(espasa|espadi|rapier|estoc|longsword|shortsword|short sword|long sword|sword|blade|fulla)\b/, 'espasa'],
  [/\b(daga|punyal|ganivet|dagger|knife|sica|stiletto)\b/, 'daga'],
  [/\b(destral (gran|de guerra|a dues mans)|greataxe|great axe|battleaxe|battle axe)\b/, 'destral_gran'],
  [/\b(destral|aixa|axe|handaxe|hand axe|hatchet|picola|pic\b|pick)\b/, 'destral'],
  [/\b(martell|maul|hammer|warhammer|mall)\b/, 'martell'],
  [/\b(maça|maca|mace|morning ?star|estrella del mati|mangual|flail)\b/, 'maça'],
  [/\b(alabarda|glaive|guja|halberd|naginata|dall|scythe|falc)\b/, 'alabarda'],
  [/\b(javelina|javelin|dard|dart)\b/, 'javelina'],
  [/\b(llança|llanca|pica|spear|pike|lance|trident|trident)\b/, 'llança'],
  [/\b(basto|baston|bacul|vara|staff|quarterstaff|bordo)\b/, 'basto'],
  [/\b(garrot|porra|club|greatclub|cudgel|tronc)\b/, 'garrot'],
  [/\b(ballesta|crossbow)\b/, 'ballesta'],
  [/\b(fona|sling)\b/, 'fona'],
  [/\b(arc|bow|longbow|shortbow|fletxa|arrow)\b/, 'arc'],
  [/\b(escut|shield bash|cop d'escut)\b/, 'escut'],
];

/** Atacs naturals: no porten res a la mà (el model ja té les urpes i les dents). */
const NATURAL = /\b(mossegada|urpa|urpes|banya|banyes|cop de cua|cua|pinça|pinces|puny|punys|cop de puny|tentacle|tentacles|picada|fibló|agulló|bite|claw|claws|horn|gore|tail|slam|fist|tentacle|sting|talons?|beak|bec|peülles?|hooves|toc)\b/;

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[()[\]{}.,;:+/]/g, ' ');
}

/**
 * L'arma d'un atac pel seu nom. Un atac natural (mossegada, urpes, puny) o un nom que no diu
 * res (« Atac », «Toc paralitzant») → null: el model ataca amb el que té.
 * `kind`: si és a distància i el nom no diu l'arma, un arc (el més corrent).
 */
export function weaponOf(label: string | null | undefined, kind?: 'melee' | 'ranged' | 'thrown' | null): WeaponKind | null {
  const n = norm(label ?? '');
  if (n) {
    // «Maça» sense accent queda «maca»: el patró ja ho preveu.
    for (const [re, w] of RULES) if (re.test(n)) return w;
    if (NATURAL.test(n)) return null;
  }
  return kind === 'ranged' ? 'arc' : null;
}

/** És un atac natural (mossegada, urpes, puny…), que no fa servir cap arma? */
export function isNaturalAttack(label: string | null | undefined): boolean {
  const n = norm(label ?? '');
  return !!n && !RULES.some(([re]) => re.test(n)) && NATURAL.test(n);
}

/**
 * El que viatja a `HpHit.w` per a un atac del menú (v6.68): l'arma pel nom; si el nom no en diu cap, pel tipus de
 * dany (tallant → espasa, perforant → llança si és cos a cos, contundent → maça), perquè tot atac amb arma en porti;
 * un atac natural → `NO_WEAPON` (es guarda l'arma). Un nom que no diu res i sense tipus de dany → null (la que porta).
 */
export function weaponHint(label: string | null | undefined, kind?: 'melee' | 'ranged' | 'thrown' | null, damageType?: string | null): WeaponKind | typeof NO_WEAPON | null {
  const w = weaponOf(label, null);
  if (w) return w;
  if (isNaturalAttack(label)) return NO_WEAPON;
  if (kind === 'ranged') return 'arc';
  switch (damageType) {
    case 'slashing': return 'espasa';
    case 'piercing': return kind === 'thrown' ? 'javelina' : 'llança';
    case 'bludgeoning': return 'maça';
    default: return null;
  }
}

// ── Màgies ───────────────────────────────────────────────────────────────────────────────────

/**
 * Com es veu una màgia en 3D:
 *  - `bolt`: llum a la mà i un projectil que vola fins al destí (bola de foc, projectil màgic);
 *  - `ray`: llum a la mà i un raig que hi arriba de cop (raig de gebre, raig necròtic);
 *  - `touch`: llum a la mà, sense viatge (toc electritzant, curar ferides);
 *  - `breath`: núvol que surt de la boca (alens);
 *  - `aura`: anell i espurnes que pugen al voltant del que la llança (escut, beneir, armadura de mag);
 *  - `hands`: només la llum a les mans (la resta, l'efecte 2D al terra ja ho explica).
 */
export type SpellShape = 'bolt' | 'ray' | 'touch' | 'breath' | 'aura' | 'hands';

export interface SpellLook {
  shape: SpellShape;
  /** Color principal (css) i nucli (més clar). */
  color: string;
  core: string;
  /** Projectils (el projectil màgic en fa tres). */
  count: number;
  /** Mida relativa del projectil o de la llum de la mà. */
  size: number;
}

const LOOKS: Record<string, Omit<SpellLook, 'count' | 'size'> & Partial<Pick<SpellLook, 'count' | 'size'>>> = {
  fireball:         { shape: 'bolt',   color: '#ff7a1a', core: '#fff1c2', size: 1.4 },
  fire_bolt:        { shape: 'bolt',   color: '#ff8a2a', core: '#ffe9b8' },
  magic_missile:    { shape: 'bolt',   color: '#b06cff', core: '#f3e6ff', count: 3, size: 0.7 },
  acid_arrow:       { shape: 'bolt',   color: '#a6e22e', core: '#f2ffd0' },
  radiant_bolt:     { shape: 'bolt',   color: '#ffd84a', core: '#fffbe6', size: 1.1 },
  eye_ray:          { shape: 'ray',    color: '#c084fc', core: '#faf0ff' },
  lightning:        { shape: 'ray',    color: '#ffd200', core: '#ffffff', size: 1.2 },
  magic_beam:       { shape: 'ray',    color: '#9988ff', core: '#f0eeff' },
  ray_of_frost:     { shape: 'ray',    color: '#7dd3fc', core: '#effaff' },
  necrotic_ray:     { shape: 'ray',    color: '#6b5b7b', core: '#c9b8d8' },
  hideous_laughter: { shape: 'ray',    color: '#facc15', core: '#fff8d0', size: 0.8 },
  charm_person:     { shape: 'ray',    color: '#f472b6', core: '#ffe4f1', size: 0.8 },
  hold:             { shape: 'ray',    color: '#ec4899', core: '#ffe0f0' },
  shocking_grasp:   { shape: 'touch',  color: '#93c5fd', core: '#ffffff', size: 1.2 },
  cure_wounds:      { shape: 'touch',  color: '#4ade80', core: '#eaffef' },
  burning_hands:    { shape: 'breath', color: '#f97316', core: '#ffe2b0' },
  breath_fire:      { shape: 'breath', color: '#f97316', core: '#ffe2b0', size: 1.6 },
  breath_cold:      { shape: 'breath', color: '#7dd3fc', core: '#f0fbff', size: 1.6 },
  breath_poison:    { shape: 'breath', color: '#84cc16', core: '#e4f7c0', size: 1.6 },
  breath_acid:      { shape: 'breath', color: '#a3e635', core: '#f0ffd0', size: 1.6 },
  shield:           { shape: 'aura',   color: '#c084fc', core: '#f5ebff' },
  mage_armor:       { shape: 'aura',   color: '#a5b4fc', core: '#eef0ff' },
  bless:            { shape: 'aura',   color: '#facc15', core: '#fff8d6' },
  detect_magic:     { shape: 'aura',   color: '#d8b4fe', core: '#f8f0ff' },
  dread:            { shape: 'aura',   color: '#a855f7', core: '#ead5ff' },
  thunder:          { shape: 'aura',   color: '#93c5fd', core: '#f2f8ff', size: 1.4 },
  vanish:           { shape: 'aura',   color: '#e9d5ff', core: '#ffffff' },
  light:            { shape: 'hands',  color: '#fef08a', core: '#ffffff' },
};

/** Color per defecte d'una màgia que no és a la taula (arcà). */
const DEFAULT_LOOK: SpellLook = { shape: 'hands', color: '#a78bfa', core: '#f1ecff', count: 1, size: 1 };

export function spellLook(type: string | null | undefined, color?: string): SpellLook {
  const l = type ? LOOKS[type] : undefined;
  if (!l) return color ? { ...DEFAULT_LOOK, color } : DEFAULT_LOOK;
  return { count: 1, size: 1, ...l };
}

/** És el tipus d'una màgia coneguda (i no una arma)? */
export function isSpellLook(w: string | null | undefined): boolean {
  return !!w && w in LOOKS;
}

export function isWeaponKind(w: string | null | undefined): w is WeaponKind {
  return !!w && (WEAPON_KINDS as readonly string[]).includes(w);
}
