/**
 * Grup «particules»: materials de ParticleSystem i Billboard de BG3 (VFX_ParticleSystem_*, VFX_Billboard_*).
 *
 * Traduït dels shaders compilats del joc (`<font>_ST_FOR_DX11.bshd` i `_STI_FOR_`, desassemblats amb
 * `tools/divas3d/vfx_shader.py`; fitxers a `WORK/build/shaders/<font>/{FOR,STI_FOR}_{0_vs,1_ps}.asm`). Informe complet,
 * amb les línies de l'asm de cada afirmació: `D:\DIVAS\magies-out\shaders\particules.md`.
 *
 * Convencions (informe §0):
 * - UV: els shaders del joc treballen amb UV de DirectX (v = 0 a dalt). El quadre de three (PlaneGeometry) té v = 0 a
 *   baix i les textures es carreguen amb flipY = true, així que: `fxUvDX()` = (u, 1 − v) i tota mostra passa per
 *   `fxS(t, uvDX)` = texture2D(t, (x, 1 − y)). Així les fórmules (coordenades polars, cel·les de flipbook, vectors de
 *   moviment) es copien tal qual del joc.
 * - `log`/`exp` del DXBC són en base 2 → `fxPow(x, e) = exp2(log2(max(|x|, 1e-4)) · e)`, igual que el joc.
 * - `vColor` = color de vèrtex de la partícula × `_MeshVertexColor` (al joc: COLOR0 × cb1 a ST_FOR, o COLOR0 × COLOR4
 *   d'instància a STI_FOR) i la seva alfa inclou també FadeOpacity (cb0) [I].
 * - Paràmetres: escalars `u_<Param>` (el renderitzador els declara; aquí només es donen els valors per defecte del
 *   material font a `uniforms`). Els vectors van amb el prefix propi `pv_<Param>` (declarats aquí) perquè el
 *   renderitzador declararia com a `float` un vector que el material concret no porti. Textures `t_<Param>` (buit → `t_t<n>`).
 * - S'ometen (=1): profunditat suau contra l'escena (t30), boira volumètrica (t24/t25), ombres, `cb13[0].y` (interruptor
 *   del motor). La llum de l'escena (materials «Lit»/4DLighting) es fa amb una llum fixa `uFxSunDir/uFxSunColor/uFxAmbient` [I].
 * - Refracció: si el renderitzador dona una còpia de l'escena (`uFxSceneColor`, `uFxHasScene = 1`, `uFxViewport` en px)
 *   es fa com el joc; si no, una lluentor tènue proporcional al desplaçament [I].
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_LIGHT } from './light';

/** proves: `?fxdbg=<nom>` pinta variables internes d'un shader (només a la pàgina de proves) */
const DBG = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxdbg') ?? '' : '';

// ───────────────────────── ajudants TS ─────────────────────────

/** Paràmetres d'una família (valors per defecte del material font, de params.json). */
interface Defs {
  s: Record<string, number>;
  v: Record<string, number[]>;
  t: string[];
}

// GLSL ES 3.0 reserva els identificadors amb «__»: els paràmetres que comencen per «_» (p. ex. «_Use_FogColor») van com
// a «u_Use_FogColor» (es treu el «_» inicial i les tires de «_» es redueixen a una). El renderitzador (glslName) ha de fer el mateix.
const san = (n: string) => n.replace(/[^A-Za-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_/, '');
const glslType = (n: number) => (n <= 1 ? 'float' : n === 2 ? 'vec2' : n === 3 ? 'vec3' : 'vec4');

function vecVal(a: number[]): number | THREE.Vector2 | THREE.Vector3 | THREE.Vector4 {
  if (a.length <= 1) return a[0] ?? 0;
  if (a.length === 2) return new THREE.Vector2(a[0], a[1]);
  if (a.length === 3) return new THREE.Vector3(a[0], a[1], a[2]);
  return new THREE.Vector4(a[0], a[1], a[2], a[3]);
}

/** Declaracions dels vectors `pv_<Param>` (els escalars u_ i les textures t_ els declara el renderitzador). */
function declVectors(d: Defs): string {
  return Object.entries(d.v).map(([k, v]) => `uniform ${glslType(v.length)} pv_${san(k)};`).join('\n');
}

interface Common {
  refr?: boolean;
}

/** Uniforms: paràmetres del material de l'efecte o, si no hi són, els per defecte del material font; i els propis uFx*. */
function uniformsOf(inp: FxMatInput, d: Defs, c: Common): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const [k, def] of Object.entries(d.s)) {
    const got = inp.scalars[k];
    u[`u_${san(k)}`] = { value: typeof got === 'number' && Number.isFinite(got) ? got : def };
  }
  for (const [k, def] of Object.entries(d.v)) {
    const got = inp.vectors[k];
    u[`pv_${san(k)}`] = { value: vecVal(def.map((x, i) => (got && Number.isFinite(got[i]) ? got[i] : x))) };
  }
  u.uFxFogColor = { value: new THREE.Vector3(1, 1, 1) };
  // llum compartida (material.ts FX_LIGHT): compensada per l'escala de l'emissiu
  u.uFxSunDir = FX_LIGHT.sunDir;
  u.uFxSunColor = FX_LIGHT.sunColor;
  u.uFxAmbient = FX_LIGHT.ambient;
  u.uFxUnit = { value: 1 };
  u.uFxAddUseAlpha = { value: 1 };
  if (c.refr) {
    u.uFxSceneColor = { value: null };
    u.uFxHasScene = { value: 0 };
    u.uFxViewport = { value: new THREE.Vector2(1920, 1080) };
    u.uFxRefrScale = { value: new THREE.Vector2(0.01, 0.01) };
    u.uFxRefrFallback = { value: 4 };
    u.uFxInscatter = { value: new THREE.Vector3(0.02, 0.02, 0.025) };
  }
  return u;
}

interface FamOpts extends Common {
  blend: FxMatSpec['blend'];
  depthWrite?: boolean;
  font: string;
}

function fam(name: string, d: Defs, body: string, o: FamOpts): void {
  registerFamily(name, inp => ({
    fragmentShader: HEAD + (o.refr ? REFR : '') + declVectors(d) + '\n' + body,
    blend: o.blend,
    // RasterizerStateID 0 als materials «TwoSided» i 1 als altres: cap dels dos no pot ser «cull back» per a quadres
    // que el CPU gira cap a la càmera → sempre a dues cares [I].
    twoSided: true,
    depthWrite: o.depthWrite ?? false,
    uniforms: uniformsOf(inp, d, o),
    font: o.font,
  }));
}

// ───────────────────────── GLSL comú ─────────────────────────

const HEAD = /* glsl */ `
varying vec2 vUv;
varying vec4 vColor;
varying float vFrame;
varying float vLife;
varying vec4 vDyn;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vRandom;
uniform vec3 uFxFogColor;   // color de boira/cel del motor (neutre = 1)
uniform vec3 uFxSunDir;     // cap a la llum (cb12[0])
uniform vec3 uFxSunColor;   // cb12[1]
uniform vec3 uFxAmbient;
uniform float uFxUnit;      // unitats de l'app per metre (distàncies de fade de càmera)
uniform float uFxAddUseAlpha;
#define FX_PI 3.14159265
vec2 fxUvDX() { return vec2(vUv.x, 1.0 - vUv.y); }
vec4 fxS(sampler2D t, vec2 g) { return texture2D(t, vec2(g.x, 1.0 - g.y)); }
// mostra amb el sampler «clamp» (s14) del joc
// mostreig «clamp» del joc: les textures es carreguen en mode repetició, i a la vora el filtre lineal barrejaria amb el
// costat oposat → es limita a mig texel de la vora
vec4 fxSC(sampler2D t, vec2 g) { vec2 h = 0.5 / vec2(textureSize(t, 0)); return texture2D(t, clamp(vec2(g.x, 1.0 - g.y), h, 1.0 - h)); }
// rampa (GradientMap) llegida a (x, 0) amb clamp
vec4 fxRamp(sampler2D t, float x) { float h = 0.5 / float(textureSize(t, 0).x); return textureLod(t, vec2(clamp(x, h, 1.0 - h), 0.5), 0.0); }
float fxPow(float x, float e) { return exp2(log2(max(abs(x), 1e-4)) * e); }
vec2 fxPow2(vec2 x, float e) { return exp2(log2(max(abs(x), vec2(1e-4))) * e); }
vec3 fxPow3(vec3 x, float e) { return exp2(log2(max(abs(x), vec3(1e-4))) * e); }
vec4 fxPow4(vec4 x, float e) { return exp2(log2(max(abs(x), vec4(1e-4))) * e); }
// frac() amb signe de HLSL tal com el compila fxc (ge / frc |x| / movc)
float fxFracS(float x) { return x >= 0.0 ? fract(x) : -fract(-x); }
vec2 fxFracS2(vec2 x) { return vec2(fxFracS(x.x), fxFracS(x.y)); }
float fxTrunc(float x) { return x >= 0.0 ? floor(x) : -floor(-x); }
vec2 fxTrunc2(vec2 x) { return vec2(fxTrunc(x.x), fxTrunc(x.y)); }
float fxSm(float x) { return x * x * (3.0 - 2.0 * x); }
float fxLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float fxCamDist() { return distance(vWorldPos, cameraPosition) / max(uFxUnit, 1e-4); }
// fade per distància a la càmera: f = sat((d − min)/(max − min)); 1 + floor(use)·(f − 1)
float fxCamFade(float mn, float mx, float use) {
  float f = clamp((fxCamDist() - mn) / max(mx - mn, 1e-4), 0.0, 1.0);
  return mix(1.0, f, floor(use));
}
// UV de la cel·la del flipbook que el CPU del joc ja posa a TEXCOORD0 (fotograma vFrame, files de dalt a baix)
vec2 fxCpuCell(vec2 g) {
  vec2 fb = max(uFlipbook, vec2(1.0));
  float n = fb.x * fb.y;
  if (n <= 1.0) return g;
  float f = floor(mod(vFrame, n));
  return (vec2(mod(f, fb.x), floor(f / fb.x)) + g) / fb;
}
// cel·la del flipbook calculada al PS (SubUV): idx → (trunc(fracS(x/c)·c), trunc(fracS(x/c/r)·r))
vec2 fxSubUV(float idx, vec2 grid, vec2 g) {
  float x = idx + 1e-5;
  vec2 c = fxTrunc2(fxFracS2(vec2(x / grid.x, x / grid.x / grid.y)) * grid);
  return (c + g) / grid;
}
// vectors de moviment entre els fotogrames A i B (rg·2−1, B = màscara), f = barreja
void fxMV(sampler2D mv, vec2 mvi, float f, inout vec2 a, inout vec2 b) {
  vec3 ma = fxS(mv, a).rgb;
  vec3 mb = fxS(mv, b).rgb;
  a -= mvi * (ma.rg * 2.0 - 1.0) * f * ma.b;
  b += mvi * (mb.rg * 2.0 - 1.0) * (1.0 - f) * mb.b;
}
// coordenades polars del joc: p = (2v−1, 2u−1), angle = (atan2(p.x, p.y) + π)/2π
float fxAngle(vec2 p) { return (atan(p.x, p.y) + 3.14159) * 0.159155; }
// 4 aleatoris per partícula (el joc: hash de SV_InstanceID + MeshRandom al VS) [I]
vec4 fxRand4() {
  vec4 s = (vec4(vRandom * 4093.0) + vec4(0.0, 682.0, 1367.0, 2039.0)) * 0.000488;
  return fract(fract(s * 2047.1416) * fract(s * 3312.3447) * 113.17);
}
// LUT de cos negre del motor (t124, x = K/12000) → aproximació de Kelvin a RGB lineal [I]
vec3 fxBlackbody(float K) {
  K = clamp(K, 0.0, 12000.0);
  float t = max(K / 100.0, 1.0);
  vec3 c;
  c.r = t <= 66.0 ? 1.0 : clamp(1.29293618 * pow(t - 60.0, -0.1332047592), 0.0, 1.0);
  c.g = t <= 66.0 ? clamp(0.39008158 * log(t) - 0.63184144, 0.0, 1.0) : clamp(1.12989086 * pow(t - 60.0, -0.0755148492), 0.0, 1.0);
  c.b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.54320679 * log(t - 10.0) - 1.19625409, 0.0, 1.0));
  return pow(c, vec3(2.2)) * smoothstep(400.0, 1500.0, K);
}
// base tangent del quadre per derivades (el joc la treu del qtangent NORMAL del VS): T = +u, Up = −v(DX), N = cap a la càmera
void fxTBN(vec2 uv, out vec3 T, out vec3 U, out vec3 N) {
  N = normalize(vNormal);
  if (dot(N, vViewDir) < 0.0) N = -N;
  vec3 dp1 = dFdx(vWorldPos), dp2 = dFdy(vWorldPos);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 p2 = cross(dp2, N), p1 = cross(N, dp1);
  vec3 t = p2 * du1.x + p1 * du2.x;
  vec3 b = p2 * du1.y + p1 * du2.y;
  T = normalize(t + vec3(1e-6));
  U = -normalize(b + vec3(1e-6));
}
// llum fixa per als materials il·luminats [I] (el joc: cubemaps + sol + llums locals)
vec3 fxLit(vec3 base, vec3 N, float metal, float refl, float rough, float occ) {
  vec3 L = normalize(uFxSunDir), V = normalize(vViewDir), H = normalize(L + V);
  vec3 albedo = base * (1.0 - metal);
  vec3 F0 = mix(vec3(0.16 * refl * refl), base, metal);
  float a = max(rough * rough, 0.02);
  float nh = max(dot(N, H), 0.0);
  float dd = nh * nh * (a * a - 1.0) + 1.0;
  float D = a * a / (FX_PI * dd * dd);
  float nl = max(dot(N, L), 0.0);
  return albedo * (uFxAmbient * occ + uFxSunColor * nl) + F0 * uFxSunColor * D * nl * 0.25 + F0 * uFxAmbient * occ * 0.5;
}
`;

