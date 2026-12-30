/**
 * Ombres de contacte dels models (v7.37): oclusió ambiental cuita al pipeline (`tools/divas3d/blender/bake_ao.py`).
 *
 * El joc no porta l'oclusió de contacte entre malles a les textures (al mapa físic, B = oclusió, gairebé blanca a
 * l'espectador): la fa en pantalla. Aquí es cou un cop per model amb Blender (Cycles, atles propi a la UV «AO»)
 * i va al GLB com a `occlusionTexture`, que three.js carrega com a `aoMap`. Cost en temps real: una mostra de
 * textura més per píxel (sense passades en pantalla com SSAO/GTAO).
 *
 * three.js només fa servir l'`aoMap` a la llum indirecta (entorn). Les ombres de contacte reals (dents a la geniva,
 * peces de roba) són sobretot llum directa que no arriba, i el mapa d'ombres no té prou resolució per veure-les:
 * aquí l'oclusió també enfosqueix una part de la llum directa (`?aoDirect`, 0 = com three.js).
 *
 * Banc de proves per URL: `?ao=0` (sense), `?aoInt` (1, intensitat a la llum indirecta), `?aoDirect` (0,6),
 * `?aoMin` (0,2, terra), `?aoMB=0` (sense rebot múltiple).
 */
import * as THREE from 'three';

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const nq = (k: string, d: number) => { const v = q?.get(k); return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d; };

export const aoKnobs = {
  on: q?.get('ao') !== '0',
  intensity: nq('aoInt', 1),
  direct: Math.min(1, Math.max(0, nq('aoDirect', 0.6))),
  /** terra: l'oclusió més forta deixa passar aquesta fracció de llum (v7.39; abans 0 i l'interior de la boca era negre) */
  min: Math.min(0.9, Math.max(0, nq('aoMin', 0.2))),
  /** rebot múltiple segons el color (GTAO); `?aoMB=0` = sense */
  multibounce: q?.get('aoMB') !== '0',
};

function addAo(m: THREE.MeshStandardMaterial): void {
  const f = (x: number) => x.toFixed(3);
  const k = f(aoKnobs.direct), lo = f(aoKnobs.min), mb = aoKnobs.multibounce ? 1 : 0;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, rn) => {
    prev?.call(m, sh, rn);
    if (!sh.fragmentShader.includes('#include <aomap_fragment>')) return;
    // substitueix l'aomap_fragment de three.js (que fa servir el valor tal qual i només a la llum indirecta)
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `
      #ifdef USE_AOMAP
        // aoContact.ts: terra mínim (mai negre del tot) i rebot múltiple (Jimenez 2016, GTAO): els colors clars
        // reben la llum que reboten les parets del forat, i les dents dins la boca no queden negres
        float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
        ambientOcclusion = mix( ${lo}, 1.0, ambientOcclusion );
        vec3 aoAlb = material.diffuseColor;
        vec3 aoA = 2.0404 * aoAlb - 0.3324, aoB = -4.7951 * aoAlb + 0.6417, aoC = 2.7552 * aoAlb + 0.6903;
        vec3 aoMB = ${mb} == 1 ? max( vec3( ambientOcclusion ), ( ( ambientOcclusion * aoA + aoB ) * ambientOcclusion + aoC ) * ambientOcclusion ) : vec3( ambientOcclusion );
        reflectedLight.indirectDiffuse *= aoMB;
        #if defined( USE_CLEARCOAT )
          clearcoatSpecularIndirect *= ambientOcclusion;
        #endif
        #if defined( USE_SHEEN )
          sheenSpecularIndirect *= ambientOcclusion;
        #endif
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
          reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
        #endif
        // les ombres de contacte també treuen part de la llum directa (el mapa d'ombres no les resol)
        vec3 aoD = mix( vec3( 1.0 ), aoMB, ${k} );
        reflectedLight.directDiffuse *= aoD;
        reflectedLight.directSpecular *= aoD;
      #endif`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|ao${k},${lo},${mb}`;
}

/** Aplica les ombres de contacte als materials que porten `aoMap` (idempotent). Cridat des d'`applyModelEnv`. */
export function applyContactAo(root: THREE.Object3D): void {
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const s = mat as THREE.MeshStandardMaterial;
      if (!s.isMeshStandardMaterial || !s.aoMap || s.userData.aoDone) continue;
      s.userData.aoDone = true;
      // els ulls no la reben (v7.38): el globus dins la conca sortia negre a les vores (bake_ao.NO_RECEIVE)
      if (!aoKnobs.on || /eye|cornea|iris|tear/i.test(s.name)) { s.aoMap = null; s.needsUpdate = true; continue; }
      s.aoMapIntensity = aoKnobs.intensity;
      addAo(s);
      s.needsUpdate = true;
    }
  });
}
