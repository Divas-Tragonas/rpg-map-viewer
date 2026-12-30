/**
 * Grup «capes2»: cintes (Ribbon), decals (Decal_Deferred) i capes sobre el personatge (OverlayMaterial) de BG3 que
 * no són a `capes.ts`.
 *
 * Traduït dels shaders compilats del joc (`<font>_ST_FOR_DX11.bshd` / `_FOR_` per a les cintes, desassemblats amb
 * `tools/divas3d/vfx_shader.py`; fitxers a `WORK/build/shaders/<font>/{ST_FOR,FOR}_{0_vs,1_ps}.asm`). Informe complet,
 * amb les línies de l'asm de cada afirmació: `D:\DIVAS\magies-out\shaders\capes2.md`.
 *
 * Convencions (informe §0):
 * - UV de DirectX (v = 0 a dalt). Les textures d'efecte es carreguen amb flipY = true → tota mostra passa per
 *   `fxS(t, uvDX)` = texture2D(t, (x, 1 − y)). `vUv` ha d'arribar en convenció DX: decals = (local.x + 0,5, 0,5 − local.z)
 *   (un PlaneGeometry girat −90° en X ja ho dona), capes = UV0 del GLB tal qual, cintes = TEXCOORD0 del joc (vegeu
 *   `RIBBON_VERTEX_GLSL`).
 * - `log`/`exp` del DXBC són en base 2 → `fxPow(x, e) = exp2(log2(max(|x|, 1e-4)) · e)`, igual que el joc.
 * - Paràmetres: escalars `u_<Param>`, vectors `pv_<Param>` (prefix propi, com a particules.ts: el renderitzador
 *   declararia amb un altre tipus un vector que el material concret no porti), textures `t_<Param>` (buit → `t_t<n>`) i
 *   `u_has_<Param>` = 1 si la textura hi és (si no, valor neutre). Noms: es treu el `_` inicial i `__` → `_` (glslName).
 * - FadeOpacity del motor (cb0) → dins de `vColor.a` [I]. `vDyn` = Dynamic Parameters del component; si és 0 es fa
 *   servir el `DynamicParameter` del material (`fxDyn`).
 * - S'ometen (=1 / 0): profunditat tova contra l'escena (t30), boira volumètrica (t24), refracció i color d'escena
 *   (t29 / SceneColor) i textura virtual (UseVT). Els decals il·luminats («Base», «FX» i el de fluid amb tall) es pinten
 *   amb l'escena i fan el PBR amb la seva llum (light.ts `fxPbr`) [I els cubemaps].
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_LIGHT } from './light';
import { FX_SEAM_GLSL } from './sample';

// ───────────────────────── ajudants TS ─────────────────────────

interface Defs {
  s: Record<string, number>;
  v: Record<string, number[]>;
  t: string[];
}

const san = (n: string) => n.replace(/[^A-Za-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_/, '');
const glslType = (n: number) => (n <= 1 ? 'float' : n === 2 ? 'vec2' : n === 3 ? 'vec3' : 'vec4');

function vecVal(a: number[]): number | THREE.Vector2 | THREE.Vector3 | THREE.Vector4 {
  if (a.length <= 1) return a[0] ?? 0;
  if (a.length === 2) return new THREE.Vector2(a[0], a[1]);
  if (a.length === 3) return new THREE.Vector3(a[0], a[1], a[2]);
  return new THREE.Vector4(a[0], a[1], a[2], a[3]);
}

/** Declaracions GLSL (el renderitzador treu les repetides i torna a declarar les que es fan servir). */
function declare(d: Defs): string {
  const out: string[] = [];
  for (const k of Object.keys(d.s)) out.push(`uniform float u_${san(k)};`);
  for (const [k, v] of Object.entries(d.v)) out.push(`uniform ${glslType(v.length)} pv_${san(k)};`);
  for (const k of d.t) out.push(`uniform sampler2D t_${san(k)};`, `uniform float u_has_${san(k)};`);
  return out.join('\n');
}

/** Valors: els del material de l'efecte o, si no hi són, els per defecte del material font (params.json). */
function uniformsOf(inp: FxMatInput, d: Defs, extra: Record<string, unknown> = {}): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const [k, def] of Object.entries(d.s)) {
    const got = inp.scalars[k];
    u[`u_${san(k)}`] = { value: typeof got === 'number' && Number.isFinite(got) ? got : def };
  }
  for (const [k, def] of Object.entries(d.v)) {
    const got = inp.vectors[k];
    u[`pv_${san(k)}`] = { value: vecVal(def.map((x, i) => (got && Number.isFinite(got[i]) ? got[i] : x))) };
  }
  for (const k of d.t) {
    const tex = inp.textures[k] ?? null;
    u[`t_${san(k)}`] = { value: tex };
    u[`u_has_${san(k)}`] = { value: tex ? 1 : 0 };
  }
  // llum compartida (material.ts FX_LIGHT): compensada per l'escala de l'emissiu
  u.uFxSunDir = FX_LIGHT.sunDir;
  u.uFxSunColor = FX_LIGHT.sunColor;
  u.uFxAmbient = FX_LIGHT.ambient;
  for (const [k, v] of Object.entries(extra)) u[k] = { value: v };
  return u;
}

interface FamOpts {
  blend: FxMatSpec['blend'];
  twoSided: boolean;
  depthWrite?: boolean;
  scene?: boolean;
  vertexChunk?: string;
  extra?: Record<string, unknown>;
  font: string;
}

