/**
 * Famílies de materials de MALLES d'efecte de BG3 (component `Model`, i `ParticleSystem` amb `Mesh GUID`).
 * Traduït dels shaders compilats `<font>_ST_FOR_DX11.bshd` (Model) i `<font>_STI_FOR_DX11.bshd` (partícules de malla),
 * desassemblats amb `tools/divas3d/vfx_shader.py`. Informe: `D:\DIVAS\magies-out\shaders\malles.md`.
 *
 * Convencions del joc que es reprodueixen aquí (llegides als .asm, vegeu l'informe):
 *  - `_MeshVertexColor` (cb1, Model) / color d'instància (STI) = color del component o de la partícula → `vColor`.
 *    Cap d'aquests shaders llegeix el color de vèrtex de la malla tret dels que el nom diu `VC`/`VertexColor`/
 *    `VertexAlpha` (flag `VertexColorEnabled` del material font): vegeu `meshChunk` (el separa de `vColor`).
 *  - `DynamicParameter` (cb1, Model) / paràmetre dinàmic d'instància (STI) → `vDyn` (corbes `Model Appearance.Dynamic
 *    Value` / `Material Appearance.Dynamic Value`, 4 canals).
 *  - `cb13[0].x` = temps global dels shaders → `uTime`.
 *  - `FadeOpacity` (cb0[4].y al Model, cb0[0].w a l'STI) multiplica l'alfa final: aquí = 1 (el renderitzador pot
 *    posar-lo a `vColor.a`).
 *  - S'ometen: boira volumètrica (t24), llum ambient/boira de color (t25/cb6), soft depth (t30 → 1).
 */
import type * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_BLACKBODY_GLSL } from './light';
import { nrmAt, physAt } from './maps';
import { FX_SEAM_GLSL } from './sample';

/** nom GLSL d'un paràmetre: `u_<nom>` / `t_<nom>`, caràcters no vàlids → `_` i SENSE `__` (ANGLE/WebGL rebutja els
 *  identificadors amb dos guions baixos seguits: `_Use_DebugMode` → `u_Use_DebugMode`). Com que el contracte diria
 *  `u__Use_DebugMode`, la família posa ella mateixa els valors a `uniforms` amb aquests noms (vegeu `uni`). */
const uid = (prefix: 'u' | 't', n: string): string => `${prefix}_${n}`.replace(/[^A-Za-z0-9_]/g, '_').replace(/_{2,}/g, '_');

/** declaracions d'uniforms de paràmetres (u_<nom> / t_<nom>) */
function decl(p: Params): string {
  const out: string[] = [];
  for (const n of p.f ?? []) out.push(`uniform float ${uid('u', n)};`);
  for (const n of p.v2 ?? []) out.push(`uniform vec2 ${uid('u', n)};`);
  for (const n of p.v3 ?? []) out.push(`uniform vec3 ${uid('u', n)};`);
  for (const n of p.v4 ?? []) out.push(`uniform vec4 ${uid('u', n)};`);
  for (const n of p.t ?? []) out.push(`uniform sampler2D ${uid('t', n.replace(/^#/, ''))};`);
  return out.join('\n');
}

type Params = { f?: string[]; v2?: string[]; v3?: string[]; v4?: string[]; t?: string[] };

