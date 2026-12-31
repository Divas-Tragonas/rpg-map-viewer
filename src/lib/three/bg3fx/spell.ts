/**
 * Una màgia sencera amb els efectes del joc (v6.95): les fases de `fx/spells.json` (una per camp de l'Stats:
 * PrepareEffect, CastEffect, BeamEffect, HitEffect, TargetEffect, PositionEffect, StatusEffect, la plantilla del
 * projectil i la superfície) amb cada EffectInfo del MultiEffectInfo del joc on i quan diu el joc (ronda 2, A1–A7):
 *  · lloc: l'os Dummy_* real (posició i orientació) de qui llança o de la diana; `font` (SourceBone) i `ossos`
 *    (TargetBone) són l'inici i el final d'UN efecte (rajos);
 *  · temps: la clau de text (StartTextKey) dels clips que fa qui llança (`claus`, de build_spells.rig_keys);
 *  · orientació: el contingut dels efectes del joc va cap a −Z local (rajos cap al destí [V motor_lsfx.md §5.2]; i
 *    Thunderwave i Burning Hands, posats a Dummy_Root/CastFX, tenen les partícules a z −2,5…−3 [V .lsfx]): −Z = cap on
 *    mira l'entitat (o l'os amb KeepRotation), o la direcció origen → destí amb UseOrientDirection.
 * Es fa servir només per a les màgies de `GAME_FX_TYPES`; la resta continua amb vfx.ts.
 */
import * as THREE from 'three';
import { freeFxTexture, fxTextureLoaded, loadFxSpells, poseFrames, texKey, type FxSpell, type FxSpellEffect, type FxSpellKeys, type FxTex } from './data';
import { loadEffect, playLoaded, type FxInstance, type FxLoaded, type FxPlayOpts } from './player';

/** Màgies que ja van amb el reproductor del joc. */
export const GAME_FX_TYPES = new Set<string>(['ray_of_frost', 'fireball', 'lightning', 'magic_beam', 'magic_missile', 'hideous_laughter', 'burning_hands', 'shocking_grasp', 'mage_hand', 'prestidigitation', 'mage_armor', 'shield', 'detect_magic', 'light', 'sacred_flame', 'thaumaturgy', 'bless', 'cure_wounds', 'charm_person', 'sleep', 'grease', 'breath_fire', 'breath_cold', 'breath_poison', 'breath_acid', 'fire_bolt', 'necrotic_ray', 'eye_ray', 'hold', 'dread', 'cloud', 'vanish', 'thunder', 'entangle', 'radiant_bolt', 'acid_arrow']);


export interface SpellAnchors {
  hand: () => THREE.Vector3 | null;
  handL?: () => THREE.Vector3 | null;
  feet: () => THREE.Vector3 | null;
  mouth?: () => THREE.Vector3 | null;
  /** destí; null: no en té (ningú i cap punt lluny de qui la llança) */
  to: (() => THREE.Vector3 | null) | null;
  /** el punt clicat, encara que sigui damunt de qui llança: un projectil no en pot prescindir i esclata allà */
  near?: (() => THREE.Vector3 | null) | null;
  /** cap on mira el que llança (unitari, al pla) */
  facing: () => THREE.Vector3;
  /** personatges (els seus ossos Dummy_* i les capes): qui llança i qui la rep */
  casterObj?: () => THREE.Object3D | null;
  targetObj?: () => THREE.Object3D | null;
  /** esquelet de qui llança (claus de text dels seus clips); per defecte HUM_M */
  rig?: string;
  /** alçada de la diana respecte dels 1,8 m d'un humà (com `k` per a qui llança); 1 per defecte */
  targetK?: number;
  /** s de preparació abans del clip de llançar (clip de preparar del joc); 0 o res: com fins ara, la preparació va
   *  de 0 fins a `lead` mentre es fa el clip de llançar */
  prep?: number;
}

/** On és una superfície del joc (el toll de Greix, el núvol, les lianes), de quants metres i fins quan s'hi queda. */
export interface SurfaceArea {
  /** centre a terra, cada fotograma: el DM pot arrossegar una àrea del mapa */
  at: () => THREE.Vector3 | null;
  /** radi (m) de l'àrea de l'app; sense, el del joc */
  radius?: number;
  /** s'hi queda mentre torni cert (l'àrea encara és al mapa); sense, `SURFACE_STAY` s */
  stay?: () => boolean;
}
/**
 * s que es queda a terra la superfície d'una màgia que l'app no té com a àrea del mapa (núvol, lianes). Al joc dura 10
 * torns, però aquí ningú la podria esborrar i un núvol de 12 m d'ample tapa els tokens.
 */
const SURFACE_STAY = 10;

interface Ready {
  sp: FxSpell; fx: Map<string, FxLoaded>; tex: FxTex[]; used: number;
  /** les seves superfícies que encara són a terra (`SurfaceArea.stay`) */
  areas: (() => boolean)[];
}
const ready = new Map<string, Ready>();
const pending = new Map<string, Promise<boolean>>();
/** textures de les màgies que encara s'estan carregant: no s'alliberen encara que n'hi hagi una altra que ja no les vulgui */
const loading = new Map<string, FxTex[]>();