const REFR = /* glsl */ `
uniform sampler2D uFxSceneColor;
uniform float uFxHasScene;
uniform vec2 uFxViewport;
uniform vec2 uFxRefrScale;   // cb9[10].xy del motor (desconegut) [I]
uniform float uFxRefrFallback;
uniform vec3 uFxInscatter;
// desplaçament del joc (o.x·alt/ample, −o.y)·cb9[10] en UV DX de pantalla → UV GL (y amunt)
vec2 fxRefrOff(vec2 o) { return vec2(o.x * uFxViewport.y / uFxViewport.x, o.y) * uFxRefrScale; }
// color de l'escena desplaçat, amb repetició en mirall dins del viewport (com el joc)
vec3 fxScene(vec2 off) {
  vec2 s = gl_FragCoord.xy / uFxViewport + off;
  s = 1.0 - abs(1.0 - mod(s, 2.0));
  return texture2D(uFxSceneColor, s).rgb;
}
// sense còpia de l'escena: lluentor tènue proporcional al desplaçament [I]
vec4 fxRefrFallback(vec2 off) {
  return vec4(vec3(0.85, 0.92, 1.0) * 0.6, clamp(length(off / max(uFxRefrScale, vec2(1e-6))) * uFxRefrFallback * 0.05, 0.0, 0.25));
}
`;

// ───────────────────────── paràmetres (valors per defecte del material font, params.json) ─────────────────────────

