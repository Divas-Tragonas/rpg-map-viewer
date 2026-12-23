/**
 * Exposició i llum compartides pels materials d'efecte (v6.95, docs/3d-bg3-lsfx.md §7.1).
 */
import * as THREE from 'three';

/**
 * Escala de l'emissiu dels efectes abans del tonemapping únic (passada HDR, materials/hdr.ts; ACES de three, que ja
 * divideix per 0,6). Una sola exposició per a totes les màgies, calibrada amb la taula E dels vídeos del joc (mètode a
 * docs/3d-bg3-lsfx.md §7.1) [I calibrat].
 */
export const FX_TONE: THREE.IUniform<number> = { value: 1.4 };
/**
 * Llum fixa dels materials il·luminats (Lit, 4DLighting, VAT…), compartida per totes les famílies.
 * Al joc el buffer HDR és pre-exposat: les llums es multipliquen per l'exposició automàtica E (t26[0] als PS Lit i al
 * cel, PPReExpose, PPCalculateEV) i l'emissiu s'hi escriu sense E [V asm]. Aquí FX_TONE fa el paper de l'escala de
 * l'emissiu, i la llum dels il·luminats es divideix per FX_TONE perquè el resultat il·luminat no en depengui (com al
 * joc, on l'exposició el normalitza). Valors base: blanc al sol ≈ el blanc dels personatges de l'app [I].
 */
// (×0,6 respecte de la v4f2da77: ara el tonemapping és l'ACES de three, que multiplica per 1/0,6, com als personatges)
export const FX_LIGHT_BASE = { sun: new THREE.Vector3(0.78, 0.762, 0.72), ambient: new THREE.Vector3(0.36, 0.378, 0.42) };
export const FX_LIGHT = {
  sunDir: { value: new THREE.Vector3(0.4, 1, 0.3).normalize() } as THREE.IUniform<THREE.Vector3>,
  sunColor: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  ambient: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  /** 1 / FX_TONE: per a les famílies amb la llum escrita al codi */
  litScale: { value: 1 } as THREE.IUniform<number>,
  /** llum mitjana (cel + mig sol) per a les famílies que pinten l'albedo sense llum (PBR del joc omès) */
  flat: { value: 1 } as THREE.IUniform<number>,
};
/**
 * Escala de la llum de l'escena per als materials il·luminats (1 = ple sol, com abans). Ronda 3: l'escena de proves de
 * cada clip (dev/models3d) hi posa la llum del clip (interiors foscos ≈ 0,1), la mateixa escala que aplica a les llums
 * de three, perquè el toll d'àcid o el greix no surtin amb llum de ple sol damunt d'un terra de graner [I].
 */
let lightScale = 1;
export function setFxLightScale(s: number): void { lightScale = s; setFxExposure(FX_TONE.value); }
/** canvia l'escala de l'emissiu (FX_TONE) i compensa la llum dels materials il·luminats */
export function setFxExposure(k: number): void {
  FX_TONE.value = k;
  FX_LIGHT.litScale.value = lightScale / k;
  const b = FX_LIGHT_BASE;
  FX_LIGHT.flat.value = ((b.ambient.x + b.ambient.y + b.ambient.z) / 3 + 0.5 * (b.sun.x + b.sun.y + b.sun.z) / 3) * lightScale / k;
  FX_LIGHT.sunColor.value.copy(FX_LIGHT_BASE.sun).multiplyScalar(lightScale / k);
  FX_LIGHT.ambient.value.copy(FX_LIGHT_BASE.ambient).multiplyScalar(lightScale / k);
}
/** corba (proves): 0 = ACES de Narkowicz, 1 = ACES de Hill, 2 = Hill + codificació sRGB */
export const FX_CURVE: THREE.IUniform<number> = { value: 2 };
setFxExposure(FX_TONE.value);
