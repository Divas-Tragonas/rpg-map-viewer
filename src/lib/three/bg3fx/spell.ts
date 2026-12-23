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
import { loadFxSpells, type FxSpell, type FxSpellEffect, type FxSpellKeys } from './data';
import { loadEffect, playLoaded, type FxInstance, type FxLoaded, type FxPlayOpts } from './player';

/** Màgies que ja van amb el reproductor del joc. */
export const GAME_FX_TYPES = new Set<string>(['ray_of_frost', 'fireball', 'lightning', 'magic_beam', 'magic_missile', 'hideous_laughter', 'burning_hands', 'shocking_grasp', 'mage_hand', 'prestidigitation', 'mage_armor', 'shield', 'detect_magic', 'light', 'sacred_flame', 'thaumaturgy', 'bless', 'cure_wounds', 'charm_person', 'sleep', 'grease', 'breath_fire', 'breath_cold', 'breath_poison', 'breath_acid', 'fire_bolt', 'necrotic_ray', 'eye_ray', 'hold', 'dread', 'cloud', 'vanish', 'thunder', 'entangle', 'radiant_bolt', 'acid_arrow']);


export interface SpellAnchors {
  hand: () => THREE.Vector3 | null;
  handL?: () => THREE.Vector3 | null;
  feet: () => THREE.Vector3 | null;
  mouth?: () => THREE.Vector3 | null;
  to: (() => THREE.Vector3 | null) | null;
  /** cap on mira el que llança (unitari, al pla) */
  facing: () => THREE.Vector3;
  /** personatges (els seus ossos Dummy_* i les capes): qui llança i qui la rep */
  casterObj?: () => THREE.Object3D | null;
  targetObj?: () => THREE.Object3D | null;
  /** esquelet de qui llança (claus de text dels seus clips); per defecte HUM_M */
  rig?: string;
  /** s de preparació abans del clip de llançar (clip de preparar del joc); 0 o res: com fins ara, la preparació va
   *  de 0 fins a `lead` mentre es fa el clip de llançar */
  prep?: number;
}

interface Ready { sp: FxSpell; fx: Map<string, FxLoaded> }
const ready = new Map<string, Ready>();
const pending = new Map<string, Promise<boolean>>();

