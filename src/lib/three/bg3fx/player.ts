/**
 * Reproductor d'efectes del joc (v6.95): reprodueix un .lsfx sencer (exportat per tools/divas3d/export_fx.py) amb els
 * seus components — sistemes de partícules (quadres, malles, espurnes), billboards, malles, llums, forces, deflectors i
 * postprocés — i els materials traduïts dels shaders del joc (material.ts). Semàntica de les propietats:
 * docs/3d-bg3-lsfx.md §7 i docs/3d/bg3fx/motor_lsfx.md (cada regla hi és marcada [V] verificada o [I] suposada).
 * Simulació a la CPU, dibuix instanciat (una crida per component). Les propietats que no es llegeixen són a la llista
 * justificada de src/lib/__tests__/bg3fxProps.test.ts.
 */
import * as THREE from 'three';
import { bool, grad, num, num as numR, num3, num4, numMax, range, vec3, vec3At, type FxValue } from './curves';
import { fxMesh, loadFxEffect, loadFxMaterials, type FxComp, type FxEffect, type FxMaterial } from './data';
import { makeMaterial, FX_SOFT, type FxMat } from './material';

/** Multiplicador global de la brillantor HDR del joc → pantalla (sense el tonemapping del joc) [I]. */
export const FX_EXPOSURE = { value: 1 };

/**
 * Unitats de les llums: candeles de three.js per unitat d'intensitat del joc. El joc té el sol a 90.000 i el cel a 8.000
 * [V `[PAK]_Atmospheres`]; l'escena de l'app té el sol a ≈ 2 (Scene3D 2,0; Models3DDev 2,2). La mateixa proporció:
 * 2 / 90.000 [I: suposa que la intensitat de la plantilla de llum és en candeles, en la mateixa escala que el sol].
 */
export const FX_LIGHT_UNITS = { value: 2 / 90000 };
/** Intensitat de la plantilla `VFX_PointLight_Template_FXLight_01` (gairebé totes les llums dels efectes) [V RootTemplates]. */
const LIGHT_TEMPLATE_INTENSITY = 1000;
/** Llums d'efecte alhora (fons fix: afegir-ne o treure'n recompila els materials de three.js). */
export const FX_MAX_LIGHTS = 8;

/** Tipus d'emissor (`Emitter.Type`) [V: estadística de 11.412 .lsfx, docs/3d-bg3-lsfx.md §7]. */
export const EMITTER_TYPES: Record<number, string> = {
  0: 'Box', 1: 'Sphere', 2: 'Cylinder', 3: 'Point', 4: 'Fixed Line', 5: 'Random Line', 6: 'Fixed Circle', 7: 'Mesh', 8: 'Cone',
};

export interface FxFrame {
  /** posició de l'os (o de l'arrel) on va l'efecte, cada fotograma */
  at: () => THREE.Vector3 | null;
  /** direcció «endavant» de l'efecte (eix +Z local), unitària; per defecte +Z del món */
  forward?: () => THREE.Vector3 | null;
  /** escala de l'eix endavant (rajos: distància al destí / llargada de l'efecte) */
  stretch?: () => number;
  /** distància al destí (m), per a les propietats lligades a «Distance To Target» */
  distance?: () => number;
  /** orientació sencera de l'efecte (quaternió de l'os × Ry180, KeepRotation): si hi és, mana sobre `forward` */
  orient?: () => THREE.Quaternion | null;
}

export interface FxPlayOpts extends FxFrame {
  /** escala de l'escena (1 = humà d'1,8 m) */
  k: number;
  /** comença al cap de `delay` s */
  delay?: number;
  /** temps en què es deixa anar la fase en bucle (PlayCount −1), al mateix rellotge que `delay`; sense → mai, s'atura a `maxLife` */
  release?: number;
  /** temps màxim de vida (s) */
  maxLife?: number;
  /** el personatge sobre el qual es pinten les capes (OverlayMaterial) */
  body?: () => THREE.Object3D | null;
}

// ── aleatori reproduïble (captures)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let seedN = 1;
let uidN = 1;

const DEG = Math.PI / 180;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _c = [1, 1, 1, 1], _c2 = [1, 1, 1, 1], _e = new THREE.Euler();
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), NZ = new THREE.Vector3(0, 0, -1);

/** Euler del joc en graus → quaternió. Ordre XYZ [I: gairebé tots els casos de les dades giren un sol eix]. */
function eulerQ(r: [number, number, number], out = new THREE.Quaternion()): THREE.Quaternion {
  return out.setFromEuler(_e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ'));
}
const isZero3 = (r: [number, number, number]) => !r[0] && !r[1] && !r[2];

/** alçada del terra (la mateixa que fan servir les partícules toves i els decals) */
const groundY = () => FX_SOFT.value.x;

/**
 * Posició local d'un component a t: `Offset` + `Keyframed Offset` (3 corbes sobre la vida del component) ×
 * `Keyframed Position Modifier X/Y/Z` [I fort: bg3se `KeyframedOffsetProperty`, `KeyframedPositionModifier*Property`;
 * l'ona de Thunderwave hi avança de +2,5 a −3,25 m]. Els decals en diuen `Behaviour.Offset` i les llums
 * `Behavior.Position`.
 */
function offsetAt(p: Record<string, FxValue>, u: number, out: THREE.Vector3): THREE.Vector3 {
  out.set(...vec3(p.Offset));
  const kf = p['Keyframed Offset'] ?? p['Behaviour.Offset'] ?? p['Behavior.Position'];
  if (kf !== undefined) {
    const [x, y, z] = vec3At(kf, u);
    out.x += x * num(p['Keyframed Position Modifier X'], 0, 1);
    out.y += y * num(p['Keyframed Position Modifier Y'], 0, 1);
    out.z += z * num(p['Keyframed Position Modifier Z'], 0, 1);
  }
  return out;
}

/** Marc de l'efecte: origen, orientació i escala (k, amb l'eix Z estirat). */
class Frame {
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  scale = new THREE.Vector3(1, 1, 1);
  m = new THREE.Matrix4();
  inv = new THREE.Matrix4();
  /** velocitat de l'origen (m/s, món): «Inherit Velocity» */
  vel = new THREE.Vector3();
  private prev = new THREE.Vector3();
  private hasPrev = false;
  ok = false;
  constructor(private f: FxFrame, public k: number) {}
  update(dt = 0): boolean {
    const p = this.f.at();
    if (!p) return this.ok;
    if (this.hasPrev && dt > 1e-5) this.vel.subVectors(p, this.prev).divideScalar(dt);
    this.prev.copy(p); this.hasPrev = true;
    this.pos.copy(p);
    const oq = this.f.orient?.();
    const fw = oq ? null : this.f.forward?.();
    if (oq) this.quat.copy(oq).normalize();
    else if (fw && fw.lengthSq() > 1e-8) {
      // +Z local = endavant; +Y local tan a prop del +Y del món com es pugui
      const z = _v.copy(fw).normalize();
      const x = _v2.crossVectors(Y, z);
      if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
      x.normalize();
      const y = new THREE.Vector3().crossVectors(z, x);
      this.m.makeBasis(x, y, z);
      this.quat.setFromRotationMatrix(this.m);
    }
    const s = this.f.stretch?.() ?? 1;
    this.scale.set(this.k, this.k, this.k * s);
    this.m.compose(this.pos, this.quat, this.scale);
    this.inv.copy(this.m).invert();
    this.ok = true;
    return true;
  }
  /** punt local → món */
  apply(v: THREE.Vector3): THREE.Vector3 { return v.applyMatrix4(this.m); }
  /** punt món → local */
  local(v: THREE.Vector3): THREE.Vector3 { return v.applyMatrix4(this.inv); }
  /** direcció local → món (amb escala) */
  dir(v: THREE.Vector3): THREE.Vector3 { return v.multiply(this.scale).applyQuaternion(this.quat); }
  /** direcció món → local (desfà l'escala) */
  undir(v: THREE.Vector3): THREE.Vector3 { return v.applyQuaternion(_q2.copy(this.quat).invert()).divide(this.scale); }
}

interface Force { c: FxComp; type: string }

/**
 * Camps del component que l'exportador encara no escriu (cal a export_fx.py): `adjunt` = efecte de
 * `Particle.Appearance.Attached Fx`, `emissor` = malla de `Emitter.Mesh.Mesh Proxy GUID` (fx/mesh/*.glb).
 */
type FxCompX = FxComp & { adjunt?: string; emissor?: string };
const adjuntOf = (c: FxComp) => (c as FxCompX).adjunt;
const emissorOf = (c: FxComp) => (c as FxCompX).emissor;

const QUAD = new THREE.PlaneGeometry(1, 1);
/** decal: quadre unitat al pla XZ (la UV de la caixa del joc: u = x + 0,5, v = 0,5 − z) */
const DECAL = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.02, 0);

function instGeo(base: THREE.BufferGeometry, n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  if (base.attributes.texcoord_1 && !base.attributes.uv1) g.setAttribute('uv1', base.attributes.texcoord_1);
  if (!g.attributes.uv1 && g.attributes.uv) g.setAttribute('uv1', g.attributes.uv);
  if (!g.attributes.color) {
    const cnt = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cnt * 4).fill(1), 4));
  }
  if (!g.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  for (const k of ['iPos', 'iScale', 'iQuat', 'iColor', 'iMisc', 'iDyn']) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a);
  }
  g.instanceCount = 0;
  return g;
}

/**
 * Malla d'emissor (`Emitter.Type` 7, `Emitter.Mesh.Mesh Proxy GUID` → `c.emissor` de l'exportador): punts a l'atzar
 * repartits per l'àrea dels triangles, amb la normal de la cara [I: `Spawn Location` 0 = vèrtexs, la resta = cares].
 */
class EmitMesh {
  private pos: Float32Array;
  private nrm: Float32Array | null;
  private idx: ArrayLike<number>;
  private cum: Float32Array;
  constructor(g: THREE.BufferGeometry) {
    this.pos = g.attributes.position.array as Float32Array;
    this.nrm = (g.attributes.normal?.array as Float32Array | undefined) ?? null;
    const n = g.attributes.position.count;
    this.idx = g.index ? g.index.array : Array.from({ length: n - (n % 3) }, (_, i) => i);
    const nt = Math.floor(this.idx.length / 3);
    this.cum = new Float32Array(nt);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let s = 0;
    for (let t = 0; t < nt; t++) {
      this.vtx(this.idx[t * 3], a); this.vtx(this.idx[t * 3 + 1], b); this.vtx(this.idx[t * 3 + 2], c);
      s += b.sub(a).cross(c.sub(a)).length() * 0.5;
      this.cum[t] = s;
    }
  }
  private vtx(i: number, o: THREE.Vector3) { return o.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); }
  sample(R: () => number, loc: number, p: THREE.Vector3, n: THREE.Vector3): void {
    const nt = this.cum.length;
    if (!nt) { p.set(0, 0, 0); n.set(0, 1, 0); return; }
    if (loc === 0) {
      const i = this.idx[Math.floor(R() * this.idx.length)];
      this.vtx(i, p);
      if (this.nrm) n.set(this.nrm[i * 3], this.nrm[i * 3 + 1], this.nrm[i * 3 + 2]); else n.copy(p);
      if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
      n.normalize();
      return;
    }
    const x = R() * this.cum[nt - 1];
    let lo = 0, hi = nt - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.cum[m] < x) lo = m + 1; else hi = m; }
    const a = this.vtx(this.idx[lo * 3], new THREE.Vector3()), b = this.vtx(this.idx[lo * 3 + 1], new THREE.Vector3()), c = this.vtx(this.idx[lo * 3 + 2], new THREE.Vector3());
    let u = R(), v = R();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    p.copy(a).addScaledVector(b.clone().sub(a), u).addScaledVector(c.clone().sub(a), v);
    n.subVectors(b, a).cross(c.sub(a));
    if (n.lengthSq() < 1e-12) n.set(0, 1, 0);
    n.normalize();
  }
}

