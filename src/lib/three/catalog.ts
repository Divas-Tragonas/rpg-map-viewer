/**
 * Mode 3D: catàleg d'assets (fitxer `catalog.json` a la carpeta d'assets, fora del repo, servit per
 * `/api/a3d/`). És l'única porta d'entrada: l'app no coneix noms de fitxer, només ids de model.
 * Sense catàleg (servidor sense DIVAS_ASSETS_DIR, xarxa caiguda…) → `null` i el mode 3D torna a 2D.
 */
import { diag3d, errText } from './diag';
export const ASSET_BASE = '/api/a3d/';

export type Slot =
  | 'idle' | 'idle_combat' | 'walk' | 'run' | 'sprint'
  | 'attack_melee_1' | 'attack_melee_2' | 'attack_melee_3' | 'attack_ranged'
  | 'cast_short' | 'cast_long' | 'hit' | 'hit_heavy' | 'dodge'
  | 'death' | 'knockdown' | 'prone_loop' | 'get_up' | 'stunned_loop' | 'heal_receive'
  | 'emote_ready' | 'emote_taunt' | 'emote_victory' | 'talk';

export const ALL_SLOTS: Slot[] = [
  'idle', 'idle_combat', 'walk', 'run', 'sprint', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3',
  'attack_ranged', 'cast_short', 'cast_long', 'hit', 'hit_heavy', 'dodge', 'death', 'knockdown',
  'prone_loop', 'get_up', 'stunned_loop', 'heal_receive', 'emote_ready', 'emote_taunt',
  'emote_victory', 'talk',
];
export const MANDATORY_SLOTS: Slot[] = ['idle', 'walk', 'hit', 'death'];

export interface CatalogModel {
  id: string; nom: string; rig: string;
  hi: string; lo: string; thumb: string | null;
  alcada: number; mida: string; escala: number; offsetPeus: number; yaw: number;
  /** Tints opcionals (humanoides multipart): nom de paràmetre → color css per defecte. */
  tints?: Record<string, string>;
  categoria?: string;
  /** Roba simulada (v6.78): dades per a `clothRender.ts` (només per al GLB hi), de `build_cloth.mjs`. */
  roba?: string | null;
  /** Velocitats del joc d'aquesta criatura, si no són les del seu rig (`build_speeds.py`). */
  marxes?: import('./events').Marxes;
}
export interface CatalogRig {
  id: string; hi: string; lo: string;
  /** slot → nom del clip dins la llibreria d'animacions del rig. */
  slots: Partial<Record<Slot, string>>;
  velocitats: Partial<Record<Slot, number>>;
  /** Velocitats de caminar, córrer i esprintar del joc (m/s; `build_speeds.py`). Manen sobre `velocitats`. */
  marxes?: import('./events').Marxes;
  /** Instant d'impacte per slot i (v6.74) per nom de clip dels subconjunts. */
  impacte: Partial<Record<Slot, number>> & Record<string, number | undefined>;
  durades: Partial<Record<Slot, number>>;
  /** Durada de BG3 dels bucles (`Animation.Duration` del GR2): el període del bucle (`loopSeam.mjs`). */
  periodes?: Partial<Record<Slot, number>>;
  /** 'mostres': les claus són la corba de Granny mostrejada a 60 Hz (pipeline: grannyCurve.mjs). Sense:
   *  llibreria d'abans, amb els punts de control de LSLib com a claus (moviment poligonal; cal refer-la). */
  corbes?: 'mostres';
  extres: string[];
  /** Clips segons l'arma (subconjunts del joc: 1HS, 2H, BOW…): subconjunt → slot → clip (v6.68). */
  subconjunts?: Record<string, Partial<Record<Slot, string>>>;
  /** Clips dels conjurs del joc: tipus de màgia de l'app → clips de preparar i llançar (v6.68). */
  conjurs?: Record<string, { preparar?: string | null; llancar: string; recuperar?: string | null; impacte_t?: number | null }>;
}
export interface CatalogMap {
  id: string; nom: string;
  hi?: string | null; lo?: string | null;
  /** Imatge cenital (fons 2D de Preparar) i mapa d'alçades (escala de grisos, 0..alcadaMax m). */
  cenital?: string | null; alcades?: string | null;
  /** Universal VTT amb la imatge cenital, la graella, les parets, les portes i les llums. */
  uvtt?: string | null;
  /** px de la imatge cenital per metre, i mida de casella en px d'aquesta imatge. */
  pxPerMetre?: number | null; casellaPx?: number | null;
  /** [xmin, zmin, xmax, zmax] del món, en metres (l'origen de la imatge cenital és xmin,zmin). */
  limits?: [number, number, number, number] | null;
  /** Alçada (m) a partir de la qual es talla el sostre en vista Jugar. */
  tallSostre?: number | null;
  alcadaMax?: number | null;
  llums?: { x: number; y: number; z: number; color: string; intensitat: number; abast: number }[] | null;
}
/**
 * Arma del joc (v6.54, `build_weapons.py`): GLB amb l'origen al puny, que es penja tal qual de l'os
 * d'`EquipmentTypes` (`os`: desenfundada a la mà bona, p. ex. `Dummy_R_Hand`).
 */
