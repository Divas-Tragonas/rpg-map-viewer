/**
 * Famílies de malla il·luminades que faltaven (v6.95 ronda 2), traduïdes de l'asm del joc
 * (`build/shaders/<família>/FOR_0_vs.asm` i `FOR_1_ps.asm`, DX11):
 *  1. VFX_Model_AlphaBlend_DefaultLit_Emissive_DirectionalOnly_Displace_Animated_Vine_01 — lianes d'Entangle.
 *  2. VFX_Model_AlphaTest_Lit_TwoSided_UvDistortion_MotionVector_Threshold_Normal_Curve_Splash_01 — esquitx d'Acid Arrow.
 * Totes dues són il·luminades (llegeixen t26, l'exposició del joc, per a la llum): aquí la llum és la compartida
 * `FX_LIGHT` (materials/light.ts: cel + sol fix, compensada per l'exposició dels efectes) [I]. S'ometen l'IBL, l'especular
 * PBR, les ombres, la boira (t24), el mapa de normals (sense tangents a l'app: normal de vèrtex) [I] i el cos negre de
 * Splash (t124, `_Use_Blackbody` = 0 a l'únic material que el fa servir).
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_LIGHT } from './light';

export const COMMON = /* glsl */`
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vDyn;
varying vec3 vNormal;
varying vec3 vViewDir;
uniform vec3 uFxSunColor;
uniform vec3 uFxAmbient;
uniform vec3 uFxSunDir;
float fxSat(float x) { return clamp(x, 0.0, 1.0); }
// pow com fxc: exp2(log2(max(|x|, 1e-4)) · e)
float fxPw(float x, float e) { return exp2(log2(max(abs(x), 1e-4)) * e); }
float fxSm(float x) { x = fxSat(x); return x * x * (3.0 - 2.0 * x); }
// difús amb la llum compartida (cel + sol) [I: el joc fa PBR complet amb IBL i les llums de l'escena]
vec3 fxDiffuse(vec3 albedo, vec3 N) { return albedo * (uFxAmbient + uFxSunColor * max(dot(N, normalize(uFxSunDir)), 0.0)); }
`;

type V = number[];
export function uni(inp: FxMatInput, s: Record<string, number>, v: Record<string, V>, t: string[]): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  const name = (k: string) => 'u_' + k.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '').replace(/__+/g, '_');
  for (const [k, d] of Object.entries(s)) u[name(k)] = { value: inp.scalars[k] ?? d };
  for (const [k, d] of Object.entries(v)) {
    const x = inp.vectors[k] ?? d;
    u[name(k)] = { value: x.length === 2 ? new THREE.Vector2(x[0], x[1]) : x.length === 3 ? new THREE.Vector3(x[0], x[1], x[2]) : new THREE.Vector4(x[0], x[1], x[2], x[3] ?? 1) };
  }
  for (const k of t) u['u_fxHas_' + k] = { value: inp.textures[k] ? 1 : 0 };
  u.uFxSunColor = FX_LIGHT.sunColor; u.uFxAmbient = FX_LIGHT.ambient; u.uFxSunDir = FX_LIGHT.sunDir;
  return u;
}

// ═══════════ 1. Vine_01 (lianes d'Entangle) ═══════════
const VINE = 'VFX_Model_AlphaBlend_DefaultLit_Emissive_DirectionalOnly_Displace_Animated_Vine_01';
const VINE_S = { WPO_Min_Position: -0.0809, WPO_MovingMask_Pow: 2, Med_Color_Brightness: 5, Hi_Color_Brightness: 10, GradientSine: -2, FresnelPower: 1, Use_MeshVertexColor: 0, Reflectance: 0.5 };
const VINE_V: Record<string, V> = {
  TEST_RemapDynamicPara: [0, 1], WPO_2dn_Mask: [1, 0.85], MeshsEndsMask_Start_End: [0.5, 1], Texture_Tiling: [2, 15],
  Med_Color: [0.017, 0.0915, 0.006], Hi_Color: [0.42, 0.53, 0.136], _MeshVertexColor: [1, 1, 1, 1],
};
const VINE_T = ['NrmlMap', 'BaseColor', 'PhysicalMap'];

// VS (FOR_0_vs.asm l.55-87): la liana es desplaça per la normal WPO_Min_Position (cap endins) fora d'una màscara que
// avança per la UV v amb Dyn.x (ona triangular ^ WPO_MovingMask_Pow) i que no toca els extrems (WPO_2dn_Mask) [V].
// El joc ho fa amb la normal de món; aquí en espai d'objecte (escala de la malla = 1 a les lianes) [I].
const VINE_VS = /* glsl */`
vec3 fxPosition(vec3 p) {
  float w = mix(u_TEST_RemapDynamicPara.x, u_TEST_RemapDynamicPara.y, iDyn.x) + uv.y;
  float gate = (w >= -0.5 && w < 0.5) ? 1.0 : 0.0;
  float tri = abs(fract(w + 0.5) * 2.0 - 1.0);
  float m = (1.0 - exp2(log2(max(tri, 1e-4)) * u_WPO_MovingMask_Pow)) * gate;
  float e = clamp((uv.y - u_WPO_2dn_Mask.x) / (u_WPO_2dn_Mask.y - u_WPO_2dn_Mask.x), 0.0, 1.0);
  m *= e * e * (3.0 - 2.0 * e);
  return p + normalize(normal) * (u_WPO_Min_Position - m * u_WPO_Min_Position);
}`;

