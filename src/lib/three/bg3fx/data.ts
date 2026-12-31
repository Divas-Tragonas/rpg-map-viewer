/**
 * Dades dels efectes del joc exportades per tools/divas3d/export_fx.py a `assets3d/fx/` (v6.95):
 * `spells.json` (quins efectes té cada fase de cada màgia), `effects/<nom>.json` (components d'un .lsfx sencer),
 * `materials.json` (tots els paràmetres i textures de cada material), `lights.json` (plantilles de llum), `tex/`, `mesh/`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { assetUrl } from '../catalog';
import type { FxValue } from './curves';

/**
 * Un EffectInfo del MultiEffectInfo del joc, sencer (export_fx.effect_entry, ronda 2 A1): `ossos` = TargetBone,
 * `font` = SourceBone (un sol efecte va de l'origen al destí; es repeteix només per a cada os d'`ossos`).
 */
export interface FxSpellEffect {
  nom: string;
  ossos: string[];
  font?: string[];
  /** el joc el pinta per a un humà normal que llança sobre un humà (Enabled, etiquetes, superfície) */
  actiu: boolean;
  /** per què no es pinta (Enabled=false, TargetTag CONSTRUCT…) */
  motiu?: string[];
  /** clau de text del clip on comença (StartTextKey) / acaba (EndTextKey) */
  clau?: string;
  clau_fi?: string;
  /** Pivot del joc: «Target» (a l'os de destí) o «Source» (a l'os d'origen: rajos) */
  pivot?: string;
  lligar_font?: string;
  lligar_diana?: string;
  /** marques de l'EffectInfo que valen true: KeepRotation, DetachSource, DetachTarget, UseDistance, UseOrientDirection… */
  marques?: string[];
  etiquetes?: Record<string, string[]>;
  slots?: Record<string, string[]>;
  superficies?: Record<string, string[]>;
  MinDistance?: number;
  MaxDistance?: number;
  /** només so: no pinta res */
  so?: boolean;
  /** fase «invocacio» (ronda 3): «cos» = la criatura invocada (efecte SUMMON_*); «clip» = efecte del clip d'aparèixer
   *  de la criatura, a l'os `ossos[0]` d'ella, `retard` s després que aparegui; «estat» = StatusEffect d'un estat que el
   *  Summon posa a la criatura (`estat`) */
  invocacio?: 'cos' | 'clip' | 'estat';
  estat?: string;
  retard?: number;
}
/** claus de text dels clips d'un esquelet (build_spells.rig_keys): s des de l'inici del clip de preparar / de llançar (antic + cast) */
export interface FxSpellKeys {
  preparar?: Record<string, number>;
  preparar_durada?: number;
  llancar: Record<string, number>;
  llancar_durada?: number;
}
export interface FxSpellPhase {
  /** camp de l'Stats (PrepareEffect, CastEffect, BeamEffect, HitEffect, TargetEffect, PositionEffect, «StatusEffect de
   *  l'estat X», «Trajectories … TrailFX=…», «CreateSurface(…)») */
  camp: string;
  mei?: string[];
  /** estat: qui el porta, segons la funció del conjur (diana | llancador | arma: la de la mà de la diana | invocat: la
   *  criatura que surt, no el personatge que hi hagi al lloc); superfície: posicio */
  qui?: string;
  efectes: FxSpellEffect[];
}
export interface FxSpell {
  bg3: string;
  nota?: string;
  /** preparar, llancar, raig, raig_plantilla, projectil, impacte, cop, diana, posicio, terra, estat, superficie */
  fases: Record<string, FxSpellPhase>;
  /** plantilla del projectil: InitialSpeed, Acceleration, CastBone, PathRadius, DetachBeam… (build_spells.flight_fields) */
  projectil?: Record<string, string | number | boolean>;
  /** camps de l'Stats que fan servir el temps i el lloc (CastTextEvent, CastTargetHitDelay, AreaRadius…) */
  stats?: Record<string, string>;
  /** esquelet → claus de text */
  claus?: Record<string, FxSpellKeys>;
}
export interface FxComp {
  tipus: string;
  nom: string;
  t0: number;
  t1: number;
  pista?: number;
  id?: string;
  pare?: string;
  props: Record<string, FxValue>;
  mat?: string;
  malla?: string;
  mort?: string;
  moduls?: Record<string, unknown>[];
  /** propietat → entrada del motor («Distance To Target», «Target Visual», «Bone Rest Position») */
  entrades?: Record<string, string>;
  /** component d'una superfície (SURFACE_*): «decal» (malla de la superfície amb el DecalMaterial) o el grup de la
   *  plantilla (InstanceVisual, FX, IntroFX) */
  superficie?: string;
  /** malla de l'emissor (`Emitter.Mesh.Mesh Proxy GUID`, Emitter.Type 7): fx/mesh/*.glb d'on surten les partícules */
  emissor?: string;
  /** efecte enganxat a cada partícula (`Particle.Appearance.Attached Fx`), exportat a effects/<nom>.json */
  adjunt?: string;
  /** component de la criatura invocada (export_fx.summon): «cos» = la seva malla posada amb el seu material */
  invocacio?: string;
}
export interface FxEffect {
  nom: string; lsfx: string; durada: number; bucle: boolean; fases: { d: number; n: number }[]; comps: FxComp[];
  /** efecte sintètic d'una superfície del joc (SURFACE_*): dades de la plantilla (export_fx.surface) */
  superficie?: Record<string, unknown>;
  /** efecte sintètic d'una criatura invocada (SUMMON_*): plantilla, pose, ossos Dummy_* a la pose (m, espai de la
   *  criatura), caixa [min, max] de la malla posada, torns */
  invocacio?: FxSummon;
  /** efectes que la superfície reparteix per les seves cel·les (FX i IntroFX de la plantilla: el fum d'un núvol, les
   *  bombolles…): un a cada punt [x, y, z, escala, gir en graus], en metres des del centre */
  repartits?: { nom: string; grup: string; punts: number[][] }[];
}
export interface FxSummon {
  plantilla: string; nom?: string | null; visual: string; pose?: string | null; aparicio?: string | null;
  ossos: Record<string, [number, number, number]>; caixa: [[number, number, number], [number, number, number]]; torns?: string;
  /** Clips cuits com a morph targets de la malla (v7.57, `export_fx.posed_mesh`): primer target, fotogrames, fps, durada (s). */
  fotogrames?: Record<'aparicio' | 'quiet', SummonClip | undefined>;
}
export interface SummonClip { de: number; n: number; fps: number; s: number }
/** Fotogrames cuits d'una malla (`fxMesh` els treu de `morphAttributes`: el shader de l'efecte no fa morphs). */
export interface MeshFrames { base: Float32Array; baseN: Float32Array | null; pos: Float32Array[]; nrm: (Float32Array | null)[] }
export interface FxTex { f: string; srgb: boolean; actiu: boolean; reg?: string; mida?: [number, number] }
export interface FxMaterial {
  font: string | null;
  scalars: Record<string, number>;
  vectors: Record<string, number[]>;
  tex: Record<string, FxTex | null>;
  /** canal de pintat (RenderChannel): 0 Default, 1 Background, 2 NearBackground, 3 Foreground, 4 NearForeground, 5 SeparateAlpha */
  canal?: number;
  /** estat de pintat del material font (BlendStateID, IsRefracting, LateAlpha…), per consultar-lo */
  estat?: Record<string, number | boolean>;
}