/** Un component dibuixable (sistema de partícules, billboard o malla). */
class Drawn {
  mesh: THREE.Mesh | null = null;
  fm: FxMat | null = null;
  cap: number;
  // partícules
  n = 0;
  pos: Float32Array; vel: Float32Array; dir0: Float32Array; age: Float32Array; life: Float32Array; rnd: Float32Array; rot0: Float32Array; frame0: Float32Array;
  uid: Int32Array;
  world: boolean;
  acc = 0;
  started = false;
  stopped = false;
  rand: () => number;
  private seed = seedN;
  kind: 'ps' | 'bb' | 'model' | 'decal';
  p: Record<string, FxValue>;
  /** «Rotation / Life» integrada (graus) de les malles (Model) */
  private rotAcc: [number, number, number] = [0, 0, 0];
  /** posició dels decals i llums en espai de món (`Coordinate Space` 0): el lloc on s'han creat */
  private fixedAt: THREE.Vector3 | null = null;
  /** efecte enganxat a cada partícula (`Particle.Appearance.Attached Fx` → `c.adjunt`) i posició/mida de cada una */
  private attached = new Map<number, { at: THREE.Vector3; fw: THREE.Vector3; k: number; fx: FxInstance | null; dead: boolean }>();
  emitMesh: EmitMesh | null = null;
  constructor(public c: FxComp, private fx: FxInstance, mat: FxMaterial | undefined, geo: THREE.BufferGeometry | null) {
    this.p = c.props;
    this.kind = c.tipus === 'ParticleSystem' ? 'ps' : c.tipus === 'Billboard' ? 'bb' : c.tipus === 'Decal' ? 'decal' : 'model';
    this.rand = rng(seedN++ * 7919);
    const maxN = this.kind === 'ps' ? num(this.p['Emitter.Behavior.Maximum Particle Count'], 0, 64) : 1;
    this.cap = Math.max(1, Math.min(2048, maxN | 0));
    this.pos = new Float32Array(this.cap * 3); this.vel = new Float32Array(this.cap * 3); this.dir0 = new Float32Array(this.cap * 3);
    this.age = new Float32Array(this.cap); this.life = new Float32Array(this.cap);
    this.rnd = new Float32Array(this.cap * 4); this.rot0 = new Float32Array(this.cap * 2); this.frame0 = new Float32Array(this.cap);
    this.uid = new Int32Array(this.cap);
    // Coordinate Space: 1 = local (segueix l'os); 0 i 2 = les partícules es queden al món [V noms, §7]
    this.world = this.kind === 'ps' && num(this.p['Coordinate Space'], 0, 1) !== 1;
    // propietats lligades a «Distance To Target» (a l'editor valen 10): cada fotograma, la distància real
    if (c.entrades && Object.values(c.entrades).includes('Distance To Target')) this.p = Object.create(c.props) as Record<string, FxValue>;
    const isMesh = !!geo && this.kind !== 'decal';
    const kind = this.kind === 'ps' ? 'particle' : this.kind === 'bb' ? 'billboard' : this.kind === 'decal' ? 'decal' : 'model';
    this.fm = makeMaterial(c.mat ?? c.nom, mat, kind, isMesh, !!geo?.attributes.uv3);
    const g = instGeo(geo ?? QUAD, this.cap);
    this.mesh = new THREE.Mesh(g, this.fm.mat);
    this.mesh.frustumCulled = false;
    // component sense material (emissor que només serveix per a altres sistemes): al joc no es pinta [I]; «Attached FX
    // only»: la partícula només porta l'efecte enganxat, no es pinta [I fort, pel nom]
    if (!c.mat || (this.kind === 'ps' && bool(this.p['Particle.Appearance.Attached FX only']))) this.fm.mat.visible = false;
    // «Render Options - Mesh.Apply Lighting» (19 sistemes de malles): la malla rep la llum de l'escena [I fort, pel nom].
    // El material (material.ts) ho pot llegir a `material.userData.applyLighting`
    const lit = this.kind === 'ps' && isMesh && bool(this.p['Particle.Appearance.Render Options - Mesh.Apply Lighting']);
    this.fm.mat.userData.applyLighting = lit;
    this.mesh.userData.bg3fxApplyLighting = lit;
    this.mesh.renderOrder = 10 + num(this.p['Emitter.Behavior.Render Order'], 0, 0) + num(this.p['Render Channel'], 0, 0);
    const fb = this.fm.mat.uniforms.uFlipbook.value as THREE.Vector2;
    fb.set(num(this.p['Particle.Appearance.Render Options - Flipbook.Horizontal Image Count'], 0, 1) || 1,
      num(this.p['Particle.Appearance.Render Options - Flipbook.Vertical Image Count'], 0, 1) || 1);
    this.mesh.visible = false;
    fx.root.add(this.mesh);
  }

