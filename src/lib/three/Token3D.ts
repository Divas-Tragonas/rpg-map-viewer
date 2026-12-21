/**
 * Mode 3D: un token al món 3D. Té el model (o un disc-billboard si no n'hi ha) i un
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
import { ATTACK_MERGE_S, baseSlot, diffEvents, locomotionTimeScale, mergeQueued, pickGait, resolveSlot, type Gait, type GaitSpeeds, type OneShot, type TokenSnap } from './events';

/** Marges del timeScale de walk/run (fora d'aquí els peus rellisquen massa a la vista). */
export const TS_MIN = 0.3;
export const TS_MAX = 1.7;
/** Velocitat de creuer: la marxa més ràpida a aquest timeScale (per sota de TS_MAX, marge per atrapar). */
export const TS_CRUISE = 1.5;

const FADE = 0.2;
/** L'acer necessita més entorn que la pell o la roba per no quedar negre (els models en fan servir 0,15). */
const WEAPON_ENV_INTENSITY = 0.6;
const FADE_FAST = 0.1;

interface Pending extends OneShot { t: number }

const isLoco = (s: Slot): boolean => s === 'walk' || s === 'run' || s === 'sprint';

export class Token3D {
  readonly key: string;
  readonly root = new THREE.Group();
  inst: ModelInstance | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: { slot: Slot; action: THREE.AnimationAction; oneShot: boolean; hold: boolean } | null = null;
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
  billboard: THREE.Sprite | null = null;
  opacity = 1;
  frozen = false;
  /** Puny de cada mà (v6.45), calculat a la posa de repòs en carregar el model; null = no en té. */
  private grips: Partial<Record<Hand, Grip | null>> = {};
  /** Arma que porta (la de l'últim atac) i fins quan es veu fora de combat (rellotge propi). */
  private weapon: { kind: WeaponKind; obj: THREE.Object3D; hand: Hand } | null = null;
  private weaponUntil = 0;
  /** L'últim `attack()` ha començat una animació nova (i no ha aprofitat la d'abans). */
  lastAttackNew = false;
  /** Fàbrica d'armes (el catàleg pot donar un GLB del joc; si no, la geometria de `weapons.ts`). */
  weaponFactory: (kind: WeaponKind) => THREE.Object3D = makeWeapon;
  /** Entorn per als reflexos del metall de l'arma (el posa l'escena). */
  weaponEnv: THREE.Texture | null = null;

  constructor(key: string) {
    this.key = key;
    this.root.name = `tok:${key}`;
  }

  attach(inst: ModelInstance): void {
    if (this.billboard) { this.billboard.removeFromParent(); this.billboard = null; }
    this.inst = inst;
    this.root.add(inst.root);
    // Punys a la posa de repòs (abans que el mixer mogui res): després l'arma segueix l'os sola.
    this.grips = {};
    for (const h of ['dreta', 'esquerra'] as Hand[]) {
      try { this.grips[h] = findGrip(inst.root, h, inst.model.alcada || 1.8); } catch { this.grips[h] = null; }
    }
    if (this.weapon) { const w = this.weapon; this.weapon = null; this.setWeapon(w.kind); }
    this.mixer = new THREE.AnimationMixer(inst.inner);
    this.actions.clear();
    this.current = null;
    this.playBase(true);
  }

  setBillboard(sprite: THREE.Sprite): void {
    if (this.billboard) this.billboard.removeFromParent();
    this.billboard = sprite;
    this.root.add(sprite);
  }

  /** Fa alguna animació puntual (atac, cop, caiguda) o en té de pendents. */
  isBusy(): boolean {
    return this.queue.length > 0 || (!!this.current?.oneShot && !this.current.hold && this.current.action.isRunning());
  }

  has = (s: Slot): boolean => {
    const r = this.inst?.rig;
    const clip = r?.slots[s];
    return !!clip && !!this.inst?.clips.get(clip);
  };

  private action(slot: Slot): THREE.AnimationAction | null {
    if (!this.mixer || !this.inst?.rig) return null;
    const name = this.inst.rig.slots[slot];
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
    const name = this.inst?.rig?.slots[s];
    const clip = name ? this.inst?.clips.get(name) : undefined;
    return clip?.duration ?? 0;
  }