/** Plantilla de llum del joc (RootTemplates, `Type` «light»), per UUID (`Appearance.Light UUID`): export_fx.light_templates */
export interface FxLightTemplate {
  /** nom de la plantilla */
  n: string;
  /** Intensity (la normal dels efectes, VFX_PointLight_Template_FXLight_01: 1000) */
  I: number;
  /** Radius (m) (la normal: 1) */
  R: number;
  /** Color [r, g, b] (gris si no hi és) */
  c?: [number, number, number];
  /** FlatFalloff: la llum no baixa amb el quadrat de la distància, només s'apaga al radi */
  pla?: boolean;
  /** PreExpose: la intensitat ja és en les unitats del buffer pre-exposat (no la toca l'exposició automàtica) */
  pre?: boolean;
  /** la resta de camps de la plantilla tal com són (Gain, Kelvin, UseTemperature…), per consultar-los */
  mes?: Record<string, unknown>;
}

let spellsP: Promise<Record<string, FxSpell> | null> | null = null;
let lightsP: Promise<Record<string, FxLightTemplate>> | null = null;
let matsP: Promise<Record<string, FxMaterial>> | null = null;
const effP = new Map<string, Promise<FxEffect | null>>();

/**
 * Baixa un fitxer. Si la connexió falla (una tauleta amb la wifi fluixa) hi torna un cop: el que no arriba es queda fora de la
 * màgia fins que es torna a carregar la pàgina.
 */