  private spawn(u: number, F: Frame) {
    if (this.n >= this.cap) return;
    const i = this.n++, p = this.p, R = this.rand;
    const type = EMITTER_TYPES[num(p['Emitter.Type'], 0, 3)] ?? 'Point';
    const loc = _v.set(0, 0, 0);
    const surf = bool(p['Emitter.Emit On Surface']);
    const rr = () => (surf ? 1 : Math.cbrt(R()));
    // dirOut: direcció «cap enfora» del punt de naixement; normal: la normal de la superfície (Use Normals)
    const dirOut = new THREE.Vector3();
    let normal: THREE.Vector3 | null = null;
    switch (type) {
      case 'Sphere': {
        const r = num(p['Emitter.Sphere.Radius'], u, 1) * rr();
        dirOut.set(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1);
        if (dirOut.lengthSq() < 1e-6) dirOut.set(0, 1, 0);
        dirOut.normalize();
        loc.copy(dirOut).multiplyScalar(r).add(_v3.set(...vec3At(p['Emitter.Sphere.Keyframed Sphere Position'], u)));
        if (bool(p['Emitter.Sphere.Use Normals'])) normal = dirOut.clone();
        break;
      }
      case 'Cylinder': {
        const r = num(p['Emitter.Cylinder.Radius'], u, 1) * (surf ? 1 : Math.sqrt(R()));
        const h = num(p['Emitter.Cylinder.Height'], u, 1) * num(p['Emitter.Cylinder.Height Modifier'], 0, 1);
        const a = R() * Math.PI * 2;
        const up = new THREE.Vector3(...vec3(p['Emitter.Cylinder.Up Axis'], [0, 1, 0])).normalize();
        _q.setFromUnitVectors(Y, up);
        dirOut.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(_q);
        // el cilindre surt de l'origen cap a +Up Axis (0..h), no centrat [I fort, v6.96]: als rajos Height × «Distance
        // To Target» (Height 1, Up 0 0 −1) ha d'anar de la mà al destí, com la BoundingBox dels rajos (centre 0 0 −6,
        // mida 10); centrat, la meitat de les espurnes i boles del llamp quedaven darrere de qui llança [V captura]
        loc.set(Math.cos(a) * r, R() * h, Math.sin(a) * r).applyQuaternion(_q);
        break;
      }
      case 'Box': {
        // «Box Dimensions»: tres corbes (X, Y, Z), mida total [V format; I mesura]
        const d = num3(p['Emitter.Box.Box Dimensions'], u, 1);
        loc.set((R() - 0.5) * d[0] * num(p['Emitter.Box.Width Modifier'], 0, 1), (R() - 0.5) * d[1] * num(p['Emitter.Box.Height Modifier'], 0, 1),
          (R() - 0.5) * d[2] * num(p['Emitter.Box.Depth Modifier'], 0, 1)).add(new THREE.Vector3(...vec3(p['Emitter.Box.Offset'])));
        dirOut.copy(loc).normalize();
        break;
      }
      case 'Cone': {
        // con [I, motor_lsfx.md §1.1]: Radius Bottom a l'origen, Radius Top a Height (al llarg d'Axis); «Fill» = gruix de
        // la closca en fracció del radi (0 = només la vora, 1 = ple; la corona de foc de Fireball en té 0,1); Arc = sector
        const h = num(p['Emitter.Cone.Height'], u, 1) * num(p['Emitter.Cone.Height Modifier'], 0, 1);
        const t = R();
        const rb = num(p['Emitter.Cone.Radius Bottom'], u, 1), rt = num(p['Emitter.Cone.Radius Top'], u, 1);
        const fill = Math.min(1, Math.max(0, num(p['Emitter.Cone.Fill'], u, 1)));
        const r0 = 1 - fill;
        const R1 = rb + (rt - rb) * t;
        const r = R1 * Math.sqrt(r0 * r0 + (1 - r0 * r0) * R());
        const a = (R() * num(p['Emitter.Cone.Arc'], u, 360) + num(p['Emitter.Cone.Rotation'], u, 0)) * DEG;
        const ax = new THREE.Vector3(...vec3(p['Emitter.Cone.Axis'], [0, 1, 0])).normalize();
        _q.setFromUnitVectors(Y, ax);
        loc.set(Math.cos(a) * r, t * h, Math.sin(a) * r).applyQuaternion(_q);
        dirOut.copy(loc).normalize();
        // «Spawn Direction» 2 [I]: la velocitat surt per la normal de la paret del con (cap enfora); 0 i 1 = Emit
        // Velocity Axis. A les 36 màgies tots els cons en tenen 1 o 2 (2: l'anell de Mage Armor i Ray of Enfeeblement)
        if (num(p['Emitter.Cone.Spawn Direction'], 0, 0) === 2) {
          normal = new THREE.Vector3(Math.cos(a) * h, -(rt - rb), Math.sin(a) * h);
          if (normal.lengthSq() < 1e-10) normal.set(Math.cos(a), 0, Math.sin(a));
          normal.normalize().applyQuaternion(_q);
        }
        break;
      }
      case 'Fixed Line': case 'Random Line': {
        // cap línia a les 36 màgies: centrada a l'origen [I]; la fixa reparteix «Emit Position Count» punts
        const ax = new THREE.Vector3(...vec3(p[`Emitter.${type}.Axis`], [0, 1, 0]));
        const L = num(p[`Emitter.${type}.Length`], u, 1) * (type === 'Fixed Line' ? num(p['Emitter.Fixed Line.Length Modifier'], 0, 1) : 1);
        const cnt = Math.max(1, num(p['Emitter.Fixed Line.Emit Position Count'], 0, 10));
        const f = type === 'Fixed Line' ? (cnt > 1 ? Math.floor(R() * cnt) / (cnt - 1) : 0.5) : R();
        loc.copy(ax.normalize()).multiplyScalar((f - 0.5) * L);
        dirOut.copy(ax);
        break;
      }
      case 'Fixed Circle': {
        const r = num(p['Emitter.Fixed Circle.Radius'], u, 1);
        const cnt = Math.max(1, num(p['Emitter.Fixed Circle.Emit Position Count'], 0, 10));
        const a = Math.floor(R() * cnt) / cnt * Math.PI * 2;
        const up = new THREE.Vector3(...vec3(p['Emitter.Fixed Circle.Up Axis'], [0, 1, 0])).normalize();
        _q.setFromUnitVectors(Y, up);
        loc.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(_q);
        dirOut.copy(loc).normalize();
        break;
      }
      case 'Mesh': {
        if (this.emitMesh) {
          const nn = new THREE.Vector3();
          this.emitMesh.sample(R, num(p['Emitter.Mesh.Spawn Location'], 0, 0), loc, nn);
          const sc = num3(p['Emitter.Mesh.Scale'], u, 1);
          const sm = _v3.set(sc[0] * num(p['Emitter.Mesh.Scale X Modifier'], 0, 1), sc[1] * num(p['Emitter.Mesh.Scale Y Modifier'], 0, 1), sc[2] * num(p['Emitter.Mesh.Scale Z Modifier'], 0, 1));
          loc.multiply(sm);
          nn.divide(sm).normalize();
          const or = vec3At(p['Emitter.Mesh.Orientation'], u);
          if (!isZero3(or)) { eulerQ(or, _q); loc.applyQuaternion(_q); nn.applyQuaternion(_q); }
          dirOut.copy(nn);
          if (bool(p['Emitter.Mesh.Use Normals'])) normal = nn;
        } else dirOut.set(0, 1, 0);   // sense la malla exportada: un punt (com abans)
        break;
      }
      default:
        loc.set(...vec3At(p['Emitter.Point.Keyframed Point Position'], u));
        dirOut.set(0, 1, 0);
    }
    loc.add(offsetAt(p, u, _v3));
    // «Flip Normals»: la normal cap endins (gira la direcció de les partícules que surten per la normal) [I fort, pel nom]
    if (normal && bool(p['Emitter.Flip Normals'])) normal.negate();
    // velocitat: eix d'emissió (o la normal de la superfície amb «Use Normals») obert un angle aleatori fins a «Emit
    // Velocity Angles» (graus) [I fort, §1.4]
    const speed = num(p['Emitter.Behavior.Initial Velocity'], u, 0, R());
    const [lo, hi] = range(p['Emitter.Behavior.Emit Velocity Angles'], u, 0).map(x => Math.min(180, Math.max(0, x)) * DEG);
    const axis = normal ?? new THREE.Vector3(...vec3(p['Emitter.Behavior.Emit Velocity Axis'], [0, 1, 0]));
    // «Emit Velocity Axis Rotation» (3 corbes, graus, vida del component): gira l'eix [I, §1.4]
    if (!normal) {
      const ar = vec3At(p['Emitter.Behavior.Emit Velocity Axis Rotation'], u);
      if (!isZero3(ar)) axis.applyQuaternion(eulerQ(ar, _q));
    }
    const vd = new THREE.Vector3();
    if (axis.lengthSq() < 1e-8) vd.copy(dirOut);
    else {
      axis.normalize();
      const c0 = Math.cos(lo), c1 = Math.cos(hi);
      const th = Math.acos(c0 + (c1 - c0) * R()), ph = R() * Math.PI * 2;
      vd.set(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)).applyQuaternion(_q.setFromUnitVectors(Y, axis));
    }
    const d0 = vd.clone();
    if (this.world) F.dir(d0).normalize();
    this.dir0.set([d0.x, d0.y, d0.z], i * 3);
    const vel = vd.multiplyScalar(speed);
    if (this.world) {
      F.apply(loc); F.dir(vel);
      // «Inherit Velocity»: un % de la velocitat de l'emissor (al món) [I fort, §1.4]
      if (bool(p['Emitter.Behavior.Inherit Velocity'])) vel.addScaledVector(F.vel, num(p['Emitter.Behavior.Inherit Velocity Percent'], u, 1));
    }
    // «Snap To Ground»: neix a terra [I fort, pel nom; bg3se `SnapBehavior`]
    if (bool(p['Emitter.Behavior.Snap To Ground'])) {
      if (this.world) loc.y = groundY();
      else { F.apply(loc); loc.y = groundY(); F.local(loc); }
    }
    this.pos.set([loc.x, loc.y, loc.z], i * 3);
    this.vel.set([vel.x, vel.y, vel.z], i * 3);
    this.age[i] = 0;
    this.uid[i] = uidN++;
    const inf = bool(p['Emitter.Behavior.Infinite Lifespan']);
    this.life[i] = inf ? Math.max(0.01, (this.c.t1 - this.c.t0) * (1 - u)) : Math.max(0.01, num(p['Emitter.Behavior.Lifespan'], u, 1, R()));
    for (let k = 0; k < 4; k++) this.rnd[i * 4 + k] = R();
    this.rot0[i * 2] = bool(p['Particle.Appearance.Random Initial Rotation']) ? R() * 360 : num(p['Particle.Appearance.Initial Rotation'], u, 0, R());
    this.rot0[i * 2 + 1] = num(p['Particle.Appearance.Initial Rotation Speed'], u, 0, R());
    const fr = p['Particle.Appearance.Render Options - Flipbook.Frame Range'] as { r?: [number, number] } | undefined;
    const fc = (num(p['Particle.Appearance.Render Options - Flipbook.Horizontal Image Count'], 0, 1) || 1) * (num(p['Particle.Appearance.Render Options - Flipbook.Vertical Image Count'], 0, 1) || 1);
    this.frame0[i] = bool(p['Particle.Appearance.Render Options - Flipbook.Use Random Start Frame']) ? Math.floor(R() * fc)
      : num(p['Particle.Appearance.Render Options - Flipbook.Initial Frame'], 0, 0) + (fr?.r && fr.r[0] >= 0 ? fr.r[0] : 0);
    if (adjuntOf(this.c) && this.attached.size < 48) this.attach(this.uid[i]);
  }

  /** efecte enganxat a la partícula `uid` (es carrega a part; segueix la partícula) */
  private attach(uid: number) {
    const st = { at: new THREE.Vector3(), fw: new THREE.Vector3(0, 0, 1), k: this.fx.k, fx: null as FxInstance | null, dead: false };
    this.attached.set(uid, st);
    const inhRot = bool(this.p['Particle.Appearance.Attached Fx Inherits Rotation'], true) || bool(this.p['Particle.Appearance.Render Options - Attached Fx.Align To Velocity']);
    this.fx.spawnChild(adjuntOf(this.c)!, {
      k: 1, at: () => st.at, forward: inhRot ? () => st.fw : undefined, stretch: undefined,
    }, f => { st.fx = f; if (st.dead) f.stop(); }, () => st.k);
  }

  private kill(i: number, died = true) {
    if (died) this.onDeath(i);
    const j = --this.n;
    if (i === j) return;
    this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3); this.dir0.copyWithin(i * 3, j * 3, j * 3 + 3);
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.uid[i] = this.uid[j];
    this.rnd.copyWithin(i * 4, j * 4, j * 4 + 4); this.rot0.copyWithin(i * 2, j * 2, j * 2 + 2); this.frame0[i] = this.frame0[j];
  }

  /** la partícula `i` mor: s'atura el seu efecte enganxat; «Spawn Fx» (`c.mort`) amb «Spawn Chance» % [I fort] */
  private onDeath(i: number) {
    const st = this.attached.get(this.uid[i]);
    if (st) { st.dead = true; st.fx?.stop(); this.attached.delete(this.uid[i]); }
    const mort = this.c.mort;
    if (!mort || this.rand() * 100 >= num(this.p['Particle.Behavior.Particle Death.Spawn Chance'], 0, 100)) return;
    const at = this.worldPos(i, new THREE.Vector3());
    this.fx.spawnChild(mort, { k: 1, at: () => at }, () => undefined, () => this.fx.k);
  }

  private worldPos(i: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    return this.world ? out : this.fx.frame.apply(out);
  }

  /** T: temps de l'efecte; dt: pas. Torna si encara hi ha res viu. */
  update(T: number, dt: number, F: Frame, forces: Force[]): boolean {
    const c = this.c, p = this.p;
    if (p !== c.props && c.entrades) {
      // sense destí: el valor del fitxer (el prototip de `p` és c.props)
      const dd = this.fx.distance();
      if (dd !== null) { const d = dd / F.scale.x; for (const [k, v] of Object.entries(c.entrades)) if (v === 'Distance To Target') p[k] = d; }
    }
    const dur = Math.max(1e-3, c.t1 - c.t0);
    const active = T >= c.t0 && T <= c.t1 && !this.fx.ending;
    const u = Math.min(1, Math.max(0, (T - c.t0) / dur));
    if (this.kind !== 'ps') {
      // billboard / malla: una sola instància durant el component
      if (!active) { this.mesh!.visible = false; return T < c.t0; }
      if (this.kind === 'model') {
        // «Rotation / Life» (3 corbes, graus/s sobre la vida del component) integrada [I]
        const rl = vec3At(p['Scale And Rotation.Rotation / Life'], u);
        for (let a = 0; a < 3; a++) this.rotAcc[a] += rl[a] * dt;
      }
      this.n = 1;
      this.write(0, u, u, F, dt, T);
      return true;
    }
    // emissió
    if (active) {
      if (!this.started) {
        this.started = true;
        const n0 = Math.round(num(p['Emitter.Behavior.Initial Particle Count'], 0, 0, this.rand()));
        for (let i = 0; i < n0; i++) this.spawn(u, F);
        const warm = num(p['Warm Up Time'], 0, 0);
        if (warm > 0) for (let t = 0; t < warm; t += 1 / 30) this.sim(1 / 30, u, F, forces, T);
      }
      const rate = num(p['Emitter.Behavior.Emit Rate'], u, 0) * num(p['Emitter.Behavior.Emit Rate Modifier'], 0, 1);
      // «Emit Stutter» (%, 2–50 a les 36): intermitència; cada 1/30 s l'emissió s'atura amb aquesta probabilitat [I]
      const stut = num(p['Emitter.Behavior.Emit Stutter'], u, 0) / 100;
      const slot = Math.floor(T * 30);
      const paused = stut > 0 && rng(slot * 7919 + this.seed * 104729)() < stut;
      if (!paused) this.acc += Math.max(0, rate) * dt;
      while (this.acc >= 1) { this.acc -= 1; this.spawn(u, F); }
    } else if (this.started && T > c.t1 && !this.stopped) {
      this.stopped = true;
      // les de vida «infinita» moren amb el component [I]
      if (bool(p['Emitter.Behavior.Infinite Lifespan'])) while (this.n > 0) this.kill(this.n - 1);
    }
    this.sim(dt, u, F, forces, T);
    const cam = this.fx.camera();
    for (let i = 0; i < this.n; i++) this.write(i, this.age[i] / this.life[i], u, F, dt, T, cam);
    this.mesh!.visible = this.n > 0;
    (this.mesh!.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.flush();
    return this.n > 0 || T < c.t1 || this.attached.size > 0;
  }

  private sim(dt: number, u: number, F: Frame, forces: Force[], T: number) {
    const tr = this.c.pista ?? 0;
    for (let i = this.n - 1; i >= 0; i--) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); continue; }
      const o = i * 3;
      const pp = _v.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      const vv = _v2.set(this.vel[o], this.vel[o + 1], this.vel[o + 2]);
      // les forces només afecten els sistemes de la mateixa pista (Track) [V, §7]
      for (const f of forces) if ((f.c.pista ?? 0) === tr) applyForce(f, T, dt, pp, vv, this.world, F, this.rnd[i * 4 + 3], this, i);
      pp.addScaledVector(vv, dt);
      // Velocity Offset: velocitat afegida en la direcció d'emissió al llarg de la vida [I, §1.4]
      const vo = this.p['Particle.Appearance.Velocity Offset'];
      if (vo !== undefined) {
        const off = numR(vo, this.age[i] / this.life[i], 0, this.rnd[i * 4]) * dt * (this.world ? F.scale.x : 1);
        if (off) { pp.x += this.dir0[o] * off; pp.y += this.dir0[o + 1] * off; pp.z += this.dir0[o + 2] * off; }
      }
      this.pos[o] = pp.x; this.pos[o + 1] = pp.y; this.pos[o + 2] = pp.z;
      this.vel[o] = vv.x; this.vel[o + 1] = vv.y; this.vel[o + 2] = vv.z;
    }
    void u;
  }

  private write(i: number, lt: number, u: number, F: Frame, dt: number, T: number, cam: THREE.Camera | null = null) {
    const p = this.p, g = this.mesh!.geometry as THREE.InstancedBufferGeometry;
    const A = (k: string) => (g.attributes[k] as THREE.InstancedBufferAttribute).array as Float32Array;
    const iPos = A('iPos'), iScale = A('iScale'), iQuat = A('iQuat'), iColor = A('iColor'), iMisc = A('iMisc'), iDyn = A('iDyn');
    const ps = this.kind === 'ps';
    const P = ps ? 'Particle.Appearance.' : this.kind === 'model' ? 'Model Appearance.' : 'Appearance.';
    const S = 'System.Appearance.';
    const R0 = ps ? this.rnd[i * 4] : 0.5;
    // propietats amb dues corbes (mínim/màxim): l'aleatori de la partícula
    const num = (v: FxValue | undefined, t = 0, def = 0) => numR(v, t, def, R0);
    // color, alfa, brillantor
    grad(p[P + 'Color'], lt, _c);
    if (ps && bool(p['Particle.Appearance.Use Random Color']) && p['Particle.Appearance.Color']) grad(p['Particle.Appearance.Color'], R0, _c);
    if (ps) { grad(p[S + 'Color'], u, _c2); for (let k = 0; k < 4; k++) _c[k] *= _c2[k]; }
    const alpha = _c[3] * num(p[P + 'Alpha'], lt, 1);
    const br = num(p[P + 'Brightness'], lt, 1) * (ps ? num(p[S + 'Brightness'], u, 1) : 1) * FX_EXPOSURE.value;
    iColor.set([_c[0] * br, _c[1] * br, _c[2] * br, alpha], i * 4);
    // mida
    let sx: number, sy: number, sz: number;
    const k = F.scale.x;
    if (ps) {
      const us = num(p[P + 'Uniform Scale'], lt, 1) * num(p[S + 'Uniform Scale'], u, 1);
      const ap = num3(p[P + 'Axis Scale'], lt, 1, R0), as = num3(p[S + 'Axis Scale'], u, 1, R0);
      sx = us * num(p[P + 'Scale Modifier X'], 0, 1) * ap[0] * as[0];
      sy = us * num(p[P + 'Scale Modifier Y'], 0, 1) * ap[1] * as[1];
      sz = us * num(p[P + 'Scale Modifier Z'], 0, 1) * ap[2] * as[2];
    } else if (this.kind === 'model') {
      // «Axis Scale»: tres corbes X, Y, Z sobre la vida del component [V format; abans només la X, aplicada a Y]
      const SR = 'Scale And Rotation.';
      const us = num(p[SR + 'Uniform Scale'], u, 1);
      const as = num3(p[SR + 'Axis Scale'], u, 1);
      sx = us * num(p[SR + 'Scale Modifier X'], 0, 1) * as[0];
      sy = us * num(p[SR + 'Scale Modifier Y'], 0, 1) * as[1];
      sz = us * num(p[SR + 'Scale Modifier Z'], 0, 1) * as[2];
    } else if (this.kind === 'decal') {
      // caixa del decal: Dimensions × Uniform Scale (costat), projectada cap avall [I]
      const d = num(p['Appearance.Dimensions'], u, 1) * num(p['Appearance.Uniform Scale'], 0, 1);
      sx = sz = d; sy = num(p['Appearance.Distance'], 0, 1);
    } else {
      const sz0 = num(p['Appearance.Size'], u, 1) * num(p['Appearance.Uniform Scale'], 0, 1);
      sx = sy = sz = sz0;
    }
    // posició (món)
    const wp = _v;
    if (ps) {
      wp.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      if (!this.world) F.apply(wp);
      // «Scale By Particle Distance» / «Scale By Effect Distance»: la mida segons la distància a la càmera (de la
      // partícula o de l'origen de l'efecte): corba de Min a Max Distance (p. ex. 0,3 → 1 entre 1 i 10 m) [I fort: només
      // a efectes de mà i de prop, que així no omplen la pantalla als primers plans]
      if (cam) {
        const cp = _v3.setFromMatrixPosition(cam.matrixWorld);
        const sd = distScale(p, 'Scale By Particle Distance.', wp.distanceTo(cp) / k) * distScale(p, 'Scale By Effect Distance.', F.pos.distanceTo(cp) / k);
        sx *= sd; sy *= sd; sz *= sd;
      }
    } else {
      offsetAt(p, u, wp);
      const cs0 = num(p['Coordinate Space'], 0, 1) === 0 && this.kind === 'decal';
      if (cs0 && this.fixedAt) wp.copy(this.fixedAt);
      else {
        const loc = wp.clone();
        F.apply(wp);
        // «Snap To Ground» de les malles: l'origen a terra [I fort, pel nom]
        if (this.kind === 'model' && bool(p['Model Appearance.Snap To Ground'])) wp.y = groundY() + loc.y * k;
        if (cs0) this.fixedAt = wp.clone();
      }
      // el decal es projecta cap avall fins al terra (caixa de projecció «Distance» del joc) [I]: aquí es pinta al terra
      if (this.kind === 'decal') wp.y = FX_SOFT.value.x + 0.01;
    }
    // orientació
    // Render Style [I fort, §7]: 0 cara a la càmera; 1 alineat a un eix (malles: orientació; quadres: eix = velocitat o
    // Orientation, girat cap a la càmera); 2 dret, només gira sobre la vertical; 3 quadre pla amb normal = Orientation.
    // Billboard: «Facing» 0 = càmera, 1 = orientació fixa «Behavior.Orientation» (Euler, graus) [I fort, §1.6]
    const bbFixed = this.kind === 'bb' && num(p['Appearance.Facing'], 0, 0) === 1;
    const style = ps ? num(p['Particle.Appearance.Render Style'], 0, 0) : this.kind === 'model' || this.kind === 'decal' || bbFixed ? 1 : 0;
    const AA0 = 'Particle.Appearance.Render Options - Axis Aligned.';
    const mode = this.geoMesh || !ps ? (style === 0 && (ps || this.kind === 'bb') && !this.geoMesh ? 0 : 1)
      : style === 0 ? 0 : style === 3 ? 1 : style === 2 ? 2 : bool(p[AA0 + 'Align To Camera']) ? 2 : 1;
    const vel = _v2.set(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]);
    if (ps && !this.world) F.dir(vel);
    let q: THREE.Quaternion | null = null;
    let side: THREE.Vector3 | null = null;
    if (mode === 1) {
      const AA = AA0;
      const o = new THREE.Vector3(...vec3(p[AA + 'Orientation'], [0, 0, 1]));
      if (bbFixed) {
        q = F.quat.clone().multiply(eulerQ(vec3At(p['Behavior.Orientation'], u)));
      } else if (!ps) {
        if (this.kind === 'model') {
          // malla: Initial Rotation + Rotation (3 corbes, graus, vida del component) + Rotation / Life integrada; després
          // Pivot i Post Rotation (Euler fixos, 0 a les 36) [I: abans es llegia només la X i s'aplicava al voltant de Y]
          const ir = vec3At(p['Scale And Rotation.Initial Rotation'], u), rr = vec3At(p['Scale And Rotation.Rotation'], u);
          q = F.quat.clone().multiply(eulerQ([ir[0] + rr[0] + this.rotAcc[0], ir[1] + rr[1] + this.rotAcc[1], ir[2] + rr[2] + this.rotAcc[2]]));
          const pv = vec3(p['Scale And Rotation.Pivot Rotation']), po = vec3(p['Scale And Rotation.Post Rotation']);
          if (!isZero3(pv)) q.multiply(eulerQ(pv));
          if (!isZero3(po)) q.premultiply(eulerQ(po));
        } else {
          // decal: el gir «Appearance.Rotation» al voltant de la vertical. Es projecta al llarg d'«Appearance.Axis»
          // (0 −1 0 = cap avall en 2.730 de 2.881 decals del joc [V .lsfx]): del marc només en compta el gir al voltant
          // de la vertical. Amb la inclinació del marc (mà → destí), un decal de 20 m quedava mig sota terra [V captura]
          q = yawOnly(F.quat).multiply(new THREE.Quaternion().setFromAxisAngle(Y, num(p['Appearance.Rotation'], u, 0) * DEG));
        }
      } else if (!this.geoMesh && style === 1) {
        // quadre alineat a un eix, sense mirar la càmera: l'eix Y del quadre = velocitat o Orientation; «Use Random
        // Yaw» gira a l'atzar al voltant de l'eix; «Use Random Orientation» sense velocitat que mani: tot l'eix a
        // l'atzar (runes i vidres que cauen) [I fort, v6.96: vegeu randQuat]
        const byVel = bool(p[AA + 'Align To Velocity']) && vel.lengthSq() > 1e-8;
        const ax = byVel ? vel.clone().normalize()
          : (o.lengthSq() > 1e-8 ? o.normalize() : Y.clone()).applyQuaternion(F.quat);
        if (!byVel && bool(p[AA + 'Use Random Orientation'])) q = F.quat.clone().multiply(this.randQuat(i));
        else {
          q = rotTo(Y, ax);
          if (bool(p[AA + 'Use Random Orientation']) || bool(p[AA + 'Use Random Yaw'])) q.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, R0 * Math.PI * 2));
        }
      } else if (bool(p[AA + 'Align To Velocity']) && vel.lengthSq() > 1e-8) {
        q = new THREE.Quaternion().setFromUnitVectors(Z, vel.clone().normalize());
      } else {
        // malles: l'eix de referència és −Z (Orientation 0 0 −1 = la malla tal com és) [I: raig, cúpules i discos de ray_of_frost]
        q = o.lengthSq() > 1e-8 ? rotTo(this.geoMesh ? NZ : Z, o.normalize()) : new THREE.Quaternion();
        // «Use Random Orientation» (partícules): cada una amb una orientació a l'atzar fixa en néixer (anelles de
        // Cure Wounds a diferents inclinacions, roques de Thunderwave, fulles d'Entangle) [I fort, v6.96: vegeu randQuat]
        if (ps && bool(p[AA + 'Use Random Orientation'])) q.premultiply(this.randQuat(i));
        q.premultiply(F.quat);
        if (bool(p[AA + 'Use Random Yaw'])) q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, R0 * Math.PI * 2));
      }
      if (ps && this.geoMesh) {
        // malles de partícula: «Scale And Rotation.Rotation» (3 corbes, graus) i «Pivot Rotation» (Euler fix) giren la
        // malla dins del seu marc [I fort: Pivot Rotation només hi és tocat a malles, motor_lsfx.md §1.6]
        const rr = vec3At(p['Scale And Rotation.Rotation'], lt);
        if (!isZero3(rr)) q.multiply(eulerQ(rr));
        const pv = vec3(p['Scale And Rotation.Pivot Rotation']);
        if (!isZero3(pv)) q.multiply(eulerQ(pv));
      }
      iQuat.set([q.x, q.y, q.z, q.w], i * 4);
      // les malles s'estiren amb el marc (rajos)
      if (this.geoMesh) sz *= F.scale.z / k;
    } else if (mode === 2) {
      let ax: THREE.Vector3;
      if (style === 2) ax = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat);
      else if (bool(p[AA0 + 'Align To Velocity']) && vel.lengthSq() > 1e-8) ax = vel.clone().normalize();
      else ax = new THREE.Vector3(...vec3(p[AA0 + 'Orientation'], [0, 1, 0])).applyQuaternion(F.quat);
      iQuat.set([ax.x, ax.y, ax.z, 0], i * 4);
      if (cam) side = new THREE.Vector3().crossVectors(ax, _v3.setFromMatrixPosition(cam.matrixWorld).sub(wp)).normalize();
    }
    let rot = 0;
    if (ps) {
      const age = this.age[i];
      // graus; les velocitats de gir en voltes/s [I, §1.6]
      rot = (this.rot0[i * 2] + num(p[P + 'Rotation'], lt, 0) + (this.rot0[i * 2 + 1] + num(p[P + 'Rotation Speed'], lt, 0)) * 360 * age) * DEG;
    } else if (this.kind === 'bb' && !bbFixed) rot = vec3At(p['Behavior.Orientation'], u)[0] * DEG;
    // «Local Origin» (3 corbes, fraccions de la mida, vida de la partícula): el pivot. La Y dels quadres la fa el
    // vertex shader (iMisc.w); la X i la Z, i les tres de les malles, aquí [I fort, §1.4]
    const lo = ps ? num3(p['Particle.Appearance.Local Origin'], lt, 0, R0) : [0, 0, 0];
    if (ps && (lo[0] || lo[2] || (this.geoMesh && lo[1]))) {
      const ox = -lo[0] * sx * k, oy = this.geoMesh ? -lo[1] * sy * k : 0, oz = -lo[2] * sz * k;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const off = _v3.set(ox * cr - oy * sr, ox * sr + oy * cr, oz);
      if (mode === 1 && q) wp.add(off.applyQuaternion(q));
      else if (cam) {
        const e = cam.matrixWorld.elements;
        if (mode === 0) wp.add(new THREE.Vector3(e[0], e[1], e[2]).multiplyScalar(off.x)).add(new THREE.Vector3(e[4], e[5], e[6]).multiplyScalar(off.y)).add(new THREE.Vector3(e[8], e[9], e[10]).multiplyScalar(off.z));
        else if (side) wp.addScaledVector(side, ox).add(new THREE.Vector3(e[8], e[9], e[10]).multiplyScalar(oz));
      }
    }
    iPos.set([wp.x, wp.y, wp.z, rot], i * 4);
    iScale.set([sx * k, sy * k, sz * k, mode], i * 4);
    // efecte enganxat: segueix la partícula (amb la seva mida si «Attached Fx Inherits Scale»)
    if (ps && this.attached.size) {
      const st = this.attached.get(this.uid[i]);
      if (st) {
        st.at.copy(wp);
        if (vel.lengthSq() > 1e-8) st.fw.copy(vel).normalize();
        st.k = this.fx.k * (bool(p['Particle.Appearance.Attached Fx Inherits Scale']) ? Math.max(sx, sy, sz) : 1);
      }
    }
    // flipbook
    const FB = 'Particle.Appearance.Render Options - Flipbook.';
    let frame = 0;
    if (ps) {
      const cnt = (num(p[FB + 'Horizontal Image Count'], 0, 1) || 1) * (num(p[FB + 'Vertical Image Count'], 0, 1) || 1);
      if (bool(p[FB + 'Use Image Controller'])) frame = num(p[FB + 'Image Controller'], lt, 0) * (cnt - 1);
      else frame = this.frame0[i] + this.age[i] * num(p[FB + 'Frame Rate'], 0, 24);
    }
    // paràmetres dinàmics del material
    const MA = ps ? 'Material Appearance.' : this.kind === 'model' ? 'Model Appearance.' : 'Appearance.';
    // Dynamic Value: quatre corbes = canals X, Y, Z, W de vDyn [V .lsfx]; els antics «Modifier X..W» multipliquen [I]
    const dv = num4(p[MA + 'Dynamic Value'], bool(p['Material Appearance.Parameter Over EffectLife'], !ps) ? u : lt, 0, R0);
    iDyn.set([dv[0] * num(p[MA + 'Modifier X'], 0, 1), dv[1] * num(p[MA + 'Modifier Y'], 0, 1), dv[2] * num(p[MA + 'Modifier Z'], 0, 1), dv[3] * num(p[MA + 'Modifier W'], 0, 1)], i * 4);
    iMisc.set([frame, lt, R0, ps ? lo[1] : 0], i * 4);
    if (!ps) {
      this.mesh!.visible = true;
      g.instanceCount = 1;
      this.flush();
    }
    const un = this.fm!.mat.uniforms;
    un.uTime.value = T; un.uCompTime.value = T - this.c.t0;
    void dt;
  }
  geoMesh = false;
  /**
   * Orientació a l'atzar uniforme (Shoemake) de la partícula `i`, fixa en néixer (aleatoris 0–2 de la partícula).
   * «Use Random Orientation» i «Use Random Yaw» són dos camps diferents (bg3se `AspkParticleRenderStyle1.Flags`): el
   * gir al voltant de l'eix és el Yaw; l'Orientation, l'eix sencer [I fort: les malles amb només Random Orientation són
   * runes, roques i vidres (Thunderwave, Mage Armor); les anelles de Cure Wounds surten a inclinacions diferents al vídeo].
   */
  private randQuat(i: number): THREE.Quaternion {
    const u1 = this.rnd[i * 4], u2 = this.rnd[i * 4 + 1] * Math.PI * 2, u3 = this.rnd[i * 4 + 2] * Math.PI * 2;
    const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
    return new THREE.Quaternion(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3));
  }
  private flush() {
    const g = this.mesh!.geometry as THREE.InstancedBufferGeometry;
    for (const k of ['iPos', 'iScale', 'iQuat', 'iColor', 'iMisc', 'iDyn']) (g.attributes[k] as THREE.InstancedBufferAttribute).needsUpdate = true;
  }
  dispose() {
    for (const st of this.attached.values()) { st.dead = true; st.fx?.stop(); }
    this.attached.clear();
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    for (const k of ['iPos', 'iScale', 'iQuat', 'iColor', 'iMisc', 'iDyn']) g.deleteAttribute(k);
    g.dispose();
    this.fm?.mat.dispose();
    this.mesh = null;
  }
}

