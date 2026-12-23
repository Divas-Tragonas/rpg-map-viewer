/**
 * Grup «capes»: capes sobre el personatge (OverlayMaterial) i decals projectats a terra (Decal_Deferred) de BG3.
 *
 * Traduït dels shaders compilats del joc (`<font>_ST_FOR_DX11.bshd`, desassemblats amb `tools/divas3d/vfx_shader.py`;
 * fitxers a `WORK/build/shaders/<font>/ST_FOR_{0_vs,1_ps}.asm`). Informe complet, amb les línies de cada afirmació:
 * `D:\DIVAS\magies-out\shaders\capes.md`.
 *
 * Convencions comunes (vegeu l'informe §0):
 * - `log`/`exp` del DXBC són en base 2 → `fxPow(x, e) = exp2(log2(max(|x|, 1e-4)) · e)`, igual que el joc.
 * - Overlay: el color/alfa del component (`Dynamic Parameters.Color/Alpha`) arriba a `vColor` i substitueix el
 *   paràmetre `Color` del material (`uFxUseCompColor = 1`) [I]. La posició de repòs (abans del skinning) arriba amb
 *   el varying propi `vRestPos`, que escriu el `vertexChunk` (el renderitzador ha de cridar `fxPosition` amb la
 *   posició del GLB ABANS del skinning).
 * - Decal: la UV del decal és `vUv` = (local.x + 0,5, 0,5 − local.z) a la caixa unitat del decal (Y = eix de projecció).
 *   Un `PlaneGeometry` girat −90° en X ja dona exactament aquesta UV. `vColor.rgb` = Color × Brightness del component
 *   (multiplica `_MeshVertexColor`), `vColor.a` = Alpha del component (FadeOpacity) [I]. `vDyn` = Dynamic Value ×
 *   Modifier del component [I]; si és 0 es fa servir el `DynamicParameter` del material.
 * - S'ometen: boira volumètrica (t24), textura virtual (UseVT), normal map (no hi ha tangents: es fa servir vNormal),
 *   la passada de G-buffer dels decals «Deferred» (DEF) i el tall per vèrtexs `VertexColor_MSK`.
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_LIGHT } from './light';

// ───────────────────────── ajudants TS ─────────────────────────

/** Definició dels paràmetres d'una família: escalars i vectors amb el valor per defecte del material font, textures. */
interface ParamDefs {
  s: Record<string, number>;
  v: Record<string, number[]>;
  t: string[];
}

const san = (n: string) => n.replace(/[^A-Za-z0-9_]/g, '_');

function vecU(a: number[]): THREE.Vector2 | THREE.Vector3 | THREE.Vector4 {
  if (a.length === 2) return new THREE.Vector2(a[0], a[1]);
  if (a.length === 3) return new THREE.Vector3(a[0], a[1], a[2]);
  return new THREE.Vector4(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0);
}

const glslType = (n: number) => (n === 2 ? 'vec2' : n === 3 ? 'vec3' : 'vec4');

/** Declaracions GLSL de tots els uniforms de la família (u_<Param>, t_<Param>, u_has_<Param>). */
function declare(d: ParamDefs): string {
  const out: string[] = [];
  for (const k of Object.keys(d.s)) out.push(`uniform float u_${san(k)};`);
  for (const [k, v] of Object.entries(d.v)) out.push(`uniform ${glslType(v.length)} u_${san(k)};`);
  for (const k of d.t) out.push(`uniform sampler2D t_${san(k)};`, `uniform float u_has_${san(k)};`);
  return out.join('\n');
}

/** Valors dels uniforms: els del material de l'efecte (inp) o, si no hi són, els per defecte del material font. */
function uniformsOf(inp: FxMatInput, d: ParamDefs, extra: Record<string, number> = {}): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const [k, def] of Object.entries(d.s)) u[`u_${san(k)}`] = { value: inp.scalars[k] ?? def };
  for (const [k, def] of Object.entries(d.v)) {
    const got = inp.vectors[k];
    const a = def.map((x, i) => (got && got[i] !== undefined ? got[i] : x));
    u[`u_${san(k)}`] = { value: vecU(a) };
  }
  for (const k of d.t) {
    const tex = inp.textures[k] ?? null;
    u[`t_${san(k)}`] = { value: tex };
    u[`u_has_${san(k)}`] = { value: tex ? 1 : 0 };
  }
  for (const [k, v] of Object.entries(extra)) u[k] = { value: v };
  return u;
}

// ───────────────────────── GLSL comú ─────────────────────────

const COMMON = /* glsl */ `
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vDyn;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vViewDir;
// mostreig amb repetició sense costura de mipmap (sampler _DefaultWrapSampler, s15)
vec4 fxWrap(sampler2D t, vec2 uv) { return textureGrad(t, fract(uv), dFdx(uv), dFdy(uv)); }
// sample_l ... l(0): nivell 0, repetició
vec4 fxWrap0(sampler2D t, vec2 uv) { return textureLod(t, fract(uv), 0.0); }
// _DefaultClampSampler (s14), nivell 0: rampes i corbes
vec4 fxClamp0(sampler2D t, vec2 uv) { return textureLod(t, clamp(uv, 0.0, 1.0), 0.0); }
float fxPow(float x, float e) { return exp2(log2(max(abs(x), 1e-4)) * e); }
vec3 fxPow3(vec3 x, float e) { return exp2(log2(max(abs(x), vec3(1e-4))) * e); }
float fxLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float fxSS(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
vec4 fxDyn(vec4 matDyn) { return any(notEqual(vDyn, vec4(0.0))) ? vDyn : matDyn; }
`;

/** Vertex chunk de les capes: desa la posició de repòs (abans del skinning) i, si cal, desplaça per la normal. */
const OVERLAY_VS_BASE = /* glsl */ `
varying vec3 vRestPos;
`;

/** Vertex chunk dels decals: origen del decal en món (per a la caiguda per alçada). */
const DECAL_VS = /* glsl */ `
varying vec3 vDecalOrigin;
vec3 fxPosition(vec3 p) {
  vDecalOrigin = modelMatrix[3].xyz;
  return p;
}
`;

// fragment: alçada del píxel respecte de l'origen del decal i caiguda per angle (comú als decals)
const DECAL_FS_HELPERS = /* glsl */ `
varying vec3 vDecalOrigin;
float fxUpFade(float upAngleFade) {
  return clamp((abs(normalize(vNormal).y) - upAngleFade) / (1.0 - upAngleFade), 0.0, 1.0);
}
float fxHeightFalloff(float height, float hexp, float use) {
  float h = clamp(abs(vWorldPos.y - vDecalOrigin.y) / height, 0.0, 1.0);
  return 1.0 + use * (fxPow(1.0 - h, hexp) - 1.0);
}
`;

const ALPHA: Pick<FxMatSpec, 'blend' | 'depthWrite'> = { blend: 'alpha', depthWrite: false };

// ═════════════ 1. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Preskinned_Mask_01 (149 usos) ═════════════

