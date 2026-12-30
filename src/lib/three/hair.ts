/**
 * Cabells i barbes de BG3 a l'app (v7.20).
 *
 * El joc pinta el cabell amb un shader propi (`CHAR_Hair`): fils amb alfa suau (tramat + TAA), un reflex
 * allargat que segueix la direcció dels fils (Roughness 0,41, StrandDirectionVariation 0,35) i llum que
 * travessa les puntes (HairBacklit, Scatter). Fins ara aquí era un tall d'alfa pla: el cabell semblava
 * gargots negres. Ara cada malla de cabell es pinta en dues passades:
 *  1. **Nucli** (la malla original): tall d'alfa 0,5 amb *alpha to coverage*, escriu profunditat.
 *  2. **Puntes** (una malla germana que comparteix geometria i esquelet): la part de l'alfa per sota del
 *     tall, barrejada damunt (sense escriure profunditat). Les vores dels fils queden fines i suaus.
 * Totes dues amb un material físic amb **anisotropia** (reflex allargat al llarg del fil) i una mica de
 * *sheen* del color del cabell (contrallum a les puntes).
 *
 * Banc de proves per URL: `?hair=0` (com abans), `?hairRot=<rad>` (direcció del reflex), `?hairAniso=<0..1>`,
 * `?hairRough=<0..1>`, `?hairEdge=0` (sense la passada de puntes).
 */
import * as THREE from 'three';

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const num = (k: string, d: number) => { const v = q?.get(k); return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d; };

export const hairKnobs = {
  on: q?.get('hair') !== '0',
  edge: q?.get('hairEdge') !== '0',
  rot: num('hairRot', Math.PI / 2),
  aniso: num('hairAniso', 0.75),
  rough: num('hairRough', 0.42),
  sheen: num('hairSheen', 0.15),
  spec: num('hairSpec', 0.5),
};

export function isHairMaterial(m: THREE.Material): boolean {
  const s = m as THREE.MeshStandardMaterial;
  return !!s.isMeshStandardMaterial && s.alphaTest > 0 && (/^(HAIR|BEARD)_/i.test(s.name) || /_Scalp$/i.test(s.name));
}

function hairMaterial(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    color: src.color.clone(),
    normalMap: src.normalMap,
    side: THREE.DoubleSide,
    alphaTest: src.alphaTest,
    alphaToCoverage: true,
    roughness: hairKnobs.rough,
    metalness: 0,
    anisotropy: hairKnobs.aniso,
    anisotropyRotation: hairKnobs.rot,
    specularIntensity: hairKnobs.spec,
    sheen: hairKnobs.sheen,
    sheenRoughness: 0.6,
  });
  // contrallum del color del cabell: el mig de la textura (els fils ja porten el color pintat)
  m.sheenColor.setRGB(0.55, 0.45, 0.35);
  m.envMap = src.envMap;
  m.envMapIntensity = src.envMapIntensity;
  return m;
}

/** Puntes: només el que queda per sota del tall del nucli, barrejat damunt. */
function edgeMaterial(core: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  const m = core.clone();
  m.name = core.name + ' (puntes)';
  m.alphaTest = 0.02;
  m.alphaToCoverage = false;
  m.transparent = true;
  m.depthWrite = false;
  const cut = core.alphaTest;
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
      `if ( diffuseColor.a >= ${cut.toFixed(3)} ) discard;\n#include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'hair-edge-' + cut.toFixed(3);
  return m;
}

/** Converteix els cabells i barbes d'una instància (idempotent: es pot cridar més d'un cop). */
export function upgradeHair(root: THREE.Object3D): void {
  if (!hairKnobs.on) return;
  const todo: THREE.Mesh[] = [];
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.hairEdge || m.userData.hairDone) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.length === 1 && isHairMaterial(mats[0])) todo.push(m);
  });
  for (const m of todo) {
    m.userData.hairDone = true;
    const core = hairMaterial(m.material as THREE.MeshStandardMaterial);
    (m.material as THREE.Material).dispose();
    m.material = core;
    if (!hairKnobs.edge || !m.parent) continue;
    const sm = m as THREE.SkinnedMesh;
    let edge: THREE.Mesh;
    if (sm.isSkinnedMesh) {
      const se = new THREE.SkinnedMesh(sm.geometry, edgeMaterial(core));
      se.bind(sm.skeleton, sm.bindMatrix);
      edge = se;
    } else edge = new THREE.Mesh(m.geometry, edgeMaterial(core));
    edge.name = m.name + '_puntes';
    edge.userData.hairEdge = true;
    edge.position.copy(m.position); edge.quaternion.copy(m.quaternion); edge.scale.copy(m.scale);
    edge.castShadow = false;
    edge.receiveShadow = m.receiveShadow;
    edge.frustumCulled = m.frustumCulled;
    edge.renderOrder = m.renderOrder + 1;
    m.parent.add(edge);
  }
}

/** El material de puntes ha de seguir el del nucli (envMap, opacitat del token…). */
export function syncHairEdges(root: THREE.Object3D): void {
  root.traverse(o => {
    const e = o as THREE.Mesh;
    if (!e.userData.hairEdge || !e.parent) return;
    const core = e.parent.getObjectByName(e.name.replace(/_puntes$/, '')) as THREE.Mesh | undefined;
    const cm = core?.material as THREE.MeshPhysicalMaterial | undefined;
    const em = e.material as THREE.MeshPhysicalMaterial;
    if (!cm) return;
    em.envMap = cm.envMap; em.envMapIntensity = cm.envMapIntensity;
  });
}
