/**
 * Mode 3D (v6.45): efectes dels atacs i de les màgies a l'escena (llum a la mà, projectils, raigs,
 * esclats, aures, alens i fletxes). Tot és additiu i sense ombres, amb una sola textura radial
 * feta amb un canvas: cap fitxer extern. Cada efecte viu uns segons i s'esborra sol.
 *
 * Els punts que segueixen el model (la mà mentre es mou l'animació) es passen com a funció
 * (`() => Vector3` en coordenades de món), de manera que l'efecte els torna a llegir a cada fotograma.
 */
import * as THREE from 'three';
import type { SpellLook } from './attackFx';
import { assetUrl, type CatalogFx, type CatalogFxPart } from './catalog';
import { GamePieces, hasPieces } from './gameFx';
import { playGameSpell, playGameSurface, gameSpellReady, type SpellAnchors, type SurfaceArea } from './bg3fx/spell';

/** Una màgia amb les parts del joc (`catalog.vfx`, v6.68): on n'hi ha, mana la textura i el color del joc. */
export type GameLook = SpellLook & { game?: CatalogFx | null };

const gameTexCache = new Map<string, THREE.Texture>();
function gameTex(rel: string): THREE.Texture {
  let t = gameTexCache.get(rel);
  if (!t) {
    t = new THREE.TextureLoader().load(assetUrl(rel));
    t.colorSpace = THREE.SRGBColorSpace;
    gameTexCache.set(rel, t);
  }
  return t;
}

/**
 * Sprite del nucli d'un efecte: la textura del joc (flipbook `cols × rows` a `fps`) si la part en porta; si no,
 * la lluentor radial amb el color de sempre. `tickFlip` en passa el fotograma.
 */
function coreMat(part: CatalogFxPart | undefined, fallback: string, opacity = 1): THREE.SpriteMaterial {
  if (!part?.tex) return spriteMat(part?.color ?? fallback, opacity);
  const tex = gameTex(part.tex).clone();
  const cols = Math.max(1, part.cols ?? 1), rows = Math.max(1, part.rows ?? 1);
  tex.repeat.set(1 / cols, 1 / rows);
  tex.offset.set(0, 1 - 1 / rows);
  tex.needsUpdate = true;
  const m = new THREE.SpriteMaterial({ map: tex, color: part.color ?? '#ffffff', transparent: true, opacity, depthWrite: false,
    blending: part.additiu === false ? THREE.NormalBlending : THREE.AdditiveBlending, toneMapped: false });
  m.userData.flip = { cols, rows, fps: part.fps ?? 24 };
  return m;
}
function tickFlip(m: THREE.SpriteMaterial, t: number): void {
  const f = m.userData.flip as { cols: number; rows: number; fps: number } | undefined;
  if (!f || !m.map) return;
  const n = f.cols * f.rows;
  const i = Math.floor(t * f.fps) % n;
  m.map.offset.set((i % f.cols) / f.cols, 1 - (Math.floor(i / f.cols) + 1) / f.rows);
}
function disposeMat(m: THREE.Material): void {
  const sm = m as THREE.SpriteMaterial;
  if (sm.userData.flip && sm.map) sm.map.dispose();
  m.dispose();
}
/** Mida del joc (m) per a una part, o la de sempre. */
const partSize = (part: CatalogFxPart | undefined, def: number) => (part?.mida && part.mida > 0 ? part.mida : def);

export type Anchor = () => THREE.Vector3 | null;

