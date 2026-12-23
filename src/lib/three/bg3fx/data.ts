/**
 * Dades dels efectes del joc exportades per tools/divas3d/export_fx.py a `assets3d/fx/` (v6.95):
 * `spells.json` (quins efectes té cada fase de cada màgia), `effects/<nom>.json` (components d'un .lsfx sencer),
 * `materials.json` (tots els paràmetres i textures de cada material), `tex/`, `mesh/`.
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
  /** estat: qui el porta (diana | llancador); superfície: posicio */
  qui?: string;
  efectes: FxSpellEffect[];
}
export interface FxSpell {
  bg3: string;
  nota?: string;
  /** preparar, llancar, raig, raig_plantilla, projectil, impacte, cop, diana, posicio, terra, estat, superficie */
  fases: Record<string, FxSpellPhase>;
  projectil?: Record<string, string | number>;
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
}
export interface FxSummon {
  plantilla: string; nom?: string | null; visual: string; pose?: string | null; aparicio?: string | null;
  ossos: Record<string, [number, number, number]>; caixa: [[number, number, number], [number, number, number]]; torns?: string;
}
export interface FxTex { f: string; srgb: boolean; actiu: boolean; reg?: string; mida?: [number, number] }
export interface FxMaterial {
  font: string | null;
  scalars: Record<string, number>;
  vectors: Record<string, number[]>;
  tex: Record<string, FxTex | null>;
}

let spellsP: Promise<Record<string, FxSpell> | null> | null = null;
let matsP: Promise<Record<string, FxMaterial>> | null = null;
const effP = new Map<string, Promise<FxEffect | null>>();

async function json<T>(rel: string): Promise<T | null> {
  try {
    const r = await fetch(assetUrl(rel), { cache: 'no-cache' });
    return r.ok ? await r.json() as T : null;
  } catch { return null; }
}

export function loadFxSpells(): Promise<Record<string, FxSpell> | null> {
  return spellsP ??= json<Record<string, FxSpell>>('fx/spells.json');
}
export function loadFxMaterials(): Promise<Record<string, FxMaterial>> {
  return matsP ??= json<Record<string, FxMaterial>>('fx/materials.json').then(m => m ?? {});
}
export function loadFxEffect(name: string): Promise<FxEffect | null> {
  let p = effP.get(name);
  if (!p) { p = json<FxEffect>(`fx/effects/${name}.json`); effP.set(name, p); }
  return p;
}

const texCache = new Map<string, THREE.Texture>();
const texLoader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
const hdrLoader = typeof window !== 'undefined' ? new HDRLoader() : null;

/** Textura del joc. Les dades (soroll, màscares, rampes) es llegeixen en lineal; el color (srgb) es descodifica. */
export function fxTexture(t: FxTex): THREE.Texture {
  const key = t.f + (t.srgb ? '|s' : '');
  let tx = texCache.get(key);
  if (tx) return tx;
  if (t.f.endsWith('.f16')) {
    // textura VAT (export_fx.py): «FX16», amplada, alçada, RGBA float16 de dalt a baix; es llegeix amb texelFetch
    const dt = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    dt.flipY = false;
    dt.colorSpace = THREE.NoColorSpace;
    dt.magFilter = dt.minFilter = THREE.NearestFilter;
    dt.generateMipmaps = false;
    dt.wrapS = dt.wrapT = THREE.ClampToEdgeWrapping;
    void fetch(assetUrl(t.f)).then(r => r.ok ? r.arrayBuffer() : null).then(b => {
      if (!b || b.byteLength < 12) return;
      const [w, h] = new Uint32Array(b, 4, 2);
      dt.image = { data: new Uint16Array(b, 12, w * h * 4), width: w, height: h };
      dt.needsUpdate = true;
    }).catch(() => undefined);
    tx = dt;
  } else if (t.f.endsWith('.hdr')) {
    tx = hdrLoader!.load(assetUrl(t.f));
    tx.colorSpace = THREE.LinearSRGBColorSpace;
    tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
    tx.minFilter = THREE.LinearFilter;
    tx.generateMipmaps = false;
  } else {
    tx = texLoader!.load(assetUrl(t.f));
    tx.colorSpace = t.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = 4;
  }
  texCache.set(key, tx);
  return tx;
}

const meshCache = new Map<string, Promise<THREE.BufferGeometry | null>>();
const gltf = typeof window !== 'undefined' ? new GLTFLoader() : null;

/** Geometria d'una malla d'efecte (fx/mesh/*.glb: POSITION, NORMAL, TEXCOORD_0/1, COLOR_0). */
export function fxMesh(rel: string): Promise<THREE.BufferGeometry | null> {
  let p = meshCache.get(rel);
  if (!p) {
    p = gltf!.loadAsync(assetUrl(rel)).then(g => {
      let geo: THREE.BufferGeometry | null = null;
      g.scene.traverse(o => { if (!geo && (o as THREE.Mesh).isMesh) geo = (o as THREE.Mesh).geometry; });
      return geo;
    }).catch(() => null);
    meshCache.set(rel, p);
  }
  return p;
}

let white: THREE.Texture | null = null;
export function whiteTexture(): THREE.Texture {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
  }
  return white;
}
