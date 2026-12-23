/**
 * Efectes de les màgies amb les peces del joc (v6.89): cada fase d'un efecte (`catalog.vfx[tipus][fase].peces`) és
 * una llista de sistemes de partícules i billboards tal com els descriu el `.lsfx` de BG3 (`build_spells.py`,
 * `docs/3d-bg3-lsfx.md` §6). Aquí se simulen a la CPU i es pinten totes juntes, com fa el joc:
 *
 * - Cada partícula és un quadrat de cara a la càmera (o alineat amb la velocitat) amb la textura del joc, que pot ser
 *   una graella de fotogrames (`cols × rows`, a `fps` o al llarg de la vida si `perVida`).
 * - `rampa`: la textura és una intensitat (gris) i el color surt de la rampa del joc (GradientMap), com les flames.
 * - `mida`, `alfa`, `color` són corbes al llarg de la vida de la partícula; `midaSistema`, `colorSistema` al llarg
 *   de la vida del component (`t0` → `t1`).
 * - L'emissor neix al punt (`os`: mà o arrel) amb la forma del joc (`forma`) i llança a `vel` m/s dins d'un con
 *   d'`angle` graus al voltant de l'`eix` (o de la direcció de l'efecte, si n'hi ha).
 *
 * Unitats: metres del joc × `k` (escala de l'escena).
 */
import * as THREE from 'three';
import { assetUrl, type CatalogFxPiece } from './catalog';

export type Anchor = () => THREE.Vector3 | null;

type Curve = number | [number, number][] | undefined;
type Grad = [number, string, number][] | undefined;

/** Valor d'una corba a t (0..1). */
export function curveAt(c: Curve, t: number, def = 1): number {
  if (c === undefined || c === null) return def;
  if (typeof c === 'number') return c;
  if (!c.length) return def;
  if (t <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    const [t1, v1] = c[i];
    if (t <= t1) {
      const [t0, v0] = c[i - 1];
      return v0 + (v1 - v0) * (t1 > t0 ? (t - t0) / (t1 - t0) : 0);
    }
  }
  return c[c.length - 1][1];
}

const gradCache = new WeakMap<object, { t: number; c: THREE.Color; a: number }[]>();
/** Color i alfa d'un gradient a t (0..1), dins de `out` (rgb) i retornant l'alfa. */
export function gradAt(g: Grad, t: number, out: THREE.Color): number {
  if (!g || !g.length) { out.setRGB(1, 1, 1); return 1; }
  let k = gradCache.get(g);
  if (!k) { k = g.map(([tt, hex, a]) => ({ t: tt, c: new THREE.Color(hex), a })); gradCache.set(g, k); }
  if (t <= k[0].t) { out.copy(k[0].c); return k[0].a; }
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i].t) {
      const a = k[i - 1], b = k[i];
      const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      out.copy(a.c).lerp(b.c, f);
      return a.a + (b.a - a.a) * f;
    }
  }
  const l = k[k.length - 1];
  out.copy(l.c);
  return l.a;
}

const texCache = new Map<string, THREE.Texture>();
/**
 * Textures sense alfa (BC5 de dos canals, `…_MSK_…`): el joc en fa servir el vermell com a opacitat. Pintades amb
 * l'alfa opac surten com un quadrat fosc (captures v6.90). Es mira un cop, en carregar, amb un canvas de 16 px. [I]
 */
function markOpaque(t: THREE.Texture): void {
  const img = t.image as CanvasImageSource & { width: number; height: number } | undefined;
  if (!img || typeof document === 'undefined') return;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    let min = 255;
    for (let i = 3; i < d.length; i += 4) min = Math.min(min, d[i]);
    t.userData.opac = min > 250;
  } catch { /* sense accés als píxels: es deixa com està */ }
}
function tex(rel: string, ramp = false): THREE.Texture {
  let t = texCache.get(rel);
  if (!t) {
    t = new THREE.TextureLoader().load(assetUrl(rel), ramp ? undefined : tt => markOpaque(tt));
    t.colorSpace = ramp ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (ramp) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; }
    texCache.set(rel, t);
  }
  return t;
}

