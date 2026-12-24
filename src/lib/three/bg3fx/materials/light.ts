/**
 * Exposició i llum compartides pels materials d'efecte (v6.95, docs/3d-bg3-lsfx.md §7.1).
 */
import * as THREE from 'three';

/**
 * Escala de l'emissiu dels efectes abans del tonemapping únic (passada HDR, materials/hdr.ts; ACES de three, que ja
 * divideix per 0,6). El joc escriu l'emissiu al buffer pre-exposat sense tocar-lo [V asm]: el valor del shader ÉS el que
 * entra a l'ACES → 0,6 aquí [V mesurat: les flames de fireball (p97) fan 7,1/3,7/3,7/6,0 al joc i en feien
 * 11,6/11,8/9,4/12,6 amb 1,4; docs/3d-bg3-lsfx.md §7.2]. L'escena ha d'estar exposada com la del joc de dia (mitjana
 * logarítmica ≈ 0,104, `__m3dLum` al demo).
 */
export const FX_TONE: THREE.IUniform<number> = { value: 0.6 };
/**
 * Llum fixa dels materials il·luminats (Lit, 4DLighting, VAT…), compartida per totes les famílies.
 * Al joc el buffer HDR és pre-exposat: les llums es multipliquen per l'exposició automàtica E (t26[0] als PS Lit i al
 * cel, PPReExpose, PPCalculateEV) i l'emissiu s'hi escriu sense E [V asm]. Aquí FX_TONE fa el paper de l'escala de
 * l'emissiu, i la llum dels il·luminats es divideix per FX_TONE perquè el resultat il·luminat no en depengui (com al
 * joc, on l'exposició el normalitza).
 * És la de l'escena (`setFxSceneLight`, cada fotograma): el fum i la pols han de tenir la mateixa claror que el terra i
 * els personatges del costat. Amb una llum fixa a part, el fum sortia fins a 2,6 cops més clar que l'escena (blanc).
 * Els valors inicials només es fan servir si l'escena no té cap llum.
 */
export const FX_LIGHT_BASE = { sun: new THREE.Vector3(0.78, 0.762, 0.72), ambient: new THREE.Vector3(0.36, 0.378, 0.42) };
export const FX_LIGHT = {
  sunDir: { value: new THREE.Vector3(0.4, 1, 0.3).normalize() } as THREE.IUniform<THREE.Vector3>,
  sunColor: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  ambient: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  /** cares blanques que miren amunt i avall, sense el sol (fxPbr) */
  sky: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  ground: { value: new THREE.Vector3() } as THREE.IUniform<THREE.Vector3>,
  /** ombra del sol de l'escena: mapa de profunditat, món → mapa, i (intensitat, bias, radi del filtre en UV); x 0 = sense */
  sunMap: { value: null } as THREE.IUniform<THREE.Texture | null>,
  sunMat: { value: new THREE.Matrix4() } as THREE.IUniform<THREE.Matrix4>,
  sunSh: { value: new THREE.Vector4() } as THREE.IUniform<THREE.Vector4>,
};
/** canvia l'escala de l'emissiu (FX_TONE) i compensa la llum dels materials il·luminats */
export function setFxExposure(k: number): void {
  FX_TONE.value = k;
  FX_LIGHT.sunColor.value.copy(FX_LIGHT_BASE.sun).multiplyScalar(1 / k);
  FX_LIGHT.ambient.value.copy(FX_LIGHT_BASE.ambient).multiplyScalar(1 / k);
  FX_LIGHT.sky.value.copy(FX_LIGHT.ambient.value);
  FX_LIGHT.ground.value.copy(FX_LIGHT.ambient.value);
}

