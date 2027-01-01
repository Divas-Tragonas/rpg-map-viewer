/**
 * Reproductor d'efectes del joc (v6.95): reprodueix un .lsfx sencer (exportat per tools/divas3d/export_fx.py) amb els
 * seus components — sistemes de partícules (quadres, malles, espurnes), billboards, malles, llums, forces, deflectors i
 * postprocés — i els materials traduïts dels shaders del joc (material.ts). Semàntica de les propietats:
 * docs/3d-bg3-lsfx.md §7 i docs/3d/bg3fx/motor_lsfx.md (cada regla hi és marcada [V] verificada o [I] suposada).
 * Simulació a la CPU, dibuix instanciat (una crida per component). Les propietats que no es llegeixen són a la llista
 * justificada de src/lib/__tests__/bg3fxProps.test.ts.
 */
import * as THREE from 'three';
import { bool, grad, gradRaw, num, num as numR, num2, num3, num4, numMax, range, vec3, vec3At, type FxValue } from './curves';
import { fxMesh, loadFxEffect, loadFxLights, loadFxMaterials, type FxComp, type FxEffect, type FxLightTemplate, type FxMaterial } from './data';
import { patch as patchCloth } from '../clothRender';
import { makeMaterial, FX_SOFT, FX_MAX_LIGHTS, type FxMat } from './material';
import type { FxMatSpec } from './materials/contract';

/** Multiplicador global de la brillantor HDR del joc → pantalla (sense el tonemapping del joc) [I]. */
export const FX_EXPOSURE = { value: 1 };

/**
 * Força de les llums dels efectes: radiància (lineal de three.js, el que entra al tonemapping) d'una paret blanca encarada
 * a la llum, a 1 m, per unitat d'`Appearance.Intensity` amb la plantilla normal (Intensity 1000) [V mesurat als vídeos de
 * fire_bolt, ray_of_frost, cure_wounds i lightning: 4–5; docs/3d-bg3-lsfx.md §7.2]. No depèn de l'exposició: les llums dels
 * efectes ja són en les unitats del buffer pre-exposat (`PreExpose` de la plantilla) [I fort], i per això al joc es veuen
 * igual de fortes de dia que de nit. (Abans es comparaven amb el sol, 90.000, i de dia no es veien: 600–1.000 cops menys.)
 */
export const FX_LIGHT_J = { value: 4.5 };
/** Plantilla `VFX_PointLight_Template_FXLight_01`, la de gairebé totes les llums dels efectes [V RootTemplates]. */
const LIGHT_TEMPLATE: FxLightTemplate = { n: 'VFX_PointLight_Template_FXLight_01', I: 1000, R: 1 };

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
  /** segons des que comença l'efecte (sense comptar `delay`) en què es deixa anar la fase en bucle (PlayCount −1) */
  release?: number;
  /** segons des que comença: sense bucle, para d'emetre; amb bucle, el deixa anar com a molt aquí i fa la sortida sencera */
  maxLife?: number;
  /** es queda mentre torni cert (una àrea que el DM no ha esborrat del mapa); quan no, es deixa anar */
  stay?: () => boolean;
  /** el personatge sobre el qual es pinten les capes (OverlayMaterial) */
  body?: () => THREE.Object3D | null;
}

/**
 * Temps de l'efecte (on és a la seva línia de temps) quan fa `w` s que ha començat. Cada fase ocupa un tram de la línia i
 * es toca PlayCount cops; −1 = en bucle fins que es deixa anar (`release`, s des de l'inici), i llavors segueix per la
 * sortida («Lead in / Loop / Lead out») [V, motor_lsfx.md §5].
 */
export function phaseTime(fases: { d: number; n: number }[], w: number, release = Infinity): number {
  let line = 0, clock = 0;   // on comença la fase, a la línia de temps i al rellotge
  for (const f of fases) {
    const d = Math.max(1e-3, f.d);
    const end = f.n === -1 ? Math.max(clock, release) : clock + d * Math.max(1, f.n);
    if (w < end) return line + ((w - clock) % d);
    line += d; clock = end;
  }
  return line + (w - clock);
}

/**
 * Segons que triga a veure's un material des que comença el component. Al vídeo del joc, l'Ona de tro dessatura l'escena i
 * treu l'anella al fotograma 46 i la cortina de fum no surt fins al 50, ja a uns 4 m i lila [V mesurat]; les dades la
 * fan començar alhora i, en aquests quatre fotogrames, és un llençol blanc (brillantor 10) damunt de qui llança. El motiu
 * no és a les dades [I: el joc encara carregava la malla]: és l'únic cas i no se n'ha de fer una regla.
 */
const SEEN_AFTER: Record<string, number> = { VFX_Static_Thunderwave_01: 4 / 30 };

/** Bucles de fins a 0,2 s: no són un batec, són la manera del joc d'aguantar l'efecte fins que el deixen anar. */
const HOLD_LOOP = 0.2;
/** L'efecte s'aguanta (té un bucle curt i encara no l'han deixat anar): les seves capes no s'esvaeixen (vegeu `Overlay.update`). */
export function isHeld(fases: { d: number; n: number }[], w: number, release: number): boolean {
  return w < release && fases.some(f => f.n === -1 && f.d <= HOLD_LOOP);
}

type SurfaceEff = Pick<FxEffect, 'durada' | 'superficie'>;
/** `FadeInSpeed` i `FadeOutSpeed` de la plantilla. Sense els camps, 3: al vídeo de Grease el toll surt en un terç de segon [V mesurat]. */
function fadeSpeed(eff: SurfaceEff, k: 'FadeInSpeed' | 'FadeOutSpeed'): number { const x = Number(eff.superficie?.[k]); return x > 0 ? x : 3; }

/**
 * Quant hi ha d'una superfície del joc (0..1) a T s: puja `FadeInSpeed` per segon i baixa `FadeOutSpeed` per segon fins al
 * final [V camps de SurfaceTemplate (bg3se); I que siguin per segon].
 */
export function surfaceFade(eff: SurfaceEff, T: number): number {
  return Math.max(0, Math.min(1, T * fadeSpeed(eff, 'FadeInSpeed'), (eff.durada - T) * fadeSpeed(eff, 'FadeOutSpeed')));
}

/** Temps d'una superfície quan fa `w` s que hi és: s'espera just abans d'esvair-se fins que la deixen anar (`release`). */
export function surfaceTime(eff: SurfaceEff, w: number, release: number): number {
  const out = Math.max(0, eff.durada - 1 / fadeSpeed(eff, 'FadeOutSpeed'));
  return w < release ? Math.min(w, out) : out + (w - release);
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
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _c = [1, 1, 1, 1], _c2 = [1, 1, 1, 1], _e = new THREE.Euler();
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), NZ = new THREE.Vector3(0, 0, -1);

