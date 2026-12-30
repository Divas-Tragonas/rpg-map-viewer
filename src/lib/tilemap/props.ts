/**
 * Decoracions i objectes amb volum al mode 3D (v7.26): quina forma té cada peça de la paleta. Pur, sense
 * three.js ni DOM: el fa servir el mapa (`tileLiveOf`, per saber què s'aixeca i què s'ha d'esborrar del
 * terra) i l'escena (`three/propShapes.ts`, que en fa els cubets).
 *
 * La forma és de la PEÇA, no del mapa: es decideix un cop aquí i val per a tots els mapes de caselles.
 * Una peça nova sense regla cau a la del seu grup; un grup sense regla es queda pintat a terra.
 */
import { packPieceOf, OBJECTS } from './palette';

/**
 * - `lie`: ajaguda a terra, amb una mica de gruix. `round`: volum a partir de la silueta (`n` = part de
 *   l'amplada que té de fons). `bones`: com `round`, sense l'ombra opaca que porten pintada. `cross`: silueta creuada (plantes i arbres pelats). `auto`: caixa si el dibuix
 *   és rectangular; si no, `round`. `slab`: planxa dreta. La resta, formes pròpies (`propShapes.ts`).
 */
export type PropShape =
  | 'crate' | 'stack' | 'barrel' | 'water' | 'cask' | 'roll' | 'table' | 'rtable' | 'chair' | 'throne' | 'bed' | 'shelf' | 'block'
  | 'statue' | 'banner' | 'plinth' | 'chest' | 'chestopen' | 'pot' | 'campfire' | 'fire' | 'sacks' | 'cauldron' | 'grave'
  | 'coffin' | 'tree' | 'lathe' | 'lie' | 'round' | 'bones' | 'cross' | 'slab' | 'auto';
export interface PropSpec { s: PropShape; n?: number }

const S = (s: PropShape, n?: number): PropSpec => (n === undefined ? { s } : { s, n });
const TERRAIN: Record<string, PropSpec> = {
  crate: S('crate'), barrel: S('barrel'), statue: S('statue'), grave: S('grave'), grave_broken: S('grave'),
  coffin: S('coffin'), coffin_open: S('coffin'), coffin_bones: S('coffin'),
  table: S('table'), table_papers: S('table'), table_lab: S('table'), altar_blood: S('block'), altar_skull: S('block'),
};

/** Nombres d'una llista curta: `'1-4 7'` → 1, 2, 3, 4 i 7. */
const nums = (l: string) => new Set(l.split(' ').flatMap(p => {
  const [a, b = a] = p.split('-').map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}));