const P_DEFAULT: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Default_01
  s: { Rotate: 180, RotateTextureSwitch: 0, OpacityPower: 1, UseRGBA: 0, PulsingSpeed: 0, Pulsing_MinimumAmount: 1, DepthDifferenceBlendDistance: 0.25, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1, OpacityMult: 1, ClipTest: 0.005, EmissivePower: 1, TextureToEmissiveColor: 0, Use_V3_Col: 0, FogColor_Power: 1, FogColor_AddValues: 0, _Use_FogColor: 0 },
  v: { V3_Colour: [1, 1, 1] },
  t: ['Texture'],
};
const P_BB: Defs = { // VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01
  s: { Texture_Flipbook_Framerate: 0, Opacity_Contrast: 1, Texture_UseRGBAChannels: 0, Opacity_DDB_Distance: 0.25, Opacity_CameraFade_Min: 0.1, Opacity_CameraFade_Max: 1, Opacity_UseCameraFade: 1, Opacity_Brightness: 1, Opacity_ClipTest: 0.005, Emissive_Contrast: 1, Emissive_MultiplyAlpha: 0, Emissive_UseGradientMap: 0 },
  v: { Texture_Flipbook_UVCount: [1, 1] },
  t: ['Texture', 't1'],
};
const P_POLAR1: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01
  s: { MaskIntensity: 0, PolarUVExp: 1, DistortionIntensity: 0.15, _Use_DistortionMapOnMaskToo: 0, ToggleInvertUV: 0, _Use_RGBFromMainTexture: 0, MaskFadeOutExp: 2, Switch_UseFadeInMiddle: 0, BackgroundExp: 1, BackgroundIntensity: 0, Opacity_Power: 1, OpacityPower_UseDynParam: 0, Opacity_BordersMask_Switch: 0, AlphaClip: 0.001, Opacity: 1, DepthDifferenceBlendDistance: 0.25, Color_Mult_With_Alpha: 0, Intensity: 8, PreGradient_Power: 1, PreGradient_Mult: 1, Use_GradientMap: 0, Use_V3_Colour: 0 },
  v: { UV_Stretch: [1, 1], UV_Center: [0, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], MaskTiling: [0.25, 2], MaskScrollingSpeed: [0.2, 0], Tiling: [0.1, 1], ScrollingSpeed: [-0.1, 0], FadeInMiddle_SmoothStep: [0.05, 0.3], Opacity_BordersMask_SmoothStep: [0, 0.1], V3_Colour: [0, 0, 0] },
  t: ['DistortionTexture', 'MaskTexture', 'MainTexture', 'GradientMap'],
};
const P_POLAR2: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_02
  s: { MaskIntensity: 1, ColorGradientMask_MidPosition: 0.75, Exp: 2, Opacity: 1, DepthDifferenceBlendDistance: 0.25, Intensity: 2 },
  v: { MaskTiling: [0.25, 3], MaskScrollingSpeed: [-0.25, 0], Tiling: [0.1, 1], ScrollingSpeed: [-0.2, 0] },
  t: ['MaskTexture', 'MainTexture'],
};
const P_SPARKS: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_Sparks_01
  s: { EdgeSoftness: 0.5, Size: 1, GlowExp: 2, SwitchToGlow: 0, GlowIntensity: 0.1, BeamsExp: 200, SparkType: 0, Opacity: 1, DepthDifferenceBlendDistance: 0.25, FadeByCamDistance: 0.25, FadeByCamRadius: 0.25, UseNearCameraFade: 1, AlphaTest: 0, Intensity: 2, AlphaToColor: 0, USE_Random_Time_Signature: 1, Min_Random_Glow: 0.5, Use_Random_End_Result: 0 },
  v: {},
  t: [],
};
const P_BBPOLAR: Defs = { // VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01
  s: { MaskIntensity: 0, PolarUVExp: 1, DistortionIntensity: 0.15, MaskFadeOutExp: 4, Switch_UseFadeInMiddle: 0, AlphaClip: 0.001, DepthDifferenceBlendDistance: 0.25, SideFade_Power: 1, Use_SideFade: 0, Opacity_Mult: 1, EmissiveToColor: 0, Intensity: 8 },
  v: { MaskTiling: [0.25, 2], MaskScrollingSpeed: [0.2, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], Tiling: [0.25, 1], ScrollingSpeed: [-0.1, 0], FadeInMiddle_SmoothStep: [0.05, 0.3] },
  t: ['MaskTexture', 'DistortionTexture', 'MainTexture'],
};
const P_SUBGM: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_SubUV_FrameBlending_GradientMap_MotionVector_01
  s: { Time_Scale: 1, Dynamic_or_Time: 0, Random_Using_VrtxColor_R: 0, Frames: 32, Opacity_Power: 1, Opacity_Power_Use_Dyp_Y: 0, Alpha_Mult: 1, DepthDifferenceBlendDistance: 0.25, ClipTest: 0.005, RampTexture_Contrast: 1, Use_Blackbody: 0, Gradient_Emissive: 1, _Use_DontMultGMWithAlphaGradient: 0 },
  v: { SubFrames_XxY: [8, 4], MotionVector_Intensity: [0.03, 0.06], Blackbody_Min_Max: [200, 3000] },
  t: ['OF_Texture', 'D_Texture', 'Alpha_Gradient', 'RampTexture'],
};
const P_THRESH: Defs = { // VFX_ParticleSystem_AlphaTest_Unlit_Luminance_TwoSided_UvDistortion_MotionVector_Threshold_Normal_01
  s: { Debug: 0, Border_Sharpness: 0.5, Invert_Emissive: 1, Emissive_Contrast: 1, FluidColor_ShadowContrast: 1, Use_BaseColorAsEmissiveColor: 0, Use_Blackbody: 0, Use_Emissive: 0, Emissive_Multiplier: 1, _Switch_UseDynYForEmissiveMult: 0, Metalness: 0, Reflectance: 0.5, Roughness: 0.2 },
  v: { MotionVector_Strengh: [-0.1, -0.1], Temperature_MinMax: [0, 700], FluidColor: [0.285714, 0.034528, 0.028571], FluidColor_Light: [0.285714, 0.034528, 0.028571], Blackbody_MultColor: [1, 2.5, 0] },
  t: ['MotionVectorMap', 'Erosion_Map', 'NormalMap'],
};
const P_ADDSUB: Defs = { // VFX_ParticleSystem_Additive_Unlit_SubUV_FrameBlending_MotionVector_01
  s: { Time_Scale: 1, Alpha_or_Time: 0, Use_DynamicParam: 0, Frames: 32, DepthDifferenceBlendDistance: 0.25, ClipTest: 0.005 },
  v: { SubFrames_XxY: [8, 4], MotionVector_Intensity: [0.03, 0.06], WPO: [0, 0, 0] },
  t: ['OF_Texture', 'D_Texture'],
};
const P_ADDDEF: Defs = { // VFX_ParticleSystem_Additive_Unlit_Emissive_TwoSided_Default_01
  s: { Power: 1, UseRGB: 0, DepthDifferenceBlendDistance: 0.25, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1, Emissive_Intensity: 1 },
  v: {},
  t: ['Texture'],
};
const P_SUBMV: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_SubUV_FrameBlending_MotionVector_01
  s: { Frames: 24, Opacity_Power_Contrast: 1, Opacity_Power_Use_DypY: 0, Opacity_Contrast: 1, _Use_AngleFade: 0, DepthDifferenceBlendDistance: 0.25, ClipTest: 0.005, G_Shadow_Intensity: 1, Use_G_Shadow: 0, _Use_FogColor: 0, Emissive_Use_Ramp: 0, Emissive_Contrast: 0, _Dyp_Z_Emissive_Contrast: 0, PostRamp_Intensity: 1, PreRamp_Intensity: 1, PostRamp_EXP: 1, _Use_G_Emissive: 0, Emissive_Power_R: 1, Emissive_Add_R: 0, FogColorAmount: 0, _Use_FogAtTheEnd: 0 },
  v: { ColumsRows: [8, 4], MotionVector_Intensity: [0.02, 0.06], AngleFade_SmoothStep: [0, 1], Smoke_Color: [0, 0, 0] },
  t: ['OF_Texture', 'D_Texture', 'ColorRamp'],
};
const P_EROS: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_01
  s: { Distortion_PanningSpeed: 0.25, Distortion_Map_Use_RG: 0, Distortion_Mult: 0.023, Use_Dist_DynParam: 0, Clamp_UV: 0, _Use_TresholdForErosion: 0, Texture_UseErosion: 1, Opacity_DepthBlendDistance: 0.1, Opacity_Mult: 1, Opacity_Power: 1, TextureToEmissiveColor: 0 },
  v: { Texture_UVTiling: [1, 1], Distortion_UVTiling: [1, 1], Distortion_PanningAxis: [1, -1], Distortion_Dynamic_Mult: [-0.1, 0.2] },
  t: ['Distortion_Map', 'Texture_Map', 'Texture_Noise', 'Texture_Threshold'],
};
const P_EROSGM: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_01
  s: { ExpMintoMid: 1, ExpMidToMax: 1, MidPos: 0.5, SmoothToggle: 1, DistortionPanSpeed: 0.1, Distortion: 0.1, UseRGBA: 0, UseAlphaErosion: 0, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1, DepthDifferenceBlendDistance: 0.25, ClipTest: 0.004, TextureAmount: 0 },
  v: { SmoothRange: [0, 0.2], PositionOffset: [0, 1], DistortionUV: [1, 1], Gradient: [0, 1, 0] },
  t: ['DistortionTexture', 'Texture'],
};
const P_BEAM: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_LightingBeam_01
  s: { FadeOutExp: 2.2, MaskBlendingIntensity: 1, Offset: 0, ScrollingSpeed: 0.25, MaskIntensity: 0.5, Opacity: 3, DepthDifferenceBlendDistance: 0.5, Intensity: 1, AlphaToColor: 0 },
  v: { Tiling: [0.75, 0.1] },
  t: ['MaskTexture'],
};
const P_L4D: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Luminance_4DLighting_01
  s: { Frames: 24, Opacity: 1, Use_Contrast_DyP_Z: 0, DepthDifferenceBlendDistance: 0.25, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1, ClipTest: 0.005, HeatExpMinToMid: 6, HeatExpMidToMax: 1, HeatMidPos: 0.75, PreRamp_Intensity: 1, PreRamp_Power: 1, DepthDifferenceColorRamp: 0.25, Switch_UseColorRamp: 0, Emissive_Power: 1, Heat_use_PColor: 0, HeatIntensity: 20, TemperatureMin: 0, TemperatureMax: 12000, Blackbody_PreRamp_Power: 1, Blackbody_DepthDifferenceColorRamp: 0.25, PostBlackbody_Intensity: 1, Switch_UseBlackbody: 0, FogColorAmount: 1, IndirectLightIntensity: 0.1, Contrast: 1, SmokeColor_use_PColor: 0, PointLightIntensity: 4, PointLightMapExp: 2 },
  v: { ColumsRows: [1, 1], MotionVector_Intensity: [0, 0], HeatColorMid: [1, 0.047776, 0], HeatColorMax: [0.991393, 0.573159, 0.069727], SmokeColor: [0.2, 0.17, 0.16], PointLightColor: [1, 0.047776, 0] },
  t: ['Texture_MV', 'Texture_Heat_Alpha_BC5', 'ColorRamp', 'Texture_LightDirections_BC7'],
};
const P_GMDIST: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_GradientMap_UvDistortion_01
  s: { Distortion_PanningSpeed: 0.25, Distortion_Map_Use_RG: 1, Distortion_Mult: 0.2, Use_Dist_DynParam: 0, Clamp_UV: 0, Use_RandomData: 0, Texture_Opacity_Power: 6, Mask_Power: 1, Opacity_Mult: 1, EmissiveIntensity: 20, Emissive_MidPos: 0.5, _Use_EmissiveColorGradient: 0 },
  v: { Texture_UVTiling: [0.3, 0.3], Distortion_UVTiling: [1, 1], Distortion_PanningAxis: [0, 0], Distortion_Dynamic_Mult: [-0.1, 0.2], Texture_PanningSpeed: [-0.1, 0.2], Emissive_ColorMin: [0, 0, 0], Emissive_ColorMid: [0.5, 0.5, 0.5], Emissive_ColorMax: [1, 1, 1] },
  t: ['Distortion_Map', 'Texture_Map', 'Mask_Map', 'GradientMap'],
};
const P_REFR: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_Default_01
  s: { Opacity: 0.0001, MaskTexture_Clip: 0.001, RefractionFactor: 1, DepthBlendDistance: 0.1 },
  v: { RefractionNormalMap_UV: [1, 1] },
  t: ['MaskTexture', 'RefractionNormalMap'],
};
const P_L3: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01
  s: { CameraOffset: 0, Rotation_Angle: 0, MaskEXP: 1, PolarUVExp: 1, Switch_UsePolarUV: 1, RotateTexture: 0, WorldPositionTimeOffsetDivide: 100, Switch_WorldPositionTimeOffset: 0, Switch_UseDynParam: 0, DistortionIntensity: 0, MainTextureEXP: 1, MaskFadeOutExp: 2, Switch_UseFadeInMiddle: 0, BackgroundExp: 1, BackgroundIntensity: 0, Opacity_Power: 1, OpacityPower_UseDynParam: 0, Opacity_BordersMask_Switch: 0, _Use_AngleFade: 0, AlphaClip: 0.001, Opacity: 1, DepthDifferenceBlendDistance: 0.25, PreRamp_Intensity: 1, Switch_UseSkySunColors: 0, PostRamp_Intensity: 8, _Use_MultRampWithEffectColor: 0, PostRamp_EXP: 1 },
  v: { MaskRotationCentre: [0.5, 0.5], UV_Stretch: [1, 1], UV_Center: [0, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], Tiling_01: [0.1, 1], ScrollingSpeed_01: [-0.1, 0], Tiling_02: [0.1, 1], ScrollingSpeed_02: [-0.1, 0], FadeInMiddle_SmoothStep: [0.05, 0.3], Opacity_BordersMask_SmoothStep: [0, 0.1], AngleFade_SmoothStep: [0, 1] },
  t: ['MaskTexture', 'DistortionTexture', 'MainTexture', 'ColorRamp'],
};
const P_LIT: Defs = { // VFX_ParticleSystem_AlphaTest_DefaultLit_Luminance_TwoSided_Default_01
  s: { Distortion_Speed: 1, Distortion_Intensity: 0, _Use_BMA_RedChannelIsOpacityMask: 0, _Use_NormalMapOnly: 0, FresnelPower: 1, _Use_Fresnel2ColorGradient: 0, Physical_MetalMask: 0, _Use_ValuesInsteadPM: 0, Physical_Reflectance: 0.5, _Use_PhysicalMapBlue_Occlusion: 1, Physical_Roughness: 0.5 },
  v: { Distortion_TextureUV: [0.25, 0.25], Distortion_PanSpeed: [0.4, -0.4], BaseColor_FresnelMaxColor: [0.117907, 0.027636, 0], BaseColor_FresnelMinColor: [1, 0.441728, 0] },
  t: ['Distortion_Texture', 'BMA', 'NM', 'PM'],
};
const P_BBREFR: Defs = { // VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_01
  s: { Texture_Flipbook_Framerate: 0, Opacity_Contrast: 1, Texture_UseRGBAChannels: 0, Opacity_DDB_Distance: 0.25, Opacity_CameraFade_Min: 0.1, Opacity_CameraFade_Max: 1, Opacity_UseCameraFade: 1, Opacity_Brightness: 1, Opacity_ClipTest: 0.005, Opacity_AbsoluteValue: 1, Opacity_UseAbsoluteValue: 0, Emissive_Contrast: 1, Emissive_MultiplyAlpha: 0, Emissive_UseGradientMap: 0, Refraction_Contrast: 1, Refraction_Amount: 1 },
  v: { Texture_Flipbook_UVCount: [1, 1] },
  t: ['Texture', 't1', 'Texture_NormalMap_Refraction'],
};
const P_BBPOLREFR: Defs = { // VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Refraction_01
  s: { MaskIntensity: 0, PolarUVExp: 1, DistortionIntensity: 0.15, MaskFadeOutExp: 4, Switch_UseFadeInMiddle: 0, AlphaClip: 0.001, DepthDifferenceBlendDistance: 0.25, Opacity_Mult: 1, EmissiveToColor: 0, Intensity: 8, Refraction_Intensity: 1 },
  v: { MaskTiling: [0.25, 2], MaskScrollingSpeed: [0.2, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], Tiling: [0.25, 1], ScrollingSpeed: [-0.1, 0], FadeInMiddle_SmoothStep: [0.05, 0.3] },
  t: ['MaskTexture', 'DistortionTexture', 'MainTexture'],
};
const P_WAVE: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Refraction_TwoSided_Procedural_Wave_01
  s: {},
  v: {},
  t: [],
};
const P_RADIAL: Defs = { // VFX_ParticleSystem_AlphaBlend_Unlit_UVDistortion_Radial_Refraction_Mask_DepthFade_01
  s: { Slices: 4, Tiling_Shape: 2, DepthDifferenceBlendDistance: 1, NearCameraFade_Min: 0, NearCameraFade_Max: 5, UseNearCameraFade: 1, ClipTest: 0.005, Opacity: 1, Radius_Inner: 0.1, Density_Inner: 2, Use_Exp_Inner: 1, Invert_Density_Inner: 0, Radius_Outer: 0.7, Density_Outer: 2, Use_Exp_Outter: 1, Invert_Density_Outter: 1, IOR: 1 },
  v: { Ring_Panner_Speed_X_Y: [1, 0.1] },
  t: ['Displacement_Tex_A', 'Displacement_Tex_B', 'Noise_Tex_Wrap_MindMeld'],
};

