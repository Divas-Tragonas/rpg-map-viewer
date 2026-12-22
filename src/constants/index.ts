import type { Condition, Element, SpellType } from '@/types';

// Versió de l'aplicació que es mostra a les pantalles de DM i jugador.
export const APP_VERSION = 'v6.85';

// Estats oficials de D&D 5e, en l'ordre de la làmina de referència.
// Cada estat porta el seu **color propi** (abans eren gairebé tots vermells/grisos):
// és el que permet endevinar d'un cop d'ull quins estats té un token quan n'acumula
// uns quants. L'isotip vectorial de cada `id` viu a `src/lib/conditions/icons.ts`.
//
// Els estats NO tenyeixen el token sencer: amb dos o tres estats alhora els tints se
// sumaven i el color final no volia dir res. L'única excepció és `invisible`, que no
// es fa amb cap `tint` sinó amb el tractament propi de `render/tokens.ts` (alpha del
// fantasma i contorn blau de guions).
export const CONDITIONS: Condition[] = [
  { id: 'blinded',       label: 'Encegat',     es: 'Cegado',       en: 'Blinded',       color: '#3f3f46' },
  { id: 'charmed',       label: 'Encisat',     es: 'Hechizado',    en: 'Charmed',       color: '#ec4899' },
  { id: 'deafened',      label: 'Ensordit',    es: 'Ensordecido',  en: 'Deafened',      color: '#a1a1aa' },
  { id: 'exhaustion',    label: 'Cansament',   es: 'Cansancio',    en: 'Exhaustion',    color: '#a16207' },
  { id: 'frightened',    label: 'Espantat',    es: 'Asustado',     en: 'Frightened',    color: '#7c3aed' },
  { id: 'grappled',      label: 'Agafat',      es: 'Agarrado',     en: 'Grappled',      color: '#0e7490' },
  { id: 'incapacitated', label: 'Incapacitat', es: 'Incapacitado', en: 'Incapacitated', color: '#dc2626' },
  { id: 'invisible',     label: 'Invisible',   es: 'Invisible',    en: 'Invisible',     color: '#67e8f9' },
  { id: 'paralyzed',     label: 'Paralitzat',  es: 'Paralizado',   en: 'Paralyzed',     color: '#facc15' },
  { id: 'petrified',     label: 'Petrificat',  es: 'Petrificado',  en: 'Petrified',     color: '#78716c' },
  { id: 'poisoned',      label: 'Enverinat',   es: 'Envenenado',   en: 'Poisoned',      color: '#16a34a' },
  { id: 'prone',         label: 'Tombat',      es: 'Derribado',    en: 'Prone',         color: '#c2410c' },
  { id: 'restrained',    label: 'Retingut',    es: 'Apresado',     en: 'Restrained',    color: '#4f46e5' },
  { id: 'stunned',       label: 'Atordit',     es: 'Aturdido',     en: 'Stunned',       color: '#f97316' },
  { id: 'unconscious',   label: 'Inconscient', es: 'Inconsciente', en: 'Unconscious',   color: '#1e40af' },
  { id: 'dying',         label: 'Morint',      es: 'Muriendo',     en: 'Dying',         color: '#7f1d1d' },
  // Beneficis de màgies (v5 snapshot 5): no són estats de 5e, però es marquen igual al token
  // perquè es vegi qui els té i, en combat, s'acaben sols (`lib/rules/timed-effects.ts`).
  { id: 'shielded',      label: 'Escut',       es: 'Escudo',       en: 'Shield',        color: '#8b5cf6', buff: true },
  { id: 'blessed',       label: 'Beneït',      es: 'Bendecido',    en: 'Blessed',       color: '#eab308', buff: true },
  { id: 'mage_armored',  label: 'Armadura de mag', es: 'Armadura de mago', en: 'Mage Armor', color: '#6366f1', buff: true },
  // Invisibilitat (v5.45): contornejat pel Foc feèric (es veu encara que sigui invisible, i els atacs
  // contra ell tenen avantatge) i qui veu les criatures invisibles (Veure la invisibilitat, vista cega).
  { id: 'outlined',      label: 'Contornejat', es: 'Perfilado',    en: 'Outlined',      color: '#c084fc' },
  { id: 'see_invisible', label: 'Veu l\'invisible', es: 'Ve lo invisible', en: 'Sees invisible', color: '#22d3ee', buff: true },
];