/** Llum fixa d'una escena: el que torna una superfície blanca (color × intensitat / π) de cada font. */
export interface SceneLight {
  sky: THREE.Vector3;
  ground: THREE.Vector3;
  sun: THREE.Vector3;
  /** cap al sol (món) */
  dir: THREE.Vector3;
  light: THREE.DirectionalLight | null;
}
/** luminància (Rec. 709) */
export const lum = (v: THREE.Vector3) => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
const _c = new THREE.Vector3(), _p = new THREE.Vector3();
/** Suma els llums de cel i ambient de l'escena (fills directes) i agafa el sol més fort. null si no n'hi ha cap. */
export function sceneLight(scene: THREE.Object3D): SceneLight | null {
  const o: SceneLight = { sky: new THREE.Vector3(), ground: new THREE.Vector3(), sun: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), light: null };
  let any = false;
  for (const ch of scene.children) {
    const l = ch as THREE.HemisphereLight & THREE.DirectionalLight & THREE.AmbientLight;
    if (!l.isLight || !l.visible || !(l.intensity > 0)) continue;
    const k = l.intensity / Math.PI;
    _c.set(l.color.r, l.color.g, l.color.b).multiplyScalar(k);
    if (l.isHemisphereLight) {
      o.sky.add(_c);
      o.ground.add(_c.set(l.groundColor.r, l.groundColor.g, l.groundColor.b).multiplyScalar(k));
    } else if (l.isAmbientLight) { o.sky.add(_c); o.ground.add(_c); } else if (l.isDirectionalLight && lum(_c) > lum(o.sun)) {
      o.sun.copy(_c);
      // al primer fotograma encara no s'han calculat (les fa el render)
      l.updateWorldMatrix(true, false); l.target.updateWorldMatrix(true, false);
      o.dir.setFromMatrixPosition(l.matrixWorld).sub(_p.setFromMatrixPosition(l.target.matrixWorld)).normalize();
      o.light = l;
    } else continue;
    any = true;
  }
  return any ? o : null;
}
/** La llum de l'escena passa a ser la dels materials d'efecte il·luminats (materials/hdr.ts, cada fotograma). */
export function setFxSceneLight(l: SceneLight | null): void {
  if (!l) return;
  const k = 1 / Math.max(1e-3, FX_TONE.value);
  FX_LIGHT.sunColor.value.copy(l.sun).multiplyScalar(k);
  FX_LIGHT.ambient.value.copy(l.sky).add(l.ground).multiplyScalar(0.5 * k);
  FX_LIGHT.sky.value.copy(l.sky).multiplyScalar(k);
  FX_LIGHT.ground.value.copy(l.ground).multiplyScalar(k);
  if (l.light) FX_LIGHT.sunDir.value.copy(l.dir);
  const sh = l.light?.castShadow ? l.light.shadow : null, map = (sh?.map?.depthTexture ?? null) as THREE.DepthTexture | null;
  if (sh && map && map.compareFunction !== null) {
    FX_LIGHT.sunMap.value = map;
    // per referència: three la torna a calcular quan pinta l'ombra, després d'això i abans dels materials
    FX_LIGHT.sunMat.value = sh.matrix;
    FX_LIGHT.sunSh.value.set(sh.intensity, sh.bias, sh.radius / sh.mapSize.x, sh.radius / sh.mapSize.y);
  } else {
    FX_LIGHT.sunMap.value = null;
    FX_LIGHT.sunSh.value.set(0, 0, 0, 0);
  }
}
/** corba (proves): 0 = ACES de Narkowicz, 1 = ACES de Hill, 2 = Hill + codificació sRGB */
export const FX_CURVE: THREE.IUniform<number> = { value: 2 };
setFxExposure(FX_TONE.value);

/**
 * Fracció de la llum del sol i de les llums dels efectes que agafen el fum i la pols, respecte d'una paret blanca de cara (el
 * cel i el terra els arriben sencers, per tots els costats) [V mesurat, ±40 %, a l'espera de llegir-ne la fórmula a l'asm]:
 *  · lightning, fum dels peus (4DLighting, SmokeColor 0,2/0,17/0,16): entra a l'ACES a 0,064/0,074/0,068 → la llum, vista a
 *    través del mapa de direccions, fa 0,32/0,43/0,42; i amb el llamp encès hi suma 0,3/0,9/2,0 del blau de la llum;
 *  · thunder, pols (color × (llum + 0,1)): 0,21/0,21/0,17 quan ja només queda la pols → 0,54/0,86/0,84.
 * El terra d'aquests vídeos fa ombra/sol = 0,2/0,3/0,4: al cel li toquen 0,22/0,33/0,42 i al sol 0,86/0,77/0,64.
 */