// ───────────────────────── famílies (per ordre d'ús) ─────────────────────────

// 1. PS Default (499 usos) — FOR_1_ps.asm l30-138. Fotograma: el CPU ja posa la UV de la cel·la (fxCpuCell).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Default_01', P_DEFAULT, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  // gir de la UV al voltant de (0,5; 0,5) (Rotate en graus), l30-40
  float an = radians(u_Rotate);
  float c = cos(an), s = sin(an);
  vec2 q = uv - 0.5;
  uv = mix(uv, vec2(c * q.x + s * q.y, -s * q.x + c * q.y) + 0.5, u_RotateTextureSwitch);
  vec4 tx = fxS(t_Texture, uv);
  float op = mix(fxPow(tx.r, u_OpacityPower), fxPow(tx.a, u_OpacityPower), u_UseRGBA);
  float pulse = abs(fract(uTime * u_PulsingSpeed + 0.5) * 2.0 - 1.0) * (1.0 - u_Pulsing_MinimumAmount) + u_Pulsing_MinimumAmount;
  op *= pulse * vColor.a;
  op *= fxCamFade(u_NearCameraFadeFalloffMin, u_NearCameraFadeFalloffMax, u_UseNearCameraFade);
  op = clamp(op * u_OpacityMult, 0.0, 1.0);
  if (op < u_ClipTest) discard;
  vec3 tc = mix(vec3(fxPow(tx.r, u_EmissivePower)), fxPow3(tx.rgb, u_EmissivePower), u_UseRGBA) * pulse;
  vec3 c2 = mix(vColor.rgb, tc * vColor.rgb, u_TextureToEmissiveColor);
  vec3 c3 = mix(c2, pv_V3_Colour, u_Use_V3_Col);
  vec3 col = mix(c3, (fxPow3(uFxFogColor, u_FogColor_Power) + u_FogColor_AddValues) * c2, u_Use_FogColor);
  gl_FragColor = vec4(col, op);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Default_01_ST(I)_FOR_DX11.bshd · [V] PS l30-138; sense profunditat suau' });