async function get(rel: string, init?: RequestInit): Promise<Response> {
  try { return await fetch(assetUrl(rel), init); }
  catch { await new Promise(r => setTimeout(r, 400)); return fetch(assetUrl(rel), init); }
}

async function json<T>(rel: string): Promise<T | null> {
  try {
    const r = await get(rel, { cache: 'no-cache' });
    return r.ok ? await r.json() as T : null;
  } catch { return null; }
}

export function loadFxSpells(): Promise<Record<string, FxSpell> | null> {
  return spellsP ??= json<Record<string, FxSpell>>('fx/spells.json');
}
export function loadFxMaterials(): Promise<Record<string, FxMaterial>> {
  return matsP ??= json<Record<string, FxMaterial>>('fx/materials.json').then(m => m ?? {});
}
/** Plantilles de llum (`fx/lights.json`, export_fx.py --llums). Si el fitxer no hi és, totes són la normal. */
export function loadFxLights(): Promise<Record<string, FxLightTemplate>> {
  return lightsP ??= json<Record<string, FxLightTemplate>>('fx/lights.json').then(m => m ?? {});
}
export function loadFxEffect(name: string): Promise<FxEffect | null> {
  let p = effP.get(name);
  if (!p) { p = json<FxEffect>(`fx/effects/${name}.json`); effP.set(name, p); }
  return p;
}

const texCache = new Map<string, THREE.Texture>();
/** quan la imatge de cada textura ha arribat (o ha fallat) */
const texReady = new Map<THREE.Texture, Promise<void>>();
const texLoader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
const hdrLoader = typeof window !== 'undefined' ? new HDRLoader() : null;

/**
 * Les imatges es descodifiquen fora del fil principal (`createImageBitmap`, ja girades com amb `flipY`). Amb un `<img>`,
 * el navegador torna a descodificar cada textura amb alfa en el moment de pujar-la, i una màgia en porta desenes: la
 * imatge s'encallava al primer llançament. Safari abans del 17 no sap girar-les: allà, `TextureLoader`.
 */
const bitmaps = (() => {
  if (typeof window === 'undefined' || typeof createImageBitmap === 'undefined') return false;
  const ua = navigator.userAgent, safari = /^((?!chrome|android).)*safari/i.test(ua);
  return !safari || Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 17;
})();

async function loadBitmap(rel: string, tx: THREE.Texture): Promise<void> {
  const r = await get(rel);
  if (!r.ok) throw new Error(`${r.status}`);
  tx.image = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  tx.needsUpdate = true;
}

/** Espera que la imatge d'una textura hagi arribat; si falla no peta (la peça surt sense aquella textura, com sempre). */
export function fxTextureLoaded(t: FxTex): Promise<void> {
  return texReady.get(fxTexture(t)) ?? Promise.resolve();
}

/**
 * BC4, BC5 i BC6H no tenen variant sRGB a la GPU: el joc els llegeix lineals encara que el banc hi posi `SRGB` (hi és en
 * força sorolls i màscares de VFX) [V format DXGI]. Descodificar-los enfosquia el soroll (0,5 → 0,21) i s'enduia mitja forma:
 * fum esclarissat, talls d'erosió massa grans, rampes torçades. El format és al nom del fitxer (`VFX_BC4_…`).
 */
