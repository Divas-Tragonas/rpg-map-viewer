/**
 * Mode 3D: càrrega de GLB (meshopt + WebP, tot local) amb memòria cau per URL.
 * Els models es clonen per token amb SkeletonUtils (esquelet propi per instància);
 * les llibreries d'animació es carreguen un cop per rig i se'n reaprofiten els clips.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { knobs } from './perf';
import { diag3d, diag3dOn, diag3dOnce, errText } from './diag';
import { ClothRig, loadClothData } from './clothRender';
import { fixMirroredNormals } from './mirroredNormals';
import { closeLoop, isLoopClip, seamReport } from './loopSeam.mjs';
import { assetUrl, type Catalog, type CatalogModel, type CatalogRig, type CatalogWeapon, modelById, rigById } from './catalog';

let loader: GLTFLoader | null = null;
function getLoader(): GLTFLoader {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

const gltfCache = new Map<string, Promise<GLTF>>();

export function loadGLB(rel: string): Promise<GLTF> {
  const url = assetUrl(rel);
  let p = gltfCache.get(url);
  if (!p) {
    const t0 = performance.now();
    const secs = () => `${((performance.now() - t0) / 1000).toFixed(1)} s`;
    diag3d(`baixant ${rel}`);
    // Diagnòstic (`?diag3d=1`): progrés de la baixada per quarts.
    const onProgress = diag3dOn ? (ev: ProgressEvent) => {
      if (ev.total) diag3dOnce(`dl:${rel}`, `  ${rel.split('/').pop()}: ${Math.floor((ev.loaded / ev.total) * 4) * 25}% de ${(ev.total / 1e6).toFixed(1)} MB (${secs()})`);
    } : undefined;
    // capes interiors de la roba: l'export en perd el signe de la normal (mirroredNormals.ts); un cop per geometria
    p = getLoader().loadAsync(url, onProgress).then(g => {
      g.scene.updateMatrixWorld(true);
      const done = new Set<THREE.BufferGeometry>();
      g.scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || done.has(m.geometry)) return;
        done.add(m.geometry);
        const k = fixMirroredNormals(m.geometry, m.matrixWorld);
        if (k) diag3d(`  ${m.name}: ${k} normals de capa interior girades`);
      });
      return g;
    });
    p.then(() => diag3d(`ok ${rel} (${secs()})`), err => {
      gltfCache.delete(url); console.error('[3D] no s\'ha pogut carregar', rel, err);
      diag3d(`ERROR ${rel} (${secs()}): ${errText(err)}`);
    });
    gltfCache.set(url, p);
  }
  return p;
}

export type Quality = 'hi' | 'lo';

export interface ModelInstance {
  root: THREE.Object3D;      // contenidor: posició/rotació/escala del token
  inner: THREE.Object3D;     // model clonat (yaw del catàleg, peus a terra)
  clips: Map<string, THREE.AnimationClip>;
  model: CatalogModel;
  rig: CatalogRig | null;
  /** Roba simulada (v6.78): només amb qualitat alta i si el catàleg en porta (`model.roba`). */
  cloth?: ClothRig | null;
}

/** Comprova un model carregat: avisa per consola de textures o ossos absents (diagnòstic de /dev). */
export function auditModel(id: string, obj: THREE.Object3D): string[] {
  const problems: string[] = [];
  let meshes = 0, skinned = 0;
  obj.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      skinned++;
      const sk = (m as THREE.SkinnedMesh).skeleton;
      if (sk.bones.some(b => !b)) problems.push(`${m.name}: ossos absents`);
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial && !sm.map && !sm.vertexColors && sm.transparent !== true) {
        // Materials sense textura poden ser intencionats (ulls de color pla): només informatiu.
        if (!/eye|^arma:/i.test(sm.name)) problems.push(`${m.name}/${sm.name}: sense textura de color`);
      }
    }
  });
  if (!meshes) problems.push('cap malla');
  if (!skinned) problems.push('cap malla amb esquelet');
  for (const p of problems) console.warn(`[3D] ${id}: ${p}`);
  return problems;
}

/** Clips del rig, indexats pel nom del slot (o `x:<extra>`). */
const rigClipsCache = new Map<string, Promise<Map<string, THREE.AnimationClip>>>();

export function loadRigClips(rig: CatalogRig, q: Quality): Promise<Map<string, THREE.AnimationClip>> {
  const key = `${rig.id}|${q === 'hi' ? rig.hi : rig.lo}`;
  let p = rigClipsCache.get(key);
  if (!p) {
    p = buildRigClips(rig, q);
    p.catch(() => rigClipsCache.delete(key));
    rigClipsCache.set(key, p);
  }
  return p;
}