const PRESKINNED_MASK: ParamDefs = {
  s: {
    Switch_InvertFresnel: 0, FresnelPower: 1, Switch_Fresnel: 0, Pulsing_GM_Speed: 1, _Use_Pulse_Opacity_GM_Texture: 0,
    MaskRadius: 0.75, SphereMaskAdjust_ClampMax: 1.5, _Use_SphereMaskAdjustToSize: 0, _Use_DynZMultMaskRadius: 0,
    MaskIntensity: 10, _Use_ValuesInParameterForScroll: 0, UV_Scale: 50, Use_StandardUV: 0, MainTexture_Opacity_Power: 1,
    _Use_MultMainTextureWithOpacity: 0, OpacityMult: 1, MainTexture_Power: 1, EmissiveMaskIntensity: 10,
    _Use_AddEmissiveMask: 0, _Use_Pulse_GM_Texture: 0, _Use_SphereMask_Before_GradientMap: 0, PreRamp_Intensity: 1,
    PostRamp_Intensity: 1, _Use_ColorRamp: 0,
  },
  v: {
    Color: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0], BonePosition_Offset: [0, 0, 0], BonePosition: [-0.65, 1.2, -0.04],
    _WorldExtents: [1, 1, 1], '1_Projection_Sub': [1, 0, 0], '1_Projection_SphereCenter': [1, 0, 0],
    '2_Projection_Sub': [0, 0, 1], '2_Projection_SphereCenter': [0, 1, 0], Pulsing_GM_Range: [0.5, 1], Scrolling: [0, 0],
  },
  t: ['Pulsing_GM_Texture', 'basemap', 'basemap_RGBA', 'basemap_A', 'ColorRamp_Texture'],
};

const PRESKINNED_MASK_FS = /* glsl */ `
${COMMON}
${declare(PRESKINNED_MASK)}
uniform float uFxUseCompColor;
varying vec3 vRestPos;
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec4 col4 = mix(u_Color, vColor, uFxUseCompColor);
  // Fresnel (ps l.32-49)
  float ndv = min(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.0);
  float f = ndv + u_Switch_InvertFresnel * (1.0 - 2.0 * ndv);
  float fres = 1.0 + u_Switch_Fresnel * (fxPow(f, u_FresnelPower) - 1.0);
  // pols de la rampa (l.50-58)
  float pt = u_has_Pulsing_GM_Texture > 0.5 ? fxClamp0(t_Pulsing_GM_Texture, vec2(fract(uTime * u_Pulsing_GM_Speed), 0.0)).r : 1.0;
  float pulse = mix(u_Pulsing_GM_Range.x, u_Pulsing_GM_Range.y, pt);
  float op = (1.0 + u__Use_Pulse_Opacity_GM_Texture * (pulse - 1.0)) * col4.a;
  // màscara esfèrica a l'espai de repòs (l.59-79)
  vec3 C = u_BonePosition_Offset + u_BonePosition;
  vec3 rad = mix(vec3(u_MaskRadius), clamp(u__WorldExtents * u_MaskRadius, 0.0, u_SphereMaskAdjust_ClampMax), u__Use_SphereMaskAdjustToSize);
  rad *= mix(1.0, dyn.z, u__Use_DynZMultMaskRadius);
  float R = length(rad);
  float m0 = clamp((R - length(C - vRestPos)) / R, 0.0, 1.0);
  float sphere = fxPow(m0, u_MaskIntensity);
  // UV projectada des de la posició de repòs (l.80-92)
  vec2 speed = mix(dyn.xy, u_Scrolling, u__Use_ValuesInParameterForScroll);
  vec3 rp = vRestPos - C;
  vec2 puv = vec2(dot(rp, u_1_Projection_Sub) * dot(C, u_1_Projection_SphereCenter),
                  dot(rp, u_2_Projection_Sub) * dot(C, u_2_Projection_SphereCenter)) * u_UV_Scale + uTime * speed;
  vec2 buv = mix(puv, vUv, u_Use_StandardUV);
  float b = u_has_basemap > 0.5 ? fxWrap(t_basemap, buv).r : 1.0;
  float mop = mix(sphere, fxPow(b, u_MainTexture_Opacity_Power) * sphere, u__Use_MultMainTextureWithOpacity);
  op *= clamp(mop * u_OpacityMult, 0.0, 1.0);
  // alfa del material del personatge a l'UV 0 (l.158-165)
  float a4 = u_has_basemap_RGBA > 0.5 ? fxWrap(t_basemap_RGBA, vUv).a : 1.0;
  float a5 = u_has_basemap_A > 0.5 ? fxWrap(t_basemap_A, vUv).a : 1.0;
  if (a4 * a5 - 0.001 < 0.0) discard;
  float alpha = clamp(op * a4 * a5 * fres, 0.0, 1.0);
  // color (l.168-184)
  float e = fxPow(b, u_MainTexture_Power) + u__Use_AddEmissiveMask * fxPow(m0, u_EmissiveMaskIntensity);
  vec3 c = col4.rgb * (1.0 + u__Use_Pulse_GM_Texture * (pulse - 1.0))
         * (1.0 + u__Use_SphereMask_Before_GradientMap * (sphere - 1.0)) * e * fres;
  if (u_has_ColorRamp_Texture > 0.5) {
    vec3 ramp = fxClamp0(t_ColorRamp_Texture, vec2(fxLum(c * u_PreRamp_Intensity), 0.0)).rgb;
    c = mix(c, ramp * u_PostRamp_Intensity, u__Use_ColorRamp);
  }
  gl_FragColor = max(vec4(c, alpha), 0.0);
}
`;

const PRESKINNED_VS = /* glsl */ `
${OVERLAY_VS_BASE}
vec3 fxPosition(vec3 p) {
  vRestPos = p;
  return p;
}
`;

registerFamily('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Preskinned_Mask_01', inp => ({
  fragmentShader: PRESKINNED_MASK_FS,
  vertexChunk: PRESKINNED_VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, PRESKINNED_MASK, { uFxUseCompColor: 1 }),
  font: 'Preskinned_Mask_01_ST_FOR_DX11 ps/vs [V]; kind overlay; Color = component [I]',
}));

// ═════════════ 2. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_Default_01 (27) ═════════════