// 2. Billboard (167) — flipbook per temps al PS: FOR_1_ps.asm l27-105.
fam('VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01', P_BB, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 g = max(pv_Texture_Flipbook_UVCount, vec2(1.0));
  float N = g.x * g.y;
  float F = uTime * u_Texture_Flipbook_Framerate;
  // l29-33 / l45-49: índexs fracS(1/N)·N + F i fracS(2/N)·N + F (tal com el joc)
  vec4 A = fxS(t_Texture, fxSubUV(fxFracS(1.0 / N) * N + F, g, uv));
  vec4 B = fxS(t_Texture, fxSubUV(fxFracS(2.0 / N) * N + F, g, uv));
  float f = fract(F);
  vec2 ra = fxPow2(mix(A.ra, B.ra, f), u_Opacity_Contrast);
  float op = mix(ra.x, ra.y, u_Texture_UseRGBAChannels) * vColor.a;
  op *= fxCamFade(u_Opacity_CameraFade_Min, u_Opacity_CameraFade_Max, u_Opacity_UseCameraFade);
  op = clamp(op * u_Opacity_Brightness, 0.0, 1.0);
  if (op < u_Opacity_ClipTest) discard;
  vec4 m = fxPow4(mix(A.rrgb, B.rrgb, f), u_Emissive_Contrast);
  vec3 tc = mix(m.xxx, m.yzw, u_Texture_UseRGBAChannels);
  vec3 col = mix(vColor.rgb, tc * vColor.rgb, u_Emissive_MultiplyAlpha);
  col = mix(col, fxRamp(t_t1, fxLum(tc)).rgb, u_Emissive_UseGradientMap);
  gl_FragColor = vec4(col, op);
}`, { blend: 'alpha', font: 'VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01_ST(I)_FOR_DX11.bshd · [V] PS l27-105' });

// 3. PS PolarUV_UVDistortion_01 (164) — FOR_1_ps.asm. Scroll: lerp(frac(T·v), v·Dyn.x, Dyn.y).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01', P_POLAR1, /* glsl */ `
vec2 scrollP(vec2 sp) { return mix(fract(uTime * sp), sp * vDyn.x, vDyn.y); }
void main() {
  vec2 uv = fxUvDX();
  vec2 p = vec2(uv.y * pv_UV_Stretch.y + pv_UV_Center.y, uv.x * pv_UV_Stretch.x + pv_UV_Center.x) * 2.0 - 1.0;
  float r = length(p);
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = fxAngle(p);
  float d = fxS(t_DistortionTexture, vec2(r, ang) * pv_DistortionTiling + scrollP(pv_DistortionScrollingSpeed)).r;
  float m = fxS(t_MaskTexture, (vec2(radial, ang) + u_Use_DistortionMapOnMaskToo * d * u_DistortionIntensity) * pv_MaskTiling + scrollP(pv_MaskScrollingSpeed)).r;
  float mk = clamp(1.0 - clamp(u_MaskIntensity, 0.0, 1.0) + m, 0.0, 1.0);
  vec2 base = mix(vec2(radial, ang), vec2(ang, radial), u_ToggleInvertUV);
  vec4 mt = fxS(t_MainTexture, (base + d * u_DistortionIntensity) * pv_Tiling + scrollP(pv_ScrollingSpeed));
  vec3 c = mix(mt.rrr, mt.rgb, u_Use_RGBFromMainTexture) * mk;
  float rr = min(r, 1.0);
  float fo = max(1.0 - rr, 1e-4);
  float A = fxPow(fo, u_MaskFadeOutExp);
  float fade = mix(A, A * smoothstep(pv_FadeInMiddle_SmoothStep.x, pv_FadeInMiddle_SmoothStep.y, rr), u_Switch_UseFadeInMiddle);
  vec3 r4 = c * fade;
  float bg = fxSm(min(fxPow(fo, u_BackgroundExp), 1.0));
  vec3 r3 = clamp(bg * u_BackgroundIntensity + r4, 0.0, 1.0);
  r3 = fxPow3(r3, mix(u_Opacity_Power, vDyn.z, u_OpacityPower_UseDynParam));
  vec2 qb = abs(fract(uv + 0.5) * 2.0 - 1.0);
  vec2 sb = smoothstep(pv_Opacity_BordersMask_SmoothStep.x, pv_Opacity_BordersMask_SmoothStep.y, qb);
  r3 = mix(r3, r3 * min(min(sb.x, sb.y), 1.0), u_Opacity_BordersMask_Switch);
  if (any(lessThan(r3, vec3(u_AlphaClip)))) discard;
  float alpha = clamp(r3.x * u_Opacity, 0.0, 1.0) * vColor.a;
  vec3 gm = mix(r4, fxRamp(t_GradientMap, fxLum(clamp(fxPow3(r4, u_PreGradient_Power) * u_PreGradient_Mult, 0.0, 1.0))).rgb, u_Use_GradientMap);
  gm = mix(gm, gm * pv_V3_Colour, u_Use_V3_Colour);
  vec3 col = vColor.rgb * mix(vec3(1.0), r3, u_Color_Mult_With_Alpha) * u_Intensity * gm;
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01_ST(I)_FOR_DX11.bshd · [V] PS sencer; sense profunditat suau' });

// 3b. PS PolarUV_UVDistortion_02 (1) — anell que s'obre amb 1 − alfa (o Dyn.x si Dyn.y = 1).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_02', P_POLAR2, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 p = uv.yx * 2.0 - 1.0;
  float r = length(p);
  float ang = fxAngle(p);
  float mk = clamp(fxS(t_MaskTexture, vec2(r, ang) * pv_MaskTiling + uTime * pv_MaskScrollingSpeed).r + 1.0 - clamp(u_MaskIntensity, 0.0, 1.0), 0.0, 1.0);
  float e = 1.0 - vColor.a;
  float k = mix(e * e, vDyn.x, vDyn.y);
  float rw = r * (1.0 + 8.0 * k) - 8.0 * k;
  vec2 sc = fract(uTime * pv_ScrollingSpeed);
  float n1 = fxS(t_MainTexture, vec2(rw, ang) * pv_Tiling * 2.0 + sc).r;
  float w = (1.0 - n1) * fxPow(r, 4.0) + rw;
  float n2 = fxS(t_MainTexture, vec2(rw, ang) * pv_Tiling + sc).r;
  w = fract(clamp(w - 0.5 * (1.0 - n2), 0.0, 1.0));
  float mid = u_ColorGradientMask_MidPosition;
  float a = fxPow(fxSm(clamp(w / mid, 0.0, 1.0)), 2.0);
  float b = fxSm(clamp((w - mid) / (1.0 - mid), 0.0, 1.0));
  float shape = a * (1.0 - b) * fxPow(n2, u_Exp) * mk;
  gl_FragColor = vec4(vColor.rgb * u_Intensity * shape, clamp(shape * vColor.a * u_Opacity, 0.0, 1.0));
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_02_ST(I)_FOR_DX11.bshd · [V] PS sencer' });

// 4. Procedural_Sparks (132) — sense textura; FOR_1_ps.asm l26-122. El quadre ve estirat per la velocitat (mode 2):
// v = 0 (DX) és el cap de l'espurna.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_Sparks_01', P_SPARKS, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 p = uv * 2.0 - 1.0;
  // tipus 0: traç amb vores suaus i cua (1−v)^4, l27-38
  vec2 ed = clamp((1.0 - abs(p)) / u_EdgeSoftness, 0.0, 1.0);
  ed = ed * ed * (3.0 - 2.0 * ed);
  float vv = 1.0 - uv.y; vv *= vv; vv *= vv;
  float A0 = 2.0 * vv * ed.x * ed.y;
  // tipus 1: punt / glow, l39-53
  float dd = length(p);
  float t = max(1.0 - dd, 0.0);
  float t2 = t * t, t4 = t2 * t2;
  float A1 = mix(u_Size * t4 / max(1.0 - t4, 1e-6), fxPow(max(t, 1e-4), u_GlowExp), clamp(floor(u_SwitchToGlow + 0.5), 0.0, 1.0));
  // tipus 2: estrella amb raigs, l54-66
  float m = 1.0 - min(dd, 1.0); m *= m; m *= m;
  float gl = 1.0 - u_GlowIntensity * m;
  float beams = fxPow(1.0 - abs(p.x) * abs(p.y), u_BeamsExp);
  float A2 = 1.0 - gl * (1.0 - m * m * beams);
  float type = max(floor(u_SparkType + 0.5), 0.0);
  float shape = clamp(mix(A0, mix(A1, A2, max(min(type, 2.0) - 1.0, 0.0)), min(type, 1.0)), 0.0, 1.0);
  float op = clamp(shape * u_Opacity, 0.0, 1.0);
  float fc = clamp((fxCamDist() - u_FadeByCamDistance) / u_FadeByCamRadius, 0.0, 1.0);
  op *= mix(1.0, fc * fc, floor(u_UseNearCameraFade));
  float alpha = op * vColor.a;
  if (alpha < u_AlphaTest) discard;
  vec3 col = vColor.rgb * u_Intensity;
  col = mix(col, col * shape, clamp(u_AlphaToColor, 0.0, 1.0));
  // parpelleig aleatori per partícula, l100-122
  vec4 rq = mix(vec4(1.0), clamp(floor(fxRand4() * 100.0 + 0.5) * 0.01, 0.0, 1.0), u_USE_Random_Time_Signature);
  float mn = u_Min_Random_Glow, k = 1.0 - mn;
  vec3 tri = fract(rq.xzw * uTime * vec3(0.5, 0.1, 0.75) + 0.5) * 2.0 - 1.0;
  float Pb = abs(fract(rq.y * uTime + 0.5) * 2.0 - 1.0) * k + mn;
  vec3 P = abs(tri) * k + mn;
  float gg = clamp(mix(mix(P.x, Pb, P.y), P.z, P.y), 0.01, 100.0);
  col = mix(col, col * gg, u_Use_Random_End_Result);
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_Sparks_01_ST(I)_FOR_DX11.bshd · [V] PS l26-122; aleatori del VS [I]' });

// 5. Billboard PolarUV_UVDistortion (70).
const BB_POLAR_CORE = /* glsl */ `
  vec2 uv = fxUvDX();
  vec2 p = uv.yx * 2.0 - 1.0;
  float r = length(p);
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = fxAngle(p);
  float m = fxS(t_MaskTexture, vec2(radial, ang) * pv_MaskTiling + uTime * pv_MaskScrollingSpeed).r;
  float mk = clamp(1.0 - clamp(u_MaskIntensity, 0.0, 1.0) + m, 0.0, 1.0);
  float d = fxS(t_DistortionTexture, vec2(r, ang) * pv_DistortionTiling + uTime * pv_DistortionScrollingSpeed).r;
  float mn = fxS(t_MainTexture, (vec2(radial, ang) + d * u_DistortionIntensity) * pv_Tiling + uTime * pv_ScrollingSpeed).r;
  float rr = min(r, 1.0);
  float A = fxPow(max(1.0 - rr, 1e-4), u_MaskFadeOutExp);
  float fade = mix(A, A * smoothstep(pv_FadeInMiddle_SmoothStep.x, pv_FadeInMiddle_SmoothStep.y, rr), u_Switch_UseFadeInMiddle);
  float shape = mk * mn * fade;
  if (shape < u_AlphaClip) discard;
  vec3 col = mix(vColor.rgb, vColor.rgb * mn, u_EmissiveToColor) * shape * u_Intensity;
`;
fam('VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01', P_BBPOLAR, /* glsl */ `
void main() {
${BB_POLAR_CORE}
  float a = shape * vColor.a;
  float side = fxPow(dot(normalize(vNormal), normalize(vViewDir)), u_SideFade_Power);
  a = mix(a, a * side, u_Use_SideFade);
  gl_FragColor = vec4(col, clamp(a * u_Opacity_Mult, 0.0, 1.0));
}`, { blend: 'alpha', font: 'VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01_ST(I)_FOR_DX11.bshd · [V] PS sencer' });

// 6. PS SubUV_FrameBlending_GradientMap_MotionVector (40) — FOR_1_ps.asm l29-112. Fotograma: 1 − Dyn.x o el temps.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_SubUV_FrameBlending_GradientMap_MotionVector_01', P_SUBGM, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());   // si el sistema de partícules porta flipbook (CPU), la UV ja és la cel·la [I: ColumsRows 1×1 del material amb textures 8×8]
  vec2 g = max(pv_SubFrames_XxY, vec2(1.0));
  float t = clamp(mix(1.0 - vDyn.x, fract(uTime * u_Time_Scale), u_Dynamic_or_Time), 0.0, 0.9999);
  t += u_Random_Using_VrtxColor_R * (g.x + g.y) * fxFracS(vColor.r);
  float F = t * u_Frames;
  float f = fract(F);
  vec2 ua = fxSubUV(F, g, uv), ub = fxSubUV(F + 1.0, g, uv);
  fxMV(t_OF_Texture, pv_MotionVector_Intensity, f, ua, ub);
  float dens = mix(fxS(t_D_Texture, ua).r, fxS(t_D_Texture, ub).r, f);
  float ag = fxRamp(t_Alpha_Gradient, dens).r;
  float alpha = fxPow(ag, mix(u_Opacity_Power, vDyn.y, u_Opacity_Power_Use_Dyp_Y)) * vColor.a * u_Alpha_Mult;
  if (alpha < u_ClipTest) discard;
  alpha = clamp(alpha, 0.0, 1.0);
  vec3 pc = mix(vColor.rgb, vec3(fxLum(clamp(vColor.rgb, 1.0, 99999.0))), u_Random_Using_VrtxColor_R);
  float dc = fxPow(dens, u_RampTexture_Contrast);
  vec3 col = fxRamp(t_RampTexture, dc).rgb * dc * pc;
  col = mix(col, fxBlackbody(pv_Blackbody_Min_Max.x + dc * (pv_Blackbody_Min_Max.y - pv_Blackbody_Min_Max.x)) * pc, u_Use_Blackbody);
  col *= u_Gradient_Emissive * mix(ag, 1.0, u_Use_DontMultGMWithAlphaGradient);
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_SubUV_FrameBlending_GradientMap_MotionVector_01_ST(I)_FOR_DX11.bshd · [V] PS l29-112; cos negre aproximat [I]' });

// 7. AlphaTest Threshold_Normal (37) — erosió per llindar + llum PBR (aproximada) [V] material / [I] llum.
fam('VFX_ParticleSystem_AlphaTest_Unlit_Luminance_TwoSided_UvDistortion_MotionVector_Threshold_Normal_01', P_THRESH, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  float e = mix(1.0 - vColor.a, fract(uTime), u_Debug);
  vec3 mv = fxS(t_MotionVectorMap, uv).rgb;
  vec2 uv2 = uv + e * (mv.rg * 2.0 - 1.0) * mv.b * pv_MotionVector_Strengh;
  float x = clamp(fxS(t_Erosion_Map, uv2).r - e, 0.0, 1.0);
  if (x < 0.1) discard;
  float w = clamp(fxSm(x) * u_Border_Sharpness - 1.0, -1.0, 0.0);
  float em = min(fxPow(step(0.01, u_Invert_Emissive) * (1.0 + 2.0 * w) - w, vDyn.x * u_Emissive_Contrast), 1.0);
  vec3 base = mix(pv_FluidColor, pv_FluidColor_Light, fxPow(-w, u_FluidColor_ShadowContrast));
  vec3 emis = mix(em * vColor.rgb, base, u_Use_BaseColorAsEmissiveColor);
  emis *= mix(vec3(1.0), fxBlackbody(pv_Temperature_MinMax.x + vDyn.z * (pv_Temperature_MinMax.y - pv_Temperature_MinMax.x)) * pv_Blackbody_MultColor, step(0.01, u_Use_Blackbody));
  emis *= step(0.01, u_Use_Emissive) * mix(u_Emissive_Multiplier, u_Emissive_Multiplier * vDyn.y, u_Switch_UseDynYForEmissiveMult);
  vec2 n = fxS(t_NormalMap, uv2).rg;
  n = mix(1.0 - n, n, -w);
  n = mix(n, vec2(0.5), clamp(x, 0.0, 1.0));
  vec3 T, U, N;
  fxTBN(uv, T, U, N);
  float nx = n.x * 2.0 - 1.0, ny = 1.0 - n.y * 2.0;
  vec3 Nw = normalize(nx * T + ny * U + sqrt(max(1.0 - nx * nx - ny * ny, 0.0)) * N);
  vec3 col = fxLit(base, Nw, u_Metalness, u_Reflectance, u_Roughness, 1.0) + emis;
  gl_FragColor = vec4(col, 1.0);
  ${DBG === 'thresh' ? 'gl_FragColor = vec4(base * 2.0, 1.0);' : DBG === 'thresh_n' ? 'gl_FragColor = vec4(Nw * 0.5 + 0.5, 1.0);' : DBG === 'thresh_e' ? 'gl_FragColor = vec4(emis, 1.0);' : ''}
}`, { blend: 'alphatest', depthWrite: true, font: 'VFX_ParticleSystem_AlphaTest_Unlit_Luminance_TwoSided_UvDistortion_MotionVector_Threshold_Normal_01_ST(I)_FOR_DX11.bshd · [V] erosió/emissiu, [I] llum (sol fix)' });

// 8. Additive SubUV_FrameBlending_MotionVector (33) — l'alfa de la partícula és el progrés de l'animació.
fam('VFX_ParticleSystem_Additive_Unlit_SubUV_FrameBlending_MotionVector_01', P_ADDSUB, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());   // si el sistema de partícules porta flipbook (CPU), la UV ja és la cel·la [I: ColumsRows 1×1 del material amb textures 8×8]
  vec2 g = max(pv_SubFrames_XxY, vec2(1.0));
  float fadeIn = fxSm(clamp(vColor.a * 3.3333, 0.0, 1.0));
  float t = 1.0 - vColor.a;
  t = mix(t, fract(uTime * u_Time_Scale), u_Alpha_or_Time);
  t = mix(t, fract(vDyn.x), u_Use_DynamicParam);
  t = clamp(t, 0.0, 0.9999);
  float F = t * (u_Frames - 1.0);
  float f = fract(F);
  float i = F - f;
  vec2 ua = (vec2(mod(i, g.x), floor(i / g.x)) + uv) / g;
  vec2 ub = (vec2(mod(i + 1.0, g.x), floor((i + 1.0) / g.x)) + uv) / g;
  fxMV(t_OF_Texture, pv_MotionVector_Intensity, f, ua, ub);
  vec3 col = mix(fxS(t_D_Texture, ua).rgb, fxS(t_D_Texture, ub).rgb, f) * vColor.rgb * fadeIn;
  gl_FragColor = vec4(col, 1.0);
}`, { blend: 'add', font: 'VFX_ParticleSystem_Additive_Unlit_SubUV_FrameBlending_MotionVector_01_ST(I)_FOR_DX11.bshd · [V] PS sencer; additiu (alfa = 1)' });