async function buildRigClips(rig: CatalogRig, q: Quality): Promise<Map<string, THREE.AnimationClip>> {
  const g = await loadGLB(q === 'hi' ? rig.hi : rig.lo);
  const m = new Map<string, THREE.AnimationClip>();
  // Llibreria d'abans de la v6.58: claus = punts de control de LSLib (moviment poligonal). No s'avalua res
  // aquí: es refà al pipeline (`python tools/divas3d/pipeline.py rig <RIG>`), vegeu docs/3d.md «Corbes de Granny».
  if (rig.corbes !== 'mostres') console.warn(`[3D] ${rig.id}: llibreria d'animacions antiga (punts de control, no la corba de BG3): cal refer-la amb pipeline.py rig ${rig.id}`);
  // Banc de proves: `?interp=step` torna a la interpolació STEP d'abans (comparar).
  if (knobs.stepInterp) for (const c of g.animations) for (const t of c.tracks) t.setInterpolation(THREE.InterpolateDiscrete);
  for (const c of g.animations) m.set(c.name, isLoopClip(c.name) ? closedLoopClip(c, rig) : c);
  return m;
}

/**
 * Bucle net (`loopSeam.mjs`): l'export de LSLib no porta la durada del clip de BG3 i three.js salta
 * de l'última clau a la primera. Les llibreries noves ja surten tancades de `build_anims.mjs` (aquí
 * no canvia res); les d'abans es tanquen en carregar, amb la durada de BG3 si el catàleg la té.
 */
export function closedLoopClip(c: THREE.AnimationClip, rig: CatalogRig): THREE.AnimationClip {
  const slot = c.name === 'extra_sprint' ? 'sprint' : (c.name as keyof NonNullable<CatalogRig['periodes']>);
  const tracks = c.tracks.map(t => ({
    name: t.name,
    kind: (t instanceof THREE.QuaternionKeyframeTrack ? 'quat' : 'vec') as 'quat' | 'vec',
    times: t.times, values: t.values,
  }));
  const res = closeLoop(tracks, { period: rig.periodes?.[slot] ?? null });
  const check = seamReport(res.tracks);
  if (!check.ok) console.warn(`[3D] ${rig.id}/${c.name}: el bucle no tanca`, check.worst);
  if (res.mode === 'tancat') return c;
  const out = res.tracks.map((t, i) => {
    const src = c.tracks[i];
    if (t.times === src.times && t.values === src.values) return src;
    const T = src.constructor as new (n: string, t: ArrayLike<number>, v: ArrayLike<number>) => THREE.KeyframeTrack;
    const nt = new T(t.name, t.times, t.values);
    nt.setInterpolation(src.getInterpolation());
    return nt;
  });
  return new THREE.AnimationClip(c.name, res.period, out, c.blendMode);
}

export async function instantiateModel(cat: Catalog, modelId: string, q: Quality): Promise<ModelInstance> {
  const model = modelById(cat, modelId);
  if (!model) throw new Error(`model desconegut: ${modelId}`);
  const rig = rigById(cat, model.rig);
  const [g, clips, clothData] = await Promise.all([
    loadGLB(q === 'hi' ? model.hi : model.lo),
    rig ? loadRigClips(rig, q) : Promise.resolve(new Map<string, THREE.AnimationClip>()),
    q === 'hi' && model.roba && knobs.cloth ? loadClothData(model.roba) : Promise.resolve(null),
  ]);
  const inner = skeletonClone(g.scene);
  inner.rotation.y = THREE.MathUtils.degToRad(model.yaw || 0);
  inner.position.y = -(model.offsetPeus || 0);
  inner.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = false;
      m.frustumCulled = false; // els bounds d'un SkinnedMesh no segueixen l'animació
      // Material propi per instància (opacitat d'invisible, tints); les textures es comparteixen.
      m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone();
    }
  });
  const root = new THREE.Group();
  root.name = `token3d:${modelId}`;
  root.add(inner);
  // roba simulada: es munta abans que el mixer mogui res (els materials ja són propis d'aquest clon)
  let cloth: ClothRig | null = null;
  if (clothData) {
    try { cloth = new ClothRig(clothData, inner); if (!cloth.ok) cloth = null; } catch (err) { console.warn('[3D] roba:', err); cloth = null; }
    if (cloth) console.info(`[3D] ${modelId}: roba simulada (${clothData.peces.map(p => p.malla).join(', ')})`);
  }
  return { root, inner, clips, model, rig, cloth };
}

/** Allibera geometries/materials propis d'un clon (les textures es comparteixen: no es toquen). */
export function disposeInstance(inst: ModelInstance): void {
  inst.root.removeFromParent();
}

/** Arma del joc (v6.55): una còpia pròpia del GLB (amb el seu esquelet, si en té: Dummy_Root, la corda de l'arc). */
export async function loadWeapon(w: CatalogWeapon, q: Quality): Promise<THREE.Object3D> {
  const g = await loadGLB(q === 'hi' ? w.hi : w.lo);
  const obj = skeletonClone(g.scene);
  obj.name = `arma-joc:${w.id}`;
  return obj;
}

/** Armes del joc d'un model per al `Token3D` (null si el catàleg no en porta). */
export function gameWeaponsFor(cat: Catalog | null, modelId: string, q: Quality) {
  if (!cat?.armes && !cat?.armesModel) return null;
  return {
    byKind: (k: string) => cat.armes?.[k],
    own: cat.armesModel?.[modelId] ?? null,
    load: (w: CatalogWeapon) => loadWeapon(w, q),
  };
}