const FRESNEL_DEFAULT: ParamDefs = {
  s: {
    WPO_Mult: 1, _Use_DynWForWPOMult: 0, WPO_Value: 1, Pulse_Speed: 2, _Use_WPOPulsing: 0, _Use_WPO: 0,
    Fresnel_Pow_Pulse_Sharp: 1, Fresnel_Pow_Pulse: 0, Fresnel_Power: 1, OneMinus_Fresnel: 0, SmoothStep_Max: 1,
    Opacity_Pulse_Invert: 0, Opacity_Pulse: 0, Basemap_Step: 0.1, _Use_BasemapStep: 0, SphereMask_Radius: 0.25,
    SphereMask_ClampMax: 1.5, SphereMask_Intensity: 1, _Use_OpacitySphereMask: 0, ClipTest: 0.001,
    Fresnel_Power_Emissive: 1, OneMinus_Fresnel_Emissive: 0, _Use_DyP_Z: 0, Use_EmissiveMultByOpacityValues: 0,
    Min_Mid_Exponent: 1, Mid_Max_Exponent: 1, Mid_Position: 0.5, _VertexColor_x_Fresnel: 0, _Mult_by_VertexColor: 0,
    _Use_ColorGradient: 0, _Use_GradientMapInstead: 0, EmissiveMult: 1,
  },
  v: {
    DynamicParameter: [0, 0, 0, 0], Color: [1, 1, 1, 1], BonePosition_Offset: [0, 0, 0], BonePosition: [-0.65, 1.2, -0.04],
    _WorldExtents: [1, 1, 1], Color_Min: [0, 0, 0], Color_Mid: [0.52509654, 0.52509654, 0.52509654], Color_Max: [1, 1, 1],
    WPO_PulseSineMinMax: [0, 1], Pulse_SineMinMax: [0, 1], Fresnel_Pow_Pulse_MinMax: [0, 1],
  },
  t: ['basemap_RGBA', 'basemap_A', 'GradientMap'],
};

const FRESNEL_DEFAULT_FS = /* glsl */ `
${COMMON}
${declare(FRESNEL_DEFAULT)}
uniform float uFxUseCompColor;
varying vec3 vRestPos;
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec4 col4 = mix(u_Color, vColor, uFxUseCompColor);
  float ndv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
  // pols (ps l.109-123)
  float pulse = mix(u_Pulse_SineMinMax.x, u_Pulse_SineMinMax.y, sin(uTime * u_Pulse_Speed) * 0.5 + 0.5);
  float fp = mix(u_Fresnel_Pow_Pulse_MinMax.x, u_Fresnel_Pow_Pulse_MinMax.y, fxPow(pulse, u_Fresnel_Pow_Pulse_Sharp));
  float powMul = 1.0 + u_Fresnel_Pow_Pulse * (fp - 1.0);
  // Fresnel d'opacitat: exponent = Fresnel_Power × Dyn.x (l.124-139)
  float fr = fxPow(1.0 - ndv, powMul * u_Fresnel_Power * dyn.x);
  fr = fr + u_OneMinus_Fresnel * (1.0 - 2.0 * fr);
  float ssInv = 1.0 / (u_SmoothStep_Max - dyn.y);
  float sm = fxSS((fr - dyn.y) * ssInv);
  float pp = pulse + u_Opacity_Pulse_Invert * (1.0 - 2.0 * pulse);
  float op = sm * col4.a * (1.0 + u_Opacity_Pulse * (pp - 1.0));
  // alfa del material del personatge (l.200-208)
  float a4 = u_has_basemap_RGBA > 0.5 ? fxWrap(t_basemap_RGBA, vUv).a : 1.0;
  float a5 = u_has_basemap_A > 0.5 ? fxWrap(t_basemap_A, vUv).a : 1.0;
  float aa = a4 * a5;
  op *= mix(aa, step(u_Basemap_Step, aa), u__Use_BasemapStep);
  // màscara esfèrica opcional (l.209-226)
  vec3 C = u_BonePosition_Offset + u_BonePosition;
  float R = length(clamp(u__WorldExtents * u_SphereMask_Radius, 0.0, u_SphereMask_ClampMax));
  float sph = fxPow(clamp((R - length(C - vRestPos)) / R, 0.0, 1.0), u_SphereMask_Intensity);
  op = mix(op, op * sph, u__Use_OpacitySphereMask);
  if (op - u_ClipTest < 0.0) discard;
  // color (l.298-348)
  float frE = fxPow(1.0 - ndv, powMul * u_Fresnel_Power_Emissive * dyn.z);
  frE = frE + u_OneMinus_Fresnel_Emissive * (1.0 - 2.0 * frE);
  float s2 = fxSS((mix(fr, frE, u__Use_DyP_Z) - dyn.y) * ssInv);
  vec3 base = mix(col4.rgb, col4.rgb * s2, u_Use_EmissiveMultByOpacityValues);
  float ga = fxPow(clamp(s2 / u_Mid_Position, 0.0, 1.0), u_Min_Mid_Exponent);
  float gb = fxPow(clamp((s2 - u_Mid_Position) / (1.0 - u_Mid_Position), 0.0, 1.0), u_Mid_Max_Exponent);
  vec3 g = mix(mix(u_Color_Min, u_Color_Mid, ga), u_Color_Max, gb);
  vec3 vc = mix(col4.rgb, col4.rgb * s2, u__VertexColor_x_Fresnel);
  g = mix(g, g * vc, u__Mult_by_VertexColor);
  vec3 c = mix(base, g, u__Use_ColorGradient);
  if (u_has_GradientMap > 0.5) {
    vec3 ramp = fxClamp0(t_GradientMap, vec2(fxLum(clamp(base, 0.0, 1.0)), 0.0)).rgb;
    c = mix(c, ramp, u__Use_GradientMapInstead);
  }
  gl_FragColor = max(vec4(c * u_EmissiveMult, op), 0.0);
}
`;

const FRESNEL_DEFAULT_VS = /* glsl */ `
${OVERLAY_VS_BASE}
uniform vec4 u_DynamicParameter;
uniform float u_WPO_Mult;
uniform float u__Use_DynWForWPOMult;
uniform float u_WPO_Value;
uniform float u_Pulse_Speed;
uniform float u__Use_WPOPulsing;
uniform float u__Use_WPO;
uniform vec2 u_WPO_PulseSineMinMax;
// vs l.83-99: desplaçament per la normal (en el joc, normal de món després del skinning)
vec3 fxPosition(vec3 p) {
  vRestPos = p;
  float k = mix(u_WPO_Mult, u_DynamicParameter.w, u__Use_DynWForWPOMult);
  float s = mix(u_WPO_PulseSineMinMax.x, u_WPO_PulseSineMinMax.y, sin(uTime * u_Pulse_Speed) * 0.5 + 0.5);
  vec3 n = normalize(normal);
  return p + mix(n * u_WPO_Value, n * s, u__Use_WPOPulsing) * k * u__Use_WPO;
}
`;

registerFamily('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_Default_01', inp => ({
  fragmentShader: FRESNEL_DEFAULT_FS,
  vertexChunk: FRESNEL_DEFAULT_VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, FRESNEL_DEFAULT, { uFxUseCompColor: 1 }),
  font: 'Fresnel_Default_01_ST_FOR_DX11 ps/vs [V]; kind overlay; normal map omès [I]',
}));

// ═════════════ 3. VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01 (24) ═════════════