function fam(name: string, d: Defs, body: string, o: FamOpts): void {
  registerFamily(name, inp => ({
    fragmentShader: HEAD + declare(d) + '\n' + body,
    vertexChunk: o.vertexChunk,
    blend: o.blend,
    twoSided: o.twoSided,
    depthWrite: o.depthWrite ?? false,
    scene: o.scene,
    uniforms: uniformsOf(inp, d, o.extra),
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
uniform vec3 uFxSunDir;
uniform vec3 uFxSunColor;
uniform vec3 uFxAmbient;
#define FX_PI 3.14159265
vec4 fxS(sampler2D t, vec2 g) { return texture2D(t, vec2(g.x, 1.0 - g.y)); }
${FX_SEAM_GLSL}// sampler «clamp» (s14) del joc
// mostreig «clamp» del joc: les textures es carreguen en mode repetició, i a la vora el filtre lineal barrejaria amb el
// costat oposat → es limita a mig texel de la vora
vec4 fxSC(sampler2D t, vec2 g) { vec2 h = 0.5 / vec2(textureSize(t, 0)); return texture2D(t, clamp(vec2(g.x, 1.0 - g.y), h, 1.0 - h)); }
// rampa / corba llegida a (x, 0) amb clamp, nivell 0
vec4 fxRamp(sampler2D t, float x) { float h = 0.5 / float(textureSize(t, 0).x); return textureLod(t, vec2(clamp(x, h, 1.0 - h), 0.5), 0.0); }
float fxPow(float x, float e) { return exp2(log2(max(abs(x), 1e-4)) * e); }
vec2 fxPow2(vec2 x, float e) { return exp2(log2(max(abs(x), vec2(1e-4))) * e); }
vec3 fxPow3(vec3 x, float e) { return exp2(log2(max(abs(x), vec3(1e-4))) * e); }
float fxFracS(float x) { return x >= 0.0 ? fract(x) : -fract(-x); }
float fxTrunc(float x) { return x >= 0.0 ? floor(x) : -floor(-x); }
float fxSm(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float fxSS(float a, float b, float x) { return fxSm((x - a) / (b - a)); }
float fxLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec4 fxDyn(vec4 matDyn) { return any(notEqual(vDyn, vec4(0.0))) ? vDyn : matDyn; }
// atan2 del joc (fxc) → angle 0..1: (atan2(y, x) + π) / 2π
float fxAngle01(vec2 p) { return (atan(p.y, p.x + 1e-20) + 3.14159) * 0.159155; }
`;

/**
 * Vèrtexs d'una cinta tal com els fa el joc (Ribbon VS, [V] `FOR_0_vs.asm`), perquè el renderitzador els pugui
 * reproduir. Entrades per vèrtex del joc: POSITION = punt de l'eix de la cinta (espai de l'objecte; amb
 * `Coordinate Space` 0 és el món), COLOR6.y = mig ample amb signe (+w/2 a una vora, −w/2 a l'altra), NORMAL = quaternió
 * d'orientació del punt (xyzw), COLOR0 = color·alfa del punt, TEXCOORD0 = UV, COLOR5 = Dynamic Parameters (només la
 * cinta 3Layers). Cap altra dada (ni edat ni vida) arriba al pixel shader: el que varia amb l'edat ja ve dins de COLOR0.
 */
export const RIBBON_VERTEX_GLSL = /* glsl */ `
vec3 fxQuatAxisX(vec4 q) { q = normalize(q); return vec3(1.0 - 2.0 * (q.y * q.y + q.z * q.z), 2.0 * (q.x * q.y + q.z * q.w), 2.0 * (q.x * q.z - q.y * q.w)); }
vec3 fxQuatAxisY(vec4 q) { q = normalize(q); return vec3(2.0 * (q.x * q.y - q.z * q.w), 1.0 - 2.0 * (q.x * q.x + q.z * q.z), 2.0 * (q.y * q.z + q.x * q.w)); }
// «CameraAligned» (Additive_SubUV i 3Layers): eix X del quaternió (tangent) projectat al pla perpendicular a la
// càmera i girat 90° al voltant de la direcció a la càmera → costat; vèrtex = eix + costat · mig ample
vec3 fxRibbonCameraAligned(vec3 spineWorld, vec4 q, float halfWidth, vec3 camPos) {
  vec3 k = normalize(camPos - spineWorld);
  vec3 t = fxQuatAxisX(q);
  t = normalize(t - dot(t, k) * k);
  vec3 side = cross(k, t) + k * dot(k, t); // = matriu de Rodrigues de 90° (vs l.29-60)
  return spineWorld + side * halfWidth;
}
// «Fixed» (Ribbon_Fixed): costat = eix Y del quaternió, sense mirar la càmera (vs l.25-38)
vec3 fxRibbonFixed(vec3 spine, vec4 q, float halfWidth) { return spine + fxQuatAxisY(q) * halfWidth; }
`;

// ═════════════ R1. VFX_Ribbon_Additive_Unlit_SubUV_FrameBlending_MotionVector_CameraAligned_01 (magic_missile) ═════════════

const R_ADDSUB: Defs = {
  s: { Rotate: 0, Time_Scale: 0.2, Alpha_or_Time: 1, DepthDifferenceBlendDistance: 0.25, RefractionFactor: 1, ClipTest: 0.005 },
  v: { SubFrames_XxY: [8, 4] },
  t: ['D_Texture', 'MaskTexture'],
};

fam('VFX_Ribbon_Additive_Unlit_SubUV_FrameBlending_MotionVector_CameraAligned_01', R_ADDSUB, /* glsl */ `
void main() {
  // gir de la UV al voltant de 0,5 (Rotate en graus) i tall fora del quadre girat (ps l.27-39)
  float an = u_Rotate * 0.017453;
  float s = sin(an), c = cos(an);
  vec2 q = vUv - 0.5;
  vec2 ru = vec2(c * q.x + s * q.y, -s * q.x + c * q.y) + 0.5;
  float inside = (ru.x >= 0.0 && ru.y >= 0.0 && ru.x < 1.0 && ru.y < 1.0) ? 1.0 : 0.0;
  // fotograma: 1 − alfa del punt, o el temps (Alpha_or_Time); 24 fotogrames fixos al shader (l.40-56)
  float f = clamp(mix(1.0 - vColor.a, fract(uTime * u_Time_Scale), u_Alpha_or_Time), 0.0, 0.9999);
  float n = f * 24.0 + 1e-5;
  vec2 cr = max(pv_SubFrames_XxY, vec2(1.0));
  vec2 cell = vec2(fxTrunc(fxFracS(n / cr.x) * cr.x), fxTrunc(fxFracS(n / cr.x / cr.y) * cr.y));
  vec3 tex = u_has_D_Texture > 0.5 ? fxS(t_D_Texture, (ru + cell) / cr).rgb : vec3(1.0);
  // color (l.57-61): sat(tex · dins) · color · alfa. Sense barreja de fotogrames ni vectors de moviment al PS.
  vec3 e = clamp(tex * inside, 0.0, 1.0) * vColor.rgb * vColor.a;
  // refracció (MaskTexture.r · alfa · RefractionFactor desplaça el color d'escena, l.150-196): omesa
  gl_FragColor = vec4(e, 1.0);
}`, {
  blend: 'add', twoSided: true,
  font: 'Ribbon_Additive_SubUV_CameraAligned_01 FOR ps/vs [V]; additiu [I] (Blend 7 = refracció opaca al joc); refracció omesa',
});

// ═════════════ R2. VFX_Ribbon_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01 ═════════════

const R_L3: Defs = {
  s: {
    CameraOffset: 0, Fresnel_Intensity: 0, Rotation_Angle: 0, MaskEXP: 1, PolarUVExp: 1, Switch_UsePolarUV: 0,
    WorldPositionTimeOffsetDivide: 100, Switch_WorldPositionTimeOffset: 0, Switch_UseDynParam: 0, DistortionIntensity: 0,
    MainTextureEXP: 1, MaskFadeOutExp: 2, Switch_UseFadeInMiddle: 0, BackgroundExp: 1, BackgroundIntensity: 0,
    Opacity_Power: 1, OpacityPower_UseDynParam: 0, Opacity_BordersMask_Switch: 0, AlphaClip: 0.001, Opacity: 1,
    DepthDifferenceBlendDistance: 0.25, Sky_Color_Intensity: 1, Sun_Color_Intensity: 1, PreRamp_Intensity: 1,
    Switch_UseSkySunColors: 0, PostRamp_Intensity: 8, _Use_MultRampWithEffectColor: 0, PostRamp_EXP: 1,
  },
  v: {
    _MeshVertexColor: [1, 1, 1, 1], MaskRotationCentre: [0.5, 0.5], Mask_UV: [1, 1], Mask_Speed: [0, 0], UV_Stretch: [1, 1],
    UV_Center: [0, 0], DistortionTiling: [0.1, 1], DistortionScrollingSpeed: [-0.1, 0], Tiling_01: [0.1, 1],
    ScrollingSpeed_01: [-0.1, 0], Tiling_02: [0.1, 1], ScrollingSpeed_02: [-0.1, 0], FadeInMiddle_SmoothStep: [0.05, 0.3],
    Opacity_BordersMask_SmoothStep: [0, 0.1],
  },
  t: ['MaskTexture', 'DistortionTexture', 'MainTexture', 'ColorRamp'],
};

fam('VFX_Ribbon_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01', R_L3, /* glsl */ `
uniform vec3 uFxObjOrigin;
void main() {
  vec2 uv = vUv;
  vec4 dyn = vDyn; // COLOR5 de la cinta
  // Fresnel (ps l.34-51): la normal de la cinta és la direcció a la càmera → gairebé sempre 1
  float ndv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
  float fres = 1.0 - fxPow(1.0 - ndv, u_Fresnel_Intensity);
  vec4 col4 = vColor * pv_MeshVertexColor;
  // màscara girada Rotation_Angle (radiants) i desplaçada (l.52-66)
  vec2 mq = uv * pv_Mask_UV - pv_MaskRotationCentre;
  float s = sin(u_Rotation_Angle), c = cos(u_Rotation_Angle);
  vec2 muv = vec2(c * mq.x - s * mq.y, s * mq.x + c * mq.y) + pv_MaskRotationCentre + uTime * pv_Mask_Speed;
  float mask = u_has_MaskTexture > 0.5 ? min(fxPow(fxS(t_MaskTexture, muv).r, u_MaskEXP), 1.0) : 1.0;
  // coordenades polars (l.67-104)
  vec2 p = vec2(uv.x * pv_UV_Stretch.x + pv_UV_Center.x, uv.y * pv_UV_Stretch.y + pv_UV_Center.y) * 2.0 - 1.0;
  float r = length(p);
  float radial = 1.0 - fxPow(1.0 - r, u_PolarUVExp);
  float ang = fxAngle01(p);
  vec2 base = mix(uv + dyn.w, vec2(radial, ang), u_Switch_UsePolarUV);
  vec2 dbase = mix(uv * dyn.w, vec2(r, ang), u_Switch_UsePolarUV);
  // desplaçament per posició de l'objecte (l.43, 108-109)
  vec2 off = uFxObjOrigin.xy / u_WorldPositionTimeOffsetDivide * u_Switch_WorldPositionTimeOffset;
  vec2 sD = mix(fract(uTime * pv_DistortionScrollingSpeed + off), dyn.xy, u_Switch_UseDynParam);
  float d = u_has_DistortionTexture > 0.5 ? fxSeamDX(t_DistortionTexture, dbase, pv_DistortionTiling, sD).r : 0.0;
  base += d * u_DistortionIntensity;
  vec2 s1 = mix(fract(uTime * pv_ScrollingSpeed_01 + off), dyn.xy, u_Switch_UseDynParam);
  vec2 s2 = mix(fract(uTime * pv_ScrollingSpeed_02 + off), dyn.xy * vec2(0.51, 0.77), u_Switch_UseDynParam);
  float L1 = u_has_MainTexture > 0.5 ? fxSeamDX(t_MainTexture, base, pv_Tiling_01, s1).r : 1.0;
  float L2 = u_has_MainTexture > 0.5 ? fxSeamDX(t_MainTexture, base, pv_Tiling_02, s2).r : 1.0;
  float v = fxPow(L2 * L1 * mask, u_MainTextureEXP); // (l.129-134)
  // vores radials (l.135-150)
  float rc = min(r, 1.0);
  float fo = fxPow(1.0 - rc, u_MaskFadeOutExp);
  float edge = mix(fo, fo * fxSS(pv_FadeInMiddle_SmoothStep.x, pv_FadeInMiddle_SmoothStep.y, rc), u_Switch_UseFadeInMiddle);
  v *= edge;
  // fons i opacitat (l.151-175)
  float bg = fxSm(min(fxPow(1.0 - rc, u_BackgroundExp), 1.0));
  float op = clamp(bg * u_BackgroundIntensity + v, 0.0, 1.0);
  op = fxPow(op, mix(u_Opacity_Power, dyn.z, u_OpacityPower_UseDynParam));
  vec2 qb = abs(fract(uv + 0.5) * 2.0 - 1.0);
  float bm = min(min(fxSS(pv_Opacity_BordersMask_SmoothStep.x, pv_Opacity_BordersMask_SmoothStep.y, qb.x),
                     fxSS(pv_Opacity_BordersMask_SmoothStep.x, pv_Opacity_BordersMask_SmoothStep.y, qb.y)), 1.0);
  op = mix(op, op * bm, u_Opacity_BordersMask_Switch);
  if (fres * op - u_AlphaClip < 0.0) discard; // (l.176-179)
  float alpha = clamp(op * fres * u_Opacity, 0.0, 1.0) * col4.a; // (l.180-187; profunditat tova = 1)
  // color: rampa sobre la luminància (l.198-215)
  float k = fres * v * u_PreRamp_Intensity;
  vec3 pre = mix(col4.rgb * k, vec3(k), u_Use_MultRampWithEffectColor);
  vec3 ramp = u_has_ColorRamp > 0.5 ? fxRamp(t_ColorRamp, fxLum(pre)).rgb : vec3(1.0);
  ramp = fxPow3(ramp * u_PostRamp_Intensity, u_PostRamp_EXP);
  vec3 colr = mix(ramp, ramp * col4.rgb, u_Use_MultRampWithEffectColor);
  // colors de cel i sol del motor (cb12[2], cb12[1]) → llum fixa [I]
  vec3 skySun = normalize(max(uFxAmbient, vec3(1e-4))) * u_Sky_Color_Intensity + normalize(max(uFxSunColor, vec3(1e-4))) * u_Sun_Color_Intensity;
  colr += u_Switch_UseSkySunColors * col4.rgb * k * skySun;
  gl_FragColor = max(vec4(colr, alpha), 0.0);
}`, {
  blend: 'alpha', twoSided: true, extra: { uFxObjOrigin: new THREE.Vector3() },
  font: 'Ribbon_3Layers_PolarUV_UVDistortion_01 FOR ps/vs [V]; cel/sol del motor [I]; CameraOffset (vs) a material.ts',
});

// ═════════════ R3. VFX_Ribbon_Fixed_AlphaBlend_01 ═════════════

const R_FIXED: Defs = { s: { Emissive_Intensity: 1 }, v: {}, t: ['Opacity_Mask', 'Emissive_Mask'] };

fam('VFX_Ribbon_Fixed_AlphaBlend_01', R_FIXED, /* glsl */ `
void main() {
  float a = u_has_Opacity_Mask > 0.5 ? fxS(t_Opacity_Mask, vUv).r : 1.0;      // ps l.37-39
  float e = u_has_Emissive_Mask > 0.5 ? fxS(t_Emissive_Mask, vUv).r : 1.0;    // l.40-42
  // la resta del ps (l.43-684) és una capa especular GGX (F0 0,04) amb cel/sol/cubemap: omesa
  gl_FragColor = max(vec4(e * u_Emissive_Intensity * vColor.rgb, clamp(a * vColor.a, 0.0, 1.0)), 0.0);
}`, {
  blend: 'alpha', twoSided: true,
  font: 'Ribbon_Fixed_AlphaBlend_01 FOR ps/vs [V]; especular del motor omès',
});

// ───────────────────────── decals ─────────────────────────
// La UV del decal és vUv (DX) = (local.x + 0,5, 0,5 − local.z) a la caixa unitat; local (x, z) es treu de vUv.

const DECAL_HELPERS = /* glsl */ `
vec3 fxDecalLocal() { return vec3(vUv.x - 0.5, 0.0, 0.5 - vUv.y); }
float fxUpFade(float upAngleFade) { return clamp((abs(normalize(vNormal).y) - upAngleFade) / (1.0 - upAngleFade), 0.0, 1.0); }
`;

// ═════════════ D1. VFX_Decal_Deferred_AlphaBlend_Base_Burning (fireball) ═════════════

const D_BURN: Defs = {
  s: {
    MaskRadius: 0.13, MaskRadius_Use_DynParam: 0, Switch_Local_or_World: 0, Triplanar_Texture_UVTiling: 2,
    MaskEdge_Distortion: 0.45, MaskIntensity: 1, OpacityMult: 1, CoverageMask_Triplanar_Texture_UVTiling: 2,
    CoverageMap_Contrast: 1, _Use_DynW_ForAlpha: 0, Clip: 0.01, Glow_Use_PM_Occlusion: 0, Glow_Rim_Offset: 0.2,
    Rim_Sharpness: 5, Use_Glow_Mask_Rim: 0, PostRamp_Intensity: 1, PreRamp_EXP: 1, PreRamp_Intensity: 1, PostRamp_EXP: 1,
    Use_ColorRamp: 0, TemperatureMin: 0, TemperatureMax: 7000, Blackbody_PreRamp_Power: 1, Blackbody_PreRamp_Intensity: 1,
    Switch_UseBlackbody: 0, Reflectance: 0.5,
  },
  v: {
    Color: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0], BonePosition: [0, 1.3, -0.13], Triplanar_Texture_PanningSpeed: [0, 0.2],
    Mask_Feather_MinMax: [0.1, 0.4], CoverageMask_Triplanar_Texture_PanningSpeed: [0, 0.2],
  },
  t: ['NM_Map', 'AlphaMask_Map', 'Coverage_Map', 'basecolor', 'PM_Map', 'GM_Map', 'ColorRamp', 'BMA_Map'],
};

fam('VFX_Decal_Deferred_AlphaBlend_Base_Burning', D_BURN, DECAL_HELPERS + /* glsl */ `
// triplanar del joc: pla XZ (dalt), barrejat amb XY (pes |N.z|) i després amb ZY (pes |N.x|)
vec4 tri(sampler2D t, vec2 a, vec2 b, vec2 c, vec3 w) {
  vec4 r = fxS(t, a);
  r = mix(r, fxS(t, b), w.z);
  return mix(r, fxS(t, c), w.x);
}
vec2 nmXY(sampler2D t, vec2 g) {
  vec4 s = fxS(t, g);
  vec3 n = vec3(s.a * 2.0 - 1.0, s.b * 2.0 - 1.0, 1.0 - 2.0 * s.g); // (A, B, −G) del NM del joc (ps l.80-85)
  return normalize(n).xz;
}
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec3 N = normalize(vNormal);
  vec3 w = abs(N);
  vec3 L = fxDecalLocal();
  vec2 uv = vUv;
  // radi: length(vec3(MaskRadius·k)) = MaskRadius·k·√3 (ps l.70-75)
  float R = length(vec3(u_MaskRadius * mix(1.0, dyn.y, u_MaskRadius_Use_DynParam)));
  // coordenades: locals o de món (l.76-79)
  vec3 P = mix(L, vWorldPos, u_Switch_Local_or_World);
  vec2 pan = uTime * pv_Triplanar_Texture_PanningSpeed;
  vec2 ta = P.xz * u_Triplanar_Texture_UVTiling + pan, tb = P.xy * u_Triplanar_Texture_UVTiling + pan, tc = P.zy * u_Triplanar_Texture_UVTiling + pan;
  // vora de la màscara distorsionada pel normal map (l.80-119)
  vec2 nd = vec2(0.0);
  if (u_has_NM_Map > 0.5) {
    nd = nmXY(t_NM_Map, ta);
    nd = mix(nd, nmXY(t_NM_Map, tb), w.z);
    nd = mix(nd, nmXY(t_NM_Map, tc), w.x);
  }
  vec3 Ld = L + vec3(nd.x, 0.0, nd.y) * u_MaskEdge_Distortion;
  float md = (R - length(pv_BonePosition - Ld)) / R;
  float mu = (R - length(pv_BonePosition - L)) / R;
  float m = clamp(mix(md, mu, fxSm(mu * 1.666667)), 0.0, 1.0);
  // AlphaMask^Dyn.z (l.120-126)
  m = min(m * (u_has_AlphaMask_Map > 0.5 ? fxPow(fxS(t_AlphaMask_Map, uv).r, dyn.z) : 1.0), 1.0);
  float mm = max(m, 1e-4);
  // vora suau, cobertura (l.127-155)
  float op = fxSS(pv_Mask_Feather_MinMax.x, pv_Mask_Feather_MinMax.y, min(fxPow(mm, u_MaskIntensity), 1.0)) * u_OpacityMult * pv_Color.a;
  vec2 cp = uTime * pv_CoverageMask_Triplanar_Texture_PanningSpeed;
  float ct = u_CoverageMask_Triplanar_Texture_UVTiling;
  float cov = u_has_Coverage_Map > 0.5 ? tri(t_Coverage_Map, P.xz * ct + cp, P.xy * ct + cp, P.zy * ct + cp, w).r : 1.0;
  cov = fxPow(cov, u_CoverageMap_Contrast);
  op = clamp(cov * op, 0.0, 1.0);
  float a = op * (u_has_basecolor > 0.5 ? fxS(t_basecolor, uv).a : 1.0); // (l.156-157)
  a = mix(a, a * dyn.w, u_Use_DynW_ForAlpha);
  if (a - u_Clip < 0.0) discard; // (l.160-162)
  // brasa (glow) (l.164-202)
  vec4 pm = u_has_PM_Map > 0.5 ? tri(t_PM_Map, ta, tb, tc, w) : vec4(0.0, 1.0, 1.0, 1.0);
  float glow = fxPow(mix(pm.a, pm.b, u_Glow_Use_PM_Occlusion), dyn.x);
  float gx = m + u_Glow_Rim_Offset;
  float tw = abs(fract(gx + 0.5) * 2.0 - 1.0) + (gx >= 1.0 ? -1.0 : 0.0);
  float rimMask = mix(mm * mm * mm, fxPow(tw, u_Rim_Sharpness), u_Use_Glow_Mask_Rim);
  vec3 gm = u_has_GM_Map > 0.5 ? tri(t_GM_Map, ta, tb, tc, w).rgb : vec3(1.0);
  vec3 E0 = rimMask * pv_Color.rgb * gm;
  vec3 E = glow * cov * E0;
  // rampa (l.203-217)
  vec3 rr = u_has_ColorRamp > 0.5 ? fxRamp(t_ColorRamp, fxLum(fxPow3(E, u_PreRamp_EXP) * u_PreRamp_Intensity)).rgb : vec3(1.0);
  rr = fxPow3(rr * u_PostRamp_Intensity, u_PostRamp_EXP);
  vec3 em = mix(E, rr, u_Use_ColorRamp);
  // cos negre (Switch_UseBlackbody, LUT del motor t124) omès [I]
  // superfície cremada: BMA (color), PM.r metall, PM.g rugositat (l.231-237, 464-469); PBR amb la llum de l'escena [I]
  vec3 albedo = u_has_BMA_Map > 0.5 ? tri(t_BMA_Map, ta, tb, tc, w).rgb : vec3(0.05);
  vec3 Nw = fxTangent(N, P.xz, vec3(nd.x, -nd.y, sqrt(max(1.0 - dot(nd, nd), 1e-4))));
  vec3 col = fxPbr(albedo, pm.r, pm.g, u_Reflectance, pm.b, Nw) + em; // (l.1152: emissiu sumat després de la llum)
  gl_FragColor = max(vec4(col * vColor.rgb, a * vColor.a), 0.0);
}`, {
  blend: 'alpha', twoSided: true, scene: true,
  font: 'Decal Base_Burning ST_FOR ps [V] màscara/brasa; PBR amb la llum de l\'escena [I]',
});

// ═════════════ D2. VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_SubUV_FrameBlending_MotionVector_01 ═════════════

const D_SUBUV: Defs = {
  s: {
    GPU_Time_Speed: 1, __Use_GPU_Time: 0, Debug_1: 0, OpacityPower: 1, Mask_Power: 1, _Use_MaskInvert: 0, _Use_MaskOnTop: 0,
    OpacityMultiplier: 1, UpAngleFade: 0, ClipTest: 0.005, __Use_G_Emissive_on_Ramp: 0, G_Emissive_Contrast: 1,
    Ramp_PostRamp_Intensity: 1, Ramp_PreRamp_Intensity: 1, Ramp_PreRamp_EXP: 1, Ramp_PostRamp_EXP: 1, __Use_G_Emissive: 0,
  },
  v: {
    ColumsRows: [8, 4], MotionVector_Intensity: [0.02, 0.06], Emissive_BackgrounColor: [0, 0, 0], DynamicParameter: [0, 0, 0, 0],
    _MeshVertexColor: [1, 1, 1, 1],
  },
  t: ['OF_Texture', 'D_Texture', 'Mask_Texture', 'ColorRamp'],
};

fam('VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_SubUV_FrameBlending_MotionVector_01', D_SUBUV, DECAL_HELPERS + /* glsl */ `
vec2 cellUv(vec2 uv, float n, vec2 cr) {
  vec2 cell = vec2(fxTrunc(fxFracS(n / cr.x) * cr.x), fxTrunc(fxFracS(n / (cr.x * cr.y)) * cr.y));
  return (uv + cell) / cr;
}
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec2 uv = vUv;
  vec2 cr = max(pv_ColumsRows, vec2(1.0));
  float N = cr.x * cr.y;
  // fotograma: Dyn.x · N o temps (ps l.51-56)
  float f = mix(N * dyn.x, N * fract(uTime * u_GPU_Time_Speed), u_Use_GPU_Time);
  vec2 uv0 = cellUv(uv, f + 1e-5, cr), uv1 = cellUv(uv, f + 1.00001, cr);
  float fr = fract(f);
  // barreja de fotogrames amb vectors de moviment (OF_Texture: rg = vector, b = intensitat) (l.67-82)
  vec3 mv0 = u_has_OF_Texture > 0.5 ? fxS(t_OF_Texture, uv0).rgb : vec3(0.5, 0.5, 0.0);
  vec3 mv1 = u_has_OF_Texture > 0.5 ? fxS(t_OF_Texture, uv1).rgb : vec3(0.5, 0.5, 0.0);
  vec2 ua = uv0 - pv_MotionVector_Intensity * (mv0.xy * 2.0 - 1.0) * fr * mv0.z;
  vec2 ub = uv1 + pv_MotionVector_Intensity * (mv1.xy * 2.0 - 1.0) * (1.0 - fr) * mv1.z;
  vec2 A = u_has_D_Texture > 0.5 ? fxS(t_D_Texture, ua).rg : vec2(1.0);
  vec2 B = u_has_D_Texture > 0.5 ? fxS(t_D_Texture, ub).rg : vec2(1.0);
  vec2 D = mix(A, B, fr);
  D = mix(D, u_has_D_Texture > 0.5 ? fxS(t_D_Texture, uv).rg : vec2(1.0), u_Debug_1);
  // opacitat (l.86-108): R^OpacityPower, màscara opcional, Dyn.w, angle
  float op = fxPow(D.r, u_OpacityPower);
  float mk = u_has_Mask_Texture > 0.5 ? fxPow(fxS(t_Mask_Texture, uv).r, u_Mask_Power) : 1.0;
  mk = mix(mk, 1.0 - mk, u_Use_MaskInvert);
  op = clamp(mix(op, op * mk, u_Use_MaskOnTop), 0.0, 1.0);
  op = clamp(op * dyn.w * u_OpacityMultiplier, 0.0, 1.0);
  float a = op * fxUpFade(u_UpAngleFade);
  if (a - u_ClipTest < 0.0) discard;
  // color (l.109-127): G^contrast o rampa de G, × _MeshVertexColor + fons; sense switch → _MeshVertexColor
  float gE = fxPow(D.g, u_G_Emissive_Contrast);
  float x = fxPow(D.g, u_Ramp_PreRamp_EXP) * u_Ramp_PreRamp_Intensity;
  vec3 ramp = u_has_ColorRamp > 0.5 ? fxRamp(t_ColorRamp, x).rgb : vec3(1.0);
  ramp = fxPow3(ramp * u_Ramp_PostRamp_Intensity, u_Ramp_PostRamp_EXP);
  vec3 mvc = pv_MeshVertexColor.rgb * vColor.rgb;
  vec3 c1 = mix(vec3(gE), ramp, u_Use_G_Emissive_on_Ramp) * mvc + pv_Emissive_BackgrounColor * (1.0 - u_Use_G_Emissive_on_Ramp);
  vec3 col = mix(mvc, c1, floor(u_Use_G_Emissive));
  gl_FragColor = max(vec4(col, a * vColor.a), 0.0);
}`, {
  blend: 'alpha', twoSided: true,
  font: 'Decal GradientMap_SubUV_FrameBlending_MotionVector_01 ST_FOR ps [V]; cal Dyn.w > 0',
});

// ═════════════ D3. VFX_Decal_Deferred_AlphaTest_Unlit_Emissive_UvDistortion_MotionVector_Threshold_Normal_01 ═════════════

const D_ATEST: Defs = {
  s: {
    Debug: 0, Border_Sharpness: 0.5, Invert_Emissive: 1, Emissive_Contrast: 1, Use_Emissive: 0, FluidColor_ShadowContrast: 1,
    Reflectance: 0.5, Roughness: 0.2,
  },
  v: {
    MotionVector_Strengh: [-0.1, -0.1], FluidColor: [0.2857143, 0.03452846, 0.028571436],
    FluidColor_Light: [0.2857143, 0.03452846, 0.028571436], DynamicParameter: [0, 0, 0, 0], _MeshVertexColor: [1, 1, 1, 1],
  },
  t: ['MotionVectorMap', 'Erosion_Map', 'NormalMap'],
};

// emissiu de vora i relleu comuns als dos decals de fluid (D3 l.72-91, D4 l.86-106)
const FLUID_EDGE = /* glsl */ `
float fluidEdge(float er, float sharp, float inv, float ex) {
  float b = clamp(fxSm(er) * sharp - 1.0, -1.0, 0.0);
  float k = inv >= 0.01 ? 1.0 : 0.0;
  return min(fxPow(k * (2.0 * b + 1.0) - b, ex), 1.0);
}
// normal de món del líquid: el mapa s'aplana cap endins, com a la família de partícules del mateix nom (Threshold_Normal)
vec3 fluidNormal(vec2 n, float er, float sharp, float flatten) {
  n = mix(mix(1.0 - n, n, clamp(1.0 - fxSm(er) * sharp, 0.0, 1.0)), vec2(0.5), er);
  return fxNormalMap(normalize(vNormal), vec2(vUv.x, -vUv.y), mix(n, vec2(0.5), flatten), 1.0);
}
`;

fam('VFX_Decal_Deferred_AlphaTest_Unlit_Emissive_UvDistortion_MotionVector_Threshold_Normal_01', D_ATEST, DECAL_HELPERS + FLUID_EDGE + /* glsl */ `
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec2 uv = vUv;
  // progrés de l'erosió: 1 − Dyn.w (o el temps amb Debug) (ps l.52-57)
  float e = mix(1.0 - dyn.w, fxFracS(uTime), u_Debug);
  vec3 mv = u_has_MotionVectorMap > 0.5 ? fxS(t_MotionVectorMap, uv).rgb : vec3(0.5, 0.5, 0.0);
  vec2 uvd = uv + e * (mv.xy * 2.0 - 1.0) * mv.z * pv_MotionVector_Strengh; // (l.58-62)
  float er = clamp((u_has_Erosion_Map > 0.5 ? fxS(t_Erosion_Map, uvd).r : 1.0) - e, 0.0, 1.0);
  if (er - 0.01 < 0.0) discard;        // (l.63-67)
  if (er - 0.1 < 0.0) discard;         // alfa·Fade < 0,1·Fade (l.68-71)
  float em = fluidEdge(er, u_Border_Sharpness, u_Invert_Emissive, dyn.x * u_Emissive_Contrast);
  vec3 emis = em * pv_MeshVertexColor.rgb * vColor.rgb * (u_Use_Emissive >= 0.01 ? 1.0 : 0.0); // (l.88-91)
  vec3 albedo = mix(pv_FluidColor, pv_FluidColor_Light, fxPow(em, u_FluidColor_ShadowContrast)); // (l.99-104)
  vec3 N = u_has_NormalMap > 0.5 ? fluidNormal(fxS(t_NormalMap, uvd).rg, er, u_Border_Sharpness, 0.0) : vNormal;
  gl_FragColor = vec4(fxPbr(albedo, 0.0, u_Roughness, u_Reflectance, 1.0, N) + emis, 1.0);
}`, {
  blend: 'alphatest', twoSided: true, depthWrite: true, scene: true,
  font: 'Decal AlphaTest_UvDistortion_MotionVector_Threshold_Normal_01 ST_FOR ps [V] forma; PBR amb la llum de l\'escena [I]; cal Dyn.w < 1',
});

// ═════════════ D4. VFX_Decal_Deferred_AlphaBlend_FX_MotionVector_Threshold_Normal_01 ═════════════

const D_FX: Defs = {
  s: {
    Debug: 0, UpAngleFade: -1, Border_Sharpness: 0.5, Invert_Emissive: 1, Emissive_Contrast_Dyp_Y: 1, Use_Emissive: 0,
    FlattenNormal_Value: 0, '1__Terrain_Map_Tiling': 1, '1__Terrain_NM_Mix': 0.125, '1__Use_Terrain_Maps': 0,
    FluidColor_ShadowContrast: 1, Metalness: 0, Roughness: 0.2, Reflectance: 0.5,
  },
  v: {
    MotionVector_Strengh: [-0.1, -0.1], FluidColor: [0.2857143, 0.03452846, 0.028571436],
    FluidColor_Light: [0.2857143, 0.03452846, 0.028571436], DynamicParameter: [0, 0, 0, 0], _MeshVertexColor: [1, 1, 1, 1],
  },
  t: ['MotionVectorMap', 'Erosion_Map', 't2', 'NormalMap', 'Terrain_NM', 'Terrain_BM', 'Terrain_PM'],
};

fam('VFX_Decal_Deferred_AlphaBlend_FX_MotionVector_Threshold_Normal_01', D_FX, DECAL_HELPERS + FLUID_EDGE + /* glsl */ `
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec2 uv = vUv;
  // progrés: Dyn.w (aquí sense 1 −) o el temps amb Debug (ps l.64-68)
  float e = mix(dyn.w, fxFracS(uTime), u_Debug);
  vec3 mv = u_has_MotionVectorMap > 0.5 ? fxS(t_MotionVectorMap, uv).rgb : vec3(0.5, 0.5, 0.0);
  vec2 uvd = uv + e * (mv.xy * 2.0 - 1.0) * mv.z * pv_MotionVector_Strengh;
  float er0 = u_has_Erosion_Map > 0.5 ? fxSC(t_Erosion_Map, uvd).r : 1.0;   // sampler clamp (l.74)
  // corba d'erosió (paràmetre sense nom, t2) a (er0 − e·angle, 0) (l.75-85)
  float x = er0 - e * fxUpFade(u_UpAngleFade);
  float a = clamp(u_has_t2 > 0.5 ? fxRamp(t_t2, x).r : step(0.0, x), 0.0, 1.0);
  if (a - 0.01 < 0.0) discard;
  float er = clamp(er0 - e, 0.0, 1.0);
  float em = fluidEdge(er, u_Border_Sharpness, u_Invert_Emissive, dyn.y * u_Emissive_Contrast_Dyp_Y);
  vec3 emis = em * pv_MeshVertexColor.rgb * vColor.rgb * (u_Use_Emissive >= 0.01 ? 1.0 : 0.0);
  vec3 albedo = mix(pv_FluidColor, pv_FluidColor_Light, fxPow(em, u_FluidColor_ShadowContrast));
  // mapes de terreny opcionals (coordenades de món XZ / Tiling, l.114-124)
  float useT = u_1_Use_Terrain_Maps >= 0.01 ? 1.0 : 0.0;
  vec2 tuv = vWorldPos.xz / u_1_Terrain_Map_Tiling;
  if (u_has_Terrain_BM > 0.5) albedo = mix(albedo, fxS(t_Terrain_BM, tuv).rgb, useT);
  float metal = mix(u_Metalness, u_has_Terrain_PM > 0.5 ? fxS(t_Terrain_PM, tuv).r : u_Metalness, useT);
  vec3 N = u_has_NormalMap > 0.5 ? fluidNormal(fxS(t_NormalMap, uvd).rg, er, u_Border_Sharpness, u_FlattenNormal_Value) : vNormal;
  gl_FragColor = max(vec4(fxPbr(albedo, metal, u_Roughness, u_Reflectance, 1.0, N) + emis, a * vColor.a), 0.0);
}`, {
  blend: 'alpha', twoSided: true, scene: true,
  font: 'Decal FX_MotionVector_Threshold_Normal_01 ST_FOR ps [V] forma; PBR amb la llum de l\'escena [I]',
});

// ───────────────────────── capes sobre el personatge (OverlayMaterial) ─────────────────────────
// Com a capes.ts: el color/alfa del component arriba a vColor i substitueix el paràmetre `Color` (uFxUseCompColor = 1)
// [I]; la posició de repòs (abans del skinning) arriba amb `vRestPos`, que escriu el vertexChunk (cal que el
// renderitzador cridi fxPosition amb la posició del GLB abans del skinning).

const CHAR_ALPHA = /* glsl */ `
varying vec3 vRestPos;
uniform float uFxUseCompColor;
// alfa del material del personatge a l'UV 0 (basemap_RGBA.a · basemap_A.a; sense textura = 1). Són les textures del GLB
// (V cap avall, sense girar): es llegeixen tal com són
float charAlpha() {
  float a = u_has_basemap_RGBA > 0.5 ? texture2D(t_basemap_RGBA, vUv).a : 1.0;
  return a * (u_has_basemap_A > 0.5 ? texture2D(t_basemap_A, vUv).a : 1.0);
}
`;

const REST_VS = /* glsl */ `
varying vec3 vRestPos;
vec3 fxPosition(vec3 p) { vRestPos = p; return p; }
`;

// ona d'alçada «HeightShimmerWave» dels vertex shaders de capa (SceneColor vs l.38-61, InvisibleStatus vs l.38-54)
const SHIMMER = /* glsl */ `
vec3 fxShimmer(vec3 p, vec3 strength, float extY) {
  float x = fract(p.y / (extY * 0.02) + uTime + 0.5) * 2.0 - 1.0;
  float w = abs(x) * abs(x) * (3.0 - 2.0 * abs(x));
  return strength * w;
}
`;

// ═════════════ O1. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_SceneColor_Fresnel_DepthBlend_WPO_01 (2) ═════════════

const O_SCENE: Defs = {
  s: {
    Switch_WPO_HeightShimmerWave: 0, DepthBlendDistance: 1, UseVT: 0, CharacterAlpha_Step: 0.01, _Use_CharacterAlpha_Step: 0,
    ClipTest: 0.01, _Use_OpacityIs1: 0, SceneColorBrightness: 0.75, SceneColor_DesaturateFraction: 1,
    _Use_DynXForDesaturateFraction: 0, _Use_DesaturateSceneColor: 0, _Use_VTMapsFromModel: 0, BaseColorBlend: 0.75,
    Triplanar_Texture_UVTiling: 2, Texture_ParalaxProjection: 0.05, _Use_TriplanarTextureIsParalaxProjection: 0,
    Triplanar_Texture_EXP: 1, Triplanar_Texture_Mult: 1, Fresnel_Power: 1, Switch_DynX_Fresnel_Power: 0,
    _Use_FresnelAddInsteadMult: 0, PreRamp_Intensity: 1, PostRamp_Intensity: 1, Switch_ColorRamp: 0, _Use_OnlyUseSceneColor: 0,
  },
  v: {
    Triplanar_Texture_PanningSpeed: [0, 0.2], Texture_UV: [1, 1], Texture_PanningSpeed: [0, 0.3], WPO: [0, 0, 0],
    WPO_Strenght: [0.01, 0, 0.01], _WorldExtents: [1, 1, 1], DynamicParameter: [0, 0, 0, 0], Color: [1, 1, 1, 1],
  },
  t: ['basemap_RGBA', 'basemap_A', 'basecolor', 'Triplanar_Texture_Map', 'ColorRamp_Texture'],
};

fam('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_SceneColor_Fresnel_DepthBlend_WPO_01', O_SCENE, CHAR_ALPHA + /* glsl */ `
float tx(vec2 g) { return u_has_Triplanar_Texture_Map > 0.5 ? fxS(t_Triplanar_Texture_Map, g).r : 1.0; }
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec4 col4 = mix(pv_Color, vColor, uFxUseCompColor);
  float depth = 1.0; // DepthBlend contra l'escena (t30, distància Dyn.w·DepthBlendDistance, ps l.42-47): omès
  // alfa del personatge amb llindar opcional i corba (ps l.104-119)
  float A = charAlpha();
  float A2 = mix(A, step(u_CharacterAlpha_Step, A), u_Use_CharacterAlpha_Step);
  float s = fxSm((A2 - 0.02) * 33.333332);
  if (s - u_ClipTest < 0.0) discard;
  float alpha = mix(depth * s, 1.0, u_Use_OpacityIs1); // (l.120-123; FadeOpacity dins de col4.a [I])
  vec3 N = fxCosN();
  // color d'escena (t29) amb dessaturació (l.138-146)
  vec2 suv = gl_FragCoord.xy / uFxViewport;
  vec3 S = uFxHasScene > 0.5 ? fxSceneAt(vec2(0.0)) * u_SceneColorBrightness : vec3(0.0);
  float df = mix(u_SceneColor_DesaturateFraction, dyn.x, u_Use_DynXForDesaturateFraction);
  S = mix(S, mix(vec3(fxLum(S)), S, df), u_Use_DesaturateSceneColor);
  vec4 base = u_has_basecolor > 0.5 ? fxS(t_basecolor, vUv) : vec4(1.0);
  vec4 bm = u_has_basemap_RGBA > 0.5 ? texture2D(t_basemap_RGBA, vUv) : vec4(1.0);
  base.rgb = mix(base.rgb, bm.rgb, u_Use_VTMapsFromModel);
  S = mix(S, base.rgb, u_BaseColorBlend); // (l.205-208)
  // textura triplanar sobre la posició de repòs (l.209-218): XZ, XY (|N.z|), ZY (|N.x|)
  vec2 pan = uTime * pv_Triplanar_Texture_PanningSpeed;
  vec3 P = vRestPos * u_Triplanar_Texture_UVTiling;
  float tri = mix(mix(tx(P.xz + pan), tx(P.xy + pan), abs(N.z)), tx(P.zy + pan), abs(N.x));
  // projecció de pantalla amb paral·laxi (l.219-251): aproximada [I] = UV de pantalla / Texture_UV
  vec2 sp = (suv - 0.5) * vec2(uFxViewport.x / uFxViewport.y, 1.0) / max(pv_Texture_UV, vec2(1e-4)) + 0.5 + uTime * pv_Texture_PanningSpeed;
  float t = mix(tri, tx(sp), u_Use_TriplanarTextureIsParalaxProjection);
  float tm = fxPow(t, u_Triplanar_Texture_EXP) * u_Triplanar_Texture_Mult; // (l.252-258)
  // Fresnel (l.334-345): suma «pantalla» o producte
  float fr = fxPow(1.0 - clamp(dot(N, normalize(vViewDir)), 0.0, 1.0), mix(u_Fresnel_Power, dyn.x, u_Switch_DynX_Fresnel_Power));
  float e = mix(fr * tm, tm + fr - tm * fr, u_Use_FresnelAddInsteadMult);
  // rampa (multiplicada per Dyn.z) (l.346-351)
  vec3 rr = (u_has_ColorRamp_Texture > 0.5 ? fxRamp(t_ColorRamp_Texture, depth * e * u_PreRamp_Intensity).rgb : vec3(1.0)) * dyn.z;
  vec3 c1 = mix(vec3(e), rr * u_PostRamp_Intensity, u_Switch_ColorRamp);
  float k = mix(base.a, A2, u_Use_VTMapsFromModel) * col4.a * depth; // (l.352-360)
  vec3 em = col4.rgb * c1 * k;
  // (l.361-364) color = emissiu + escena; amb _Use_OnlyUseSceneColor només l'escena.
  // Mescla premultiplicada: sense còpia de l'escena, la part d'escena es deixa passar (alfa 0) [I]
  vec3 col = mix(em + S, S, u_Use_OnlyUseSceneColor);
  if (uFxHasScene > 0.5) gl_FragColor = max(vec4(col * alpha, alpha), 0.0);
  else gl_FragColor = max(vec4(em * (1.0 - u_Use_OnlyUseSceneColor) * alpha, 0.0), 0.0);
}`, {
  blend: 'premul', twoSided: false,
  extra: { uFxUseCompColor: 1 },
  vertexChunk: SHIMMER + /* glsl */ `
