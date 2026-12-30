/**
 * Mode 3D: un token al món 3D. Té el model (o una miniatura de taula si no n'hi ha, `miniature.ts`) i un
 * AnimationMixer amb una màquina d'estats senzilla:
 *   - una animació de fons en bucle (baseSlot: idle, walk, death…),
 *   - una cua d'animacions puntuals (atacs, cops, caigudes) que la tapen mentre duren.
 * Transicions amb fos de 0,2 s, excepte death/knockdown (0,1 s, que no es «llisqui»).
 */
import * as THREE from 'three';
import type { Slot } from './catalog';
import type { ModelInstance } from './loader';
import { findGrip, handFor, makeWeapon, type Grip, type Hand } from './weapons';
import { isWeaponKind, type WeaponKind } from './attackFx';
import type { CatalogWeapon } from './catalog';
import type { Miniature } from './miniature';
import { ATTACK_MERGE_S, baseSlot, credibleClipSpeeds, diffEvents, gameGaits, locomotionTimeScale, mergeQueued, pickGait, resolveSlot, type Gait, type Gaits, type GaitSpeeds, type OneShot, type TokenSnap } from './events';

/** Marges del timeScale de walk/run (fora d'aquí els peus rellisquen massa a la vista). */
export const TS_MIN = 0.3;
export const TS_MAX = 1.7;

const FADE = 0.2;
/** L'acer necessita més entorn que la pell o la roba per no quedar negre (els models en fan servir 0,15). */
const WEAPON_ENV_INTENSITY = 0.6;
const FADE_FAST = 0.1;

interface Pending extends OneShot { t: number }

/** Sense subconjunts del joc: animacions on l'arma es queda a la mà (les altres la guarden). */
const WEAPON_POSES: ReadonlySet<Slot> = new Set<Slot>(['idle', 'idle_combat', 'attack_melee_1', 'attack_melee_2', 'attack_melee_3',
  'attack_ranged', 'hit', 'hit_heavy', 'dodge', 'emote_ready', 'emote_taunt']);

const isLoco = (s: Slot): boolean => s === 'walk' || s === 'run' || s === 'sprint';

export class Token3D {
  readonly key: string;
  readonly root = new THREE.Group();
  inst: ModelInstance | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: { slot: Slot; clip: string; action: THREE.AnimationAction; oneShot: boolean; hold: boolean } | null = null;
  private queue: Pending[] = [];
  private snap: TokenSnap | null = null;
  private attackN = 0;
  /** Quan ha començat l'últim conjur (s, rellotge del token): el dany que arriba després no el repeteix. */
  private castAt = -1e9;
  /** Últim atac (cos a cos o a distància): quan va començar i quan impacta (rellotge propi). */
  private attackAt = -1e9;
  private attackHitAt = 0;
  /** Quan ha començat l'animació actual (per fusionar cops seguits). */
  private curAt = 0;
  private clock = 0;
  /** Parla (diàleg): de fons fa `talk` si el té; si no, el de sempre. */
  talking = false;
  speed = 0;           // m/s, la del controlador de locomoció de Scene3D
  intent = 0;          // m/s, velocitat de creuer cap on va (tria la marxa)
  /** Escala del model: les velocitats natives dels clips (a escala 1) es multipliquen per aquesta. */
  scale = 1;
  private gait: Gait = 'idle';
  heading = 0;         // radians (0 = mirant cap a +Z)
  private headingTarget = 0;
  /** Sense model (o mentre carrega): base de figureta amb la figureta de l'app Píxel (v7.13). */
  mini: Miniature | null = null;
  opacity = 1;
  frozen = false;
  /** Puny de cada mà (v6.45), calculat a la posa de repòs en carregar el model; null = no en té. */
  private grips: Partial<Record<Hand, Grip | null>> = {};
  /** Arma que porta (la de l'últim atac) i fins quan es veu fora de combat (rellotge propi). */
  private weapon: {
    kind: WeaponKind; entry: CatalogWeapon | null; obj: THREE.Object3D; hand: Hand;
    /** On va a la mà (os i transformació respecte a l'os) i a la funda (si el joc en dona una). */
    handBone: THREE.Object3D; handM: THREE.Matrix4; sheath: { bone: THREE.Object3D; m: THREE.Matrix4 } | null;
    loaded: boolean;
  } | null = null;
  /** Conjur que llança ara (tipus de l'app): fa servir el seu clip del joc si el rig el té (`conjurs`). */
  private castType: string | null = null;
  private prevCombat = false;
  /** L'últim `attack()` ha començat una animació nova (i no ha aprofitat la d'abans). */
  lastAttackNew = false;
  /** Fàbrica d'armes (el catàleg pot donar un GLB del joc; si no, la geometria de `weapons.ts`). */
  weaponFactory: (kind: WeaponKind) => THREE.Object3D = makeWeapon;
  /** Entorn per als reflexos del metall de l'arma (el posa l'escena). */
  weaponEnv: THREE.Texture | null = null;
  /** Roba simulada (v6.78) encesa: l'escena l'apaga lluny de la càmera. */
  clothNear = true;
  /** /dev/models3d: el clip de fons que es repeteix (sense estat de joc, el de fons seria idle). */
  forceBase: Slot | null = null;