const DECAL_POLAR: ParamDefs = {
  s: {
    NonPolarMaskTexture_Power: 1, MaskIntensity: 0, PolarUVExp: 1, _Fix_FlippedUV: 0, MaskTexture_Power: 1,
    MaskTexture_Power_DyP_Y: 0, Distortion_Invert: 0, _Temp_Distortion_Debug: 0, DistortionIntensity: 0.15,
    MainTexture_is_RGB: 0, MainTexture_Power: 1, Switch_ClampUvInput: 1, MaskFadeOutExp: 4,
    Switch_UseFadeOutUseSmoothStep: 0, Switch_UseFadeInMiddle: 0, Switch_DynXSmoothStepMaxUseBaseValue: 0,
    Switch_AnimateFadeInMiddle_SmoothStepMin_DynX: 0, OpacityMult: 1, UpAngleFade: 0, Height: 2, HeightEXP: 3,
    Use_WorldSpace_HeightFalloff: 0, AlphaClip: 0.001, EmissiveToColor: 0, Intensity: 8, PostRamp_Intensity: 8,
    PostRamp_EXP: 1, Switch_UseColorRamp: 0,
  },
  v: {
    DynamicParameter: [0, 0, 0, 0], _MeshVertexColor: [1, 1, 1, 1], UV_Center: [0, 0], MaskTiling: [0.25, 2],
    MaskScrollingSpeed: [0.2, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], Tiling: [0.25, 1],
    ScrollingSpeed: [-0.1, 0], FadeOut_SmoothStep: [0.05, 0.3], FadeInMiddle_SmoothStep: [0, 0.3],
  },
  t: ['NonPolarMask', 'MaskTexture', 'DistortionTexture', 'MainTexture', 'ColorRamp'],
};

const DECAL_POLAR_FS = /* glsl */ `
${COMMON}
${DECAL_FS_HELPERS}
${declare(DECAL_POLAR)}
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec2 uv = vUv; // (local.x + 0.5, 0.5 - local.z) a la caixa del decal (ps l.28-42)
  float npm = u_has_NonPolarMask > 0.5 ? fxPow(fxWrap0(t_NonPolarMask, uv).r, u_NonPolarMaskTexture_Power) : 1.0;
  // coordenades polars (l.62-98)
  vec2 q = (uv + u_UV_Center) * 2.0 - 1.0;
  float r = length(q);
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = (atan(q.y, q.x) + 3.14159) * 0.159155;
  vec2 pa = mix(vec2(radial, ang), vec2(ang, radial), u__Fix_FlippedUV);
  vec2 pb = mix(vec2(r, ang), vec2(ang, r), u__Fix_FlippedUV);
  // màscara (l.99-108)
  float m = u_has_MaskTexture > 0.5 ? fxWrap0(t_MaskTexture, pa * u_MaskTiling + uTime * u_MaskScrollingSpeed).r : 1.0;
  m = clamp(m + (1.0 - clamp(u_MaskIntensity, 0.0, 1.0)), 0.0, 1.0);
  m = fxPow(m, mix(u_MaskTexture_Power, dyn.y, u_MaskTexture_Power_DyP_Y));
  // distorsió (l.109-117)
  float d = u_has_DistortionTexture > 0.5 ? fxWrap0(t_DistortionTexture, pb * u_DistortionTiling + uTime * u_DistortionScrollingSpeed).r : 0.0;
  d = d + u_Distortion_Invert * (1.0 - 2.0 * d);
  d = mix(d, 2.0 * d - 1.0, u__Temp_Distortion_Debug);
  // textura principal (l.118-130)
  vec3 tex = u_has_MainTexture > 0.5 ? fxWrap0(t_MainTexture, (pa + d * u_DistortionIntensity) * u_Tiling + uTime * u_ScrollingSpeed).rgb : vec3(1.0);
  vec3 c = fxPow3(u_MainTexture_is_RGB >= 0.01 ? tex : tex.rrr, u_MainTexture_Power);
  vec3 v3 = m * c * npm;
  // esvaïments radials (l.131-167)
  float rc = mix(r, min(r, 1.0), u_Switch_ClampUvInput);
  float om = 1.0 - rc;
  float edge = mix(fxPow(om, u_MaskFadeOutExp),
                   fxSS((om - u_FadeOut_SmoothStep.x) / (u_FadeOut_SmoothStep.y - u_FadeOut_SmoothStep.x)),
                   u_Switch_UseFadeOutUseSmoothStep);
  float r1 = min(r, 1.0);
  float fim = fxSS((r1 - u_FadeInMiddle_SmoothStep.x) / (u_FadeInMiddle_SmoothStep.y - u_FadeInMiddle_SmoothStep.x));
  edge = mix(edge, edge * fim, u_Switch_UseFadeInMiddle);
  v3 *= edge;
  float smax = mix(dyn.x + 0.4, u_FadeInMiddle_SmoothStep.y, u_Switch_DynXSmoothStepMaxUseBaseValue);
  v3 = mix(v3, v3 * fxSS((r1 - dyn.x) / (smax - dyn.x)), u_Switch_AnimateFadeInMiddle_SmoothStepMin_DynX);
  // opacitat (l.168-189): Dyn.w × OpacityMult × angle × alçada; l'alfa és el canal R
  vec3 ov = v3 * dyn.w * u_OpacityMult * fxUpFade(u_UpAngleFade)
          * fxHeightFalloff(u_Height, u_HeightEXP, u_Use_WorldSpace_HeightFalloff);
  if (any(lessThan(ov - u_AlphaClip, vec3(0.0)))) discard;
  float alpha = ov.r * vColor.a;
  // color (l.190-203)
  vec3 mvc = u__MeshVertexColor.rgb * vColor.rgb;
  vec3 col = mix(mvc, mvc * c, u_EmissiveToColor) * v3 * u_Intensity;
  if (u_has_ColorRamp > 0.5) {
    vec3 rr = fxPow3(fxClamp0(t_ColorRamp, vec2(fxLum(col), 0.0)).rgb * u_PostRamp_Intensity, u_PostRamp_EXP);
    col = mix(col, rr, u_Switch_UseColorRamp);
  }
  gl_FragColor = max(vec4(col, alpha), 0.0);
}
`;

registerFamily('VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01', inp => ({
  fragmentShader: DECAL_POLAR_FS,
  vertexChunk: DECAL_VS,
  ...ALPHA,
  twoSided: true,
  uniforms: uniformsOf(inp, DECAL_POLAR),
  font: 'Decal PolarUV_UVDistortion_01_ST_FOR_DX11 ps [V]; kind decal; UV = vUv de la caixa',
}));

// ═════════════ 4. VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_Default_01 (16) ═════════════

const DECAL_DEFAULT: ParamDefs = {
  s: {
    OpacityPower: 1, UseRGBA: 0, Erosion_Softness: 0.01, Switch_UseDynYForSoftness: 0, Switch_UseDynXForErosion: 0,
    OpacityMultiplier: 1, UpAngleFade: 0, ClipTest: 0.005, EmissivePower: 1, TextureAmount_Switch_OneMinusTheTexture: 0,
    PreRamp_Power: 1, TextureAmount: 0,
  },
  v: { DynamicParameter: [0, 0, 0, 0], _MeshVertexColor: [1, 1, 1, 1] },
  t: ['Texture', 'ColorMap'],
};