const FX_AIR_GAIN = 0.5;
/** llums dels efectes que toquen els materials d'efecte il·luminats (fum, pols, roques…): les més fortes */
export const FX_MAX_LIT = 6;
export const FX_LIT = {
  /** xyz posició (món), w radi (m) */
  pos: { value: Array.from({ length: FX_MAX_LIT }, () => new THREE.Vector4(0, 0, 0, 1)) } as THREE.IUniform<THREE.Vector4[]>,
  /** rgb color lineal × J (compensat per FX_TONE) */
  col: { value: Array.from({ length: FX_MAX_LIT }, () => new THREE.Vector4()) } as THREE.IUniform<THREE.Vector4[]>,
  n: { value: 0 } as THREE.IUniform<number>,
};
/** llums d'efecte d'aquest fotograma per als materials il·luminats (materials/hdr.ts renderFx) */
export function setFxLitLights(lights: { pos: THREE.Vector3; rgb: [number, number, number]; radius: number }[]): void {
  const n = Math.min(FX_MAX_LIT, lights.length), g = 1 / Math.max(1e-3, FX_TONE.value);
  for (let i = 0; i < n; i++) {
    const L = lights[i];
    FX_LIT.pos.value[i].set(L.pos.x, L.pos.y, L.pos.z, Math.max(1e-3, L.radius));
    FX_LIT.col.value[i].set(L.rgb[0] * g, L.rgb[1] * g, L.rgb[2] * g, 0);
  }
  FX_LIT.n.value = n;
}
/** GLSL: llum dels efectes al fragment, per al fum, la pols i els no il·luminats que barregen la llum de l'entorn */
export const FX_LIT_GLSL = /* glsl */`
uniform vec4 uFxLitP[${FX_MAX_LIT}];
uniform vec4 uFxLitC[${FX_MAX_LIT}];
uniform float uFxLitN;
vec3 fxEffectLight() {
  vec3 s = vec3(0.0);
  for (int i = 0; i < ${FX_MAX_LIT}; i++) {
    if (float(i) >= uFxLitN) break;
    vec3 L = uFxLitP[i].xyz - vWorldPos;
    float d2 = dot(L, L), w = clamp(1.0 - pow(d2 / (uFxLitP[i].w * uFxLitP[i].w), 2.0), 0.0, 1.0);
    // + 0,25 m²: el fum és un volum; a tocar de la llum no hi ha d'haver cap punt infinit
    s += uFxLitC[i].rgb * (${FX_AIR_GAIN.toFixed(2)} * w * w / (d2 + 0.25));
  }
  return s;
}
`;

/** GLSL: la llum fixa de l'escena i l'ombra del sol */
export const FX_SUN_GLSL = /* glsl */`
uniform vec3 uFxPbrSky;
uniform vec3 uFxPbrGround;
uniform vec3 uFxPbrSun;
uniform vec3 uFxPbrDir;
uniform highp sampler2DShadow uFxSunMap;
uniform mat4 uFxSunMat;
uniform vec4 uFxSunSh;
float fxSunShadow(vec3 P) {
  if (uFxSunSh.x <= 0.0) return 1.0;
  vec4 c = uFxSunMat * vec4(P, 1.0);
  c.xyz /= c.w;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853, s = 0.0;
  for (int i = 0; i < 5; i++) {
    float a = float(i) * 2.3999632 + phi;
    s += texture(uFxSunMap, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 5.0) * uFxSunSh.zw, c.z + uFxSunSh.y));
  }
  return mix(1.0, s * 0.2, uFxSunSh.x);
}
`;

/**
 * GLSL: la llum que escampa l'aire en un punt. És el que els shaders d'efecte del joc en diuen «FogColor» (paràmetres
 * `_Use_FogColor`, `FogAmount`, `FogColorAmount`, `Enviro_Lightning_Mix` i la llum del fum 4DLighting): el bloc de la boira
 * volumètrica i l'ambient [V asm: t24, t25, cb6]. Amb 1 (com fins ara), el fum i la pols sortien blancs.
 */
export const FX_ENV_GLSL = /* glsl */`
vec3 fxEnvLight() {
  float sh = 1.0;
  if (uFxSunSh.x > 0.0) {
    vec4 c = uFxSunMat * vec4(vWorldPos, 1.0);
    c.xyz /= c.w;
    if (c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0 && c.z < 1.0) sh = mix(1.0, texture(uFxSunMap, vec3(c.xy, c.z + uFxSunSh.y)), uFxSunSh.x);
  }
  return 0.5 * (uFxPbrSky + uFxPbrGround) + uFxPbrSun * (${FX_AIR_GAIN.toFixed(2)} * sh) + fxEffectLight();
}
`;

