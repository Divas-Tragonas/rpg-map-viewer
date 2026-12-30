/**
 * Famílies de materials de MALLES d'efecte de BG3, grup «malles3» (ronda 2): projectil de fire_bolt, raig
 * d'enfeeblement, VAT de cossos rígids (fireball), VAT de fluid (acid_arrow), PBR amb erosió (grease), splash d'àcid,
 * cúpula triplanar, enfiladisses i BASE_AlphaTest_FX_VT.
 * Traduït dels shaders compilats `<font>_ST_FOR_DX11.bshd` / `<font>_STI_FOR_DX11.bshd` (desassemblats amb
 * `tools/divas3d/vfx_shader.py`). Informe amb les línies citades: `D:\DIVAS\magies-out\shaders\malles3.md`.
 *
 * Convencions (les mateixes que malles.ts, vegeu malles.md §0):
 *  - `cb13[0].x` = temps → `uTime`; `_MeshVertexColor` (Model) / COLOR4 d'instància (STI) → `vColor`;
 *    `DynamicParameter` (Model) / COLOR5 d'instància (STI) → `vDyn` (al VS: atribut `iDyn`).
 *  - El color de vèrtex de la MALLA no multiplica el del component (cap d'aquests VS llegeix COLOR, tret del VAT_RBD,
 *    que hi guarda el PIVOT de cada tros): `meshChunk` el treu de `vColor` i el deixa a `vMeshColor`.
 *  - S'ometen: boira volumètrica (t24), soft depth (t30 → 1). Els materials «Lit» es pinten amb l'escena i fan el PBR
 *    amb la seva llum (light.ts `fxPbr`) [I els cubemaps].
 *  - Les textures VAT es llegeixen amb `texelFetch` (= NEAREST, sense mipmaps), corregint en el shader el `flipY` i
 *    la descodificació sRGB del carregador (uniform `u_fxVatCfg`), perquè les dades siguin les del joc.
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { FX_DX_GLSL } from './sample';
import { nrmAt, physAt } from './maps';

/** proves: `?fxdbg=<nom>` pinta variables internes d'un shader (només a la pàgina de proves) */
const DBG = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxdbg') ?? '' : '';

// ─────────────────────────────────────────── ajudants TS ───────────────────────────────────────────

/** nom GLSL: `u_`/`t_` + nom, caràcters no vàlids → `_`, sense `__` (com glslName del renderitzador) */
const gname = (prefix: 'u' | 't', n: string): string =>
  `${prefix}_${n}`.replace(/[^A-Za-z0-9_]/g, '_').replace(/_{2,}/g, '_');

/** paràmetres d'una família: nom → valor per defecte del material font (params.json) */
type Defaults = Record<string, number | number[]>;

/** uniforms amb el valor del material (o el per defecte del material font, mai 0 si el joc hi posa una altra cosa) */
function uni(inp: FxMatInput, defs: Defaults, tex: string[]): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const [n, d] of Object.entries(defs)) {
    if (typeof d === 'number') {
      const v = inp.scalars[n];
      u[gname('u', n)] = { value: typeof v === 'number' && Number.isFinite(v) ? v : d };
    } else {
      const v = inp.vectors[n];
      const a = d.map((x, i) => (v && Number.isFinite(v[i]) ? v[i] : x));
      u[gname('u', n)] = { value: a.length === 2 ? new THREE.Vector2(a[0], a[1])
        : a.length === 3 ? new THREE.Vector3(a[0], a[1], a[2]) : new THREE.Vector4(a[0], a[1], a[2], a[3]) };
    }
  }
  for (const n of tex) {
    const t = inp.textures[n];
    if (t) u[gname('t', n)] = { value: t };
  }
  return u;
}

/** configuració de lectura d'una textura VAT: (flipY del carregador, descodificada com a sRGB) */
function vatCfg(t: THREE.Texture | null | undefined): THREE.Vector2 {
  return new THREE.Vector2(t?.flipY === false ? 0 : 1, t && t.colorSpace === THREE.SRGBColorSpace ? 1 : 0);
}

/** Separa el color de vèrtex de la malla del color del component (igual que malles.ts: vegeu malles.md §0.3). */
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

function reg(name: string, f: (inp: FxMatInput) => FxMatSpec): void {
  registerFamily(name, (inp: FxMatInput): FxMatSpec => {
    const s = f(inp);
    return { ...s, vertexChunk: meshChunk(s.vertexChunk) };
  });
}