export const CONDITIONS_BY_ID = new Map(CONDITIONS.map(c => [c.id, c]));

export const ELEMENTS: Element[] = [
  { id: 'fire',      label: 'Foc',     color: '#ff6b00', glow: '#ff4400', emoji: '🔥' },
  { id: 'ice',       label: 'Gel',     color: '#7dd3fc', glow: '#38bdf8', emoji: '❄️'  },
  { id: 'water',     label: 'Aigua',   color: '#3b82f6', glow: '#60a5fa', emoji: '💧' },
  { id: 'poison',    label: 'Verí',    color: '#22c55e', glow: '#16a34a', emoji: '☠️'  },
  { id: 'lightning', label: 'Llamps',  color: '#eab308', glow: '#fde047', emoji: '⚡' },
  { id: 'magic',     label: 'Màgia',   color: '#a855f7', glow: '#7c3aed', emoji: '✨' },
];

export const ELEMENTS_BY_ID = new Map(ELEMENTS.map(e => [e.id, e]));

export const PALETTE = [
  '#f0e8d8', '#555555', '#e05555', '#4f8fd6', '#52b86e',
  '#a366c4', '#e08030', '#42baba', '#d4ae38', '#92a4a4',
];

// Velocitat de moviment per defecte dels jugadors, en peus (1 casella = 5 ft)
export const DEFAULT_SPEED_FT = 30;

// Radi de visió per defecte dins de sales fosques, en peus (llum que emet cada token de jugador)
export const DEFAULT_VISION_FT = 30;

// Party actual de la campanya. La vida (hpMax) és provisional: els jugadors van
// pujar de nivell i encara no en tenim els valors reals — s'ajustaran des del
// PlayersPanel quan es confirmin a la propera sessió.
export const DEFAULT_PARTY = [
  // `sprite`: figureta de l'estil Píxel (criatura del paquet Oryx, veure `lib/sprites`).
  // `hpMax` i `speed`: els de la fitxa de cada personatge (Notion, nivell 1). Amb la fitxa de la
  // API carregada, la vida màxima se sincronitza sola amb la seva (veure `syncPlayersHpMax`).
  { name: 'Jaume III',  color: '#e05555', hpMax: 12, speed: 30, sprite: 'templar_axe' },        // Vermell
  { name: 'Liriandor',  color: '#4f8fd6', hpMax: 8,  speed: 30, sprite: 'wizard' },             // Blau
  { name: 'Yunquerin',  color: '#d4ae38', hpMax: 11, speed: 25, sprite: 'dwarf_cleric' },   // Groc
  { name: 'Espardeny',  color: '#52b86e', hpMax: 21, speed: 30, sprite: 'warrior_green' },      // Verd
  { name: 'Cigarramic', color: '#a366c4', hpMax: 17, speed: 25, sprite: 'halfling_thief~2' }, // Lila
];
/** Colors per als membres del grup que no en tenen (fitxes noves): els del grup i uns quants més. */
export const PARTY_PALETTE = [...DEFAULT_PARTY.map(p => p.color), '#e08a3c', '#3cbcb4', '#d45fa0', '#8a9a5b'];
/**
 * Figureta que tenia cada membre de la colla abans de la v4.95. Una partida desada que encara
 * porta aquesta figureta passa a la nova en carregar-se (`partySprite`); si el DM n'havia triat
 * una altra, es respecta.
 */
const OLD_PARTY_SPRITES: Record<string, string> = {
  'Jaume III': 'knight', Liriandor: 'elf_wizard', Espardeny: 'halfling_thief', Cigarramic: 'barbarian_m',
};
export function partySprite(name: string, sprite: string | undefined): string | undefined {
  if (!sprite || OLD_PARTY_SPRITES[name] !== sprite) return sprite;
  return DEFAULT_PARTY.find(p => p.name === name)?.sprite ?? sprite;
}
/** Figureta per defecte d'un jugador nou a l'estil Píxel. */
export const DEFAULT_PLAYER_SPRITE = 'warrior_m';