/** valors dels paràmetres del material concret com a uniforms amb els noms de `uid` (els que falten: 0 / textura null) */
function uni(inp: FxMatInput, p: Params): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const n of p.f ?? []) u[uid('u', n)] = { value: inp.scalars[n] ?? 0 };
  const vec = (n: string, k: number) => {
    const v = inp.vectors[n] ?? [];
    u[uid('u', n)] = { value: Array.from({ length: k }, (_, i) => v[i] ?? 0) };
  };
  for (const n of p.v2 ?? []) vec(n, 2);
  for (const n of p.v3 ?? []) vec(n, 3);
  for (const n of p.v4 ?? []) vec(n, 4);
  // '#<n>' = textura sense ParameterName al registre tN (clau `t<n>` del contracte, uniform `t_<n>`)
  // textura absent: no es posa (el renderitzador hi posa la blanca en trobar t_<nom> al shader)
  for (const n of p.t ?? []) {
    const t = inp.textures[n.startsWith('#') ? 't' + n.slice(1) : n];
    if (t) u[uid('t', n.replace(/^#/, ''))] = { value: t };
  }
  return u;
}

/**
 * Color de vèrtex de la malla. El VERTEX comú (bg3fx/material.ts) fa `vColor = iColor * color` amb FX_MESH, però
 * aquests shaders del joc NO multipliquen el color del component pel de vèrtex (signatura d'entrada del VS sense
 * COLOR, [V]); els que el fan servir (VC/VertexColor/VertexAlpha) el tracten a part. Malles com
 * VFX_Static_Curve_Trail_Spell_012 i Dome_Ogive porten COLOR_0 amb RGB 0..1, que enfosquiria el Slash.
 * Solució dins la família: cada vertexChunk es reescriu perquè `fxPosition` copiï `color` al varying propi
 * `vMeshColor` i, després, `#define color vec4(1.0)` → el `vColor = iColor * color` de main() queda = iColor.
 */
function meshChunk(chunk?: string): string {
  const body = chunk ?? 'vec3 fxPosition(vec3 p){ return p; }\n';
  return `#ifdef FX_MESH
varying vec4 vMeshColor;
#endif
#define fxPosition fxPositionFam
${body}
#undef fxPosition
vec3 fxPosition(vec3 p){
#ifdef FX_MESH
  vMeshColor = color;
#endif
  return fxPositionFam(p);
}
#ifdef FX_MESH
#define color vec4(1.0)
#endif
`;
}

/** registerFamily amb el tractament del color de vèrtex de malla (meshChunk) */
function reg(name: string, f: (inp: FxMatInput) => FxMatSpec): void {
  registerFamily(name, (inp: FxMatInput): FxMatSpec => {
    const s = f(inp);
    // El renderitzador declara els uniforms a partir de les dades del material i dels t_/u_ que troba al FRAGMENT
    // shader (no al vertexChunk). Els que només fa servir el VS s'anomenen en un comentari del FS perquè també es
    // declarin (textures → sampler2D, escalars → float). Els vectors només-VS han de venir a les dades del material.
    const inFs = new Set(s.fragmentShader.match(/\b[tu]_\w+/g) ?? []);
    const vsOnly = [...new Set(s.vertexChunk?.match(/\b[tu]_\w+/g) ?? [])].filter(n => !inFs.has(n) &&
      (n.startsWith('t_') || typeof s.uniforms?.[n]?.value === 'number'));
    const fragmentShader = vsOnly.length ? `// uniforms del VS: ${vsOnly.join(' ')}\n${s.fragmentShader}` : s.fragmentShader;
    return { ...s, fragmentShader, vertexChunk: meshChunk(s.vertexChunk) };
  });
}

const VARYINGS = /* glsl */ `
varying vec2  vUv;
varying vec2  vUv1;
varying vec4  vColor;
varying float vFrame;
varying float vLife;
varying vec4  vDyn;
varying vec3  vWorldPos;
varying vec3  vNormal;
varying vec3  vViewDir;
varying float vRandom;
// Color de vèrtex de la MALLA tot sol (COLOR_0 del GLB), separat del color del component: l'escriu meshChunk.
#ifdef FX_MESH
varying vec4 vMeshColor;
#define MESH_COLOR vMeshColor
#else
#define MESH_COLOR vec4(1.0)
#endif
`;

/** funcions comunes: equivalents exactes de les seqüències d'instruccions del joc */
const LIB = /* glsl */ `${FX_SEAM_GLSL}
float fxSat(float x){ return clamp(x, 0.0, 1.0); }
vec3  fxSat3(vec3 x){ return clamp(x, 0.0, 1.0); }
float fxInv(float d){ return 1.0 / (abs(d) < 1e-6 ? (d < 0.0 ? -1e-6 : 1e-6) : d); }
// add r,-a,b / div 1/r / mul_sat  (rampa lineal)
float fxLs(float a, float b, float x){ return fxSat((x - a) * fxInv(b - a)); }
vec3  fxLs3(float a, float b, vec3 x){ return fxSat3((x - a) * fxInv(b - a)); }
// ... + mad t,-2,3 / mul t,t / mul  (smoothstep de HLSL)
float fxSs(float a, float b, float x){ float t = fxLs(a, b, x); return t * t * (3.0 - 2.0 * t); }
vec3  fxSs3(float a, float b, vec3 x){ vec3 t = fxLs3(a, b, x); return t * t * (3.0 - 2.0 * t); }
// max |x|,1e-4 / log / mul / exp  (potència del joc)
float fxPw(float x, float p){ return exp2(log2(max(abs(x), 1e-4)) * p); }
vec3  fxPw3(vec3 x, float p){ return exp2(log2(max(abs(x), vec3(1e-4))) * p); }
// max x,1e-4 (sense abs) / log / mul / exp
float fxPwP(float x, float p){ return exp2(log2(max(x, 1e-4)) * p); }
vec3  fxPwP3(vec3 x, float p){ return exp2(log2(max(x, vec3(1e-4))) * p); }
// ge / frc |x| / movc  (part fraccionària amb signe, com fmod)
float fxSFrac(float x){ float f = fract(abs(x)); return x >= -x ? f : -f; }
float fxLum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// add 0.5 / frc / mad 2,-1 / abs  (1 al centre de l'UV, 0 a les vores)
vec2  fxEdge(vec2 uv){ return abs(fract(uv + 0.5) * 2.0 - 1.0); }
// mostreig amb el sampler de clamp del joc (s14), LOD 0
vec4  fxClampLod(sampler2D s, vec2 uv){ vec2 h = 0.5 / vec2(textureSize(s, 0)); return texture2DLodEXT(s, clamp(uv, h, 1.0 - h), 0.0); }
`;

/**
 * Funcions per als vertexChunk (el VS no porta LIB). El renderitzador (bg3fx/material.ts, VERTEX) crida
 * `fxPosition(position)` al COMENÇAMENT de main(), abans d'escriure cap varying: per això els chunks llegeixen els
 * atributs (uv, uv1, iDyn, iPos, iQuat, iScale) i no vUv1/vDyn. Transformació d'una instància de malla (mode 1):
 * món = iPos.xyz + qrot(iQuat, rotZ(iPos.w) · (p · iScale.xyz)); no hi ha modelMatrix útil.
 */
const VS_LIB = /* glsl */ `
#ifdef FX_MESH
#define FX_UV1 uv1
#else
#define FX_UV1 uv
#endif
float fxPwV(float x, float p){ return exp2(log2(max(abs(x), 1e-4)) * p); }
vec3 fxQr(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/** direcció/desplaçament en món → espai d'objecte de la instància (inversa de rotació, rotZ i escala) */
vec3 fxW2O(vec3 w){
  vec3 l = fxQr(vec4(-iQuat.xyz, iQuat.w), w);
  float c = cos(iPos.w), s = sin(iPos.w);
  l = vec3(l.x * c + l.y * s, -l.x * s + l.y * c, l.z);
  return l / max(abs(iScale.xyz), vec3(1e-6));
}
/** direcció d'objecte → món (sense escala) */
vec3 fxO2W(vec3 n){
  float c = cos(iPos.w), s = sin(iPos.w);
  return fxQr(iQuat, vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z));
}
`;

function frag(params: string, body: string): string {
  return `${VARYINGS}\n${params}\n${LIB}\nvoid main(){\n${body}\n}\n`;
}

const FONT = (n: string, pass = 'ST_FOR', extra = '') =>
  `${n}_${pass}_DX11.bshd (+STI_FOR) [V] — informe magies-out/shaders/malles.md${extra ? ' · ' + extra : ''}`;

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1. VFX_Model_AlphaBlend_Unlit_FX_TwoSided_Panning_UVDistortion_Mask_ScrollingMask_Slash_01  (60 usos)
//    FOR_1_ps.asm llegit sencer. Color = color del component (no de la textura, per defecte); la textura i la
//    màscara que es desplaça només fan l'alfa.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const SLASH = 'VFX_Model_AlphaBlend_Unlit_FX_TwoSided_Panning_UVDistortion_Mask_ScrollingMask_Slash_01';
const SLASH_P = {
  f: ['_Switch_SeparateEdgeYSize', 'Layer1_Use_DynParameter_Y', 'Mask_GPU_Time_Speed', 'Mask_Use_GPU_Time',
    'Distortion_Use_Ramp', 'Dist_DynParameter_Y_Intensity', 'Dist_Use_DynParameter_Y', 'Invert_Distortion',
    'Invert_Dist_SelfMasking', 'Distortion_SelfMasking', 'Distortion_Intensity', '_Dist_use_Dyp_W', 'Layers_Use_RGB',
    'Invert_Layer_1', 'Layer2_DynParameter_Y_Intensity', 'Layer2_Use_DynParameter_Y', 'Invert_Layer_2',
    'Layer_2_Opacity', 'Layer_2_Blend_MULT_or_ADD', '_Use_Layer_2', 'Layers_Power', 'Layers_Power_Use_DynParameter_Z',
    'Layers_Use_Smoothstep', 'Mask_Use_Distortion', 'Mask_UV_Bound', 'Mask_Sharpness', 'Fresnel_Power',
    'Fresnel_Enable', 'Opacity_Multi', '_Use_DebugMode', 'Alpha_Clip', 'Multiplied_Color_w_Alpha_Contrast',
    'Multiply_Color_With_Alpha', 'MaskUV_Power_PreGradient', 'MaskUV_UseGradientMap'],
  v2: ['EdgeMask_Size', 'EdgeMask_on_XY', 'EdgeMaskY_Size', 'Layer1_UV', 'Layer1_Pan_Speed', 'Layer1_Scroll_From_To',
    'Layer1_Scroll_Axis_XY', 'Mask_StartOffset', 'Mask_Scroll_From_To', 'Mask_Scroll_Axis_XY', 'Mask_UV',
    'Mask_UV_ScalePivot', 'DistortionMap_UV', 'DistortionMap_Pan', 'Layer_2_UV', 'Layer_2_UV_Offsets',
    'Layer_2_Pan_Speed', 'Layers_SmoothStep', 'Fresnel_SmoothStep'],
  t: ['_Distortion_Ramp', '_DistortionMap', '_Layer_1_Map', '_Mask_Map', 'MaskUV_GradientMap'],
};

/** part comuna de les Slash: UV de capa 1, màscara que es desplaça, distorsió, capes 1+2. Deixa:
 *  scrollOff, muv (UV de màscara sense distorsió), dOff (desplaçament de distorsió), L (capes, vec3). */
const SLASH_LAYERS = /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;                                   // cb13[0].x
  // ── capa 1: panning per temps o desplaçament pel paràmetre dinàmic Y ──
  vec2 pan1 = uv * u_Layer1_UV + T * u_Layer1_Pan_Speed;
  vec2 scrollOff = mix(u_Layer1_Scroll_From_To.x, u_Layer1_Scroll_From_To.y, vDyn.y) * u_Layer1_Scroll_Axis_XY;
  vec2 uvL1 = mix(pan1, u_Layer1_UV * uv + scrollOff, u_Layer1_Use_DynParameter_Y);
  // ── UV de la màscara: escala al voltant del pivot + desplaçament (dinàmic X o temps) ──
  vec2 piv = clamp(u_Mask_UV_ScalePivot, 0.0, 1.0);
  vec2 muv = uv / u_Mask_UV + piv - piv / u_Mask_UV;
  muv += MASK_T * u_Mask_Scroll_Axis_XY;
  muv += u_Mask_StartOffset;
  // ── distorsió ──
  float ramp = mix(1.0, fxClampLod(t_Distortion_Ramp, vec2(fxSFrac(muv.y), 0.0)).r, u_Distortion_Use_Ramp);
  vec2 dpan = mix(T * u_DistortionMap_Pan, u_Dist_DynParameter_Y_Intensity * scrollOff, u_Dist_Use_DynParameter_Y);
  float d = texture2D(t_DistortionMap, uv * u_DistortionMap_UV + dpan).r;
  float dA = mix(d, 1.0 - d, u_Invert_Distortion) * 2.0 - 1.0;
  float dB = mix(d, 1.0 - d, u_Invert_Dist_SelfMasking);
  float dv = dA * mix(1.0, dB, u_Distortion_SelfMasking) * ramp;
  float dOff = dv * (u_Distortion_Intensity * mix(1.0, vDyn.w, u_Dist_use_Dyp_W));
  // ── capes (les dues de la mateixa textura _Layer_1_Map) ──
  vec3 L1 = texture2D(t_Layer_1_Map, uvL1 + dOff).rgb;
  L1 = mix(L1.rrr, L1, u_Layers_Use_RGB);
  L1 = mix(L1, 1.0 - L1, u_Invert_Layer_1);
  vec2 b2 = u_Layer_2_UV * uv + u_Layer_2_UV_Offsets;
  vec2 uvL2 = mix(b2 + T * u_Layer_2_Pan_Speed, b2 + u_Layer2_DynParameter_Y_Intensity * scrollOff, u_Layer2_Use_DynParameter_Y) + dOff;
  vec3 L2 = texture2D(t_Layer_1_Map, uvL2).rgb;
  L2 = mix(L2.rrr, L2, u_Layers_Use_RGB);
  L2 = mix(L2, 1.0 - L2, u_Invert_Layer_2);
  vec3 lMul = 2.0 * L1 * ((L2 - 0.5) * u_Layer_2_Opacity + 0.5);
  vec3 lAdd = L1 + u_Layer_2_Opacity * L2;
  vec3 L = mix(L1, mix(lMul, lAdd, u_Layer_2_Blend_MULT_or_ADD), u_Use_Layer_2);
  // ── contrast: potència (o paràmetre dinàmic Z) o smoothstep ──
  float lp = mix(u_Layers_Power, vDyn.z, u_Layers_Power_Use_DynParameter_Z);
  L = fxSat3(mix(fxPw3(L, lp), fxSs3(u_Layers_SmoothStep.x, u_Layers_SmoothStep.y, L), u_Layers_Use_Smoothstep));
  // ── màscara (es retalla fora de 0..1 de l'UV de màscara) ──
  float m = texture2D(t_Mask_Map, muv + u_Mask_Use_Distortion * dOff).r;
  float lo = sqrt(float(muv.x <= 0.0) + float(muv.y <= 0.0));
  float hi = sqrt(float(muv.x >= 1.0) + float(muv.y >= 1.0));
  m *= 1.0 - (u_Mask_UV_Bound * hi + lo);
  m = fxPw(m, MASK_SHARP);
  L *= m;
  vec3 dbg = vec3(min(float(muv.x >= 1.0) + float(muv.y >= 1.0), 1.0),
                  (muv.x >= 1.0 ? 0.0 : float(muv.x >= 0.0)) * (muv.y >= 1.0 ? 0.0 : float(muv.y >= 0.0)) * fxSat(muv.y),
                  min(float(muv.x <= 0.0) + float(muv.y <= 0.0), 1.0));
`;

reg(SLASH, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, SLASH_P),
  fragmentShader: frag(decl(SLASH_P), /* glsl */ `
#define MASK_SHARP u_Mask_Sharpness
#define MASK_T mix(u_Mask_Scroll_From_To.x, u_Mask_Scroll_From_To.y, mix(vDyn.x, fract(uTime * u_Mask_GPU_Time_Speed), u_Mask_Use_GPU_Time))
${SLASH_LAYERS}
  // ── vores (EdgeMask) ──
  vec2 e = fxEdge(uv);
  float ex = mix(1.0, fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.x), u_EdgeMask_on_XY.x);
  float eyA = fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.y);
  float eyB = fxSs(u_EdgeMaskY_Size.x, u_EdgeMaskY_Size.y, e.y);
  float ey = mix(1.0, mix(eyA, eyB, u_Switch_SeparateEdgeYSize), u_EdgeMask_on_XY.y);
  float edge = fxSat(ey * ex);
  // ── Fresnel opcional ──
  float ndv = dot(normalize(vNormal), vViewDir);
  float fr = fxPwP(fxSs(u_Fresnel_SmoothStep.x, u_Fresnel_SmoothStep.y, min(abs(ndv), 1.0)), u_Fresnel_Power);
  L = fxSat3(mix(L, L * fr, u_Fresnel_Enable));
  // ── opacitat ──
  vec3 A = fxSat3(edge * L * vColor.a * u_Opacity_Multi);
  A = mix(A, 1.0 - A, u_Use_DebugMode);
  if (any(lessThan(A, vec3(u_Alpha_Clip)))) discard;
  float alpha = A.x;                                  // × soft depth (=1) × FadeOpacity (=1)
  // ── color: el del component; opcionalment × capes^contrast ──
  vec3 Lc = fxPwP3(L, u_Multiplied_Color_w_Alpha_Contrast);
  vec3 c0 = mix(vColor.rgb, Lc, u_Layers_Use_RGB);
  vec3 col = mix(c0, vColor.rgb * Lc, u_Multiply_Color_With_Alpha);
  col = mix(col, dbg, u_Use_DebugMode);
  float lum = fxLum(fxPw3(col, u_MaskUV_Power_PreGradient));
  col = mix(col, fxClampLod(t_MaskUV_GradientMap, vec2(lum, 0.0)).rgb, u_MaskUV_UseGradientMap);
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(SLASH, 'ST_FOR', 'BlendStateID 0, RasterizerStateID 1 (una cara [I]), DepthStateID 6 (sense escriure profunditat [I])'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1b. …_ScrollingMask_GradientMap_Slash_01 (14 usos): mateixes capes; color per rampa (GradientMap_Map) indexada per
//     la luminància de les capes; Fresnel simple; esvaïment prop de càmera.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const SLASH_GM = 'VFX_Model_AlphaBlend_Unlit_FX_TwoSided_Panning_UVDistortion_Mask_ScrollingMask_GradientMap_Slash_01';
const SLASH_GM_P = {
  f: ['Layer1_Use_DynParameter_Y', 'Mask_GPU_Time_Speed', 'Mask_GPU_Time_R_Offset', 'Mask_Use_GPU_Time',
    'Distortion_Use_Ramp', 'Dist_DynParameter_Y_Intensity', 'Dist_Use_DynParameter_Y', 'Invert_Distortion',
    'Invert_Dist_SelfMasking', 'Distortion_SelfMasking', 'Distortion_Intensity', '_Dist_use_Dyp_W', 'Layers_Use_RGB',
    'Invert_Layer_1', 'Layer2_DynParameter_Y_Intensity', 'Layer2_Use_DynParameter_Y', 'Invert_Layer_2',
    'Layer_2_Opacity', 'Layer_2_Blend_MULT_or_ADD', '_Use_Layer_2', 'Layers_Power', 'Layers_Power_Use_DynParameter_Z',
    'Layers_Use_Smoothstep', 'Mask_Use_Distortion', 'Mask_UV_Bound', 'Mask_Sharpness', 'FresnelPower',
    '_Use_FresnelReversed', '_Use_Fresnel', 'Opacity_Multi', 'NearCameraFade_Min', 'NearCameraFade_Max',
    '_Use_NearCameraFade', '_Use_DebugMode', 'Alpha_Clip', 'Contrast_Before_GradientMap', '_Use_GMOrRGBFromLayer',
    'Emissive_Mult'],
  v2: ['EdgeMask_Size', 'EdgeMask_on_XY', 'Layer1_UV', 'Layer1_Pan_Speed', 'Layer1_Scroll_From_To',
    'Layer1_Scroll_Axis_XY', 'Mask_StartOffset', 'Mask_Scroll_From_To', 'Mask_Scroll_Axis_XY', 'Mask_UV',
    'Mask_UV_ScalePivot', 'DistortionMap_UV', 'DistortionMap_Pan', 'Layer_2_UV', 'Layer_2_UV_Offsets',
    'Layer_2_Pan_Speed', 'Layers_SmoothStep'],
  t: ['_Distortion_Ramp', '_DistortionMap', '_Layer_1_Map', '_Mask_Map', 'GradientMap_Map'],
};

/** cua comuna «GradientMap» (Slash_GM i VAT_Mesh): edge, Fresnel, esvaïment de càmera, alfa i color per rampa */
reg(SLASH_GM, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, SLASH_GM_P),
  fragmentShader: frag(decl(SLASH_GM_P), /* glsl */ `
#define MASK_SHARP u_Mask_Sharpness
#define MASK_T mix(u_Mask_Scroll_From_To.x, u_Mask_Scroll_From_To.y, mix(vDyn.x, fract((vColor.r + u_Mask_GPU_Time_Speed) * u_Mask_GPU_Time_R_Offset + uTime * u_Mask_GPU_Time_Speed), u_Mask_Use_GPU_Time))
${SLASH_LAYERS}
  L = min(L, 1.0);
  vec2 e = fxEdge(uv);
  vec2 es = mix(vec2(1.0), vec2(fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.x), fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.y)), u_EdgeMask_on_XY);
  float edge = fxSat(es.x * es.y);
  vec3 EL = edge * L;
  vec3 A = EL * vColor.a;
  float ndv = fxSat(dot(normalize(vNormal), vViewDir));
  float fr = fxPwP(1.0 - ndv, u_FresnelPower);
  fr = mix(fr, 1.0 - fr, u_Use_FresnelReversed);
  A = mix(A, A * fr, u_Use_Fresnel);
  A *= u_Opacity_Multi;                               // × soft depth (material.ts softDistance, amb _Use_DepthDifferenceBlend)
  float nf = fxSat((length(vWorldPos - cameraPosition) - u_NearCameraFade_Min) * fxInv(u_NearCameraFade_Max - u_NearCameraFade_Min));
  nf = mix(1.0, nf, floor(u_Use_NearCameraFade));
  A = mix(A * nf, 1.0 - A * nf, u_Use_DebugMode);
  if (any(lessThan(A, vec3(u_Alpha_Clip)))) discard;
  float alpha = A.x;                                  // × FadeOpacity (=1)
  float lum = fxLum(fxPwP3(EL, u_Contrast_Before_GradientMap));
  vec3 g = fxClampLod(t_GradientMap_Map, vec2(lum, 0.0)).rgb;
  vec3 col = mix(g, EL, u_Use_GMOrRGBFromLayer);
  col *= mix(vColor.rgb, vec3(1.0), u_Mask_GPU_Time_R_Offset);
  col *= u_Emissive_Mult;
  col = mix(col, dbg, u_Use_DebugMode);
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(SLASH_GM, 'ST_FOR', 'BlendStateID 0, RasterizerStateID 1, DepthStateID 6'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 2. VFX_Model_AlphaBlend_Unlit_Emissive_WPO_VAT_Mesh_01  (46 usos)
//    VS: posició = repòs + desplaçament llegit de PosTex (textura `_P`, R10G10B10A2) a l'UV1, dos fotogrames
//    barrejats; escala (Max−Min)/100 + Min/100, en espai d'objecte. PS: plantilla GradientMap.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const VAT_MESH = 'VFX_Model_AlphaBlend_Unlit_Emissive_WPO_VAT_Mesh_01';

/** VAT de malla (Houdini «soft body»), FOR_0_vs.asm línies 24-78. Llegeix l'atribut uv1 i iDyn (no els varyings). */
const VAT_VS = VS_LIB + /* glsl */ `
#ifndef VAT_TOFS
#define VAT_TOFS 0.0
#endif
uniform sampler2D t_PosTex;
uniform vec2  u_4_ActivePixels_XY;
uniform vec2  u_5_PaddeSize_XY;
uniform vec2  u_3_Position_Max_Min;
uniform float u_GPU_Time_Playback_Speed;
uniform float u_GPU_Time_Playback_Reverse;
uniform float u_2_Frame_rate;
uniform float u_1_Frames_Range;
uniform float u_Dynamic_or_GPUTime;
uniform float u_Disable_Frame_Blending;
vec3 fxVatOffset(vec2 uv1, float dynX){
  vec2 r = u_4_ActivePixels_XY / u_5_PaddeSize_XY;           // part útil de la textura
  vec2 tc = r * uv1;
  float t = uTime * u_GPU_Time_Playback_Speed + VAT_TOFS;
  t = mix(t, 1.0 - t, u_GPU_Time_Playback_Reverse);          // per defecte Reverse = 1 → 1 − t
  float ph = fract(t * (u_2_Frame_rate / u_1_Frames_Range));
  ph = fract(mix(dynX, ph, u_Dynamic_or_GPUTime));            // 0 → fase = paràmetre dinàmic X
  float N = u_1_Frames_Range;
  float f = ph * N;
  float vA = (ceil(f) / N + 1.0 / N) * r.y + tc.y;            // round_pi = ceil (tal com fa el joc)
  float vB = vA + r.y / N;
  vec3 A = texture2D(t_PosTex, vec2(tc.x, vA)).xyz;           // _PointWrapSampler: NEAREST + REPEAT, LOD 0
  vec3 B = texture2D(t_PosTex, vec2(tc.x, vB)).xyz;
  vec3 o = mix(A, B, fract(f) * (1.0 - u_Disable_Frame_Blending));
  vec2 mm = u_3_Position_Max_Min * 0.01;                      // cm → m
  return o * (mm.x - mm.y) + mm.y;
}
vec3 fxPosition(vec3 p){ return p + fxVatOffset(FX_UV1, iDyn.x); }
`;

const VAT_VS_P = {
  f: ['GPU_Time_Playback_Speed', 'GPU_Time_Playback_Reverse', '2_Frame_rate', '1_Frames_Range', 'Dynamic_or_GPUTime',
    'Disable_Frame_Blending'],
  v2: ['4_ActivePixels_XY', '5_PaddeSize_XY', '3_Position_Max_Min'],
  t: ['PosTex'],
};

const VAT_MESH_P = {
  f: ['Layer1_Use_DynParameter_Y', 'Mask_GPU_Time_Speed', 'Mask_GPU_Time_R_Offset',
    'Mask_Use_GPU_Time', 'Distortion_Use_Ramp', 'Dist_DynParameter_Y_Intensity', 'Dist_Use_DynParameter_Y',
    'Invert_Distortion', 'Invert_Dist_SelfMasking', 'Distortion_SelfMasking', 'Distortion_Intensity',
    '_Dist_use_Dyp_W', 'Layers_Use_RGB', 'Invert_Layer_1', 'Layers_Sharpness', 'Mask_Use_Distortion', 'Mask_UV_Bound',
    'Mask_Sharpness', 'Opacity_Multi', '_Use_DebugMode', 'Alpha_Clip', 'FresnelPower', 'Switch_InvertFresnel',
    'Switch_EnableCameraFresnel', 'Switch_EnableFresnel', 'NearCameraFadeFalloffMin', 'NearCameraFadeFalloffMax',
    'UseNearCameraFade', 'Contrast_Before_GradientMap', 'EmissiveMult_Before_GradientMap',
    '_Use_ColorInsteadGradientMap', 'Emissive_Mult'],
  v2: ['EdgeMask_Size', 'EdgeMask_on_XY', 'Layer1_UV', 'Layer1_Pan_Speed', 'Layer1_Scroll_From_To',
    'Layer1_Scroll_Axis_XY', 'Mask_StartOffset', 'Mask_Scroll_From_To', 'Mask_Scroll_Axis_XY', 'Mask_UV',
    'Mask_UV_ScalePivot', 'DistortionMap_UV', 'DistortionMap_Pan', 'Power_FromTo'],
  v3: ['ColorInsteadGradientMap'],
  t: ['_Distortion_Ramp', '_DistortionMap', '_Layer_1_Map', '_Mask_Map', 'GradientMap_Map'],
};

/** PS de VAT_Mesh / VAT_Particles (FOR_1_ps.asm): una capa, màscara, potència dinàmica W, Fresnel, rampa */
const VAT_MESH_PS = /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  vec2 e = fxEdge(uv);
  vec2 es = mix(vec2(1.0), vec2(fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.x), fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.y)), u_EdgeMask_on_XY);
  float edge = fxSat(es.y * es.x);
  vec2 pan1 = uv * u_Layer1_UV + T * u_Layer1_Pan_Speed;
  vec2 scrollOff = mix(u_Layer1_Scroll_From_To.x, u_Layer1_Scroll_From_To.y, vDyn.z) * u_Layer1_Scroll_Axis_XY;  // Z (no Y)
  vec2 uvL1 = mix(pan1, u_Layer1_UV * uv + scrollOff, u_Layer1_Use_DynParameter_Y);
  float mt = fract((vColor.r + u_Mask_GPU_Time_Speed) * u_Mask_GPU_Time_R_Offset + T * u_Mask_GPU_Time_Speed);
  mt = mix(vDyn.y, mt, u_Mask_Use_GPU_Time);
  mt = mix(u_Mask_Scroll_From_To.x, u_Mask_Scroll_From_To.y, mt);
  vec2 piv = clamp(u_Mask_UV_ScalePivot, 0.0, 1.0);
  vec2 muv = uv / u_Mask_UV + piv - piv / u_Mask_UV + mt * u_Mask_Scroll_Axis_XY + u_Mask_StartOffset;
  float ramp = mix(1.0, fxClampLod(t_Distortion_Ramp, vec2(fxSFrac(muv.y), 0.0)).r, u_Distortion_Use_Ramp);
  vec2 dpan = mix(T * u_DistortionMap_Pan, u_Dist_DynParameter_Y_Intensity * scrollOff, u_Dist_Use_DynParameter_Y);
  float d = texture2D(t_DistortionMap, uv * u_DistortionMap_UV + dpan).r;
  float dA = mix(d, 1.0 - d, u_Invert_Distortion) * 2.0 - 1.0;
  float dB = mix(d, 1.0 - d, u_Invert_Dist_SelfMasking);
  float dv = dA * mix(1.0, dB, u_Distortion_SelfMasking) * ramp;
  float dOff = dv * (u_Distortion_Intensity * mix(1.0, vDyn.w, u_Dist_use_Dyp_W));
  vec3 L = texture2D(t_Layer_1_Map, uvL1 + dOff).rgb;
  L = mix(L.rrr, L, u_Layers_Use_RGB);
  L = mix(L, 1.0 - L, u_Invert_Layer_1);
  L = min(fxPw3(L, u_Layers_Sharpness), 1.0);
  float m = texture2D(t_Mask_Map, muv + u_Mask_Use_Distortion * dOff).r;
  float lo = sqrt(float(muv.x <= 0.0) + float(muv.y <= 0.0));
  float hi = sqrt(float(muv.x >= 1.0) + float(muv.y >= 1.0));
  m *= 1.0 - (u_Mask_UV_Bound * hi + lo);
  L *= fxPw(m, u_Mask_Sharpness);
  L = min(fxPwP3(L, mix(u_Power_FromTo.x, u_Power_FromTo.y, vDyn.w)), 1.0);
  L *= edge;
  vec3 A = L * vColor.a;
  A = mix(A * u_Opacity_Multi, 1.0 - A * u_Opacity_Multi, u_Use_DebugMode);
  if (any(lessThan(A, vec3(u_Alpha_Clip)))) discard;
  // Fresnel
  float ndv = dot(normalize(vNormal), vViewDir);
  float fA = 1.0 - min(fxPwP(1.0 - fxSat(ndv), u_FresnelPower), 1.0);
  float nd = min(abs(ndv), 1.0);
  float fB = fxPw(mix(nd, 1.0 - nd, u_Switch_InvertFresnel), u_FresnelPower);
  float fr = mix(1.0, mix(fA, fB, u_Switch_EnableCameraFresnel), u_Switch_EnableFresnel);
  // esvaïment prop de càmera
  float nf = fxSat((length(vWorldPos - cameraPosition) - u_NearCameraFadeFalloffMin) * fxInv(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin));
  nf = mix(1.0, nf, floor(u_UseNearCameraFade));
  float alpha = A.x * fr * nf;                        // × soft depth (=1) × FadeOpacity (=1)
  vec3 c = fxPwP3(L, u_Contrast_Before_GradientMap) * fr * nf * u_EmissiveMult_Before_GradientMap;
  vec3 g = fxClampLod(t_GradientMap_Map, vec2(fxLum(c), 0.0)).rgb;
  vec3 col = mix(g, u_ColorInsteadGradientMap * c, u_Use_ColorInsteadGradientMap);
  col *= mix(vColor.rgb, vec3(1.0), u_Mask_GPU_Time_R_Offset);
  col *= u_Emissive_Mult;
  vec3 dbg = vec3(min(float(muv.x >= 1.0) + float(muv.y >= 1.0), 1.0),
                  (muv.x >= 1.0 ? 0.0 : float(muv.x >= 0.0)) * (muv.y >= 1.0 ? 0.0 : float(muv.y >= 0.0)) * fxSat(muv.y),
                  min(float(muv.x <= 0.0) + float(muv.y <= 0.0), 1.0));
  col = mix(col, dbg, u_Use_DebugMode);
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`;

reg(VAT_MESH, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, { ...VAT_MESH_P, f: [...VAT_MESH_P.f, ...VAT_VS_P.f], v2: [...VAT_MESH_P.v2, ...VAT_VS_P.v2], t: [...VAT_MESH_P.t, ...VAT_VS_P.t] }),
  fragmentShader: frag(decl(VAT_MESH_P), VAT_MESH_PS),
  vertexChunk: VAT_VS,
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(VAT_MESH, 'ST_FOR', 'VS FOR_0_vs.asm 24-78 [V]; BlendStateID 0, RasterizerStateID 0 (dues cares [I]), DepthStateID 6'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1c. …_Refraction_FX_…_ScrollingMask_Slash_01 (2 usos). Igual que la Slash però el joc pinta opac (BlendStateID 7):
//     rgb = mix(escena distorsionada per RefractionNormalMap × capes × Refraction_Intensity, color, alfa) [V]. Fora de la
//     passada HDR (sense escena), com a AlphaBlend.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const SLASH_RF = 'VFX_Model_AlphaBlend_Unlit_Refraction_FX_TwoSided_Panning_UVDistortion_Mask_ScrollingMask_Slash_01';
const SLASH_RF_P = { f: ['Layer1_Use_DynParameter_Y', 'Distortion_Intensity', '_Dist_use_Dyp_W', 'Mask_GPU_Time_Speed', 'Mask_Use_GPU_Time', 'Distortion_Use_Ramp', 'Dist_DynParameter_Y_Intensity', 'Dist_Use_DynParameter_Y', 'Invert_Distortion', 'Invert_Dist_SelfMasking', 'Distortion_SelfMasking', 'Layers_Use_RGB', 'Invert_Layer_1', 'Layer2_DynParameter_Y_Intensity', 'Layer2_Use_DynParameter_Y', 'Invert_Layer_2', 'Layer_2_Opacity', 'Layer_2_Blend_MULT_or_ADD', '_Use_Layer_2', 'Layers_Power', 'Layers_Power_Use_DynParameter_Z', 'Layers_Use_Smoothstep', 'Mask_Use_Distortion', 'Mask_UV_Bound', 'Mask_Power_Use_DynParameter_Z', 'Opacity_Multi', '_Use_DebugMode', 'Alpha_Clip', 'Multiplied_Color_w_Alpha_Contrast', 'Multiply_Color_With_Alpha', 'Refraction_Intensity'],
  v2: ['EdgeMask_Size', 'EdgeMask_on_XY', 'Layer1_UV', 'Layer1_Pan_Speed', 'Layer1_Scroll_From_To', 'Layer1_Scroll_Axis_XY', 'Mask_StartOffset', 'Mask_Scroll_From_To', 'Mask_Scroll_Axis_XY', 'Mask_UV', 'Mask_UV_ScalePivot', 'DistortionMap_UV', 'DistortionMap_Pan', 'Layer_2_UV', 'Layer_2_UV_Offsets', 'Layer_2_Pan_Speed', 'Layers_SmoothStep'],
  t: ['_Distortion_Ramp', '_DistortionMap', '_Layer_1_Map', '_Mask_Map', 'RefractionNormalMap'] };
reg(SLASH_RF, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, SLASH_RF_P),
  fragmentShader: frag(decl(SLASH_RF_P), /* glsl */ `
#define MASK_SHARP mix(u_Layers_Power, vDyn.z, u_Mask_Power_Use_DynParameter_Z)
#define MASK_T mix(u_Mask_Scroll_From_To.x, u_Mask_Scroll_From_To.y, mix(vDyn.x, fract(uTime * u_Mask_GPU_Time_Speed), u_Mask_Use_GPU_Time))
${SLASH_LAYERS}
  L = min(L, 1.0);
  vec2 e = fxEdge(uv);
  vec2 es = mix(vec2(1.0), vec2(fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.x), fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.y)), u_EdgeMask_on_XY);
  float edge = fxSat(es.x * es.y);
  vec3 A = edge * L * vColor.a;
  A = mix(A * u_Opacity_Multi, 1.0 - A * u_Opacity_Multi, u_Use_DebugMode);
  if (any(lessThan(A, vec3(u_Alpha_Clip)))) discard;
  float alpha = A.x;
  vec3 col = mix(vColor.rgb, vColor.rgb * fxPwP3(L, u_Multiplied_Color_w_Alpha_Contrast), u_Multiply_Color_With_Alpha);
  col = mix(col, dbg, u_Use_DebugMode);
  col = max(col, 0.0); alpha = fxSat(alpha);
  if (uFxHasScene < 0.5) { gl_FragColor = vec4(col, alpha); return; }
  // rgb = mix(escena desplaçada, color, alfa); desplaçament = RefractionNormalMap.xy · L.xy · C.a · Refraction_Intensity [V]
  vec2 o = (texture2D(t_RefractionNormalMap, uv).rg * 2.0 - 1.0) * L.xy * vColor.a * u_Refraction_Intensity;
  gl_FragColor = vec4(mix(fxSceneAt(vec2(o.x * uFxViewport.y / uFxViewport.x, o.y) * 0.01), col, alpha), 1.0);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  refracts: true,
  font: FONT(SLASH_RF, 'ST_FOR', 'joc: BlendStateID 7 (opac + escena), DepthStateID 5; escala de la refracció (cb9[10]) [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 3. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_NoDepthWrite_Refraction_01 (25 usos). Refracció pura (BlendStateID 7):
//    el joc pinta l'escena de darrere desplaçada per Refraction_Texture.rg i hi barreja el color del component amb
//    un anell de Fresnel (només si Switch_UseEmissiveRingAround = 1). Fora de la passada HDR (sense escena): només l'anell.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const REFR = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_NoDepthWrite_Refraction_01';
const REFR_P = { f: ['RingAround_FresnelPower', '_Use_DynX_FresnelPower', 'Switch_UseEmissiveRingAround', 'Refraction_PanningSpeed', 'Switch_MultByVerticalGradient', 'Fresnel_Side_Power', 'Fresnel_MiddleFresnelPower', 'Switch_UseFresnelForRingEffect', 'Refraction_Mult'],
  v2: ['Refraction_UVMult', 'Refraction_PanningCord', 'Fresnel_MiddleSmoothStep'],
  t: ['Refraction_Texture'] };
reg(REFR, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, REFR_P),
  fragmentShader: frag(decl(REFR_P) + '\n#define REFR_SCALE 0.01', /* glsl */ `
  vec2 uv0 = vUv;
  float ndv = fxSat(dot(normalize(vNormal), vViewDir));
  float rp = mix(u_RingAround_FresnelPower, vDyn.x, u_Use_DynX_FresnelPower);
  float ring = fxSat(fxPwP(1.0 - ndv, rp) * vColor.a * u_Switch_UseEmissiveRingAround);   // × FadeOpacity (=1)
  vec3 rgb = max(vColor.rgb, 0.0);
  if (uFxHasScene < 0.5) { gl_FragColor = vec4(rgb, ring); return; }
  // desplaçament de l'escena [V els termes; I com es combinen els dos Fresnel: PS FOR_1, per confirmar amb l'asm]
  vec2 o = texture2D(t_Refraction_Texture, uv0 * u_Refraction_UVMult + uTime * u_Refraction_PanningSpeed * u_Refraction_PanningCord).rg;
  o *= mix(1.0, 1.0 - uv0.y, u_Switch_MultByVerticalGradient);
  float side = fxPwP(1.0 - ndv, u_Fresnel_Side_Power);
  float mid = fxSs(u_Fresnel_MiddleSmoothStep.x, u_Fresnel_MiddleSmoothStep.y, fxPwP(ndv, u_Fresnel_MiddleFresnelPower));
  o *= mix(1.0, side * mid, u_Switch_UseFresnelForRingEffect);
  o = clamp(o * vColor.a * u_Refraction_Mult, 0.0, 1.0);
  gl_FragColor = vec4(mix(fxSceneAt(vec2(o.x * uFxViewport.y / uFxViewport.x, o.y) * REFR_SCALE), rgb, ring), 1.0);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  refracts: true,
  font: FONT(REFR, 'ST_FOR', 'escala de la refracció (cb9[10]) i combinació dels Fresnel [I]; RasterizerStateID 1 = una cara'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 4. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Cone_01 (20 usos). Una textura (R = intensitat) amb panning o
//    lligada a la màscara que es desplaça; ERosió d'alfa amb el llindar = alfa del component (o dinàmic X);
//    color = rampa GradientMap[R] (per defecte) o color del component.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const CONE = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Cone_01';
const CONE_P = { f: ['BaseOppacity', 'UseDynamicParam', '_Use_Scrolling_UV', 'DistortionMap_Mult', 'Scroll_on_X_or_Y', 'Use_Texture_as_Mask', 'EdgeMask_on_X', 'Use_Texture_SmoothStep', 'Use_Erosion', 'Vertex_Alpha_OneMinus', 'Use_Vertex_Alpha', '_Enable_DebugMode', 'Use_BC7_TextureMap_Instead', 'Clip', 'Use_OneMinus_On_GradientMao', 'Use_OneMinus_On_VertexColor', 'MultValue_VertexColor_Mult_by_Texture', 'Use_VertexColor_Mult_by_Texture', 'Use_Vertex_Color'],
  v2: ['TextureMap_UV', 'TextureMap_Pan', 'Mask_StartOffset', 'Mask_Scroll_From_To', 'Mask_Scroll_XY', 'Mask_UV', 'Mask_ScalePivot', 'DistortionMap_UV', 'DistortionMap_Pan', 'Mask_Feather', 'EdgeMask_Size'],
  t: ['DistortionMap', 'TextureMap', 'Use_Mask_Texture', 'GradientMap'] };
reg(CONE, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, CONE_P),
  fragmentShader: frag(decl(CONE_P), /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  vec2 tuv = u_TextureMap_UV * uv + T * u_TextureMap_Pan;
  float ero = mix(vColor.a, vDyn.x, u_UseDynamicParam);         // llindar d'erosió (alfa del component per defecte)
  float mt = mix(u_Mask_Scroll_From_To.x, u_Mask_Scroll_From_To.y, ero);
  vec2 piv = clamp(u_Mask_ScalePivot, 0.0, 1.0);
  vec2 muv = uv / u_Mask_UV + piv - piv / u_Mask_UV + mt * u_Mask_Scroll_XY + u_Mask_StartOffset;
  tuv = mix(tuv, muv, u_Use_Scrolling_UV);
  float d = texture2D(t_DistortionMap, uv * u_DistortionMap_UV + T * u_DistortionMap_Pan).r;
  tuv += 2.0 * d * u_DistortionMap_Mult - 1.0;
  vec4 tex = texture2D(t_TextureMap, tuv);
  vec2 ms = clamp(muv, 0.0, 1.0);
  float fth = fxSs(u_Mask_Feather.x, u_Mask_Feather.y, abs(fract(ms.x + 0.5) * 2.0 - 1.0));
  float m = mix(fth, texture2D(t_Use_Mask_Texture, ms).r, u_Use_Texture_as_Mask);
  vec2 e = fxEdge(uv);
  float sy = fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.y);
  m *= sy * mix(1.0, fxSs(u_EdgeMask_Size.x, u_EdgeMask_Size.y, e.x), u_EdgeMask_on_X);
  float aPlain = m * tex.r;
  float s = fxSat(tex.r * fxInv(ero));
  s = fxSat(mix(tex.r, s * s * (3.0 - 2.0 * s), u_Use_Texture_SmoothStep));
  float aEro = (s - ero) / max(1.0 - ero, 1e-4) * m;
  float a = mix(aPlain, aEro, u_Use_Erosion);
  float va = mix(vColor.a, 1.0 - vColor.a, u_Vertex_Alpha_OneMinus);
  a = mix(a, a * va, u_Use_Vertex_Alpha);
  a = fxSat(a * u_BaseOppacity);
  a = mix(a, 1.0 - a, u_Enable_DebugMode);
  a = mix(a, fxSat(va * tex.a), u_Use_BC7_TextureMap_Instead);
  if (a < u_Clip) discard;
  float gx = mix(tex.r, 1.0 - tex.r, u_Use_OneMinus_On_GradientMao);
  float vx = mix(tex.r, 1.0 - tex.r, u_Use_OneMinus_On_VertexColor) * u_MultValue_VertexColor_Mult_by_Texture;
  vec3 g = fxClampLod(t_GradientMap, vec2(gx)).rgb;
  vec3 vc = mix(vColor.rgb, vColor.rgb * vx, u_Use_VertexColor_Mult_by_Texture);
  vec3 col = mix(g, vc, u_Use_Vertex_Color);
  col = mix(col, tex.rgb, u_Use_BC7_TextureMap_Instead);
  vec3 dbg = vec3(min(float(muv.x >= 1.0) + float(muv.y >= 1.0), 1.0),
                  (muv.x >= 1.0 ? 0.0 : float(muv.x >= 0.0)) * (muv.y >= 1.0 ? 0.0 : float(muv.y >= 0.0)) * ms.y,
                  min(float(muv.x <= 0.0) + float(muv.y <= 0.0), 1.0));
  col = mix(col, dbg, u_Enable_DebugMode);
  gl_FragColor = vec4(max(col, 0.0), max(a, 0.0));                  // × FadeOpacity (=1)
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(CONE, 'ST_FOR', 'RasterizerStateID 1 = una cara, malgrat el nom'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 5. VFX_Model_AlphaBlend_Unlit_Emissive_AlphaErosion_WPO_VertexColor_Distortion_01 (20 usos).
//    VS: WPO = normal de món × WPO_Map.r(uv·tiling + t·scroll) × Dyn.y × WPO_Amount (× forma). PS: opacitat × erosió
//    (llindar 1 − Dyn.w, suavitat) amb el R del color de vèrtex de la malla; color = ColorRamp[ColorMap.r] × color.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const ERO_WPO = 'VFX_Model_AlphaBlend_Unlit_Emissive_AlphaErosion_WPO_VertexColor_Distortion_01';
const ERO_WPO_P = { f: ['WPO_Amount', 'Shape_WPO_Reverse', 'Shape_WPO_Power', 'Shape_Multiply_WPO', 'Opacity_Power', 'Opacity_Multiplier', 'Shape_Opacity_Reverse', 'Shape_Opacity_Power', 'Shape_Multiply_Opacity', 'ErosionMapPower', 'VertexColor_Power', 'VertexColor_Inverse', 'Shape_Erosion_Reverse', 'Shape_Erosion_Power', 'Shape_Multiply_Erosion', 'Erosion_Smoothness', 'PreRamp_Power'],
  v2: ['WPO_Tiling', 'WPO_Scrolling', 'Opacity_Tiling', 'Opacity_Scrolling', 'Erosion_Tiling', 'Erosion_Scrolling', 'Color_Tiling', 'Color_Scrolling'],
  t: ['WPO_Map', 'Directionnal_Shape_Map', 'OpacityMap', 'ErosionMap', 'ColorMap', 'ColorRamp'] };
/** WPO en espai de món al llarg de la normal; es torna a espai d'objecte de la instància (fxW2O) */
const ERO_WPO_VS = /* glsl */ `
uniform sampler2D t_WPO_Map;
uniform sampler2D t_Directionnal_Shape_Map;
uniform vec2  u_WPO_Tiling;
uniform vec2  u_WPO_Scrolling;
uniform float u_WPO_Amount;
uniform float u_Shape_WPO_Reverse;
uniform float u_Shape_WPO_Power;
uniform float u_Shape_Multiply_WPO;
vec3 fxPosition(vec3 p){
  vec3 nW = normalize(fxO2W(normal));
  float w = texture2D(t_WPO_Map, uv * u_WPO_Tiling + uTime * u_WPO_Scrolling).r;
  vec3 o = nW * w * iDyn.y * u_WPO_Amount;
  float sh = texture2D(t_Directionnal_Shape_Map, uv).r;
  o = mix(o, o * fxPwV(mix(sh, 1.0 - sh, u_Shape_WPO_Reverse), u_Shape_WPO_Power), u_Shape_Multiply_WPO);
  return p + fxW2O(o);
}
`;
reg(ERO_WPO, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, ERO_WPO_P),
  vertexChunk: VS_LIB + ERO_WPO_VS,
  fragmentShader: frag(decl(ERO_WPO_P), /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  float op = fxSat(fxPw(texture2D(t_OpacityMap, uv * u_Opacity_Tiling + T * u_Opacity_Scrolling).r, u_Opacity_Power) * u_Opacity_Multiplier) * vColor.a;
  float sh = texture2D(t_Directionnal_Shape_Map, uv).r;
  op = mix(op, op * fxPw(mix(sh, 1.0 - sh, u_Shape_Opacity_Reverse), u_Shape_Opacity_Power), u_Shape_Multiply_Opacity);
  float er = fxPw(texture2D(t_ErosionMap, uv * u_Erosion_Tiling + T * u_Erosion_Scrolling).r, u_ErosionMapPower);
  float vc = min(fxPw(MESH_COLOR.r, u_VertexColor_Power), 1.0);
  er *= mix(vc, 1.0 - vc, u_VertexColor_Inverse);
  er = mix(er, er * fxPw(mix(sh, 1.0 - sh, u_Shape_Erosion_Reverse), u_Shape_Erosion_Power), u_Shape_Multiply_Erosion);
  float es = u_Erosion_Smoothness;
  er = er * (1.0 - 2.0 * es) + es;
  float th = 1.0 - vDyn.w;                              // llindar d'erosió = 1 − paràmetre dinàmic W
  float alpha = op * fxSs(th + es, th - es, er);        // × FadeOpacity (=1)
  float c = fxPw(texture2D(t_ColorMap, uv * u_Color_Tiling + T * u_Color_Scrolling).r, u_PreRamp_Power);
  vec3 col = fxClampLod(t_ColorRamp, vec2(c, 0.0)).rgb * vColor.rgb;
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(ERO_WPO, 'ST_FOR', 'RasterizerStateID 6 (dues cares? [I]); cal el color de vèrtex de la malla (FX_HAS_MESH_COLOR)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 6. VFX_Model_AlphaTest_Lit_AlphaErosion_01 (14 usos). Material PBR il·luminat (DefaultLit) amb tall d'alfa per
//    erosió: llindar 1 − alfa del component, suavitat SoftnessErosion, tall a 0,5. PBR amb la llum de l'escena
//    (light.ts fxPbr) [I] + l'emissiu de Fresnel (si _Use_EmissiveColor).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const LIT_ERO = 'VFX_Model_AlphaTest_Lit_AlphaErosion_01';
const LIT_ERO_P = { f: ['SoftnessErosion', '_Use_OpacityUseBMAlphaToo', '_Use_EmissiveColor', 'Use_ColorInsteadOfBaseMap', 'Use_MeshVertexColorForBaseColor', 'MetalMask', 'Use_ValueInsteadPhysicalMap', 'Reflectance', 'Roughness'],
  v2: ['ErosionMap_UV', 'PBR_UV', 'PBR_UV_Scrolling'],
  v3: ['Color'],
  t: ['ErosionMap', 'BaseColor', 'Normal', 'Physical'] };
reg(LIT_ERO, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, LIT_ERO_P),
  fragmentShader: frag(decl(LIT_ERO_P), /* glsl */ `
  vec2 uv = vUv;
  float e = texture2D(t_ErosionMap, uv * u_ErosionMap_UV).r;
  float th = 1.0 - vColor.a;
  float a = fxSs(th - u_SoftnessErosion, th + u_SoftnessErosion, e);
  vec2 puv = uv * u_PBR_UV + u_PBR_UV_Scrolling * uTime;
  vec4 bm = texture2D(t_BaseColor, puv);
  a = mix(a, a * bm.a, u_Use_OpacityUseBMAlphaToo);
  if (a < 0.5) discard;                                  // (a·Fade < 0,5·Fade)
  vec3 base = mix(bm.rgb, u_Color, u_Use_ColorInsteadOfBaseMap);
  base = mix(base, vColor.rgb, u_Use_MeshVertexColorForBaseColor);
  vec3 pm = ${physAt(inp, 'Physical', 'puv')};
  pm.xy = mix(pm.xy, vec2(u_MetalMask, u_Roughness), u_Use_ValueInsteadPhysicalMap);
  vec3 N = fxNormalMap(normalize(vNormal), puv, ${nrmAt(inp, 'Normal', 'puv')}, 1.0);
  // emissiu: (1 − sat(N·V))^Dyn.x × color del component, amb la normal del mapa [V]
  vec3 emi = fxPwP(1.0 - fxSat(dot(N, vViewDir)), vDyn.x) * vColor.rgb * u_Use_EmissiveColor;
  vec3 col = fxPbr(base, pm.x, pm.y, u_Reflectance, pm.z, N) + emi;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  scene: true,
  font: FONT(LIT_ERO, 'ST_FOR', 'PBR amb la llum de l\'escena [I]; BlendStateID 7, DepthStateID 5'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 7. VFX_Model_AlphaBlend_Unlit_Emissive_BillboardCamera_SubUV_FrameBlending_GradientMap_MotionVector_01 (13 usos)
//    VS: la malla s'orienta a la càmera (X → dreta = cross(amunt de càmera, direcció càmera→objecte), Y → amunt de la
//    càmera, Z → direcció), escalada per l'escala del món. PS: flipbook SubFrames_XxY amb vectors de moviment
//    (OF_Texture) i barreja de fotogrames; fotograma = 1 − alfa del component (o temps); alfa = Alpha_Gradient[d];
//    color = RampTexture[d^contrast] × color.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const BBCAM = 'VFX_Model_AlphaBlend_Unlit_Emissive_BillboardCamera_SubUV_FrameBlending_GradientMap_MotionVector_01';
const BBCAM_P = { f: ['Max_Wind_Amount', 'DirectionVariance', 'Soupleness', '_Use_Wind', 'Time_Scale', 'Alpha_or_Time', 'Frames', 'DepthDifferenceBlendDistance', 'ClipTest', 'Base_Contrast_PreGM', 'Base_MultiplyAlpha', 'GlowIntensity', 'TemperatureMin', 'TemperatureMax', 'Blackbody_PreRamp_Power', 'Blackbody_DepthDifferenceColorRamp', 'Switch_UseBlackbody'],
  v2: ['SubFrames_XxY', 'MotionVector_Intensity'],
  t: ['OF_Texture', 'D_Texture', 'Alpha_Gradient', 'RampTexture'] };
/** orientació a càmera (FOR_0_vs.asm 53-104). El vent (_Use_Wind, Max_Wind_Amount × vent global cb12) s'omet. */
const BBCAM_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  vec3 o = iPos.xyz;                                                      // origen de la instància
  vec3 s = iScale.xyz;
  vec3 d = normalize(o - cameraPosition);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);   // eix Y de la càmera en món
  vec3 r = normalize(cross(up, d));
  vec3 w = r * (p.x * s.x) + up * (p.y * s.y) + d * (p.z * s.z);          // desplaçament des de l'origen, en món
  return fxW2O(w);
}
`;
reg(BBCAM, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, BBCAM_P),
  vertexChunk: BBCAM_VS,
  fragmentShader: frag(decl(BBCAM_P) + FX_BLACKBODY_GLSL, /* glsl */ `
  vec2 uv = vUv;
  float fadeIn = fxSs(0.0, 1.0, vColor.a * 5.0);
  float rnd = fxSat(floor(vRandom * 100.0 + 0.5) * 0.01) * 0.2 + 0.9;     // round_ne ≈ floor(x+0,5)
  float tt = fract(rnd * uTime * u_Time_Scale);
  float ph = clamp(mix(1.0 - vColor.a, tt, u_Alpha_or_Time), 0.0, 0.9999);
  float N1 = u_Frames - 1.0;
  float fr = fract(ph * N1);
  float f0 = ph * N1 - fr;
  vec2 inv = 1.0 / u_SubFrames_XxY;
  vec2 uv0 = (vec2(fxSFrac(f0 / u_SubFrames_XxY.x) * u_SubFrames_XxY.x, floor(f0 * inv.x)) + uv) * inv;
  vec3 m0 = texture2D(t_OF_Texture, uv0).xyz;
  float dA = texture2D(t_D_Texture, uv0 - (m0.xy * 2.0 - 1.0) * fr * m0.z * u_MotionVector_Intensity).r;
  float f1 = f0 + 1.0;
  vec2 uv1 = (vec2(fxSFrac(f1 / u_SubFrames_XxY.x) * u_SubFrames_XxY.x, floor(f1 * inv.x)) + uv) * inv;
  vec3 m1 = texture2D(t_OF_Texture, uv1).xyz;
  float dB = texture2D(t_D_Texture, uv1 + (m1.xy * 2.0 - 1.0) * (1.0 - fr) * m1.z * u_MotionVector_Intensity).r;
  float d = mix(dA, dB, fr);
  float a = fxClampLod(t_Alpha_Gradient, vec2(d, 0.0)).r * fadeIn;          // × soft depth (=1)
  if (a < u_ClipTest) discard;
  float alpha = fxSat(a);                                                 // × FadeOpacity (=1)
  float c = fxPw(d, u_Base_Contrast_PreGM);
  vec3 tint = mix(vColor.rgb, vColor.rgb * c, u_Base_MultiplyAlpha);
  vec3 col = fxClampLod(t_RampTexture, vec2(c, 0.0)).rgb * tint * u_GlowIntensity;
  float kel = u_TemperatureMin + fxPwP(c, u_Blackbody_PreRamp_Power) * (u_TemperatureMax - u_TemperatureMin);  // × soft depth (=1)
  col = mix(col, fxBlackbody(kel), u_Switch_UseBlackbody);
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(BBCAM, 'ST_FOR', 'vent omès; cos negre aproximat (LUT t124 del motor) [I]; vRandom = aleatori d\'instància (SV_InstanceID)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 7b. …_BillboardCamera_Flipbook_GradientMap_01 (2 usos). Mateixa orientació a càmera; el VS a més deforma la malla
//     amb D_Texture (Distort_Mesh) — OMÈS [parcial]. PS: flipbook a 128 img/s amb inici aleatori, canal aleatori si
//     Use_Packed_Flipbook, alfa × (u·(1−u))²·20, parpelleig opcional.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const BBCAM_FB = 'VFX_Model_AlphaBlend_Unlit_Emissive_BillboardCamera_Flipbook_GradientMap_01';
const BBCAM_FB_P = { f: ['Max_Wind_Amount', 'DirectionVariance', 'Soupleness', '_Use_Wind', 'ClampDistort', 'Time_Scale', 'Use_Packed_Flipbook', 'Distort_Mesh_Amount', 'Rotate_Vertex_Normals', 'Distort_Mesh', 'DepthDifferenceBlendDistance', 'ClipTest', 'Flicker_Intensity', 'Enable_Flicker', 'Base_Contrast_PreGM', 'Base_MultiplyAlpha', 'GlowIntensity', 'TemperatureMin', 'TemperatureMax', 'Blackbody_PreRamp_Power', 'Blackbody_DepthDifferenceColorRamp', 'Switch_UseBlackbody'],
  v2: ['SubFrames_XxY'],
  t: ['D_Texture', 'Alpha_Gradient', 'RampTexture'] };
reg(BBCAM_FB, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, BBCAM_FB_P),
  vertexChunk: BBCAM_VS,
  fragmentShader: frag(decl(BBCAM_FB_P) + FX_BLACKBODY_GLSL, /* glsl */ `
  vec2 uv = vUv;
  float fadeIn = fxSs(0.0, 1.0, vColor.a * 5.0);
  float rnd = fxSat(floor(vRandom * 100.0 + 0.5) * 0.01);
  float n = u_SubFrames_XxY.x * u_SubFrames_XxY.y;
  float F = fxSFrac(rnd * 128.0 / n) * n + (rnd * 0.2 + 0.9) * uTime * u_Time_Scale * 128.0 + 1e-5;
  vec2 q = vec2(F / u_SubFrames_XxY.x, F / u_SubFrames_XxY.x / u_SubFrames_XxY.y);
  vec2 cell = trunc(vec2(fxSFrac(q.x), fxSFrac(q.y)) * u_SubFrames_XxY);
  vec3 dt = texture2D(t_D_Texture, (cell + uv) / u_SubFrames_XxY).rgb;
  float w1 = rnd > 0.5 ? 0.0 : float(rnd < 0.5);
  float w2 = rnd + 0.1 > 0.5 ? 0.0 : float(rnd + 0.1 < 0.5);
  float d = mix(dt.r, mix(mix(dt.r, dt.b, w1), dt.g, w2), u_Use_Packed_Flipbook);
  float a = fxClampLod(t_Alpha_Gradient, vec2(d, 0.0)).r * fadeIn;            // × soft depth (=1)
  if (a < u_ClipTest) discard;
  float hx = max(abs((1.0 - uv.x) * uv.x), 1e-4);
  float alpha = fxSat(a) * hx * hx * 20.0;                                   // × FadeOpacity (=1)
  float t = rnd * uTime;
  vec3 r3 = fract(t * vec3(0.5, 10.0, 7.0) + 0.5) * 2.0 - 1.0;
  vec2 sxz = (3.0 - 2.0 * abs(r3.xz)) * r3.xz * r3.xz * 0.5 + 0.5;
  float k = abs(fract(t * 2.0 + 0.5) * 2.0 - 1.0) * 0.5 + 0.5;
  float fl = mix(mix(sxz.x, abs(r3.y) * 0.5 + 0.5, k), sxz.y, k);
  fl = 1.0 + u_Enable_Flicker * (fl * u_Flicker_Intensity - 1.0);
  float c = fxPw(d, u_Base_Contrast_PreGM);
  vec3 tint = mix(vColor.rgb, vColor.rgb * c, u_Base_MultiplyAlpha);
  vec3 col = tint * fxClampLod(t_RampTexture, vec2(c, 0.0)).rgb * u_GlowIntensity;
  float kel = u_TemperatureMin + fxPwP(c, u_Blackbody_PreRamp_Power) * (u_TemperatureMax - u_TemperatureMin);
  col = mix(col, fxBlackbody(kel), u_Switch_UseBlackbody) * fl;
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(BBCAM_FB, 'ST_FOR', 'PARCIAL: deformació de malla del VS (Distort_Mesh) i vent omesos'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 8. VFX_Model_AlphaBlend_Unlit_Emissive_Panning_UVDistortion_01 (10 usos). Textura principal amb panning (+ distorsió
//    opcional) × màscara opcional, gradient procedural vertical, Fresnel, esvaïment prop de càmera.
//    Color = color del component (× textura^EmissivePower si TextureToEmissiveColor), rampa opcional.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const PANUV = 'VFX_Model_AlphaBlend_Unlit_Emissive_Panning_UVDistortion_01';
const PANUV_P = { f: ['Distortion_Mult', 'Use_DistortionOnMainTexture', 'MainTexture_Power', 'MainTexture_Mult', 'Use_DistortionOnMaskTexture', 'MaskTexture_Power', '_Use_DynXForMaskPowerMult', 'MaskAndMainMultiplied_Mult', 'Use_MaskTexture', 'OpacityPower', '_Use_ProceduralGradientForMask', 'Fresnel_Power', 'Fresnel_ReverseFresnel', '_Use_FresnelOpacity', 'DepthDifferenceBlendDistance', 'NearCameraFadeFalloffMin', 'NearCameraFadeFalloffMax', 'UseNearCameraFade', 'Opacity_Mult', 'ClipTest', 'Switch_UseEntireOpacityForContrast', 'EmissivePower', 'TextureToEmissiveColor', 'Use_ColorRamp', 'FogAmount'],
  v2: ['MainTexture_UVMult', 'MainTexture_PanningSpeed', 'Distortion_UVMult', 'Distortion_PanningSpeed', 'MaskTexture_UVMult', 'MaskTexture_PanningSpeed', 'ProceduralMask_Top_SmoothStep', 'ProceduralMask_Bottom_SmoothStep'],
  t: ['Distortion_Texture', 'MainTexture_Map', 'MaskTexture_Map', 'ColorRamp_Texture'] };
reg(PANUV, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, PANUV_P),
  fragmentShader: frag(decl(PANUV_P), /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  float ndv = fxSat(dot(normalize(vNormal), vViewDir));
  float dist = texture2D(t_Distortion_Texture, uv * u_Distortion_UVMult + T * u_Distortion_PanningSpeed).r * u_Distortion_Mult;
  float mainRaw = texture2D(t_MainTexture_Map, uv * u_MainTexture_UVMult + T * u_MainTexture_PanningSpeed + u_Use_DistortionOnMainTexture * dist).r;
  float mainP = fxPw(mainRaw, u_MainTexture_Power) * u_MainTexture_Mult;
  float mk = texture2D(t_MaskTexture_Map, uv * u_MaskTexture_UVMult + T * u_MaskTexture_PanningSpeed + u_Use_DistortionOnMaskTexture * dist).r;
  float m = mix(fxPw(mk, u_MaskTexture_Power), fxPw(mk, u_MaskTexture_Power * vDyn.x), u_Use_DynXForMaskPowerMult);
  float base = fxSat(mix(mainP, mainRaw * m * u_MaskAndMainMultiplied_Mult, u_Use_MaskTexture));
  float o = fxPwP(base, u_OpacityPower);
  float g = fxSs(u_ProceduralMask_Top_SmoothStep.x, u_ProceduralMask_Top_SmoothStep.y, uv.y)
          * fxSs(u_ProceduralMask_Bottom_SmoothStep.x, u_ProceduralMask_Bottom_SmoothStep.y, 1.0 - uv.y);
  o = mix(o, o * g, u_Use_ProceduralGradientForMask);
  float f = fxPwP(1.0 - ndv, u_Fresnel_Power);
  f = mix(f, 1.0 - f, u_Fresnel_ReverseFresnel);
  o = mix(o, o * f, u_Use_FresnelOpacity);
  float nf = fxSat((length(vWorldPos - cameraPosition) - u_NearCameraFadeFalloffMin) * fxInv(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin));
  nf = mix(1.0, nf, floor(u_UseNearCameraFade));
  float a = fxSat(o * vColor.a * nf * u_Opacity_Mult);                      // × soft depth (=1)
  if (a < u_ClipTest) discard;
  float x = fxPw(mix(base, o, u_Switch_UseEntireOpacityForContrast), u_EmissivePower);
  vec3 col = mix(vColor.rgb, vColor.rgb * x, u_TextureToEmissiveColor);
  col = mix(col, fxClampLod(t_ColorRamp_Texture, vec2(fxLum(col), 0.0)).rgb, u_Use_ColorRamp);
  if (u_FogAmount > 0.0) col *= mix(vec3(1.0), fxEnvLight(), u_FogAmount);
  gl_FragColor = vec4(max(col, 0.0), a);                                    // × FadeOpacity (=1)
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(PANUV, 'ST_FOR'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 9. VFX_Model_AlphaBlend_Unlit_NoDepthWrite_VC_GradientMap_Mask_Noise_Rotating_Treshold_01 (6 usos).
//    Dos sorolls que giren (× R/G del color de vèrtex de la malla), soroll per posició d'objecte (t2, sense nom),
//    gradient de bandes pel B del color de vèrtex, llindar ThresholdMask^Dyn.z × Dyn.w. Color: gradient de 3 colors
//    (o rampa) × EmissiveMult × color del component. ATENCIÓ: amb Dyn.w = 0 és invisible.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const ROTTH = 'VFX_Model_AlphaBlend_Unlit_NoDepthWrite_VC_GradientMap_Mask_Noise_Rotating_Treshold_01';
const ROTTH_P = { f: ['Radius', 'Hardness', 'SphereMaskEXP', '_Use_PlayerPositionSphereMask', 'DepthBlend', 'DepthBlend_Inversed', 'DepthBlend_Inversed_Contrast', '_Use_InversedDepthFade', 'Noise01_TextureRotatorSpeed', 'Noise01_TexturePower', 'Noise01_TextureMultiply', 'Noise02_TextureRotatorSpeed', 'Noise02_TexturePower', 'Noise02_TextureMultiply', '_Use_Noise02_GreenChannel', 'GradientContrast', 'OpacityMult', 'Fade_Distance', 'Fade_Scale', '_Use_CameraFade', 'ClipTest', 'Contrast', '_Use_DynYToModulateContrast', 'ColorGradient_MidPosition', 'PreRampEmissiveMult', '_Use_GradientMap', 'EmissiveMult'],
  v2: ['Noise01_TextureUV', 'Noise02_TextureUV'],
  v3: ['ObjectPos_Offset', 'ColorGradient_ColorMin', 'ColorGradient_ColorMid', 'ColorGradient_ColorMax'],
  t: ['Noise01_Texture', 'Noise02_Texture', '#2', 'ThresholdMask_Texture', 'GradientMap'] };
const ROTTH_PS = /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  vec4 vc = MESH_COLOR;
  // _Use_PlayerPositionSphereMask (posicions dels jugadors, cb7) omès → 1. Esvaïment de profunditat «invers»
  // (_Use_InversedDepthFade): el dibuix només es veu a prop de la geometria que té al darrere [V que hi és; I la fórmula:
  // (1 − z/DepthBlend_Inversed)^Contrast, per confirmar amb l'asm].
  float sphere = 1.0, gap = fxSceneGap();
  float depthF = gap < 0.0 ? 1.0 : mix(1.0, fxPw(fxSat(1.0 - gap / max(u_DepthBlend_Inversed, 1e-3)), u_DepthBlend_Inversed_Contrast), u_Use_InversedDepthFade);
  vec2 c0 = uv - 0.5;
  float a1 = T * u_Noise01_TextureRotatorSpeed;
  vec2 r1 = vec2(cos(a1) * c0.x - sin(a1) * c0.y, sin(a1) * c0.x + cos(a1) * c0.y) + 0.5;
  float n1 = fxPw(texture2D(t_Noise01_Texture, r1 * u_Noise01_TextureUV).r, u_Noise01_TexturePower) * u_Noise01_TextureMultiply * vc.r;
  float a2 = T * u_Noise02_TextureRotatorSpeed * -0.5;
  vec2 r2 = vec2(cos(a2) * c0.x + sin(a2) * c0.y, -sin(a2) * c0.x + cos(a2) * c0.y) + 0.5;
  float n2 = fxPw(texture2D(t_Noise02_Texture, r2 * u_Noise02_TextureUV).r, u_Noise02_TexturePower);
  float nz = n1 + u_Use_Noise02_GreenChannel * (n2 * u_Noise02_TextureMultiply - n1) * vc.g;
  nz = mix(nz, fxSat(u_Use_Noise02_GreenChannel * vc.g + vc.r), vDyn.x);
  float n3 = texture2D(t_2, OBJPOS.zy * 0.5 + T * vec2(-0.015, -0.3)).r;
  float gc = abs(fract(fxPw(vc.b, u_GradientContrast) + 0.5) * 2.0 - 1.0);
  float a = n3 * nz * gc * depthF * sphere;
  float th = fxPw(texture2D(t_ThresholdMask_Texture, uv).r, vDyn.z);
  a *= th * vDyn.w * u_OpacityMult;
  float cf = fxSat(1.0 - (length(vWorldPos - cameraPosition) + u_Fade_Distance) * u_Fade_Scale);
  a = fxSat(mix(a, a * cf, u_Use_CameraFade));
  if (a < u_ClipTest) discard;
  float x = fxSat(fxPw(th * nz, mix(u_Contrast, vDyn.y, u_Use_DynYToModulateContrast)) * sphere);
  float lo = fxSat(x / u_ColorGradient_MidPosition);
  float hi = fxSat((x - u_ColorGradient_MidPosition) / (1.0 - u_ColorGradient_MidPosition));
  vec3 col = mix(mix(u_ColorGradient_ColorMin, u_ColorGradient_ColorMid, lo), u_ColorGradient_ColorMax, hi);
  col = mix(col, fxClampLod(t_GradientMap, vec2(x * u_PreRampEmissiveMult, 0.0)).rgb, u_Use_GradientMap);
  col *= u_EmissiveMult * vColor.rgb;
  gl_FragColor = vec4(max(col, 0.0), a);                                    // × FadeOpacity (=1)
`;
reg(ROTTH, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, ROTTH_P),
  vertexChunk: 'varying vec3 vObjP;\nvec3 fxPosition(vec3 p){ vObjP = p; return p; }\n',
  fragmentShader: frag(decl(ROTTH_P) + '\nvarying vec3 vObjP;\n#define OBJPOS vObjP', ROTTH_PS),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(ROTTH, 'ST_FOR', 'cal color de vèrtex de malla (FX_HAS_MESH_COLOR); esfera de jugadors omesa; profunditat inversa [I la fórmula]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 10. VFX_Model_AlphaTest_Unlit_Emissive_AlphaErosion_VertexAlphaFlashes_01 (6 usos). Llamps: cada tros de la malla
//     (alfa del color de vèrtex = moment del flaix) es veu durant BoltsDuration dins un cicle de 2/BoltsSpeed s.
//     Erosió dura: visible on DissolveTexture ≤ alfa del component. VS: ones sinusoidals petites en món.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const BOLTS = 'VFX_Model_AlphaTest_Unlit_Emissive_AlphaErosion_VertexAlphaFlashes_01';
const BOLTS_P = { f: ['SmallWavesAmplitude', 'SmallWavesFrequency', 'SmallWavesSpeed', '_Use_WPOAdaptToObjectScale', 'DissolveTexturePanningSpeed', 'BoltsSpeed', 'BoltsDuration', 'Emissive_Intensity', 'Emissive_Power', 'Increase_Emissive'],
  v2: ['DissolveTextureTiling'],
  v3: ['Emissive_Col'],
  t: ['DissolveTexture'] };
const BOLTS_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  vec3 s = abs(iScale.xyz);                                                   // escala de l'objecte (asm: longitud de files de cb0) [I]
  vec3 w = sin((uTime * u_SmallWavesSpeed + p.z) * u_SmallWavesFrequency * vec3(20.0, 17.5, 16.0)) * u_SmallWavesAmplitude;
  w = mix(w, w * s, u_Use_WPOAdaptToObjectScale);
  return p + fxW2O(w);                                                        // desplaçament en món → objecte
}
`;
reg(BOLTS, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, BOLTS_P),
  vertexChunk: decl(BOLTS_P) + BOLTS_VS,
  fragmentShader: frag(decl(BOLTS_P), /* glsl */ `
  // panning: l'asm suma DissolveTexturePanningSpeed com a desplaçament CONSTANT (sense temps) [V]
  float d = texture2D(t_DissolveTexture, vUv * u_DissolveTextureTiling + u_DissolveTexturePanningSpeed).r;
  float vis = d > vColor.a ? 0.0 : 1.0;                                        // 1 − smoothstep(sat((d−C.a)·∞))
  float f = fxSFrac(uTime * u_BoltsSpeed * 0.5);
  float va = MESH_COLOR.r;                                                     // PS v2.x = COLOR.x del VS (o2 = v3) [V asm]; el GLB té alfa = 1
  float on = (f >= va ? 1.0 : 0.0) - (f - u_BoltsDuration >= va ? 1.0 : 0.0);
  if (on * vis < 0.5) discard;
  vec3 e = fxPw3(u_Emissive_Col * u_Emissive_Intensity, u_Emissive_Power);
  vec3 col = mix(vColor.rgb, vColor.rgb * e, u_Increase_Emissive);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  font: FONT(BOLTS, 'ST_FOR', 'cal color de vèrtex de malla (alfa = moment del flaix); BlendStateID 7'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 11. VFX_Model_AlphaBlend_Unlit_Emissive_WPO_VAT_Particles_01 (5 usos). VAT de partícules (Houdini): cada quad
//     de la malla és una partícula; la posició de repòs es DESCARTA; posició = origen de l'objecte + VAT + quad
//     orientat a càmera. FOR_0_vs.asm 53-118.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const VATP = 'VFX_Model_AlphaBlend_Unlit_Emissive_WPO_VAT_Particles_01';
const VATP_P = { f: ['TimeSpeed', '_Use_TimeInsteadOfDynX', '1_Use_CdTex_X_For_Particles_Random_Size', 'Particles_Size', 'Use_DypY_For_ParticleSize', 'BoundingMax', 'BoundingMin', '_Use_ParticleTextureRGBA', 'ParticleTexture_Sharp', 'NearCullingRadius', 'NearCullingContrast', '_Use_NearCulling', 'OpacityMult', 'Opacity_Clip', '1_Use_CdTex_Y_For_EmissiveMult', 'CdTex_Y_EmissiveMult_Power', 'FogColor_Power', 'FogColor_AddValues', '_Use_FogColor'],
  v2: ['Particles_Size_Var_MinMax'],
  t: ['CdTexXY', 'PosTex', 'ParticleTexture'] };
const VATP_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  float fr = mix(iDyn.x, uTime * u_TimeSpeed, u_Use_TimeInsteadOfDynX);   // desplaçament V directe (sense nº de fotogrames)
  vec2 tc = vec2(FX_UV1.x, FX_UV1.y + fr);
  float rnd = texture2D(t_CdTexXY, tc).r;                                 // PointWrap, lod 0
  vec4 P = texture2D(t_PosTex, tc);                                       // R10G10B10A2 UNORM
  float sz = ((rnd - 1.0) * u_1_Use_CdTex_X_For_Particles_Random_Size + 1.0)
           * (u_Particles_Size_Var_MinMax.y - u_Particles_Size_Var_MinMax.x) + u_Particles_Size_Var_MinMax.x;
  sz *= u_Particles_Size * ((iDyn.y - 1.0) * u_Use_DypY_For_ParticleSize + 1.0) * P.a;   // A2 = partícula viva
  vec3 camR = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 bb = camR * sz * (uv.x + 0.5) + camU * (uv.y * sz);               // UV0 = cantonada del quad [V; signe de V: I]
  float mn = u_BoundingMin * 0.01, mx = u_BoundingMax * 0.01;
  vec3 t = mn + (mx - mn) * P.xyz;
  vec3 vat = vec3(t.x, t.z, -t.y);                                        // eixos Houdini → objecte [V línies 112-116]
  return fxW2O(bb) + vat;
}
`;
reg(VATP, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, VATP_P),
  vertexChunk: decl(VATP_P) + VATP_VS,
  fragmentShader: frag(decl(VATP_P), /* glsl */ `
  vec4 pt = texture2D(t_ParticleTexture, vUv);
  float a = fxPw(mix(pt.r, pt.a, u_Use_ParticleTextureRGBA), u_ParticleTexture_Sharp) * vColor.a;
  float nc = min(fxPw(length(vWorldPos - cameraPosition) / (u_NearCullingRadius + 0.001) * 2.333, u_NearCullingContrast), 1.0);
  a *= mix(1.0, nc, floor(u_Use_NearCulling));
  if (a * u_OpacityMult < u_Opacity_Clip) discard;
  float fr = mix(vDyn.x, uTime * u_TimeSpeed, u_Use_TimeInsteadOfDynX);
  float cg = texture2D(t_CdTexXY, vec2(vUv1.x, vUv1.y + fr)).g;
  float em = fxPw((cg - 1.0) * u_1_Use_CdTex_Y_For_EmissiveMult + 1.0, u_CdTex_Y_EmissiveMult_Power);
  vec3 col = mix(vColor.rgb, pt.rgb, u_Use_ParticleTextureRGBA) * em;
  if (u_Use_FogColor > 0.0) col *= mix(vec3(1.0), fxPw3(fxEnvLight(), u_FogColor_Power) + u_FogColor_AddValues, u_Use_FogColor);
  gl_FragColor = vec4(max(col, 0.0), max(a * u_OpacityMult, 0.0));        // (sense saturar, com l'asm) × FadeOpacity
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(VATP, 'ST_FOR', 'PosTex/CdTexXY: NEAREST+REPEAT, sense mips; cal l\'atribut uv1 (FX_MESH)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 12. VFX_Model_VAT_Soft_AlphaBlend_3Layer_Noise_GradientMap_01 (4 usos). VS = el mateix VAT que el núm. 2 més un
//     desfasament de temps per la posició de l'objecte (Switch_WorldPositionTimeOffset). PS: 2 sorolls amb scroll
//     (UV cartesianes o polars) × màscara girada, fons radial, Fresnel, rampa de color.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const VATS = 'VFX_Model_VAT_Soft_AlphaBlend_3Layer_Noise_GradientMap_01';
const VATS_P = { f: ['GPU_Time_Playback_Speed', 'WorldPositionTimeOffsetDivide', 'Switch_WorldPositionTimeOffset', 'GPU_Time_Playback_Reverse', '2_Frame_rate', '1_Frames_Range', 'Dynamic_or_GPUTime', 'Disable_Frame_Blending', 'Switch_InvertFresnel', 'FresnelSmoothStep_Min', 'FresnelSmoothStep_Max', 'FresnelPower', 'Rotation_Angle', 'MaskEXP', 'PolarUVExp', 'Switch_UsePolarUV', 'Switch_UseDynParam', 'DistortionIntensity', 'MainTextureEXP', 'BackgroundExp', 'BackgroundIntensity', 'Opacity_Power', 'Switch_UseDynParamOpacityPower', 'Opacity', 'DepthDifferenceBlendDistance', 'DepthDifferenceBlendEXP', 'Radius', 'Hardness', 'UseNearCameraFade', 'ClipTest', 'PostRamp_Intensity', 'PreRamp_Intensity', 'PostRamp_EXP', 'TemperatureMin', 'TemperatureMax', 'Blackbody_PreRamp_Power', 'Blackbody_DepthDifferenceColorRamp', 'Switch_UseBlackbody'],
  v2: ['4_ActivePixels_XY', '5_PaddeSize_XY', '3_Position_Max_Min', 'MaskRotationCentre', 'UV_Stretch', 'UV_Center', 'DistortionTiling', 'DistortionScrollingSpeed', 'Tiling_01', 'ScrollingSpeed_01', 'Tiling_02', 'ScrollingSpeed_02'],
  v3: ['ColorOffset'],
  t: ['PosTex', 'MaskTexture', 'DistortionTexture', 'MainTexture', 'MainTexture2', 'ColorRamp'] };
const VATS_PS = /* glsl */ `
  vec2 uv = vUv;
  float T = uTime;
  float f = min(abs(dot(normalize(vNormal), vViewDir)), 1.0);              // (eix del marc de tangents; normal [I])
  f = mix(f, 1.0 - f, u_Switch_InvertFresnel);
  f = fxPwP(fxSs(u_FresnelSmoothStep_Min, u_FresnelSmoothStep_Max, f), u_FresnelPower);
  vec2 dc = uv - u_MaskRotationCentre;
  float sa = sin(u_Rotation_Angle), ca = cos(u_Rotation_Angle);
  vec2 ruv = vec2(dc.x * ca - dc.y * sa, dc.x * sa + dc.y * ca) + u_MaskRotationCentre;
  float mask = min(fxPw(texture2D(t_MaskTexture, ruv).r, u_MaskEXP), 1.0);
  vec2 c = (uv * u_UV_Stretch + u_UV_Center) * 2.0 - 1.0;
  float len = length(c);
  float ang = (atan(c.y, c.x) + 3.14159) * 0.159155;
  vec2 puv = vec2(1.0 - fxPw(1.0 - len, u_PolarUVExp), ang);
  vec2 buv = mix(uv + vDyn.w, puv, u_Switch_UsePolarUV);
  vec2 duvb = mix(uv * vDyn.w, vec2(len, ang), u_Switch_UsePolarUV);
  vec2 ds = mix(fract(T * u_DistortionScrollingSpeed), vDyn.xy, u_Switch_UseDynParam);
  float d = fxSeam(t_DistortionTexture, duvb, u_DistortionTiling, ds).r;
  buv += d * u_DistortionIntensity;
  float tof = dot(vObjO, vec3(1.0)) / u_WorldPositionTimeOffsetDivide * u_Switch_WorldPositionTimeOffset;
  vec2 s1 = mix(fract(T * u_ScrollingSpeed_01 + tof), vDyn.xy, u_Switch_UseDynParam);
  float m1 = fxSeam(t_MainTexture, buv, u_Tiling_01, s1).r;
  vec2 s2 = mix(fract(T * u_ScrollingSpeed_02 + tof), vDyn.xy * vec2(0.51, 0.77), u_Switch_UseDynParam);
  float m2 = fxSeam(t_MainTexture2, buv, u_Tiling_02, s2).r;
  float v = fxPw(m1 * m2 * mask, u_MainTextureEXP);
  float bg = fxSs(0.0, 1.0, min(fxPwP(1.0 - min(len, 1.0), u_BackgroundExp), 1.0));
  float a = fxSat(bg * u_BackgroundIntensity + v);
  a = fxSat(fxPwP(a, mix(u_Opacity_Power, vDyn.z, u_Switch_UseDynParamOpacityPower)) * u_Opacity);
  a *= vColor.a * f;                                                       // × soft depth^EXP (=1)
  float nf = mix(1.0, fxSat(length(vWorldPos - cameraPosition) / u_Radius * u_Hardness), floor(u_UseNearCameraFade));
  a *= nf;
  if (a < u_ClipTest) discard;
  float x = fxLum(v * u_PreRamp_Intensity * vColor.rgb * f);
  vec3 col = fxPw3(fxClampLod(t_ColorRamp, vec2(x, 0.0)).rgb * u_PostRamp_Intensity, u_PostRamp_EXP) * u_ColorOffset;
  float kel = u_TemperatureMin + fxPwP(f * v * vColor.r, u_Blackbody_PreRamp_Power) * (u_TemperatureMax - u_TemperatureMin);
  col = mix(col, fxBlackbody(kel), u_Switch_UseBlackbody);
  gl_FragColor = vec4(max(col, 0.0), a);                                   // × FadeOpacity (=1)
`;
reg(VATS, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uni(inp, VATS_P),
  vertexChunk: '#define VAT_TOFS (dot(iPos.xyz, vec3(1.0)) / u_WorldPositionTimeOffsetDivide * u_Switch_WorldPositionTimeOffset)\n'
    + 'varying vec3 vObjO;\n' + VAT_VS.replace('vec3 fxPosition(vec3 p){ return', 'vec3 fxPosition(vec3 p){ vObjO = iPos.xyz; return'),
  fragmentShader: frag(decl(VATS_P) + '\nvarying vec3 vObjO;\n' + FX_BLACKBODY_GLSL, VATS_PS),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(VATS, 'ST_FOR', 'normals del VAT (NormalTex_XY) no usades pel PS; cos negre aproximat'),
}));