let glowTex: THREE.Texture | null = null;
function glow(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

function spriteMat(color: THREE.ColorRepresentation, opacity = 1): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({ map: glow(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
}

interface Fx {
  /** Avança; false = s'ha acabat (s'esborra). */
  update(dt: number): boolean;
  /** S'està quiet (un toll que es queda a terra): no demana el ritme ple. */
  readonly calm?: boolean;
  dispose(): void;
}

/** Núvol de partícules additives (un sol `Points`). */
class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private n = 0;
  private base: THREE.Color[];
  constructor(cap: number, colors: THREE.ColorRepresentation[], size: number, private drag = 1.5, private grav = 0) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.base = colors.map(c => new THREE.Color(c));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({ map: glow(), size, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  emit(at: THREE.Vector3, vel: THREE.Vector3, life: number): void {
    const cap = this.life.length;
    let i = this.n < cap ? this.n++ : -1;
    if (i < 0) { // ple: reaprofita la que li queda menys
      let m = Infinity;
      for (let k = 0; k < cap; k++) if (this.life[k] < m) { m = this.life[k]; i = k; }
    }
    this.pos.set([at.x, at.y, at.z], i * 3);
    this.vel.set([vel.x, vel.y, vel.z], i * 3);
    this.life[i] = this.max[i] = life;
  }
  /** Torna el nombre de partícules vives. */
  update(dt: number): number {
    let alive = 0;
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col.set([0, 0, 0], i * 3); continue; }
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k + this.grav * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]);
      const c = this.base[i % this.base.length];
      // S'apaga (additiu: menys color = més transparent).
      const a = f < 0.7 ? f / 0.7 : 1;
      this.col[j] = c.r * a; this.col[j + 1] = c.g * a; this.col[j + 2] = c.b * a;
      alive++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    return alive;
  }
  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

const tmp = new THREE.Vector3();
const rnd = (a: number) => (Math.random() * 2 - 1) * a;
const randDir = (v: THREE.Vector3, a: number) => v.set(rnd(a), rnd(a), rnd(a));

/** Llum a la mà mentre es prepara la màgia: un nucli que batega i espurnes que en surten. */
class HandGlow implements Fx {
  private t = 0;
  private core: THREE.Sprite;
  private halo: THREE.Sprite;
  private sparks: Particles;
  constructor(private scene: THREE.Object3D, private at: Anchor, private look: GameLook, private dur: number, private k: number) {
    const part = look.game?.preparar;
    const color = part?.color ?? look.color;
    this.halo = new THREE.Sprite(spriteMat(color, 0.9));
    this.core = new THREE.Sprite(coreMat(part, look.core, 1));
    this.sparks = new Particles(60, [color, look.core], 0.07 * k, 2.2, 0.4);
    scene.add(this.halo, this.core, this.sparks.points);
  }
  update(dt: number): boolean {
    this.t += dt;
    const p = this.at();
    const live = this.t < this.dur;
    const env = Math.min(1, this.t / 0.15) * (live ? 1 : 0);
    const fade = live ? env : Math.max(0, 1 - (this.t - this.dur) / 0.25);
    if (p) {
      const pulse = 1 + 0.18 * Math.sin(this.t * 22);
      const s = partSize(this.look.game?.preparar, 0.34 * this.look.size) * this.k * pulse * Math.max(0.05, fade);
      tickFlip(this.core.material as THREE.SpriteMaterial, this.t);
      this.halo.position.copy(p); this.core.position.copy(p);
      this.halo.scale.setScalar(s * 2.6);
      this.core.scale.setScalar(s);
      (this.halo.material as THREE.SpriteMaterial).opacity = 0.75 * fade;
      (this.core.material as THREE.SpriteMaterial).opacity = fade;
      if (live) for (let i = 0; i < 3; i++) this.sparks.emit(p, randDir(tmp, 0.9 * this.k), 0.35 + Math.random() * 0.3);
    }
    const n = this.sparks.update(dt);
    return live || fade > 0.01 || n > 0;
  }
  dispose(): void {
    this.halo.removeFromParent(); this.core.removeFromParent();
    (this.halo.material as THREE.Material).dispose(); disposeMat(this.core.material as THREE.Material);
    this.sparks.dispose();
  }
}

/** Esclat on arriba un projectil o un raig. */
class Burst implements Fx {
  private t = 0;
  private flash: THREE.Sprite;
  private parts: Particles;
  private life: number;
  constructor(scene: THREE.Object3D, private at: THREE.Vector3, private look: GameLook, private k: number, big = 1) {
    const part = look.game?.impacte;
    const color = part?.color ?? look.color;
    this.flash = new THREE.Sprite(coreMat(part, look.core, 1));
    this.flash.position.copy(at);
    this.life = part?.durada && part.durada > 0 ? part.durada : 0.35;
    this.parts = new Particles(80, [color, look.core, color], 0.09 * k * big, 3, -1.5);
    for (let i = 0; i < 50 * Math.min(2, big); i++) this.parts.emit(at, randDir(tmp, 3 * k * big), 0.3 + Math.random() * 0.45);
    scene.add(this.flash, this.parts.points);
  }
  update(dt: number): boolean {
    this.t += dt;
    const f = Math.max(0, 1 - this.t / this.life);
    tickFlip(this.flash.material as THREE.SpriteMaterial, this.t);
    const game = this.look.game?.impacte?.mida;
    this.flash.scale.setScalar((game ? game * Math.min(1, 0.4 + this.t / this.life) : (0.4 + this.t * 2.5) * this.look.size) * this.k);
    (this.flash.material as THREE.SpriteMaterial).opacity = f;
    const n = this.parts.update(dt);
    return f > 0 || n > 0;
  }
  dispose(): void {
    this.flash.removeFromParent(); disposeMat(this.flash.material as THREE.Material); this.parts.dispose();
  }
}

/** Flaix de la mà en llançar (v6.77): la part `llancar` de l'efecte del joc (el seu `CastEffect`), al cap de `delay` s. */
class CastFlash implements Fx {
  private t: number;
  private flash: THREE.Sprite;
  private life: number;
  constructor(scene: THREE.Object3D, private at: Anchor, private part: CatalogFxPart, private look: GameLook, private k: number, delay: number) {
    this.t = -delay;
    this.flash = new THREE.Sprite(coreMat(part, look.core, 1));
    this.flash.visible = false;
    this.life = part.durada && part.durada > 0 ? Math.min(part.durada, 1.2) : 0.3;
    scene.add(this.flash);
  }
  update(dt: number): boolean {
    this.t += dt;
    if (this.t < 0) return true;
    const p = this.at();
    if (p) this.flash.position.copy(p);
    this.flash.visible = !!p;
    const f = Math.max(0, 1 - this.t / this.life);
    tickFlip(this.flash.material as THREE.SpriteMaterial, this.t);
    this.flash.scale.setScalar(partSize(this.part, 0.45 * this.look.size) * this.k * Math.min(1, 0.5 + this.t / this.life));
    (this.flash.material as THREE.SpriteMaterial).opacity = f;
    return f > 0;
  }
  dispose(): void { this.flash.removeFromParent(); disposeMat(this.flash.material as THREE.Material); }
}

/** Projectil màgic: vola de la mà al destí amb una mica de corba i una cua d'espurnes. */
class Bolt implements Fx {
  private t = 0;
  private core: THREE.Sprite;
  private halo: THREE.Sprite;
  private trail: Particles;
  private done = false;
  private from = new THREE.Vector3();
  private bend: THREE.Vector3;
  private gp: GamePieces | null = null;
  private flying: THREE.Vector3 | null = null;
  private dirv = new THREE.Vector3(0, 0, 1);
  constructor(private scene: THREE.Object3D, private src: Anchor, private to: Anchor, private look: GameLook, private dur: number,
    private delay: number, private k: number, private onHit: (p: THREE.Vector3) => void, seed: number) {
    const part = look.game?.projectil;
    const color = part?.color ?? look.color;
    this.core = new THREE.Sprite(coreMat(part, look.core, 1));
    this.halo = new THREE.Sprite(spriteMat(color, 0.85));
    this.core.visible = this.halo.visible = false;
    this.trail = new Particles(120, [color, look.core], 0.08 * k * look.size, 2.5, 0);
    // Peces del joc (v6.89): les partícules del projectil neixen on és ara i en queda l'estela sola.
    if (hasPieces(part)) {
      this.gp = new GamePieces(scene, part.peces, k, { at: () => this.flying, dir: () => this.dirv });
    }
    // Corba: els projectils de la mateixa salva surten en ventall.
    this.bend = new THREE.Vector3(Math.sin(seed * 2.1) * 0.6, 0.35 + 0.25 * Math.cos(seed * 1.7), Math.cos(seed * 2.1) * 0.6).multiplyScalar(k);
    scene.add(this.core, this.halo, this.trail.points);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = (this.t - this.delay) / this.dur;
    if (u >= 0 && !this.done) {
      if (!this.core.visible) { const s = this.src(); if (s) this.from.copy(s); this.core.visible = this.halo.visible = true; }
      const to = this.to();
      if (!to) { this.done = true; }
      else {
        const e = Math.min(1, u);
        const p = tmp.copy(this.from).lerp(to, e).addScaledVector(this.bend, Math.sin(Math.PI * e) * 0.5);
        if (this.flying) this.dirv.subVectors(p, this.flying).normalize().negate();
        this.flying = (this.flying ?? new THREE.Vector3()).copy(p);
        this.core.position.copy(p); this.halo.position.copy(p);
        const s = partSize(this.look.game?.projectil, 0.24 * this.look.size) * this.k;
        tickFlip(this.core.material as THREE.SpriteMaterial, this.t);
        this.core.scale.setScalar(s); this.halo.scale.setScalar(s * 2.8);
        if (!this.gp) for (let i = 0; i < 4; i++) this.trail.emit(p, randDir(new THREE.Vector3(), 0.25 * this.k), 0.25 + Math.random() * 0.25);
        if (u >= 1) { this.done = true; this.onHit(to.clone()); }
      }
      if (this.done) { this.core.visible = this.halo.visible = false; this.flying = null; }
      if (this.gp) this.core.visible = this.halo.visible = false;
    }
    const n = this.trail.update(dt);
    const g = this.gp && u >= 0 ? this.gp.update(dt) : !!this.gp;
    return !this.done || n > 0 || g;
  }
  dispose(): void {
    this.core.removeFromParent(); this.halo.removeFromParent();
    disposeMat(this.core.material as THREE.Material); (this.halo.material as THREE.Material).dispose();
    this.trail.dispose(); this.gp?.dispose();
  }
}

/** Raig: una barra de llum que va de la mà al destí, s'hi queda un moment i s'apaga. */
class Ray implements Fx {
  private t = 0;
  private beam: THREE.Mesh;
  private inner: THREE.Mesh;
  private hit = false;
  private gp: GamePieces | null = null;
  private axis = new THREE.Vector3(0, 0, 1);
  private static geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  constructor(private scene: THREE.Object3D, private src: Anchor, private to: Anchor, private look: GameLook, private delay: number,
    private k: number, private onHit: (p: THREE.Vector3) => void) {
    const part = look.game?.raig;
    const mk = (c: string, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const outer = mk(part?.color ?? look.color, 0.55);
    // Textura del raig del joc: s'enrotlla al cilindre.
    if (part?.tex) { outer.map = gameTex(part.tex); outer.color.set(part.color && part.color.toLowerCase() !== '#ffffff' ? part.color : look.color); }
    // Peces del joc (v6.89): les partícules del raig neixen al llarg del segment; el tub texturat no hi va.
    if (hasPieces(part)) {
      outer.visible = false;
      this.gp = new GamePieces(scene, part.peces, k, {
        at: () => (this.beam.visible ? this.to() : null), dir: () => this.axis,
        line: () => { const a = this.src(), b = this.to(); return this.beam.visible && a && b ? [a, b] : null; },
      });
    }
    this.beam = new THREE.Mesh(Ray.geo, outer);
    this.inner = new THREE.Mesh(Ray.geo, mk(look.core, 0.9));
    this.beam.visible = this.inner.visible = false;
    this.beam.renderOrder = this.inner.renderOrder = 5;
    scene.add(this.beam, this.inner);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = this.t - this.delay;
    if (u < 0) return true;
    const a = this.src(), b = this.to();
    if (!a || !b) return false;
    const L = a.distanceTo(b);
    this.axis.subVectors(b, a).normalize();
    const grow = Math.min(1, u / 0.12);
    const f = u < 0.45 ? 1 : Math.max(0, 1 - (u - 0.45) / 0.3);
    for (const [m, r] of [[this.beam, 0.07], [this.inner, 0.025]] as const) {
      m.visible = f > 0;
      m.position.copy(a);
      m.lookAt(b);
      // La «mida» del joc d'un raig de textura (Tileable_Beams…) és l'escala de la textura, no l'amplada: un raig
      // d'1 m era un tub blanc (captures v6.90). Com a molt 0,15 m.
      const gm0 = this.look.game?.raig?.mida;
      const gm = gm0 ? Math.min(gm0, 0.15) : gm0;
      const w = (gm ? gm * (r / 0.07) : r * this.look.size) * this.k * (1 + 0.25 * Math.sin(u * 60));
      m.scale.set(w, w, L * grow);
      (m.material as THREE.MeshBasicMaterial).opacity = (m === this.beam ? 0.55 : 0.9) * f;
    }
    if (grow >= 1 && !this.hit) { this.hit = true; this.onHit(b.clone()); }
    const g = this.gp ? this.gp.update(dt) : false;
    return f > 0 || g;
  }
  dispose(): void {
    for (const m of [this.beam, this.inner]) { m.removeFromParent(); (m.material as THREE.Material).dispose(); }
    this.gp?.dispose();
  }
}

/** Aura: anell al terra que s'eixampla i espurnes que pugen al voltant del que la llança. */
class Aura implements Fx {
  private t = 0;
  private ring: THREE.Mesh;
  private parts: Particles;
  constructor(private scene: THREE.Object3D, private at: Anchor, private look: GameLook, private k: number, private r: number) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: look.game?.aura?.color ?? look.color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.ring.renderOrder = 4;
    this.parts = new Particles(140, [look.color, look.core], 0.07 * k, 0.6, 0.6);
    scene.add(this.ring, this.parts.points);
  }
  update(dt: number): boolean {
    this.t += dt;
    const p = this.at();
    const live = this.t < 1.1;
    if (p) {
      this.ring.position.set(p.x, p.y + 0.05, p.z);
      this.ring.scale.setScalar(this.r * (0.6 + this.t * 0.9));
      (this.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - this.t / 1.2));
      if (live) for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2, rr = this.r * (0.7 + Math.random() * 0.4);
        this.parts.emit(tmp.set(p.x + Math.cos(a) * rr, p.y + Math.random() * 0.3 * this.k, p.z + Math.sin(a) * rr),
          new THREE.Vector3(0, (0.8 + Math.random() * 0.8) * this.k, 0), 0.8 + Math.random() * 0.5);
      }
    }
    const n = this.parts.update(dt);
    return live || n > 0;
  }
  dispose(): void {
    this.ring.removeFromParent(); this.ring.geometry.dispose(); (this.ring.material as THREE.Material).dispose(); this.parts.dispose();
  }
}