// `xp`: la de D&D 5e pel seu valor de desafiament (el que es reparteix en acabar el combat).
/**
 * Plantilles d'enemics de la Biblioteca (genèriques + Castell de la Fumarola + aliats). Viuen a
 * `lib/bestiary.ts`, junt amb el Bestiari Oryx, perquè és un sol catàleg.
 */
export { ENEMY_TEMPLATES } from '@/lib/bestiary';

export { ENEMY_IMAGES } from '@/lib/enemy-images';

/**
 * Totes les màgies amb efecte al mapa. `mode` és el gest que les llança (veure
 * `SPELL_MODES`): 'path' segueixen un traç, 'line' van en línia recta, 'area' cauen en un
 * punt dins d'un abast en peus i 'self' surten del mateix llançador. `tokenOnly` → només
 * es llancen des del grimori d'un token (toc o personal: sense llançador no tenen sentit),
 * així no omplen les rodes dels gestos.
 */
export const SPELL_TYPES: readonly { type: SpellType; emoji: string; color: string; title: string; mode: 'path' | 'line' | 'area' | 'self'; tokenOnly?: boolean; monster?: boolean }[] = [
  { type: 'fireball',          emoji: '🔥', color: '#ff8800', title: 'Bola de foc',     mode: 'path' },
  { type: 'lightning',         emoji: '⚡', color: '#ffd200', title: 'Raig elèctric',   mode: 'path' },
  { type: 'magic_beam',        emoji: '✨', color: '#9988ff', title: 'Raig màgic',      mode: 'path' },
  { type: 'magic_missile',     emoji: '🔮', color: '#c084fc', title: 'Projectil màgic', mode: 'line' },
  { type: 'hideous_laughter',  emoji: '😂', color: '#facc15', title: 'Riure horrible',  mode: 'line' },
  { type: 'burning_hands',     emoji: '🤲', color: '#f97316', title: 'Mans ardents',    mode: 'line' },
  { type: 'ray_of_frost',      emoji: '❄️', color: '#7dd3fc', title: 'Raig de gebre',   mode: 'line' },
  { type: 'shocking_grasp',    emoji: '🫳', color: '#93c5fd', title: 'Toc electritzant', mode: 'line', tokenOnly: true },
  { type: 'charm_person',      emoji: '💞', color: '#f472b6', title: 'Encisar persona', mode: 'line' },
  { type: 'sleep',             emoji: '💤', color: '#818cf8', title: 'Dormir',          mode: 'area' },
  { type: 'grease',            emoji: '🫙', color: '#a3e635', title: 'Greix',           mode: 'area' },
  { type: 'sacred_flame',      emoji: '🕯️', color: '#fde68a', title: 'Flama sagrada',   mode: 'area' },
  { type: 'bless',             emoji: '🙏', color: '#facc15', title: 'Beneir',          mode: 'area' },
  { type: 'mage_hand',         emoji: '✋', color: '#c084fc', title: 'Mà de mag',       mode: 'area' },
  { type: 'thaumaturgy',       emoji: '🌀', color: '#fbbf24', title: 'Taumatúrgia',     mode: 'area' },
  { type: 'prestidigitation',  emoji: '🎩', color: '#f0abfc', title: 'Prestidigitació', mode: 'area' },
  { type: 'cure_wounds',       emoji: '💚', color: '#4ade80', title: 'Curar ferides',   mode: 'area', tokenOnly: true },
  { type: 'mage_armor',        emoji: '🛡️', color: '#a5b4fc', title: 'Armadura de mag', mode: 'area', tokenOnly: true },
  { type: 'light',             emoji: '💡', color: '#fef08a', title: 'Llum',            mode: 'area', tokenOnly: true },
  { type: 'shield',            emoji: '🔰', color: '#c084fc', title: 'Escut',           mode: 'self', tokenOnly: true },
  { type: 'detect_magic',      emoji: '👁️', color: '#d8b4fe', title: 'Detectar màgia',  mode: 'self', tokenOnly: true },
  // Efectes de les criatures (v5 snapshot 9): només des del menú d'un enemic o aliat (`monster`).
  { type: 'breath_fire',  emoji: '🐉', color: '#f97316', title: 'Alè de foc',     mode: 'line', tokenOnly: true, monster: true },
  { type: 'breath_cold',  emoji: '🥶', color: '#7dd3fc', title: 'Alè gelat',      mode: 'line', tokenOnly: true, monster: true },
  { type: 'breath_poison',emoji: '☠️', color: '#84cc16', title: 'Alè verinós',    mode: 'line', tokenOnly: true, monster: true },
  { type: 'breath_acid',  emoji: '🧪', color: '#a3e635', title: 'Alè d\'àcid',    mode: 'line', tokenOnly: true, monster: true },
  { type: 'fire_bolt',    emoji: '🔥', color: '#fb923c', title: 'Raig de foc',    mode: 'line', tokenOnly: true, monster: true },
  { type: 'necrotic_ray', emoji: '💀', color: '#6b7280', title: 'Raig necròtic',  mode: 'line', tokenOnly: true, monster: true },
  { type: 'eye_ray',      emoji: '👁️', color: '#c084fc', title: 'Raig ocular',    mode: 'line', tokenOnly: true, monster: true },
  { type: 'hold',         emoji: '⛓️', color: '#ec4899', title: 'Domini',         mode: 'line', tokenOnly: true, monster: true },
  { type: 'dread',        emoji: '😱', color: '#a855f7', title: 'Terror',         mode: 'self', tokenOnly: true, monster: true },
  { type: 'cloud',        emoji: '🌫️', color: '#65a30d', title: 'Núvol',          mode: 'area', tokenOnly: true, monster: true },
  { type: 'vanish',       emoji: '💨', color: '#e9d5ff', title: 'Desaparèixer',   mode: 'self', tokenOnly: true, monster: true },
  { type: 'thunder',      emoji: '🌪️', color: '#93c5fd', title: 'Ona de tro',     mode: 'self', tokenOnly: true, monster: true },
  { type: 'entangle',     emoji: '🌿', color: '#4d7c0f', title: 'Enredar',        mode: 'area', tokenOnly: true, monster: true },
  { type: 'radiant_bolt', emoji: '✴️', color: '#fde047', title: 'Llum sagrada',   mode: 'line', tokenOnly: true, monster: true },
  { type: 'acid_arrow',   emoji: '🏹', color: '#bef264', title: 'Fletxa d\'àcid', mode: 'line', tokenOnly: true, monster: true },
];