/** factor de mida per distància a la càmera (`<prefix>Min Distance`, `Max Distance`, `Scale`): corba de 0 (mín) a 1 (màx) */
function distScale(p: Record<string, FxValue>, pre: string, d: number): number {
  const sc = p[pre + 'Scale'];
  if (sc === undefined) return 1;
  const mn = num(p[pre + 'Min Distance'], 0, 0), mx = num(p[pre + 'Max Distance'], 0, 10000);
  if (mx <= mn) return num(sc, 1, 1);
  return num(sc, Math.min(1, Math.max(0, (d - mn) / (mx - mn))), 1);
}

/** només el gir al voltant de la vertical (Y) d'una orientació */
function yawOnly(q: THREE.Quaternion): THREE.Quaternion {
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return new THREE.Quaternion().setFromAxisAngle(Y, Math.hypot(f.x, f.z) < 1e-6 ? 0 : Math.atan2(f.x, f.z));
}

function rotTo(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
  // sentit contrari: mig tomb al voltant de Y (no a l'atzar)
  if (from.dot(to) < -0.9999) return new THREE.Quaternion().setFromAxisAngle(Math.abs(from.y) > 0.9 ? Z : Y, Math.PI);
  return new THREE.Quaternion().setFromUnitVectors(from, to);
}