// 9. Additive Default (26) — el shader no fa servir l'alfa; aquí es multiplica pel color (uFxAddUseAlpha) [I].
fam('VFX_ParticleSystem_Additive_Unlit_Emissive_TwoSided_Default_01', P_ADDDEF, /* glsl */ `
void main() {
  vec4 tx = fxS(t_Texture, fxCpuCell(fxUvDX()));
  vec3 col = mix(vec3(fxPow(tx.r, u_Power)), fxPow3(tx.rgb, u_Power), u_UseRGB) * vColor.rgb;
  col *= fxCamFade(u_NearCameraFadeFalloffMin, u_NearCameraFadeFalloffMax, u_UseNearCameraFade) * u_Emissive_Intensity;
  gl_FragColor = vec4(col, mix(1.0, clamp(vColor.a, 0.0, 1.0), uFxAddUseAlpha));
}`, { blend: 'add', font: 'VFX_ParticleSystem_Additive_Unlit_Emissive_TwoSided_Default_01_ST(I)_FOR_DX11.bshd · [V] PS; ×alfa de la partícula [I]' });

// 10. AlphaBlend Emissive SubUV_FrameBlending_MotionVector (26) — fum: fotograma = Dyn.x · Frames.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_SubUV_FrameBlending_MotionVector_01', P_SUBMV, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());   // si el sistema de partícules porta flipbook (CPU), la UV ja és la cel·la [I: ColumsRows 1×1 del material amb textures 8×8]
  vec2 g = max(pv_ColumsRows, vec2(1.0));
  float F = vDyn.x * u_Frames;
  float f = fract(F);
  vec2 ua = fxSubUV(F, g, uv), ub = fxSubUV(F + 1.0, g, uv);
  fxMV(t_OF_Texture, pv_MotionVector_Intensity, f, ua, ub);
  vec2 d = mix(fxS(t_D_Texture, ua).rg, fxS(t_D_Texture, ub).rg, f);
  float R = d.x, G = d.y;
  float alpha = fxPow(R, mix(u_Opacity_Power_Contrast, vDyn.y, u_Opacity_Power_Use_DypY)) * vColor.a * u_Opacity_Contrast;
  float af = smoothstep(pv_AngleFade_SmoothStep.x, pv_AngleFade_SmoothStep.y, dot(normalize(vNormal), normalize(vViewDir)));
  alpha = clamp(mix(alpha, alpha * af, u_Use_AngleFade), 0.0, 1.0);
  if (alpha < u_ClipTest) discard;
  float base = mix(R, R * (1.0 + u_G_Shadow_Intensity * (G - 1.0)), floor(u_Use_G_Shadow));
  vec3 smoke = mix(pv_Smoke_Color, pv_Smoke_Color * uFxFogColor, u_Use_FogColor) * (1.0 - u_Emissive_Use_Ramp);
  float e = fxPow(G, mix(u_Emissive_Contrast, vDyn.z, floor(u_Dyp_Z_Emissive_Contrast)));
  vec3 ramp = fxPow3(fxRamp(t_ColorRamp, e * u_PreRamp_Intensity).rgb * u_PostRamp_Intensity, u_PostRamp_EXP);
  vec3 em = mix(vec3(e), ramp, u_Emissive_Use_Ramp);
  vec3 col = mix(base * vColor.rgb, em * vColor.rgb + smoke, floor(u_Use_G_Emissive));
  col = mix(col, max(col, vec3(fxPow(R, u_Emissive_Power_R))), u_Emissive_Add_R);
  col = mix(col, col * mix(vec3(1.0), uFxFogColor, u_FogColorAmount), u_Use_FogAtTheEnd);
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_SubUV_FrameBlending_MotionVector_01_ST(I)_FOR_DX11.bshd · [V] PS sencer' });

// 11. UvDistortion_AlphaErosion (22) — erosió per alfa de la partícula.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_01', P_EROS, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  vec2 uvT = uv * pv_Texture_UVTiling;
  vec4 D = fxS(t_Distortion_Map, uv * pv_Distortion_UVTiling + uTime * u_Distortion_PanningSpeed * pv_Distortion_PanningAxis);
  vec2 dd = mix(D.rr, D.rg, u_Distortion_Map_Use_RG) * 2.0 - 1.0;
  vec2 u1 = dd * u_Distortion_Mult + uvT;
  vec2 u2 = dd * mix(pv_Distortion_Dynamic_Mult.x, pv_Distortion_Dynamic_Mult.y, 1.0 - vDyn.x) + uvT;
  vec2 ux = mix(u1, u2, u_Use_Dist_DynParam);
  ux = mix(ux, clamp(ux, 0.0, 1.0), u_Clamp_UV);
  float inside = step(0.0, ux.x) * step(0.0, ux.y) * step(ux.x, 0.99999) * step(ux.y, 0.99999);
  float tex = fxS(t_Texture_Map, ux).r;
  float a = vColor.a;
  float eros = tex - (1.0 - a);
  float th = fxSC(t_Texture_Threshold, vec2(fxS(t_Texture_Noise, uv).r, vDyn.z)).r;
  float m = fxSm(clamp(min(tex, th) * 100.0, 0.0, 1.0));
  eros = mix(eros, m * a, u_Use_TresholdForErosion);
  float op = mix(tex * a, eros, u_Texture_UseErosion) * inside;
  float alpha = fxPow(clamp(op * (1.0 - vDyn.y) * u_Opacity_Mult, 0.0, 1.0), u_Opacity_Power);
  vec3 col = mix(vColor.rgb, op * vColor.rgb, u_TextureToEmissiveColor);
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_01_ST(I)_FOR_DX11.bshd · [V] PS sencer; sense profunditat suau' });

// 11b. AlphaErosion_GradientMap (1) — parcial: la barreja dels dos sorolls de distorsió és [I].
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_01', P_EROSGM, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  float g0 = fract(max(floor(vDyn.y + 0.5), 1.0) * uv.y);
  float a1 = fxPow(clamp(g0 / u_MidPos, 0.0, 1.0), u_ExpMintoMid);
  float a2 = fxPow(clamp((g0 - u_MidPos) / (1.0 - u_MidPos), 0.0, 1.0), u_ExpMidToMax);
  float gr = mix(mix(pv_Gradient.x, pv_Gradient.y, a1), pv_Gradient.z, a2);
  gr = mix(gr, smoothstep(pv_SmoothRange.x, pv_SmoothRange.y, gr), u_SmoothToggle);
  vec2 uvd = vec2(uv.x, uv.y * vDyn.z);
  float n1 = fxS(t_DistortionTexture, uvd * pv_DistortionUV + uTime * u_DistortionPanSpeed).r;
  float n2 = fxS(t_DistortionTexture, uvd * pv_DistortionUV - uTime * u_DistortionPanSpeed).r;
  vec2 uT = (n1 * n2 - 0.25) * u_Distortion + uvd + pv_PositionOffset * vDyn.x;
  vec4 tx = fxS(t_Texture, uT);
  float xs = mix(tx.r, tx.a, u_UseRGBA);
  vec3 rgb = mix(tx.rrr, tx.rgb, u_UseRGBA);
  float a = vColor.a;
  float op = mix(xs * a, clamp(xs * a - (1.0 - a), 0.0, 1.0), u_UseAlphaErosion);
  float alpha = op * mix(1.0, clamp((fxCamDist() - u_NearCameraFadeFalloffMin) / max(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin, 1e-4), 0.0, 1.0), u_UseNearCameraFade) * gr;
  if (alpha < u_ClipTest) discard;
  gl_FragColor = vec4(mix(vColor.rgb, rgb * vColor.rgb, u_TextureAmount), clamp(alpha, 0.0, 1.0));
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_01_ST(I)_FOR_DX11.bshd · parcial: [V] gradient/erosió, [I] barreja de sorolls' });

// 12. Procedural_LightingBeam (21).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_LightingBeam_01', P_BEAM, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  float x = min(fxPow(1.0 - abs(uv.x * 2.0 - 1.0), 2.0), 1.0);
  float edge = fxSm(x);
  float f = fxPow(fxSm(clamp((1.0 - uv.y) * 8.0, 0.0, 1.0)) * uv.y, u_FadeOutExp);
  float mask = fxS(t_MaskTexture, vec2(uv.x * pv_Tiling.x + u_Offset, uv.y * pv_Tiling.y + uTime * u_ScrollingSpeed)).r;
  float m = 1.0 - clamp(u_MaskIntensity, 0.0, 1.0) * (1.0 - (1.0 - uv.y * clamp(u_MaskBlendingIntensity, 0.0, 1.0)) * mask);
  float shape = clamp(f * edge * m * u_Opacity, 0.0, 1.0);
  vec3 col = vColor.rgb * u_Intensity;
  col = mix(col, col * shape, clamp(u_AlphaToColor, 0.0, 1.0));
  gl_FragColor = vec4(col, shape * vColor.a);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_LightingBeam_01_ST(I)_FOR_DX11.bshd · [V] PS sencer' });