const DECAL_DEFAULT_FS = /* glsl */ `
${COMMON}
${DECAL_FS_HELPERS}
${declare(DECAL_DEFAULT)}
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec4 t = u_has_Texture > 0.5 ? fxWrap(t_Texture, vUv) : vec4(1.0);
  // opacitat i erosió (ps l.49-76)
  float op = mix(fxPow(t.r, u_OpacityPower), fxPow(t.a, u_OpacityPower), u_UseRGBA);
  float soft = mix(u_Erosion_Softness, dyn.y, u_Switch_UseDynYForSoftness);
  op = mix(op, min(fxSS((op - dyn.x) / soft), 1.0), u_Switch_UseDynXForErosion);
  op = clamp(op * dyn.w * u_OpacityMultiplier, 0.0, 1.0) * fxUpFade(u_UpAngleFade);
  if (op - u_ClipTest < 0.0) discard;
  // color (l.77-95): sense rampa (TextureAmount 0) el color és només _MeshVertexColor
  vec3 c = mix(vec3(fxPow(t.r, u_EmissivePower)), fxPow3(t.rgb, u_EmissivePower), u_UseRGBA);
  c = c + u_TextureAmount_Switch_OneMinusTheTexture * (1.0 - 2.0 * c);
  c = fxPow3(c, u_PreRamp_Power);
  vec3 ramp = u_has_ColorMap > 0.5 ? fxClamp0(t_ColorMap, vec2(fxLum(c), 0.0)).rgb : vec3(1.0);
  vec3 mvc = u__MeshVertexColor.rgb * vColor.rgb;
  gl_FragColor = max(vec4(mix(mvc, mvc * ramp, u_TextureAmount), op * vColor.a), 0.0);
}
`;

registerFamily('VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_Default_01', inp => ({
  fragmentShader: DECAL_DEFAULT_FS,
  vertexChunk: DECAL_VS,
  ...ALPHA,
  twoSided: true,
  uniforms: uniformsOf(inp, DECAL_DEFAULT),
  font: 'Decal Default_01_ST_FOR_DX11 ps [V]; kind decal',
}));

// ═════════════ 5. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_FresnelScroll_GradientMap_Preskinned_SphereMask_01 (11) ═════════════

const FRESNEL_SCROLL: ParamDefs = {
  s: {
    SphereMask_Radius: 0.25, SphereMask_ClampMax: 1.5, SphereMask_Intensity: 1, FresnelScroll_Power: 1,
    _Use_DynParamXScroll: 0, FresnelScroll_Speed: 0.5, FresnelScroll_Mult: 0.35, FresnelBorder_Power: 5,
    FresnelBorder_Mult: 10, OpacityMult: 1, Fade_Distance: -5, Fade_Scale: 0.25, _Use_BypassCameraFade: 0,
    GradientMap_Contrast: 1, _Use_GradientMap: 1, EmissiveMult: 1, _Use_DynYForEmissiveMult: 0,
  },
  v: {
    DynamicParameter: [0, 0, 0, 0], Color: [1, 1, 1, 0], BonePosition_Offset: [0, 0, 0], BonePosition: [-0.65, 1.2, -0.04],
    _WorldExtents: [1, 1, 1],
  },
  t: ['FresnelScroll_RampCurve', 'basemap_RGBA', 'basemap_A', 'GradientMap_Texture'],
};

const FRESNEL_SCROLL_FS = /* glsl */ `
${COMMON}
${declare(FRESNEL_SCROLL)}
uniform float uFxUseCompColor;
uniform float uFxCameraFade;
varying vec3 vRestPos;
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec4 col4 = mix(u_Color, vColor, uFxUseCompColor);
  // màscara esfèrica a l'espai de repòs (ps l.42-58)
  vec3 C = u_BonePosition_Offset + u_BonePosition;
  float R = length(clamp(u__WorldExtents * u_SphereMask_Radius, 0.0, u_SphereMask_ClampMax));
  float sph = fxPow(clamp((R - length(C - vRestPos)) / R, 0.0, 1.0), u_SphereMask_Intensity);
  // Fresnel que corre per una corba (l.127-149)
  float om = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
  float ex = mix(u_FresnelScroll_Power, dyn.x, u__Use_DynParamXScroll);
  float sc = min(fract(uTime * u_FresnelScroll_Speed) * 2.0, 1.0) * (1.0 - u__Use_DynParamXScroll);
  float coord = sc + 1.0 - fxPow(om, ex);
  float curve = u_has_FresnelScroll_RampCurve > 0.5 ? fxWrap(t_FresnelScroll_RampCurve, vec2(coord)).r : 1.0;
  float border = fxPow(om, u_FresnelBorder_Power) * u_FresnelBorder_Mult;
  float o0 = clamp(curve * u_FresnelScroll_Mult + border, 0.0, 1.0);
  float o = clamp(min(o0 * sph, 1.0) * u_OpacityMult, 0.0, 1.0);
  // esvaïment per distància a la càmera (l.150-157)
  float camF = mix(1.0, clamp((length(vWorldPos - cameraPosition) + u_Fade_Distance) * u_Fade_Scale, 0.0, 1.0), uFxCameraFade);
  float a = o * col4.a;
  a = mix(a * camF, a, u__Use_BypassCameraFade);
  // alfa del material del personatge (l.213-220)
  float a5 = u_has_basemap_RGBA > 0.5 ? fxWrap(t_basemap_RGBA, vUv).a : 1.0;
  float a6 = u_has_basemap_A > 0.5 ? fxWrap(t_basemap_A, vUv).a : 1.0;
  if (a5 * a6 - 0.001 < 0.0) discard;
  a = clamp(a * a5 * a6, 0.0, 1.0);
  // color (l.289-314)
  float e = fxPow(min(o0 * sph, 1.0), u_GradientMap_Contrast);
  vec3 g = u_has_GradientMap_Texture > 0.5 ? fxClamp0(t_GradientMap_Texture, vec2(e, 0.0)).rgb : vec3(e);
  vec3 c = mix(col4.rgb, g, u__Use_GradientMap) * mix(u_EmissiveMult, dyn.y, u__Use_DynYForEmissiveMult);
  gl_FragColor = max(vec4(c, a), 0.0);
}
`;

registerFamily('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_FresnelScroll_GradientMap_Preskinned_SphereMask_01', inp => ({
  fragmentShader: FRESNEL_SCROLL_FS,
  vertexChunk: PRESKINNED_VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, FRESNEL_SCROLL, { uFxUseCompColor: 1, uFxCameraFade: 1 }),
  font: 'FresnelScroll_GradientMap_Preskinned_SphereMask_01_ST_FOR_DX11 ps [V]; kind overlay; normal map omès [I]',
}));

// ═════════════ 6. VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Ramp_Shockwave_01 (9) ═════════════