export const SPELL_BY_TYPE = new Map<string, typeof SPELL_TYPES[number]>(SPELL_TYPES.map(s => [s.type, s]));

/**
 * Els quatre gestos de l'eina Màgies i el nom que els dona la roda i l'ajuda de la barra.
 * Font única: si el text d'un gest canvia, que canviï als dos llocs alhora.
 */
export const SPELL_MODES = {
  path: { title: 'Trajectòria', subtitle: 'Segueix el traç',         gesture: 'Traç obert' },
  line: { title: 'Direccional', subtitle: 'En línia recta',          gesture: 'Maj + arrossegar' },
  area: { title: 'Àrea',        subtitle: 'Tria i col·loca',         gesture: 'Alt + clic o creuar el traç' },
  zone: { title: 'Zona màgica', subtitle: 'Tria l\'element',          gesture: 'Tancar el traç' },
  self: { title: 'Personal',    subtitle: 'Surt del llançador',      gesture: 'Grimori del token' },
} as const;

/**
 * Regles d'àrea en peus (1 casella = 5 ft): radi de l'efecte, abast màxim des del
 * llançador (0 = centrat en ell mateix) i `persistent` → es queda al mapa fins que el DM
 * l'esborra (dormir, greix). La resta són instantanis: fan l'animació i desapareixen.
 * Els conjurs d'un sol objectiu porten 2,5 ft de radi: una casella.
 */