// 13. Luminance_4DLighting (20) — fum il·luminat amb mapa de 4 direccions de llum; fotograma = Dyn.w.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Luminance_4DLighting_01', P_L4D, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());   // si el sistema de partícules porta flipbook (CPU), la UV ja és la cel·la [I: ColumsRows 1×1 del material amb textures 8×8]
  vec2 g = max(pv_ColumsRows, vec2(1.0));
  float F = clamp(vDyn.w, 0.0, 0.97) * u_Frames;
  float f = fract(F);
  vec2 ua = fxSubUV(F, g, uv), ub = fxSubUV(F + 1.0, g, uv);
  fxMV(t_Texture_MV, pv_MotionVector_Intensity, f, ua, ub);
  vec3 h = mix(fxS(t_Texture_Heat_Alpha_BC5, ua).rgb, fxS(t_Texture_Heat_Alpha_BC5, ub).rgb, f);
  float R = h.r, G = h.g, B = h.b;
  float alpha = fxPow(clamp(R * u_Opacity, 0.0, 1.0), mix(1.0, vDyn.z, u_Use_Contrast_DyP_Z)) * vColor.a;
  alpha *= fxCamFade(u_NearCameraFadeFalloffMin, u_NearCameraFadeFalloffMax, u_UseNearCameraFade);
  if (alpha < u_ClipTest) discard;
  alpha = clamp(alpha, 0.0, 1.0);
  float a = fxPow(clamp(G / u_HeatMidPos, 0.0, 1.0), u_HeatExpMinToMid);
  float b = fxPow(clamp((G - u_HeatMidPos) / (1.0 - u_HeatMidPos), 0.0, 1.0), u_HeatExpMidToMax);
  vec3 heat = mix(a * pv_HeatColorMid, pv_HeatColorMax, b);
  heat = mix(heat, fxRamp(t_ColorRamp, fxLum(fxPow3(G * vColor.rgb * u_PreRamp_Intensity, u_PreRamp_Power))).rgb, u_Switch_UseColorRamp);
  vec3 h2 = mix(heat, fxPow(G, u_Emissive_Power) * vColor.rgb, u_Heat_use_PColor) * u_HeatIntensity;
  h2 = mix(h2, fxBlackbody(u_TemperatureMin + fxPow(G * vColor.r, u_Blackbody_PreRamp_Power) * (u_TemperatureMax - u_TemperatureMin)) * u_PostBlackbody_Intensity, u_Switch_UseBlackbody);
  // llum: direcció del sol en l'espai del quadre (T = +u, Up, N), mapa RGBA = llum des de ±x, ±y
  vec3 T, U, N;
  fxTBN(uv, T, U, N);
  vec3 L = normalize(uFxSunDir);
  vec3 Lt = normalize(vec3(dot(L, T), dot(L, U), dot(L, N)));
  vec3 sel = ceil(clamp(Lt, 0.0, 1.0));
  vec4 LD = mix(fxS(t_Texture_LightDirections_BC7, ua), fxS(t_Texture_LightDirections_BC7, ub), f);
  float l = mix(LD.x, LD.y, sel.x) * Lt.x * Lt.x + mix(LD.z, LD.w, sel.y) * Lt.y * Lt.y;
  float back = clamp((1.0 - LD.x) * (1.0 - LD.y) * (1.0 - LD.z) * (1.0 - LD.w), 0.0, 1.0);
  float front = pow(max((LD.x + LD.y + LD.z + LD.w) * 0.25, 0.0), 0.25);
  l = clamp(Lt.z * Lt.z * mix(back * 0.25, front, sel.z) + l, 0.0, 1.0);
  l = fxPow(l * (1.0 - u_IndirectLightIntensity) + u_IndirectLightIntensity, u_Contrast);
  vec3 smoke = mix(pv_SmokeColor, vColor.rgb, u_SmokeColor_use_PColor) * l;
  vec3 col = uFxSunColor * u_FogColorAmount * smoke + h2 + pv_PointLightColor * u_PointLightIntensity * fxPow(B, u_PointLightMapExp) * vDyn.x;
  gl_FragColor = vec4(col, alpha);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Luminance_4DLighting_01_ST(I)_FOR_DX11.bshd · [V] PS; llum del cel/sol del motor → uFxSunColor [I]' });

// 14. TwoSided_GradientMap_UvDistortion (16).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_GradientMap_UvDistortion_01', P_GMDIST, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  vec2 uvT = uv * pv_Texture_UVTiling;
  vec4 D = fxS(t_Distortion_Map, uv * pv_Distortion_UVTiling + uTime * u_Distortion_PanningSpeed * pv_Distortion_PanningAxis);
  vec2 dd = mix(D.rr, D.rg, u_Distortion_Map_Use_RG) * 2.0 - 1.0;
  vec2 ux = mix(dd * u_Distortion_Mult + uvT, dd * mix(pv_Distortion_Dynamic_Mult.x, pv_Distortion_Dynamic_Mult.y, 1.0 - vDyn.x) + uvT, u_Use_Dist_DynParam);
  ux = mix(ux, clamp(ux, 0.0, 1.0), u_Clamp_UV);
  ux += (fxFracS2(fxRand4().xy) - 1.0) * u_Use_RandomData + uTime * pv_Texture_PanningSpeed + 1.0;
  float tex = fxS(t_Texture_Map, ux).r;
  float op = min(fxPow(tex, u_Texture_Opacity_Power), 1.0) * fxPow(fxS(t_Mask_Map, uv).r, u_Mask_Power) * u_Opacity_Mult;
  float gg = clamp(tex, 0.0, 1.0);
  vec3 grad = mix(mix(pv_Emissive_ColorMin, pv_Emissive_ColorMid, clamp(gg / u_Emissive_MidPos, 0.0, 1.0)), pv_Emissive_ColorMax, clamp((gg - u_Emissive_MidPos) / (1.0 - u_Emissive_MidPos), 0.0, 1.0));
  vec3 col = mix(fxRamp(t_GradientMap, gg).rgb, grad, u_Use_EmissiveColorGradient) * u_EmissiveIntensity * vColor.rgb;
  gl_FragColor = vec4(col, clamp(op * vColor.a, 0.0, 1.0));
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_GradientMap_UvDistortion_01_ST(I)_FOR_DX11.bshd · [V] PS sencer; aleatori [I]' });