/**
 * Forces del joc (bg3se `Aspk*ForceComponent`), a l'espai de l'efecte; corbes sobre la vida del component [I: fórmules a
 * motor_lsfx.md §4]. `Influence Radius` només compta amb `Influence Radius Applied` (mai a les 36) [V camp].
 *   Gravity: a = Acceleration · Direction.   Turbulence: a = Acceleration · soroll.   Radial: a = Acceleration · (p − c)/|p − c|,
 *   amb `Lock Distance Applied` la partícula queda a `Lock Distance` del centre (òrbita, amb un Vortex al costat).
 *   Vortex (`Rotation Axis`, `Spin Velocity` voltes/s): gira la posició (i la velocitat) al voltant de l'eix pel centre.
 *   Spin (`Spin Axis`, `Spin Velocity` voltes/s): gira la direcció de la velocitat [I].
 *   Drag (`Damping`, 3 corbes X/Y/Z): v_i ·= exp(−Damping_i · dt) als eixos de l'efecte (bg3se `DampingProperty`).
 *   Deflector (`Position`, `Normal`): pla; rebota amb el `Physical Material` de la partícula.
 */
function applyForce(f: Force, T: number, dt: number, p: THREE.Vector3, v: THREE.Vector3, world: boolean, F: Frame, r: number, d: Drawn, i: number) {
  const c = f.c, P = c.props;
  if (f.type !== 'Deflector' && (T < c.t0 || T > c.t1)) return;
  const u = Math.min(1, Math.max(0, (T - c.t0) / Math.max(1e-3, c.t1 - c.t0)));
  // posició i velocitat locals de la partícula (les forces són a l'espai de l'efecte, sense l'escala k)
  const lp = world ? F.local(p.clone()) : p.clone();
  const off = offsetAt(P, u, new THREE.Vector3());
  if (bool(P['Behavior.Influence Radius Applied']) && lp.distanceTo(off) > num(P['Behavior.Influence Radius'], u, 50)) return;
  const toWorldDir = (x: THREE.Vector3) => (world ? F.dir(x) : x);
  const toLocalVel = () => (world ? F.undir(v.clone()) : v.clone());
  const setVel = (lv: THREE.Vector3) => { v.copy(world ? F.dir(lv) : lv); };
  switch (f.type) {
    case 'GravityForce': case 'TurbulenceForce': case 'RadialForce': {
      const acc = num(P['Behavior.Acceleration'], u, 0);
      const dd = new THREE.Vector3();
      if (f.type === 'GravityForce') dd.set(...vec3(P['Behavior.Direction'], [0, -1, 0]));
      else if (f.type === 'TurbulenceForce') {
        const t = T * 1.7 + r * 10;
        dd.set(Math.sin(lp.y * 3.1 + t * 2.3) + Math.sin(lp.z * 1.7 + t), Math.sin(lp.z * 2.7 + t * 1.9) + Math.sin(lp.x * 1.3 - t),
          Math.sin(lp.x * 2.9 + t * 2.1) + Math.sin(lp.y * 1.9 + t * 0.7)).multiplyScalar(0.5);
      } else { dd.copy(lp).sub(off); if (dd.lengthSq() > 1e-8) dd.normalize(); }
      if (acc) v.add(toWorldDir(dd.multiplyScalar(acc * dt)));
      if (f.type === 'RadialForce' && bool(P['Behavior.Lock Distance Applied'])) {
        const L = num(P['Behavior.Lock Distance'], u, 1);
        const rel = lp.clone().sub(off);
        const len = rel.length();
        if (len > 1e-6) {
          rel.divideScalar(len);
          const lv = toLocalVel();
          lv.addScaledVector(rel, -lv.dot(rel));
          setVel(lv);
          const np = off.clone().addScaledVector(rel, L);
          p.copy(world ? F.apply(np) : np);
        }
      }
      return;
    }
    case 'VortexForce': case 'SpinForce': {
      const w = num(P['Behavior.Spin Velocity'], u, 0) * Math.PI * 2 * dt;
      if (!w) return;
      const ax = new THREE.Vector3(...vec3(P[f.type === 'VortexForce' ? 'Behavior.Rotation Axis' : 'Behavior.Spin Axis'], [0, 1, 0]));
      if (ax.lengthSq() < 1e-10) return;
      const q = new THREE.Quaternion().setFromAxisAngle(ax.normalize(), w);
      const lv = toLocalVel().applyQuaternion(q);
      setVel(lv);
      if (f.type === 'VortexForce') {
        const np = lp.sub(off).applyQuaternion(q).add(off);
        p.copy(world ? F.apply(np) : np);
      }
      return;
    }
    case 'DragForce': {
      const dmp = num3(P['Behavior.Damping'], u, 0);
      const lv = toLocalVel();
      lv.x *= Math.exp(-Math.max(0, dmp[0]) * dt); lv.y *= Math.exp(-Math.max(0, dmp[1]) * dt); lv.z *= Math.exp(-Math.max(0, dmp[2]) * dt);
      setVel(lv);
      return;
    }
    case 'Deflector': {
      const n = new THREE.Vector3(...vec3(P.Normal, [0, 1, 0]));
      if (n.lengthSq() < 1e-10) return;
      n.normalize();
      const pp = new THREE.Vector3(...vec3(P.Position)).multiply(new THREE.Vector3(num(P['Position Modifier X'], 0, 1), num(P['Position Modifier Y'], 0, 1), num(P['Position Modifier Z'], 0, 1)));
      const dist = lp.clone().sub(pp).dot(n);
      const lv = toLocalVel();
      const vn = lv.dot(n);
      if (dist >= 0 || vn >= 0) return;
      const dp = d.p;
      const bounce = num(dp['Physical Material.Bounce'], 0, 1), fric = num(dp['Physical Material.Friction'], 0, 0);
      const vt = lv.clone().addScaledVector(n, -vn).multiplyScalar(1 - Math.min(1, Math.max(0, fric)));
      setVel(vt.addScaledVector(n, -vn * bounce));
      const np = lp.addScaledVector(n, -dist);
      p.copy(world ? F.apply(np) : np);
      // «Lifetime Loss»: fracció de vida que es perd a cada xoc [I]
      const loss = num(dp['Physical Material.Lifetime Loss'], 0, 0);
      if (loss > 0) d.life[i] = Math.max(d.age[i] + 1e-3, d.life[i] - loss * d.life[i]);
      return;
    }
    default: return;
  }
}

