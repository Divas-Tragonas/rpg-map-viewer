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
import { assetUrl, type Catalog, type CatalogModel, type CatalogRig, modelById, rigById } from './catalog';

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
    p = getLoader().loadAsync(url);
    p.catch(err => { gltfCache.delete(url); console.error('[3D] no s\'ha pogut carregar', rel, err); });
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
        if (!/eye/i.test(sm.name)) problems.push(`${m.name}/${sm.name}: sense textura de color`);
      }
    }
  });
  if (!meshes) problems.push('cap malla');
  if (!skinned) problems.push('cap malla amb esquelet');
  for (const p of problems) console.warn(`[3D] ${id}: ${p}`);
  return problems;
}

/** Clips del rig, indexats pel nom del slot (o `x:<extra>`). */
export async function loadRigClips(rig: CatalogRig, q: Quality): Promise<Map<string, THREE.AnimationClip>> {
  const g = await loadGLB(q === 'hi' ? rig.hi : rig.lo);
  const m = new Map<string, THREE.AnimationClip>();
  // Banc de proves: `?interp=step` torna a la interpolació STEP d'abans (comparar).
  if (knobs.stepInterp) for (const c of g.animations) for (const t of c.tracks) t.setInterpolation(THREE.InterpolateDiscrete);
  for (const c of g.animations) m.set(c.name, c);
  return m;
}

export async function instantiateModel(cat: Catalog, modelId: string, q: Quality): Promise<ModelInstance> {
  const model = modelById(cat, modelId);
  if (!model) throw new Error(`model desconegut: ${modelId}`);
  const rig = rigById(cat, model.rig);
  const [g, clips] = await Promise.all([
    loadGLB(q === 'hi' ? model.hi : model.lo),
    rig ? loadRigClips(rig, q) : Promise.resolve(new Map<string, THREE.AnimationClip>()),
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
  return { root, inner, clips, model, rig };
}

/** Allibera geometries/materials propis d'un clon (les textures es comparteixen: no es toquen). */
export function disposeInstance(inst: ModelInstance): void {
  inst.root.removeFromParent();
}