/** màgies amb les textures a la memòria a la vegada: cada una en porta desenes (la Bola de foc, 77) */
const MAX_READY = 10;
/** ms que s'esperen les textures: si alguna no arriba, la màgia surt sense ella */
const TEX_WAIT = 8000;
/** ms sense llançar-se a partir dels quals no en queda cap peça (un efecte dura fins a 60 s), tret de les àrees que es queden al mapa */
const IDLE = 90_000;
function trim(): void {
  const old = [...ready].filter(([, r]) => performance.now() - r.used > IDLE && !r.areas.some(f => f())).sort((a, b) => a[1].used - b[1].used);
  while (ready.size > MAX_READY && old.length) {
    const [type, r] = old.shift()!;
    ready.delete(type);
    pending.delete(type);
    const keep = new Set([...[...ready.values()].map(x => x.tex), ...loading.values()].flatMap(x => x.map(texKey)));
    for (const t of r.tex) if (!keep.has(texKey(t))) freeFxTexture(t);
  }
}

/**
 * Carrega tot el que cal per a una màgia, textures incloses; torna si es pot fer amb el reproductor del joc. Mentre no
 * acaba, qui la llança s'espera (`Scene3D.attackFx`): començar-la abans és veure-la a mitges.
 */
export function preloadGameSpell(type: string): Promise<boolean> {
  if (!GAME_FX_TYPES.has(type)) return Promise.resolve(false);
  let p = pending.get(type);
  if (!p) {
    p = (async () => {
      const all = await loadFxSpells();
      const sp = all?.[type];
      if (!sp) return false;
      const fx = new Map<string, FxLoaded>(), seen = new Set<string>();
      // els efectes de les fases, els que una superfície reparteix per les seves cel·les i els que porten les partícules
      // (enganxats o en morir)
      let names = Object.values(sp.fases).flatMap(f => f.efectes.filter(e => e.actiu && !e.so).map(e => e.nom));
      while (names.length) {
        const got = await Promise.all(names.filter(n => !seen.has(n)).map(async n => { seen.add(n); return [n, await loadEffect(n)] as const; }));
        names = [];
        for (const [n, l] of got) {
          if (!l) continue;
          fx.set(n, l);
          names.push(...(l.eff.repartits ?? []).map(r => r.nom), ...l.eff.comps.flatMap(c => [c.adjunt, c.mort].filter((x): x is string => !!x)));
        }
      }
      const tex = new Map<string, FxTex>();
      for (const l of fx.values()) for (const c of l.eff.comps) for (const t of Object.values((c.mat && l.mats[c.mat]?.tex) || {})) if (t) tex.set(texKey(t), t);
      loading.set(type, [...tex.values()]);
      await Promise.race([Promise.all([...tex.values()].map(fxTextureLoaded)), new Promise(r => setTimeout(r, TEX_WAIT))]);
      loading.delete(type);
      ready.set(type, { sp, fx, tex: [...tex.values()], used: performance.now(), areas: [] });
      trim();
      return fx.size > 0;
    })().catch(e => { console.warn('[bg3fx]', type, e); return false; });
    pending.set(type, p);
  }
  return p;
}

/** els efectes d'una màgia carregada (per preparar-los abans que surtin, `warm.ts`) */
export function readySpell(type: string): { fx: Map<string, FxLoaded>; tex: FxTex[] } | null {
  return ready.get(type) ?? null;
}

export function gameSpellReady(type: string | undefined | null): boolean {
  return !!type && ready.has(type);
}

// ── ossos del joc (A5)
const boneCache = new WeakMap<THREE.Object3D, Map<string, THREE.Object3D | null>>();
/** l'os (node) amb aquest nom dins del personatge, o null (els GLB dels personatges porten tots els Dummy_*, animats) */
export function findBone(obj: THREE.Object3D, name: string): THREE.Object3D | null {
  let m = boneCache.get(obj);
  if (!m) { m = new Map(); boneCache.set(obj, m); }
  if (!m.has(name)) m.set(name, obj.getObjectByName(name) ?? null);
  return m.get(name)!;
}
/** os → node: el de nom exacte; si no hi és (« », «Dummy_RootFX», «Dummy_BodFX» del joc) l'arrel (Dummy_Root o
 *  l'objecte) [I: el motor posa l'efecte a l'entitat] */
function boneNode(obj: THREE.Object3D, bone: string): THREE.Object3D {
  return (bone && findBone(obj, bone)) || findBone(obj, 'Dummy_Root') || obj;
}

/** l'arma del personatge, si se li veu (Token3D: `arma:<id>` la del joc, `puny:<mà>` la de geometria) */
function weaponNode(o: THREE.Object3D | null): THREE.Object3D | null {
  let w: THREE.Object3D | null = null;
  o?.traverse(n => { if (!w && n.visible && /^(arma|puny):/.test(n.name)) w = n; });
  return w;
}