/** càmera de l'escena per a les cintes (la posa qui renderitza: scene.userData.bg3fxCamera) */
function fxCamera(scene: THREE.Object3D): THREE.Camera | null {
  let s: THREE.Object3D = scene;
  while (s.parent) s = s.parent;
  return (s.userData as { bg3fxCamera?: THREE.Camera }).bg3fxCamera ?? null;
}
function sceneRoot(scene: THREE.Object3D): THREE.Object3D {
  let s: THREE.Object3D = scene;
  while (s.parent) s = s.parent;
  return s;
}

/** guany de proves de les llums (`?fxlight=<k>` a la URL); 1 per defecte */
let lightGain: number | null = null;
function fxLightGain(): number {
  if (lightGain === null) {
    const g = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('fxlight')) : 0;
    lightGain = g > 0 ? g : 1;
  }
  return lightGain;
}

/** Llums: un fons fix per escena (afegir/treure llums recompila els materials de three.js). */
function lightPool(scene: THREE.Object3D): THREE.PointLight[] {
  const root = sceneRoot(scene);
  const ud = root.userData as { bg3fxLights?: THREE.PointLight[] };
  if (!ud.bg3fxLights) {
    ud.bg3fxLights = Array.from({ length: FX_MAX_LIGHTS }, () => {
      const l = new THREE.PointLight(0xffffff, 0, 5, 2);
      l.userData.busy = false; l.name = 'bg3fx:light'; l.castShadow = false;
      root.add(l);
      return l;
    });
  }
  return ud.bg3fxLights;
}

/**
 * Llum d'efecte: color `Appearance.Color`, radi `Appearance.Radius` (m, amb «Modulate Light Template Radius»; radi de la
 * plantilla 1), intensitat `Appearance.Intensity` × 1000 de la plantilla × FX_LIGHT_UNITS, decaïment físic (quadrat)
 * [I fort radi / I unitats]. Posició: `Offset` + `Behavior.Position` (3 corbes); amb «Ignore Parent Rotation» (per
 * defecte) no gira amb l'os; `Coordinate Space` 0 = es queda on s'ha creat; parpelleig (`Flicker Amount`, `Flicker
 * Speed`) si «Override Light Template Flicker Speed».
 */
class Light {
  l: THREE.PointLight | null = null;
  private fixed: THREE.Vector3 | null = null;
  constructor(private c: FxComp, private scene: THREE.Object3D) {}
  update(T: number, F: Frame) {
    const c = this.c, P = c.props;
    const on = T >= c.t0 && T <= c.t1;
    if (on && !this.l) { this.l = lightPool(this.scene).find(l => !l.userData.busy) ?? null; if (this.l) this.l.userData.busy = true; }
    if (!this.l) return;
    if (!on) { this.release(); return; }
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    grad(P['Appearance.Color'], u, _c);
    if (bool(P['Appearance.Override Light Template Color'], true)) this.l.color.setRGB(_c[0], _c[1], _c[2]);
    else this.l.color.setRGB(0.5, 0.5, 0.5);   // plantilla: gris [V RootTemplates]
    let I = Math.max(0, num(P['Appearance.Intensity'], u, 1));
    if (bool(P['Behavior.Override Light Template Flicker Speed'])) {
      const amt = Math.min(1, Math.max(0, num(P['Appearance.Flicker Amount'], u, 0)));
      const sp = num(P['Behavior.Flicker Speed'], u, 0);
      const t = T * sp;
      I *= Math.max(0, 1 - amt * 0.5 * (1 + Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1.7)));
    }
    this.l.intensity = I * LIGHT_TEMPLATE_INTENSITY * FX_LIGHT_UNITS.value * fxLightGain() * F.scale.x * F.scale.x;
    const rad = num(P['Appearance.Radius'], u, 5);
    this.l.distance = (bool(P['Appearance.Modulate Light Template Radius'], true) ? rad : 1) * F.scale.x;
    this.l.decay = 2;
    if (num(P['Coordinate Space'], 0, 1) === 0 && this.fixed) { this.l.position.copy(this.fixed); return; }
    const o = offsetAt(P, u, _v);
    if (bool(P['Ignore Parent Rotation'], true)) this.l.position.copy(F.pos).addScaledVector(o, F.scale.x);
    else this.l.position.copy(F.apply(o));
    if (bool(P['Behavior.Snap To Ground'])) this.l.position.y = groundY() + o.y * F.scale.x;
    if (num(P['Coordinate Space'], 0, 1) === 0) this.fixed = this.l.position.clone();
  }
  release() { if (this.l) { this.l.intensity = 0; this.l.userData.busy = false; this.l = null; } }
}

/** Valors de postprocés d'un component (o de la suma dels actius), per al renderitzador. */
export interface FxPostDarken {
  /** color cap al qual es fosqueja l'entorn (lineal) */
  color: [number, number, number];
  /** 0..1 */
  opacity: number;
  /** distàncies (m) des del centre: [plena, s'acaba] */
  falloff: [number, number];
  /** centre (món): l'origen de l'efecte */
  center: THREE.Vector3;
  /** «Screen Aligned»: falloff en pantalla en lloc de l'espai */
  screenAligned: boolean;
}
export interface FxPostRadialBlur {
  center: THREE.Vector3;
  /** «Blur Scale» (0..1, llargada del difuminat en fracció de la distància al centre) */
  scale: number;
  opacity: number;
  /** «Range» (m): [mín, màx] */
  range: [number, number];
  edgesSharpness: number;
  screenAligned: boolean;
}
export interface FxPostGrading { hue: number; saturation: number; lightness: number }
export interface FxPostChromatic { intensity: number; saturation: number; opacity: number }
export interface FxPostState {
  darken: FxPostDarken | null;
  radialBlur: FxPostRadialBlur | null;
  grading: FxPostGrading | null;
  chromatic: FxPostChromatic | null;
}

/**
 * Component PostProcess (19 a les 36 màgies): Darken Environment, Radial Blur, Color Grading, Chromatic Aberration. Cada
 * mòdul només compta amb el seu `Enabled`; corbes sobre la vida del component [I]. El renderitzador hi accedeix amb
 * `fxPostProcess(scene)`.
 */
