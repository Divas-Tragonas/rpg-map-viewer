/**
 * Entorn per als reflexos dels models 3D (v6.38).
 *
 * Sense entorn, un material PBR només rep la llum directa: el metall (metalness 1) queda negre fora
 * dels punts de llum i el cuir o la pell no tenen cap reflex suau. Es genera una sala neutra
 * (`RoomEnvironment`, geometria de three.js, cap fitxer extern) prefiltrada amb PMREM, una vegada per
 * renderer, i s'aplica només als materials dels models (no al terra ni als escenaris, que ja tenen la
 * seva llum).
 *
 * v7.36: terra a l'entorn. La sala de three.js és blanca per dins i el seu terra, il·luminat pel llum del sostre, tornava
 * ~1/3 de la llum de dalt cap amunt: els models quedaven massa il·luminats per sota (barbetes, sota els braços, el
 * metall reflectia un terra blanc). Ara, abans de prefiltrar, s'hi posa un disc de terra fosc i càlid a l'alçada dels
 * peus (1 m sota el centre): tot l'hemisferi de sota és terra i fa de rebot (~1/9 de la llum de dalt, color de pedra/
 * terra), com un HDRI d'exterior amb terra. Cap cost en temps real: el mapa d'entorn es genera una vegada.
 * Banc de proves: `?envGround=0` torna a la sala d'abans; `?envGround=k` multiplica la llum del terra (1 = la d'ara).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { syncHairEdges, upgradeHair } from './hair';
import { upgradeCharMaterials } from './charMaterials';
import { applyContactAo } from './aoContact';

/** Pes de l'entorn als models: prou per al metall, sense aclarir els models a les zones fosques. */
export const MODEL_ENV_INTENSITY = 0.15;

/** Color del terra de l'entorn (lineal): el `groundColor` de la llum d'hemisferi de l'escena (0x40382c) ×3,5, que fa
 *  ~0,18 / 0,14 / 0,09 de llum de sota contra ~1,63 de dalt (abans 0,52 gris). */
const GROUND = new THREE.Color(0x40382c).multiplyScalar(3.5);
const groundQ = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('envGround') : null;
const GROUND_K = groundQ != null && groundQ !== '' && Number.isFinite(Number(groundQ)) ? Math.max(0, Number(groundQ)) : 1;

const cache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

export function modelEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  let t = cache.get(renderer);
  if (!t) {
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    if (GROUND_K > 0) {
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: GROUND.clone().multiplyScalar(GROUND_K) }),
      );
      // la sala està desplaçada (position.y −3,5): el disc queda 1 m sota el punt des d'on es pren l'entorn
      ground.position.y = -1 - room.position.y;
      room.add(ground);
    }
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
      // cossos d'efecte sense llum del joc (shader *_Unlit, p. ex. les flames del gòlem de foc, v7.60): brillen
      // amb el seu propi color, com al joc, en lloc de quedar foscos a l'ombra
      if (/_Unlit_/i.test(s.name) && s.map && !s.emissiveMap) {
        s.emissiveMap = s.map;
        s.emissive.setRGB(1, 1, 1);
        s.emissiveIntensity = 1.0;
      }
      s.needsUpdate = true;
    }
  });
  // cabells i barbes: material propi en dues passades (hair.ts, v7.20)
  upgradeHair(root);
  // pell amb dispersió i ulls amb vernís (charMaterials.ts, v7.21)
  upgradeCharMaterials(root);
  // ombres de contacte cuites (aoContact.ts, v7.37): després dels materials nous, que copien l'aoMap
  applyContactAo(root);
  syncHairEdges(root);
}