export interface CatalogWeapon {
  id: string; hi: string; lo: string;
  /** Tipus de l'app (`WeaponKind`: espasa, cimitarra, arc…). */
  tipus?: string | null;
  os?: string | null; osEsquerra?: string | null; osEnfundada?: string | null;
  duesMans?: boolean;
  /** Subconjunt d'animacions del joc que fa servir (1HS, 2H, BOW…; `CatalogRig.subconjunts`). */
  subconjunt?: string | null;
  /** On es penja enfundada: os del personatge i transformació de l'arma respecte a l'os (16 números, column-major). */
  enfundada?: { os: string; matriu: number[] } | null;
  /** Versàtil portada a dues mans (v6.74): subconjunt i on va. */
  subconjuntDuesMans?: string | null;
  versatil?: { os: string; matriu: number[] } | null;
  /** Només a `armesModel` (v6.74): l'arma a distància i l'escut de l'equip de la criatura. */
  distancia?: CatalogWeapon | null;
  escut?: CatalogWeapon | null;
}

/** Part d'un efecte de màgia del joc (v6.68): textura (flipbook cols × rows), color i mida. */
export interface CatalogFxPart {
  tex?: string | null; cols?: number; rows?: number; fps?: number;
  color?: string | null; additiu?: boolean; mida?: number | null; durada?: number | null; particules?: number | null;
  /** GLB d'una malla d'efecte (v6.76): l'app encara no la fa servir, en mostra la textura. */
  malla?: string | null;
  /** Capa sobre el cos del personatge (OverlayMaterial, v6.76): l'app en pren només el color. */
  capa?: boolean;
  /** Totes les partícules i billboards principals de la fase (v6.89): es pinten juntes (`gameFx.ts`). */
  peces?: CatalogFxPiece[];
}
/** Una peça d'un efecte del joc (v6.89, `build_spells.py` `piece`): un sistema de partícules o un billboard. */
export interface CatalogFxPiece {
  tipus: 'particules' | 'billboard';
  tex: string; cols?: number; rows?: number; fps?: number; perVida?: boolean; inicaleatori?: boolean;
  rampa?: string; additiu?: boolean;
  /** Inici i final del component dins de l'efecte (s). */
  t0?: number; t1?: number;
  /** On va: la mà, l'arrel (els peus) o el punt de la fase. */
  os?: 'mà' | 'arrel' | '';
  /** Corbes al llarg de la vida de la partícula (número = constant; [[t, v]]). */
  mida?: number | [number, number][]; alfa?: number | [number, number][];
  color?: [number, string, number][];
  /** Al llarg de la vida del component. */
  midaSistema?: number | [number, number][]; colorSistema?: [number, string, number][];
  brillantor?: number;
  vida?: number | [number, number]; max?: number; inicial?: number; ritme?: number | [number, number][];
  vel?: number; angle?: number; eix?: [number, number, number];
  forma?: { tipus: 'punt' | 'esfera' | 'cilindre' | 'con' | 'caixa'; r?: number; r2?: number; h?: number };
  alineat?: boolean; rot?: number; rotAleatori?: boolean; rotVel?: number; infinit?: boolean;
  despl?: [number, number, number];
}
/** Fases d'un efecte: `llancar` és el flaix de la mà en llançar (v6.77). */
export type CatalogFx = Partial<Record<'preparar' | 'llancar' | 'projectil' | 'raig' | 'impacte' | 'aura', CatalogFxPart>>;
export interface Catalog {
  version: string;
  models: CatalogModel[];
  rigs: CatalogRig[];
  maps?: CatalogMap[];
  /** id de plantilla del bestiari de l'app → id de model. */
  bestiari?: Record<string, string>;
  /** Primer nom del personatge (normalitzat amb `personatgeKey`, p. ex. "jaume") o clau de token (pl_*) → id de model. */
  personatges?: Record<string, string>;
  /** Armes del joc per tipus de l'app (v6.54). */
  armes?: Record<string, CatalogWeapon>;
  /** Arma de l'equip de cada criatura al joc (id de model → arma). */
  armesModel?: Record<string, CatalogWeapon>;
  /** Efectes de les màgies tretes del joc (tipus de màgia de l'app → parts). */
  vfx?: Record<string, CatalogFx>;
}