/** Alè (i mans ardents): un con de partícules que surt del cap (o de les mans) cap al destí. */
class Breath implements Fx {
  private t = 0;
  private parts: Particles;
  constructor(private scene: THREE.Object3D, private src: Anchor, private to: Anchor, look: SpellLook, private delay: number, private k: number, private dur = 0.9) {
    this.parts = new Particles(400, [look.color, look.core, look.color], 0.16 * k * look.size, 0.9, 0.3);
    scene.add(this.parts.points);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = this.t - this.delay;
    const a = this.src(), b = this.to();
    if (u >= 0 && u < this.dur && a && b) {
      const dir = tmp.subVectors(b, a);
      const L = dir.length();
      dir.normalize();
      const speed = Math.max(3, L / 0.55);
      for (let i = 0; i < 14; i++) {
        const v = dir.clone().multiplyScalar(speed * (0.8 + Math.random() * 0.4)).add(randDir(new THREE.Vector3(), speed * 0.22));
        this.parts.emit(a, v, Math.min(0.9, L / speed) * (0.8 + Math.random() * 0.4));
      }
    }
    const n = this.parts.update(dt);
    return u < this.dur || n > 0;
  }
  dispose(): void { this.parts.dispose(); }
}

/** Fletxa, virot, pedra o arma llançada: vola en paràbola baixa mirant cap on va. */
class Missile implements Fx {
  private t = 0;
  private from = new THREE.Vector3();
  private started = false;
  constructor(private scene: THREE.Object3D, private obj: THREE.Object3D, private src: Anchor, private to: Anchor, private delay: number,
    private dur: number, private spin: boolean) {
    obj.visible = false;
    scene.add(obj);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = (this.t - this.delay) / this.dur;
    if (u < 0) return true;
    if (!this.started) { const s = this.src(); if (!s) return false; this.from.copy(s); this.started = true; this.obj.visible = true; }
    const b = this.to();
    if (!b) return false;
    const e = Math.min(1, u);
    const L = this.from.distanceTo(b);
    const p = new THREE.Vector3().lerpVectors(this.from, b, e);
    p.y += Math.sin(Math.PI * e) * L * 0.06;
    const ahead = new THREE.Vector3().lerpVectors(this.from, b, Math.min(1, e + 0.02));
    ahead.y += Math.sin(Math.PI * Math.min(1, e + 0.02)) * L * 0.06;
    this.obj.position.copy(p);
    if (ahead.distanceToSquared(p) > 1e-8) this.obj.lookAt(ahead);
    if (this.spin) this.obj.rotateX(this.t * 25);
    return u < 1;
  }
  dispose(): void {
    this.obj.removeFromParent();
    if (this.obj.userData.ownGeometry) this.obj.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
  }
}

