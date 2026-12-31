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
 * v7.22: la dispersió depèn del gruix. Sense mapa de gruix, es fa servir la curvatura de la superfície (com la
 * pell «preintegrada»): on la superfície gira de pressa (orelles, ales del nas, llavis) la llum s'embolcalla més i,
 * a contrallum, hi passa una llum vermellosa. Els ulls tenen dues capes: especular de la còrnia (punt petit) i una
 * pel·lícula humida (coat) estesa i suau.
 *
 * v7.29: la pell passa a material físic amb una capa fina de coat (0,18, rugositat 0,45) i l'especular ×1,3
 * (`?skinCoat`, `?skinCoatRough`, `?skinSpec`, `?skinRough` 0,9 sobre la rugositat del mapa).
 *
 * Banc de proves per URL: `?sss=0`, `?sssWrap=r,g,b` (0.2,0.08,0.035; v7.57, abans 0.3,0.13,0.06 i 0.45,0.2,0.1), `?sssCurv` (1/200), `?sssBack` (0,3; v7.57 0,6), `?sssThin` (1,1), `?sssDebug=1` (gruix),
 * `?eyecoat=0`, `?eyeCoat` (0,6), `?eyeRough` (0,14, la del coat), `?eyeSpecRough` (0,05), `?eyeSpec` (1).
 */
import * as THREE from 'three';

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const wrapQ = q?.get('sssWrap')?.split(',').map(Number);

const nq = (k: string, d: number) => { const v = q?.get(k); return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d; };

export const charKnobs = {
  sss: q?.get('sss') !== '0',
  wrap: wrapQ && wrapQ.length === 3 && wrapQ.every(Number.isFinite) ? wrapQ as [number, number, number] : [0.2, 0.08, 0.035] as [number, number, number],
  /** curvatura (1/m) a partir de la qual la pell es considera fina (orelles, ales del nas): 1/curvK = radi */
  curvK: nq('sssCurv', 1 / 200),
  /** llum que travessa la pell fina a contrallum */
  back: nq('sssBack', 0.3),
  /** quant s'eixampla l'embolcall on la pell és fina (orelles, nas) */
  thinK: nq('sssThin', 1.1),
  /** `?sssDebug=1`: pinta el gruix estimat (blanc = pell fina) */
  debug: q?.get('sssDebug') === '1',
  eyeCoat: q?.get('eyecoat') !== '0',
  /** capa humida estesa: quantitat i rugositat (reflex ample i suau) */
  coat: nq('eyeCoat', 0.6),
  eyeRough: nq('eyeRough', 0.14),
  /** especular de la còrnia: el punt de llum petit i definit */
  eyeSpecRough: nq('eyeSpecRough', 0.05),
  eyeSpec: nq('eyeSpec', 1.0),
  /** ombra de parpelles damunt l'ull (0 = cap) i multiplicador de l'entorn a l'ull (abans 4) */
  eyeOcc: nq('eyeOcc', 0.8),
  eyeEnv: nq('eyeEnv', 1.5),
  /** pell (v7.29): una capa de greix/humitat molt fina i rugosa (coat) i una mica més d'especular */
  skinCoat: nq('skinCoat', 0.18),
  skinCoatRough: nq('skinCoatRough', 0.45),
  /** multiplica la reflectància base de la pell (F0 0,04 → ~0,05) */
  skinSpec: nq('skinSpec', 1.3),
  /** multiplica la rugositat del mapa de la pell (<1 = més brillant) */
  skinRough: nq('skinRough', 0.9),
};

const isSkin = (n: string) => /_NKD_(Head|Body)/i.test(n) && !/Mouth|Eye|Lash|Tear|Scalp/i.test(n);
const isEye = (n: string) => /^EYES_/i.test(n);

function addSkinSss(m: THREE.MeshStandardMaterial): void {
  const [r, g, b] = charKnobs.wrap;
  const f = (x: number) => x.toFixed(4);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, rn) => {
    prev?.call(m, sh, rn);
    const DIFF = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (!chunk.includes(DIFF) || !sh.fragmentShader.includes('#include <lights_fragment_begin>')) {
      console.warn('[3D] pell: no trobo la llum difusa de three.js; sense dispersió'); return;
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', 'float sssThin = 0.0;\n' + chunk.replace(DIFF, `{
          // Pell (charMaterials.ts): llum embolcallada, més ampla en vermell i encara més on la pell és fina
          vec3 sssW = vec3( ${f(r)}, ${f(g)}, ${f(b)} ) * ( 1.0 + ${f(charKnobs.thinK)} * sssThin );
          float nlRaw = dot( geometryNormal, directLight.direction );
          vec3 wrapIrr = clamp( ( vec3( nlRaw ) + sssW ) / ( 1.0 + sssW ), 0.0, 1.0 ) * directLight.color;
          reflectedLight.directDiffuse += wrapIrr * diffuseBRDF * ( 1.0 - F );
          // contrallum: la llum que travessa orelles i nas (a la cara fosca), vermellosa
          vec3 tDir = -normalize( directLight.direction + geometryNormal * 0.35 );
          float tr = pow( saturate( dot( geometryViewDir, tDir ) ), 3.0 ) * sssThin * ${f(charKnobs.back)};
          reflectedLight.directDiffuse += tr * directLight.color * material.diffuseColor * vec3( 1.0, 0.32, 0.18 );
          ${charKnobs.debug ? 'reflectedLight.directDiffuse = vec3( sssThin ) * 0.5;' : ''}
        }`))
      // gruix aproximat per la curvatura (sense normal map, que hi posa els porus): orelles i nas, més fins
      .replace('#include <lights_fragment_begin>', m.userData.sss_mask && m.map ? `sssThin = texture2D( map, vMapUv ).a;
#include <lights_fragment_begin>` : `sssThin = smoothstep( 0.25, 1.0, length( fwidth( nonPerturbedNormal ) ) / max( length( fwidth( vViewPosition ) ), 1e-6 ) * ${f(charKnobs.curvK)} );
#include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => `skin-sss3-${m.userData.sss_mask ? 'mask' : 'curv'}-${r}-${g}-${b}-${charKnobs.curvK}-${charKnobs.back}-${charKnobs.thinK}-${charKnobs.debug}`;
}