/** os del DESTÍ sense personatge: només en tenim el pit (`to`) [I] */
function targetBoneAnchor(bone: string | undefined, a: SpellAnchors, k: number): () => THREE.Vector3 | null {
  const to = a.to;
  if (!to) return () => null;
  const feet = () => {
    const o = a.targetObj?.();
    if (o) return o.getWorldPosition(new THREE.Vector3());
    const t = to();
    return t ? t.clone().setY(t.y - 0.9 * k) : null;
  };
  const b = (bone ?? '').toLowerCase();
  if (!b || b.includes('root') || b.includes('foot')) return feet;
  if (b.includes('head') || b.includes('eye') || b.includes('mouth') || b.includes('overhead')) return () => feet()?.add(new THREE.Vector3(0, 1.6 * k, 0)) ?? null;
  return to;
}

/** os de QUI LLANÇA sense personatge (punts del token de l'app) */
function casterBoneAnchor(bone: string | undefined, a: SpellAnchors): () => THREE.Vector3 | null {
  const b = (bone ?? '').toLowerCase();
  if (b.includes('l_hand')) return a.handL ?? a.hand;
  if (b.includes('r_hand') || b.includes('castfx') || b.includes('hand')) return a.hand;
  if (b.includes('head') || b.includes('mouth') || b.includes('eye')) return a.mouth ?? a.hand;
  return a.feet;
}

const UP = new THREE.Vector3(0, 1, 0);
const RY180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _q = new THREE.Quaternion();

/**
 * El projectil, el cop i els estats surten una mica més tard que el gest, encara que la clau (Cast) sigui la mateixa: al joc els decideix
 * el servidor, i l'esclat de la mà i els efectes de la diana (Cast/Target/BeamEffect), la pantalla [V als vídeos, a 30 per segon: 3
 * fotogrames a Ray of Frost, Hold i Ray of Enfeeblement, 3-4 a Acid Arrow, 4-5 a Fire Bolt, Fireball i Magic Missile; I el motiu].
 * Es nota: primer esclata la mà i després en surt el projectil.
 */
export const SERVER_LAG = 0.12;

/** temps de cada clau de text per a qui llança (A2) */
function keyTable(sp: FxSpell, rig?: string): FxSpellKeys | null {
  const c = sp.claus;
  if (!c) return null;
  return c[rig ?? 'HUM_M'] ?? c.HUM_M ?? Object.values(c)[0] ?? null;
}

type Side = 'caster' | 'target';

/** la màgia (carregada) deixa una superfície a terra */
export function hasSurface(type: string): boolean {
  return !!ready.get(type)?.sp.fases.superficie?.efectes.some(e => e.actiu);
}

/**
 * La superfície d'una màgia (CreateSurface de l'Stats) sola, al cap de `delay` s: el toll amb el DecalMaterial de la
 * plantilla i un efecte (FX, IntroFX) a cada cel·la. També la d'una àrea que ja era al mapa quan s'ha obert l'escena.
 */
export function playGameSurface(scene: THREE.Object3D, type: string, area: SurfaceArea, delay: number, out: { push(f: FxInstance): void }, forward?: () => THREE.Vector3 | null): boolean {
  const R = ready.get(type), sf = R?.sp.fases.superficie;
  if (!R || !sf) return false;
  R.used = performance.now();
  if (area.stay) R.areas = [...R.areas.filter(f => f()), area.stay];
  let any = false;
  for (const e of sf.efectes) {
    const L = R.fx.get(e.nom);
    if (!e.actiu || !L) continue;
    any = true;
    const radi = Number(L.eff.superficie?.radi) || 0, k = area.radius && radi ? area.radius / radi : 1;
    const life = area.stay ? { stay: area.stay } : { maxLife: Math.min(SURFACE_STAY, L.eff.durada || SURFACE_STAY) };
    out.push(playLoaded(scene, L, { k, delay, at: area.at, forward, body: () => null, ...life }));
    for (const r of L.eff.repartits ?? []) {
      const l = R.fx.get(r.nom);
      if (!l) continue;
      for (const [x, y, z, s, gir] of r.punts) {
        const o = new THREE.Vector3(x, y, z).multiplyScalar(k), f = new THREE.Vector3(0, 0, 1).applyAxisAngle(UP, gir * Math.PI / 180);
        out.push(playLoaded(scene, l, { k: s * k, delay, at: () => area.at()?.clone().add(o) ?? null, forward: () => f, body: () => null, ...life }));
      }
    }
  }
  return any;
}

/**
 * Llança la màgia. `lead`: segons fins al moment de llançar (la clau Cast del clip); `k`: alçada de qui llança respecte
 * dels 1,8 m d'un humà; `area`: l'àrea del mapa que hi correspon, si la seva superfície s'hi ha de quedar. Torna els segons
 * fins que l'efecte arriba al destí, o null si la màgia no és a punt.
 */