/** `fxTangent(N, uv, t)`: el vector `t` d'un mapa de normals, ja descodificat, posat al món damunt d'una superfície de normal
 *  N. La base tangent surt de les derivades de la posició i de les UV (uv en convenció de three, v amunt). Vol vWorldPos. */
export const FX_TANGENT_GLSL = /* glsl */`
vec3 fxTangent(vec3 N, vec2 uv, vec3 t) {
  vec3 p1 = dFdx(vWorldPos), p2 = dFdy(vWorldPos);
  vec2 d1 = dFdx(uv), d2 = dFdy(uv);
  vec3 a = cross(p2, N), b = cross(N, p1), T = a * d1.x + b * d2.x, B = a * d1.y + b * d2.y;
  float m = max(dot(T, T), dot(B, B));
  if (m < 1e-20) return N;
  // si N mira enrere respecte de la cara que es veu, la base surt girada
  m = (dot(N, cross(p1, p2)) < 0.0 ? -1.0 : 1.0) * inversesqrt(m);
  return normalize((T * t.x - B * t.y) * m + N * t.z);
}
`;

/** `fxCosN()`: normal del cos amb el relleu del mapa de normals del personatge, per a les capes. El joc hi lliga el
 *  `normalmap` del material que té a sota [V asm: Fresnel_Default_01, FresnelScroll, SceneColor_Fresnel, InvisibleStatus], i
 *  per això la vora clara de Cure Wounds ressegueix els cordons, les costures i els plecs de la roba [V bg3.wiki]. El
 *  mapa el posa la capa (player.ts `materialFor`); `uFxCosK` = la seva força, 0 = el personatge no en té. */
export const FX_COS_GLSL = /* glsl */`
uniform sampler2D uFxCosNrm;
uniform vec2 uFxCosK;
vec3 fxCosN() {
  vec3 N = normalize(vNormal);
  if (uFxCosK.x == 0.0) return N;
  vec3 m = texture2D(uFxCosNrm, vUv).xyz * 2.0 - 1.0;
  return fxTangent(N, vUv, vec3(m.xy * uFxCosK, m.z));
}
`;

/**
 * GLSL: PBR dels materials il·luminats del joc (`…_Lit_…`, `…DefaultLit…`, superfícies i decals diferits). Al joc van al
 * GBuffer (base, metall, rugositat, normal, F0 = 0,16·Reflectance²) i reben el sol, el cel (IBL) i les llums [V entrades,
 * asm]; aquí: GGX amb Smith i Schlick per al sol (amb l'ombra de l'escena) i les llums dels efectes, i el cel i el terra de
 * l'escena com a IBL uniforme (aproximació de Karis) [I]. Sense l'especular els líquids semblaven paper.
 * `FX_IN_SCENE`: el material es pinta amb l'escena i les llums dels efectes ja hi posen el difús (hdr.ts relight): aquí
 * només n'hi falta l'especular.
 */