export const texIsSrgb = (t: FxTex): boolean => t.srgb && !/(?:^|[/_])BC[456]H?_/i.test(t.f);

/** la mateixa imatge llegida en lineal i en sRGB són dues textures */
export const texKey = (t: FxTex): string => t.f + (texIsSrgb(t) ? '|s' : '');

/** Treu una textura de la memòria. Si algú la torna a demanar, es torna a carregar (de la memòria cau del navegador). */
export function freeFxTexture(t: FxTex): void {
  const key = texKey(t), tx = texCache.get(key);
  if (!tx) return;
  texCache.delete(key);
  texReady.delete(tx);
  tx.dispose();
}

/** Textura del joc. Les dades (soroll, màscares, rampes) es llegeixen en lineal; el color (srgb) es descodifica. */
export function fxTexture(t: FxTex): THREE.Texture {
  const srgb = texIsSrgb(t), key = texKey(t);
  let tx = texCache.get(key);
  if (tx) return tx;
  let done: Promise<void>;
  if (t.f.endsWith('.f16')) {
    // textura VAT (export_fx.py): «FX16», amplada, alçada, RGBA float16 de dalt a baix; es llegeix amb texelFetch
    const dt = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    dt.flipY = false;
    dt.colorSpace = THREE.NoColorSpace;
    dt.magFilter = dt.minFilter = THREE.NearestFilter;
    dt.generateMipmaps = false;
    dt.wrapS = dt.wrapT = THREE.ClampToEdgeWrapping;
    done = get(t.f).then(r => r.ok ? r.arrayBuffer() : null).then(b => {
      if (!b || b.byteLength < 12) return;
      const [w, h] = new Uint32Array(b, 4, 2);
      dt.image = { data: new Uint16Array(b, 12, w * h * 4), width: w, height: h };
      dt.needsUpdate = true;
    });
    tx = dt;
  } else if (t.f.endsWith('.hdr')) {
    done = new Promise((ok, no) => { tx = hdrLoader!.load(assetUrl(t.f), () => ok(), undefined, no); });
    tx = tx!;
    tx.colorSpace = THREE.LinearSRGBColorSpace;
    tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
    tx.minFilter = THREE.LinearFilter;
    tx.generateMipmaps = false;
  } else {
    if (bitmaps) {
      tx = new THREE.Texture();
      done = loadBitmap(t.f, tx);
    } else {
      done = new Promise((ok, no) => { tx = texLoader!.load(assetUrl(t.f), () => ok(), undefined, no); });
      tx = tx!;
    }
    tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = 4;
  }
  tx.name = t.f;   // el format (BC5, DXT5nm…) és al nom: normalSwizzle
  texCache.set(key, tx);
  texReady.set(tx, done.catch(() => undefined));
  return tx;
}

/** canals X i Y d'un mapa de normals del joc: BC5 els té a R i G; DXT5nm (i BC7), a A i G [V textures del joc] */
export const normalSwizzle = (t: THREE.Texture | null | undefined): 'rg' | 'ag' => /(?:^|[/_])BC5_/i.test(t?.name ?? '') ? 'rg' : 'ag';

const meshCache = new Map<string, Promise<THREE.BufferGeometry | null>>();
const gltf = typeof window !== 'undefined' ? new GLTFLoader() : null;

/**
 * La V de les malles del joc, de cara amunt com les textures (flipY) i com els quads de l'app. Els GLB la porten tal com és al
 * joc (v = 0 a dalt): Divine la gira en escriure el DAE (`flip-uvs`, actiu per defecte [V codi de LSLib]) i `dae_glb.py` la torna
 * a girar. Sense això, tota textura damunt d'una malla sortia cap per avall. El disc de les superfícies el fa `export_fx.py` i ja
 * hi va.
 */