  /** Moment de l'impacte (s) d'un atac: del catàleg, o el 45 % de la durada. */
  impact(slot: Slot): number {
    const s = resolveSlot(slot, this.has);
    if (!s) return 0;
    return this.inst?.rig?.impacte[s] ?? this.duration(s) * 0.45;
  }

  private crossTo(slot: Slot, opts: { oneShot: boolean; hold?: boolean; fade?: number }): boolean {
    const real = resolveSlot(slot, this.has);
    if (!real) return false;
    const a = this.action(real);
    if (!a) return false;
    if (this.current && this.current.action === a && !opts.oneShot) return true;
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
    this.current = { slot: real, action: a, oneShot: opts.oneShot, hold: !!opts.hold };
    this.curAt = this.clock;
    return true;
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
  attack(kind: 'melee' | 'ranged' | 'cast' | 'cast_long' = 'melee', weapon?: WeaponKind | null): number {
    this.lastAttackNew = false;
    let slot: Slot;
    if (kind === 'cast' || kind === 'cast_long') {
      // El dany d'un conjur arriba quan l'efecte ja ha fet el viatge: si acaba de llançar, no el
      // torna a fer i el cop de la víctima no s'espera.
      if (this.clock - this.castAt < 4) return 0;
      this.castAt = this.clock;
      slot = kind === 'cast_long' ? 'cast_long' : 'cast_short';
    } else if (kind === 'ranged') slot = 'attack_ranged';
    else slot = (['attack_melee_1', 'attack_melee_2', 'attack_melee_3'] as Slot[])[this.attackN % 3];
    const real = resolveSlot(slot, this.has);
    if (!real) return 0;
    // Dany clic a clic: l'atac que ja fa (fa menys d'ATTACK_MERGE_S) serveix; el cop nou arriba al seu impacte.
    if ((kind === 'melee' || kind === 'ranged') && this.clock - this.attackAt < ATTACK_MERGE_S) return Math.max(0, this.attackHitAt - this.clock);
    if (kind === 'melee') this.attackN++;
    this.lastAttackNew = true;
    // L'arma del cop (si el DM l'ha dit; si no, la que ja portava). Els conjurs, amb les mans buides
    // si l'arma és de dues mans o a distància.
    if (weapon) this.setWeapon(weapon);
    else if (!this.weapon && kind !== 'cast' && kind !== 'cast_long') this.setWeapon(this.ownWeaponKind());
    if (this.weapon) this.weaponUntil = this.clock + this.duration(real) + 1.5;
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
      this.current = { slot: 'idle', action: a, oneShot: !loop, hold: false };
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
   * Posa l'arma a la mà (la treu amb null). Amb armes del joc al catàleg (v6.55) es fa servir la del joc:
   * la pròpia de la criatura si és del mateix tipus (o si el DM no n'ha dit cap), si no la del tipus. El
   * GLB del joc ja té l'origen al puny i es penja tal qual de l'os d'`EquipmentTypes` (`Dummy_R_Hand`…).
   * Sense arma del joc, o si l'esquelet no té aquell os, la de geometria al puny trobat pels dits.
   * Sense puny (criatures), res.
   */
  setWeapon(kind: WeaponKind | null): void {
    if (this.weapon?.kind === kind && kind) return;
    if (this.weapon) { this.weapon.obj.removeFromParent(); this.weapon = null; }
    const req = ++this.weaponReq;
    if (!kind || !this.inst) return;
    const gw = this.gameWeapons;
    const own = gw?.own && (gw.own.tipus === kind || !gw.own.tipus) ? gw.own : null;
    const entry = own ?? gw?.byKind(kind) ?? null;
    const bone = entry ? this.boneNamed(entry.os) : null;
    if (entry && bone && gw) {
      // Lloc reservat mentre carrega (l'atac en curs no torna a demanar-la).
      const holder = new THREE.Group();
      holder.name = `arma:${entry.id}`;
      holder.visible = false;
      this.weapon = { kind, obj: holder, hand: /_L_|Left|_L$/i.test(bone.name) ? 'esquerra' : 'dreta' };
      gw.load(entry).then(obj => {
        if (req !== this.weaponReq || !this.weapon || this.weapon.obj !== holder) return;
        this.prepWeapon(obj);
        holder.add(obj);
        // Les unitats de l'arma són les del model (m): si l'os porta escala pròpia (esquelets exportats en cm), es compensa.
        if (this.inst) {
          this.inst.root.updateMatrixWorld(true);
          const rel = this.inst.root.matrixWorld.clone().invert().multiply(bone.matrixWorld);
          const sc = new THREE.Vector3().setFromMatrixScale(rel);
          if (sc.x > 1e-6 && Math.abs(sc.x - 1) > 0.02) holder.scale.set(1 / sc.x, 1 / sc.y, 1 / sc.z);
        }
        bone.add(holder);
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

  /** Arma de geometria al puny trobat pels dits. */
  private placeMadeWeapon(kind: WeaponKind, req: number): void {
    if (req !== this.weaponReq) return;
    const hand = handFor(kind);
    const g = this.grips[hand];
    if (!g) return;
    const obj = this.weaponFactory(kind);
    this.prepWeapon(obj);
    const holder = new THREE.Group();
    holder.name = `puny:${hand}`;
    g.local.decompose(holder.position, holder.quaternion, holder.scale);
    holder.add(obj);
    g.bone.add(holder);
    holder.visible = false;
    this.weapon = { kind, obj: holder, hand };
  }

  /** Arma a la mà sempre visible (pàgina de proves). */
  holdWeapon(kind: WeaponKind | null): void {
    this.setWeapon(kind);
    this.weaponUntil = Infinity;
  }

  weaponKind(): WeaponKind | null { return this.weapon?.kind ?? null; }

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
    // L'arma es veu en combat (desenfundada, com al joc) i mentre dura un atac i una estona després.
    if (this.weapon) {
      const dead = !!this.snap && (this.snap.defeated || (this.snap.hp !== null && this.snap.hp <= 0));
      this.weapon.obj.visible = !dead && (!!this.snap?.combat || this.clock < this.weaponUntil);
    }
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
    if (cur && cur.oneShot) {
      const done = !cur.action.isRunning();
      if (done && !cur.hold) this.playBase();
      else if (done && cur.hold && cur.slot === 'knockdown' && base === 'prone_loop') this.crossTo('prone_loop', { oneShot: false });
      else if (cur.hold && base !== 'death' && base !== 'prone_loop' && this.queue.length === 0) this.playBase();
    } else if (cur) {
      const want = resolveSlot(base, this.has);
      // Mort: si la `death` és a la cua (espera l'impacte de l'atacant), no s'avança.
      if (base === 'death') { if (!this.queue.some(q => q.slot === 'death')) this.playBase(); }
      else if (want && want !== cur.slot) this.crossTo(base, { oneShot: false });
    } else {
      this.playBase(true);
    }
    // Velocitat del clip de locomoció.
    if (this.current && isLoco(this.current.slot)) {
      const native = this.inst?.rig?.velocitats[this.current.slot];
      this.current.action.setEffectiveTimeScale(locomotionTimeScale(this.speed, native ? native * this.scale : undefined, TS_MIN, TS_MAX));
    }
    if (!this.frozen) this.mixer.update(dt);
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
  private gaitSpeeds(): GaitSpeeds | null {
    const v = this.inst?.rig?.velocitats, k = this.scale;
    if (!v?.walk) return null;
    return { walk: v.walk * k, run: v.run && this.has('run') ? v.run * k : undefined, sprint: v.sprint && this.has('sprint') ? v.sprint * k : undefined };
  }

  /** Velocitat de creuer (m/s): la marxa més ràpida que té, a TS_CRUISE. Sense model, 4 m/s. */
  maxSpeed(): number {
    const g = this.gaitSpeeds();
    const top = g ? (g.sprint ?? g.run ?? g.walk) : 0;
    return top ? top * TS_CRUISE : 4;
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

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
  }
}