export const AREA_SPELL_DATA: Record<string, { aoeRadiusFt: number; rangeFt: number; color: string; emoji: string; persistent?: boolean }> = {
  sleep:            { aoeRadiusFt: 20,  rangeFt: 90, color: '#818cf8', emoji: '💤', persistent: true },
  grease:           { aoeRadiusFt: 10,  rangeFt: 60, color: '#a3e635', emoji: '🫙', persistent: true },
  sacred_flame:     { aoeRadiusFt: 2.5, rangeFt: 60, color: '#fde68a', emoji: '🕯️' },
  bless:            { aoeRadiusFt: 2.5, rangeFt: 30, color: '#facc15', emoji: '🙏' },
  mage_hand:        { aoeRadiusFt: 2.5, rangeFt: 30, color: '#c084fc', emoji: '✋' },
  thaumaturgy:      { aoeRadiusFt: 5,   rangeFt: 30, color: '#fbbf24', emoji: '🌀' },
  prestidigitation: { aoeRadiusFt: 2.5, rangeFt: 10, color: '#f0abfc', emoji: '🎩' },
  cure_wounds:      { aoeRadiusFt: 2.5, rangeFt: 5,  color: '#4ade80', emoji: '💚' },
  mage_armor:       { aoeRadiusFt: 2.5, rangeFt: 5,  color: '#a5b4fc', emoji: '🛡️' },
  light:            { aoeRadiusFt: 20,  rangeFt: 5,  color: '#fef08a', emoji: '💡' },
  shield:           { aoeRadiusFt: 2.5, rangeFt: 0,  color: '#c084fc', emoji: '🔰' },
  detect_magic:     { aoeRadiusFt: 30,  rangeFt: 0,  color: '#d8b4fe', emoji: '👁️' },
};

/** Spells que es queden al mapa (passada 'ground', arrossegables i amb menú per esborrar-los). */
export const PERSISTENT_SPELLS: ReadonlySet<string> = new Set(
  Object.entries(AREA_SPELL_DATA).filter(([, d]) => d.persistent).map(([t]) => t),
);

/** Abast màxim (peus) de les màgies en línia recta, mesurat des del llançador. */
export const LINE_SPELL_RANGE_FT: Record<string, number> = {
  magic_missile: 120, hideous_laughter: 30, burning_hands: 15, ray_of_frost: 60, shocking_grasp: 5, charm_person: 30,
};

/** Abast d'una màgia en peus (`undefined` = sense límit, p. ex. les de trajectòria). */
export function spellRangeFt(type: string): number | undefined {
  return AREA_SPELL_DATA[type]?.rangeFt ?? LINE_SPELL_RANGE_FT[type];
}

/**
 * Grimoris dels personatges, copiats de les seves fitxes al Notion («DIVAS y TRAGONAS»).
 * `name` és el nom tal com està apuntat; `type` l'efecte que el pinta al mapa.
 * `item` → la màgia la dona un objecte, no és del llibre (si el perd, s'ha de treure d'aquí).
 * Espardeny, Jaume III i Cigarramic no en tenen: són guerrers i pícar sense màgia.
 */
export interface BookSpell { name: string; level: 0 | 1; type: SpellType; item?: true }
export const SPELLBOOKS: Record<string, readonly BookSpell[]> = {
  // Mag (Alt Elf) — confirmat pel jugador: trucs i llibre de base, els dos triats en
  // passar a nivell 2 (Grasa, Risa horrible) i el que li dona un objecte (Hechizar persona)
  liriandor: [
    { name: 'Mano de mago',           level: 0, type: 'mage_hand' },
    { name: 'Prestidigitación',       level: 0, type: 'prestidigitation' },
    { name: 'Rayo de escarcha',       level: 0, type: 'ray_of_frost' },
    { name: 'Contacto electrizante',  level: 0, type: 'shocking_grasp' },
    { name: 'Armadura del mago',      level: 1, type: 'mage_armor' },
    { name: 'Detectar magia',         level: 1, type: 'detect_magic' },
    { name: 'Dormir',                 level: 1, type: 'sleep' },
    { name: 'Escudo',                 level: 1, type: 'shield' },
    { name: 'Manos ardientes',        level: 1, type: 'burning_hands' },
    { name: 'Proyectil mágico',       level: 1, type: 'magic_missile' },
    { name: 'Grasa',                  level: 1, type: 'grease' },
    { name: 'Risa horrible',          level: 1, type: 'hideous_laughter' },
    { name: 'Hechizar persona',       level: 1, type: 'charm_person', item: true },
  ],
  // Clergue, domini de la Vida (Nan de les colines)
  yunquerin: [
    { name: 'Llama Sagrada',          level: 0, type: 'sacred_flame' },
    { name: 'Luz',                    level: 0, type: 'light' },
    { name: 'Taumaturgia',            level: 0, type: 'thaumaturgy' },
    { name: 'Bendecir',               level: 1, type: 'bless' },
    { name: 'Curar Heridas',          level: 1, type: 'cure_wounds' },
  ],
};