const DECAL_SHOCKWAVE: ParamDefs = {
  s: {
    Mask_Exp: 1, MaskFadeOutExp: 1, Mask_Smoothness: 0.2, Shockwave_TimeSpeed: 1.5, _Use_ShockwaveUseTimeToScroll: 0,
    PolarUVExp: 1, Layer1_Flip90UV: 0, Distortion_Flip90UV: 0, UV_Scrolling_Use_DyP_Y: 0, Layer1_DistortionIntensity: 0.1,
    Layer2_Flip90UV: 0, Layer2_DistortionIntensity: 0.3, _Layer_2_Intensity: 0.3, Layers_One_Minus: 0, Texture_Mix: 0.2,
    Texture_Mix_DyP_Z: 0, Shockwave_Ramp_Exp: 5, Shockwave_SecondWaveTimeOffset: 0.5, _Use_AddSecondWave: 0,
    Opacity_Exp: 1, _Opacity_Exp_DyP_W: 0, AlphaClip: 0.001, UpAngleFade: 0, Height: 2, HeightEXP: 3,
    Use_WorldSpace_HeightFalloff: 0, Opacity: 1, Emissive_Intensity: 1, Emissive_Mult_Alpha_Intensity: 1,
    PostRamp_Intensity: 8, PostRamp_EXP: 1, Switch_UseColorRamp: 0,
  },
  v: {
    _MeshVertexColor: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0], DistortionTiling: [0.1, 1],
    DistortionScrollingSpeed: [-0.1, 0], Layer1_Tiling: [0.2, 1], Layer1_ScrollingSpeed: [-0.1, 0],
    Layer2_Tiling: [0.4, 2], Layer2_ScrollingSpeed: [-0.1, 0],
  },
  t: ['Mask_Texture', 'DistortionTexture', 'Layer1_MainTexture', 'Layer2_MainTexture', 'Ramp_Texture', 'ColorRamp'],
};

const DECAL_SHOCKWAVE_FS = /* glsl */ `
${COMMON}
${DECAL_FS_HELPERS}
${declare(DECAL_SHOCKWAVE)}
float swRamp(float x) { return u_has_Ramp_Texture > 0.5 ? fxClamp0(t_Ramp_Texture, vec2(x, 0.0)).r : x; }
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec2 uv = vUv;
  float mask = u_has_Mask_Texture > 0.5 ? fxPow(fxWrap(t_Mask_Texture, uv).r, u_Mask_Exp) : 1.0;
  // radi, vora i polars (ps l.61-114)
  vec2 q = uv * 2.0 - 1.0;
  float r = length(q);
  float edge = fxSS(fxPow(1.0 - min(r, 1.0), u_MaskFadeOutExp) / u_Mask_Smoothness);
  float tw = mix(dyn.x, fract(uTime * u_Shockwave_TimeSpeed), u__Use_ShockwaveUseTimeToScroll);
  float wave1 = r + 1.0 - 2.0 * tw;
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = (atan(q.y, q.x) + 3.14159) * 0.159155;
  vec2 pa = vec2(radial, ang), pr = vec2(r, ang);
  vec2 l1p = mix(pa, pa.yx, u_Layer1_Flip90UV);
  vec2 dp = mix(pr, pr.yx, u_Distortion_Flip90UV);
  vec2 l2p = mix(pa, pa.yx, u_Layer2_Flip90UV);
  // desplaçaments: per temps o per Dyn (l.115-135)
  vec2 sD = mix(fract(uTime * u_DistortionScrollingSpeed), u_DistortionScrollingSpeed * dyn.x, u_UV_Scrolling_Use_DyP_Y);
  float d = u_has_DistortionTexture > 0.5 ? fxWrap0(t_DistortionTexture, dp * u_DistortionTiling + sD).r : 0.0;
  vec2 dd = vec2(d, d - 1.0);
  vec2 s1 = mix(fract(uTime * u_Layer1_ScrollingSpeed), u_Layer1_ScrollingSpeed * dyn.y, u_UV_Scrolling_Use_DyP_Y);
  float L1 = u_has_Layer1_MainTexture > 0.5 ? fxWrap0(t_Layer1_MainTexture, (l1p + dd * u_Layer1_DistortionIntensity) * u_Layer1_Tiling + s1).r : 1.0;
  vec2 s2 = mix(fract(uTime * u_Layer2_ScrollingSpeed), u_Layer2_ScrollingSpeed * dyn.y, u_UV_Scrolling_Use_DyP_Y);
  float L2 = u_has_Layer2_MainTexture > 0.5 ? fxWrap0(t_Layer2_MainTexture, (l2p + dd * u_Layer2_DistortionIntensity) * u_Layer2_Tiling + s2).r : 1.0;
  // soroll combinat (l.137-145)
  float n = ((L2 - 0.5) * u__Layer_2_Intensity + 0.5) * L1;
  n = mix(2.0 * n, 1.0 - 2.0 * n, u_Layers_One_Minus) * 2.0 - 1.0;
  float mixv = mix(u_Texture_Mix, dyn.z, u_Texture_Mix_DyP_Z);
  // ones (l.146-167)
  float w1 = swRamp(fxPow(clamp(n * mixv + wave1, 0.0, 1.0), u_Shockwave_Ramp_Exp));
  float tw2 = mix(dyn.x, fract(uTime * u_Shockwave_TimeSpeed + u_Shockwave_SecondWaveTimeOffset), u__Use_ShockwaveUseTimeToScroll);
  float w2 = swRamp(fxPow(clamp(n * mixv + r + 1.0 - 2.0 * tw2, 0.0, 1.0), u_Shockwave_Ramp_Exp));
  float waves = (w1 + u__Use_AddSecondWave * w2) * edge;
  // opacitat (l.168-196)
  float op = fxPow(waves * mask, mix(u_Opacity_Exp, dyn.w, u__Opacity_Exp_DyP_W));
  if (op - u_AlphaClip < 0.0) discard;
  float hf = fxHeightFalloff(u_Height, u_HeightEXP, u_Use_WorldSpace_HeightFalloff);
  op = clamp(op * fxUpFade(u_UpAngleFade) * hf * u_Opacity, 0.0, 1.0) * u__MeshVertexColor.a;
  op *= clamp(ceil(dyn.w), 0.0, 1.0); // round_pi_sat(Dyn.w): apagat si Dyn.w <= 0
  // color (l.197-211)
  vec3 mvc = u__MeshVertexColor.rgb * vColor.rgb;
  float k = (1.0 + u_Emissive_Mult_Alpha_Intensity * (mask * waves - 1.0)) * u_Emissive_Intensity * hf;
  vec3 col = mvc * k;
  if (u_has_ColorRamp > 0.5) {
    vec3 rr = fxPow3(fxClamp0(t_ColorRamp, vec2(fxLum(col), 0.0)).rgb * u_PostRamp_Intensity, u_PostRamp_EXP);
    col = mix(col, rr, u_Switch_UseColorRamp);
  }
  gl_FragColor = max(vec4(col, op * vColor.a), 0.0);
}
`;

registerFamily('VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Ramp_Shockwave_01', inp => ({
  fragmentShader: DECAL_SHOCKWAVE_FS,
  vertexChunk: DECAL_VS,
  ...ALPHA,
  twoSided: true,
  uniforms: uniformsOf(inp, DECAL_SHOCKWAVE),
  font: 'Decal Ramp_Shockwave_01_ST_FOR_DX11 ps [V]; kind decal; cal Dyn.w > 0',
}));