/** Regles d'un full numerat (`gh_int_052`): el primer grup que conté el número mana. */
const sheet = (rules: [string, PropSpec | null][], rest: PropSpec | null) => {
  const rs = rules.map(([l, s]) => [nums(l), s] as const);
  return (n: number) => { for (const [set, s] of rs) if (set.has(n)) return s; return rest; };
};
const FLAT = null, AUTO = S('auto'), LIE = S('lie'), SHELF = S('shelf'), TABLE = S('table'), ROCK = S('round', 0.8), ROUND = S('round', 0.6);
/** Fulls de tessel·les: els que no hi són (parets, camins, ponts, terrenys…) es queden pintats. */
const SHEETS: Record<string, (n: number) => PropSpec | null> = {
  dg_obj: sheet([['1-4 21', FLAT], ['5-8 14-17 20 32', ROCK], ['31', LIE]], AUTO),
  dp_obj: sheet([['3 4 10 13', LIE], ['1 2 5-9 11 12 14-17', ROUND], ['18-21 26 45-60', S('block')], ['22 23 25', S('slab', 6)], ['30-33', LIE]], AUTO),
  dp_skull: () => S('round', 0.4), dp_flask: () => ROUND,
  dp_cann: sheet([['13-16 18-25 31-34', FLAT]], ROUND),
  do_oth: sheet([['1-9', S('round', 0.5)], ['15-17', FLAT]], ROUND),
  do_ped: sheet([['31-36', LIE]], S('plinth')),
  do_sup: sheet([['1-10', SHELF], ['53-67', S('slab', 7)], ['68-87', LIE]], AUTO),
  gh_int: sheet([['4 9 10 16 18 22 35 45 46', FLAT], ['1-3 7 8 12-15 17 32 34 40 42 53-58', LIE], ['5 6 11 19-21', S('round', 0.7)],
    ['24-31 33', SHELF], ['36-39 41', TABLE], ['43 44', S('slab', 7)], ['50 51', S('chair')], ['52', S('chest')]], AUTO),
  gb_int: sheet([['1 3', S('block')], ['2 4 5 22 46-62', LIE], ['6-12', SHELF], ['14 15', FLAT], ['16', S('slab', 4)], ['30 31 34 35', TABLE]], AUTO),
  gb_ext: sheet([['4 11-14 16', AUTO]], FLAT),
  mc_int: sheet([['1 19 20 26-33', FLAT], ['2', S('bed')], ['7 16 18', TABLE], ['10-15', SHELF], ['21-25', S('chair')], ['38 41-44', LIE]], AUTO),
  mc_ext: sheet([['33 44 45 47 64 71', S('tree')], ['31 41 43 46 48 70 77 80', S('round', 0.9)], ['34 60 105-109', S('cross')],
    ['36 37 61 65-69 73-75 81-84', ROUND], ['49-59 86 87 89 90 95-98 101-104', ROCK], ['62 63', AUTO]], FLAT),
  cp_int: sheet([['1', FLAT], ['3 4 6 7', S('block')], ['12', LIE], ['13 16', TABLE]], ROUND),
  cp_ext: sheet([['25 26', S('slab', 4)], ['27 31 32 40 49 55-57', S('cross')], ['37-39 41-48 50-54', S('grave')]], FLAT),
  cp_sta: () => S('round', 0.6),
  fa_pla: sheet([['5 6 11 12 45-48', S('tree')], ['13-16 28 29 31 32 51 52 55 56', S('round', 0.9)]], S('cross')),
  fa_sup: sheet([['1-18 22', S('block')], ['19-21 35', AUTO]], S('round', 0.8)),
};