export function playGameSpell(scene: THREE.Object3D, type: string, a: SpellAnchors, lead: number, k: number, out: { push(f: FxInstance): void }, count = 1, area?: Partial<SurfaceArea>): number | null {
  const R = ready.get(type);
  if (R) R.used = performance.now();
  if (!R) return null;
  const { sp, fx } = R;
  // Qui la rep ho diu el conjur del joc, no la forma que té a l'app: un crit (Shout_*) no té diana; un «Target_*» sense
  // diana és que qui llança se'l fa a si mateix (Invisibilitat, Armadura de mag, Curar), i llavors els efectes de la diana
  // (HitEffect, TargetEffect) els porta ell. Un projectil o una zona sense diana no en tenen (A7).
  const crit = sp.bg3.startsWith('Shout_');
  if (!a.to && a.near && sp.bg3.startsWith('Projectile_')) a = { ...a, to: a.near };
  const to = crit ? null : a.to;
  const hasTarget = !!to;
  const onSelf = !hasTarget && sp.bg3.startsWith('Target_');
  const recv: Side = onSelf ? 'caster' : 'target';
  const prep = Math.max(0, a.prep ?? 0);
  // rellotge de la màgia (projectils, efectes que es deixen anar al lloc on han començat: Detach*)
  const clock = { t: 0 };

  // ── temps (A2): el clip de llançar comença a `c0`; la seva clau Cast cau a `castT` (= lead, el de l'app)
  const keys = keyTable(sp, a.rig);
  const castT = prep + lead;
  const c0 = Math.max(prep, castT - (keys?.llancar?.Cast ?? lead));
  /** clau de text → s des d'ara (null: la clau no és als clips de qui llança: el joc no l'engega mai) */
  const keyAt = (key: string | undefined, phaseStart: number): number | null => {
    if (!key) return phaseStart;
    if (!keys) return key === 'Cast' ? castT : phaseStart;
    const t = keys.llancar?.[key];
    if (t != null) return c0 + t;
    // sobre un mateix el joc fa un altre clip (`cast_self`): les claus que només hi són allà, quan la màgia arriba
    if (keys.preparar?.[key] != null || onSelf) return phaseStart;
    return null;
  };
  const castEnd = keys?.llancar_durada != null ? c0 + keys.llancar_durada : undefined;
  /** quan es deixa anar el bucle d'un efecte: a la seva EndTextKey, si és als clips de qui llança; si no, a `def` [I fort,
   *  pel nom del camp] */
  const releaseOf = (e: FxSpellEffect, def: number | undefined): number | undefined => {
    const t = e.clau_fi ? keys?.llancar?.[e.clau_fi] : undefined;
    return t != null ? c0 + t : def;
  };

  /**
   * mida de l'efecte: la del fitxer, en metres, tant si llança un goblin com un ogre (KeepScale, que val true si no diu res;
   * l'impacte de Fireball ja es diu «4m»). Amb UseScaleOverride el joc la multiplica pel VFXScale de la plantilla de
   * l'entitat [V camps, bg3se]: aquí, per l'alçada del cos [I].
   */
  const sizeOf = (e: FxSpellEffect, side: Side) => !e.marques?.includes('UseScaleOverride') ? 1 : side === 'target' && hasTarget ? a.targetK ?? 1 : k;

  // ── lloc (A5)
  const obj = (s: Side) => (s === 'caster' ? a.casterObj?.() : a.targetObj?.()) ?? null;
  const point = (s: Side, bone: string): (() => THREE.Vector3 | null) => {
    if (s === 'target' && !a.to) return () => null;
    return () => {
      const o = obj(s);
      if (o) return boneNode(o, bone).getWorldPosition(new THREE.Vector3());
      return (s === 'caster' ? casterBoneAnchor(bone, a) : targetBoneAnchor(bone, a, k))();
    };
  };
  const ground = (): (() => THREE.Vector3 | null) => hasTarget ? targetBoneAnchor('root', a, k) : a.feet;
  /** +Z de l'entitat (o de l'os) al món */
  const zOf = (s: Side, bone?: string): THREE.Vector3 | null => {
    const o = obj(s);
    if (!o) return s === 'caster' ? a.facing().clone() : null;
    (bone ? boneNode(o, bone) : o).getWorldQuaternion(_q);
    return new THREE.Vector3(0, 0, 1).applyQuaternion(_q);
  };

  /** amb UseDistance, l'efecte només surt si la diana és entre MinDistance i MaxDistance (m) [I fort, pel nom dels camps] */
  const inRange = (e: FxSpellEffect): boolean => {
    if (!(hasTarget || onSelf) || !e.marques?.includes('UseDistance')) return true;
    const s = point('caster', 'Dummy_CastFX')(), t = to?.() ?? null;
    if (!onSelf && (!s || !t)) return true;
    const d = s && t ? s.distanceTo(t) : 0;
    return d >= (e.MinDistance ?? 0) && (!e.MaxDistance || d <= e.MaxDistance);
  };

  interface Place { at: () => THREE.Vector3 | null; forward: () => THREE.Vector3 | null; orient?: () => THREE.Quaternion | null; distance?: () => number; body: () => THREE.Object3D | null }
  /**
   * on va un EffectInfo (A4, A6): `side` = entitat dels TargetBone (qui llança per a Prepare/Cast, la diana per a
   * Hit/Target/Status); amb SourceBone (rajos) l'efecte va de l'os d'origen de qui llança a l'os de destí de la diana.
   */
  const place = (e: FxSpellEffect, side: Side, bone: string, start: number): Place => {
    const m = new Set(e.marques ?? []);
    const src = e.font?.[0];
    const beam = !!src || e.pivot === 'Source';
    const from = beam ? point('caster', src ?? '') : null;
    const tgtPt = !beam ? point(side, bone) : hasTarget ? (e.ossos.length ? point('target', bone) : to!) : onSelf && e.ossos.length ? point('caster', bone) : null;
    let at = (beam && e.pivot === 'Source' ? from : tgtPt ?? from)!;
    // Detach*: l'efecte es queda al lloc on ha començat [I fort: nom del camp]
    if (m.has(beam ? 'DetachSource' : 'DetachTarget')) {
      const live = at;
      let kept: THREE.Vector3 | null = null;
      at = () => { if (kept) return kept; const p = live(); if (p && clock.t >= start) kept = p.clone(); return p; };
    }
    // direcció origen → destí
    const dir = (): THREE.Vector3 | null => {
      const s = beam ? from!() : side === 'target' ? point('caster', 'Dummy_CastFX')() : point('caster', bone)();
      const t = beam ? tgtPt?.() : side === 'target' ? point('target', bone)() : to?.();
      if (s && t && s.distanceToSquared(t) > 1e-6) return t.clone().sub(s).normalize();
      return zOf('caster');
    };
    let forward: () => THREE.Vector3 | null;
    let orient: (() => THREE.Quaternion | null) | undefined;
    if (beam || m.has('UseOrientDirection')) forward = () => dir()?.negate() ?? null;
    else if (m.has('KeepRotation')) {
      // l'orientació de l'os (−Z de l'efecte = +Z de l'os) [I: lectura de KeepRotation]
      forward = () => zOf(side, bone)?.negate() ?? null;
      orient = () => { const o = obj(side); return o ? boneNode(o, bone).getWorldQuaternion(new THREE.Quaternion()).multiply(RY180) : null; };
    } else forward = () => zOf(side)?.negate() ?? null;
    // «Distance To Target» (A7): només amb destí; sense, el valor del fitxer
    const distance = hasTarget ? () => { const s = beam ? from!() : point('caster', 'Dummy_CastFX')(); const t = tgtPt?.() ?? to!(); return s && t ? s.distanceTo(t) : 0; } : undefined;
    return { at, forward, orient, distance, body: () => obj(beam ? recv : side) };
  };

  interface PlayExtra { release?: number; life?: number; at?: () => THREE.Vector3 | null; forward?: () => THREE.Vector3 | null; distance?: () => number; body?: () => THREE.Object3D | null }
  /** `release`: quan es deixa anar el bucle, amb el mateix rellotge que `delay` (el de la màgia) */
  const playOne = (L: FxLoaded, size: number, pl: Place, delay: number, extra: PlayExtra = {}) => {
    // límit de vida: 8 s, o el que duri l'efecte si dura més (la cremada de Sacred Flame es fon al cap de 10 s), fins a 60
    const o: FxPlayOpts = {
      k: size, delay, release: extra.release === undefined ? undefined : Math.max(0, extra.release - delay), at: extra.at ?? pl.at, forward: extra.forward ?? pl.forward,
      distance: extra.distance ?? pl.distance, maxLife: extra.life ?? Math.min(60, Math.max(8, L.eff.durada)), body: extra.body ?? pl.body, orient: pl.orient,
    };
    out.push(playLoaded(scene, L, o));
  };

  /** una fase: cada EffectInfo actiu, a cada os del seu camp, a la seva clau */
  const play = (phase: string, side: Side, phaseStart: number, opt: PlayExtra & { keyed?: boolean } = {}) => {
    const f = sp.fases[phase];
    if (!f) return;
    for (const e of f.efectes) {
      if (!e.actiu || e.so || !inRange(e)) continue;
      const L = fx.get(e.nom);
      if (!L) continue;
      const start = opt.keyed === false ? phaseStart : keyAt(e.clau, phaseStart);
      if (start == null) continue;
      const bones = e.ossos.length ? e.ossos : [''];
      for (const bone of e.font?.length ? [e.ossos[0] ?? ''] : bones) {
        const pl = place(e, side, bone, start);
        playOne(L, sizeOf(e, side), pl, start, opt.keyed === false ? opt : { ...opt, release: releaseOf(e, opt.release) });
      }
    }
  };

  // ── preparar: des d'ara fins que comença el clip de llançar (o fins a Cast, si no hi ha preparació pròpia)
  const prepEnd = prep > 0 ? prep : castT;
  {
    const f = sp.fases.preparar;
    for (const e of f?.efectes ?? []) {
      if (!e.actiu || e.so || !inRange(e)) continue;
      const L = fx.get(e.nom);
      if (!L) continue;
      const kt = e.clau ? keys?.preparar?.[e.clau] : 0;
      const start = Math.min(kt ?? 0, prepEnd * 0.9);
      const tf = e.clau_fi ? keys?.preparar?.[e.clau_fi] : undefined;
      const release = tf != null && tf > start ? Math.min(tf, prepEnd) : releaseOf(e, prepEnd);
      for (const bone of e.ossos.length ? e.ossos : ['']) playOne(L, sizeOf(e, 'caster'), place(e, 'caster', bone, start), start, { release });
    }
  }
  // ── llançar (CastEffect): als ossos de qui llança, a la seva clau del clip; es deixa anar quan acaba el clip
  play('llancar', 'caster', c0, { release: castEnd });

  let arrive = castT + SERVER_LAG;
  const pj = sp.projectil;
  const traj = !!pj && !!(sp.fases.projectil || sp.fases.raig_plantilla || (sp.fases.raig && sp.fases.raig.camp.startsWith('Trajectories')));
  if (hasTarget && traj) {
    // projectil (plantilla del joc): surt de CastBone a InitialSpeed m/s amb Acceleration m/s² [V camps; I trajectòria recta]
    const v0 = Number(pj!.InitialSpeed) || 15, acc = Number(pj!.Acceleration) || 0;
    const castBone = String(pj!.CastBone || 'Dummy_CastFX');
    const s0f = point('caster', castBone);
    const D = () => { const s = s0f(), t = to!(); return s && t ? s.distanceTo(t) : 10; };
    const D0 = D();
    const T = acc > 0 ? (-v0 + Math.sqrt(v0 * v0 + 2 * acc * D0)) / acc : D0 / v0;
    const n = Math.max(1, count);
    // separació entre projectils d'una salva: CastTargetHitDelay (ms) de l'Stats [I: lectura del camp]
    const gap = (Number(sp.stats?.CastTargetHitDelay) || 120) / 1000;
    const beamPhase = sp.fases.raig?.camp.startsWith('Trajectories') ? 'raig' : sp.fases.raig_plantilla ? 'raig_plantilla' : null;
    for (let m = 0; m < n; m++) {
      const st = castT + SERVER_LAG + m * gap;
      // corba del projectil (plantilla: PathShift, PathRadius) [I: lectura dels camps]: el dard s'aparta de la recta fins a
      // PathRadius m, amb el màxim a la fracció PathShift del camí; els dards d'una salva s'obren en ventall al voltant de
      // l'eix (−60°, 0°, +60° des de la vertical per a 3). Sense els camps (la resta de plantilles): recta.
      const R = Number(pj!.PathRadius) || 0, sh = Math.min(0.95, Math.max(0.05, Number(pj!.PathShift) || 0.5));
      const ang = n > 1 ? ((m + 0.5) / n - 0.5) * Math.PI : 0;
      const bump = (f: number) => Math.sin(Math.PI * (f < sh ? 0.5 * f / sh : 0.5 + 0.5 * (f - sh) / (1 - sh)));
      const pathAt = (f: number, s0: THREE.Vector3, t1: THREE.Vector3) => {
        const p = s0.clone().lerp(t1, f);
        if (R > 0) {
          const d = t1.clone().sub(s0).normalize();
          const sideDir = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
          const upDir = new THREE.Vector3().crossVectors(sideDir, d).normalize();
          p.addScaledVector(upDir.multiplyScalar(Math.cos(ang)).addScaledVector(sideDir, Math.sin(ang)), R * bump(f));
        }
        return p;
      };
      // fracció del camí feta: arriba a 1 just a T encara que la mà o la diana s'hagin mogut mentrestant
      const frac = () => {
        const u = Math.min(1, Math.max(0, clock.t - st) / T);
        return Math.min(1, (v0 * u * T + 0.5 * acc * (u * T) ** 2) / Math.max(1e-3, D0));
      };
      // surt d'on era la mà en deixar-lo anar: la mà continua el gest i el projectil no se'n va amb ella
      let s00: THREE.Vector3 | null = null;
      const from = () => { if (s00) return s00; const p = s0f(); if (p && clock.t >= st) s00 = p.clone(); return p; };
      const head = () => { const s0 = from(), t1 = to!(); return s0 && t1 ? pathAt(frac(), s0, t1) : null; };
      // endavant de l'efecte = −tangent de la corba (el contingut va cap a −Z local)
      const away = () => {
        const s0 = from(), t1 = to!();
        if (!s0 || !t1) return a.facing().clone().negate();
        const f = Math.min(0.999, frac());
        return pathAt(f, s0, t1).sub(pathAt(f + 0.001, s0, t1)).normalize();
      };
      // en arribar, l'efecte del projectil deixa anar el bucle i s'apaga amb la seva sortida; el raig dura el que dura l'efecte
      if (sp.fases.projectil) play('projectil', 'caster', st, { at: head, forward: away, distance: D, life: T, keyed: false });
      // el raig va de la mà al projectil: la segueix mentre es mou o, amb DetachBeam, es queda on era en sortir [I fort: nom del camp]
      const tail = /^(true|1)$/i.test(String(pj!.DetachBeam ?? '')) ? from : s0f;
      const back = () => { const h = head(), s = tail(); return h && s && h.distanceToSquared(s) > 1e-4 ? s.clone().sub(h).normalize() : away(); };
      if (beamPhase) play(beamPhase, 'caster', st, { at: tail, forward: back, distance: () => { const h = head(), s = tail(); return h && s ? h.distanceTo(s) : D(); }, keyed: false });
      if (m === n - 1) arrive = st + T;
      if (sp.fases.impacte) play('impacte', 'target', st + T, { at: () => to!(), forward: away, keyed: false });
      // HitEffect: quan arriba, als ossos de la diana
      play('cop', 'target', st + T, { keyed: false });
    }
  } else if (hasTarget) {
    // raig sense projectil (BeamEffect): de l'os d'origen de qui llança a l'os de destí de la diana, a la seva clau
    if (sp.fases.raig) play('raig', 'caster', castT);
    // HitEffect: en arribar
    play('cop', 'target', arrive, { keyed: false });
  } else {
    // raig sense diana (Lightning Bolt a terra): cap on mira, amb la distància del fitxer
    if (sp.fases.raig) play('raig', 'caster', castT);
    if (onSelf) play('cop', 'caster', arrive, { keyed: false });
  }
  // TargetEffect: als ossos de qui la rep, a la seva clau del clip de qui llança (sense clau, amb el gest o quan hi arriba el projectil)
  const alhora = hasTarget && traj ? arrive : castT;
  if (hasTarget || onSelf) play('diana', recv, alhora);
  // PositionEffect / TargetGroundEffect: al terra del punt de destí (sense destí, als peus de qui llança)
  for (const ph of ['posicio', 'terra']) play(ph, 'target', alhora, { at: ground() });
  // estat: el porta qui diu la funció del conjur a l'Stats (export_fx, `applied_statuses`), des que hi arriba la màgia i
  // tant com duri l'efecte. Un crit només el posa a algú altre (Frightful Presence: els enemics del voltant) si hi ha algú
  // on apunta el DM; un raig o una zona sense diana, a ningú
  const st = sp.fases.estat;
  const porta: Side | null = st?.qui === 'llancador' ? 'caster' : hasTarget || (crit && a.to && obj('target')) ? 'target' : onSelf ? 'caster' : null;
  if (st && porta && st.qui === 'arma') {
    // Light encén l'arma, no el cos (ApplyEquipmentStatus)
    const arma = () => weaponNode(obj(porta)), ma = point(porta, 'Dummy_R_HandFX');
    play('estat', porta, arrive, { keyed: false, at: () => arma()?.getWorldPosition(new THREE.Vector3()) ?? ma(), body: arma });
  } else if (st && porta && st.qui === 'invocat') {
    // l'estat d'una invocació (la il·lusió de Minor Illusion, un gat) no és del personatge que hi hagi al lloc: surt al pit
    // del gat, a un pam del terra [I]
    const g = ground();
    play('estat', porta, arrive, { keyed: false, at: () => g()?.clone().add(new THREE.Vector3(0, 0.25, 0)) ?? null, body: () => null });
  } else if (st && porta) play('estat', porta, arrive, { keyed: false });
  // superfície del joc (CreateSurface): al terra del punt de destí o, si l'app la té com a àrea del mapa, allà on sigui
  playGameSurface(scene, type, { at: ground(), ...area }, arrive, out, () => zOf('caster')?.negate() ?? null);
  // criatura invocada (Summon de SpellProperties, ronda 3): la seva malla posada, amb el seu material, al terra del punt
  // de destí quan s'aplica la màgia, i els efectes del seu clip d'aparèixer als seus ossos
  const inv = sp.fases.invocacio;
  if (inv) playSummon(scene, inv.efectes, fx, arrive, k, out, ground(), () => {
    const s = hasTarget ? point('caster', 'Dummy_Root')() : null, t = ground()();
    if (s && t && Math.hypot(t.x - s.x, t.z - s.z) > 1e-3) return new THREE.Vector3(t.x - s.x, 0, t.z - s.z).normalize();
    return zOf('caster');
  }, hasTarget && !!a.targetObj?.());
  out.push({ update: (dt: number) => { clock.t += dt; return clock.t < Math.max(arrive, castEnd ?? 0) + 0.1; }, dispose: () => {} } as unknown as FxInstance);
  return arrive;
}

