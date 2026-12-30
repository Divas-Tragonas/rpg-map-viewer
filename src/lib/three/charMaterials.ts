/**
 * Pell i ulls dels personatges de BG3 a l'app (v7.21).
 *
 * **Pell**: el joc no porta cap màscara de dispersió sota la pell (SSS). Els materials `CHAR_Skin_Head_v3` i de cos
 * no tenen cap textura de gruix; la pell es marca com a tipus «skin» i el motor hi passa una dispersió en
 * pantalla amb un perfil de difusió comú (la HMVY ja hi posa on hi ha més sang: hemoglobina a llavis, nas,
 * orelles). Aquí s'aproxima igual per a tota la pell, al shader: la llum directa «embolcalla» la superfície
 * (*wrap lighting*) més en vermell que en blau, i l'ombra propi passa per un to càlid en lloc d'anar al gris.
 *
 * **Ulls**: `CHAR_Eye_Parallax` (màscares RegionMask/ColorsMask i el relleu de l'iris IrisNormal; cap textura
 * d'especular: la còrnia és una capa llisa i humida per definició). Aquí: una capa de vernís (*clearcoat*)
 * gairebé llisa damunt l'ull, que és la que fa el reflex brillant i humit.
 *
 * Banc de proves per URL: `?sss=0`, `?sssWrap=r,g,b` (per defecte 0.35,0.15,0.08), `?eyecoat=0`,
 * `?eyeRough=<0..1>` (rugositat del vernís, 0,03).
 */
import * as THREE from 'three';

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const wrapQ = q?.get('sssWrap')?.split(',').map(Number);

export const charKnobs = {
  sss: q?.get('sss') !== '0',
  wrap: wrapQ && wrapQ.length === 3 && wrapQ.every(Number.isFinite) ? wrapQ as [number, number, number] : [0.35, 0.15, 0.08] as [number, number, number],
  eyeCoat: q?.get('eyecoat') !== '0',
  eyeRough: q?.get('eyeRough') ? Number(q.get('eyeRough')) : 0.03,
};

const isSkin = (n: string) => /_NKD_(Head|Body)/i.test(n) && !/Mouth|Eye|Lash|Tear|Scalp/i.test(n);
const isEye = (n: string) => /^EYES_/i.test(n);

function addSkinSss(m: THREE.MeshStandardMaterial): void {
  const [r, g, b] = charKnobs.wrap;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, rn) => {
    prev?.call(m, sh, rn);
    const DIFF = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (!chunk.includes(DIFF)) { console.warn('[3D] pell: no trobo la llum difusa de three.js; sense dispersió'); return; }
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk.replace(DIFF, `{
          // pell: llum embolcallada (dispersió sota la pell aproximada), més ampla en vermell
          vec3 sssW = vec3( ${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)} );
          float nlRaw = dot( geometryNormal, directLight.direction );
          vec3 wrapIrr = clamp( ( vec3( nlRaw ) + sssW ) / ( 1.0 + sssW ), 0.0, 1.0 ) * directLight.color;
          reflectedLight.directDiffuse += wrapIrr * diffuseBRDF * ( 1.0 - F );
        }`));
  };
  m.customProgramCacheKey = () => `skin-sss-${r}-${g}-${b}`;
}

function eyeMaterial(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name, map: src.map, color: src.color.clone(), normalMap: src.normalMap,
    roughness: Math.min(src.roughness, 0.35), metalness: 0,
    clearcoat: 1, clearcoatRoughness: charKnobs.eyeRough,
  });
  m.envMap = src.envMap;
  // la còrnia reflecteix l'entorn amb força: més que la resta del model
  m.envMapIntensity = Math.max(src.envMapIntensity * 4, 0.6);
  return m;
}

/** Pell amb dispersió i ulls amb vernís (idempotent). Cridat des d'`applyModelEnv`. */
export function upgradeCharMaterials(root: THREE.Object3D): void {
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat, i) => {
      const s = mat as THREE.MeshStandardMaterial;
      if (!s.isMeshStandardMaterial) return;
      if (s.userData.charDone) {
        // applyModelEnv torna a posar la intensitat de l'entorn: la còrnia en vol més
        if (isEye(s.name)) s.envMapIntensity = Math.max(s.envMapIntensity * 4, 0.6);
        return;
      }
      if (charKnobs.sss && isSkin(s.name) && !(s as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        s.userData.charDone = true;
        addSkinSss(s);
        s.needsUpdate = true;
      } else if (charKnobs.eyeCoat && isEye(s.name)) {
        const e = eyeMaterial(s);
        e.userData.charDone = true;
        s.dispose();
        if (Array.isArray(mesh.material)) mesh.material[i] = e; else mesh.material = e;
      }
    });
  });
}