/** Per ordre: la primera expressió que lliga amb l'id de la peça mana. */
const IDS: [RegExp, PropSpec | null][] = [
  [/^chest_.*_closed$|^ox_chest(_dark|_iron)?_closed$/, S('chest')], [/^chest_.*_open$|^ox_chest_/, S('chestopen')],
  [/^ox_vase_(tall|round|urn)/, S('lathe', 6)], [/^pot_|^ox_vase_amphora/, S('pot')], [/^ox_vase_/, S('round', 0.8)],
  // Mobles i contenidors.
  [/^ox_chair/, S('chair')], [/^ox_stool|^ox_table_round/, S('rtable')], [/^ox_bench|^ox_table/, TABLE], [/^ox_bed/, S('bed')],
  [/^ox_bookshelf/, SHELF], [/^ox_wardrobe/, S('block', 0.45)], [/^ox_throne/, S('throne')],
  [/^ox_crate_stack/, S('stack')], [/^ox_crate_broken|^ox_barrel_broken/, S('round', 0.6)], [/^ox_crate/, S('crate')],
  [/^ox_barrel_iron/, S('cask')], [/^ox_barrel_water/, S('water')], [/^ox_barrel_side/, S('roll')], [/^ox_keg/, S('round', 0.7)],
  [/^ox_sack_pile/, S('sacks')], [/^ox_sack/, S('lathe')],
  // Tresor.
  [/^ox_crown/, S('lathe', 4)], [/^ox_coin_(stack|pile|hoard)|^ox_(goblet|pouch)/, ROCK], [/^ox_(coin|bars|gems|jewels)/, LIE],
  // Cau de goblins.
  [/^ox_totem/, S('round', 0.3)], [/^ox_banner/, S('banner')], [/^ox_cauldron/, S('cauldron')], [/^ox_campfire_dead/, S('campfire')],
  [/^ox_campfire/, S('fire')], [/^ox_straw_bed/, S('lie', 7)], [/^ox_cage/, S('block')], [/^ox_barricade/, S('slab', 5)], [/^ox_/, ROCK],
  // Botí petit: dret si s'aguanta dret; si no, ajagut.
  [/^tiny_(barrel|candle|lantern|skull|coin_pile|bone_pile|mushroom|treasure_chest|wooden_crate|bomb)$/, S('round', 0.8)], [/^tiny_|^icon_/, LIE],
  // Natura.
  [/^forest_(tree)/, S('tree')], [/^forest_(fern)/, S('cross')], [/^forest_/, S('round', 0.9)],
  [/^tree_(autumn|flower|fruit|moss|tree)/, S('tree')], [/^tree_(christmas|snow)/, S('lathe')], [/^tree_broken_tree7|^und_broken_tree_shadow\d_1_/, S('lie', 14)], [/^tree_broken/, S('round', 0.8)], [/^tree_/, S('cross')],
  [/^bush_(broken|burned|fern|bush_pink)/, S('cross')], [/^bush_/, S('round', 0.9)],
  [/^wood_(beige|white_red|chanterelles)/, S('round', 0.6)], [/^wood_(blue_green|light)_balls|^wood_luminous_tree|^wood_ent/, S('tree')], [/^wood_/, S('cross')],
  [/^ruin_brown_gray_ruins1|^curs_ruins_shadow2_[12]_/, S('lie', 22)], [/^ruin_|^und_ruin|^curs_ruins/, S('round', 0.45)],
  [/dragon_bones|skeleton_(part|light|full)|human_skeleton|centipede/, S('lie', 6)], [/magic_circle|web|veins|liana/, FLAT],
  [/^rocky_(palm|.*tree)/, S('cross')], [/^crys_|^rock_/, ROCK], [/^rocky_|^cave/, S('round', 0.6)],
  [/^curs_bones_shadow\d_1_/, S('round', 0.6)], [/^und_lich/, S('round', 0.3)],
  [/^curs_bones|^und_bones_shadow\d_(10|11|13|14|15|16|18|4|5|8|9)_/, S('lie', 5)], [/^und_bones|^und_pile/, S('bones', 0.8)],
  [/^und_(thorn|plant|dead_tree|tree)|^curs_(eye|jaws|many|spike|tentacle)/, S('cross')], [/^und_grave/, S('grave')],
  [/^und_(broken_tree|rock|crystal|lich)|^curs_(rock|pustules|fetus|meat|tubular)/, ROCK], [/^und_|^curs_/, ROUND],
];

const _memo = new Map<string, PropSpec | null>();
/** Forma d'un objecte per la seva clau (`crate`, `p:ox_barrel_iron`, `i:gema`…); null = es queda pintat a terra. */
export function propOf(k: string): PropSpec | null {
  let r = _memo.get(k);
  if (r !== undefined) return r;
  r = find(k);
  _memo.set(k, r);
  return r;
}
function find(k: string): PropSpec | null {
  if (k.startsWith('i:')) return S('lie', 3);
  if (k.startsWith('raw:')) {
    const tile = +k.slice(4);
    const same = Object.keys(TERRAIN).find(q => OBJECTS[q].parts.length === 1 && OBJECTS[q].parts[0].tile === tile);
    return same ? TERRAIN[same] : null;
  }
  const p = k.startsWith('p:') ? packPieceOf(k) : null;
  if (!p) return TERRAIN[k] ?? null;
  const m = /^([a-z]+_[a-z]+)_(\d+)$/.exec(p.id);
  if (m && p.group.startsWith('tx_')) {
    if (SHEETS[m[1]]) return SHEETS[m[1]](+m[2]);
    if (!m[1].startsWith('icon')) return null;   // parets, camins, ponts, terrenys
  }
  return IDS.find(([re]) => re.test(p.id))?.[1] ?? null;
}