  constructor(key: string) {
    this.key = key;
    this.root.name = `tok:${key}`;
  }

  attach(inst: ModelInstance): void {
    if (this.mini) { this.mini.dispose(); this.mini = null; }
    this.inst = inst;
    this.root.add(inst.root);
    this.tintKey = '-';
    // Punys a la posa de repòs (abans que el mixer mogui res): després l'arma segueix l'os sola.
    this.grips = {};
    for (const h of ['dreta', 'esquerra'] as Hand[]) {
      try { this.grips[h] = findGrip(inst.root, h, inst.model.alcada || 1.8); } catch { this.grips[h] = null; }
    }
    this.mixer = new THREE.AnimationMixer(inst.inner);
    this.actions.clear();
    this.current = null;
    // L'arma que portava, o la pròpia de la criatura enfundada (al joc la porten penjada fora de combat).
    if (this.weapon) { const w = this.weapon; this.weapon = null; this.setWeapon(w.kind, this.drawn); }
    else if (this.gameWeapons?.own?.enfundada) this.setWeapon(this.ownWeaponKind(), false);
    this.playBase(true);
  }

  setMini(mini: Miniature): void {
    if (this.mini) this.mini.dispose();
    this.mini = mini;
    this.root.add(mini.group);
  }

  /** Fa alguna animació puntual (atac, cop, caiguda) o en té de pendents. */
  isBusy(): boolean {
    return this.queue.length > 0 || (!!this.current?.oneShot && !this.current.hold && this.current.action.isRunning());
  }

  has = (s: Slot): boolean => {
    const clip = this.clipName(s);
    return !!clip && !!this.inst?.clips.get(clip);
  };

  /**
   * Clip d'un slot (v6.68): el del conjur que llança (`rig.conjurs`), el del subconjunt de l'arma que porta a la
   * mà (`rig.subconjunts`, com el joc: l'atac canvia segons l'arma) o el de sempre.
   */
  clipName(slot: Slot): string | undefined {
    const r = this.inst?.rig;
    if (!r) return undefined;
    const ok = (c: string | undefined) => !!c && !!this.inst?.clips.get(c);
    if (this.castType && (slot === 'cast_short' || slot === 'cast_long')) {
      const c = r.conjurs?.[this.castType]?.llancar;
      if (ok(c)) return c;
    }
    if (this.weapon && this.drawn) {
      const c = this.subsetMap()?.[slot];
      if (ok(c)) return c;
    }
    return r.slots[slot];
  }

  private action(slot: Slot): THREE.AnimationAction | null {
    if (!this.mixer || !this.inst?.rig) return null;
    const name = this.clipName(slot);
    if (!name) return null;
    let a = this.actions.get(name);
    if (!a) {
      const clip = this.inst.clips.get(name);
      if (!clip) return null;
      a = this.mixer.clipAction(clip);
      this.actions.set(name, a);
    }
    return a;
  }

  /** Durada (s) d'un slot, o 0 si no hi és. */
  duration(slot: Slot): number {
    const s = resolveSlot(slot, this.has);
    if (!s) return 0;
    const name = this.clipName(s);
    const clip = name ? this.inst?.clips.get(name) : undefined;
    return clip?.duration ?? 0;
  }

  /** Moment de l'impacte (s) d'un atac: del catàleg, o el 45 % de la durada. */
  impact(slot: Slot): number {
    const s = resolveSlot(slot, this.has);
    if (!s) return 0;
    const r = this.inst?.rig;
    const clip = this.clipName(s);
    if (this.castType && (s === 'cast_short' || s === 'cast_long') && clip === r?.conjurs?.[this.castType]?.llancar) {
      const t = r?.conjurs?.[this.castType]?.impacte_t;
      if (t != null) return t;
    }
    // El moment d'impacte del catàleg és el del clip de sempre; un altre clip (subconjunt), el 45 %.
    if (clip && clip !== r?.slots[s] && r?.impacte[clip] != null) return r.impacte[clip]!;
    return clip === r?.slots[s] && r?.impacte[s] != null ? r.impacte[s]! : this.duration(s) * 0.45;
  }