/** Un efecte que comença al cap de `delay` s (amb el rellotge de l'escena, també a les captures congelades). */
class Later implements Fx {
  private fx: Fx | null = null;
  private t = 0;
  constructor(private delay: number, private make: () => Fx) {}
  update(dt: number): boolean {
    this.t += dt;
    if (!this.fx && this.t >= this.delay) this.fx = this.make();
    return this.fx ? this.fx.update(dt) : true;
  }
  dispose(): void { this.fx?.dispose(); }
}

/** Gestor dels efectes d'una escena. `k`: escala de l'escena (1 = humà d'1,8 m a escala 1). */
export class Vfx {
  private list: Fx[] = [];
  constructor(private scene: THREE.Object3D) {}

  get busy(): boolean { return this.list.some(f => !f.calm); }

  /**
   * Màgia amb els efectes del joc sencers (bg3fx, v6.95), si està a punt: torna els segons fins que arriba al destí
   * (o null → el que la crida fa servir les formes d'aquí).
   */
  gameSpell(type: string | undefined | null, a: SpellAnchors, lead: number, k = 1, count = 1, area?: Partial<SurfaceArea>): number | null {
    if (!type || !gameSpellReady(type)) return null;
    return playGameSpell(this.scene, type, a, lead, k, this.list, count, area);
  }
  /** La superfície del joc d'una àrea del mapa (el toll de Greix), sense ningú que la llanci; false si no en té. */
  gameSurface(type: string, area: SurfaceArea): boolean { return playGameSurface(this.scene, type, area, 0, this.list); }