class PostProcess {
  state: FxPostState = { darken: null, radialBlur: null, grading: null, chromatic: null };
  constructor(private c: FxComp) {}
  update(T: number, F: Frame) {
    const c = this.c, P = c.props;
    const s = this.state;
    s.darken = s.radialBlur = s.grading = s.chromatic = null;
    if (T < c.t0 || T > c.t1) return;
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    if (bool(P['Darken Environment.Enabled'])) {
      grad(P['Darken Environment.Color'], u, _c);
      s.darken = {
        color: [_c[0], _c[1], _c[2]], opacity: Math.min(1, Math.max(0, num(P['Darken Environment.Opacity'], u, 1))),
        falloff: range(P['Darken Environment.Falloff'], u, 10).map(x => x * F.scale.x) as [number, number],
        center: F.pos.clone(), screenAligned: bool(P['Darken Environment.Screen Aligned']),
      };
    }
    if (bool(P['Radial Blur.Enabled'])) {
      const rg = P['Radial Blur.Range'];
      const r: [number, number] = rg && typeof rg === 'object' && 'mm' in rg ? range(rg, u, 0) : [0, num(rg, u, 10)];
      s.radialBlur = {
        center: F.pos.clone(), scale: num(P['Radial Blur.Blur Scale'], u, 0), opacity: Math.min(1, Math.max(0, num(P['Radial Blur.Opacity'], u, 1))),
        range: [r[0] * F.scale.x, r[1] * F.scale.x], edgesSharpness: num(P['Radial Blur.Edges Sharpness'], u, 0),
        screenAligned: bool(P['Radial Blur.Screen Aligned']),
      };
    }
    if (bool(P['Color Grading.Enabled'])) {
      s.grading = { hue: num(P['Color Grading.Hue'], u, 0), saturation: num(P['Color Grading.Saturation'], u, 1), lightness: num(P['Color Grading.Lightness'], u, 0) };
    }
    if (bool(P['Chromatic Aberration.Enabled'])) {
      s.chromatic = { intensity: num(P['Chromatic Aberration.Intensity'], u, 1), saturation: num(P['Chromatic Aberration.Saturation'], u, 1), opacity: num(P['Chromatic Aberration.Opacity'], u, 1) };
    }
  }
}

function postSet(scene: THREE.Object3D): Set<PostProcess> {
  const ud = sceneRoot(scene).userData as { bg3fxPost?: Set<PostProcess> };
  return ud.bg3fxPost ??= new Set();
}

/**
 * Postprocés actiu dels efectes del joc a l'escena, per al renderitzador (Scene3D / Models3DDev), cada fotograma:
 * fosc de l'entorn = el més opac; difuminat radial = el més fort (opacitat × escala); gradació = suma de to i
 * lluminositat, producte de saturació; aberració = la més intensa. Tot null si no n'hi ha cap.
 */
export function fxPostProcess(scene: THREE.Object3D): FxPostState {
  const out: FxPostState = { darken: null, radialBlur: null, grading: null, chromatic: null };
  for (const pp of postSet(scene)) {
    const s = pp.state;
    if (s.darken && (!out.darken || s.darken.opacity > out.darken.opacity)) out.darken = s.darken;
    if (s.radialBlur && (!out.radialBlur || s.radialBlur.opacity * s.radialBlur.scale > out.radialBlur.opacity * out.radialBlur.scale)) out.radialBlur = s.radialBlur;
    if (s.grading) out.grading = out.grading ? { hue: out.grading.hue + s.grading.hue, saturation: out.grading.saturation * s.grading.saturation, lightness: out.grading.lightness + s.grading.lightness } : { ...s.grading };
    if (s.chromatic && (!out.chromatic || s.chromatic.intensity * s.chromatic.opacity > out.chromatic.intensity * out.chromatic.opacity)) out.chromatic = s.chromatic;
  }
  return out;
}

/**
 * Cinta (Ribbon 2.0): punts que l'emissor deixa enrere (cada «Emit Distance» m o cada «Emit Rate» s), que viuen
 * «Particle Life» s; amplada Scale.Value × Modifier, color/alfa/brillantor sobre la vida del punt; sempre al món;
 * «Connect To Emitter» enganxa el cap a l'emissor [I fort, motor_lsfx.md §3 Ribbon]. Encarada a la càmera; amb «Use
 * Object Orientation», l'amplada va al llarg de l'eix X de l'efecte [I].
 */
class Ribbon {
  private pts: { p: THREE.Vector3; b: number; r: number }[] = [];
  private mesh: THREE.Mesh | null = null;
  private last = new THREE.Vector3();
  private lastT = -1;
  private cap = 0;
  constructor(private c: FxComp, private fx: FxInstance, private mat: FxMaterial | undefined) {}
  update(T: number, F: Frame, cam: THREE.Camera | null): boolean {
    const c = this.c, p = c.props;
    const life = Math.max(0.01, num(p['Lifetime.Particle Life'], 0, 0.3));
    const on = T >= c.t0 && T <= c.t1;
    const head = F.apply(new THREE.Vector3(...vec3(p.Offset)));
    const maxPts = Math.max(2, Math.min(400, num(p['Maximum Particle Count'], 0, 400)));
    if (on) {
      const byDist = num(p['Emission Behavior'], 0, 1) === 1;
      const k = F.scale.x;
      if (this.lastT < 0) { this.pts.push({ p: head.clone(), b: T, r: Math.random() }); this.last.copy(head); this.lastT = T; }
      else if (byDist) {
        const step = Math.max(0.005, num(p['Emit Distance'], 0, 0.2)) * k;
        // punts intermedis si l'emissor ha corregut molt en un fotograma (projectils ràpids)
        let d = this.last.distanceTo(head);
        while (d >= step && this.pts.length < maxPts) {
          this.last.lerp(head, step / d);
          this.pts.push({ p: this.last.clone(), b: T, r: Math.random() });
          d = this.last.distanceTo(head);
        }
      } else if (T - this.lastT >= Math.max(0.005, num(p['Emit Rate'], 0, 0.05))) {
        this.pts.push({ p: head.clone(), b: T, r: Math.random() }); this.last.copy(head); this.lastT = T;
      }
    }
    this.pts = this.pts.filter(q => T - q.b < life);
    if (this.pts.length > maxPts) this.pts.splice(0, this.pts.length - maxPts);
    const chain = this.pts.map(q => ({ ...q }));
    if (on && bool(p['Connect To Emitter'], true)) chain.push({ p: head, b: T, r: 0 });
    // cinta sense material (GUID que no és a cap banc, p. ex. les de la preparació d'Eldritch Blast: `mat_absent`): al joc
    // no es pinta, com els altres components sense material [I fort, petició d'agent 4: abans sortia negra]
    if (chain.length < 2 || !cam || !c.mat) { if (this.mesh) this.mesh.visible = false; return on || this.pts.length > 0; }
    this.build(chain, T, life, cam, F);
    return true;
  }
  private build(ch: { p: THREE.Vector3; b: number; r: number }[], T: number, life: number, cam: THREE.Camera, F: Frame) {
    const p = this.c.props, n = ch.length;
    if (!this.mesh || n > this.cap) {
      this.dispose();
      this.cap = Math.max(16, n * 2);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.cap * 6), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.cap * 4), 2).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('rColor', new THREE.BufferAttribute(new Float32Array(this.cap * 8), 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('rMisc', new THREE.BufferAttribute(new Float32Array(this.cap * 8), 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('rDyn', new THREE.BufferAttribute(new Float32Array(this.cap * 8), 4).setUsage(THREE.DynamicDrawUsage));
      const idx: number[] = [];
      for (let i = 0; i < this.cap - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setIndex(idx);
      const fm = makeMaterial(this.c.mat ?? this.c.nom, this.mat, 'ribbon', false);
      this.mesh = new THREE.Mesh(g, fm.mat);
      this.mesh.frustumCulled = false;
      this.mesh.userData.fm = fm;
      this.fx.root.add(this.mesh);
    }
    const g = this.mesh.geometry;
    const pos = g.attributes.position.array as Float32Array, uv = g.attributes.uv.array as Float32Array;
    const col = g.attributes.rColor.array as Float32Array, misc = g.attributes.rMisc.array as Float32Array, dyn = g.attributes.rDyn.array as Float32Array;
    const camPos = cam.getWorldPosition(new THREE.Vector3());
    const tc = num(p['Texcoord Type'], 0, 2), inv = bool(p['Invert Texcoord']);
    const mod = num(p['Scale.Modifier'], 0, 1);
    const objSide = bool(p['Orientation.Use Object Orientation']) ? new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat) : null;
    const t = new THREE.Vector3(), side = new THREE.Vector3(), toCam = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const q = ch[i];
      const lt = Math.min(1, Math.max(0, (T - q.b) / life));
      const a = ch[Math.min(n - 1, i + 1)].p, b = ch[Math.max(0, i - 1)].p;
      t.subVectors(a, b); if (t.lengthSq() < 1e-10) t.set(0, 1, 0);
      if (objSide) side.copy(objSide);
      else {
        toCam.subVectors(camPos, q.p);
        side.crossVectors(t, toCam).normalize();
      }
      const w = num(p['Scale.Value'], lt, 0.1) * mod * F.scale.x * 0.5;
      for (let s2 = 0; s2 < 2; s2++) {
        const v = i * 2 + s2, sg = s2 ? -1 : 1;
        pos[v * 3] = q.p.x + side.x * w * sg; pos[v * 3 + 1] = q.p.y + side.y * w * sg; pos[v * 3 + 2] = q.p.z + side.z * w * sg;
        // U: 0 cap → 1 cua (per índex) o per edat del punt (tipus 2) [I]
        let uu = tc === 2 ? lt : (n - 1 - i) / Math.max(1, n - 1);
        if (inv) uu = 1 - uu;
        uv[v * 2] = uu; uv[v * 2 + 1] = s2;
        grad(p['Color.Color'], lt, _c);
        const br = num(p['Color.Brightness'], lt, 1);
        col.set([_c[0] * br, _c[1] * br, _c[2] * br, num(p['Color.Alpha'], lt, 1)], v * 4);
        misc.set([lt, q.r, 0, 0], v * 4);
        const dv = num4(p['Dynamic Parameters.Value'], lt, 0);
        dyn.set([dv[0] * num(p['Dynamic Parameters.Modifier X'], 0, 1), dv[1] * num(p['Dynamic Parameters.Modifier Y'], 0, 1), dv[2] * num(p['Dynamic Parameters.Modifier Z'], 0, 1), dv[3] * num(p['Dynamic Parameters.Modifier W'], 0, 1)], v * 4);
      }
    }
    for (const k of ['position', 'uv', 'rColor', 'rMisc', 'rDyn']) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
    const un = (this.mesh.material as THREE.ShaderMaterial).uniforms;
    un.uTime.value = T; un.uCompTime.value = T - this.c.t0;
  }
  dispose() {
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh = null;
  }
}

/**
 * Capa (OverlayMaterial): les malles del personatge un altre cop amb el material de l'efecte. Color i alfa del component
 * (Dynamic Parameters.Color × Alpha) → uniforms uOvColor [I fort, capes.md §0.4].
 */