/** Euler del joc en graus → quaternió. Ordre XYZ [I: gairebé tots els casos de les dades giren un sol eix]. */
function eulerQ(r: [number, number, number], out = new THREE.Quaternion()): THREE.Quaternion {
  return out.setFromEuler(_e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ'));
}
const isZero3 = (r: [number, number, number]) => !r[0] && !r[1] && !r[2];

/** alçada del terra (la mateixa que fan servir les partícules toves i els decals) */
const groundY = () => FX_SOFT.value.x;

/** posició de cada canal de pintat del joc (RenderChannel de bg3se), del fons cap endavant: Default, Background, NearBackground,
 *  Foreground, NearForeground, SeparateAlpha */
const CHANNEL_DEPTH = [0, -2, -1, 2, 1, 0];
/** les capes del cos, abans que els altres efectes: el que hi ha davant del cos les tapa, i el que hi ha darrere ja no es veu */
const OVERLAY_ORDER = -1000;
/**
 * `renderOrder` d'una peça. Els discos de fons (`…_PrepareBackground_…`, a 34 de les 36 màgies) són del canal Background i van
 * darrere de les estrelles i les espurnes que tenen al mateix lloc: pintats en l'ordre dels components, el centre opac del
 * disc els feia un forat rodó (els dards de Magic Missile) [V nom i vídeo del joc; canal del material: export_fx.py].
 * La refracció, abans que tot (contract.ts refracts); els de la passada de l'escena, damunt del mapa i la seva ombra i a sota
 * de la capa 2D (Scene3D, 1) i dels halos (2). `order` = «Render Order» de l'emissor.
 */
export function drawOrder(spec: Pick<FxMatSpec, 'scene' | 'refracts'>, name: string | null | undefined, mat: Pick<FxMaterial, 'canal'> | undefined, order = 0): number {
  if (spec.scene) return 0.5 + 0.01 * Math.max(-20, Math.min(20, order));
  if (spec.refracts) return 2 * OVERLAY_ORDER + order;
  // sense el canal (dades exportades abans de la v6.98), pel nom
  const canal = mat?.canal ?? (name?.includes('Background') ? 1 : 0);
  return 10 + 300 * (CHANNEL_DEPTH[canal] ?? 0) + order;
}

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

/** dades de cada partícula */
const INST = ['iPos', 'iScale', 'iQuat', 'iColor', 'iMisc', 'iDyn'];
/** atributs que la malla no porta, fets un sol cop: els comparteixen totes les peces que la fan servir */
const filler = (base: THREE.BufferGeometry, k: string, size: number, v: number) =>
  (base.userData[k] ??= new THREE.BufferAttribute(new Float32Array(base.attributes.position.count * size).fill(v), size)) as THREE.BufferAttribute;

function instGeo(base: THREE.BufferGeometry, n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  if (base.attributes.texcoord_1 && !base.attributes.uv1) g.setAttribute('uv1', base.attributes.texcoord_1);
  if (!g.attributes.uv1 && g.attributes.uv) g.setAttribute('uv1', g.attributes.uv);
  if (!g.attributes.color) g.setAttribute('color', filler(base, 'fxWhite', 4, 1));
  if (!g.attributes.normal) g.setAttribute('normal', filler(base, 'fxNoNormal', 3, 0));
  for (const k of INST) {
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
  /** gir del marc en néixer, per a les peces que es queden al món: un cop emeses ja no giren amb la mà */
  quat0: Float32Array;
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
  /** «Infinite Lifespan»: la partícula viu tant com el component i les seves corbes van amb el temps del component, no amb
   *  l'edat [I fort: als glifs en bucle de Bless, Entangle i Fireball l'altiplà de l'opacitat cau just a la finestra del
   *  bucle, motor_lsfx.md §5] */
  private inf: boolean;
  constructor(public c: FxComp, private fx: FxInstance, mat: FxMaterial | undefined, geo: THREE.BufferGeometry | null) {
    this.p = c.props;
    this.inf = bool(c.props['Emitter.Behavior.Infinite Lifespan']);
    this.kind = c.tipus === 'ParticleSystem' ? 'ps' : c.tipus === 'Billboard' ? 'bb' : c.tipus === 'Decal' ? 'decal' : 'model';
    this.rand = rng(seedN++ * 7919);
    const maxN = this.kind === 'ps' ? num(this.p['Emitter.Behavior.Maximum Particle Count'], 0, 64) : 1;
    this.cap = Math.max(1, Math.min(2048, maxN | 0));
    this.pos = new Float32Array(this.cap * 3); this.vel = new Float32Array(this.cap * 3); this.dir0 = new Float32Array(this.cap * 3);
    this.age = new Float32Array(this.cap); this.life = new Float32Array(this.cap);
    this.rnd = new Float32Array(this.cap * 4); this.rot0 = new Float32Array(this.cap * 2); this.frame0 = new Float32Array(this.cap);
    this.uid = new Int32Array(this.cap); this.quat0 = new Float32Array(this.cap * 4);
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
    this.mesh.renderOrder = drawOrder(this.fm.spec, c.mat, mat, num(this.p['Emitter.Behavior.Render Order'], 0, 0));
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
    // a dins del volum, el RADI és uniforme (no l'àrea): més espès al centre [V: les flames de terra de Fireball i l'anell de
    // Detectar pensaments, §1.1; l'esfera i el con, per analogia]
    const rr = () => (surf ? 1 : R());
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
        const r = num(p['Emitter.Cylinder.Radius'], u, 1) * rr();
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
        const r = R1 * (r0 + (1 - r0) * R());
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
    F.quat.toArray(this.quat0, i * 4);
    this.age[i] = 0;
    this.uid[i] = uidN++;
    this.life[i] = this.inf ? Infinity : Math.max(0.01, num(p['Emitter.Behavior.Lifespan'], u, 1, R()));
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
    this.quat0.copyWithin(i * 4, j * 4, j * 4 + 4);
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

  /** temps normalitzat (0–1) de la vida de la partícula `i`; `u`, el del component */
  private lifeT(i: number, u: number): number { return this.inf ? u : Math.min(1, this.age[i] / this.life[i]); }

  private worldPos(i: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    return this.world ? out : this.fx.frame.apply(out);
  }

  /** T: temps de l'efecte (torna enrere dins d'un bucle); dt: pas de temps real. Torna si encara hi ha res viu. */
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
      const slot = Math.floor(this.fx.clock * 30);
      const paused = stut > 0 && rng(slot * 7919 + this.seed * 104729)() < stut;
      if (!paused) this.acc += Math.max(0, rate) * dt;
      while (this.acc >= 1) { this.acc -= 1; this.spawn(u, F); }
    } else if (this.started && !this.stopped && (T > c.t1 || this.fx.ending)) {
      this.stopped = true;
      // les de vida infinita moren amb el component
      if (this.inf) while (this.n > 0) this.kill(this.n - 1);
    }
    this.sim(dt, u, F, forces, T);
    const cam = this.fx.camera();
    for (let i = 0; i < this.n; i++) this.write(i, this.lifeT(i, u), u, F, dt, T, cam);
    this.mesh!.visible = this.n > 0;
    (this.mesh!.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.flush();
    return this.n > 0 || this.attached.size > 0 || (T < c.t1 && !this.fx.ending);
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
      for (const f of forces) if ((f.c.pista ?? 0) === tr) applyForce(f, T, this.lifeT(i, u), this.fx.clock, dt, pp, vv, this.world, F, this.rnd[i * 4 + 3], this, i);
      pp.addScaledVector(vv, dt);
      // Velocity Offset: velocitat afegida al llarg de la vida, cap on va la partícula en aquell moment (les forces la giren);
      // quieta, cap on ha sortit [I fort, §1.4: mesurat al vídeo de Detectar pensaments]
      const vo = this.p['Particle.Appearance.Velocity Offset'];
      if (vo !== undefined) {
        const off = numR(vo, this.lifeT(i, u), 0, this.rnd[i * 4]) * dt * (this.world ? F.scale.x : 1);
        const l = off ? vv.length() : 0;
        if (l > 1e-6) pp.addScaledVector(vv, off / l);
        else if (off) { pp.x += this.dir0[o] * off; pp.y += this.dir0[o + 1] * off; pp.z += this.dir0[o + 2] * off; }
      }
      this.pos[o] = pp.x; this.pos[o + 1] = pp.y; this.pos[o + 2] = pp.z;
      this.vel[o] = vv.x; this.vel[o + 1] = vv.y; this.vel[o + 2] = vv.z;
    }
  }

  private write(i: number, lt: number, u: number, F: Frame, dt: number, T: number, cam: THREE.Camera | null = null) {
    const p = this.p, g = this.mesh!.geometry as THREE.InstancedBufferGeometry;
    const A = (k: string) => (g.attributes[k] as THREE.InstancedBufferAttribute).array as Float32Array;
    const iPos = A('iPos'), iScale = A('iScale'), iQuat = A('iQuat'), iColor = A('iColor'), iMisc = A('iMisc'), iDyn = A('iDyn');
    const ps = this.kind === 'ps';
    const P = ps ? 'Particle.Appearance.' : this.kind === 'model' ? 'Model Appearance.' : 'Appearance.';
    const S = 'System.Appearance.';
    // Les InstanceVisual d'una superfície són instàncies d'un sol dibuix al joc: el shader en treu els aleatoris de
    // l'SV_InstanceID (VATF, FOR_0_vs l.1-12). Aquí cada cel·la és un component; l'aleatori porta el número de la cel·la
    // com a id / 4093 (la convenció de particules.ts) [V asm; I l'ordre de les cel·les]. Amb 0,5 per a totes, les 21
    // boires del núvol pudent anaven sincronitzades (la mateixa vida, mida i fotograma).
    const inst = !ps && this.c.superficie === 'InstanceVisual' ? /_(\d+)$/.exec(this.c.nom ?? '') : null;
    const R0 = ps ? this.rnd[i * 4] : inst ? Number(inst[1]) / 4093 : 0.5;
    // propietats amb dues corbes (mínim/màxim): l'aleatori de la partícula
    const num = (v: FxValue | undefined, t = 0, def = 0) => numR(v, t, def, R0);
    // color, alfa, brillantor
    // els colors de tot el que es pinta amb un material hi van tal com són al fitxer (vegeu curves.ts)
    gradRaw(p[P + 'Color'], lt, _c);
    if (ps && bool(p['Particle.Appearance.Use Random Color']) && p['Particle.Appearance.Color']) gradRaw(p['Particle.Appearance.Color'], R0, _c);
    if (ps) { gradRaw(p[S + 'Color'], u, _c2); for (let k = 0; k < 4; k++) _c[k] *= _c2[k]; }
    const unseen = T - this.c.t0 < (SEEN_AFTER[this.c.mat ?? ''] ?? 0) - 1e-3;
    const alpha = unseen ? 0 : _c[3] * num(p[P + 'Alpha'], lt, 1) * (this.c.superficie ? this.fx.surfaceFade(T) : 1);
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
      // caixa del decal: Dimensions (dues corbes: amplada i llargada) × Uniform Scale, projectada cap avall [I]
      const [w, h] = num2(p['Appearance.Dimensions'], u, 1), us = num(p['Appearance.Uniform Scale'], 0, 1);
      sx = w * us; sz = h * us; sy = num(p['Appearance.Distance'], 0, 1);
    } else {
      // Billboard: les dues corbes de «Size» són AMPLADA i ALÇADA, no un mínim i un màxim: als 5.241 del joc la segona no és
      // mai 0 (a les propietats mín./màx. ho és la meitat de les vegades) i al 86 % és igual que la primera [V dades]. Al
      // vídeo de Grease, els raigs que pugen del terra són un quadre estret i alt; fent-ne la mitjana omplien la pantalla
      const [w, h] = num2(p['Appearance.Size'], u, 1), us = num(p['Appearance.Uniform Scale'], 0, 1);
      sx = sz = w * us; sy = h * us;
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
    // marc de l'orientació: el de l'efecte o, si la peça s'ha quedat al món, el que tenia en néixer
    const Q = ps && this.world ? _q3.fromArray(this.quat0, i * 4) : F.quat;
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
      } else {
        // peces de partícula (malles i quadres)
        const lliure = bool(p[AA + 'Use Random Orientation']), alineat = bool(p[AA + 'Align To Velocity']);
        const ref = this.geoMesh ? NZ : Z;
        if (alineat) {
          // «Align To Velocity»: l'eix Y de la peça va cap on es mou (`heading`). El que diu «Orientation» gira la peça
          // abans, dins del seu marc: a les malles, −Z → Orientation. Comprovat amb el joc: l'anell de ray_of_frost
          // (disc de normal Y, sortida 0 0 −1) envolta el raig, el disc de Vanish (normal Z, sortida 1 0 0) queda dret
          // de cara, els cons d'alè (sortida 0 1 0, quiets) apunten endavant i la cúpula de la fletxa d'àcid mira cap
          // d'on ve la fletxa. Abans era Z → velocitat i, quieta, només Orientation: anell pla i raigs de llum a terra
          const d = this.heading(i, vel, F).applyQuaternion(_q.copy(Q).invert());
          q = Q.clone().multiply(rotTo(Y, d));
          if (lliure || bool(p[AA + 'Use Random Yaw'])) q.multiply(_q.setFromAxisAngle(Y, R0 * Math.PI * 2));
          // quadres de l'estil 1: l'eix llarg ja és Y i «Orientation» no hi compta [I]
          if ((this.geoMesh || style !== 1) && o.lengthSq() > 1e-8) q.multiply(rotTo(ref, o.normalize()));
        } else if (lliure) {
          // «Use Random Orientation»: cada peça, girada a l'atzar del tot. Al joc les dues cintes de Cure Wounds
          // tenen inclinacions diferents; amb la mateixa orientació es tapaven i se'n veia una de sola
          q = Q.clone().multiply(randomQuat(this.rnd[i * 4 + 1], this.rnd[i * 4 + 2], this.rnd[i * 4 + 3]));
        } else if (!this.geoMesh && style === 1) {
          // quadre alineat a un eix, sense mirar la càmera: l'eix Y del quadre = Orientation [I, motor_lsfx.md §1.6]
          const ax = (o.lengthSq() > 1e-8 ? o.normalize() : Y.clone()).applyQuaternion(Q);
          q = rotTo(Y, ax);
          if (bool(p[AA + 'Use Random Yaw'])) q.premultiply(_q.setFromAxisAngle(ax, R0 * Math.PI * 2));
        } else {
          // malles: l'eix de referència és −Z (Orientation 0 0 −1 = la malla tal com és) [I: raig, cúpules i discos de ray_of_frost]
          q = o.lengthSq() > 1e-8 ? rotTo(ref, o.normalize()) : new THREE.Quaternion();
          q.premultiply(Q);
          if (bool(p[AA + 'Use Random Yaw'])) q.multiply(_q.setFromAxisAngle(Z, R0 * Math.PI * 2));
        }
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
      if (style === 2) ax = new THREE.Vector3(0, 1, 0).applyQuaternion(Q);
      else if (bool(p[AA0 + 'Align To Velocity'])) ax = this.heading(i, vel, F);
      else ax = new THREE.Vector3(...vec3(p[AA0 + 'Orientation'], [0, 1, 0])).applyQuaternion(Q);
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
    // vertex shader (iMisc.w); la X i la Z, i les tres de les malles, aquí [I fort, §1.4]. Als quadres de cara a la càmera la Z
    // positiva els hi ACOSTA, en metres: la bola de vanish (0,8) tapa el cos al vídeo del joc [V el sentit]; al revés quedava
    // 2,6 m darrere i el terra la tallava en recte. En fraccions de la mida, els «Sundog» de Guiding Bolt (Z 2, mides de 9 a
    // 29 m) anirien a 19–58 m, sempre darrere de la càmera [I fort que són metres]
    const lo = ps ? num3(p['Particle.Appearance.Local Origin'], lt, 0, R0) : [0, 0, 0];
    if (ps && (lo[0] || lo[2] || (this.geoMesh && lo[1]))) {
      const ox = -lo[0] * sx * k, oy = this.geoMesh ? -lo[1] * sy * k : 0, oz = -lo[2] * sz * k;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const off = _v3.set(ox * cr - oy * sr, ox * sr + oy * cr, oz);
      if (mode === 1 && q) wp.add(off.applyQuaternion(q));
      else if (cam) {
        const e = cam.matrixWorld.elements;
        if (mode === 0) wp.add(new THREE.Vector3(e[0], e[1], e[2]).multiplyScalar(off.x)).add(new THREE.Vector3(e[4], e[5], e[6]).multiplyScalar(off.y)).add(new THREE.Vector3(e[8], e[9], e[10]).multiplyScalar(lo[2] * k));
        else if (side) wp.addScaledVector(side, ox).add(new THREE.Vector3(e[8], e[9], e[10]).multiplyScalar(lo[2] * k));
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
    // el temps dels shaders és global (cb13[0].x) i no torna mai enrere: el rellotge, no el temps de l'efecte
    const un = this.fm!.mat.uniforms;
    un.uTime.value = this.fx.epoch + this.fx.clock; un.uCompTime.value = T - this.c.t0;
    void dt;
  }
  /**
   * Cap on va una peça «Align To Velocity» (món, unitària): la seva velocitat o, si està quieta, la direcció amb què
   * surt de l'emissor. Moltes peces alineades del joc tenen velocitat 0 i només «Emit Velocity Axis»: el raig de llum
   * de Stinking Cloud (eix 0 1 0, Orientation 0 0 −1) puja dret al joc.
   */
  private heading(i: number, vel: THREE.Vector3, F: Frame): THREE.Vector3 {
    const d = new THREE.Vector3();
    if (vel.lengthSq() > 1e-12) d.copy(vel);
    else {
      d.fromArray(this.dir0, i * 3);
      if (!this.world) F.dir(d);
    }
    return d.lengthSq() > 1e-12 ? d.normalize() : d.set(0, 1, 0);
  }
  geoMesh = false;
  private flush() {
    const g = this.mesh!.geometry as THREE.InstancedBufferGeometry;
    for (const k of INST) (g.attributes[k] as THREE.InstancedBufferAttribute).needsUpdate = true;
  }
  dispose() {
    for (const st of this.attached.values()) { st.dead = true; st.fx?.stop(); }
    this.attached.clear();
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    // s'alliberen les dades de les partícules; la malla la comparteixen altres peces (i el pròxim llançament) i es queda a la GPU
    for (const k of Object.keys(g.attributes)) if (!INST.includes(k)) g.deleteAttribute(k);
    g.index = null;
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

/** gir uniforme a l'atzar a partir de tres nombres de 0 a 1 (Shoemake) */
function randomQuat(a: number, b: number, c: number): THREE.Quaternion {
  const r1 = Math.sqrt(1 - a), r2 = Math.sqrt(a), t1 = 2 * Math.PI * b, t2 = 2 * Math.PI * c;
  return new THREE.Quaternion(Math.sin(t1) * r1, Math.cos(t1) * r1, Math.sin(t2) * r2, Math.cos(t2) * r2);
}

function rotTo(from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion {
  // sentit contrari: mig tomb al voltant de Y (no a l'atzar)
  if (from.dot(to) < -0.9999) return new THREE.Quaternion().setFromAxisAngle(Math.abs(from.y) > 0.9 ? Z : Y, Math.PI);
  return new THREE.Quaternion().setFromUnitVectors(from, to);
}

/**
 * Forces del joc (bg3se `Aspk*ForceComponent`), a l'espai de l'efecte [I: fórmules a motor_lsfx.md §4]. El valor de la força
 * va sobre l'EDAT de cada partícula (`lt`) [V: mesurat a Detectar pensaments: les espurnes s'obren i tornen]; el centre i
 * l'abast, sobre la vida del component. `Influence Radius` només compta amb `Influence Radius Applied` (mai a les 36) [V camp].
 *   Gravity: a = Acceleration · Direction.   Turbulence: a = Acceleration · soroll.   Radial: a = Acceleration · (p − c)/|p − c|,
 *   amb `Lock Distance Applied` la partícula queda a `Lock Distance` del centre (òrbita, amb un Vortex al costat).
 *   Vortex (`Rotation Axis`, `Spin Velocity` voltes/s): gira la posició (i la velocitat) al voltant de l'eix pel centre.
 *   Spin (`Spin Axis`, `Spin Velocity` voltes/s): gira la direcció de la velocitat [I].
 *   Drag (`Damping`, 3 corbes X/Y/Z): v_i ·= exp(−Damping_i · dt) als eixos de l'efecte (bg3se `DampingProperty`).
 *   Deflector (`Position`, `Normal`): pla; rebota amb el `Physical Material` de la partícula.
 */
function applyForce(f: Force, T: number, lt: number, clock: number, dt: number, p: THREE.Vector3, v: THREE.Vector3, world: boolean, F: Frame, r: number, d: Drawn, i: number) {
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
      const acc = numR(P['Behavior.Acceleration'], lt, 0, r);
      const dd = new THREE.Vector3();
      if (f.type === 'GravityForce') dd.set(...vec3(P['Behavior.Direction'], [0, -1, 0]));
      else if (f.type === 'TurbulenceForce') {
        const t = clock * 1.7 + r * 10;
        dd.set(Math.sin(lp.y * 3.1 + t * 2.3) + Math.sin(lp.z * 1.7 + t), Math.sin(lp.z * 2.7 + t * 1.9) + Math.sin(lp.x * 1.3 - t),
          Math.sin(lp.x * 2.9 + t * 2.1) + Math.sin(lp.y * 1.9 + t * 0.7)).multiplyScalar(0.5);
      } else { dd.copy(lp).sub(off); if (dd.lengthSq() > 1e-8) dd.normalize(); }
      if (acc) v.add(toWorldDir(dd.multiplyScalar(acc * dt)));
      if (f.type === 'RadialForce' && bool(P['Behavior.Lock Distance Applied'])) {
        const L = numR(P['Behavior.Lock Distance'], lt, 1, r);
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
      const w = numR(P['Behavior.Spin Velocity'], lt, 0, r) * Math.PI * 2 * dt;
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
      const dmp = num3(P['Behavior.Damping'], lt, 0, r);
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
      if (loss > 0 && d.life[i] < Infinity) d.life[i] = Math.max(d.age[i] + 1e-3, d.life[i] - loss * d.life[i]);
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

/** Una llum d'efecte encesa aquest fotograma, per a la composició (materials/hdr.ts). */
export interface FxLitLight {
  /** posició (món) */
  pos: THREE.Vector3;
  /** color lineal × J (radiància d'una paret blanca encarada, a 1 unitat de distància) */
  rgb: [number, number, number];
  /** radi on s'apaga (món) */
  radius: number;
  /** «FlatFalloff» de la plantilla: sense 1/d² */
  flat: boolean;
}

/** llums dels efectes vius de l'escena */
function lightSet(scene: THREE.Object3D): Set<Light> {
  const ud = sceneRoot(scene).userData as { bg3fxLights?: Set<Light> };
  return ud.bg3fxLights ??= new Set();
}

/**
 * Llum d'efecte: color `Appearance.Color` (o el de la plantilla sense «Override Light Template Color»), radi
 * `Appearance.Radius` × el de la plantilla (1 m), intensitat `Appearance.Intensity` × la de la plantilla. No és cap llum de
 * three.js: la posa la composició amb la profunditat de l'escena (materials/hdr.ts), que també il·lumina el mapa.
 * Posició: `Offset` + `Behavior.Position` (3 corbes); amb «Ignore Parent Rotation» (per defecte) no gira amb l'os;
 * `Coordinate Space` 0 = es queda on s'ha creat; parpelleig (`Flicker Amount`, `Flicker Speed`) si «Override Light
 * Template Flicker Speed».
 */
class Light {
  /** la llum d'aquest fotograma; null = apagada */
  lit: FxLitLight | null = null;
  private out: FxLitLight = { pos: new THREE.Vector3(), rgb: [0, 0, 0], radius: 1, flat: false };
  private fixed: THREE.Vector3 | null = null;
  private tpl: FxLightTemplate;
  constructor(private c: FxComp, templates?: Record<string, FxLightTemplate>) {
    const id = c.props['Appearance.Light UUID'];
    this.tpl = (typeof id === 'string' ? templates?.[id] : undefined) ?? LIGHT_TEMPLATE;
  }
  update(T: number, clock: number, F: Frame) {
    const c = this.c, P = c.props, tpl = this.tpl, L = this.out;
    this.lit = null;
    if (!(T >= c.t0 && T <= c.t1)) return;
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    grad(P['Appearance.Color'], u, _c);
    const rgb = bool(P['Appearance.Override Light Template Color'], true) ? _c : tpl.c ?? [0.5, 0.5, 0.5];   // plantilla: gris [V RootTemplates]
    let I = Math.max(0, num(P['Appearance.Intensity'], u, 1));
    if (bool(P['Behavior.Override Light Template Flicker Speed'])) {
      const amt = Math.min(1, Math.max(0, num(P['Appearance.Flicker Amount'], u, 0)));
      const sp = num(P['Behavior.Flicker Speed'], u, 0);
      const t = clock * sp;
      I *= Math.max(0, 1 - amt * 0.5 * (1 + Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1.7)));
    }
    // sempre es calcula la posició: «Coordinate Space» 0 la fixa el primer fotograma, encara que el color comenci negre
    const k = F.scale.x;
    if (num(P['Coordinate Space'], 0, 1) === 0 && this.fixed) L.pos.copy(this.fixed);
    else {
      const o = offsetAt(P, u, _v), oy = o.y;
      if (bool(P['Ignore Parent Rotation'], true)) L.pos.copy(F.pos).addScaledVector(o, k);
      else L.pos.copy(F.apply(o));
      if (bool(P['Behavior.Snap To Ground'])) L.pos.y = groundY() + oy * k;
      if (num(P['Coordinate Space'], 0, 1) === 0) this.fixed = L.pos.clone();
    }
    // J/d² en metres del joc: amb l'escena a escala k, × k²
    const J = FX_LIGHT_J.value * (tpl.I / LIGHT_TEMPLATE.I) * I * fxLightGain() * (tpl.pla ? 1 : k * k);
    for (let i = 0; i < 3; i++) L.rgb[i] = rgb[i] * J;
    const rad = num(P['Appearance.Radius'], u, 5);
    L.radius = (bool(P['Appearance.Modulate Light Template Radius'], true) ? rad * tpl.R : tpl.R) * k;
    L.flat = !!tpl.pla;
    if (L.radius > 0 && Math.max(L.rgb[0], L.rgb[1], L.rgb[2]) > 1e-4) this.lit = L;
  }
}

/** Valors de postprocés d'un component (o de la suma dels actius), per al renderitzador. */
export interface FxPostDarken {
  /** color (lineal) que MULTIPLICA l'entorn: blanc = res (materials/hdr.ts) */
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
  /** llums dels efectes enceses (fins a FX_MAX_LIGHTS, les més fortes) */
  lights: FxLitLight[];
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
  state: Omit<FxPostState, 'lights'> = { darken: null, radialBlur: null, grading: null, chromatic: null };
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
        // sense valor a les dades, 50 m: a ray_of_frost el fons de la imatge (15–20 m) encara es fosqueja un 70 % [V mesurat]
        falloff: range(P['Darken Environment.Falloff'], u, 50).map(x => x * F.scale.x) as [number, number],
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

/** valor d'una propietat pel final del nom (els grups del davant canvien d'un component a l'altre) */
const propLike = (P: FxComp['props'], re: RegExp) => P[Object.keys(P).find(k => re.test(k)) ?? ''];

/**
 * Component CameraShake (el porten 30 de les 36 màgies, al flaix de la mà i a l'impacte): la càmera tremola mentre dura.
 * `Shake Strength`: metres que es mou la càmera de costat i amunt [I: als 14 vídeos del joc on tremola són 2–18 cm, i es mou tot
 * el fotograma alhora]; `Shake Vibration Frequency`: canvis de direcció per segon [I: 20–35 als vídeos, per l'autocorrelació];
 * `Falloff Start-End`: distància de la càmera a l'efecte (m) on comença a minvar i on ja no arriba.
 */
/**
 * Metres de càmera per unitat de `Shake Strength`. Les dades del joc porten 15–122 (no són metres: amb 1 m per unitat la
 * càmera sortia desenes de metres i els fotogrames quedaven buits). Font: ajustada amb l'impacte de Fireball (122) perquè
 * doni els 0,18 m mesurats al vídeo del joc [I: una sola mesura; Lightning (50) en dona 0,075, al vídeo ≈ 0,03].
 */
const SHAKE_M = 0.0015;
/** topall del desplaçament de la càmera (m): cap tremolor no pot treure l'escena del quadre [I] */
const SHAKE_MAX = 0.2;
class Shake {
  /** tremolor d'aquest fotograma, sense la distància (m) */
  x = 0; y = 0;
  readonly pos = new THREE.Vector3();
  readonly falloff: [number, number] | null;
  private phase = 0;
  private a = [0, 0]; private b = [0, 0];
  private rnd = rng(seedN++);
  constructor(private c: FxComp) {
    const f = propLike(c.props, /falloff/i);
    this.falloff = f && typeof f === 'object' && 'r' in f ? f.r : Array.isArray(f) && f.length === 2 ? [f[0], f[1]] : null;
    this.roll();
  }
  private roll(): void { this.a = this.b; this.b = [this.rnd() * 2 - 1, this.rnd() * 2 - 1]; }
  update(T: number, dt: number, F: Frame): void {
    const c = this.c;
    this.x = this.y = 0;
    if (T < c.t0 || T > c.t1) return;
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    this.phase += dt * Math.max(0, num(propLike(c.props, /frequency/i), u, 30));
    // com a molt un tomb per fotograma: amb la pestanya aturada no s'acumulen
    if (this.phase >= 1) { this.phase %= 1; this.roll(); }
    const s = Math.max(-SHAKE_MAX, Math.min(SHAKE_MAX, num(propLike(c.props, /strength/i), u, 0) * SHAKE_M));
    this.x = s * (this.a[0] + (this.b[0] - this.a[0]) * this.phase);
    this.y = s * (this.a[1] + (this.b[1] - this.a[1]) * this.phase);
    this.pos.copy(F.pos);
  }
}

function shakeSet(scene: THREE.Object3D): Set<Shake> {
  const ud = sceneRoot(scene).userData as { bg3fxShake?: Set<Shake> };
  return ud.bg3fxShake ??= new Set();
}

/** Tremolor de càmera dels efectes d'ara (m, a la dreta i amunt de la càmera), o null si no n'hi ha. */
export function fxCameraShake(scene: THREE.Object3D, eye: THREE.Vector3): { x: number; y: number } | null {
  let x = 0, y = 0;
  for (const s of shakeSet(scene)) {
    if (!s.x && !s.y) continue;
    const [a, b] = s.falloff ?? [0, 0], d = s.pos.distanceTo(eye);
    const k = b > a ? Math.min(1, Math.max(0, (b - d) / (b - a))) : 1;
    x += s.x * k; y += s.y * k;
  }
  return x || y ? { x, y } : null;
}

/** Pinta amb la càmera moguda pel tremolor dels efectes i la torna al seu lloc: apuntar i posar els noms es fa amb la càmera quieta. */
export function withFxShake(scene: THREE.Object3D, camera: THREE.Camera, still: boolean, draw: () => void): void {
  const s = still ? null : fxCameraShake(scene, camera.position);
  if (!s) { draw(); return; }
  const at = camera.position.clone();
  camera.translateX(s.x); camera.translateY(s.y);
  camera.updateMatrixWorld();
  draw();
  camera.position.copy(at);
  camera.updateMatrixWorld();
}

/**
 * Llums i postprocés actius dels efectes del joc a l'escena, per al renderitzador (Scene3D / Models3DDev), cada fotograma:
 * llums = les FX_MAX_LIGHTS més fortes; fosc de l'entorn = el més opac; difuminat radial = el més fort (opacitat × escala); gradació = suma de to i
 * lluminositat, producte de saturació; aberració = la més intensa. Llista buida i tot null si no n'hi ha cap.
 */
export function fxPostProcess(scene: THREE.Object3D): FxPostState {
  const out: FxPostState = { lights: [], darken: null, radialBlur: null, grading: null, chromatic: null };
  for (const l of lightSet(scene)) if (l.lit) out.lights.push(l.lit);
  // la més forta primer: el que il·lumina a mig radi (els materials il·luminats només en miren les primeres)
  const power = (l: FxLitLight) => Math.max(l.rgb[0], l.rgb[1], l.rgb[2]) * Math.min(1, l.radius * l.radius);
  if (out.lights.length > 1) out.lights.sort((a, b) => power(b) - power(a));
  if (out.lights.length > FX_MAX_LIGHTS) out.lights.length = FX_MAX_LIGHTS;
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
  /** T: temps de l'efecte (si el component és actiu); els punts neixen i moren amb el rellotge, que no torna enrere */
  update(T: number, F: Frame, cam: THREE.Camera | null): boolean {
    const c = this.c, p = c.props;
    const life = Math.max(0.01, num(p['Lifetime.Particle Life'], 0, 0.3));
    const on = T >= c.t0 && T <= c.t1;
    T = this.fx.clock;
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
    if (chain.length < 2 || !cam) { if (this.mesh) this.mesh.visible = false; return on || this.pts.length > 0; }
    this.build(chain, T, life, cam, F);
    return true;
  }
  private fm: FxMat | null = null;
  /** la malla amb lloc per a `n` punts */
  ensure(n: number): THREE.Mesh {
    if (this.mesh && n <= this.cap) return this.mesh;
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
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
    const fm = this.fm ??= makeMaterial(this.c.mat ?? this.c.nom, this.mat, 'ribbon', false);
    this.mesh = new THREE.Mesh(g, fm.mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = drawOrder(fm.spec, this.c.mat, this.mat);
    this.mesh.userData.fm = fm;
    this.fx.root.add(this.mesh);
    return this.mesh;
  }
  private build(ch: { p: THREE.Vector3; b: number; r: number }[], T: number, life: number, cam: THREE.Camera, F: Frame) {
    const p = this.c.props, n = ch.length, mesh = this.ensure(n);
    const g = mesh.geometry;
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
        gradRaw(p['Color.Color'], lt, _c);
        const br = num(p['Color.Brightness'], lt, 1);
        col.set([_c[0] * br, _c[1] * br, _c[2] * br, num(p['Color.Alpha'], lt, 1)], v * 4);
        misc.set([lt, q.r, 0, 0], v * 4);
        const dv = num4(p['Dynamic Parameters.Value'], lt, 0);
        dyn.set([dv[0] * num(p['Dynamic Parameters.Modifier X'], 0, 1), dv[1] * num(p['Dynamic Parameters.Modifier Y'], 0, 1), dv[2] * num(p['Dynamic Parameters.Modifier Z'], 0, 1), dv[3] * num(p['Dynamic Parameters.Modifier W'], 0, 1)], v * 4);
      }
    }
    for (const k of ['position', 'uv', 'rColor', 'rMisc', 'rDyn']) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
    mesh.visible = true;
    const un = (mesh.material as THREE.ShaderMaterial).uniforms;
    un.uTime.value = T; un.uCompTime.value = T;
  }
  dispose() {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh = null;
    this.fm?.mat.dispose();
    this.fm = null;
  }
}

/**
 * Capa (OverlayMaterial): les malles del personatge un altre cop amb el material de l'efecte. Color i alfa del component
 * (Dynamic Parameters.Color × Alpha) → uniforms uOvColor [I fort, capes.md §0.4].
 */
class Overlay {
  /** un material per cada material del personatge: la capa hi llegeix les seves textures */
  private fms = new Map<THREE.Material, FxMat>();
  private clones: THREE.Mesh[] = [];
  /** «Overlay Type» 1 = substitueix el material del personatge [I fort: els 245 casos són desaparicions —
   *  Invisible, Disintegrate, Death_Chasm, Wardrobe Dismiss/Spawn, TurnIntoBat, ShadowWalk—; 0 = capa a sobre (2.890);
   *  2 = armes i objectes (28)]: es posa el material de l'efecte a la malla mateixa i es torna l'original en acabar */
  private replaced = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private replace: boolean;
  /** el màxim d'alfa i de brillantor a què ha arribat la capa mentre l'efecte s'aguanta */
  private peakA = 0;
  private peakB = 0;
  constructor(private c: FxComp, private mat: FxMaterial | undefined, private body: (() => THREE.Object3D | null) | undefined) {
    this.replace = num(c.props['Overlay Type'], 0, 0) === 1;
  }
  /**
   * `held`: l'efecte s'aguanta amb un bucle curt. La corba de sortida del component pot caure dins del bucle
   * (VFX_Status_Invisible_Overlay_01: 0,48 → 0,04 cada 0,1 s) i, llegida tal com és, el contorn fa pampallugues 10 cops per
   * segon; al vídeo del joc és fix i ple [V mesurat]. Mentre s'aguanta, la capa no baixa del que ja ha arribat a tenir.
   */
  update(T: number, clock: number, held = false) {
    const c = this.c;
    const on = T >= c.t0 && T <= c.t1;
    if (!on) {
      this.peakA = this.peakB = 0;
      if (this.clones.length || this.replaced.size) this.dispose();
      return;
    }
    if (!this.clones.length && !this.replaced.size) this.attach();
    if (!this.fms.size) return;
    const u = (T - c.t0) / Math.max(1e-3, c.t1 - c.t0);
    gradRaw(c.props['Dynamic Parameters.Color'], u, _c);
    let a = num(c.props['Dynamic Parameters.Alpha'], u, 1), br = num(c.props['Dynamic Parameters.Brightness'], u, 1);
    if (held) { a = this.peakA = Math.max(this.peakA, a); br = this.peakB = Math.max(this.peakB, br); }
    // Dynamic Value (4 corbes) × Modifier X..W → vDyn [V .lsfx]: el Fresnel de les capes en depèn (sense, capa plana)
    const dv = num4(c.props['Dynamic Parameters.Dynamic Value'], u, 0, 0.5);
    const dyn = ['X', 'Y', 'Z', 'W'].map((e, i) => dv[i] * num(c.props[`Dynamic Parameters.Modifier ${e}`], u, 1));
    for (const { mat } of this.fms.values()) {
      const un = mat.uniforms;
      (un.uOvColor.value as THREE.Vector4).set(_c[0] * br, _c[1] * br, _c[2] * br, (_c[3] ?? 1) * a);
      (un.uOvDyn.value as THREE.Vector4).fromArray(dyn);
      un.uOvLife.value = u;
      un.uTime.value = clock; un.uCompTime.value = T - c.t0;
    }
  }
  /**
   * El material de l'efecte per a una malla, amb les textures del personatge que hi posa el joc: l'alfa (`basemap_RGBA`),
   * perquè la capa respecti els forats del cabell i les fulles [V: totes les capes la llegeixen; sense, els plans del cabell
   * es pintaven sencers], i el relleu (`normalmap`), perquè la vora clara segueixi els plecs i les costures (`fxCosN`).
   */
  private materialFor(m: THREE.Mesh): THREE.ShaderMaterial {
    const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    let fm = this.fms.get(orig);
    if (!fm) {
      fm = makeMaterial(this.c.mat ?? this.c.nom, this.mat, 'overlay', true);
      const un = fm.mat.uniforms, nrm = orig.normalMap;
      if ((orig.alphaTest > 0 || orig.transparent) && orig.map && un.t_basemap_RGBA && un.u_has_basemap_RGBA) {
        un.t_basemap_RGBA.value = orig.map; un.u_has_basemap_RGBA.value = 1;
      }
      if (nrm && nrm.channel === 0) {
        un.uFxCosNrm.value = nrm;
        // sense tangents a la malla, GLTFLoader ja ha girat el verd (normalScale.y = −1); `fxTangent` el gira ell
        const k = orig.normalScale, tan = !!m.geometry.attributes.tangent;
        (un.uFxCosK.value as THREE.Vector2).set(k.x, tan ? k.y : -k.y);
      }
      // roba simulada (clothRender.ts): la malla visible barreja la pell amb la posició de la roba; la capa ha de fer el
      // mateix o queda a la posició de la pell sola (el vestit del mag sortia com un llençol blanc opac amb la invisibilitat)
      const on = orig.userData.clothOn as { value: number } | undefined;
      if (on) patchCloth(fm.mat, on);
      this.fms.set(orig, fm);
    }
    return fm.mat;
  }
  /** les malles del personatge que la capa cobreix */
  private targets(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    this.body?.()?.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !o.visible || o.userData.bg3fxOverlay || /^bg3fx:/.test(o.name)) return;
      out.push(m);
    });
    return out;
  }
  /** còpia d'una malla del personatge (amb el mateix esquelet) pintada amb el material de l'efecte */
  private clone(m: THREE.Mesh): THREE.Mesh {
    let k: THREE.Mesh;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = m as THREE.SkinnedMesh;
      const s = new THREE.SkinnedMesh(sm.geometry, this.materialFor(sm));
      s.bindMode = sm.bindMode;
      s.bind(sm.skeleton, sm.bindMatrix);
      k = s;
    } else k = new THREE.Mesh(m.geometry, this.materialFor(m));
    k.userData.bg3fxOverlay = true;
    k.frustumCulled = false;
    // «Overlay Priority» [V .lsfx]: la capa de més prioritat es pinta a sobre. Hold Person: la dessaturació (20, color d'escena
    // amb opacitat 1) anava després del contorn (21) i l'esborrava
    k.renderOrder = OVERLAY_ORDER + num(this.c.props['Overlay Priority'], 0, 0);
    return k;
  }
  private attach() {
    const targets = this.targets();
    if (this.replace) {
      for (const m of targets) { const mat = this.materialFor(m); this.replaced.set(m, m.material); m.material = mat; }
      return;
    }
    for (const m of targets) {
      const k = this.clone(m);
      m.add(k);
      this.clones.push(k);
    }
  }
  /** les còpies, sense penjar-les del personatge: per compilar-ne el material abans d'hora */
  prepare(): THREE.Mesh[] { return this.targets().map(m => this.clone(m)); }
  dispose() {
    for (const k of this.clones) k.removeFromParent();
    this.clones = [];
    const meus = new Set<unknown>([...this.fms.values()].map(f => f.mat));
    for (const [m, orig] of this.replaced) if (meus.has(m.material)) m.material = orig;
    this.replaced.clear();
  }
  /** l'efecte s'ha acabat: la capa no tornarà a sortir */
  free() {
    this.dispose();
    for (const f of this.fms.values()) f.mat.dispose();
    this.fms.clear();
  }
}

/** Una instància d'un efecte del joc en reproducció. Interfície Fx de vfx.ts. */
export class FxInstance {
  root = new THREE.Group();
  distance(): number | null { return this.o.distance?.() ?? null; }
  camera(): THREE.Camera | null { return fxCamera(this.scene); }
  /** entrada i sortida d'una superfície del joc a T s: puja a `FadeInSpeed` per segon i baixa a `FadeOutSpeed` */
  surfaceFade(T: number): number { return surfaceFade(this.eff, T); }
  get k(): number { return this.o.k; }
  /** una superfície que ja ha acabat de sortir i es queda a terra: pot anar al ritme ambient */
  get calm(): boolean { return !!this.o.stay && this.clock > 2 && this.clock < this.releaseAt; }
  ending = false;
  /** segons des que ha començat (sense el `delay`): no torna mai enrere, al contrari del temps de l'efecte dins d'un bucle */
  clock = 0;
  // rellotge global dels shaders (cb13[0].x): una hora a l'atzar per instància; ?fxhora=<s> la fixa (captures)
  readonly epoch = (globalThis as { __bg3fxEpoch?: number }).__bg3fxEpoch ?? (performance.now() / 1000) % 1024;
  private t = 0;
  /** té una fase en bucle (PlayCount −1); moment en què es deixa anar */
  private loops: boolean;
  private releaseAt: number;
  private drawn: Drawn[] = [];
  private forces: Force[] = [];
  private lights: Light[] = [];
  private overlays: Overlay[] = [];
  private ribbons: Ribbon[] = [];
  private posts: PostProcess[] = [];
  private shakes: Shake[] = [];
  /** efectes fills: enganxats a partícules (Attached Fx) i de mort de partícula (Spawn Fx) */
  private children: FxInstance[] = [];
  frame: Frame;
  private ready = false;
  private dead = false;
  constructor(private scene: THREE.Object3D, private eff: FxEffect, mats: Record<string, FxMaterial>,
    meshes: Map<string, THREE.BufferGeometry | null>, private o: FxPlayOpts, templates?: Record<string, FxLightTemplate>) {
    this.frame = new Frame(o, o.k);
    this.loops = eff.fases.some(f => f.n === -1);
    this.releaseAt = Math.max(0, Math.min(o.release ?? Infinity, o.maxLife ?? Infinity));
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
      else if (c.tipus === 'Light') { const l = new Light(c, templates); this.lights.push(l); lightSet(scene).add(l); }
      else if (c.tipus === 'Ribbon 2.0') this.ribbons.push(new Ribbon(c, this, c.mat ? mats[c.mat] : undefined));
      else if (c.tipus === 'OverlayMaterial' && o.body) this.overlays.push(new Overlay(c, c.mat ? mats[c.mat] : undefined, o.body));
      else if (c.tipus === 'PostProcess') { const pp = new PostProcess(c); this.posts.push(pp); postSet(scene).add(pp); }
      else if (c.tipus === 'CameraShake') { const sh = new Shake(c); this.shakes.push(sh); shakeSet(scene).add(sh); }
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
      const fx = new FxInstance(this.scene, L.eff, L.mats, L.meshes, { ...f, k: k(), maxLife: 10 }, L.lights);
      fx.kScale = k;
      this.children.push(fx);
      onReady(fx);
    });
  }
  private kScale: (() => number) | null = null;

  update(dt: number): boolean {
    if (this.dead) return false;
    this.t += dt;
    const w = this.t - (this.o.delay ?? 0);
    if (w < 0) return true;
    if (!this.ready) return true;
    if (this.kScale) { this.o.k = this.kScale(); this.frame.k = this.o.k; }
    if (!this.frame.update(dt)) return w < 1;
    this.clock = w;
    if (this.o.stay && w < this.releaseAt && !this.o.stay()) this.stop();
    const surf = !!this.eff.superficie;
    const T = surf ? surfaceTime(this.eff, w, this.releaseAt) : phaseTime(this.eff.fases, w, this.releaseAt);
    // amb bucle, `maxLife` ja l'ha deixat anar (releaseAt) i la sortida el fa acabar sola
    if (!this.loops && !surf && this.o.maxLife !== undefined && w > this.o.maxLife) this.ending = true;
    // pas de temps real: dins d'un bucle de 0,1 s el temps de l'efecte torna enrere, però les partícules segueixen
    const step = Math.min(dt, w, 0.1);
    let alive = false;
    for (const d of this.drawn) alive = d.update(T, step, this.frame, this.forces) || alive;
    for (const l of this.lights) l.update(this.ending ? Infinity : T, w, this.frame);
    const held = !this.ending && isHeld(this.eff.fases, w, this.releaseAt);
    for (const ov of this.overlays) ov.update(this.ending ? Infinity : T, this.epoch + w, held);
    for (const pp of this.posts) pp.update(this.ending ? Infinity : T, this.frame);
    for (const sh of this.shakes) sh.update(this.ending ? Infinity : T, step, this.frame);
    for (const r of this.ribbons) alive = r.update(this.ending ? Infinity : T, this.frame, fxCamera(this.scene)) || alive;
    this.children = this.children.filter(ch => ch.update(dt));
    const live = alive || this.children.length > 0 || (!this.ending && T < this.lastEnd());
    if (!live) this.dispose();
    return live;
  }

  /** totes les peces amb el material ja fet encara que no hagin sortit, per compilar-les abans d'hora (warm.ts) */
  prepare(): THREE.Object3D[] {
    for (const r of this.ribbons) r.ensure(2);
    return [...this.root.children, ...this.overlays.flatMap(o => o.prepare())];
  }

  private lastEnd(): number {
    let e = 0;
    for (const c of this.eff.comps) if (c.tipus !== 'Sound' && c.tipus !== 'PostProcess' && !/Force$/.test(c.tipus) && c.tipus !== 'Deflector') e = Math.max(e, c.t1);
    return Math.min(e, this.eff.durada || e);
  }

  /** deixa anar el bucle, i fa la sortida; sense bucle, o si ja s'havia deixat anar, para d'emetre i s'apaga */
  stop(): void {
    if ((this.loops || this.eff.superficie) && this.clock < this.releaseAt) this.releaseAt = this.clock;
    else this.ending = true;
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    for (const d of this.drawn) d.dispose();
    const ls = lightSet(this.scene);
    for (const l of this.lights) { l.lit = null; ls.delete(l); }
    for (const ov of this.overlays) ov.free();
    for (const r of this.ribbons) r.dispose();
    const ps = postSet(this.scene);
    for (const pp of this.posts) ps.delete(pp);
    for (const sh of this.shakes) shakeSet(this.scene).delete(sh);
    for (const ch of this.children) ch.dispose();
    this.children = [];
    this.root.removeFromParent();
  }
}

/** Carrega (una sola vegada) un efecte amb tot el que necessita: materials, plantilles de llum i malles (també les dels emissors). */
export interface FxLoaded { eff: FxEffect; mats: Record<string, FxMaterial>; meshes: Map<string, THREE.BufferGeometry | null>; lights?: Record<string, FxLightTemplate> }
const loaded = new Map<string, Promise<FxLoaded | null>>();
export function loadEffect(name: string): Promise<FxLoaded | null> {
  let p = loaded.get(name);
  if (!p) {
    p = (async () => {
      const [eff, mats, lights] = await Promise.all([loadFxEffect(name), loadFxMaterials(), loadFxLights()]);
      if (!eff) return null;
      const meshes = new Map<string, THREE.BufferGeometry | null>();
      const rels = new Set<string>();
      for (const c of eff.comps) { if (c.malla) rels.add(c.malla); const er = emissorOf(c); if (er) rels.add(er); }
      await Promise.all([...rels].map(async m => meshes.set(m, await fxMesh(m))));
      return { eff, mats, meshes, lights };
    })();
    loaded.set(name, p);
  }
  return p;
}

export function playLoaded(scene: THREE.Object3D, L: FxLoaded, o: FxPlayOpts): FxInstance {
  return new FxInstance(scene, L.eff, L.mats, L.meshes, o, L.lights);
}

export { numMax };