/** Grimori d'un jugador pel seu nom (n'hi ha prou amb el primer nom: «Liriandor Líadon» → liriandor). */
export function spellbookFor(playerName: string): readonly BookSpell[] {
  const key = playerName.trim().split(/\s+/)[0]?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() ?? '';
  return SPELLBOOKS[key] ?? [];
}

export const C = {
  bg:          '#0d1117',
  panel:       '#161b22',
  dark:        '#080c12',
  border:      '#21262d',
  accent:      '#d4a017',
  text:        '#c9d1d9',
  bright:      '#e6edf3',
  dim:         '#8b949e',
  extras:      '#39d353',
  room:        '#58a6ff',
  enemy:       '#f85149',
  ok:          '#3fb950',
  warn:        '#d29922',
  hpHigh:      '#56d364',  // HP > 50% — rgb(86,211,100)
  hpMid:       '#e3b341',  // HP 25-50%
  magic:       '#a855f7',  // màgia / cinematica — rgb(168,85,247)
  magicBright: '#c084fc',  // màgia clara (magic_missile, text cinematica)
  enemyHL:     '#ffd200',  // resaltat d'enemics en combat (deliberadament ≠ accent)
  onAccent:    '#0d1117',  // text i icones damunt d'un fons accent (botó primari)
  float:       'rgba(10,13,18,.92)',  // fons dels panells i barres flotants damunt del canvas
} as const;

// ── Sistema visual (DM) ─────────────────────────────────────────────────────
// Escala tipogràfica: tota mida de lletra nova ha de sortir d'aquí. Abans n'hi havia 22
// de diferents (de 7,5 a 32 px) i el text petit no es llegia; el mínim ara és FS.xs.
// Les xifres grans (vida, peus, ronda) són mides de "display" i poden anar a part.
export const FS = { xs: 10, sm: 11, md: 12, lg: 14, xl: 18 } as const;

// Tipografia de títols: EB Garamond, servida des de l'app (`src/app/fonts`, carregada amb
// `next/font/local` a `layout.tsx`, que en publica la variable `--font-serif`). Només per a
// títols i noms (mapa, benvinguda, nom del token al menú) i per al text que es llegeix als
// jugadors; la UI (botons, etiquetes, números) continua en sans.
// ⚠️ Fer servir sempre aquesta constant: `next/font` canvia el nom de la família, o sigui que
// un `'EB Garamond'` escrit a mà no la troba i cau a Georgia.
export const FONT_SERIF = "var(--font-serif), 'EB Garamond', 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";

// Radis de vora: sm (xips, camps), md (botons), lg (panells i menús), pill (píndoles).
export const RADIUS = { sm: 4, md: 6, lg: 10, pill: 999 } as const;

// ── Mòbil (v5.96): punts de tall i mides tàctils compartides ─────────────────
// Font única dels punts de tall. Els mateixos números són a `globals.css` (els `@media` no
// poden llegir variables): si se'n canvia un, cal canviar-lo als dos llocs.
//  - `phone`: amplada màxima d'un telèfon dret (iPhone 17 = 402 px; fins a 760 encara és «compacte»).
//  - `phoneLandscapeH`: alçada màxima d'un telèfon ajagut.
//  - `tablet`: fins aquí, el lateral i els panells grans s'han d'encongir (iPad dret = 820).
export const BP = { phone: 760, phoneLandscapeH: 500, tablet: 1024 } as const;
// Mida mínima del que es toca amb el dit (`pointer: coarse`). 44 px és el mínim d'Apple; 40
// és el que hi cap a les barres denses. Els botons comuns ja hi arriben sols (classes `ui-*`).
export const TOUCH = { min: 40, comfy: 44 } as const;