varying vec3 vRestPos;
uniform vec3 pv_WPO;
uniform vec3 pv_WPO_Strenght;
uniform vec3 pv_WorldExtents;
uniform vec4 pv_DynamicParameter;
uniform float u_Switch_WPO_HeightShimmerWave;
// vs l.42-62: WPO·(1 − Dyn.y) + ona d'alçada (al joc en món; aquí a l'espai d'objecte)
vec3 fxPosition(vec3 p) {
  vRestPos = p;
  return p + pv_WPO * (1.0 - pv_DynamicParameter.y) + u_Switch_WPO_HeightShimmerWave * fxShimmer(p, pv_WPO_Strenght, pv_WorldExtents.y);
}`,
  font: 'Overlay SceneColor_Fresnel_DepthBlend_WPO_01 ST_FOR ps/vs [V]; color d\'escena (fxSceneAt); paral·laxi aproximada [I]',
});

// ═════════════ O2. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_PreskinnedUV_PolarUV_MultiLayerTexture_01 ═════════════

const O_PRESKUV: Defs = {
  s: {
    Debug_UV: 0, PolarUVExp: 1, UseDynX_Scroll: 0, MaskFadeOutExp: 1, Opacity_Sharpness: 1, FresnelPower: 2, Alpha_Mult: 1,
    UseVT: 0, AlphaClip: 0.001, SphereMaskRadius: 0.75, SphereMaskPower: 10, _Use_SphereMask: 0, Intensity_Max: 5,
    Mask_Color_Amplitude: 0.3, GradientMap_Min_Mid_Exponent: 1, GradientMap_Mid_Max_Exponent: 1, GradientMap_Mid_Position: 0.5,
  },
  v: {
    Layer2_Tiling: [0.8, 2], Layer2_ScrollingSpeed: [-0.2, 0], Layer1_Tiling: [0.6, 1], Layer1_ScrollingSpeed: [-0.1, 0],
    CenterMask: [1, 0.5], BonePosition: [0, 1.45, 0], BonePosition_Offset: [0, 0, 0], Color: [1, 1, 1, 1],
    DynamicParameter: [0, 0, 0, 0],
  },
  t: ['MainTexture', 'basemap_RGBA', 'basemap_A', 'GradientMap'],
};

fam('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_PreskinnedUV_PolarUV_MultiLayerTexture_01', O_PRESKUV, CHAR_ALPHA + /* glsl */ `
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec4 col4 = mix(pv_Color, vColor, uFxUseCompColor);
  float ndv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0); // (ps l.31-39)
  vec3 C = pv_BonePosition + pv_BonePosition_Offset;
  // UV «preskinned»: sin((repòs − C).yx · C.y)·0,5 + 0,5 (l.40-46); Debug_UV → UV0 girada
  vec2 pu = sin((vRestPos.yx - C.yx) * C.y) * 0.5 + 0.5;
  pu = mix(pu, vUv.yx, u_Debug_UV);
  // polars: atan2(q.x, q.y) (l.47-80)
  vec2 q = pu * 2.0 - 1.0;
  float r = length(q);
  vec2 polar = vec2(1.0 - fxPow(1.0 - r, u_PolarUVExp), (atan(q.x, q.y + 1e-20) + 3.14159) * 0.159155);
  // dues capes de MainTexture (l.81-91): n = 2·L1·L2
  vec2 s2 = mix(uTime * pv_Layer2_ScrollingSpeed, pv_Layer2_ScrollingSpeed * dyn.x, u_UseDynX_Scroll);
  vec2 s1 = mix(uTime * pv_Layer1_ScrollingSpeed, pv_Layer1_ScrollingSpeed * dyn.x, u_UseDynX_Scroll);
  float L2 = u_has_MainTexture > 0.5 ? fxSeamDX(t_MainTexture, polar, pv_Layer2_Tiling, s2).r : 1.0;
  float L1 = u_has_MainTexture > 0.5 ? fxSeamDX(t_MainTexture, polar, pv_Layer1_Tiling, s1).r : 1.0;
  float n = 2.0 * L1 * L2;
  // màscara radial: vora − centre (l.93-107)
  float rc = 1.0 - min(r, 1.0);
  float mask = min(fxPow(rc, u_MaskFadeOutExp), 1.0) - fxSS(pv_CenterMask.y, pv_CenterMask.x, rc);
  float o = min(fxPow(clamp(n, 0.0, 1.0) * mask, u_Opacity_Sharpness), 1.0);
  float fr = fxPow(1.0 - ndv, u_FresnelPower);
  o = clamp(fr * o * u_Alpha_Mult, 0.0, 1.0); // (l.113-119)
  float A = charAlpha();
  if (A - 0.001 < 0.0) discard;              // (l.178-182)
  float oa = o * A;
  if (oa - u_AlphaClip < 0.0) discard;       // (l.183-186)
  // màscara esfèrica opcional, radi = SphereMaskRadius·√3 (l.187-202)
  float R = length(vec3(u_SphereMaskRadius));
  float sm = fxPow(clamp((R - length(C - vRestPos)) / R, 0.0, 1.0), u_SphereMaskPower);
  float alpha = clamp(mix(oa, oa * sm, u_Use_SphereMask) * col4.a, 0.0, 1.0);
  // color: degradat de 3 trams sobre fr·n·|mask|^Amplitude → GradientMap · Intensity_Max (l.204-232)
  float x1 = fxPow(mask, u_Mask_Color_Amplitude) * n;
  float g = fr * x1;
  float ga = fxPow(clamp(g / u_GradientMap_Mid_Position, 0.0, 1.0), u_GradientMap_Min_Mid_Exponent);
  float gb = fxPow(clamp((g - u_GradientMap_Mid_Position) / (1.0 - u_GradientMap_Mid_Position), 0.0, 1.0), u_GradientMap_Mid_Max_Exponent);
  float x = gb * (1.0 - ga * 0.5) + ga * 0.5;
  vec3 ramp = (u_has_GradientMap > 0.5 ? fxRamp(t_GradientMap, x).rgb : vec3(x)) * u_Intensity_Max;
  vec3 col = clamp(n * col4.rgb * ramp, 0.0, 10000.0);
  gl_FragColor = vec4(col, alpha);
}`, {
  blend: 'alpha', twoSided: true, vertexChunk: REST_VS, extra: { uFxUseCompColor: 1 },
  font: 'Overlay PreskinnedUV_PolarUV_MultiLayerTexture_01 ST_FOR ps [V]; kind overlay; RasterizerState 0 → dues cares',
});

// ═════════════ O3. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_WPO_InvisibleStatus_01 ═════════════

const O_INVIS: Defs = {
  s: { UseVT: 0, FresnelPower: 1, _Use_MultColor: 0 },
  v: { WPO_Strenght: [0.01, 0, 0.01], _WorldExtents: [1, 1, 1], Color: [1, 1, 1, 0] },
  t: ['normalmap', 'basemap_RGBA', 'basemap_A'],
};

fam('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_WPO_InvisibleStatus_01', O_INVIS, CHAR_ALPHA + /* glsl */ `
void main() {
  // Fresnel amb la normal del personatge (normalmap) (ps l.29-37, 99-111)
  float fr = fxPow(1.0 - clamp(dot(fxCosN(), normalize(vViewDir)), 0.0, 1.0), u_FresnelPower);
  float A = charAlpha();
  if (A - 0.001 < 0.0) discard;                     // (l.169-173)
  // alfa = Fresnel · alfa del personatge · FadeOpacity (= alfa del component); Color.a NO hi entra (l.174-175)
  float alpha = clamp(fr * A * vColor.a, 0.0, 1.0);
  // brillantor: corba de 2 trams del Fresnel (fins a 3) (l.243-257)
  float y = min(fr * 5.0, 1.0);
  float x = clamp((fr - 0.2) * 1.25, 0.0, 1.0);
  float c = x * (3.0 - 0.5 * y) + 0.5 * y;
  vec3 col = mix(vec3(c), c * pv_Color.rgb, u_Use_MultColor);
  gl_FragColor = max(vec4(col, alpha), 0.0);
}`, {
  blend: 'alpha', twoSided: false,
  vertexChunk: SHIMMER + /* glsl */ `