const VINE_FS = /* glsl */`${COMMON}
void main() {
  // visibilitat (ps l.64-74): -0,5 ≤ w < 0,5, w = remap(Dyn.x) + v; alfa = _MeshVertexColor.w × alfa del component
  float w = mix(u_TEST_RemapDynamicPara.x, u_TEST_RemapDynamicPara.y, vDyn.x) + vUv.y;
  float a = (w >= -0.5 && w < 0.5) ? u_MeshVertexColor.w * vColor.a : 0.0;
  if (a - 0.5 * vColor.a < 0.0) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(vViewDir);
  // emissiu (l.84-97): rampa Med → Hi al llarg de v (MeshsEndsMask) × Dyn.y
  float sd = fxSm((vUv.y - u_MeshsEndsMask_Start_End.x) / (u_MeshsEndsMask_Start_End.y - u_MeshsEndsMask_Start_End.x)) * vDyn.y;
  vec3 med = u_Med_Color * u_Med_Color_Brightness * fxSat(2.0 * sd);
  vec3 E = mix(med, u_Hi_Color * u_Hi_Color_Brightness, fxSat(2.0 * sd - 1.0));
  // alternativa amb el color de vèrtex (l.98-123): Fresnel × (Dyn.y o pols sin(t·GradientSine + v)^40)
  float pulse = fxPw(max(sin(uTime * u_GradientSine + vUv.y), 1e-4), 40.0);
  vec3 fr = fxPw(1.0 - fxSat(dot(N, V)), u_FresnelPower) * u_MeshVertexColor.rgb;
  E = mix(E, max(fr * vDyn.y, fr * pulse), u_Use_MeshVertexColor);
  // albedo PBR (l.130-136): BaseColor × (1 − metall)
  vec2 tuv = vUv * u_Texture_Tiling;
  vec3 base = texture2D(t_BaseColor, tuv).rgb;
  float metal = u_fxHas_PhysicalMap > 0.5 ? texture2D(t_PhysicalMap, tuv).r : 0.0;
  vec3 col = fxDiffuse(base * (1.0 - metal), N) + E;
  gl_FragColor = vec4(max(col, 0.0), a);
}`;

registerFamily(VINE, (inp): FxMatSpec => ({
  fragmentShader: VINE_FS,
  vertexChunk: VINE_VS,
  uniforms: uni(inp, VINE_S, VINE_V, VINE_T),
  blend: 'alpha', twoSided: false, depthWrite: false,
  font: `${VINE} FOR_0_vs/FOR_1_ps [V]; llum: FX_LIGHT difusa [I]; mapa de normals omès [I]`,
}));

// ═══════════ 2. Splash_01 (esquitx d'Acid Arrow) ═══════════
const SPLASH = 'VFX_Model_AlphaTest_Lit_TwoSided_UvDistortion_MotionVector_Threshold_Normal_Curve_Splash_01';
const SPLASH_S = {
  WPO_MaskRamp_Reflect: 0, WPO_Map_is_RGB: 0, UV_Y_Stretch: 1, Invert_Threshold_Gradient: 1, Debug: 0, __Erosion_use_P_Alpha: 0,
  Border_Sharpness: 0.5, Invert_Emissive: 1, Emissive_Contrast: 1, Ramp_PostRamp_Intensity: 1, Ramp_PreRamp_Intensity: 1,
  Ramp_PreRamp_EXP: 1, Ramp_PostRamp_EXP: 1, __Use_GradientMap: 0, _Use_Blackbody: 0, Use_Emissive: 0, FluidColor_ShadowContrast: 1,
  Reflectance: 0.5, Roughness: 0.2,
};
const SPLASH_V: Record<string, V> = {
  WPO_MaskRamp_SmoothStep: [0, 1], TextureUV: [1.5, 1.5], TextureScrolling: [1, 1], UV_Pan_Speed: [0, 1], UV_Tiling: [1, 1],
  Edge_SmthStep_Bottom: [0, 1], Edge_SmthStep_Top: [0.3, -0.1], MotionVector_Strengh: [-0.5, -0.5], WPO_Strenght: [0, 0.035, 0],
  FluidColor: [0.2857, 0.0345, 0.0286], FluidColor_Light: [0.2857, 0.0345, 0.0286], _MeshVertexColor: [1, 1, 1, 1],
};
const SPLASH_T = ['WPO_Map', 'MotionVectorMap', 'Erosion_Map', 'ColorRamp', 'NormalMap'];