const VERT = /* glsl */`
attribute vec3 iPos;
attribute vec4 iCol;
attribute vec4 iData;   // mida, rotació, fotograma, estirament
attribute vec3 iVel;
uniform float uAlign;
varying vec2 vUv;
varying vec4 vCol;
varying float vFrame;
void main() {
  vUv = uv;
  vCol = iCol;
  vFrame = iData.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec2 q = position.xy * iData.x;
  vec2 dir = vec2(0.0, 1.0);
  if (uAlign > 0.5) {
    vec3 v = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    if (length(v.xy) > 1e-4) dir = normalize(v.xy);
    q.y *= iData.w;
  } else {
    float c = cos(iData.y), s = sin(iData.y);
    dir = vec2(-s, c);
  }
  vec2 side = vec2(dir.y, -dir.x);
  mv.xy += side * q.x + dir * q.y;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform sampler2D uTex;
uniform sampler2D uRamp;
uniform float uHasRamp;
uniform float uMask;
uniform vec2 uGrid;
varying vec2 vUv;
varying vec4 vCol;
varying float vFrame;
void main() {
  float f = floor(vFrame + 0.5);
  float cx = mod(f, uGrid.x), cy = floor(f / uGrid.x);
  vec2 uv = vec2((cx + vUv.x) / uGrid.x, 1.0 - (cy + 1.0 - vUv.y) / uGrid.y);
  vec4 t = texture2D(uTex, uv);
  // Textures d'un canal (BC4): blanques amb la intensitat a l'alfa.
  float lum = t.a * max(t.r, max(t.g, t.b));
  vec3 rgb = t.rgb;
  float a = t.a;
  // Sense alfa (MSK de dos canals): el vermell és l'opacitat i el color el posa la partícula.
  if (uMask > 0.5) { lum = t.r; a = t.r; rgb = vec3(1.0); }
  if (uHasRamp > 0.5) { rgb = texture2D(uRamp, vec2(clamp(lum, 0.01, 0.99), 0.5)).rgb; a = lum; }
  gl_FragColor = vec4(rgb * vCol.rgb, a * vCol.a);
  if (gl_FragColor.a < 0.003) discard;
}`;

interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  age: number; life: number; f0: number; rot: number; rv: number;
}

const tmpC = new THREE.Color();
const tmpC2 = new THREE.Color();
const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** A partir d'aquesta mida (m) una partícula s'apaga en proporció (vegeu `Piece.update`). */
const BIG_M = 1.5;

/** Una peça (sistema de partícules o billboard) en marxa. */
class Piece {
  readonly mesh: THREE.Mesh;
  private ps: P[] = [];
  private cap: number;
  private acc = 0;
  private t = 0;
  private emitted = 0;
  private geo: THREE.InstancedBufferGeometry;
  private aPos: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;
  private aData: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private nFrames: number;
  readonly dur: number;

