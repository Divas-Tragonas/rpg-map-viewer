/**
 * Entorn per als reflexos dels models 3D (v6.38).
 *
 * Sense entorn, un material PBR només rep la llum directa: el metall (metalness 1) queda negre fora
 * dels punts de llum i el cuir o la pell no tenen cap reflex suau. Es genera una sala neutra
 * (`RoomEnvironment`, geometria de three.js, cap fitxer extern) prefiltrada amb PMREM, una vegada per
 * renderer, i s'aplica només als materials dels models (no al terra ni als escenaris, que ja tenen la
 * seva llum).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { syncHairEdges, upgradeHair } from './hair';
import { upgradeCharMaterials } from './charMaterials';

/** Pes de l'entorn als models: prou per al metall, sense aclarir els models a les zones fosques. */
export const MODEL_ENV_INTENSITY = 0.15;

const cache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

export function modelEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  let t = cache.get(renderer);
  if (!t) {
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    t = pm.fromScene(room, 0.04).texture;
    room.dispose();
    pm.dispose();
    cache.set(renderer, t);
  }
  return t;
}

/** Posa l'entorn als materials estàndard d'un model (els materials ja són propis de la instància). */
export function applyModelEnv(root: THREE.Object3D, env: THREE.Texture | null, intensity = MODEL_ENV_INTENSITY): void {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.hairEdge) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const s = mat as THREE.MeshStandardMaterial;
      if (!s.isMeshStandardMaterial) continue;
      s.envMap = env;
      s.envMapIntensity = intensity;
      // cabells, barbes i pelatge (tall d'alfa): amb MSAA, l'alfa es fa servir com a cobertura i les vores dels
      // fils queden suaus en lloc de dentades (fase 9)
      if (s.alphaTest > 0) s.alphaToCoverage = true;
      s.needsUpdate = true;
    }
  });
  // cabells i barbes: material propi en dues passades (hair.ts, v7.20)
  upgradeHair(root);
  // pell amb dispersió i ulls amb vernís (charMaterials.ts, v7.21)
  upgradeCharMaterials(root);
  syncHairEdges(root);
}