// ═════════════ 7. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_VerticalWPO_Biplanar_2Layers_Panning_01 (7) ═════════════

const VERTICAL_WPO: ParamDefs = {
  s: {
    Time: 1, Texture_01_TightenFactor: 0.576, UseVerticalCap: 1, Texture_02_TightenFactor: 0.576,
    Pre_GradientIntensity: 1, ContrastPower: 1, UseFresnelNormalMap: 0, FresnelPower: 1, Clip: 0.005, Brightness: 1,
    Pre_GradiantPower: 1, Use_Pre_GradiantPower: 0,
  },
  v: {
    Color: [1, 1, 1, 1], WPO_Scale: [0, 0, 0], Texture_01_Tiling: [1, 1], Texture_01_Panning: [0, 0],
    Texture_02_Tiling: [1, 1], Texture_02_Panning: [0, 0],
  },
  t: ['basemap_RGBA', 'basemap_A', 'Texture_01', 'Texture_02', 'GradientMap'],
};

const VERTICAL_WPO_FS = /* glsl */ `
${COMMON}
${declare(VERTICAL_WPO)}
uniform float uFxUseCompColor;
varying vec3 vObjOrigin;
// biplanar: plans ZY (pes |N.x|) i XY (pes |N.z|); la tapa vertical només afegeix |N.y| al denominador
float biplanar(sampler2D t, float has, vec3 rel, vec3 N, vec2 tiling, vec2 pan, float tighten) {
  vec4 w4 = vec4(rel.z, -rel.y, rel.x, -rel.y) * tiling.xyxy + pan.xyxy;
  vec3 w = max(abs(N) - min(tighten, 0.576), 0.0);
  float den = w.x + u_UseVerticalCap * w.y + w.z;
  float a = has > 0.5 ? fxWrap(t, w4.xy).r : 1.0;
  float b = has > 0.5 ? fxWrap(t, w4.zw).r : 1.0;
  return a * (w.x / den) + b * (w.z / den);
}
void main() {
  vec4 col4 = mix(u_Color, vColor, uFxUseCompColor);
  vec3 N = normalize(vNormal);
  vec3 rel = vWorldPos - vObjOrigin; // posició relativa a l'origen de l'objecte (ps l.35-36, 109)
  float t = uTime * u_Time;
  float n1 = biplanar(t_Texture_01, u_has_Texture_01, rel, N, u_Texture_01_Tiling, t * u_Texture_01_Panning, u_Texture_01_TightenFactor);
  float n2 = biplanar(t_Texture_02, u_has_Texture_02, rel, N, u_Texture_02_Tiling, t * u_Texture_02_Panning, u_Texture_02_TightenFactor);
  float n = fxPow(min(n1, n2) * u_Pre_GradientIntensity, u_ContrastPower);
  // Fresnel en campana f²·(1−f) (l.208-221)
  float f = fxPow(1.0 - clamp(dot(N, normalize(vViewDir)), 0.0, 1.0), u_FresnelPower);
  float a4 = u_has_basemap_RGBA > 0.5 ? fxWrap(t_basemap_RGBA, vUv).a : 1.0;
  float a5 = u_has_basemap_A > 0.5 ? fxWrap(t_basemap_A, vUv).a : 1.0;
  float op = f * f * (1.0 - f) * n * a4 * a5;
  if (col4.a * op - u_Clip < 0.0) discard;
  // color (l.227-236): rampa mostrejada a (g, g)
  float g = fxPow(n, mix(u_ContrastPower, u_Pre_GradiantPower, floor(u_Use_Pre_GradiantPower)));
  vec3 ramp = u_has_GradientMap > 0.5 ? fxClamp0(t_GradientMap, vec2(g)).rgb : vec3(g);
  gl_FragColor = max(vec4(ramp * col4.rgb * u_Brightness, op * col4.a), 0.0);
}
`;

const VERTICAL_WPO_VS = /* glsl */ `
varying vec3 vObjOrigin;
uniform vec3 u_WPO_Scale;
// vs l.82-83, 98: desplaçament = (N.x, sat(N.y), N.z) × WPO_Scale (al joc en món; aquí a l'espai d'objecte)
vec3 fxPosition(vec3 p) {
  vObjOrigin = modelMatrix[3].xyz;
  vec3 n = normalize(normal);
  return p + vec3(n.x, clamp(n.y, 0.0, 1.0), n.z) * u_WPO_Scale;
}
`;

registerFamily('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_VerticalWPO_Biplanar_2Layers_Panning_01', inp => ({
  fragmentShader: VERTICAL_WPO_FS,
  vertexChunk: VERTICAL_WPO_VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, VERTICAL_WPO, { uFxUseCompColor: 1 }),
  font: 'VerticalWPO_Biplanar_2Layers_Panning_01_ST_FOR_DX11 ps/vs [V]; kind overlay',
}));

// ═════════════ 8. VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_Mask_Noise_Rotating_Threshold_01 (5) ═════════════

const DECAL_ROTATING: ParamDefs = {
  s: {
    Height: 2, HeightEXP: 3, Use_WorldSpace_HeightFalloff: 0, Noise01_TextureRotatorSpeed: -1, Noise01_TexturePower: 1,
    Noise01_TextureMultiply: 1, Noise02_TextureRotatorSpeed: -1, Noise02_TexturePower: 1, Noise02_TextureMultiply: 1,
    _Use_Noise02_GreenChannel: 0, OpacityMult: 1, Fade_Distance: -5, Fade_Scale: 0.25, _Use_CameraFade: 0,
    ClipTest: 0.001, Contrast: 1, _Use_DynYToModulateContrast: 0, PreRamp_EmissiveMult: 1, _Use_GradientMap: 0,
    EmissiveMult: 1,
  },
  v: {
    DynamicParameter: [0, 0, 0, 0], _MeshVertexColor: [1, 1, 1, 1], ColorGradient_ColorMin: [0, 0, 0],
    ColorGradient_ColorMid: [0.5, 0.5, 0.5], ColorGradient_ColorMax: [1, 1, 1], Noise01_UVOffset: [0, 0],
    Noise01_TextureUV: [1, 1], Noise02_UVOffset: [0, 0], Noise02_TextureUV: [1, 1],
  },
  t: ['Noise01_Texture', 'MainMask_Texture', 'Noise02_Texture', 'ThresholdMask_Texture', 'GradientMap'],
};