export const SHADOW = {
  float: '0 4px 16px rgba(0,0,0,0.5)',   // barres i panells flotants
  menu:  '0 8px 32px rgba(0,0,0,0.65)',  // menús contextuals i popovers
} as const;

/** Color amb transparència en hex (`tint(C.enemy, 0.12)` → `#f851491f`). Només per a colors `#rrggbb`. */
export function tint(color: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
  return `${color}${a}`;
}

export const BC_CHANNEL = 'rpg_map_sync_v18';
export const TOKEN_LERP  = 0.0665;   // v6.18: un 5% més lent (abans 0.07)
/** Moviment forçat (empènyer/estirar, v5.44): velocitat del camí respecte d'un pas normal. */
export const FORCED_PATH_SPEED = 3;
/**
 * Lentitud de les animacions d'atacs, conjurs i accions (poders de criatures): 1,15 = un 15 % més
 * lentes. S'aplica al rellotge, no a cada animació: el temps des de l'inici es divideix per aquest
 * factor (`renderSpells`, sacsejades, `lib/sprites/hitfx.ts`), i el moment de l'impacte (quan
 * s'apliquen dany i estats, `spellImpactS`) es multiplica, perquè animació i regles quadrin.
 */
export const FX_SLOW = 1.15;
export const TSCALE      = 90;
/**
 * Tolerància de «tokens apilats», en fracció de la mida de casella (sense graella, del diàmetre del
 * token): dos tokens amb els centres a menys d'això es consideren un munt, i en passar-hi el cursor
 * s'obren en ventall (`lib/render/token-geom.ts`). 0,5 = mitja casella: dos tokens en caselles veïnes
 * (1 casella) no ho són; dos a la mateixa casella o a mig camí, sí.
 */
export const TOKEN_STACK_TOL = 0.5;

// 1 grid cell = 5ft (D&D convention). Token radius (px) = gridSize * 0.09 * feet,
// so a 5ft (medium) token comes out to gridSize*0.45 — matching the existing
// "mida automàtica" auto-fit factor used by sizeAllTokens/addLibEnemy.
const FT_TO_RADIUS_FACTOR = 0.09;

export function radiusFromFeet(feet: number, gridSize: number): number {
  const gs = gridSize > 0 ? gridSize : 70;
  return Math.max(4, Math.round(gs * FT_TO_RADIUS_FACTOR * feet));
}

export function feetFromRadius(radiusPx: number, gridSize: number): number {
  const gs = gridSize > 0 ? gridSize : 70;
  return Math.round((radiusPx / (gs * FT_TO_RADIUS_FACTOR)) * 2) / 2;
}

// Pixel-art yellow wand cursor (hotspot 3,3)
const _wand = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect x="2" y="0" width="2" height="6" fill="white" opacity=".85"/><rect x="0" y="2" width="6" height="2" fill="white" opacity=".85"/><rect x="2" y="2" width="2" height="2" fill="white"/><rect x="5" y="5" width="3" height="3" fill="%23ffe000"/><rect x="7" y="7" width="3" height="3" fill="%23e6c000"/><rect x="9" y="9" width="3" height="3" fill="%23ffd700"/><rect x="11" y="11" width="3" height="3" fill="%23e6c000"/><rect x="13" y="13" width="3" height="3" fill="%23ffd700"/><rect x="15" y="15" width="3" height="3" fill="%23e6c000"/><rect x="17" y="17" width="3" height="3" fill="%23ffd700"/><rect x="19" y="19" width="3" height="3" fill="%23e6c000"/><rect x="21" y="21" width="3" height="3" fill="%23d4a017"/><rect x="23" y="23" width="3" height="3" fill="%238b5e00"/><rect x="25" y="25" width="3" height="3" fill="%237a4e00"/><rect x="27" y="27" width="3" height="3" fill="%235c3a00"/></svg>`;
export const WAND_CURSOR = `url("data:image/svg+xml,${_wand}") 3 3, crosshair`;