function eyeMaterial(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  // Dues capes, com als motors de personatges: la còrnia (especular petit i definit) i la pel·lícula humida
  // (coat) estesa per tot l'ull, més suau i menys brillant
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name, map: src.map, color: src.color.clone(), normalMap: src.normalMap,
    roughness: charKnobs.eyeSpecRough, metalness: 0, specularIntensity: charKnobs.eyeSpec,
    clearcoat: charKnobs.coat, clearcoatRoughness: charKnobs.eyeRough,
  });
  m.envMap = src.envMap;
  m.envMapIntensity = Math.max(src.envMapIntensity * charKnobs.eyeEnv, 0.3);
  // Ombra de les parpelles i pestanyes (v7.34): el joc hi posa una closca fosca damunt l'ull (LashShadow /
  // Eyeshadow). Sense ella l'ull reflectia tot l'entorn i semblava que brillés sol. Aquí s'enfosqueix la part de
  // dalt i els costats de l'ull (normal de l'objecte en repòs, Y amunt), llum directa i reflexos.
  const occ = charKnobs.eyeOcc;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvEyeN = normalize( objectNormal );');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeN;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        float eyeOcc = 1.0 - ${occ.toFixed(3)} * ( 0.75 * smoothstep( -0.25, 0.55, vEyeN.y ) + 0.35 * smoothstep( 0.45, 0.9, abs( vEyeN.x ) ) );
        eyeOcc = clamp( eyeOcc, 0.15, 1.0 );
        reflectedLight.directDiffuse *= eyeOcc;
        reflectedLight.indirectDiffuse *= eyeOcc;
        reflectedLight.directSpecular *= eyeOcc;
        reflectedLight.indirectSpecular *= eyeOcc * eyeOcc;
        #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= eyeOcc * eyeOcc;
        clearcoatSpecularDirect *= eyeOcc;
        #endif
      }`);
  };
  m.customProgramCacheKey = () => `eye-occ-${occ}`;
  return m;
}

function skinMaterial(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  // la pell té una pel·lícula de greix i humitat: reflex ample i suau (coat) a més de l'especular de la pell
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name, map: src.map, color: src.color.clone(), normalMap: src.normalMap, normalScale: src.normalScale.clone(),
    roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, roughness: src.roughness * charKnobs.skinRough,
    metalness: src.metalness, aoMap: src.aoMap, aoMapIntensity: src.aoMapIntensity, alphaMap: src.alphaMap,
    alphaTest: src.alphaTest, transparent: src.transparent, side: src.side, opacity: src.opacity,
    emissive: src.emissive.clone(), emissiveMap: src.emissiveMap, emissiveIntensity: src.emissiveIntensity,
    clearcoat: charKnobs.skinCoat, clearcoatRoughness: charKnobs.skinCoatRough,
    specularIntensity: 1, specularColor: new THREE.Color(charKnobs.skinSpec, charKnobs.skinSpec, charKnobs.skinSpec),
  });
  m.envMap = src.envMap;
  m.envMapIntensity = src.envMapIntensity;
  m.userData = { ...src.userData };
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
        if (isEye(s.name)) s.envMapIntensity = Math.max(s.envMapIntensity * charKnobs.eyeEnv, 0.3);
        return;
      }
      if (isSkin(s.name) && !(s as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        const k = skinMaterial(s);
        k.userData.charDone = true;
        if (charKnobs.sss) addSkinSss(k);
        s.dispose();
        if (Array.isArray(mesh.material)) mesh.material[i] = k; else mesh.material = k;
      } else if (charKnobs.eyeCoat && isEye(s.name)) {
        const e = eyeMaterial(s);
        e.userData.charDone = true;
        s.dispose();
        if (Array.isArray(mesh.material)) mesh.material[i] = e; else mesh.material = e;
      }
    });
  });
}