const DECAL_ROTATING_FS = /* glsl */ `
${COMMON}
${DECAL_FS_HELPERS}
${declare(DECAL_ROTATING)}
uniform float uFxCameraFade;
vec2 rot(vec2 q, float a) { float s = sin(a), c = cos(a); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  vec2 uv = vUv;
  float hf = fxHeightFalloff(u_Height, u_HeightEXP, u_Use_WorldSpace_HeightFalloff);
  // soroll 1 que gira a velocitat Noise01_TextureRotatorSpeed rad/s (ps l.54-70)
  vec2 q1 = rot(uv + u_Noise01_UVOffset - 0.5, uTime * u_Noise01_TextureRotatorSpeed) + 0.5;
  float n1 = u_has_Noise01_Texture > 0.5 ? fxWrap(t_Noise01_Texture, q1 * u_Noise01_TextureUV).r : 1.0;
  n1 = fxPow(n1, u_Noise01_TexturePower) * u_Noise01_TextureMultiply;
  vec2 mm = u_has_MainMask_Texture > 0.5 ? fxWrap(t_MainMask_Texture, uv).rg : vec2(1.0);
  float v = n1 * mm.r;
  // soroll 2, gira a la meitat de velocitat (l.73-91)
  vec2 q2 = rot(uv + u_Noise02_UVOffset - 0.5, 0.5 * uTime * u_Noise02_TextureRotatorSpeed) + 0.5;
  float n2 = u_has_Noise02_Texture > 0.5 ? fxWrap(t_Noise02_Texture, q2 * u_Noise02_TextureUV).r : 1.0;
  n2 = fxPow(n2, u_Noise02_TexturePower) * u_Noise02_TextureMultiply;
  v = v + u__Use_Noise02_GreenChannel * mm.g * (n2 - v);
  v = mix(v, mm.r + u__Use_Noise02_GreenChannel * mm.g, dyn.x); // Dyn.x: de soroll a màscara plena
  // llindar i opacitat (l.95-113)
  float th = u_has_ThresholdMask_Texture > 0.5 ? fxPow(fxWrap(t_ThresholdMask_Texture, uv).r, dyn.z) : 1.0;
  float a = th * dyn.w * v * hf * u_OpacityMult;
  float camF = clamp(1.0 - (length(vWorldPos - cameraPosition) + u_Fade_Distance) * u_Fade_Scale, 0.0, 1.0);
  a = clamp(mix(a, a * camF, u__Use_CameraFade * uFxCameraFade), 0.0, 1.0);
  if (a - u_ClipTest < 0.0) discard;
  // color: degradat de 3 colors o rampa (l.114-137)
  float g = clamp(fxPow(v * th, mix(u_Contrast, dyn.y, u__Use_DynYToModulateContrast)) * hf, 0.0, 1.0);
  vec3 col = mix(mix(u_ColorGradient_ColorMin, u_ColorGradient_ColorMid, min(2.0 * g, 1.0)), u_ColorGradient_ColorMax, max(2.0 * (g - 0.5), 0.0));
  if (u_has_GradientMap > 0.5) col = mix(col, fxClamp0(t_GradientMap, vec2(g * u_PreRamp_EmissiveMult, 0.0)).rgb, u__Use_GradientMap);
  col *= u_EmissiveMult * u__MeshVertexColor.rgb * vColor.rgb;
  gl_FragColor = max(vec4(col, a * vColor.a), 0.0);
}
`;

registerFamily('VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_Mask_Noise_Rotating_Threshold_01', inp => ({
  fragmentShader: DECAL_ROTATING_FS,
  vertexChunk: DECAL_VS,
  ...ALPHA,
  twoSided: true,
  uniforms: uniformsOf(inp, DECAL_ROTATING, { uFxCameraFade: 1 }),
  font: 'Decal GradientMap_Mask_Noise_Rotating_Threshold_01_ST_FOR_DX11 ps [V]; kind decal; cal Dyn.w > 0',
}));

// ═════════════ 9. BASE_AlphaTest_FX_VT (5): material base il·luminat, opac amb tall d'alfa ═════════════
// No és cap capa ni decal: el fan servir models (VFX_Static_Leaves_01, VFX_Static_WildShape_Debris_01). El color
// ve de la textura virtual (capa 0 = BM, alfa = cobertura) que el joc no exposa com a paràmetre: el renderitzador ha
// de passar el mapa de color del model com a `t_BaseColor` (afegit aquí). El paràmetre sense nom (t2) és un
// soroll de tramat que només s'usa amb SeeThroughEnabled = 1.

const BASE_FX: ParamDefs = { s: { SeeThroughEnabled: 0, Reflectance: 0.5 }, v: {}, t: ['BaseColor'] };

const BASE_FX_FS = /* glsl */ `
${COMMON}
${declare(BASE_FX)}
uniform float uFxFlat;
void main() {
  vec4 bm = u_has_BaseColor > 0.5 ? texture2D(t_BaseColor, vUv) : vec4(1.0);
  if (bm.a - 0.5 < 0.0) discard; // ST_DEP ps l.107-111: alfa de la capa BM, tall a 0,5
  gl_FragColor = vec4(bm.rgb * vColor.rgb * uFxFlat, 1.0); // llum del joc omesa: llum mitjana FX_LIGHT.flat [I]
}
`;

registerFamily('BASE_AlphaTest_FX_VT', inp => ({
  fragmentShader: BASE_FX_FS,
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  uniforms: { ...uniformsOf(inp, BASE_FX), uFxFlat: FX_LIGHT.flat },
  font: 'BASE_AlphaTest_FX_VT ST_DEF/ST_DEP [V] tall 0,5; kind model; sense llum (el joc l\'il·lumina) [I]',
}));

// ═════════════ Reserva: capes i decals encara no traduïts ═════════════
// [I] NO són el shader del joc: només perquè es vegi alguna cosa raonable mentre no es tradueixen. Ho diu `font`.

const FALLBACK_OVERLAY_FS = /* glsl */ `
${COMMON}
void main() {
  float ndv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
  float rim = pow(1.0 - ndv, 2.0);
  gl_FragColor = vec4(vColor.rgb * (0.5 + rim), clamp(vColor.a * (0.25 + 0.75 * rim), 0.0, 1.0));
}
`;

registerFamily('VFX_OverlayMaterial_*', () => ({
  fragmentShader: FALLBACK_OVERLAY_FS,
  ...ALPHA,
  twoSided: false,
  font: 'capes.ts reserva: capa genèrica de Fresnel, shader NO traduït [I]',
}));

const DECAL_TEX_KEYS = ['Texture', 'MainTexture', 'MainMask_Texture', 'basecolor', 'Mask_Texture', 'MaskTexture'];

const FALLBACK_DECAL_FS = /* glsl */ `
${COMMON}
uniform sampler2D t_fxFallback;
uniform float u_has_fxFallback;
void main() {
  float a = u_has_fxFallback > 0.5 ? texture2D(t_fxFallback, vUv).r : 1.0 - smoothstep(0.8, 1.0, length(vUv * 2.0 - 1.0));
  gl_FragColor = vec4(vColor.rgb, a * vColor.a);
}
`;

registerFamily('VFX_Decal_*', inp => {
  const key = DECAL_TEX_KEYS.find(k => inp.textures[k]);
  const tex = key ? inp.textures[key] : null;
  return {
    fragmentShader: FALLBACK_DECAL_FS,
    ...ALPHA,
    twoSided: true,
    uniforms: { t_fxFallback: { value: tex }, u_has_fxFallback: { value: tex ? 1 : 0 } },
    font: `capes.ts reserva: decal genèric (${key ?? 'disc'}), shader NO traduït [I]`,
  };
});