class Overlay {
  private fm: FxMat | null = null;
  private clones: THREE.Mesh[] = [];
  /** «Overlay Type» 1 = substitueix el material del personatge [I fort: els 245 casos són desaparicions —
   *  Invisible, Disintegrate, Death_Chasm, Wardrobe Dismiss/Spawn, TurnIntoBat, ShadowWalk—; 0 = capa a sobre (2.890);
   *  2 = armes i objectes (28)]: es posa el material de l'efecte a la malla mateixa i es torna l'original en acabar */
  private replaced = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private replace: boolean;
  constructor(private c: FxComp, private mat: FxMaterial | undefined, private body: (() => THREE.Object3D | null) | undefined) {
    this.replace = num(c.props['Overlay Type'], 0, 0) === 1;
  }
  update(T: number) {
    const c = this.c;
    const on = T >= c.t0 && T <= c.t1;
    if (!on) { if (this.clones.length || this.replaced.size) this.dispose(); return; }
    if (!this.clones.length && !this.replaced.size) this.attach();
    if (!this.fm) return;
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    grad(c.props['Dynamic Parameters.Color'], u, _c);
    const a = num(c.props['Dynamic Parameters.Alpha'], u, 1);
    const un = this.fm.mat.uniforms;
    const br = num(c.props['Dynamic Parameters.Brightness'], u, 1);
    (un.uOvColor.value as THREE.Vector4).set(_c[0] * br, _c[1] * br, _c[2] * br, (_c[3] ?? 1) * a);
    // Dynamic Value (4 corbes) × Modifier X..W → vDyn [V .lsfx]: el Fresnel de les capes en depèn (sense, capa plana)
    const dv = num4(c.props['Dynamic Parameters.Dynamic Value'], u, 0, 0.5);
    (un.uOvDyn.value as THREE.Vector4).set(
      dv[0] * num(c.props['Dynamic Parameters.Modifier X'], u, 1), dv[1] * num(c.props['Dynamic Parameters.Modifier Y'], u, 1),
      dv[2] * num(c.props['Dynamic Parameters.Modifier Z'], u, 1), dv[3] * num(c.props['Dynamic Parameters.Modifier W'], u, 1));
    un.uOvLife.value = u;
    un.uTime.value = T; un.uCompTime.value = T - c.t0;
  }
  private attach() {
    const b = this.body?.();
    if (!b) return;
    if (!this.fm) this.fm = makeMaterial(this.c.mat ?? this.c.nom, this.mat, 'overlay', true);
    const targets: THREE.Mesh[] = [];
    b.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !o.visible || o.userData.bg3fxOverlay || /^bg3fx:/.test(o.name)) return;
      targets.push(m);
    });
    if (this.replace) {
      for (const m of targets) { this.replaced.set(m, m.material); m.material = this.fm.mat; }
      return;
    }
    for (const m of targets) {
      let k: THREE.Mesh;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = m as THREE.SkinnedMesh;
        const s = new THREE.SkinnedMesh(sm.geometry, this.fm.mat);
        s.bindMode = sm.bindMode;
        s.bind(sm.skeleton, sm.bindMatrix);
        k = s;
      } else k = new THREE.Mesh(m.geometry, this.fm.mat);
      k.userData.bg3fxOverlay = true;
      k.frustumCulled = false;
      k.renderOrder = 2;
      m.add(k);
      this.clones.push(k);
    }
  }
  dispose() {
    for (const k of this.clones) k.removeFromParent();
    this.clones = [];
    for (const [m, orig] of this.replaced) if (m.material === this.fm?.mat) m.material = orig;
    this.replaced.clear();
  }
}

/** Una instància d'un efecte del joc en reproducció. Interfície Fx de vfx.ts. */
export class FxInstance {
  root = new THREE.Group();
  distance(): number | null { return this.o.distance?.() ?? null; }
  camera(): THREE.Camera | null { return fxCamera(this.scene); }
  get k(): number { return this.o.k; }
  ending = false;
  private t = 0;
  private T = 0;
  private drawn: Drawn[] = [];
  private forces: Force[] = [];
  private lights: Light[] = [];
  private overlays: Overlay[] = [];
  private ribbons: Ribbon[] = [];
  private posts: PostProcess[] = [];
  /** efectes fills: enganxats a partícules (Attached Fx) i de mort de partícula (Spawn Fx) */
  private children: FxInstance[] = [];
  frame: Frame;
  private ready = false;
  private dead = false;
  private releasedAt = -1;
  constructor(private scene: THREE.Object3D, private eff: FxEffect, private mats: Record<string, FxMaterial>,
    private meshes: Map<string, THREE.BufferGeometry | null>, private o: FxPlayOpts) {
    this.frame = new Frame(o, o.k);
    scene.add(this.root);
    this.root.name = 'bg3fx:' + eff.nom;
    // depuració (pàgina /dev/models3d?fxonly=<regex>): només els components que hi casen
    const only = (globalThis as { __bg3fxOnly?: string }).__bg3fxOnly;
    const neg = !!only && only.startsWith('!');
    const re = only ? new RegExp(neg ? only.slice(1) : only, 'i') : null;
    for (const [ci, c] of eff.comps.entries()) {
      const fam = c.mat ? mats[c.mat]?.font ?? '' : '';
      if (re && !/Force$|^Deflector$/.test(c.tipus) && re.test(`${eff.nom}#${ci}|${c.nom}|${c.mat ?? ''}|${c.malla ?? ''}|${fam}`) === neg) continue;
      if (c.tipus === 'ParticleSystem' || c.tipus === 'Billboard' || c.tipus === 'Decal' || (c.tipus === 'Model' && c.malla)) {
        const geo = c.tipus === 'Decal' ? DECAL : c.malla ? meshes.get(c.malla) ?? null : null;
        if (c.malla && !geo) continue;
        const d = new Drawn(c, this, c.mat ? mats[c.mat] : undefined, geo);
        d.geoMesh = !!geo;
        const er = emissorOf(c);
        const em = er ? meshes.get(er) : null;
        if (em) d.emitMesh = new EmitMesh(em);
        this.drawn.push(d);
      } else if (/Force$/.test(c.tipus) || c.tipus === 'Deflector') this.forces.push({ c, type: c.tipus });
      else if (c.tipus === 'Light') this.lights.push(new Light(c, scene));
      else if (c.tipus === 'Ribbon 2.0') this.ribbons.push(new Ribbon(c, this, c.mat ? mats[c.mat] : undefined));
      else if (c.tipus === 'OverlayMaterial' && o.body) this.overlays.push(new Overlay(c, c.mat ? mats[c.mat] : undefined, o.body));
      else if (c.tipus === 'PostProcess') { const pp = new PostProcess(c); this.posts.push(pp); postSet(scene).add(pp); }
    }
    this.ready = true;
  }

  /**
   * Efecte fill (enganxat a una partícula o de mort de partícula): es carrega a part i el porta aquesta instància. `k()`
   * dona l'escala de cada fotograma (Attached Fx Inherits Scale).
   */
  spawnChild(name: string, f: FxFrame & { k: number }, onReady: (fx: FxInstance) => void, k: () => number): void {
    if (this.children.length > 96) return;
    void loadEffect(name).then(L => {
      if (!L || this.dead) return;
      const fx = new FxInstance(this.scene, L.eff, L.mats, L.meshes, { ...f, k: k(), maxLife: 10 });
      fx.kScale = k;
      this.children.push(fx);
      onReady(fx);
    });
  }
  private kScale: (() => number) | null = null;

  /** temps de l'efecte a partir del rellotge (fases en bucle fins a `release`) */
  private effTime(w: number): number {
    const f = this.eff.fases;
    if (!f.length) return w;
    let acc = 0;
    for (let i = 0; i < f.length; i++) {
      const d = Math.max(1e-3, f[i].d);
      if (f[i].n === -1) {
        // `release` és al rellotge de qui crida (el mateix que `delay`, spell.ts: prepEnd, castEnd); `w` compta des
        // que comença l'efecte. Abans es comparava `w` amb `release` directament: un efecte que començava a la clau
        // VFX_Prepare_01 (0,63 s) es deixava anar 0,63 s tard (la pols de preparar de Thunderwave fins a llançar) [V codi]
        const rel = (this.o.release ?? Infinity) - (this.o.delay ?? 0);
        if (w - acc < rel - acc && (this.releasedAt < 0)) {
          if (w >= rel) { this.releasedAt = w; }
          else return acc + ((w - acc) % d);
        }
        if (this.releasedAt < 0) this.releasedAt = w;
        return acc + d + (w - this.releasedAt);
      }
      if (w < acc + d) return w;
      acc += d;
    }
    return w;
  }

  update(dt: number): boolean {
    if (this.dead) return false;
    this.t += dt;
    const w = this.t - (this.o.delay ?? 0);
    if (w < 0) return true;
    if (!this.ready) return true;
    if (this.kScale) { this.o.k = this.kScale(); this.frame.k = this.o.k; }
    if (!this.frame.update(dt)) return w < 1;
    const T = this.effTime(w);
    // pas de simulació: el del rellotge. A la fase en bucle T torna enrere a cada volta (abans el pas hi valia 0: les
    // partícules d'un bucle de 0,1 s envellien i naixien un terç menys); en deixar anar el bucle T salta endavant
    // fins al final de la fase (sense fer-ne un pas llarg) [V codi, v6.96]
    const tdt = T >= this.T ? Math.min(T - this.T, dt) : dt;
    this.T = T;
    if (this.o.maxLife !== undefined && w > this.o.maxLife) this.ending = true;
    let alive = false;
    for (const d of this.drawn) alive = d.update(T, Math.min(tdt, 0.1), this.frame, this.forces) || alive;
    for (const l of this.lights) l.update(this.ending ? Infinity : T, this.frame);
    for (const ov of this.overlays) ov.update(this.ending ? Infinity : T);
    for (const pp of this.posts) pp.update(this.ending ? Infinity : T, this.frame);
    for (const r of this.ribbons) alive = r.update(this.ending ? Infinity : T, this.frame, fxCamera(this.scene)) || alive;
    this.children = this.children.filter(ch => ch.update(dt));
    const live = alive || this.children.length > 0 || (!this.ending && T < this.lastEnd());
    if (!live) this.dispose();
    return live;
  }

  private lastEnd(): number {
    let e = 0;
    for (const c of this.eff.comps) if (c.tipus !== 'Sound' && c.tipus !== 'PostProcess' && !/Force$/.test(c.tipus) && c.tipus !== 'Deflector') e = Math.max(e, c.t1);
    return Math.min(e, this.eff.durada || e);
  }

  /** deixa anar (fase en bucle) o acaba tot */
  stop(): void { this.ending = true; }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    for (const d of this.drawn) d.dispose();
    for (const l of this.lights) l.release();
    for (const ov of this.overlays) ov.dispose();
    for (const r of this.ribbons) r.dispose();
    const ps = postSet(this.scene);
    for (const pp of this.posts) ps.delete(pp);
    for (const ch of this.children) ch.dispose();
    this.children = [];
    this.root.removeFromParent();
  }
}

/** Carrega (una sola vegada) un efecte amb tot el que necessita: materials i malles (també les dels emissors). */
export interface FxLoaded { eff: FxEffect; mats: Record<string, FxMaterial>; meshes: Map<string, THREE.BufferGeometry | null> }
const loaded = new Map<string, Promise<FxLoaded | null>>();
export function loadEffect(name: string): Promise<FxLoaded | null> {
  let p = loaded.get(name);
  if (!p) {
    p = (async () => {
      const [eff, mats] = await Promise.all([loadFxEffect(name), loadFxMaterials()]);
      if (!eff) return null;
      const meshes = new Map<string, THREE.BufferGeometry | null>();
      const rels = new Set<string>();
      for (const c of eff.comps) { if (c.malla) rels.add(c.malla); const er = emissorOf(c); if (er) rels.add(er); }
      await Promise.all([...rels].map(async m => meshes.set(m, await fxMesh(m))));
      return { eff, mats, meshes };
    })();
    loaded.set(name, p);
  }
  return p;
}

export function playLoaded(scene: THREE.Object3D, L: FxLoaded, o: FxPlayOpts): FxInstance {
  return new FxInstance(scene, L.eff, L.mats, L.meshes, o);
}

export { numMax };