  constructor(readonly p: CatalogFxPiece, private k: number, len: number | null) {
    const bb = p.tipus === 'billboard';
    this.cap = bb ? 1 : Math.max(1, Math.min(400, p.max ?? 50));
    this.nFrames = Math.max(1, (p.cols ?? 1) * (p.rows ?? 1));
    const span = Math.max(0.05, (p.t1 ?? 1) - (p.t0 ?? 0));
    // Durada de la peça: la del component (o la que mana la fase, p. ex. preparar = fins que es llança).
    this.dur = len ?? Math.min(span, 4);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));
    const mk = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(this.cap * n), n).setUsage(THREE.DynamicDrawUsage);
    this.aPos = mk(3); this.aCol = mk(4); this.aData = mk(4); this.aVel = mk(3);
    this.geo.setAttribute('iPos', this.aPos);
    this.geo.setAttribute('iCol', this.aCol);
    this.geo.setAttribute('iData', this.aData);
    this.geo.setAttribute('iVel', this.aVel);
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: p.additiu ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTex: { value: tex(p.tex) }, uRamp: { value: p.rampa ? tex(p.rampa, true) : null }, uHasRamp: { value: p.rampa ? 1 : 0 },
        uMask: { value: 0 },
        uGrid: { value: new THREE.Vector2(Math.max(1, p.cols ?? 1), Math.max(1, p.rows ?? 1)) }, uAlign: { value: p.alineat ? 1 : 0 },
      },
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = p.additiu ? 6 : 5;
  }

  private spawn(at: THREE.Vector3, axis: THREE.Vector3 | null, line: [THREE.Vector3, THREE.Vector3] | null): void {
    const p = this.p, k = this.k;
    const f = p.forma;
    let x = at.x, y = at.y, z = at.z;
    if (line) {
      const u = Math.random();
      x = line[0].x + (line[1].x - line[0].x) * u; y = line[0].y + (line[1].y - line[0].y) * u; z = line[0].z + (line[1].z - line[0].z) * u;
    } else if (f && f.tipus !== 'punt') {
      const r = (f.r ?? 0) * k;
      if (f.tipus === 'esfera' || f.tipus === 'caixa') {
        tmpV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(r * Math.cbrt(Math.random()));
      } else {
        const a = Math.random() * Math.PI * 2, h = (f.h ?? 0) * k * Math.random();
        const rr = (f.tipus === 'con' ? r + ((f.r2 ?? r) * k - r) * (h / Math.max(1e-3, (f.h ?? 1) * k)) : r) * Math.sqrt(Math.random());
        tmpV.set(Math.cos(a) * rr, h, Math.sin(a) * rr);
      }
      x += tmpV.x; y += tmpV.y; z += tmpV.z;
    }
    // Velocitat: dins d'un con d'`angle` graus al voltant de l'eix.
    const speed = (p.vel ?? 0) * k;
    const ax = axis ?? tmpV.set(p.eix?.[0] ?? 0, p.eix?.[1] ?? 1, p.eix?.[2] ?? 0).normalize();
    const ang = THREE.MathUtils.degToRad(Math.min(180, Math.abs(p.angle ?? 0)));
    const cosT = 1 - Math.random() * (1 - Math.cos(ang)), sinT = Math.sqrt(1 - cosT * cosT), ph = Math.random() * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(ph) * sinT, cosT, Math.sin(ph) * sinT).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, ax.clone().normalize()));
    const life = Array.isArray(p.vida) ? rand(p.vida[0], p.vida[1]) : (p.vida ?? 1);
    this.ps.push({
      x, y, z, vx: d.x * speed, vy: d.y * speed, vz: d.z * speed, age: 0,
      life: p.infinit ? this.dur : Math.max(0.05, life),
      f0: p.inicaleatori ? Math.floor(Math.random() * this.nFrames) : 0,
      rot: THREE.MathUtils.degToRad(p.rotAleatori ? rand(-Math.abs(p.rot ?? 0), Math.abs(p.rot ?? 0)) : (p.rot ?? 0)),
      rv: (p.rotVel ?? 0) * Math.PI * 2,
    });
    this.emitted++;
  }

  /** Avança. `at`: on és l'emissor; null = ja no n'hi ha (deixa de llançar). Torna false quan s'ha acabat. */
  update(dt: number, at: THREE.Vector3 | null, axis: THREE.Vector3 | null, line: [THREE.Vector3, THREE.Vector3] | null): boolean {
    const p = this.p;
    this.t += dt;
    const ct = Math.min(1, this.t / this.dur);   // vida del component (0..1)
    const live = this.t < this.dur && !!at;
    if (p.tipus === 'billboard') {
      if (!this.ps.length && at) this.spawn(at, axis, null);
      const b = this.ps[0];
      if (b && at) { b.x = at.x + (p.despl?.[0] ?? 0) * this.k; b.y = at.y + (p.despl?.[1] ?? 0) * this.k; b.z = at.z + (p.despl?.[2] ?? 0) * this.k; }
      if (b) { b.age = this.t; b.life = this.dur; }
      if (!live) this.ps.length = 0;
    } else if (live) {
      if (this.emitted === 0) {
        const n0 = Math.min(this.cap, p.inicial ?? 0);
        for (let i = 0; i < n0; i++) this.spawn(at!, axis, line);
      }
      const rate = p.ritme !== undefined ? curveAt(p.ritme, ct, 0)
        : (p.inicial ? 0 : this.cap / Math.max(0.2, Array.isArray(p.vida) ? p.vida[1] : (p.vida ?? 1)));
      this.acc += rate * dt;
      while (this.acc >= 1) { this.acc -= 1; if (this.ps.length < this.cap) this.spawn(at!, axis, line); }
    }
    // Simula i omple els atributs.
    const u = (this.mesh.material as THREE.ShaderMaterial).uniforms;
    u.uMask.value = (u.uTex.value as THREE.Texture).userData.opac ? 1 : 0;
    const sysSize = curveAt(p.midaSistema, ct, 1);
    let sysA = 1;
    if (p.colorSistema) { sysA = gradAt(p.colorSistema, ct, tmpC2); } else tmpC2.setRGB(1, 1, 1);
    const br = p.brillantor ?? 1;
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const q = this.ps[i];
      if (p.tipus !== 'billboard') {
        q.age += dt;
        if (q.age >= q.life) { this.ps.splice(i, 1); continue; }
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        q.rot += q.rv * dt;
      }
      const lt = Math.min(1, q.age / q.life);
      const a = gradAt(p.color, lt, tmpC) * curveAt(p.alfa, lt, 1) * sysA;
      tmpC.multiply(tmpC2).multiplyScalar(br);
      let size = Math.max(0, curveAt(p.mida, lt, 1)) * sysSize * this.k;
      // Resplendors grans (billboards de 6–15 m, partícules de més de 1,5 m): al joc les aguanta la càmera, la
      // llum de l'escena i el bloom; aquí, sobre un fons fosc, tapaven tot (captures v6.90). Es limiten. [I]
      const big = BIG_M * this.k;
      if (p.tipus === 'billboard' && size > 2 * big) size = 2 * big;
      const dim = size > big ? big / size : 1;
      const frame = p.perVida ? Math.min(this.nFrames - 1, Math.floor(lt * this.nFrames))
        : (q.f0 + Math.floor(q.age * (p.fps ?? 24))) % this.nFrames;
      this.aPos.setXYZ(n, q.x, q.y, q.z);
      this.aCol.setXYZW(n, tmpC.r, tmpC.g, tmpC.b, Math.max(0, Math.min(1, a * dim)));
      this.aData.setXYZW(n, size, q.rot, frame, 1.6);
      this.aVel.setXYZ(n, q.vx, q.vy, q.vz);
      n++;
    }
    this.geo.instanceCount = n;
    for (const at2 of [this.aPos, this.aCol, this.aData, this.aVel]) at2.needsUpdate = true;
    return live || n > 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export interface PiecesOpts {
  /** On neix l'emissor (la mà, els peus, el projectil…). null = s'ha acabat l'emissor. */
  at: Anchor;
  /** Peces que van a l'arrel (`os: 'arrel'`): els peus. */
  feet?: Anchor;
  /** Direcció de l'efecte (cap al destí): substitueix l'eix del joc, que és local a l'os. */
  dir?: () => THREE.Vector3 | null;
  /** Raig: les partícules neixen al llarg del segment. */
  line?: () => [THREE.Vector3, THREE.Vector3] | null;
  /** Segons d'espera abans de començar. */
  delay?: number;
  /** Durada que mana la fase (p. ex. preparar fins que es llança); si no, la del component. */
  len?: number;
}

/** Totes les peces d'una fase d'un efecte del joc. Compleix la interfície `Fx` de `vfx.ts`. */
export class GamePieces {
  private pieces: Piece[];
  private t = 0;
  constructor(scene: THREE.Object3D, list: CatalogFxPiece[], k: number, private o: PiecesOpts) {
    this.pieces = list.map(p => new Piece(p, k, o.len ?? null));
    for (const p of this.pieces) scene.add(p.mesh);
  }
  update(dt: number): boolean {
    this.t += dt;
    const d = this.o.delay ?? 0;
    if (this.t < d) return true;
    const at = this.o.at(), feet = this.o.feet?.() ?? at;
    const dir = this.o.dir?.() ?? null;
    const line = this.o.line?.() ?? null;
    let any = false;
    for (const pc of this.pieces) {
      if (pc.update(Math.min(dt, this.t - d), pc.p.os === 'arrel' ? feet : at, dir, line)) any = true;
    }
    return any;
  }
  dispose(): void { for (const p of this.pieces) p.dispose(); }
}

/** La fase té peces del joc per pintar? */
export const hasPieces = (part: { peces?: CatalogFxPiece[] } | undefined | null): part is { peces: CatalogFxPiece[] } =>
  !!part?.peces?.length;