// VS (FOR_0_vs.asm l.48-75): desplaçament per la normal amb el soroll WPO_Map (UV × TextureUV + t × TextureScrolling),
// (soroll − 0,5)·2 × WPO_Strenght × màscara en v (WPO_MaskRamp) × Dyn.y [V]; en espai d'objecte [I]
const SPLASH_VS = /* glsl */`
vec3 fxPosition(vec3 p) {
  float r = (abs(fract(uv.y + 0.5) * 2.0 - 1.0) - 1.0) * u_WPO_MaskRamp_Reflect + 1.0;
  float m = clamp((r - u_WPO_MaskRamp_SmoothStep.x) / (u_WPO_MaskRamp_SmoothStep.y - u_WPO_MaskRamp_SmoothStep.x), 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 t = texture2D(t_WPO_Map, uv * u_TextureUV + uTime * u_TextureScrolling).xyz;
  t = mix(vec3(t.x), t, u_WPO_Map_is_RGB);
  return p + normalize(normal) * (t - 0.5) * 2.0 * u_WPO_Strenght * m * iDyn.y;
}`;

const SPLASH_FS = /* glsl */`${COMMON}
void main() {
  // llindar en v (ps l.69-106): v^UV_Y_Stretch (invertit), dues vores suaus, ^ (3 × alfa de vèrtex)
  float Y = fxPw(vUv.y, u_UV_Y_Stretch);
  vec2 uvT = vec2(vUv.x, Y) * u_UV_Tiling + uTime * u_UV_Pan_Speed;
  float inv = ceil(u_Invert_Threshold_Gradient);
  float y = inv * (1.0 - 2.0 * Y) + Y;
  float g = min(fxSm((y - u_Edge_SmthStep_Bottom.x) / (u_Edge_SmthStep_Bottom.y - u_Edge_SmthStep_Bottom.x))
              + fxSm((y - u_Edge_SmthStep_Top.x) / (u_Edge_SmthStep_Top.y - u_Edge_SmthStep_Top.x)), 1.0);
  float va = u_MeshVertexColor.w * vColor.a;
  float k = mix(va, fract(uTime), u_Debug) * 3.0;
  float thr = fxPw(max(g, 1e-4), k);
  thr = mix(thr, (1.0 - va) * 1.1 - 0.1, u_Erosion_use_P_Alpha);
  // distorsió per vectors de moviment (l.107-112) i erosió (l.113-121): tall a 0,01 i a 0,1 × alfa
  vec3 mv = texture2D(t_MotionVectorMap, uvT).xyz;
  vec2 uv2 = uvT + 2.0 * (mv.xy - 0.5) * mv.z * u_MotionVector_Strengh * thr;
  float v = fxSat(texture2D(t_Erosion_Map, uv2).r - thr);
  if (v - 0.01 < 0.0 || v * vColor.a - 0.1 * vColor.a < 0.0) discard;
  // vora (l.124-130) i emissiu (l.131-181)
  float sv = clamp(fxSm(v) * u_Border_Sharpness - 1.0, -1.0, 0.0);
  float ie = u_Invert_Emissive >= 0.01 ? 1.0 : 0.0;
  float eb = min(fxPw(max(ie * (2.0 * sv + 1.0) - sv, 1e-4), vDyn.x * u_Emissive_Contrast), 1.0);
  float pre = fxPw(eb, u_Ramp_PreRamp_EXP);
  vec3 ramp = texture2D(t_ColorRamp, vec2(pre * u_Ramp_PreRamp_Intensity, 0.5)).rgb * u_Ramp_PostRamp_Intensity;
  ramp = vec3(fxPw(ramp.r, u_Ramp_PostRamp_EXP), fxPw(ramp.g, u_Ramp_PostRamp_EXP), fxPw(ramp.b, u_Ramp_PostRamp_EXP));
  vec3 E = mix(vec3(eb), ramp, u_Use_GradientMap) * u_MeshVertexColor.rgb;
  E *= u_Use_Emissive >= 0.01 ? 1.0 : 0.0;                 // (cos negre t124 omès: _Use_Blackbody = 0)
  // color del líquid (l.205-211): FluidColor → FluidColor_Light amb (−vora)^FluidColor_ShadowContrast
  vec3 albedo = mix(u_FluidColor, u_FluidColor_Light, fxPw(max(-sv, 1e-4), u_FluidColor_ShadowContrast));
  vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);   // dues cares
  gl_FragColor = vec4(max(fxDiffuse(albedo, N) + E, 0.0), 1.0);
}`;

registerFamily(SPLASH, (inp): FxMatSpec => ({
  fragmentShader: SPLASH_FS,
  vertexChunk: SPLASH_VS,
  uniforms: uni(inp, SPLASH_S, SPLASH_V, SPLASH_T),
  blend: 'alphatest', twoSided: true, depthWrite: true,
  font: `${SPLASH} FOR_0_vs/FOR_1_ps [V]; llum: FX_LIGHT difusa [I]; normal de vèrtex [I]; cos negre omès`,
}));