export function assetUrl(rel: string): string {
  return ASSET_BASE + rel.replace(/^\/+/, '');
}

let cached: Promise<Catalog | null> | null = null;
let current: Catalog | null = null;

/** Quan ha fallat l'últim intent (ms): sense carpeta d'assets, no es torna a demanar a cada missatge. */
let failedAt = -Infinity;
const RETRY_MS = 20000;

export function loadCatalog(force = false): Promise<Catalog | null> {
  if (cached && !force) return cached;
  // Sense models (v7.13: el 3D funciona igual, amb miniatures): es torna a mirar cada 20 s, no a cada crida.
  if (!force && performance.now() - failedAt < RETRY_MS) return Promise.resolve(null);
  cached = fetch(assetUrl('catalog.json'), { cache: 'no-cache' })
    .then(r => {
      diag3d(`catàleg: HTTP ${r.status} ${r.url}`);
      return r.ok ? r.json() : null;
    })
    .then((c: Catalog | null) => {
      current = c && Array.isArray(c.models) ? c : null;
      diag3d(current ? `catàleg: ${current.models.length} models` : 'catàleg: sense models');
      return current;
    })
    .catch(err => { diag3d(`catàleg: ERROR ${errText(err)}`); current = null; return null; })
    // Un error no es desa: si el servidor encara arrencava (o s'ha reiniciat), el pròxim intent
    // ho torna a provar en lloc de deixar el 3D bloquejat fins a recarregar la pàgina.
    .then(c => { if (!c) { cached = null; failedAt = performance.now(); } else failedAt = -Infinity; return c; });
  return cached;
}

/** Catàleg ja carregat (síncron, per al tick); `null` si encara no o si no n'hi ha. */
export function catalogNow(): Catalog | null { return current; }

export function modelById(c: Catalog | null, id: string | undefined | null): CatalogModel | null {
  if (!c || !id) return null;
  return c.models.find(m => m.id === id) ?? null;
}
export function mapById(c: Catalog | null, id: string | undefined | null): CatalogMap | null {
  if (!c || !id) return null;
  return c.maps?.find(m => m.id === id) ?? null;
}
export function rigById(c: Catalog | null, id: string | undefined | null): CatalogRig | null {
  if (!c || !id) return null;
  return c.rigs.find(r => r.id === id) ?? null;
}

/** Slots disponibles d'un model (els que el rig té); la resta són «cap». */
export function slotsOf(c: Catalog | null, modelId: string): Slot[] {
  const m = modelById(c, modelId);
  const r = m ? rigById(c, m.rig) : null;
  if (!r) return [];
  return ALL_SLOTS.filter(s => !!r.slots[s]);
}

/** Clau d'un personatge al catàleg: el primer nom, en minúscules i sense accents ("Liriandor Líadon" → "liriandor"). */
export function personatgeKey(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return first.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Tria el model d'un token: camp `model3d` explícit → personatge → plantilla del bestiari → cap.
 * Sense model, el renderer dibuixa un disc-billboard amb la imatge del token (mai res invisible).
 */
export function resolveModelId(
  c: Catalog | null,
  opts: { model3d?: string | null; key: string; templateId?: string | null; name?: string | null },
): string | null {
  if (!c) return null;
  if (opts.model3d && modelById(c, opts.model3d)) return opts.model3d;
  const p = c.personatges?.[opts.key] ?? (opts.name ? c.personatges?.[personatgeKey(opts.name)] : undefined);
  if (p && modelById(c, p)) return p;
  const t = opts.templateId ? c.bestiari?.[opts.templateId] : undefined;
  if (t && modelById(c, t)) return t;
  return null;
}