// ─────────────────────────────────────────── GLSL comú ───────────────────────────────────────────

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
#ifdef FX_MESH
varying vec4 vMeshColor;
#define MESH_COLOR vMeshColor
#else
#define MESH_COLOR vec4(1.0)
#endif
`;

/** equivalents de les seqüències d'instruccions del joc (com malles.ts) */
const LIB = /* glsl */ `${FX_DX_GLSL}
float fxSat(float x){ return clamp(x, 0.0, 1.0); }
vec3  fxSat3(vec3 x){ return clamp(x, 0.0, 1.0); }
float fxInv(float d){ return 1.0 / (abs(d) < 1e-6 ? (d < 0.0 ? -1e-6 : 1e-6) : d); }
float fxLs(float a, float b, float x){ return fxSat((x - a) * fxInv(b - a)); }
float fxSs(float a, float b, float x){ float t = fxLs(a, b, x); return t * t * (3.0 - 2.0 * t); }
// max |x|,1e-4 / log / mul / exp
float fxPw(float x, float p){ return exp2(log2(max(abs(x), 1e-4)) * p); }
vec3  fxPw3(vec3 x, float p){ return exp2(log2(max(abs(x), vec3(1e-4))) * p); }
// max x,1e-4 (sense abs)
float fxPwP(float x, float p){ return exp2(log2(max(x, 1e-4)) * p); }
float fxLum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec4  fxClampLod(sampler2D s, vec2 uv){ vec2 h = 0.5 / vec2(textureSize(s, 0)); return texture2DLodEXT(s, clamp(fxDX(uv), h, 1.0 - h), 0.0); }
// soroll de tramat del joc (interleaved gradient noise; el desplaçament temporal de TAA cb13.zw s'omet [I])
float fxDither(){ return fract(52.982918 * fract(dot(gl_FragCoord.xy, vec2(0.067111, 0.005837)))); }
`;

/** lectura exacta d'un texel d'una textura VAT (UV del joc = D3D, V cap avall; REPEAT; sense filtre ni mips) */
const VAT_FETCH = /* glsl */ `
vec3 fxToSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
vec4 fxVat(sampler2D t, vec2 uvG, vec2 cfg){
  ivec2 sz = textureSize(t, 0);
  vec2 f = fract(uvG);
  ivec2 ij = ivec2(min(floor(f * vec2(sz)), vec2(sz) - 1.0));
  if (cfg.x > 0.5) ij.y = sz.y - 1 - ij.y;           // el carregador ha girat la imatge (flipY)
  vec4 c = texelFetch(t, ij, 0);
  if (cfg.y > 0.5) c.rgb = fxToSrgb(c.rgb);          // el carregador l'ha descodificada com a sRGB
  return c;
}
`;

/** per als vertexChunk (atributs; transformació d'instància mode 1, com malles.ts VS_LIB) */
const VS_LIB = /* glsl */ `${FX_DX_GLSL}
float fxSatV(float x){ return clamp(x, 0.0, 1.0); }
vec3 fxQr(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 fxW2O(vec3 w){
  vec3 l = fxQr(vec4(-iQuat.xyz, iQuat.w), w);
  float c = cos(iPos.w), s = sin(iPos.w);
  l = vec3(l.x * c + l.y * s, -l.x * s + l.y * c, l.z);
  return l / max(abs(iScale.xyz), vec3(1e-6));
}
vec3 fxO2W(vec3 n){
  float c = cos(iPos.w), s = sin(iPos.w);
  return fxQr(iQuat, vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z));
}
`;

const frag = (extra: string, body: string): string => `${VARYINGS}\n${extra}\n${LIB}\nvoid main(){\n${body}\n}\n`;

const FONT = (n: string, pass: string, extra: string) =>
  `${n}_${pass}_DX11.bshd [V] — informe magies-out/shaders/malles3.md · ${extra}`;

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_WPO_UVDistortion_GradientMap_AlphaErosion_Projectile_01
//    (projectil de fire_bolt). VS: ones sinusoidals en X i Y de món. PS: dos sorolls que es desplacen, rampa en V,
//    opacitat per smoothstep, color per GradientMap. FOR_0_vs.asm / FOR_1_ps.asm llegits sencers.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const PROJ = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_WPO_UVDistortion_GradientMap_AlphaErosion_Projectile_01';
const PROJ_D: Defaults = {
  VertexOffset_Mult: 0.05, Texture01_ScrollSpeed: 5, Texture02_ScrollSpeed: 8, Textures_Power: 1, MaskOnY_Mult: 5,
  Opacity_Power: 1, _Use_SkipSmoothStepBeforeRamp: 0, Textures_MultBeforeRamp: 0.8, PreRamp_Power: 1, GradientMap_Mult: 1,
  Texture01_UV: [1, 1], Texture01_ScollAxis: [0, 1], Texture02_UV: [3, 3], Texture02_ScrollAxis: [0.1, 1],
  Textures_SmoothStep: [0, 2], Opacity_SmoothStep: [0.1, 1],
};
const PROJ_T = ['Texture01_Map', 'Texture02_Map', 'GradientMap'];
const PROJ_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  // FOR_0_vs.asm 15-24, 39: sin(4z−10t)·2·sin(2z−15t) → X, sin(4y−10t)·2·sin(2x−15t) → Y (desplaçament en món)
  vec4 s = sin(vec4(4.0 * p.z, 4.0 * p.y, 2.0 * p.z, 2.0 * p.x) - uTime * vec4(10.0, 10.0, 15.0, 15.0));
  vec2 w = s.zw * 2.0 * s.xy * u_VertexOffset_Mult;
  return p + fxW2O(vec3(w, 0.0));
}
`;
reg(PROJ, inp => ({
  uniforms: uni(inp, PROJ_D, PROJ_T),
  vertexChunk: PROJ_VS,
  fragmentShader: frag('', /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime;
  float n1 = fxS(t_Texture01_Map, uv * u_Texture01_UV + T * u_Texture01_ScrollSpeed * u_Texture01_ScollAxis).r;
  float n2 = fxS(t_Texture02_Map, uv * u_Texture02_UV + T * u_Texture02_ScrollSpeed * u_Texture02_ScrollAxis).r;
  float n = fxPw(n1 * n2, u_Textures_Power);
  float e = n * (uv.y * u_MaskOnY_Mult) + fxSs(u_Textures_SmoothStep.x, u_Textures_SmoothStep.y, uv.y);
  float a = fxPwP(fxSs(u_Opacity_SmoothStep.x, u_Opacity_SmoothStep.y, e), u_Opacity_Power);
  a *= vColor.a;                                   // FadeOpacity (cb0[4].y) ← alfa del component [I]
  float s = fxSs(0.0, 1.0, e);
  float x = min(fxPw(mix(s, e, u_Use_SkipSmoothStepBeforeRamp) * u_Textures_MultBeforeRamp, u_PreRamp_Power), 1.0);
  vec3 col = fxClampLod(t_GradientMap, vec2(x, 0.0)).rgb * u_GradientMap_Mult * vColor.rgb;
  gl_FragColor = vec4(max(col, 0.0), max(a, 0.0));
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(PROJ, 'ST_FOR', 'BlendStateID 0, RasterizerStateID 0 (dues cares), DepthStateID 6; FadeOpacity = vColor.a [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 2. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_WPO_01 (raig de
//    Ray of Enfeeblement, ParticleSystem amb malla). VS: inflat per la normal als extrems (Dyn.z/w) i ones (Dyn.y).
//    PS: forma × textura distorsionada; opacitat per smoothstep o erosió amb l'alfa; color per GradientMap.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const BEAM = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_WPO_01';
const BEAM_D: Defaults = {
  BeamEnd_Swell_Width: 2, BeamEnd_Swell_Offset: 0, BeamStart_Swell_Width: 4, BeamStart_Swell_Offset: 0,
  _Use_LocalORWorldNormal: 0, ShapePower: 1, ShapeMultiplier: 1, DistortionPanSpeed: -0.1, Distortion: 0.1,
  Inverse_Texture: 0, Use_RGB: 0, Opacity_Power: 1, AlphaErosionSmoothness: 0.1, UseAlphaErosion: 0,
  _Use_GradientScrollForAlpha: 0, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1,
  ClipTest: 0.004, GradientMap_Input_Power: 1, GradientMap_Emissive_Premult: 1, RGB_Emissive_Premult: 5,
  Use_RGB_VertexColor: 0,
  WPO_UV1: [10, 10], WPO_Speed: [-10, -10], WPO_UV2: [5, 5], Scrolling_Shape: [0, 0], UV_Shape: [1, 1],
  UV_Shape_Offset: [0, 0], PositionOffset: [0, 1], UV: [1, 1], DistortionUV: [1, 1], UVSpeed: [0, 0],
  Opacity_SmoothStep: [0, 0.9],
};
const BEAM_T = ['Texture_Shape', 'DistortionTexture', 'Texture', 'GradientMap'];
const BEAM_VS = VS_LIB + /* glsl */ `
varying vec3 vObjO;
float fxSwell(float x){ float a = fract(fxSatV(x) + 0.5) * 2.0 - 1.0; return abs(a) * abs(a) * (3.0 - 2.0 * abs(a)); }
vec3 fxPosition(vec3 p){
  vObjO = iPos.xyz;                                                  // origen de l'objecte (o2 = cb0[3])
  float v = 1.0 - uv.y;                                              // V del joc (el GLB la porta girada)
  vec3 N = mix(normal, fxO2W(normal), u_Use_LocalORWorldNormal);      // normal local SENSE girar, o de món (asm 109-111)
  float sw = fxSwell((1.0 - v) * u_BeamEnd_Swell_Width + u_BeamEnd_Swell_Offset) * iDyn.w
           + fxSwell(v * u_BeamStart_Swell_Width + u_BeamStart_Swell_Offset) * iDyn.z;
  float m = fxSatV((1.0 - 2.0 * abs(v - 0.5)) * 5.0);
  float w1 = sin(v * u_WPO_UV1.y + uTime * u_WPO_Speed.y) * 0.5 + 1.0;
  float w2 = sin(uTime * u_WPO_Speed.y + v * u_WPO_UV2.y) * 0.5 + 1.0;
  vec3 o = N * sw + N * (w1 * w2 * iDyn.y * m);                     // sumat a la posició de MÓN (asm 134, 148)
  return p + fxW2O(o);
}
`;
reg(BEAM, inp => ({
  uniforms: uni(inp, BEAM_D, BEAM_T),
  vertexChunk: BEAM_VS,
  fragmentShader: frag('varying vec3 vObjO;', /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime;
  float sh = fxPw(fxS(t_Texture_Shape, uv * u_UV_Shape + u_UV_Shape_Offset + T * u_Scrolling_Shape).r, u_ShapePower) * u_ShapeMultiplier;
  float dp = T * u_DistortionPanSpeed;
  float d1 = fxS(t_DistortionTexture, uv * u_DistortionUV + dp).r;
  float d2 = fxS(t_DistortionTexture, uv * u_DistortionUV + 0.9 * dp).r;
  vec2 dist = (vec2(d1, d2) * 2.0 - 1.0) * u_Distortion;
  vec3 st = sh * fxS(t_Texture, uv * u_UV + dist + u_PositionOffset * vDyn.x + T * u_UVSpeed).rgb;
  float v = mix(st.r, 1.0 - st.r, u_Inverse_Texture);
  float lum = fxLum(st);
  float a0 = mix(v, lum, u_Use_RGB);
  float o1 = fxSs(u_Opacity_SmoothStep.x, u_Opacity_SmoothStep.y, a0);
  float p = fxPw(vColor.a, u_Opacity_Power);
  float ero = fxSs(p + u_AlphaErosionSmoothness, p - u_AlphaErosionSmoothness, a0);
  float op = mix(o1, ero, u_UseAlphaErosion);
  float k = mix(p, 1.0, u_UseAlphaErosion);                          // sense erosió: × alfa^potència
  k = mix(k, k * fxSs(0.0, 1.0, uv.y - (2.0 * vColor.a - 1.0)), u_Use_GradientScrollForAlpha);
  float nf = fxSat((length(vObjO - cameraPosition) - u_NearCameraFadeFalloffMin) * fxInv(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin));
  k *= mix(1.0, nf, u_UseNearCameraFade);                            // × soft depth (=1)
  float alpha = k * op;
  if (alpha - u_ClipTest < 0.0) discard;
  vec3 g = fxClampLod(t_GradientMap, vec2(fxPw(v, u_GradientMap_Input_Power), 0.0)).rgb * (v * u_GradientMap_Emissive_Premult);
  vec3 col = mix(g, st * (lum * u_RGB_Emissive_Premult), u_Use_RGB);
  col = mix(col * vColor.a, col * vColor.rgb, u_Use_RGB_VertexColor);
  gl_FragColor = vec4(max(col, 0.0), max(alpha, 0.0));               // × FadeOpacity (=1)
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(BEAM, 'ST_FOR', 'BlendStateID 0, RasterizerStateID 0, DepthStateID 6; STI igual amb COLOR5 = Dyn, COLOR4 = color'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 3. VFX_Model_VAT_RBD_01 (fireball: trossos de terra que salten). VAT de cos rígid (Houdini RBD): per a cada tros,
//    rotació (quaternió, 2 textures) al voltant del PIVOT (guardat al COLOR de vèrtex) + translació (PositionTex),
//    fila = fotograma, columna = tros (UV1), dos fotogrames barrejats. FOR_0_vs.asm llegit sencer; PS: part de
//    material llegida (1-340), PBR amb la llum de l'escena [I].
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const RBD = 'VFX_Model_VAT_RBD_01';
const RBD_D: Defaults = {
  '1_Pad_To_Power2': 0, UV1_or_UV2: 0, Speed: 0.25, Switch_UseDynParameter: 1, Frame_rate: 30, Frames: 32, Scale: 1,
  Switch_EnableOpacity: 0, _Use_VTForOutside: 0, Ramp_Speed: 0.05, Flip_Mask_Direction: 0,
  Use_Custom_Parameter_Direction_Value: 0, Length: 2, FlowMap_Tiling: 1, Direction_Strength: 0.2, Burn_Rate: 0.1, Reflectance: 0.5,
  Texture_Fade_Amount: 5, Use_Dissolve: 0, EmberSpread: 0.25, CONTROL_Colour: 0, Emissive_Burn_Intensity: 3,
  Emissive_Burn_Power: 1.5, _Use_MultOutsideWithColor: 0,
  '3_PaddedSize_XY': [1024, 1024], '2_ActivePixels_XY': [1024, 1024], '2_PivotMaxMin': [2.4245007, -0.9218871],
  '1_PositionMaxMin': [184.7, -292.8], Inside_UVTiling: [4, 4], Noise_Tiling: [1, 1], Flow_Direction: [1, 0.5],
  Mask_Direction: [0, 0, 1], WorldSource: [0, 0, 1], EmissiveColor: [1, 1, 1], Burn_Emissive_Colour: [0, 1, 2],
  Outside_ColorMult: [1, 0, 0.2242136],
};
const RBD_T = ['RotationlTexXYZ', 'RotationlTexW', 'PositionTexXYZ', 'Outside_basecolor', 'Inside_basecolor',
  'DetailNormalMap', 't7', 'Outside_emissivecolor', 'Inside_emissivecolor'];
const UV3_VS = /* glsl */ `
// UV3 del joc (TEXCOORD3 = cares INTERIORS dels trossos: uv3.x > 0): el renderitzador defineix FX_UV3 si la malla en porta
varying vec2 vUv3;
#if defined(FX_MESH) && defined(FX_UV3)
attribute vec2 uv3;
#define FX_UV3_SRC uv3
#else
#define FX_UV3_SRC vec2(0.0)
#endif
`;
const RBD_VS = VS_LIB + VAT_FETCH + UV3_VS + /* glsl */ `
varying vec3 vVatN;
varying vec3 vObjP;
vec3 fxPosition(vec3 p){
  vUv3 = FX_UV3_SRC;
  vObjP = p;
  vVatN = fxO2W(normal);
#ifdef FX_MESH
  // FOR_0_vs.asm 31-38: part útil de la textura i UV del tros (UV1; UV2 si UV1_or_UV2 = 1, no disponible → UV1)
  vec2 r = mix(u_3_PaddedSize_XY, u_2_ActivePixels_XY, u_1_Pad_To_Power2) / u_3_PaddedSize_XY;
  vec2 uvG = vec2(uv1.x, 1.0 - uv1.y) * r;                          // el GLB té la V girada (dae_glb.py): es desfà
  // 39-51: fase = temps·Speed o Dyn.x; fotograma A = ceil(f), B = A + 1 (fila = +1/Frames, sense escalar per r.y)
  float t = mix(uTime * u_Speed, iDyn.x, u_Switch_UseDynParameter);
  float f = fract(t * (u_Frame_rate / u_Frames)) * u_Frames;
  float vA = uvG.y + ceil(f) / u_Frames;
  float vB = vA + 1.0 / u_Frames;
  float fr = fract(f);
  // 52-54, 63-65: quaternió = (RotXYZ.rgb, RotW.r)·2 − 1   (_LinearWrapSampler, LOD 0, al centre del texel)
  vec4 qA = vec4(fxVat(t_RotationlTexXYZ, vec2(uvG.x, vA), u_fxVatCfg).rgb, fxVat(t_RotationlTexW, vec2(uvG.x, vA), u_fxVatCfg).r) * 2.0 - 1.0;
  vec4 qB = vec4(fxVat(t_RotationlTexXYZ, vec2(uvG.x, vB), u_fxVatCfg).rgb, fxVat(t_RotationlTexW, vec2(uvG.x, vB), u_fxVatCfg).r) * 2.0 - 1.0;
  // 55-58: pivot = COLOR.rgb · (max − min) + min  (2_PivotMaxMin en cm)
  vec2 pm = u_2_PivotMaxMin * 0.01;
  vec3 d = p - (color.rgb * (pm.x - pm.y) + pm.y);
  // 59-71, 78-93: gir al voltant del pivot: 2·cross(q, cross(q,d) + w·d), barreja A/B
  vec3 rot = mix(2.0 * cross(qA.xyz, cross(qA.xyz, d) + qA.w * d), 2.0 * cross(qB.xyz, cross(qB.xyz, d) + qB.w * d), fr);
  // 94-103: translació = mix(PosA, PosB)·(max − min) + min, (1_PositionMaxMin · Scale en cm)
  vec3 P = mix(fxVat(t_PositionTexXYZ, vec2(uvG.x, vA), u_fxVatCfg).rgb, fxVat(t_PositionTexXYZ, vec2(uvG.x, vB), u_fxVatCfg).rgb, fr);
  vec2 mm = u_1_PositionMaxMin * u_Scale * 0.01;
  // normal girada igual (el PS ho fa per píxel, FOR_1_ps.asm 222-266)
  vec3 n = normal;
  vec3 nr = mix(2.0 * cross(qA.xyz, cross(qA.xyz, n) + qA.w * n), 2.0 * cross(qB.xyz, cross(qB.xyz, n) + qB.w * n), fr);
  vVatN = fxO2W(normalize(n + nr));
  return p + rot + (P * (mm.x - mm.y) + mm.y);                      // 104: tot en espai d'objecte
#else
  return p;
#endif
}
`;
reg(RBD, inp => ({
  uniforms: { ...uni(inp, RBD_D, RBD_T), u_fxVatCfg: { value: vatCfg(inp.textures.PositionTexXYZ) },
    u_fxBBoxMin: { value: new THREE.Vector3(-1, -1, -1) }, u_fxBBoxMax: { value: new THREE.Vector3(1, 1, 1) } },
  vertexChunk: RBD_VS,
  fragmentShader: frag('varying vec3 vVatN;\nvarying vec3 vObjP;\nvarying vec2 vUv3;', /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime;
  // 69-84: opacitat per tramat: visible si Dyn.y ≥ soroll (si Switch_EnableOpacity = 1)
  float vis = vDyn.y >= fxDither() ? 1.0 : 1.0 - u_Switch_EnableOpacity;
  vec4 ob = fxS(t_Outside_basecolor, uv);                      // (textura virtual Outside_VT: no, _Use_VTForOutside omès)
  vec2 uvIn = fxDX(vUv3) * u_Inside_UVTiling;
  vec4 ib = fxS(t_Inside_basecolor, uvIn);
  float op = vis * ob.a * ib.a;
  // 146-193: dissolució opcional (Use_Dissolve): rampa + direcció dins la capsa + soroll amb flux
  float ramp = fract(mix(T * u_Ramp_Speed, vDyn.z, u_Switch_UseDynParameter)) * 2.5 - 1.5;
  vec3 bb = (vObjP - u_fxBBoxMin) / (u_fxBBoxMax - u_fxBBoxMin);    // cb0[6..7] = capsa de l'objecte [I]
  bb = mix(bb, 1.0 - bb, u_Flip_Mask_Direction);
  vec3 dir = mix(u_Mask_Direction, normalize(u_WorldSource), u_Use_Custom_Parameter_Direction_Value); // (WorldSource a objecte: omès [I])
  float dm = (1.0 - dot(bb, dir)) / u_Length;
  vec3 fl3 = fxS(t_DetailNormalMap, uv * u_FlowMap_Tiling).gba * 2.0 - 1.0;
  vec2 flow = normalize(vec3(fl3.z, fl3.y, -fl3.x)).xy * u_Flow_Direction;
  float ph = fract(T * u_Burn_Rate);
  vec2 un = uv * u_Noise_Tiling;
  float n1 = fxS(t_t7, un + flow * ph * u_Direction_Strength).r;
  float n2 = fxS(t_t7, un + flow * fract(T * u_Burn_Rate + 0.5) * u_Direction_Strength).r;
  float nn = mix(n1, n2, abs(2.0 * ph - 1.0));
  vec3 nz = fxS(t_t7, uv * 0.01 + nn).rgb;
  vec4 dz = vec4(nz.x, nz.x, nz.y, nz.z) * u_Texture_Fade_Amount + dm + ramp;
  op = mix(op, op * fxSat(dz.x), u_Use_Dissolve);
  if (op < 0.5) discard;                                             // 194-197: tall a 0,5 (× FadeOpacity)
  float inside = ceil(vUv3.x);                                       // 200: cares interiors
  vec3 E = mix(fxS(t_Outside_emissivecolor, uv).rgb, fxS(t_Inside_emissivecolor, uvIn).rgb, inside);
  // 203-220: vora de cremat: LUT del motor t124 (cos negre [I] → aproximada) × color, potència, × Use_Dissolve
  vec3 bd = min(dz.yzw, 1.0 - dz.yzw) - 0.5;
  float kb = fxSat(1.0 - length(bd) / u_EmberSpread);
  vec3 lut = vec3(1.0, 0.45, 0.12) * kb * kb;
  lut = mix(lut, lut * u_Burn_Emissive_Colour, u_CONTROL_Colour);
  vec3 burn = fxPw3(lut * u_Emissive_Burn_Intensity, u_Emissive_Burn_Power) * u_Use_Dissolve;
  vec3 emi = E * u_EmissiveColor + burn;                             // 221
  // 309-312: color base
  vec3 base = mix(ob.rgb, ob.rgb * u_Outside_ColorMult, u_Use_MultOutsideWithColor);
  base = mix(base, ib.rgb, inside);
  vec3 pm = mix(${physAt(inp, 'Outside_physicalmap', 'fxDX(uv)')}, ${physAt(inp, 'Inside_physicalmap', 'fxDX(uvIn)')}, inside);
  vec3 N = normalize(vVatN);
  N = inside > 0.5 ? fxNormalMap(N, fxDX(uvIn), ${nrmAt(inp, 'Inside_normalmap', 'fxDX(uvIn)')}, 1.0) : fxNormalMap(N, fxDX(uv), ${nrmAt(inp, 'Outside_normalmap', 'fxDX(uv)')}, 1.0);
  vec3 col = fxPbr(base, pm.x, pm.y, u_Reflectance, pm.z, N) + emi;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`),
  blend: 'alphatest',
  twoSided: true,
  depthWrite: true,
  scene: true,
  font: FONT(RBD, 'ST_FOR', 'BlendStateID 7 (opac, tall 0,5), RasterizerStateID 0, DepthStateID 5; VAT amb texelFetch; cal UV3 (FX_UV3) per a les cares interiors'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 4. VFX_Model_VAT_AlphaTest_Fluid_01 (acid_arrow i el seu esquitx; ParticleSystem amb malla → STI). VAT de fluid
//    (Houdini): la posició de repòs es DESCARTA; posició = PosTex a (UV0, fila del fotograma), un sol fotograma
//    (sense barreja). PS: opacitat per tramat (CdTex), emissiu per GradientMap[CdTex.r], albedo il·luminat.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const FLUID = 'VFX_Model_VAT_AlphaTest_Fluid_01';
const FLUID_D: Defaults = {
  '6_Pad_To_Power2': 0, WorldPositionTimeOffsetDivide: 10, Switch_WorldPositionTimeOffset: 0, '2_Frame_rate': 32,
  '1_FrameRange': 128, Dynamic_or_GPUTime: 0, Pos_MaxMin_Scale: 1, Opacity_Use_DypY: 0, OpacityFresnel_Intensity: 2,
  OpacityFresnel_Power: 2, Enable_OpacityFresnel: 0, Enable_Opacity: 0, Emissive_GradientMap_Input_pow: 1,
  Emissive_GradientMap_is_BC4: 0, Enable_ParticleColor: 0, Emissive_Intensity: 1, Fresnel_Power: 0, Metal: 0, Reflectance: 0.5,
  Roughness: 0.2,
  '5_PaddedSize_XY': [1024, 1024], '4_ActivePixels_XY': [1024, 1024], '3_Position_MaxMin': [30.2971, -12.56272],
  CdTex_Opacity_R_or_G: [1, 0, 0], Albedo: [0.25, 0.25, 0.25],
};
const FLUID_T = ['NormalTex_XY', 'PosTex', 'CdTex_ZW', 'Emissive_GradientMap'];
const FLUID_VS = VS_LIB + VAT_FETCH + /* glsl */ `
varying vec3 vVatN;
varying vec2 vVatUV;
vec3 fxPosition(vec3 p){
  // STI_FOR_0_vs.asm 30-57 (= FOR_0_vs.asm 41-64)
  vec2 r = mix(u_5_PaddedSize_XY, u_4_ActivePixels_XY, u_6_Pad_To_Power2) / u_5_PaddedSize_XY;
  vec2 uvG = vec2(uv.x, 1.0 - uv.y) * r;                            // UV0 del joc (V del GLB desfeta)
  float tofs = dot(iPos.xyz, vec3(1.0)) / u_WorldPositionTimeOffsetDivide * u_Switch_WorldPositionTimeOffset;
  float t = fract((tofs + uTime) * (u_2_Frame_rate / u_1_FrameRange));
  t = fract(mix(iDyn.x, t, u_Dynamic_or_GPUTime));                   // (t − Dyn.x)·Dynamic_or_GPUTime + Dyn.x
  float row = (ceil(t * u_1_FrameRange) / u_1_FrameRange + 1.0 / u_1_FrameRange) * r.y + uvG.y;
  vVatUV = vec2(uvG.x, row);
  // 58-64: posició = PosTex·(max − min) + min   (_PointWrapSampler, LOD 0); 65-83: la de repòs es descarta
  vec2 mm = u_3_Position_MaxMin * u_Pos_MaxMin_Scale;
  vec3 P = fxVat(t_PosTex, vVatUV, u_fxVatCfg).rgb * (mm.x - mm.y) + mm.y;
  // 59-60, 99-119: normal = NormalTex.rgb·2 − 1 (BC5: B = 0 → z = −1, com al joc), girada amb l'objecte
  vec3 n = fxVat(t_NormalTex_XY, vVatUV, u_fxVatCfgN).rgb * 2.0 - 1.0;
  vVatN = fxO2W(normalize(n));
  return P;
}
`;
reg(FLUID, inp => ({
  uniforms: { ...uni(inp, FLUID_D, FLUID_T), u_fxVatCfg: { value: vatCfg(inp.textures.PosTex) },
    u_fxVatCfgN: { value: vatCfg(inp.textures.NormalTex_XY) }, u_fxVatCfgC: { value: vatCfg(inp.textures.CdTex_ZW) } },
  vertexChunk: FLUID_VS,
  fragmentShader: frag('varying vec3 vVatN;\nvarying vec2 vVatUV;\n' + VAT_FETCH, /* glsl */ `
  // STI_FOR_1_ps.asm 52-61: N·V
  vec3 N = normalize(vVatN);
  float ndv = fxSat(dot(N, vViewDir));
  // 62-103: opacitat = CdTex·(R o G) ^ (Dyn.y?) , ≤ alfa, × (1 − Fresnel)
  vec3 cd = fxVat(t_CdTex_ZW, vVatUV, u_fxVatCfgC).rgb;
  float op = fxPwP(fxSat(dot(cd, u_CdTex_Opacity_R_or_G)), mix(1.0, vDyn.y, u_Opacity_Use_DypY));
  op = min(op, vColor.a);
  float frO = min(fxPwP(fxPwP(1.0 - ndv, vColor.a * u_OpacityFresnel_Intensity), u_OpacityFresnel_Power), 1.0);
  op *= 1.0 - u_Enable_OpacityFresnel * frO;
  // 104-123: tramat: visible si op ≥ soroll; si Enable_Opacity = 0 sempre visible
  float vis = op >= fxDither() ? 1.0 : 1.0 - u_Enable_Opacity;
  if (vis < 1.0) discard;
  // 124-136: emissiu
  vec3 g = fxClampLod(t_Emissive_GradientMap, vec2(min(fxPw(cd.r, u_Emissive_GradientMap_Input_pow), 1.0), 0.0)).rgb;
  g = mix(g, g.rrr, u_Emissive_GradientMap_is_BC4);
  vec3 emi = g * mix(vec3(1.0), vColor.rgb, u_Enable_ParticleColor) * u_Emissive_Intensity;
  // 137-145: albedo × (1 − N·V)^Fresnel_Power; la resta és el PBR del joc → amb la llum de l'escena [I]
  vec3 base = u_Albedo * min(fxPwP(1.0 - ndv, u_Fresnel_Power), 1.0);
  vec3 col = fxPbr(base, u_Metal, u_Roughness, u_Reflectance, 1.0, N) + emi;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`),
  blend: 'alphatest',
  twoSided: true,
  depthWrite: true,
  scene: true,
  font: FONT(FLUID, 'STI_FOR', 'BlendStateID 7 (opac per tramat), RasterizerStateID 0, DepthStateID 5; VAT amb texelFetch; PBR amb la llum de l\'escena [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 5. VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_AlphaErosion_Flipbook_01 (greix que esclata). VS: desplaçament
//    vectorial (Displace_Map.rgb − 0,5)·2 · Dyn.y d'un flipbook X×Y amb dos fotogrames barrejats. PS: opacitat per
//    tramat (G del flipbook), emissiu = smoothstep(G)·A·color, PBR amb la llum de l'escena [I].
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const FLIP = 'VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_AlphaErosion_Flipbook_01';
const FLIP_D: Defaults = {
  Displace_AnimSpeed: 1, UseDyn_X: 0, Use_AO: 1, Reflectance: 0.5,
  Displace_XYFrames: [6, 6], Emissive_FromDisp_Smoothstep: [0.01, 0.8], Base_Texture_Scale: [0.5, 0.5],
};
const FLIP_T = ['Displace_Map', 'Displace_NM', 'BaseColor', 'Physical'];
/** cel·la del flipbook com al joc (FOR_0_vs.asm 56-65): fmod amb signe, truncat; UV del joc (V avall) → UV de three */
const FLIPBOOK_FN = /* glsl */ `
float fxSFracF(float x){ float f = fract(abs(x)); return x >= -x ? f : -f; }
vec2 fxTrunc2(vec2 x){ return sign(x) * floor(abs(x)); }
vec2 fxFbUv(float F, vec2 uvThree, vec2 XY){
  float F2 = F + 1e-5;
  vec2 c = fxTrunc2(vec2(fxSFracF(F2 / XY.x), fxSFracF(F2 / XY.x / XY.y)) * XY);
  vec2 g = (c + vec2(uvThree.x, 1.0 - uvThree.y)) / XY;     // GLB: V girada (dae_glb.py) i textura amb flipY
  return vec2(g.x, 1.0 - g.y);
}
`;
const FLIP_VS = VS_LIB + FLIPBOOK_FN + /* glsl */ `
vec3 fxPosition(vec3 p){
  float F = mix(uTime * u_Displace_AnimSpeed, iDyn.x, u_UseDyn_X);  // 37-40 (el desfasament aleatori per instància × 0)
  vec3 A = textureLod(t_Displace_Map, fxFbUv(F, uv, u_Displace_XYFrames), 0.0).rgb;
  vec3 B = textureLod(t_Displace_Map, fxFbUv(F + 1.0, uv, u_Displace_XYFrames), 0.0).rgb;
  vec3 d = (mix(A, B, fract(F)) - 0.5) * 2.0;                       // 80-85
  return p + d * iDyn.y;                                            // 86-91: en espai d'objecte (× matriu), × Dyn.y
}
`;
reg(FLIP, inp => ({
  uniforms: uni(inp, FLIP_D, FLIP_T),
  vertexChunk: FLIP_VS,
  fragmentShader: frag(FLIPBOOK_FN, /* glsl */ `
  float F = mix(uTime * u_Displace_AnimSpeed, vDyn.x, u_UseDyn_X);  // FOR_1_ps.asm 13-25
  vec4 A = texture2D(t_Displace_Map, fxFbUv(F, vUv, u_Displace_XYFrames));
  vec4 B = texture2D(t_Displace_Map, fxFbUv(F + 1.0, vUv, u_Displace_XYFrames));
  float fr = fract(F);
  float g = mix(A.g, B.g, fr), a = mix(A.a, B.a, fr);              // 26-30
  float op = fxSs(0.0, 1.0, (2.0 * (g - 0.5) - 0.01) * 25.0) * vColor.a;   // 31-37
  if (op < fxDither()) discard;                                     // 38-56: tramat
  float em = fxSs(u_Emissive_FromDisp_Smoothstep.x, u_Emissive_FromDisp_Smoothstep.y, 2.0 * g - 1.0) * a;  // 57-64
  vec3 emi = em * vColor.rgb;                                       // 65
  vec2 buv = fxDX(vUv) * u_Base_Texture_Scale;                            // 85-87
  vec3 base = fxS(t_BaseColor, buv).rgb;
  vec3 pm = ${physAt(inp, 'Physical', 'fxDX(buv)')};
  float ao = mix(1.0, a, u_Use_AO);                                 // 88-89
  // 66-84: normal = Displace_NM del flipbook, fotogrames barrejats
  vec2 n = mix(${nrmAt(inp, 'Displace_NM', 'fxFbUv(F, vUv, u_Displace_XYFrames)')}, ${nrmAt(inp, 'Displace_NM', 'fxFbUv(F + 1.0, vUv, u_Displace_XYFrames)')}, fr);
  vec3 col = fxPbr(base, pm.x, pm.y, u_Reflectance, ao, fxNormalMap(normalize(vNormal), vUv, n, 1.0)) + emi;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  ${DBG === 'flip_e' ? 'gl_FragColor = vec4(emi, 1.0);' : DBG === 'flip_c' ? 'gl_FragColor = vec4(vColor.rgb * 0.1, 1.0);' : DBG === 'flip_l' ? 'gl_FragColor = vec4(base * (1.0 - metal) * ao * fxLight(vNormal), 1.0);' : ''}
`),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  scene: true,
  font: FONT(FLIP, 'ST_FOR', 'BlendStateID 7, RasterizerStateID 1, DepthStateID 5; tall per tramat; PBR amb la llum de l\'escena [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 6. VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_Vertex_AlphaErosion_UVDistortion_01 (bombolles de greix).
//    VS: WPO per la normal local × WPOMap × vores × Dyn.w × WPO_Enable. PS: erosió dura (ErosionMap × R del color de
//    vèrtex de la malla ≥ 1 − alfa·GlobalOpacity), emissiu de Fresnel opcional, albedo il·luminat.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const GOO = 'VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_Vertex_AlphaErosion_UVDistortion_01';
const GOO_D: Defaults = {
  WPO_Enable: 0, GlobalOpacity: 1, Use_Triplanar_Erosion: 0, VertexColor_Threshold: 0, Emissive_FresnelPower: 1,
  _Emissive_Inv_Fresnel: 0, _Emissive_Use_Fresnel: 0, _Emissive_GM_Pre_Pow: 1, _Emissive_GM_Post_Pow: 1,
  _Emissive_Use_GradientMap: 0, Use_EmissiveColor: 0, _Use_ColorAsBaseColor: 0, Reflectance: 0.5,
  WPO_UV: [2, 2], WPO_UV_Scrolling: [0, 0.1], WPO_Gradient_Smoothstep_X: [0, 1], WPO_Gradient_Smoothstep_Y: [0, 1],
  Erosion_Tiling: [1, 1], Erosion_UV_Scrolling: [0, 0], PBR_UV: [2, 2], PBR_UV_Scrolling: [0, 0.1],
  WPOAmount: [1, 1, 1], Erosion_Triplanar_Scale: [1, 1, 1], BaseColor_Color: [1, 1, 1],
};
const GOO_T = ['WPOMap', 'ErosionMap', 'Normal', 'Emissive_GradientMap', 'BaseColor', 'Physical'];
const GOO_VS = VS_LIB + /* glsl */ `
varying vec3 vObjP;
float fxSsV(vec2 r, float x){ float t = fxSatV((x - r.x) / (r.y - r.x)); return t * t * (3.0 - 2.0 * t); }
vec3 fxPosition(vec3 p){
  vObjP = p;
  float w = fxSL(t_WPOMap, fxDX(uv) * u_WPO_UV + uTime * u_WPO_UV_Scrolling, 0.0).r;   // FOR_0_vs.asm 26-31
  vec2 e = abs(fract(uv + 0.5) * 2.0 - 1.0);                                           // 32-44
  float m = fxSsV(u_WPO_Gradient_Smoothstep_X, e.x) * fxSsV(u_WPO_Gradient_Smoothstep_Y, e.y);
  vec3 o = normal * w * u_WPOAmount * m * iDyn.w * u_WPO_Enable;                       // normal local sense girar
  return p + fxW2O(o);                                                                 // sumat en món
}
`;
reg(GOO, inp => ({
  uniforms: uni(inp, GOO_D, GOO_T),
  vertexChunk: GOO_VS,
  fragmentShader: frag('varying vec3 vObjP;', /* glsl */ `
  // FOR_1_ps.asm 2-26: UV d'erosió (planar; triplanar per l'eix dominant de la normal [parcial, I])
  vec2 uvE = fxDX(vUv) * u_Erosion_Tiling + uTime * u_Erosion_UV_Scrolling;
  vec3 an = abs(normalize(vNormal));
  vec3 tp = vObjP * u_Erosion_Triplanar_Scale;
  vec2 uvT = an.x > an.y && an.x > an.z ? tp.yz : (an.y > an.z ? tp.xz : tp.xy);
  uvE = mix(uvE, uvT, u_Use_Triplanar_Erosion);
  float th = 1.0 - vColor.a * u_GlobalOpacity;                    // 5
  float e = fxS(t_ErosionMap, uvE).r * MESH_COLOR.r;        // 27-28: × R del color de vèrtex de la malla
  float op = e >= th ? 1.0 : MESH_COLOR.r * u_VertexColor_Threshold;   // 29-33
  if (op < 0.5) discard;                                          // 34-37
  // 38-85: emissiu de Fresnel amb la normal del mapa
  vec2 puv = fxDX(vUv) * u_PBR_UV + uTime * u_PBR_UV_Scrolling;
  vec3 N = fxNormalMap(normalize(vNormal), fxDX(puv), ${nrmAt(inp, 'Normal', 'fxDX(puv)')}, 1.0);
  float ndv = fxSat(dot(N, vViewDir));
  float f = min(fxPwP(1.0 - ndv, vDyn.x * u_Emissive_FresnelPower), 1.0);
  f = u_Emissive_Inv_Fresnel >= 0.01 ? 1.0 - f : f;
  f = u_Emissive_Use_Fresnel >= 0.01 ? f : 1.0;
  vec3 g = fxPw3(fxClampLod(t_Emissive_GradientMap, vec2(min(fxPwP(f, u_Emissive_GM_Pre_Pow), 1.0), 0.0)).rgb, u_Emissive_GM_Post_Pow);
  vec3 emi = (u_Emissive_Use_GradientMap >= 0.01 ? vColor.rgb * g : f * vColor.rgb) * u_Use_EmissiveColor;
  // 92-97: albedo
  vec3 base = mix(fxS(t_BaseColor, puv).rgb, u_BaseColor_Color, u_Use_ColorAsBaseColor);
  vec3 pm = ${physAt(inp, 'Physical', 'fxDX(puv)')};
  vec3 col = fxPbr(base, pm.x, pm.y, u_Reflectance, pm.z, N) + emi;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  scene: true,
  font: FONT(GOO, 'ST_FOR', 'BlendStateID 7 [I: .lsj no trobat], tall 0,5; cal el color de vèrtex de la malla; triplanar aproximat; PBR amb la llum de l\'escena [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 8. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Triplanar_UVDistortion_Fresnel_DepthBlendHighlight_ScreenColor_01
//    (cúpula: fireball, stinking cloud, frightful presence). Opacitat = Fresnel limitat [min,max] (× escombrat
//    vertical opcional) × alfa; color = (max(Fresnel, soroll triplanar distorsionat, contacte) + color d'ESCENA
//    del darrere)^EmissivePower × Emissive_Color. El color d'escena es llegeix desplaçat (Distortion_Axis ×
//    Disortion_Amount [V que hi són] × el soroll [I]).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const TRI = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Triplanar_UVDistortion_Fresnel_DepthBlendHighlight_ScreenColor_01';
const TRI_D: Defaults = {
  Opacity_Fresnel_Power: 1, Opacity_Clamp_Min: 0, Opacity_Clamp_Max: 1, DirectionalWipe_Softness: 0.1,
  DirectionalWipe_Enable: 0, UseLocalNormal: 0, BlendContrast: 1, Tiling: 1, Tiling_disto: 1, DistortionIntensity: 0,
  Emissive_Fresnel_Power: 1, Emissive_Power: 1, Emissive_Brightness: 1,
  Opacity_DepthDifference_Distance: 0.5, Emissive_DepthDifference_Contrast: 1, Disortion_Amount: 0,
  ScrollingSpeed: [0, 0], Emissive_Color: [1, 1, 1], Distortion_Axis: [1, 0],
};
const TRI_T = ['DistortionTexture', 'MainTexture'];
reg(TRI, inp => ({
  uniforms: { ...uni(inp, TRI_D, TRI_T),
    u_fxWipeY: { value: new THREE.Vector2(0, 1) } },                 // cb0[4].y / cb0[5].y: Y mín/màx de l'objecte [I]
  vertexChunk: 'varying vec3 vObjP;\nvarying vec3 vObjN;\nvec3 fxPosition(vec3 p){ vObjP = p; vObjN = normal; return p; }\n',
  fragmentShader: frag('varying vec3 vObjP;\nvarying vec3 vObjN;', /* glsl */ `
  vec3 N = normalize(vNormal);
  float omv = 1.0 - min(abs(dot(N, vViewDir)), 1.0);              // FOR_1_ps.asm 2-16
  float op = clamp(fxPwP(omv, u_Opacity_Fresnel_Power), u_Opacity_Clamp_Min, u_Opacity_Clamp_Max);   // 17-20
  float wy = (vWorldPos.y - u_fxWipeY.x) / max(abs(u_fxWipeY.y - u_fxWipeY.x), 1e-5) - (1.0 - vColor.a);
  float wipe = min(fxSs(0.0, u_DirectionalWipe_Softness, wy), 1.0);                                   // 21-33
  op = mix(op, op * wipe, u_DirectionalWipe_Enable) * vColor.a;   // 34-37 (× FadeOpacity)
  // 39-60: pesos triplanars (normal de món o local)^BlendContrast normalitzats
  vec3 n = mix(N, normalize(vObjN), u_UseLocalNormal);
  vec3 w = fxPw3(n, u_BlendContrast);
  w /= dot(w, vec3(1.0));
  // 61-77: tres projeccions de la posició LOCAL, cadascuna distorsionada pel seu soroll
  vec3 P = vObjP;
  vec2 sc = uTime * u_ScrollingSpeed;
  vec3 Pd = P * u_Tiling_disto;
  float mx = fxS(t_MainTexture, fxS(t_DistortionTexture, Pd.zy).r * u_DistortionIntensity + sc + P.zy * u_Tiling).r;
  float my = fxS(t_MainTexture, fxS(t_DistortionTexture, Pd.xz).r * u_DistortionIntensity + sc + P.xz * u_Tiling).r;
  float mz = fxS(t_MainTexture, fxS(t_DistortionTexture, Pd.xy).r * u_DistortionIntensity + sc + P.xy * u_Tiling).r;
  float t = fxSs(0.0, 1.0, (w.x * mx + w.y * my + w.z * mz) * 0.8);                                 // 75-81
  // 44-52: ressaltat on toca la geometria (distància i contrast del material) [I la fórmula]
  float gap = fxSceneGap();
  float dd = gap < 0.0 ? 0.0 : fxPwP(clamp(1.0 - gap / max(u_Opacity_DepthDifference_Distance, 1e-3), 0.0, 1.0), u_Emissive_DepthDifference_Contrast);
  float e = max(fxPwP(omv, u_Emissive_Fresnel_Power), max(t, dd)); // 82-85
  vec3 scr = uFxHasScene > 0.5 ? fxSceneAt(u_Distortion_Axis * u_Disortion_Amount * t) : vec3(0.0);   // 86-88: color d'escena (t29)
  vec3 col = fxPw3(fxSat3(e + scr), u_Emissive_Power) * u_Emissive_Color * u_Emissive_Brightness * vColor.rgb;  // 89-96
  gl_FragColor = vec4(max(col, 0.0), max(op, 0.0));
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(TRI, 'ST_FOR', 'BlendStateID 0, RasterizerStateID 1, DepthStateID 6; desplaçament del color d\'escena i contacte de profunditat [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 10. BASE_AlphaTest_FX_VT (fulles, runa). No és VFX_: el joc el pinta a les passades deferred (ST_DEF/ST_DEP), no
//     a FOR. Tall a 0,5 per l'alfa de BaseColor (capes.md, ST_DEP ps 107-111) + PBR amb la llum de l'escena. Els mapes
//     venen de la textura virtual del material (export_fx.py: BaseColor, NormalMap, PhysicalMap = capes 0, 1 i 2).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
reg('BASE_AlphaTest_FX_VT', inp => ({
  uniforms: uni(inp, { Reflectance: 0.5 }, ['BaseColor']),
  fragmentShader: frag('', /* glsl */ `
  vec4 bm = texture2D(t_BaseColor, vUv);
  if (bm.a < 0.5) discard;
  vec3 pm = ${physAt(inp, 'PhysicalMap', 'vUv')};
  vec3 N = fxNormalMap(normalize(gl_FrontFacing ? vNormal : -vNormal), vUv, ${nrmAt(inp, 'NormalMap', 'vUv')}, 1.0);
  gl_FragColor = vec4(fxPbr(bm.rgb * vColor.rgb, pm.x, pm.y, u_Reflectance, pm.z, N), 1.0);
`),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  scene: true,
  font: 'BASE_AlphaTest_FX_VT ST_DEF/ST_DEP [V tall 0,5 segons capes.md]; PBR amb la llum de l\'escena [I]',
}));