  /** Preparar: a la mà (i als peus les peces del joc que van a l'arrel) fins que es llança, al cap de `dur` s. */
  handGlow(at: Anchor, look: GameLook, dur: number, k = 1, feet?: Anchor): void {
    const part = look.game?.preparar;
    if (hasPieces(part)) this.list.push(new GamePieces(this.scene, part.peces, k, { at, feet, len: dur }));
    else this.list.push(new HandGlow(this.scene, at, look, dur, k));
  }
  /** Flaix de llançar a la mà, si l'efecte del joc en té (`game.llancar`). */
  castFlash(at: Anchor, look: GameLook, delay: number, k = 1, feet?: Anchor): void {
    const part = look.game?.llancar;
    if (hasPieces(part)) this.list.push(new GamePieces(this.scene, part.peces, k, { at, feet, delay }));
    else if (part && !part.capa && part.tex) this.list.push(new CastFlash(this.scene, at, part, look, k, delay));
  }
  /** Esclat de l'impacte, al cap de `delay` s (tocs: quan la mà arriba). */
  burst(at: THREE.Vector3, look: GameLook, k = 1, big = 1, delay = 0): void {
    const part = look.game?.impacte;
    const p = at.clone();
    if (hasPieces(part)) this.list.push(new GamePieces(this.scene, part.peces, k, { at: () => p, delay }));
    else this.list.push(new Later(delay, () => new Burst(this.scene, p, look, k, big)));
  }
  /** Projectils (salva de `look.count`), de `src` a `to`, que surten al cap de `delay` s. */
  bolt(src: Anchor, to: Anchor, look: GameLook, delay: number, k = 1): number {
    const dist = (() => { const a = src(), b = to(); return a && b ? a.distanceTo(b) : 5; })();
    const dur = Math.max(0.18, Math.min(0.9, dist / 14));
    for (let i = 0; i < look.count; i++) {
      this.list.push(new Bolt(this.scene, src, to, look, dur, delay + i * 0.09, k,
        p => this.burst(p, look, k, look.size > 1.2 ? 1.8 : 1), look.count > 1 ? i + 1 : 0));
    }
    return delay + dur + (look.count - 1) * 0.09;
  }
  ray(src: Anchor, to: Anchor, look: GameLook, delay: number, k = 1): void {
    this.list.push(new Ray(this.scene, src, to, look, delay, k, p => this.burst(p, look, k, 0.7)));
  }
  aura(at: Anchor, look: GameLook, r: number, k = 1): void {
    const part = look.game?.aura;
    if (hasPieces(part)) this.list.push(new GamePieces(this.scene, part.peces, k, { at, len: 2.5 }));
    else this.list.push(new Aura(this.scene, at, look, k, r));
  }
  breath(src: Anchor, to: Anchor, look: GameLook, delay: number, k = 1): void {
    this.list.push(new Breath(this.scene, src, to, look, delay, k));
  }
  missile(obj: THREE.Object3D, src: Anchor, to: Anchor, delay: number, spin = false): number {
    const a = src(), b = to();
    const dur = Math.max(0.12, Math.min(0.6, (a && b ? a.distanceTo(b) : 6) / 28));
    this.list.push(new Missile(this.scene, obj, src, to, delay, dur, spin));
    return dur;
  }

  update(dt: number): void {
    if (!this.list.length) return;
    const keep: Fx[] = [];
    for (const f of this.list) {
      if (f.update(dt)) keep.push(f);
      else f.dispose();
    }
    this.list = keep;
  }

  dispose(): void {
    for (const f of this.list) f.dispose();
    this.list = [];
  }
}
