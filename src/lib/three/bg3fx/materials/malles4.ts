/**
 * Famílies de malla il·luminades que faltaven (v6.95 ronda 2), traduïdes de l'asm del joc
 * (`build/shaders/<família>/FOR_0_vs.asm` i `FOR_1_ps.asm`, DX11):
 *  1. VFX_Model_AlphaBlend_DefaultLit_Emissive_DirectionalOnly_Displace_Animated_Vine_01 — lianes d'Entangle.
 *  2. VFX_Model_AlphaTest_Lit_TwoSided_UvDistortion_MotionVector_Threshold_Normal_Curve_Splash_01 — esquitx d'Acid Arrow.
 * Totes dues són il·luminades: es pinten amb l'escena i fan el PBR amb la seva llum (materials/light.ts `fxPbr`) [I els
 * cubemaps]. S'ometen la boira (t24) i el cos negre de Splash (t124, `_Use_Blackbody` = 0 a l'únic material que el fa servir).
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_LIGHT, FX_TANGENT_GLSL } from './light';
import { nrmAt, physAt } from './maps';
import { FX_DX_GLSL } from './sample';

export const COMMON = /* glsl */`${FX_DX_GLSL}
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
const VINE_VS = /* glsl */`${FX_DX_GLSL}
vec3 fxPosition(vec3 p) {
  float v = fxDX(uv).y;
  float w = mix(u_TEST_RemapDynamicPara.x, u_TEST_RemapDynamicPara.y, iDyn.x) + v;
  float gate = (w >= -0.5 && w < 0.5) ? 1.0 : 0.0;
  float tri = abs(fract(w + 0.5) * 2.0 - 1.0);
  float m = (1.0 - exp2(log2(max(tri, 1e-4)) * u_WPO_MovingMask_Pow)) * gate;
  float e = clamp((v - u_WPO_2dn_Mask.x) / (u_WPO_2dn_Mask.y - u_WPO_2dn_Mask.x), 0.0, 1.0);
  m *= e * e * (3.0 - 2.0 * e);
  return p + normalize(normal) * (u_WPO_Min_Position - m * u_WPO_Min_Position);
}`;

const VINE_FS = (inp: FxMatInput) => /* glsl */`${COMMON}
void main() {
  vec2 uv = fxDX(vUv);
  // visibilitat (ps l.64-74): -0,5 ≤ w < 0,5, w = remap(Dyn.x) + v; alfa = _MeshVertexColor.w × alfa del component
  float w = mix(u_TEST_RemapDynamicPara.x, u_TEST_RemapDynamicPara.y, vDyn.x) + uv.y;
  float a = (w >= -0.5 && w < 0.5) ? u_MeshVertexColor.w * vColor.a : 0.0;
  if (a - 0.5 * vColor.a < 0.0) discard;
  vec2 tuv = uv * u_Texture_Tiling;
  vec3 N = fxNormalMap(normalize(vNormal), fxDX(tuv), ${nrmAt(inp, 'NrmlMap', 'fxDX(tuv)')}, 1.0);
  vec3 V = normalize(vViewDir);
  // emissiu (l.84-97): rampa Med → Hi al llarg de v (MeshsEndsMask) × Dyn.y
  float sd = fxSm((uv.y - u_MeshsEndsMask_Start_End.x) / (u_MeshsEndsMask_Start_End.y - u_MeshsEndsMask_Start_End.x)) * vDyn.y;
  vec3 med = u_Med_Color * u_Med_Color_Brightness * fxSat(2.0 * sd);
  vec3 E = mix(med, u_Hi_Color * u_Hi_Color_Brightness, fxSat(2.0 * sd - 1.0));
  // alternativa amb el color de vèrtex (l.98-123): Fresnel × (Dyn.y o pols sin(t·GradientSine + v)^40)
  float pulse = fxPw(max(sin(uTime * u_GradientSine + uv.y), 1e-4), 40.0);
  vec3 fr = fxPw(1.0 - fxSat(dot(N, V)), u_FresnelPower) * u_MeshVertexColor.rgb;
  E = mix(E, max(fr * vDyn.y, fr * pulse), u_Use_MeshVertexColor);
  // PBR (l.130-136)
  vec3 pm = ${physAt(inp, 'PhysicalMap', 'fxDX(tuv)')};
  vec3 col = fxPbr(fxS(t_BaseColor, tuv).rgb, pm.x, pm.y, u_Reflectance, pm.z, N) + E;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

registerFamily(VINE, (inp): FxMatSpec => ({
  fragmentShader: VINE_FS(inp),
  vertexChunk: VINE_VS,
  uniforms: uni(inp, VINE_S, VINE_V, VINE_T),
  // opaca malgrat el nom: BlendStateID 7, una cara, escriu profunditat [V .lsj, malles3.md §7 i 9]
  blend: 'alphatest', twoSided: false, depthWrite: true, scene: true,
  font: `${VINE} FOR_0_vs/FOR_1_ps [V]; PBR amb la llum de l'escena [I]`,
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
const SPLASH_VS = /* glsl */`${FX_DX_GLSL}
vec3 fxPosition(vec3 p) {
  vec2 g = fxDX(uv);
  float r = (abs(fract(g.y + 0.5) * 2.0 - 1.0) - 1.0) * u_WPO_MaskRamp_Reflect + 1.0;
  float m = clamp((r - u_WPO_MaskRamp_SmoothStep.x) / (u_WPO_MaskRamp_SmoothStep.y - u_WPO_MaskRamp_SmoothStep.x), 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 t = fxS(t_WPO_Map, g * u_TextureUV + uTime * u_TextureScrolling).xyz;
  t = mix(vec3(t.x), t, u_WPO_Map_is_RGB);
  return p + normalize(normal) * (t - 0.5) * 2.0 * u_WPO_Strenght * m * iDyn.y;
}`;

const SPLASH_FS = (inp: FxMatInput) => /* glsl */`${COMMON}
void main() {
  // llindar en v (ps l.69-106): v^UV_Y_Stretch (invertit), dues vores suaus, ^ (3 × alfa de vèrtex)
  float Y = fxPw(1.0 - vUv.y, u_UV_Y_Stretch);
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
  vec3 mv = fxS(t_MotionVectorMap, uvT).xyz;
  vec2 uv2 = uvT + 2.0 * (mv.xy - 0.5) * mv.z * u_MotionVector_Strengh * thr;
  float v = fxSat(fxS(t_Erosion_Map, uv2).r - thr);
  if (v - 0.01 < 0.0 || v * vColor.a - 0.1 * vColor.a < 0.0) discard;
  // vora (l.124-130) i emissiu (l.131-181)
  float sv = clamp(fxSm(v) * u_Border_Sharpness - 1.0, -1.0, 0.0);
  float ie = u_Invert_Emissive >= 0.01 ? 1.0 : 0.0;
  float eb = min(fxPw(max(ie * (2.0 * sv + 1.0) - sv, 1e-4), vDyn.x * u_Emissive_Contrast), 1.0);
  float pre = fxPw(eb, u_Ramp_PreRamp_EXP);
  vec3 ramp = fxS(t_ColorRamp, vec2(pre * u_Ramp_PreRamp_Intensity, 0.5)).rgb * u_Ramp_PostRamp_Intensity;
  ramp = vec3(fxPw(ramp.r, u_Ramp_PostRamp_EXP), fxPw(ramp.g, u_Ramp_PostRamp_EXP), fxPw(ramp.b, u_Ramp_PostRamp_EXP));
  vec3 E = mix(vec3(eb), ramp, u_Use_GradientMap) * u_MeshVertexColor.rgb;
  E *= u_Use_Emissive >= 0.01 ? 1.0 : 0.0;                 // (cos negre t124 omès: _Use_Blackbody = 0)
  // color del líquid (l.205-211): FluidColor → FluidColor_Light amb (−vora)^FluidColor_ShadowContrast
  vec3 albedo = mix(u_FluidColor, u_FluidColor_Light, fxPw(max(-sv, 1e-4), u_FluidColor_ShadowContrast));
  vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);   // dues cares
  // relleu del líquid: s'aplana cap endins, com a les altres famílies Threshold_Normal
  vec2 n = ${nrmAt(inp, 'NormalMap', 'fxDX(uv2)')};
  N = fxNormalMap(N, fxDX(uvT), mix(mix(1.0 - n, n, -sv), vec2(0.5), v), 1.0);
  gl_FragColor = vec4(max(fxPbr(albedo, 0.0, u_Roughness, u_Reflectance, 1.0, N) + E, 0.0), 1.0);
}`;

registerFamily(SPLASH, (inp): FxMatSpec => ({
  fragmentShader: SPLASH_FS(inp),
  vertexChunk: SPLASH_VS,
  uniforms: uni(inp, SPLASH_S, SPLASH_V, SPLASH_T),
  blend: 'alphatest', twoSided: true, depthWrite: true, scene: true,
  font: `${SPLASH} FOR_0_vs/FOR_1_ps [V]; PBR amb la llum de l'escena [I]; cos negre omès`,
}));

// ═══════════ 3. MageHand_01 (la mà de Mage Hand) ═══════════
// La criatura invocada (SUMMON_HAND_Mage) no té material de personatge: es pinta amb aquesta família d'efecte.
// Traducció de build/shaders/VFX_Model_AlphaBlend_Unlit_Emissive_MageHand_01/FOR_1_ps.asm (docs/3d/bg3fx/malles3.md §MageHand).
const HAND = 'VFX_Model_AlphaBlend_Unlit_Emissive_MageHand_01';
const HAND_S = {
  Dist_Intensity: 0.1, Depth_Difference: 0, USE_Depth: 0, Opacity: 1, AO_Power: 5, Fresnel_Power: 0.5, Fresnel_DyP_X: 0,
  OneMinus_Fresnel: 0, GlowAlongArm_Power: 2, Min_Mid_Exponent: 1, Mid_Max_Exponent: 1, Mid_Position: 0.5, Emissive_Intensity: 10,
};
const HAND_V: Record<string, V> = {
  GlowAlongArm_Range: [-0.8, 0.52], Mask_Feather_MinMax: [0.05, 1], Texture_01_Scrolling: [0.01, -0.05], Texture_01_UV: [1.8, 4.5],
  Dist_01_Scrolling: [-0.1, -0.3], Dist_01_UV: [0.5, 0.7], PositionOffset: [0, 0, 0], Color_Min: [0, 0.005, 0.0042],
  Color_Mid: [0, 0.0463, 0.0265], Color_Max: [0.2054, 0.9653, 0.0513], _MeshVertexColor: [1, 1, 1, 1],
};
const HAND_T = ['t0', 't1', 't2', 't7', 'NM', 't9'];

// VS (FOR_0_vs.asm): la posició local passa sencera al PS (o1.xyz = v0) [V]
const HAND_VS = /* glsl */`${FX_DX_GLSL}
varying vec3 vHandLocal;
vec3 fxPosition(vec3 p) { vHandLocal = p; return p; }`;

const HAND_FS = (inp: FxMatInput) => /* glsl */`${COMMON}
varying vec3 vHandLocal;
varying vec3 vWorldPos;
${FX_TANGENT_GLSL}
void main() {
  vec2 uv = fxDX(vUv);
  // coordenada al llarg del braç (l.64-68): z local + PositionOffset.z, entre GlowAlongArm_Range
  vec3 lp = vHandLocal + u_PositionOffset;
  float g = (lp.z - u_GlowAlongArm_Range.x) / max(abs(u_GlowAlongArm_Range.y - u_GlowAlongArm_Range.x), 1e-5);
  // màscara del braç (l.69-104): vora suau (Mask_Feather) i, passat el mig, un tall que es menja el soroll Splash ^7
  float mS = fxSm((1.0 - g - u_Mask_Feather_MinMax.x) / (u_Mask_Feather_MinMax.y - u_Mask_Feather_MinMax.x));
  float ag = max(abs(g), 1e-4);
  vec2 duv = lp.xz / u_Dist_01_UV + uTime * u_Dist_01_Scrolling;
  float d = (1.0 - fxS(t_t0, duv).r) * 2.0 - 1.0;
  vec2 suv = lp.xz / u_Texture_01_UV + uTime * u_Texture_01_Scrolling + d * u_Dist_Intensity;
  float s = fxPw(1.0 - fxS(t_t1, suv).r, 7.0);
  float m = fxSat(fxSm((0.5 - g) * 5.0) + mS - (g > 0.5 ? ag * ag * ag * s : 0.0)) * u_MeshVertexColor.w;
  // (profunditat suau: USE_Depth = 0 al material del joc) · tall a 0,005 (l.105-111)
  float a = m * u_Opacity;
  if (a - 0.005 < 0.0) discard;
  // base: verd del mapa base, llindar 0,05..0,35 suau, × oclusió (PMA.b)^AO_Power (l.122, 213-230) [V; textura virtual omesa]
  float bm = fxSm((fxS(t_t2, uv).g - 0.05) * 3.333333);
  float ao = fxPw(fxS(t_t7, uv).b, u_AO_Power);
  // normal: mapa de la mà + segon mapa (TT_SecondNormal_Hill) en coordenades locals × (−1, 0,1) (l.231-246) [I l'ordre dels eixos]
  vec2 nh = ${inp.textures.NM ? nrmAt(inp, 'NM', 'fxDX(uv)') : 'vec2(0.5)'};
  vec2 n2 = fxS(t_t9, lp.xz * vec2(0.5, 0.25) + uTime * vec2(0.1, -0.1)).rg * 2.0 - 1.0;
  vec2 nn = nh * 2.0 - 1.0 + n2 * vec2(-1.0, 0.1);
  vec3 N = fxTangent(normalize(vNormal), uv, normalize(vec3(nn, sqrt(max(1.0 - dot(nh * 2.0 - 1.0, nh * 2.0 - 1.0), 1e-4)))));
  // Fresnel (l.247-257): (1 − sat(N·V))^(Fresnel_Power × (1 + Fresnel_DyP_X·(Dyn.x − 1))), invertible
  float fp = (1.0 + u_Fresnel_DyP_X * (vDyn.x - 1.0)) * u_Fresnel_Power;
  float F = fxPw(1.0 - fxSat(dot(N, normalize(vViewDir))), fp);
  F = F + u_OneMinus_Fresnel * (1.0 - 2.0 * F);
  // brillantor al llarg del braç i rampa de tres colors (l.258-280)
  float x = fxSat(bm * ao * F + fxPw(ag, u_GlowAlongArm_Power));
  float lo = fxPw(fxSat(x / u_Mid_Position), u_Min_Mid_Exponent);
  float hi = fxPw(fxSat((x - u_Mid_Position) / (1.0 - u_Mid_Position)), u_Mid_Max_Exponent);
  vec3 col = mix(mix(u_Color_Min, u_Color_Mid, lo), u_Color_Max, hi) * u_Emissive_Intensity;
  // alfa × alfa del component (cb0[6].y); boira del joc (t24) omesa
  gl_FragColor = vec4(max(col, 0.0), fxSat(a * vColor.a));
}`;

registerFamily(HAND, (inp): FxMatSpec => ({
  fragmentShader: HAND_FS(inp),
  vertexChunk: HAND_VS,
  uniforms: uni(inp, HAND_S, HAND_V, HAND_T),
  blend: 'alpha', twoSided: false, depthWrite: false,
  font: `${HAND} FOR_0_vs/FOR_1_ps [V]; textura virtual, profunditat suau i boira omeses [I]`,
}));

// ═══════════ 4. IP_VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Distortion (pol·len de les vinyes d'Entangle) ═══════════
// Un pla (x −0,5..0,5, y 0..1) que el VS gira cap a la càmera (FOR_0_vs.asm l.1-61): eixos R = normalize(amunt de la
// càmera × d), U = amunt de la càmera, d = direcció càmera → peça, cadascun × la llargada de l'eix de l'objecte; el gir
// de l'objecte no hi compta [V]. Aquí: el desplaçament de món que vol el joc, tornat a l'espai de la peça (iQuat, gir
// iPos.w i escala) perquè el VERTEX comú el torni a posar igual [I]. o3 = soroll per instància (SV_InstanceID, l.62-73).
const POLLEN = 'IP_VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Distortion';
const POLLEN_S = { Flickering_Speed: 0.1, Warp_Intensity: 0, Noise_Tilling: 4, SeeThroughEnabled: 0, Debug_Alpha: 0, NearCullingRadius: 1, NearCullingContrast: 1, Use_NearCameraFade: 0, Opacity_Clip: 0.01, Emissive_Intensity: 1 };
const POLLEN_V: Record<string, V> = { Emissive: [1, 1, 1] };
const POLLEN_T = ['t0', 'Emissive_Map', 'Noise'];

const POLLEN_VS = /* glsl */`
varying vec4 vPolRnd;
vec4 fxPolRnd(float r) {
  vec4 a = fract((vec4(floor(r * 4093.0 + 0.5)) + vec4(0.0, 682.0, 1367.0, 2039.0)) * 0.000488);
  return fract(a * 2047.141602 * fract(a * 3312.344727));
}
vec3 fxPosition(vec3 p) {
  vPolRnd = fxPolRnd(iMisc.z);
  vec3 S = max(abs(iScale.xyz), vec3(1e-6));
  vec3 U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 d = normalize(iPos.xyz - cameraPosition);
  vec3 R = normalize(cross(U, d));
  vec3 L = R * p.x * S.x + U * p.y * S.y + d * p.z * S.z;
  vec4 qi = vec4(-iQuat.xyz, iQuat.w);
  L = L + 2.0 * cross(qi.xyz, cross(qi.xyz, L) + qi.w * L);
  float c = cos(iPos.w), s = sin(iPos.w);
  L = vec3(L.x * c + L.y * s, -L.x * s + L.y * c, L.z);
  return L / S;
}`;

// PS (FOR_1_ps.asm l.9-75): t = temps × Flickering_Speed; flux t0(2·uv + t·(−1, 1)) × Warp_Intensity desplaça la UV de
// l'Emissive_Map (R); × soroll t2 (uv + t·(−1, 1) + món.xy / Noise_Tilling + o3.xy). Alfa = sat(Debug_Alpha·(1 − a) + a)
// × esvaïment a tocar de la càmera; tall a Opacity_Clip; × alfa del component (cb0[5].y). Color = a × Emissive_Intensity ×
// Emissive [V]. SeeThrough (= 0 al material), el tramat de distància (_FadingInterp) i la boira (t24) omesos [I].
const POLLEN_FS = /* glsl */`${COMMON}
varying vec3 vWorldPos;
varying vec4 vPolRnd;
void main() {
  vec2 uv = fxDX(vUv);
  float t = uTime * u_Flickering_Speed;
  vec2 uvA = uv + t * vec2(-1.0, 1.0);
  vec2 fl = fxS(t_t0, uvA + uv).rg;
  float a = fxS(t_Emissive_Map, fl * u_Warp_Intensity + uv).r;
  a *= fxS(t_Noise, uvA + vWorldPos.xy / u_Noise_Tilling + vPolRnd.xy).r;
  float al = fxSat(u_Debug_Alpha * (1.0 - a) + a);
  float nc = min(fxPw(length(vWorldPos - cameraPosition) / (u_NearCullingRadius + 0.001) * 2.333, u_NearCullingContrast), 1.0);
  al *= u_Use_NearCameraFade * (nc - 1.0) + 1.0;
  if (al - u_Opacity_Clip < 0.0) discard;
  gl_FragColor = vec4(max(a * u_Emissive_Intensity * u_Emissive, 0.0), al * vColor.a);
}`;

registerFamily(POLLEN, (inp): FxMatSpec => ({
  fragmentShader: POLLEN_FS,
  vertexChunk: POLLEN_VS,
  uniforms: uni(inp, POLLEN_S, POLLEN_V, POLLEN_T),
  blend: 'alpha', twoSided: true, depthWrite: false,
  font: `${POLLEN} FOR_0_vs/FOR_1_ps [V]; tramat de distància, SeeThrough i boira omesos [I]`,
}));