const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/**
 * Criatura invocada (fase «invocacio» d'export_fx.summon): el component Model de l'efecte SUMMON_* (malla posada amb el
 * primer fotograma del clip d'estar quiet, material del VisualBank) i els efectes del clip d'aparèixer (UTIL_Spawn:
 * esdeveniments d'efecte, al seu os de la criatura) i els dels estats que li posa el Summon. Les capes (OverlayMaterial) del clip es pinten sobre una còpia
 * invisible de la malla al mateix lloc; mentre dura una capa «Overlay Type» 1 (substitueix el material), la criatura no
 * es pinta amb el seu (és el que fa el joc amb el material del personatge). Lloc: el punt de destí; si hi ha una
 * criatura, el joc busca el lloc lliure més proper [I]: es fa enrere cap a qui llança el radi de la diana (0,5 m [I]) més
 * el de la invocació (caixa). Orientació: +Z de la criatura = de qui llança cap al destí [I].
 */
function playSummon(scene: THREE.Object3D, efectes: FxSpellEffect[], fx: Map<string, FxLoaded>, t0: number, k: number,
  out: { push(f: FxInstance): void }, g: () => THREE.Vector3 | null, dirF: () => THREE.Vector3 | null, occupied: boolean): void {
  const body = efectes.find(e => e.invocacio === 'cos' && e.actiu);
  const B = body ? fx.get(body.nom) : undefined;
  const S = B?.eff.invocacio;
  if (!B || !S) return;
  const [mn, mx] = S.caixa;
  const back = occupied ? (0.5 + Math.max(Math.abs(mn[2]), Math.abs(mx[2]), Math.abs(mn[0]), Math.abs(mx[0]))) * k : 0;
  const dir = () => dirF() ?? new THREE.Vector3(0, 0, 1);
  const at = () => { const p = g(); return p ? p.clone().addScaledVector(dir(), -back) : null; };
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), Yv = new THREE.Vector3(0, 1, 0);
  const orient = () => {
    const z = dir().clone().normalize(), x = new THREE.Vector3().crossVectors(Yv, z).normalize();
    m.makeBasis(x, new THREE.Vector3().crossVectors(z, x), z);
    return q.setFromRotationMatrix(m);
  };
  const bonePt = (bone: string) => () => {
    const p = at();
    const b = S.ossos[bone] ?? S.ossos.Dummy_Root ?? [0, 0, 0];
    return p ? new THREE.Vector3(b[0], b[1], b[2]).multiplyScalar(k).applyQuaternion(orient()).add(p) : null;
  };
  // còpia invisible de la malla (cos de les capes)
  const geo = B.meshes.get(B.eff.comps.find(c => c.invocacio === 'cos')?.malla ?? '') ?? null;
  const proxy = geo ? new THREE.Mesh(geo, HIDDEN) : null;
  if (proxy) { proxy.name = 'invocacio:' + S.visual; proxy.visible = false; proxy.frustumCulled = false; scene.add(proxy); }
  // l'app no té fitxa per a la criatura invocada: dura com una superfície sense àrea (SURFACE_STAY), no els torns del joc
  const life = Math.min(B.eff.durada || SURFACE_STAY, SURFACE_STAY);
  let hideUntil = 0;
  for (const e of efectes) {
    if ((e.invocacio !== 'clip' && e.invocacio !== 'estat') || !e.actiu || e.so) continue;
    const L = fx.get(e.nom);
    if (!L) continue;
    const d = t0 + (e.retard ?? 0);
    for (const c of L.eff.comps) if (c.tipus === 'OverlayMaterial' && Number(c.props['Overlay Type']) === 1) hideUntil = Math.max(hideUntil, d + c.t1);
    const bone = e.ossos[0] ?? '';
    // estat de la criatura (Summon(…, estats)): dura el que dura la invocació
    const ml = e.invocacio === 'estat' ? d + life : 8;
    out.push(playLoaded(scene, L, { k, delay: d, at: bonePt(bone), forward: dir, maxLife: ml, body: () => proxy }));
  }
  out.push(playLoaded(scene, B, { k, delay: Math.max(t0, hideUntil), at, orient, maxLife: life + t0 }));
  // la criatura es mou (v7.57): el clip d'aparèixer un cop i el d'estar quieta en bucle, cuits a la malla (`poseFrames`)
  const clips = S.fotogrames;
  let t = 0;
  out.push({
    update: (dt: number) => {
      t += dt;
      if (geo && clips && t >= t0) {
        const ap = clips.aparicio, qu = clips.quiet, u = t - t0;
        if (ap && u < ap.s) poseFrames(geo, ap, u, false);
        else if (qu) poseFrames(geo, qu, u - (ap?.s ?? 0), true);
      }
      if (proxy) {
        const p = at();
        proxy.visible = t >= t0 && !!p;
        if (p) { proxy.position.copy(p); proxy.quaternion.copy(orient()); proxy.scale.setScalar(k); }
      }
      return t < t0 + life;
    },
    dispose: () => { proxy?.removeFromParent(); },
  } as unknown as FxInstance);
}
