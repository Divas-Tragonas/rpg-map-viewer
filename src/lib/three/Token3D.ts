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
import { baseSlot, diffEvents, locomotionTimeScale, resolveSlot, type OneShot, type TokenSnap } from './events';

const FADE = 0.2;
const FADE_FAST = 0.1;

interface Pending extends OneShot { t: number }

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
  speed = 0;           // m/s, la calcula Scene3D a partir del moviment al mapa
  heading = 0;         // radians (0 = mirant cap a +Z)
  private headingTarget = 0;
  billboard: THREE.Sprite | null = null;
  opacity = 1;
  frozen = false;

  constructor(key: string) {
    this.key = key;
    this.root.name = `tok:${key}`;
  }

  attach(inst: ModelInstance): void {
    if (this.billboard) { this.billboard.removeFromParent(); this.billboard = null; }
    this.inst = inst;
    this.root.add(inst.root);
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
    a.reset();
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
    return true;
  }

  private playBase(instant = false): void {
    if (!this.snap) this.snap = { hp: null, hpMax: null, defeated: false, conditions: [], combat: false };
    const s = baseSlot(this.snap, this.speed);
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
    for (const ev of diffEvents(prev, next, hitDelay)) this.queue.push({ ...ev, t: ev.delay ?? 0 });
  }

  /** L'atacant: tria attack_melee_1..3 per torns. Torna el retard d'impacte. */
  attack(kind: 'melee' | 'ranged' | 'cast' = 'melee'): number {
    let slot: Slot;
    if (kind === 'cast') slot = 'cast_short';
    else if (kind === 'ranged') slot = 'attack_ranged';
    else { slot = (['attack_melee_1', 'attack_melee_2', 'attack_melee_3'] as Slot[])[this.attackN % 3]; this.attackN++; }
    const real = resolveSlot(slot, this.has);
    if (!real) return 0;
    this.queue.push({ slot: real, t: 0 });
    return this.impact(real);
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

  faceTowards(dx: number, dz: number): void {
    if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
    this.headingTarget = Math.atan2(dx, dz);
  }

  update(dt: number): void {
    // Gir suau cap a on camina.
    let d = this.headingTarget - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += d * Math.min(1, dt * 10);
    this.root.rotation.y = this.heading;

    if (!this.mixer) return;
    // Cua d'animacions puntuals.
    for (const p of this.queue) p.t -= dt;
    const ready = this.queue.findIndex(p => p.t <= 0);
    const busy = this.current?.oneShot && !this.current.hold && this.current.action.isRunning();
    if (ready >= 0 && !(busy && this.queue[ready].slot !== 'death')) {
      const p = this.queue.splice(ready, 1)[0];
      this.crossTo(p.slot, { oneShot: true, hold: p.hold });
    }
    const cur = this.current;
    const base = this.snap ? baseSlot(this.snap, this.speed) : 'idle';
    if (cur && cur.oneShot) {
      const done = !cur.action.isRunning();
      if (done && !cur.hold) this.playBase();
      else if (done && cur.hold && cur.slot === 'knockdown' && base === 'prone_loop') this.crossTo('prone_loop', { oneShot: false });
      else if (cur.hold && base !== 'death' && base !== 'prone_loop' && this.queue.length === 0) this.playBase();
    } else if (cur) {
      const want = resolveSlot(base, this.has);
      if (base === 'death') this.playBase();
      else if (want && want !== cur.slot) this.crossTo(base, { oneShot: false });
    } else {
      this.playBase(true);
    }
    // Velocitat del clip de locomoció.
    if (this.current && (this.current.slot === 'walk' || this.current.slot === 'run')) {
      const native = this.inst?.rig?.velocitats[this.current.slot];
      this.current.action.setEffectiveTimeScale(locomotionTimeScale(this.speed, native));
    }
    if (!this.frozen) this.mixer.update(dt);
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