  private crossTo(slot: Slot, opts: { oneShot: boolean; hold?: boolean; fade?: number }): boolean {
    const real = resolveSlot(slot, this.has);
    if (!real) return false;
    const a = this.action(real);
    if (!a) return false;
    if (this.current && this.current.action === a && !opts.oneShot) return true;
    const clipName = a.getClip().name;
    // walk ↔ run: el clip nou comença a la mateixa fase del pas (mateixa pota a terra), no a 0.
    const prev = this.current;
    const phase = prev && !prev.oneShot && isLoco(prev.slot) && isLoco(real) && !opts.oneShot
      ? (prev.action.time % prev.action.getClip().duration) / prev.action.getClip().duration : null;
    a.reset();
    if (phase !== null) a.time = phase * a.getClip().duration;
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.setEffectiveTimeScale(1);
    if (opts.oneShot) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    } else {
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.clampWhenFinished = false;
    }
    const fade = opts.fade ?? (real === 'death' || real === 'knockdown' ? FADE_FAST : FADE);
    if (this.current) a.crossFadeFrom(this.current.action, fade, false);
    a.play();
    this.current = { slot: real, clip: clipName, action: a, oneShot: opts.oneShot, hold: !!opts.hold };
    this.curAt = this.clock;
    this.placeWeapon();
    return true;
  }

  /**
   * Clip de recuperar d'un conjur del joc (v6.77): quan acaba el de llançar, el joc torna a la postura amb la fase
   * `recuperar` de la SpellAnimation. Només si no hi ha res a la cua i no camina.
   */
  private recoverClip(cur: NonNullable<Token3D['current']>): string | null {
    if (!this.castType || (cur.slot !== 'cast_short' && cur.slot !== 'cast_long')) return null;
    const c = this.inst?.rig?.conjurs?.[this.castType];
    if (!c?.recuperar || cur.clip !== c.llancar || this.queue.length || this.speed > 0.05) return null;
    return this.inst?.clips.get(c.recuperar) ? c.recuperar : null;
  }

  /** Reprodueix un clip concret un cop, sota el nom d'un slot (fases dels conjurs). */
  private playClip(name: string, slot: Slot): void {
    const clip = this.inst?.clips.get(name);
    if (!clip || !this.mixer) return;
    let a = this.actions.get(name);
    if (!a) { a = this.mixer.clipAction(clip); this.actions.set(name, a); }
    a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.setEffectiveTimeScale(1);
    a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
    if (this.current) a.crossFadeFrom(this.current.action, FADE, false);
    a.play();
    this.current = { slot, clip: name, action: a, oneShot: true, hold: false };
    this.curAt = this.clock;
    this.placeWeapon();
  }

  private playBase(instant = false): void {
    if (!this.snap) this.snap = { hp: null, hpMax: null, defeated: false, conditions: [], combat: false };
    const s = baseSlot(this.snap, this.speed, this.gait);
    if (s === 'death') {
      // Mort/inconscient: posa final de death, sense tornar a reproduir-la.
      this.crossTo('death', { oneShot: true, hold: true, fade: instant ? 0 : FADE_FAST });
      if (instant && this.current) this.current.action.time = this.current.action.getClip().duration;
      return;
    }
    this.crossTo(s, { oneShot: false, fade: instant ? 0 : FADE });
  }

  /** Estat nou de l'app. `hitDelay`: retard d'impacte si un atacant està atacant. */
  setState(next: TokenSnap, hitDelay = 0): void {
    const prev = this.snap;
    this.snap = next;
    if (!prev) { this.playBase(true); return; }
    for (const ev of diffEvents(prev, next, hitDelay)) {
      const recent = this.current ? { slot: this.current.slot, age: this.clock - this.curAt } : null;
      this.queue = mergeQueued(this.queue, { slot: ev.slot, hold: ev.hold, t: ev.delay ?? 0 }, recent);
    }
  }

  /** L'atacant: tria attack_melee_1..3 per torns. Torna el retard d'impacte. */
  attack(kind: 'melee' | 'ranged' | 'cast' | 'cast_long' = 'melee', weapon?: WeaponKind | 'mans' | null, spell?: string | null): number {
    this.lastAttackNew = false;
    let slot: Slot;
    if (kind === 'cast' || kind === 'cast_long') {
      // El dany d'un conjur arriba quan l'efecte ja ha fet el viatge: si acaba de llançar, no el
      // torna a fer i el cop de la víctima no s'espera.
      if (this.clock - this.castAt < 4) return 0;
      this.castAt = this.clock;
      this.castType = spell ?? null;
      // Un conjur no fa servir l'arma: es guarda (a la funda, si n'hi ha), tret que el subconjunt de l'arma
      // tingui el conjur (al joc, llavors es llança amb l'arma a la mà).
      const sub = this.subsetMap();
      if (!sub?.[kind === 'cast_long' ? 'cast_long' : 'cast_short']) this.drawn = false;
      slot = kind === 'cast_long' ? 'cast_long' : 'cast_short';
    } else if (kind === 'ranged') slot = 'attack_ranged';
    else slot = (['attack_melee_1', 'attack_melee_2', 'attack_melee_3'] as Slot[])[this.attackN % 3];
    const real = resolveSlot(slot, this.has);
    if (!real) return 0;
    // Dany clic a clic: l'atac que ja fa (fa menys d'ATTACK_MERGE_S) serveix; el cop nou arriba al seu impacte.
    if ((kind === 'melee' || kind === 'ranged') && this.clock - this.attackAt < ATTACK_MERGE_S) return Math.max(0, this.attackHitAt - this.clock);
    if (kind === 'melee') this.attackN++;
    this.lastAttackNew = true;
    // L'arma del cop (v6.68, com BG3): la que diu el DM es desenfunda i es queda a la mà fins a un atac que no
    // la fa servir (un conjur, un atac natural: «mans») o fins que s'acaba el combat. Sense arma dita: la que
    // ja portava o, si no, la pròpia de la criatura al joc.
    if (kind === 'melee' || kind === 'ranged') {
      if (weapon === 'mans') this.drawn = false;
      else if (weapon) this.setWeapon(weapon, true);
      else if (kind === 'ranged' && this.gameWeapons?.own?.distancia?.tipus && isWeaponKind(this.gameWeapons.own.distancia.tipus)
        && !(this.weapon && ['arc', 'ballesta', 'fona', 'javelina', 'daga'].includes(this.weapon.kind))) this.setWeapon(this.gameWeapons.own.distancia.tipus, true);
      else if (this.weapon) this.drawn = true;
      else this.setWeapon(this.ownWeaponKind(), true);
    }
    // Arrenca ara: un gest en curs (torn, victòria) s'interromp, perquè el cop de la víctima
    // arriba a l'impacte comptat des d'ara. Caigut o mort (posa fixa), a la cua.
    if (this.mixer && !this.current?.hold) {
      this.queue = this.queue.filter(q => !q.slot.startsWith('emote_'));
      this.crossTo(real, { oneShot: true });
    } else this.queue.push({ slot: real, t: 0 });
    const imp = this.impact(real);
    if (kind === 'melee' || kind === 'ranged') { this.attackAt = this.clock; this.attackHitAt = this.clock + imp; }
    return imp;
  }

  /** Gest puntual (torn, victòria, provocació, empenta) si el rig el té; si no, res. */
  cue(slot: Slot): boolean {
    if (!this.mixer || !this.has(slot)) return false;
    this.queue.push({ slot, t: 0 });
    return true;
  }

  /** Reprodueix un slot a mà (picker «Més animacions» i pàgina de /dev). */
  play(slot: Slot | string, loop = false): boolean {
    if (slot.startsWith('x:')) {
      if (!this.mixer || !this.inst) return false;
      const clip = this.inst.clips.get(slot);
      if (!clip) return false;
      const a = this.mixer.clipAction(clip);
      a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      a.clampWhenFinished = !loop;
      if (this.current) a.crossFadeFrom(this.current.action, FADE, false);
      a.play();
      this.current = { slot: 'idle', clip: clip.name, action: a, oneShot: !loop, hold: false };
      return true;
    }
    return this.crossTo(slot as Slot, { oneShot: !loop });
  }

  /** Posa un slot en un instant concret i congela (captures de /dev). */
  pose(slot: Slot, t: number): boolean {
    if (!this.crossTo(slot, { oneShot: true, fade: 0 })) return false;
    const a = this.current!.action;
    a.time = Math.min(t, a.getClip().duration);
    a.paused = true;
    this.mixer?.update(0);
    return true;
  }

  /**
   * Agafa una arma (v6.68). Amb armes del joc al catàleg es fa servir la del joc: la pròpia de la criatura si
   * és del mateix tipus (o si el DM no n'ha dit cap), si no la del tipus. El GLB del joc ja té l'origen al puny
   * i es penja tal qual de l'os d'`EquipmentTypes` (`Dummy_R_Hand`…). Sense arma del joc, o si l'esquelet no té
   * aquell os, la de geometria al puny trobat pels dits. Sense puny (criatures), res.
   *
   * `drawn`: a la mà (desenfundada) o a la funda. On es veu ho decideix `placeWeapon` a cada fotograma.
   */
  setWeapon(kind: WeaponKind | null, drawn = true): void {
    if (kind && this.weapon?.kind === kind) { this.drawn = drawn; return; }
    if (this.weapon) { this.weapon.obj.removeFromParent(); this.weapon = null; }
    if (this.shield) { this.shield.obj.removeFromParent(); this.shield = null; }
    const req = ++this.weaponReq;
    this.drawn = drawn;
    if (!kind || !this.inst) return;
    const gw = this.gameWeapons;
    // L'equip de la criatura al joc (arma, arma a distància) mana sobre l'arma genèrica del mateix tipus.
    const mine = gw?.own ? [gw.own, gw.own.distancia].filter((e): e is CatalogWeapon => !!e) : [];
    const own = mine.find(e => e.tipus === kind) ?? (gw?.own && !gw.own.tipus ? gw.own : null);
    const entry = own ?? gw?.byKind(kind) ?? null;
    const bone = entry ? this.boneNamed(entry.os) : null;
    if (entry && bone && gw) {
      // Lloc reservat mentre carrega (l'atac en curs no torna a demanar-la).
      const holder = new THREE.Group();
      holder.name = `arma:${entry.id}`;
      holder.visible = false;
      const sb = entry.enfundada ? this.boneNamed(entry.enfundada.os) : null;
      const sheath = sb && entry.enfundada?.matriu?.length === 16 ? { bone: sb, m: new THREE.Matrix4().fromArray(entry.enfundada.matriu) } : null;
      this.weapon = { kind, entry, obj: holder, hand: /_L_|Left|_L$/i.test(bone.name) ? 'esquerra' : 'dreta', handBone: bone, handM: new THREE.Matrix4(), sheath, loaded: false };
      gw.load(entry).then(obj => {
        if (req !== this.weaponReq || !this.weapon || this.weapon.obj !== holder) return;
        this.prepWeapon(obj);
        holder.add(obj);
        // Les unitats de l'arma són les del model (m): si l'os porta escala pròpia (esquelets exportats en cm), es compensa.
        if (this.inst) {
          this.inst.root.updateMatrixWorld(true);
          const rel = this.inst.root.matrixWorld.clone().invert().multiply(bone.matrixWorld);
          const sc = new THREE.Vector3().setFromMatrixScale(rel);
          if (sc.x > 1e-6 && Math.abs(sc.x - 1) > 0.02) this.weapon.handM.makeScale(1 / sc.x, 1 / sc.y, 1 / sc.z);
        }
        this.weapon.loaded = true;
        this.placeWeapon(true);
        // Escut de l'equip de la criatura (v6.74): va amb l'arma d'una mà, a l'altra mà.
        if (own && own === gw.own && own.escut && !own.duesMans) this.equipShield(own.escut, req);
      }).catch(() => {
        if (req !== this.weaponReq) return;
        console.warn(`[3D] ${this.key}: no s'ha pogut carregar l'arma ${entry.id}; la de geometria`);
        this.weapon = null;
        this.placeMadeWeapon(kind, req);
      });
      return;
    }
    if (entry && !bone) console.warn(`[3D] ${this.key}: l'esquelet no té l'os ${entry.os} (arma ${entry.id}); la de geometria`);
    this.placeMadeWeapon(kind, req);
  }

  /** Armes del joc del catàleg (v6.55): les posa l'escena en carregar el model. */
  gameWeapons: {
    byKind: (k: WeaponKind) => CatalogWeapon | undefined;
    own: CatalogWeapon | null;
    load: (w: CatalogWeapon) => Promise<THREE.Object3D>;
  } | null = null;
  private weaponReq = 0;
  /** L'arma és a la mà (desenfundada) i no a la funda. */
  private drawn = false;
  /** Pàgina de proves: l'arma a la mà sempre, sigui quina sigui l'animació. */
  private forceDrawn = false;

  /** L'arma pròpia de la criatura al joc (si en té): la fa servir quan el DM no en diu cap. */
  ownWeaponKind(): WeaponKind | null {
    const t = this.gameWeapons?.own?.tipus;
    return t && isWeaponKind(t) ? t : null;
  }

  private boneNamed(name: string | null | undefined): THREE.Object3D | null {
    if (!name || !this.inst) return null;
    const clean = THREE.PropertyBinding.sanitizeNodeName(name);   // com fa el GLTFLoader amb els noms
    let found: THREE.Object3D | null = null;
    this.inst.inner.traverse(o => { if (!found && (o.name === name || o.name === clean)) found = o; });
    return found;
  }

  /** Materials propis (l'opacitat d'invisible no ha de tocar les armes dels altres) amb l'entorn del model. */
  private prepWeapon(obj: THREE.Object3D): void {
    obj.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (sm.isMeshStandardMaterial && this.weaponEnv) { sm.envMap = this.weaponEnv; sm.envMapIntensity = WEAPON_ENV_INTENSITY; }
        if (this.opacity < 1) { mat.transparent = true; mat.depthWrite = false; mat.opacity = this.opacity; }
      }
    });
  }

  /** Arma de geometria al puny trobat pels dits (no té funda: guardada, no es veu). */
  private placeMadeWeapon(kind: WeaponKind, req: number): void {
    if (req !== this.weaponReq) return;
    const hand = handFor(kind);
    const g = this.grips[hand];
    if (!g) return;
    const obj = this.weaponFactory(kind);
    this.prepWeapon(obj);
    const holder = new THREE.Group();
    holder.name = `puny:${hand}`;
    holder.add(obj);
    holder.visible = false;
    this.weapon = { kind, entry: null, obj: holder, hand, handBone: g.bone, handM: g.local.clone(), sheath: null, loaded: true };
    this.placeWeapon(true);
  }

  /**
   * On es veu l'arma ara (v6.68, com BG3): a la mà si està desenfundada i l'animació actual és d'arma (amb
   * subconjunts del joc: un clip del subconjunt de l'arma; sense: les postures de combat i els atacs); si no, a
   * la funda (si el joc en dona una) o amagada. Morts i caiguts no la porten a la mà.
   */
  private placeWeapon(force = false): void {
    const w = this.weapon;
    if (!w || !w.loaded) return;
    const inHand = this.forceDrawn || (this.drawn && this.poseTakesWeapon());
    const sh = this.shield;
    if (sh) {
      const t = inHand ? { bone: sh.handBone, m: sh.handM } : sh.sheath;
      if (!t) sh.obj.visible = false;
      else {
        t.m.decompose(sh.obj.position, sh.obj.quaternion, sh.obj.scale);
        if (sh.obj.parent !== t.bone) t.bone.add(sh.obj);
        sh.obj.visible = true;
      }
    }
    const target = inHand ? { bone: w.handBone, m: w.handM } : w.sheath;
    const where = inHand ? 'mà' : target ? 'funda' : 'cap';
    if (!force && where === this.weaponWhere) return;
    this.weaponWhere = where;
    if (!target) { w.obj.visible = false; return; }
    target.m.decompose(w.obj.position, w.obj.quaternion, w.obj.scale);
    if (w.obj.parent !== target.bone) target.bone.add(w.obj);
    w.obj.visible = true;
  }
  private weaponWhere: 'mà' | 'funda' | 'cap' | '' = '';

  /** L'animació d'ara és d'arma a la mà (vegeu `placeWeapon`). */
  private poseTakesWeapon(): boolean {
    const c = this.current;
    if (!c || !this.snap) return false;
    if (this.snap.defeated || (this.snap.hp !== null && this.snap.hp <= 0)) return false;
    const sub = this.subsetMap();
    // Conjurs: al joc els genèrics es llancen amb l'arma a la mà si el subconjunt els té (no la guarden).
    if (sub && (c.slot === 'cast_short' || c.slot === 'cast_long') && sub[c.slot]) return true;
    if (sub && Object.values(sub).includes(c.clip)) return true;
    // Un slot que el subconjunt no té fa servir el clip de sempre (com el `FallBackSubSet` del joc): l'arma es
    // queda on diu la llista de postures d'arma, no a la funda (v6.83: el goblin guardava la cimitarra a mig atac).
    if (sub && sub[c.slot]) return false;
    return WEAPON_POSES.has(c.slot);
  }

  /**
   * Clips del subconjunt de l'arma que porta (del joc: `WeaponType` de cada mà, p. ex. `Slashing1H`, o
   * `Slashing1H+Shield1H` amb escut), o null si el rig o l'arma no en tenen.
   */
  private subsetMap(): Partial<Record<Slot, string>> | null {
    const sub = this.weapon?.entry?.subconjunt;
    if (!sub) return null;
    const subs = this.inst?.rig?.subconjunts;
    const withShield = this.shield ? subs?.[`${sub}+Shield1H`] : undefined;
    const m = withShield ?? subs?.[sub];
    return m && Object.keys(m).length ? m : null;
  }

  private shield: { obj: THREE.Object3D; handBone: THREE.Object3D; handM: THREE.Matrix4; sheath: { bone: THREE.Object3D; m: THREE.Matrix4 } | null } | null = null;

  private equipShield(e: CatalogWeapon, req: number): void {
    const gw = this.gameWeapons, bone = this.boneNamed(e.os);
    if (!gw || !bone) return;
    const sb = e.enfundada ? this.boneNamed(e.enfundada.os) : null;
    gw.load(e).then(obj => {
      if (req !== this.weaponReq) return;
      this.prepWeapon(obj);
      const holder = new THREE.Group();
      holder.name = `escut:${e.id}`;
      holder.add(obj);
      holder.visible = false;
      this.shield = { obj: holder, handBone: bone, handM: new THREE.Matrix4(),
        sheath: sb && e.enfundada?.matriu?.length === 16 ? { bone: sb, m: new THREE.Matrix4().fromArray(e.enfundada.matriu) } : null };
      this.placeWeapon(true);
    }).catch(() => { /* sense escut */ });
  }

  /** Arma a la mà sempre visible (pàgina de proves). */
  holdWeapon(kind: WeaponKind | null): void {
    this.forceDrawn = true;
    this.setWeapon(kind, true);
  }

  weaponKind(): WeaponKind | null { return this.weapon?.kind ?? null; }

  /** On és l'arma ara i amb quin clip (pàgina de proves, tests). */
  weaponState(): { kind: WeaponKind | null; drawn: boolean; where: string; clip: string | null } {
    return { kind: this.weapon?.kind ?? null, drawn: this.drawn, where: this.weapon ? this.weaponWhere || 'cap' : 'cap', clip: this.current?.clip ?? null };
  }

  /** Com s'han trobat els punys (diagnòstic de /dev). */
  gripInfo(): string {
    return (['dreta', 'esquerra'] as Hand[]).map(h => `${h}: ${this.grips[h] ? `${this.grips[h]!.bone.name} (${this.grips[h]!.how})` : 'cap'}`).join(' · ');
  }

  /** Posició de món del puny d'una mà; sense puny, davant del pit. */
  handWorld(hand: Hand = 'dreta', out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.grips[hand];
    if (g) {
      g.bone.updateWorldMatrix(true, false);
      return out.setFromMatrixPosition(new THREE.Matrix4().multiplyMatrices(g.bone.matrixWorld, g.local));
    }
    return this.chestWorld(out, 0.25);
  }

  /** Punt del cos a una fracció de l'alçada (0,6 = pit), una mica endavant. */
  chestWorld(out = new THREE.Vector3(), forward = 0, frac = 0.6): THREE.Vector3 {
    const h = (this.inst?.model.alcada || 1) * (this.inst?.root.scale.y || 1);
    out.set(Math.sin(this.heading) * forward * h, h * frac, Math.cos(this.heading) * forward * h);
    return out.add(this.root.getWorldPosition(new THREE.Vector3()));
  }

  /** Boca (alens): l'os del cap si en té; si no, al 85 % de l'alçada. */
  private headBone: THREE.Object3D | null | undefined;
  mouthWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.headBone === undefined) {
      let best: THREE.Object3D | null = null, bd = Infinity;
      this.inst?.inner.traverse(o => {
        if (!(o as THREE.Bone).isBone || !/head|jaw|mouth/i.test(o.name) || /fx|dummy|end|top/i.test(o.name)) return;
        let d = 0; for (let p = o.parent; p; p = p.parent) d++;
        if (d < bd) { best = o; bd = d; }
      });
      this.headBone = best;
    }
    if (this.headBone) {
      this.headBone.getWorldPosition(out);
      const h = (this.inst?.model.alcada || 1) * (this.inst?.root.scale.y || 1);
      return out.add(new THREE.Vector3(Math.sin(this.heading) * h * 0.12, 0, Math.cos(this.heading) * h * 0.12));
    }
    return this.chestWorld(out, 0.15, 0.85);
  }

  /** Cap on acabarà mirant (radians; 0 = +Z). */
  facingTarget(): number { return this.headingTarget; }

  /** Gira de cop, sense el gir suau. */
  setHeading(h: number): void { this.heading = this.headingTarget = h; this.root.rotation.y = h; }

  faceTowards(dx: number, dz: number): void {
    if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
    this.headingTarget = Math.atan2(dx, dz);
  }

  update(dt: number): void {
    this.clock += dt;
    // Gir suau cap a on camina.
    let d = this.headingTarget - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += d * Math.min(1, dt * 10);
    this.root.rotation.y = this.heading;

    if (!this.mixer) return;
    // S'acaba el combat: l'arma s'enfunda (com al joc). Un conjur acabat deixa de manar sobre el clip.
    const combat = !!this.snap?.combat;
    if (this.prevCombat && !combat) this.drawn = false;
    this.prevCombat = combat;
    if (this.castType && !(this.current?.oneShot && (this.current.slot === 'cast_short' || this.current.slot === 'cast_long')) && !this.queue.some(q => q.slot === 'cast_short' || q.slot === 'cast_long')) this.castType = null;
    this.placeWeapon();
    // Cua d'animacions puntuals.
    for (const p of this.queue) p.t -= dt;
    const ready = this.queue.findIndex(p => p.t <= 0);
    const busy = this.current?.oneShot && !this.current.hold && this.current.action.isRunning();
    if (ready >= 0 && !(busy && this.queue[ready].slot !== 'death')) {
      const p = this.queue.splice(ready, 1)[0];
      this.crossTo(p.slot, { oneShot: true, hold: p.hold });
    }
    const gs = this.gaitSpeeds();
    this.gait = gs ? pickGait(this.gait, this.speed, this.intent, gs) : this.speed > 0.05 ? 'walk' : 'idle';
    const cur = this.current;
    let base = this.snap ? baseSlot(this.snap, this.speed, this.gait) : 'idle';
    if (this.talking && (base === 'idle' || base === 'idle_combat') && this.has('talk')) base = 'talk';
    if (this.forceBase) base = this.forceBase;
    if (cur && cur.oneShot) {
      const done = !cur.action.isRunning();
      const rec = done && !cur.hold ? this.recoverClip(cur) : null;
      if (rec) this.playClip(rec, cur.slot);
      else if (done && !cur.hold) this.playBase();
      else if (done && cur.hold && cur.slot === 'knockdown' && base === 'prone_loop') this.crossTo('prone_loop', { oneShot: false });
      else if (cur.hold && base !== 'death' && base !== 'prone_loop' && this.queue.length === 0) this.playBase();
    } else if (cur) {
      const want = resolveSlot(base, this.has);
      // Mort: si la `death` és a la cua (espera l'impacte de l'atacant), no s'avança.
      if (base === 'death') { if (!this.queue.some(q => q.slot === 'death')) this.playBase(); }
      else if (want && (want !== cur.slot || this.clipName(want) !== cur.clip)) this.crossTo(base, { oneShot: false });
    } else {
      this.playBase(true);
    }
    // Velocitat del clip de locomoció.
    // El clip s'ajusta a la velocitat real amb la seva velocitat mesurada als peus, si és creïble.
    if (this.current && isLoco(this.current.slot)) {
      this.current.action.setEffectiveTimeScale(locomotionTimeScale(this.speed, this.clipSpeed(this.current.slot), TS_MIN, TS_MAX));
    }
    if (!this.frozen) this.mixer.update(dt);
    // roba simulada (v6.78): després de l'animació; congelat (pedra, captures amb t fix) s'assenta i no avança
    this.inst?.cloth?.update(this.frozen ? 0 : dt, this.clothNear && this.root.visible, this.root);
  }

  /** Estat de l'animació actual (banc de proves, `perf.ts`). */
  animInfo(): { clip: string; at: number; dur: number; ts: number; native: number } | null {
    const c = this.current;
    if (!c) return null;
    return {
      clip: c.slot, at: c.action.time, dur: c.action.getClip().duration, ts: c.action.getEffectiveTimeScale(),
      native: ((isLoco(c.slot) ? this.inst?.rig?.velocitats[c.slot] : 0) ?? 0) * this.scale,
    };
  }

  private probe: THREE.Object3D | null | undefined;
  private probeQ = new THREE.Quaternion();
  /**
   * Banc de proves: graus que ha girat des de l'últim fotograma un os de la pota (el primer amb
   * «leg»/«knee» al nom). Amb claus STEP, molts fotogrames giren 0° i d'altres a salts.
   */
  poseStepDeg(): number {
    if (this.probe === undefined) {
      let found: THREE.Object3D | null = null;
      this.inst?.inner.traverse(o => { if (!found && (o as THREE.Bone).isBone && /^(knee|ankle)_|^(l|r)_?(knee|calf)|knee$/i.test(o.name) && !/dummy|fx/i.test(o.name)) found = o; });
      this.probe = found;
      if (found) this.probeQ.copy((found as THREE.Object3D).quaternion);
      return 0;
    }
    if (!this.probe) return 0;
    const d = this.probeQ.angleTo(this.probe.quaternion) * 180 / Math.PI;
    this.probeQ.copy(this.probe.quaternion);
    return d;
  }

  /** Té un model amb animació que corre i es veu (cal pintar-lo a cada fotograma). */
  animating(): boolean {
    return !!this.mixer && !this.frozen && this.root.visible;
  }

  /** Velocitats natives de walk/run/sprint a l'escala del model (només les que té el rig). */
  private nativeGaits(): GaitSpeeds | null {
    const v = this.inst?.rig?.velocitats, k = this.scale;
    if (!v?.walk) return null;
    return { walk: v.walk * k, run: v.run && this.has('run') ? v.run * k : undefined, sprint: v.sprint && this.has('sprint') ? v.sprint * k : undefined };
  }

  /**
   * Velocitats de marxa (m/s): les del joc (`marxes` del model o del rig) i, on no n'hi ha, les del
   * motor (humà; `gameGaits`). Només les marxes que té el model. Sense model, null.
   */
  gaits(): Gaits | null {
    const inst = this.inst;
    if (!inst?.rig) return null;
    const g = gameGaits(inst.model.marxes ?? inst.rig.marxes);
    return { ...g, run: this.has('run') ? g.run : undefined, sprint: this.has('sprint') ? g.sprint : undefined };
  }

  /** Per triar la marxa: les velocitats de `gaits()`. */
  private gaitSpeeds(): GaitSpeeds | null { return this.gaits(); }

  /**
   * Velocitat a què el clip d'aquesta marxa va a ritme 1: la mesurada als peus si és creïble (els peus
   * no rellisquen); si no, cap (el clip al seu ritme).
   */
  private clipSpeed(slot: Slot): number | undefined {
    const c = credibleClipSpeeds(this.nativeGaits(), !!this.gaits()?.vola);
    return slot === 'sprint' ? c.sprint : slot === 'run' ? c.run : slot === 'walk' ? c.walk : undefined;
  }

  setOpacity(o: number): void {
    if (Math.abs(o - this.opacity) < 1e-3) return;
    this.opacity = o;
    this.root.traverse(obj => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh && !(obj as THREE.Sprite).isSprite) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat.userData.__op) mat.userData.__op = { transparent: mat.transparent, depthWrite: mat.depthWrite };
        mat.transparent = o < 1 ? true : mat.userData.__op.transparent;
        mat.depthWrite = o < 1 ? false : mat.userData.__op.depthWrite;
        mat.opacity = o;
        mat.needsUpdate = true;
      }
    });
  }

  private tintKey = '';
  /**
   * Tint dels estats (v6.69, `statusTint`): multiplica el color de cada material pel tint (verdós
   * enverinat, pedra, vermellós…); null el treu. Els materials són propis de cada clon (`loader.ts`).
   */
  setTint(rgb: readonly [number, number, number] | null): void {
    const key = rgb ? rgb.map(v => v.toFixed(2)).join(',') : '';
    if (key === this.tintKey || !this.inst) return;
    this.tintKey = key;
    // Només el model (amb l'arma, que penja dels seus ossos): ni els halos de terra ni el cartell.
    this.inst.root.traverse(obj => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const col = (mat as THREE.MeshStandardMaterial).color;
        if (!col) continue;
        if (!mat.userData.__col) mat.userData.__col = col.clone();
        col.copy(mat.userData.__col as THREE.Color);
        if (rgb) col.multiply(new THREE.Color(rgb[0], rgb[1], rgb[2]));
      }
    });
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.inst?.cloth?.dispose();
    this.mini?.dispose();
    this.root.removeFromParent();
  }
}