varying vec3 vRestPos;
uniform vec3 pv_WPO_Strenght;
uniform vec3 pv_WorldExtents;
// vs l.38-54: ona d'alçada sempre activa (al joc en món; aquí a l'espai d'objecte)
vec3 fxPosition(vec3 p) { vRestPos = p; return p + fxShimmer(p, pv_WPO_Strenght, pv_WorldExtents.y); }`,
  font: 'Overlay Fresnel_WPO_InvisibleStatus_01 ST_FOR ps/vs [V]',
});

// ═════════════ O5. VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01 ═════════════
// (Hold Person: `..._Control_HoldPerson_01`; abans queia a la capa genèrica i el personatge sortia blanc i opac)
// ST_FOR_1_ps.asm [V]: textura a UV de pantalla centrada a l'origen de l'objecte (l.81-93), escalada per
// escala/distància a la càmera (l.94-107) i desplaçada amb el temps (l.114); erosió tex^Texture_01_Power × rampa
// d'alçada (Ramp_Map a la coordenada d'alçada local / _WorldExtents + oscil·lació, l.53-80, 116-145); contorn de
// Fresnel (l.214-221, 387-394); opacitat × alfa del personatge × Color.a × esvaïment prop de la càmera (l.296-326);
// color = GradientMap(x, x)^GradientMap_Power × Emissive_Intensity × Color.rgb (l.395-407).
// Omès [I]: paral·laxi amb la profunditat d'escena (l.108-113: al personatge mateix és ≈ −0,01 × vista), mapa de
// normals (Engine_Default_NM pla → normal del vèrtex), textura virtual (UseVT 0).
const O_TGTH: Defs = {
  s: {
    Ramp_Speed: 0.5, Ramp_UseDynamicParameterXToScroll: 0, Ramp_Amplitude: 1, _Use_DepthInsteadHeight: 0,
    HeightGradient_MultScaleLocalPosition: 1, HeightGradient_InvertGradient: 1, HeightGradient_UseTriangleWaveForGradient: 0,
    HeightGradient_UseBipolar: 0, Texture_01_ParalaxProjection: 0.05, TextureCycle_RampSpeed: 1, _Use_TextureCycle: 0,
    Texture01_Affect_Ramp: 0, Ramp_Power: 1, FadeInOutRamp_Power: 1, Ramp_UseFadeInOutRampMap: 0, Texture_01_Power: 1,
    UseVT: 0, FresnelEmissive_Power: 2, FresnelEmissive_UseFresnelToAddContour: 0, FresnelOpacity_Power: 0.1,
    FresnelOpacity_RevertFresnel: 0, FresnelOpacity_UseFresnel: 0, Opacity_Mult: 1, Switch_UseDebug: 0,
    NearCameraFadeFalloffMin: 0.75, NearCameraFadeFalloffMax: 1.5, NearCameraFadeClampMin: 0, NearCameraFadeClampMax: 1,
    UseNearcameraFade: 1, Use_MultDataBeforeGradientMapWithAlphaFromEffect: 0, GradientMap_Power: 1, Emissive_Intensity: 1,
  },
  v: {
    Ramp_OffsetMiddleGradientPosition: [0, -0.1], Texture01_Ramp_Range: [-1, 1], Texture_01_UV: [1, 1],
    Texture_01_PanningSpeed: [0, 0.3], FresnelOpacity_SmoothStep: [0, 1], UV_Offset: [0, 0], UV_Tiling_Offset: [1, 1],
    _WorldExtents: [1, 1, 1], DynamicParameter: [0, 0, 0, 0], Color: [1, 1, 1, 1],
  },
  t: ['Texture_01_Map', 'TextureCycle_Ramp', 'Ramp_Map', 'FadeInOutRamp_Map', 'basemap_RGBA', 'basemap_A', 'GradientMap_Map'],
};

fam('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01', O_TGTH, CHAR_ALPHA + /* glsl */ `
varying vec3 vOvOrigin;   // origen de l'objecte al món (cb0[3])
varying vec4 vOvClipO;    // origen de l'objecte en clip
varying vec2 vOvProj;     // projectionMatrix[0][0], [1][1]
void main() {
  vec4 dyn = fxDyn(pv_DynamicParameter);
  vec4 col4 = mix(pv_Color, vColor, uFxUseCompColor);
  // oscil·lació de la rampa: fract(t·Ramp_Speed) o Dyn.x → [−1, 1] (l.53-57)
  float rs = mix(uTime * u_Ramp_Speed, dyn.x, u_Ramp_UseDynamicParameterXToScroll);
  float osc = fract(rs) * 2.0 - 1.0;
  // coordenada d'alçada (l.58-80): local y (o z) / extensió, ona triangular opcional, bipolar opcional
  float h = mix(vRestPos.y, vRestPos.z, u_Use_DepthInsteadHeight);
  float ext = mix(pv_WorldExtents.y, pv_WorldExtents.z, u_Use_DepthInsteadHeight);
  float h0 = h / ext, hm = h * u_HeightGradient_MultScaleLocalPosition / ext;
  float tw = abs(fract(hm + 0.5) * 2.0 - 1.0);
  float twg = u_HeightGradient_InvertGradient * (1.0 - 2.0 * tw) + tw;
  float G = mix(hm, twg, u_HeightGradient_UseTriangleWaveForGradient) + osc * u_Ramp_Amplitude;
  vec2 bp = vec2(vRestPos.x / pv_WorldExtents.x + pv_Ramp_OffsetMiddleGradientPosition.x,
                 h0 * 2.0 + pv_Ramp_OffsetMiddleGradientPosition.y - 1.0);
  G = mix(G, length(bp) + osc * u_Ramp_Amplitude, u_HeightGradient_UseBipolar);
  // UV de pantalla centrada a l'origen, en amplades de pantalla, y avall (l.81-93)
  vec3 vp = (viewMatrix * vec4(vWorldPos, 1.0)).xyz;
  vec2 p = vp.xy * vOvProj / max(-vp.z, 1e-4), o = vOvClipO.xy / vOvClipO.w;
  vec2 suv = vec2((p.x - o.x) * 0.5, -(p.y - o.y) * 0.5 * vOvProj.x / vOvProj.y) + 0.5;
  // escala: (distància píxel–origen / |posició local|) / distància càmera–origen × Texture_01_UV (l.94-107)
  float s = length(vWorldPos - vOvOrigin) / max(length(vRestPos), 1e-4);
  vec2 k = max(s / max(length(cameraPosition - vOvOrigin), 1e-3), 1e-4) * pv_Texture_01_UV;
  vec2 uv = (suv - 0.5) / k + 0.5 + uTime * pv_Texture_01_PanningSpeed;
  float tx = fxS(t_Texture_01_Map, uv).r;
  // cicle de textura opcional (l.116-122)
  float cyc = u_has_TextureCycle_Ramp > 0.5 ? fxS(t_TextureCycle_Ramp, vec2(tx + fract(uTime * u_TextureCycle_RampSpeed))).r : 1.0;
  tx = mix(tx, clamp(tx * cyc, 0.0, 1.0), u_Use_TextureCycle);
  // rampa (l.123-140)
  float rc = G + u_Texture01_Affect_Ramp * mix(pv_Texture01_Ramp_Range.x, pv_Texture01_Ramp_Range.y, tx);
  float ramp = min(fxPow(u_has_Ramp_Map > 0.5 ? fxSC(t_Ramp_Map, vec2(rc, 0.0)).r : 1.0, u_Ramp_Power), 1.0);
  float fio = min(fxPow(u_has_FadeInOutRamp_Map > 0.5 ? fxSC(t_FadeInOutRamp_Map, vec2(osc, 0.0)).r : 1.0, u_FadeInOutRamp_Power), 1.0);
  ramp = mix(ramp, ramp * fio, u_Ramp_UseFadeInOutRampMap);
  float er = fxPow(tx, u_Texture_01_Power) * ramp;
  // contorn de Fresnel (l.214-221) i Fresnel d'opacitat (l.222-245)
  // normal del cos amb el mapa de normals del personatge (t7 normalmap, ps l.392-415) [V]
  float ndv = clamp(dot(fxCosN(), normalize(vViewDir)), 0.0, 1.0);
  float fe = fxPow(1.0 - ndv, u_FresnelEmissive_Power) * ramp;
  float op = u_FresnelEmissive_UseFresnelToAddContour * fe + er;
  float fo = fxPow(1.0 - ndv, u_FresnelOpacity_Power);
  fo = u_FresnelOpacity_RevertFresnel * (1.0 - 2.0 * fo) + fo;
  fo = fxSS(pv_FresnelOpacity_SmoothStep.x, pv_FresnelOpacity_SmoothStep.y, fo);
  op = mix(op, op * fo, u_FresnelOpacity_UseFresnel) * u_Opacity_Mult;
  // alfa del personatge (l.296-307), Color.a (l.308-311), esvaïment prop de la càmera (l.312-325)
  float A = charAlpha();
  if (A - 0.001 < 0.0) discard;
  op *= A * col4.a;
  float nf = clamp((length(cameraPosition - vOvOrigin) - u_NearCameraFadeFalloffMin) / (u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin), u_NearCameraFadeClampMin, u_NearCameraFadeClampMax);
  if (nf - 0.005 < 0.0) discard;
  op *= 1.0 + floor(u_UseNearcameraFade) * (nf - 1.0);
  // color: GradientMap a (x, x), x = sat(erosió + contorn) (× Color.a), ^GradientMap_Power × Emissive_Intensity × Color (l.394-407)
  float x = clamp(u_FresnelEmissive_UseFresnelToAddContour * fe + er, 0.0, 1.0);
  x = mix(x, x * col4.a, u_Use_MultDataBeforeGradientMapWithAlphaFromEffect);
  vec2 gx = (vec2(x) + pv_UV_Offset) * pv_UV_Tiling_Offset;
  vec3 gm = u_has_GradientMap_Map > 0.5 ? fxS(t_GradientMap_Map, gx).rgb : vec3(x);
  vec3 col = fxPow3(gm, u_GradientMap_Power) * u_Emissive_Intensity * col4.rgb;
  gl_FragColor = max(vec4(col, clamp(op, 0.0, 1.0)), 0.0);
}`, {
  blend: 'alpha', twoSided: false, extra: { uFxUseCompColor: 1 },
  vertexChunk: /* glsl */ `
varying vec3 vRestPos;
varying vec3 vOvOrigin;
varying vec4 vOvClipO;
varying vec2 vOvProj;
vec3 fxPosition(vec3 p) {
  vRestPos = p;
  vOvOrigin = modelMatrix[3].xyz;
  vOvClipO = projectionMatrix * viewMatrix * vec4(vOvOrigin, 1.0);
  vOvProj = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  return p;
}`,
  font: 'Overlay AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01 ST_FOR ps [V]; paral·laxi omesa: (profunditat de l\'escena − la pròpia)·Paralax·0,02 − 0,01 = −0,01 sobre el cos (l.130-139) [V]',
});