/** Carrega tot el que cal per a una màgia; torna si es pot fer amb el reproductor del joc. */
export function preloadGameSpell(type: string): Promise<boolean> {
  if (!GAME_FX_TYPES.has(type)) return Promise.resolve(false);
  let p = pending.get(type);
  if (!p) {
    p = (async () => {
      const all = await loadFxSpells();
      const sp = all?.[type];
      if (!sp) return false;
      const names = new Set<string>();
      for (const f of Object.values(sp.fases)) for (const e of f.efectes) if (e.actiu && !e.so) names.add(e.nom);
      const fx = new Map<string, FxLoaded>();
      await Promise.all([...names].map(async n => { const l = await loadEffect(n); if (l) fx.set(n, l); }));
      ready.set(type, { sp, fx });
      return fx.size > 0;
    })().catch(e => { console.warn('[bg3fx]', type, e); return false; });
    pending.set(type, p);
  }
  return p;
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

const RY180 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _q = new THREE.Quaternion();

/** temps de cada clau de text per a qui llança (A2) */
function keyTable(sp: FxSpell, rig?: string): FxSpellKeys | null {
  const c = sp.claus;
  if (!c) return null;
  return c[rig ?? 'HUM_M'] ?? c.HUM_M ?? Object.values(c)[0] ?? null;
}

type Side = 'caster' | 'target';

/**
 * Llança la màgia. `lead`: segons fins al moment de llançar (la clau Cast del clip). Torna els segons fins que l'efecte
 * arriba al destí, o null si la màgia no és a punt.
 */
export function playGameSpell(scene: THREE.Object3D, type: string, a: SpellAnchors, lead: number, k: number, out: { push(f: FxInstance): void }, count = 1): number | null {
  const R = ready.get(type);
  if (!R) return null;
  const { sp, fx } = R;
  const to = a.to;
  const hasTarget = !!to;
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
    if (keys.preparar?.[key] != null) return phaseStart;
    return null;
  };
  const castEnd = keys?.llancar_durada != null ? c0 + keys.llancar_durada : undefined;

  // ── lloc (A5)
  const obj = (s: Side) => (s === 'caster' ? a.casterObj?.() : a.targetObj?.()) ?? null;
  const point = (s: Side, bone: string): (() => THREE.Vector3 | null) => {
    if (s === 'target' && !hasTarget) return () => null;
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
    const tgtPt = beam ? (hasTarget ? (e.ossos.length ? point('target', bone) : to!) : null) : point(side, bone);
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
    return { at, forward, orient, distance, body: () => obj(beam ? 'target' : side) };
  };

  const playOne = (L: FxLoaded, pl: Place, delay: number, extra: { release?: number; life?: number; at?: () => THREE.Vector3 | null; forward?: () => THREE.Vector3 | null; distance?: () => number } = {}) => {
    const o: FxPlayOpts = {
      k, delay, release: extra.release, at: extra.at ?? pl.at, forward: extra.forward ?? pl.forward,
      distance: extra.distance ?? pl.distance, maxLife: extra.life ?? 8, body: pl.body, orient: pl.orient,
    };
    out.push(playLoaded(scene, L, o));
  };

  /** una fase: cada EffectInfo actiu, a cada os del seu camp, a la seva clau */
  const play = (phase: string, side: Side, phaseStart: number, opt: { release?: number; life?: number; at?: () => THREE.Vector3 | null; forward?: () => THREE.Vector3 | null; distance?: () => number; keyed?: boolean } = {}) => {
    const f = sp.fases[phase];
    if (!f) return;
    for (const e of f.efectes) {
      if (!e.actiu || e.so) continue;
      const L = fx.get(e.nom);
      if (!L) continue;
      const start = opt.keyed === false ? phaseStart : keyAt(e.clau, phaseStart);
      if (start == null) continue;
      const bones = e.ossos.length ? e.ossos : [''];
      for (const bone of e.font?.length ? [e.ossos[0] ?? ''] : bones) {
        const pl = place(e, side, bone, start);
        playOne(L, pl, start, opt);
      }
    }
  };

  // ── preparar: des d'ara fins que comença el clip de llançar (o fins a Cast, si no hi ha preparació pròpia)
  const prepEnd = prep > 0 ? prep : castT;
  {
    const f = sp.fases.preparar;
    for (const e of f?.efectes ?? []) {
      if (!e.actiu || e.so) continue;
      const L = fx.get(e.nom);
      if (!L) continue;
      const kt = e.clau ? keys?.preparar?.[e.clau] : 0;
      const start = Math.min(kt ?? 0, prepEnd * 0.9);
      for (const bone of e.ossos.length ? e.ossos : ['']) playOne(L, place(e, 'caster', bone, start), start, { release: prepEnd });
    }
  }
  // ── llançar (CastEffect): als ossos de qui llança, a la seva clau del clip; es deixa anar quan acaba el clip
  play('llancar', 'caster', c0, { release: castEnd });

  let arrive = castT;
  const pj = sp.projectil;
  const traj = !!pj && !!(sp.fases.projectil || sp.fases.raig_plantilla || (sp.fases.raig && sp.fases.raig.camp.startsWith('Trajectories')));
  if (hasTarget && traj) {
    // projectil (plantilla del joc): surt de CastBone a InitialSpeed m/s amb Acceleration m/s² [V camps; I trajectòria recta]
    const v0 = Number(pj!.InitialSpeed) || 15, acc = Number(pj!.Acceleration) || 0;
    const castBone = String(pj!.CastBone || 'Dummy_CastFX');
    const s0f = point('caster', castBone);
    const D = () => { const s = s0f(), t = to!(); return s && t ? s.distanceTo(t) / k : 10; };
    const D0 = D();
    const T = acc > 0 ? (-v0 + Math.sqrt(v0 * v0 + 2 * acc * D0)) / acc : D0 / v0;
    const n = Math.max(1, count);
    // separació entre projectils d'una salva: CastTargetHitDelay (ms) de l'Stats [I: lectura del camp]
    const gap = (Number(sp.stats?.CastTargetHitDelay) || 120) / 1000;
    const beamPhase = sp.fases.raig?.camp.startsWith('Trajectories') ? 'raig' : sp.fases.raig_plantilla ? 'raig_plantilla' : null;
    for (let m = 0; m < n; m++) {
      const st = castT + m * gap;
      // corba del projectil (plantilla: PathShift, PathRadius) [I: lectura dels camps]: el dard s'aparta de la recta fins a
      // PathRadius m, amb el màxim a la fracció PathShift del camí; els dards d'una salva s'obren en ventall al voltant de
      // l'eix (−60°, 0°, +60° des de la vertical per a 3). Sense els camps (la resta de plantilles): recta.
      const R = (Number(pj!.PathRadius) || 0) * k, sh = Math.min(0.95, Math.max(0.05, Number(pj!.PathShift) || 0.5));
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
      const frac = () => {
        const u = Math.min(1, Math.max(0, clock.t - st) / T);
        const sx = v0 * u * T + 0.5 * acc * (u * T) ** 2;
        return Math.min(1, sx / Math.max(1e-3, D()));
      };
      const head = () => { const s0 = s0f(), t1 = to!(); return s0 && t1 ? pathAt(frac(), s0, t1) : null; };
      // endavant de l'efecte = −tangent de la corba (el contingut va cap a −Z local)
      const away = () => {
        const s0 = s0f(), t1 = to!();
        if (!s0 || !t1) return a.facing().clone().negate();
        const f = Math.min(0.999, frac());
        return pathAt(f, s0, t1).sub(pathAt(f + 0.001, s0, t1)).normalize();
      };
      if (sp.fases.projectil) play('projectil', 'caster', st, { at: head, forward: away, distance: () => D() * k, life: T, keyed: false });
      if (beamPhase) play(beamPhase, 'caster', st, { at: s0f, forward: away, distance: () => { const h = head(), s = s0f(); return h && s ? h.distanceTo(s) : D() * k; }, life: T + 0.6, keyed: false });
      if (m === n - 1) arrive = st + T;
      if (sp.fases.impacte) play('impacte', 'target', st + T, { at: () => to!(), forward: away, keyed: false });
      // HitEffect: quan arriba, als ossos de la diana
      play('cop', 'target', st + T, { keyed: false });
    }
  } else if (hasTarget) {
    // raig sense projectil (BeamEffect): de l'os d'origen de qui llança a l'os de destí de la diana, a la seva clau
    if (sp.fases.raig) { play('raig', 'caster', castT); arrive = castT + 0.1; }
    // HitEffect: en arribar
    play('cop', 'target', arrive, { keyed: false });
  } else if (sp.fases.raig) {
    // raig sense diana (Lightning Bolt a terra): cap on mira, amb la distància del fitxer
    play('raig', 'caster', castT);
  }
  // TargetEffect: als ossos de la diana, a la seva clau del clip de qui llança; MAI a qui llança si no hi ha diana (A7)
  if (hasTarget) play('diana', 'target', arrive);
  // crits (Shout_*): la diana és sempre qui llança [V: SpellType Shout no té diana aliena]; sense diana, la fase va a ell
  else if (sp.bg3.startsWith('Shout_') || sp.stats?.SpellType === 'Shout') play('diana', 'caster', arrive);
  // PositionEffect / TargetGroundEffect: al terra del punt de destí (sense destí, als peus de qui llança)
  for (const ph of ['posicio', 'terra']) play(ph, 'target', arrive, { at: ground() });
  // estat: el porta la diana (o qui llança: crits, o sense diana) des que hi arriba la màgia; dura el que duri l'efecte
  const st = sp.fases.estat;
  if (st) play('estat', st.qui === 'llancador' || !hasTarget ? 'caster' : 'target', arrive, { keyed: false });
  // superfície del joc (CreateSurface): al terra del punt de destí, el temps de la superfície
  const sf = sp.fases.superficie;
  if (sf) {
    for (const e of sf.efectes) {
      const L = fx.get(e.nom);
      if (!e.actiu || !L) continue;
      const g = ground();
      playOne(L, { at: g, forward: () => zOf('caster')?.negate() ?? null, body: () => null }, arrive, { life: L.eff.durada || 60 });
    }
  }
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
  const life = B.eff.durada || 60;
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
  let t = 0;
  out.push({
    update: (dt: number) => {
      t += dt;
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