export const FX_PBR_GLSL = /* glsl */`
// × π: les llums arriben com el que torna una cara blanca (E / π)
vec3 fxGgx(vec3 F0, float a, float nv, vec3 N, vec3 V, vec3 L, float nl) {
  vec3 H = normalize(V + L);
  float a2 = a * a, nh = clamp(dot(N, H), 0.0, 1.0), d = nh * nh * (a2 - 1.0) + 1.0;
  float f = 1.0 - clamp(dot(V, H), 0.0, 1.0);
  vec3 F = F0 + (1.0 - F0) * f * f * f * f * f;
  return F * (a2 / (d * d) * 0.5 / max(mix(2.0 * nl * nv, nl + nv, a), 1e-4));
}
vec3 fxPbr(vec3 base, float metal, float rough, float refl, float occ, vec3 N) {
  vec3 V = normalize(cameraPosition - vWorldPos);
  N = normalize(N);
  // una normal de mapa que mira enrere es torna fins a la silueta
  float nv = dot(N, V);
  if (nv < 0.02) { N = normalize(N + V * (0.02 - nv)); nv = 0.02; }
  float a = clamp(rough * rough, 0.03, 1.0);
  vec3 dif = base * (1.0 - metal), F0 = mix(vec3(0.16 * refl * refl), base, metal);
  vec3 irr = mix(uFxPbrGround, uFxPbrSky, 0.5 + 0.5 * N.y);
  vec3 env = mix(uFxPbrGround, uFxPbrSky, smoothstep(-0.2 - 0.8 * rough, 0.2 + 0.8 * rough, reflect(-V, N).y));
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  vec2 ab = vec2(-1.04, 1.04) * (min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y) + r.zw;
  vec3 o = (dif * irr + (F0 * ab.x + ab.y) * env) * occ;
  float nl = dot(N, uFxPbrDir);
  if (nl > 0.0) o += (dif + fxGgx(F0, a, nv, N, V, uFxPbrDir, nl)) * uFxPbrSun * (nl * fxSunShadow(vWorldPos + 0.02 * N));
  for (int i = 0; i < ${FX_MAX_LIT}; i++) {
    if (float(i) >= uFxLitN) break;
    vec3 L = uFxLitP[i].xyz - vWorldPos;
    float d2 = dot(L, L), w = d2 / (uFxLitP[i].w * uFxLitP[i].w);
    nl = dot(N, L);
    if (w >= 1.0 || nl <= 0.0) continue;
    L /= sqrt(max(d2, 1e-6)); nl = dot(N, L); w = 1.0 - w * w;
    vec3 s = fxGgx(F0, a, nv, N, V, L, nl);
#ifndef FX_IN_SCENE
    s += dif;
#endif
    o += s * uFxLitC[i].rgb * (nl * w * w / max(d2, 0.01));
  }
  return o;
}
// normal de món d'un mapa de normals del joc (n = canals X i Y crus, 0..1; el verd mira cap avall de la imatge) damunt d'una
// superfície de normal N
vec3 fxNormalMap(vec3 N, vec2 uv, vec2 n, float k) {
  n = n * 2.0 - 1.0;
  return fxTangent(N, uv, vec3(n * k, sqrt(max(1.0 - dot(n, n), 1e-4))));
}
// normal de món d'un mapa de normals estès a terra amb les UV del món (u = x, v = z): el verd del joc mira cap a v del DX,
// que aquí és −z (les textures es giren en carregar-les, com l'eix Z del món)
vec3 fxUpNormal(vec2 n, float k) {
  n = n * 2.0 - 1.0;
  return normalize(vec3(n.x * k, sqrt(max(1.0 - dot(n, n), 0.0)), -n.y * k) + vec3(0.0, 1e-3, 0.0));
}
`;

/** `fxBlackbody(K)`: color d'un cos a K graus Kelvin, lineal i HDR, en lloc de la LUT del motor (t124, x = K/12000):
 *  cromaticitat de Planck (Krystek 1985) amb Y = 1 × (T/2500)⁴, la fórmula habitual dels motors. 1000 K és vermell gairebé
 *  negre i 6000 K, blanc encegador (33×). Amb un color normalitzat a 1 (v6.95) l'explosió de Fireball era un núvol taronja
 *  pla en lloc de fils de foc i fum fosc [V que és HDR: `PostBlackbody_Intensity` = 1 al mateix material on el camí sense cos
 *  negre porta `HeatIntensity` = 125. V la llei, contra el vídeo: la temperatura del fum 0,42–0,55 s després de l'impacte
 *  (1720–1870 K, llegida del nostre vídeo) dona R 0,65–0,83 i G 0,12–0,17; al del joc, 0,54–0,83 i 0,14–0,20] */
export const FX_BLACKBODY_GLSL = /* glsl */`
vec3 fxBlackbody(float K) {
  float T = clamp(K, 0.0, 12000.0);
  float u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1.0 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
  float v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1.0 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
  vec3 c = vec3(1.5 * u / v, 1.0, 0.0);                       // XYZ amb Y = 1: x = 3u/d, y = 2v/d, d = 2u − 8v + 4
  c.z = (2.0 * u - 8.0 * v + 4.0) / (2.0 * v) - c.x - 1.0;
  c = vec3(dot(vec3(3.2404542, -1.5371385, -0.4985314), c), dot(vec3(-0.9692660, 1.8760108, 0.0415560), c), dot(vec3(0.0556434, -0.2040259, 1.0572252), c));
  float k = T / 2500.0;
  k *= k;
  return max(c, 0.0) * (k * k);
}
`;