// 15. TwoSided_Refraction_Default (11) — refracció pura (Opacity 0,0001).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_Default_01', P_REFR, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  float mask = fxS(t_MaskTexture, uv).r;
  if (mask < u_MaskTexture_Clip) discard;
  vec2 o = (fxS(t_RefractionNormalMap, uv * pv_RefractionNormalMap_UV).rg * 2.0 - 1.0) * mask * mask * vColor.a * u_RefractionFactor;
  o = clamp(o, 0.0, 1.0); // el joc fa sat(): els valors negatius no desplacen
  vec2 off = fxRefrOff(o);
  if (uFxHasScene < 0.5) { gl_FragColor = fxRefrFallback(off); return; }
  vec3 sc = fxScene(off);
  gl_FragColor = vec4(mix(sc, uFxInscatter, u_Opacity), 1.0);
}`, { blend: 'alpha', refr: true, font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_Default_01_ST(I)_FOR_DX11.bshd · [V] PS; escala cb9[10] [I]; sense còpia d\'escena: lluentor [I]' });

// 16. GradientMap_CustomMask_3Layers_PolarUV (11) — parcial (color final amb la llum de cel/sol del motor [I]).
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01', P_L3, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 wpo = vec2(vWorldPos.x, vWorldPos.y) / u_WorldPositionTimeOffsetDivide * u_Switch_WorldPositionTimeOffset;
  float an = radians(u_Rotation_Angle);
  float c = cos(an), s = sin(an);
  vec2 q = uv - pv_MaskRotationCentre;
  float mask = min(fxPow(fxS(t_MaskTexture, vec2(c * q.x + s * q.y, -s * q.x + c * q.y) + pv_MaskRotationCentre).r, u_MaskEXP), 1.0);
  vec2 p = vec2(uv.y * pv_UV_Stretch.y + pv_UV_Center.y, uv.x * pv_UV_Stretch.x + pv_UV_Center.x) * 2.0 - 1.0;
  float r = length(p);
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = fxAngle(p);
  vec2 base = mix(uv + vDyn.w, vec2(radial, ang), u_Switch_UsePolarUV);
  base = mix(base, base.yx, u_RotateTexture);
  vec2 du = mix(uv * vDyn.w, vec2(r - vDyn.w * uv.x, ang - vDyn.w * uv.y), u_Switch_UsePolarUV) * pv_DistortionTiling
          + mix(fract(uTime * pv_DistortionScrollingSpeed + wpo), vDyn.xy, u_Switch_UseDynParam);
  float d = fxS(t_DistortionTexture, du).r;
  base += d * u_DistortionIntensity;
  float L1 = fxS(t_MainTexture, base * pv_Tiling_01 + mix(fract(uTime * pv_ScrollingSpeed_01 + wpo), vDyn.xy, u_Switch_UseDynParam)).r;
  float L2 = fxS(t_MainTexture, base * pv_Tiling_02 + mix(fract(uTime * pv_ScrollingSpeed_02 + wpo), vDyn.xy * vec2(0.51, 0.77), u_Switch_UseDynParam)).r;
  float v = fxPow(L1 * L2 * mask, u_MainTextureEXP);
  float rr = min(r, 1.0);
  float fo = max(1.0 - rr, 1e-4);
  float A = fxPow(fo, u_MaskFadeOutExp);
  float fade = mix(A, A * smoothstep(pv_FadeInMiddle_SmoothStep.x, pv_FadeInMiddle_SmoothStep.y, rr), u_Switch_UseFadeInMiddle);
  float r4 = v * fade;
  float r3 = clamp(fxSm(min(fxPow(fo, u_BackgroundExp), 1.0)) * u_BackgroundIntensity + r4, 0.0, 1.0);
  r3 = fxPow(r3, mix(u_Opacity_Power, vDyn.z, u_OpacityPower_UseDynParam));
  vec2 qb = abs(fract(uv + 0.5) * 2.0 - 1.0);
  vec2 sb = smoothstep(pv_Opacity_BordersMask_SmoothStep.x, pv_Opacity_BordersMask_SmoothStep.y, qb);
  r3 = mix(r3, r3 * min(min(sb.x, sb.y), 1.0), u_Opacity_BordersMask_Switch);
  float af = smoothstep(pv_AngleFade_SmoothStep.x, pv_AngleFade_SmoothStep.y, dot(normalize(vNormal), normalize(vViewDir)));
  r3 = mix(r3, r3 * af, u_Use_AngleFade);
  if (r3 < u_AlphaClip) discard;
  float pre = r4 * u_PreRamp_Intensity;
  vec3 pc = vColor.rgb;
  vec3 lin = mix(pre * pc, vec3(pre), u_Use_MultRampWithEffectColor);
  vec3 ramp = fxPow3(fxRamp(t_ColorRamp, fxLum(lin)).rgb * u_PostRamp_Intensity, u_PostRamp_EXP);
  vec3 col = mix(ramp, ramp * pc, u_Use_MultRampWithEffectColor) + u_Switch_UseSkySunColors * pre * pc * uFxFogColor;
  gl_FragColor = vec4(col, clamp(r3 * u_Opacity, 0.0, 1.0) * vColor.a);
}`, { blend: 'alpha', font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01_ST(I)_FOR_DX11.bshd · parcial: [V] forma/alfa, [I] color de cel/sol i Rotation_Angle en graus' });

// 17. AlphaTest DefaultLit (7) — runes/trossos il·luminats (llum aproximada [I]).
fam('VFX_ParticleSystem_AlphaTest_DefaultLit_Luminance_TwoSided_Default_01', P_LIT, /* glsl */ `
void main() {
  vec2 uv = fxCpuCell(fxUvDX());
  // l42-47: soroll de distorsió; el canal G del color de la partícula desplaça el temps
  float n0 = fxS(t_Distortion_Texture, uv * pv_Distortion_TextureUV + (uTime * u_Distortion_Speed + vColor.g) * pv_Distortion_PanSpeed).r;
  vec2 uv2 = uv + (n0 * 2.0 - 1.0) * u_Distortion_Intensity;
  vec4 bma = fxS(t_BMA, uv2);
  float src = mix(bma.a, bma.r, u_Use_BMA_RedChannelIsOpacityMask);
  if (src < 0.5) discard;
  vec3 base = fxPow3(bma.rgb, 0.75);
  vec4 nm = fxS(t_NM, uv2);
  vec3 T, U, N;
  fxTBN(uv, T, U, N);
  float nx = nm.a * 2.0 - 1.0, ny = 1.0 - nm.g * 2.0;
  vec3 Nw = normalize(nx * T + ny * U + sqrt(max(1.0 - nx * nx - ny * ny, 0.0)) * N);
  float fr = fxPow(1.0 - clamp(dot(Nw, normalize(vViewDir)), 0.0, 1.0), u_FresnelPower);
  base = mix(base, mix(pv_BaseColor_FresnelMaxColor, pv_BaseColor_FresnelMinColor, fr), u_Use_Fresnel2ColorGradient);
  vec3 pm = fxS(t_PM, uv2).rgb;
  float metal = mix(pm.r, u_Physical_MetalMask, u_Use_ValuesInsteadPM);
  float rough = mix(pm.g, u_Physical_Roughness, u_Use_ValuesInsteadPM);
  float occ = mix(1.0, pm.b, u_Use_PhysicalMapBlue_Occlusion);
  gl_FragColor = vec4(fxLit(base, Nw, metal, u_Physical_Reflectance, rough, occ), 1.0);
}`, { blend: 'alphatest', depthWrite: true, font: 'VFX_ParticleSystem_AlphaTest_DefaultLit_Luminance_TwoSided_Default_01_ST(I)_FOR_DX11.bshd · [V] material l42-112, [I] llum (sol fix) i normal' });

// 18. Billboard TwoSided_Refraction (6) — Billboard Default sobre l'escena refractada.
fam('VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_01', P_BBREFR, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 g = max(pv_Texture_Flipbook_UVCount, vec2(1.0));
  float N = g.x * g.y;
  float F = uTime * u_Texture_Flipbook_Framerate;
  vec4 A = fxS(t_Texture, fxSubUV(fxFracS(1.0 / N) * N + F, g, uv));
  vec4 B = fxS(t_Texture, fxSubUV(fxFracS(2.0 / N) * N + F, g, uv));
  float f = fract(F);
  vec2 ra = fxPow2(mix(A.ra, B.ra, f), u_Opacity_Contrast);
  float op = mix(ra.x, ra.y, u_Texture_UseRGBAChannels) * vColor.a;
  op *= fxCamFade(u_Opacity_CameraFade_Min, u_Opacity_CameraFade_Max, u_Opacity_UseCameraFade);
  op = clamp(op * u_Opacity_Brightness, 0.0, 1.0);
  if (op < u_Opacity_ClipTest) discard;
  vec4 m = fxPow4(mix(A.rrgb, B.rrgb, f), u_Emissive_Contrast);
  vec3 tc = mix(m.xxx, m.yzw, u_Texture_UseRGBAChannels);
  vec3 col = mix(vColor.rgb, tc * vColor.rgb, u_Emissive_MultiplyAlpha);
  col = mix(col, fxRamp(t_t1, fxLum(tc)).rgb, u_Emissive_UseGradientMap);
  float alpha = mix(op, u_Opacity_AbsoluteValue, u_Opacity_UseAbsoluteValue);
  vec2 rc = fxPow2(mix(A.ra, B.ra, f), u_Refraction_Contrast);
  vec2 o = (fxS(t_Texture_NormalMap_Refraction, uv).rg * 2.0 - 1.0) * mix(rc.x, rc.y, u_Texture_UseRGBAChannels) * u_Refraction_Amount * vColor.a;
  vec2 off = fxRefrOff(o);
  if (uFxHasScene < 0.5) { vec4 fb = fxRefrFallback(off); gl_FragColor = vec4(mix(fb.rgb, col, alpha), max(fb.a, alpha)); return; }
  gl_FragColor = vec4(mix(fxScene(off), col, alpha), 1.0);
}`, { blend: 'alpha', refr: true, font: 'VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_01_ST(I)_FOR_DX11.bshd · [V] PS; escala cb9[10] [I]; sense prova d\'oclusió' });

// 19. Billboard PolarUV_UVDistortion_Refraction (2) — desplaçament diagonal ∝ forma.
fam('VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Refraction_01', P_BBPOLREFR, /* glsl */ `
void main() {
${BB_POLAR_CORE}
  float a0 = shape * vColor.a;
  float alpha = clamp(a0 * u_Opacity_Mult, 0.0, 1.0);
  float s = a0 * u_Refraction_Intensity;
  vec2 off = fxRefrOff(vec2(s, s));
  if (uFxHasScene < 0.5) { vec4 fb = fxRefrFallback(off); gl_FragColor = vec4(mix(fb.rgb, col, alpha), max(fb.a, alpha)); return; }
  gl_FragColor = vec4(mix(fxScene(off), col, alpha), 1.0);
}`, { blend: 'alpha', refr: true, font: 'VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Refraction_01_ST(I)_FOR_DX11.bshd · [V] forma l26-198; composició final [I]' });

// 20. Refraction_TwoSided_Procedural_Wave (2) — ona de xoc (anell) que desplaça l'escena; amplitud = Dyn.x.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Refraction_TwoSided_Procedural_Wave_01', P_WAVE, /* glsl */ `
void main() {
  vec2 p = fxUvDX() * 2.0 - 1.0;
  float d = min(length(p), 1.0);
  float z = fxPow(clamp((d - 0.9) * 10.0, 0.0, 1.0), 2.0);
  float w = fxPow(clamp(d * 1.1111, 1e-4, 1.0), 4.0);
  float s = 0.2 * (w - z * w);
  vec2 off = fxRefrOff(s * vec2(sin(3.14 * p.x), cos(3.14 * p.y)) * vDyn.x * vColor.a);
  if (uFxHasScene < 0.5) { gl_FragColor = fxRefrFallback(off); return; }
  gl_FragColor = vec4(fxScene(off), 1.0);
}`, { blend: 'alpha', refr: true, font: 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Refraction_TwoSided_Procedural_Wave_01_ST(I)_FOR_DX11.bshd · [V] PS l15-28; ×alfa (FadeOpacity) [I]' });

// 21. UVDistortion_Radial_Refraction_Mask_DepthFade (1) — anells radials (MindMeld) que enfosqueixen i desplacen l'escena.
fam('VFX_ParticleSystem_AlphaBlend_Unlit_UVDistortion_Radial_Refraction_Mask_DepthFade_01', P_RADIAL, /* glsl */ `
void main() {
  vec2 uv = fxUvDX();
  vec2 q = uv - 0.5;
  float a = fract(((atan(q.x, q.y) * 0.159236) + 0.5) * u_Slices);
  float rad = length(q);
  vec2 ur = vec2(a + pv_Ring_Panner_Speed_X_Y.x * uTime, (fract(2.0 * rad) + pv_Ring_Panner_Speed_X_Y.y * uTime) * u_Tiling_Shape);
  float dA = fxS(t_Displacement_Tex_A, ur).r;
  float dB = fxS(t_Displacement_Tex_B, ur).r;
  float noise = fxS(t_Noise_Tex_Wrap_MindMeld, vec2(dA, dB)).r;
  float fres = abs(dot(normalize(vNormal), normalize(vViewDir)));
  float fd = 1.0 - floor(u_UseNearCameraFade) * clamp((fxCamDist() - u_NearCameraFade_Min) / max(u_NearCameraFade_Max - u_NearCameraFade_Min, 1e-4), 0.0, 1.0);
  if (fd < u_ClipTest) discard;
  float xi = rad / clamp(u_Radius_Inner, 0.001, 1.0) * u_Density_Inner;
  float mi = max(abs(mix(xi * xi, xi, u_Use_Exp_Inner)), 1e-4);
  float inner = clamp(mi * mi * 0.5 + (1.0 - mi * mi) * u_Invert_Density_Inner, 0.0, 1.0);
  float xo = rad / u_Radius_Outer * u_Density_Outer;
  float mo = max(abs(mix(xo * xo, xo, u_Use_Exp_Outter)), 1e-4);
  float outer = mo * mo * 0.5 + (1.0 - mo * mo) * u_Invert_Density_Outter;
  float msk = clamp(clamp(inner * outer, 0.0, 1.0) * u_Opacity * vColor.a * fres * clamp(fd, 0.0, 1.0), 0.0, 1.0);
  float alpha = msk * noise;
  float o = clamp(msk * alpha, 0.0, u_IOR);
  vec2 off = fxRefrOff(vec2(o, o));
  if (uFxHasScene < 0.5) { gl_FragColor = vec4(uFxInscatter, alpha); return; }
  gl_FragColor = vec4(mix(fxScene(off), uFxInscatter, alpha), 1.0);
}`, { blend: 'alpha', refr: true, depthWrite: true, font: 'VFX_ParticleSystem_AlphaBlend_Unlit_UVDistortion_Radial_Refraction_Mask_DepthFade_01_ST(I)_FOR_DX11.bshd · [V] PS l30-249; color de boira → uFxInscatter [I]' });