export function flipMeshUv(geo: THREE.BufferGeometry, rel: string): void {
  if (/SURFACE_/.test(rel)) return;
  const done = new Set<unknown>();
  for (const k of ['uv', 'uv1', 'uv2', 'uv3']) {
    const a = geo.attributes[k];
    if (!a || done.has(a)) continue;
    done.add(a);
    for (let i = 0; i < a.count; i++) a.setY(i, 1 - a.getY(i));
  }
}

/** Geometria d'una malla d'efecte (fx/mesh/*.glb: POSITION, NORMAL, TEXCOORD_0/1, COLOR_0). */
export function fxMesh(rel: string): Promise<THREE.BufferGeometry | null> {
  let p = meshCache.get(rel);
  if (!p) {
    p = gltf!.loadAsync(assetUrl(rel)).then(g => {
      let geo: THREE.BufferGeometry | null = null;
      g.scene.traverse(o => { if (!geo && (o as THREE.Mesh).isMesh) geo = (o as THREE.Mesh).geometry; });
      if (geo) { flipMeshUv(geo, rel); takeFrames(geo); }
      return geo;
    }).catch(() => null);
    meshCache.set(rel, p);
  }
  return p;
}

/**
 * Morph targets d'una malla d'efecte (els clips cuits d'una invocació, v7.57) → `userData.frames` (diferències respecte de
 * la base), i fora de `morphAttributes`: els materials de l'efecte són ShaderMaterial sense morphs i el renderer hi
 * muntaria una textura de morphs per res. Qui l'anima (`playSummon`) escriu la posició a l'atribut.
 */
function takeFrames(geo: THREE.BufferGeometry): void {
  const mp = geo.morphAttributes.position;
  if (!mp?.length) return;
  const mn = geo.morphAttributes.normal;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute, nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const frames: MeshFrames = {
    base: Float32Array.from(pos.array as ArrayLike<number>), baseN: nrm ? Float32Array.from(nrm.array as ArrayLike<number>) : null,
    pos: mp.map(a => Float32Array.from(a.array as ArrayLike<number>)), nrm: mp.map((_, i) => mn?.[i] ? Float32Array.from(mn[i].array as ArrayLike<number>) : null),
  };
  geo.userData.frames = frames;
  geo.morphAttributes = {};
  // caixa de tots els fotogrames: en aparèixer la mà puja des de terra i el frustum culling no l'ha de tallar
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const d of [null, ...frames.pos]) for (let i = 0; i < frames.base.length; i += 3) {
    box.expandByPoint(v.set(frames.base[i] + (d ? d[i] : 0), frames.base[i + 1] + (d ? d[i + 1] : 0), frames.base[i + 2] + (d ? d[i + 2] : 0)));
  }
  geo.boundingBox = box;
  geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
}

/** Posa la malla al temps `t` (s) d'un clip cuit: `loop` = bucle (l'últim fotograma és el primer). */
export function poseFrames(geo: THREE.BufferGeometry, clip: SummonClip, t: number, loop: boolean): void {
  const F = geo.userData.frames as MeshFrames | undefined;
  if (!F || clip.n < 2) return;
  const segs = clip.n - 1;
  let f = Math.max(0, t) * (segs / Math.max(clip.s, 1e-3));
  f = loop ? f % segs : Math.min(f, segs);
  const i = Math.min(segs - 1, Math.floor(f)), u = f - i;
  const write = (attr: THREE.BufferAttribute | undefined, base: Float32Array | null, frames: (Float32Array | null)[]) => {
    const a = frames[clip.de + i], b = frames[clip.de + i + 1];
    if (!attr || !base || !a || !b) return;
    const out = attr.array as Float32Array;
    for (let k = 0; k < out.length; k++) out[k] = base[k] + a[k] + (b[k] - a[k]) * u;
    attr.needsUpdate = true;
  };
  write(geo.getAttribute('position') as THREE.BufferAttribute, F.base, F.pos);
  write(geo.getAttribute('normal') as THREE.BufferAttribute | undefined, F.baseN, F.nrm);
}

let white: THREE.Texture | null = null;
export function whiteTexture(): THREE.Texture {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
  }
  return white;
}
