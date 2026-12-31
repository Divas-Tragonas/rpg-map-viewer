/**
 * Grup «malles2»: famílies de materials de MALLES d'efecte de BG3 (component `Model` i `ParticleSystem` amb malla)
 * que encara faltaven (ronda 2). Traduït dels shaders compilats del joc `<font>_ST_FOR_DX11.bshd` (Model) i
 * `<font>_STI_FOR_DX11.bshd` (partícules de malla), desassemblats amb `tools/divas3d/vfx_shader.py`
 * (fitxers a `WORK/build/shaders/<font>/{FOR,STI_FOR}_{0_vs,1_ps}.asm`). Informe complet, amb les línies de cada
 * afirmació: `D:\DIVAS\magies-out\shaders\malles2.md`.
 *
 * Convencions comunes (llegides als .asm; vegeu l'informe §0):
 *  - cb1 del Model: `_MeshVertexColor` = color del component → `vColor` (a l'STI és el color d'instància, també
 *    `vColor`); `DynamicParameter` → `vDyn` (a l'STI, paràmetre dinàmic d'instància). cb13[0].x = `uTime`.
 *  - cb0[0..3] = matriu objecte→món (files = eixos de l'objecte amb escala); cb0[4].y = FadeOpacity (aquí 1).
 *  - Color de vèrtex de la MALLA: només el fan servir les famílies que ho diuen (VertexAlpha, VC, Add_Vertex_Colour);
 *    el vertexChunk el separa de `vColor` (vegeu `meshChunk`, igual que malles.ts).
 *  - Mapes normals: el joc els llegeix com `(a, g, b)` (X a l'alfa, BC3) i la base de tangents ve del QTangent del
 *    vèrtex. L'app no té tangents: es fa servir una base per derivades de pantalla [I].
 *  - S'ometen: boira volumètrica (t24), llum ambient/SH (t25/cb6), refracció d'escena (t29), soft depth (t30 → 1) i
 *    el cas `cb13[0].y ≠ 0` (mode del motor que pinta negre) [I].
 *  - `log`/`exp` del DXBC són en base 2: `fxPow(x, e) = exp2(log2(max(|x|, 1e-4)) · e)`, com el joc.
 */
import * as THREE from 'three';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { nrmAt, physAt } from './maps';
import { FX_DX_GLSL, FX_SEAM_GLSL } from './sample';

// ───────────────────────── ajudants TS ─────────────────────────

/** Paràmetres d'una família: escalars i vectors amb el valor per defecte del material font, i textures. */
interface ParamDefs {
  s: Record<string, number>;
  v: Record<string, number[]>;
  t: string[];
}

/** nom GLSL com el renderitzador (material.ts `glslName`): treu els `_` inicials i col·lapsa `__` */
const san = (n: string) => n.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '').replace(/__+/g, '_');

function vecU(a: number[]): THREE.Vector2 | THREE.Vector3 | THREE.Vector4 {
  if (a.length === 2) return new THREE.Vector2(a[0], a[1]);
  if (a.length === 3) return new THREE.Vector3(a[0], a[1], a[2]);
  return new THREE.Vector4(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0);
}

const glslType = (n: number) => (n === 2 ? 'vec2' : n === 3 ? 'vec3' : 'vec4');

/** declaracions GLSL (el renderitzador les torna a posar; aquí només per llegibilitat) */
function declare(d: ParamDefs): string {
  const out: string[] = [];
  for (const k of Object.keys(d.s)) out.push(`uniform float u_${san(k)};`);
  for (const [k, v] of Object.entries(d.v)) out.push(`uniform ${glslType(v.length)} u_${san(k)};`);
  for (const k of d.t) out.push(`uniform sampler2D t_${san(k)};`);
  return out.join('\n');
}

/**
 * Valors: els del material de l'efecte o, si no hi són, els per defecte del material font (com el joc).
 * `has`: textures de les quals cal saber si hi són (`u_fxHas_<nom>` = 1/0), p. ex. mapes normals (la blanca que
 * posa el renderitzador no és un normal pla).
 */
function uniformsOf(inp: FxMatInput, d: ParamDefs, has: string[] = []): Record<string, THREE.IUniform> {
  const u: Record<string, THREE.IUniform> = {};
  for (const [k, def] of Object.entries(d.s)) u[`u_${san(k)}`] = { value: inp.scalars[k] ?? def };
  for (const [k, def] of Object.entries(d.v)) {
    const got = inp.vectors[k];
    u[`u_${san(k)}`] = { value: vecU(def.map((x, i) => (got && got[i] !== undefined ? got[i] : x))) };
  }
  for (const k of d.t) {
    const tex = inp.textures[k] ?? null;
    if (tex) u[`t_${san(k)}`] = { value: tex };
  }
  for (const k of has) u[`u_fxHas_${san(k)}`] = { value: inp.textures[k] ? 1 : 0 };
  return u;
}

/**
 * Color de vèrtex de la malla separat del color del component (com malles.ts): el VERTEX comú fa
 * `vColor = iColor * color` amb FX_MESH, però aquests shaders del joc no multipliquen pel color de vèrtex (no tenen
 * COLOR a l'entrada del VS, [V]); els que el fan servir el llegeixen a part (`MESH_COLOR`).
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

function reg(name: string, f: (inp: FxMatInput) => FxMatSpec): void {
  registerFamily(name, (inp: FxMatInput): FxMatSpec => {
    const s = f(inp);
    return { ...s, vertexChunk: meshChunk(s.vertexChunk) };
  });
}

const FONT = (n: string, extra = '') => `${n}_ST_FOR_DX11.bshd (+STI_FOR) [V] — informe magies-out/shaders/malles2.md${extra ? ' · ' + extra : ''}`;

// ───────────────────────── GLSL comú ─────────────────────────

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

const LIB = /* glsl */ `${FX_SEAM_GLSL}${FX_DX_GLSL}
float fxSat(float x){ return clamp(x, 0.0, 1.0); }
vec3  fxSat3(vec3 x){ return clamp(x, 0.0, 1.0); }
float fxInv(float d){ return 1.0 / (abs(d) < 1e-6 ? (d < 0.0 ? -1e-6 : 1e-6) : d); }
// add / div 1/r / mul_sat (rampa lineal) i + mad -2,3 (smoothstep de HLSL)
float fxLs(float a, float b, float x){ return fxSat((x - a) * fxInv(b - a)); }
float fxSs(float a, float b, float x){ float t = fxLs(a, b, x); return t * t * (3.0 - 2.0 * t); }
// max |x|,1e-4 / log / mul / exp (potència del joc); fxPowP: max x,1e-4 sense abs
float fxPow(float x, float e){ return exp2(log2(max(abs(x), 1e-4)) * e); }
vec2  fxPow2(vec2 x, float e){ return exp2(log2(max(abs(x), vec2(1e-4))) * e); }
vec3  fxPow3(vec3 x, float e){ return exp2(log2(max(abs(x), vec3(1e-4))) * e); }
float fxPowP(float x, float e){ return exp2(log2(max(x, 1e-4)) * e); }
// ge / frc |x| / movc (part fraccionària amb signe)
float fxSFrac(float x){ float f = fract(abs(x)); return x >= -x ? f : -f; }
vec2  fxSFrac2(vec2 x){ return vec2(fxSFrac(x.x), fxSFrac(x.y)); }
float fxLum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// _DefaultClampSampler (s14), nivell 0: rampes i corbes
// (les textures es carreguen en mode repetició: es limita a mig texel de la vora, que si no barreja els dos extrems)
vec4 fxClamp0(sampler2D t, vec2 uv){ vec2 h = 0.5 / vec2(textureSize(t, 0)); return textureLod(t, clamp(fxDX(uv), h, 1.0 - h), 0.0); }
vec4 fxClamp(sampler2D t, vec2 uv){ vec2 h = 0.5 / vec2(textureSize(t, 0)); return texture2D(t, clamp(fxDX(uv), h, 1.0 - h)); }
/** base de tangents per derivades de pantalla (l'app no té tangents) [I]: columnes (T = +u, B = +v, N) */
mat3 fxTBN(vec3 N, vec3 p, vec2 uv){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 c2 = cross(dp2, N), c1 = cross(N, dp1);
  vec3 T = c2 * du1.x + c1 * du2.x;
  vec3 B = c2 * du1.y + c1 * du2.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  return mat3(T * k, B * k, N);
}
/** normal de món d'un mapa normal del joc, mostra RGBA: el joc fa n = normalize(2a-1, 2b-1, -(2g-1)) sobre
 *  (eix X del QTangent, normal, eix Y del QTangent) [V]; aquí X → T, -Y → B: el verd mira cap avall, com a fxTangent */
vec3 fxNmWorld(vec4 s, vec3 N){
  vec3 t = vec3(s.a, 1.0 - s.g, s.b) * 2.0 - 1.0;
  return normalize(fxTBN(N, vWorldPos, vUv) * t);
}
`;

/** funcions per als vertexChunk (el VS no porta LIB); transformació d'una instància de malla com el VERTEX comú */
const VS_LIB = /* glsl */ `${FX_DX_GLSL}
#ifdef FX_MESH
#define FX_UV1 uv1
#else
#define FX_UV1 uv
#endif
float fxPowV(float x, float p){ return exp2(log2(max(abs(x), 1e-4)) * p); }
float fxSsV(float a, float b, float x){ float t = clamp((x - a) / (abs(b - a) < 1e-6 ? 1e-6 : (b - a)), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
vec3 fxQr(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/** desplaçament en món → espai d'objecte de la instància (inversa de rotació, rotZ i escala) */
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
/** posició d'objecte → món (mode 1 del VERTEX comú) */
vec3 fxO2Wp(vec3 p){ return iPos.xyz + fxO2W(p * iScale.xyz); }
`;

function frag(params: string, body: string, extra = ''): string {
  return `${VARYINGS}\n${extra}\n${params}\n${LIB}\nvoid main(){\n${body}\n}\n`;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1. VFX_Model_AlphaTest_Unlit_Emissive_WPO_AlphaErosion_01 — raig del Lightning Bolt (partícules de malla, STI).
//    VS (FOR_0_vs.asm 33-146, STI_FOR_0_vs.asm 23-151): desplaçament = (soroll de textura RGB·2−1, dues capes, o
//    tres sinus sobre els eixos de l'objecte) × màscara per V × WPO_Mult × Dyn.x, a l'escala de la instància.
//    PS (FOR_1_ps.asm 19-53): tall d'alfa per erosió (llindar 1 − alfa del color), color emissiu pla.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const WPO_ERO = 'VFX_Model_AlphaTest_Unlit_Emissive_WPO_AlphaErosion_01';
const P0: ParamDefs = {
  s: { _Use_OneMinusWPOMaskUV: 0.0, _Use_WPOMaskIsTriangleWave: 0.0, _Use_WPOUseMask: 0.0, WPO_X_Speed: -12.0, _Use_TimeRandomWithMVC: 0.0, WPO_X_Tiling: 10.0, WPO_X_Sine: 3.0, WPO_Y_Speed: 15.0, WPO_Y_Tiling: 5.0, WPO_Y_Sine: 5.0, WPO_Z_Tiling: 5.0, WPO_Z_Sine: 3.0, _Use_WPOTexAdjustToObjSize: 0.0, WPOTex_Tex02_Mult: 1.0, _Use_WPOTexRandomMult: 0.0, WPOTex_Tex01_Mult: 0.5, _Use_WPOUseTextureInstead: 1.0, WPO_Mult: 0.01, SoftnessErosion: 1.0, _Use_Erosion: 1.0, _Use_EmissiveColorInsteadOfMVC: 0.0, Emissive_Mult: 1.0, MaskedGlow_Intensity: 1.0, _Use_MaskedGlow: 0.0 },
  v: { WPO_UVMaskSmoothStep: [0.0, 1.0], WPOTex_Tex02_Tiling: [0.0, 0.0015], WPOTex_Tex02_Speed: [0.0, -0.02], WPOTex_Tex02_RandomMultMinMax: [0.0, 1.0], WPOTex_Tex01_Tiling: [0.005, 0.01], WPOTex_Tex01_Speed: [-0.05, -0.09], WPOTex_Tex01_RandomMultMinMax: [0.0, 1.0], ErosionMap_UV: [1.0, 1.0], MaskedGlow_SmoothStep: [0.0, 1.0], EmissiveColor: [1.0, 1.0, 1.0], MaskedGlow_Color: [1.0, 0.010045052, 0.0] },
  t: ["WPOTex_Texture", "ErosionMap"],
};
const WPO_ERO_VS = VS_LIB + /* glsl */ `
varying vec3 vObjP;
vec3 fxPosition(vec3 p){
  vObjP = p;                                   // o2/o3 = posició d'objecte ABANS del WPO [V]
  float T = uTime;
  vec2 mvc = iColor.xy;                        // _MeshVertexColor.xy (STI: color d'instància v2.xy) = llavor aleatòria
  float rndOn = u_Use_TimeRandomWithMVC;
  // ── màscara per la V de l'UV (lin. 33-54) ──
  vec2 uvG = fxDX(uv);
  float v = uvG.y;
  float m = mix(v, 1.0 - v, u_Use_OneMinusWPOMaskUV);
  m = mix(m, abs(fract(v + 0.5) * 2.0 - 1.0), u_Use_WPOMaskIsTriangleWave);
  m = fxSsV(u_WPO_UVMaskSmoothStep.x, u_WPO_UVMaskSmoothStep.y, m);
  float mask = mix(1.0, m, u_Use_WPOUseMask);
  // ── tres sinus sobre els eixos de l'objecte (lin. 55-96): fase = temps·velocitat (+ MVC.r) + posició·tiling ──
  float tx = T * u_WPO_X_Speed + mvc.x * rndOn;
  float ty = T * u_WPO_Y_Speed + mvc.x * rndOn;
  float sx = mix(-u_WPO_X_Sine, u_WPO_X_Sine, sin(tx + p.z * u_WPO_X_Tiling) * 0.5 + 0.5);
  float sy = mix(-u_WPO_Y_Sine, u_WPO_Y_Sine, sin(ty + p.z * u_WPO_Y_Tiling) * 0.5 + 0.5);
  float sz = mix(-u_WPO_Z_Sine, u_WPO_Z_Sine, sin(ty + p.x * u_WPO_Z_Tiling) * 0.5 + 0.5);
  vec3 sineObj = vec3(sx, sy, sz);             // = eixos de l'objecte (cb0[0..2], amb escala) × s → espai d'objecte
  // ── soroll de textura (lin. 97-139): UV = UV0 o distància al pivot (en món) ──
  float dist = length(p * iScale.xyz);         // |món − origen| (la rotació no hi compta)
  vec2 tuv = mix(uvG, vec2(dist), u_Use_WPOTexAdjustToObjSize);
  vec3 n2 = fxSL(t_WPOTex_Texture, tuv * u_WPOTex_Tex02_Tiling + T * u_WPOTex_Tex02_Speed + mvc.x * rndOn, 0.0).rgb * 2.0 - 1.0;
  n2 *= mix(u_WPOTex_Tex02_Mult, mix(u_WPOTex_Tex02_RandomMultMinMax.x, u_WPOTex_Tex02_RandomMultMinMax.y, mvc.x), u_Use_WPOTexRandomMult);
  vec3 n1 = fxSL(t_WPOTex_Texture, tuv * u_WPOTex_Tex01_Tiling + T * u_WPOTex_Tex01_Speed + mvc.y * rndOn, 0.0).rgb * 2.0 - 1.0;
  n1 *= mix(u_WPOTex_Tex01_Mult, mix(u_WPOTex_Tex01_RandomMultMinMax.x, u_WPOTex_Tex01_RandomMultMinMax.y, mvc.y), u_Use_WPOTexRandomMult);
  // El soroll es mou amb l'escala de la instància [M]: al joc els arcs de Lightning Bolt (Axis Scale 0,45) se separen de
  // l'eix 0,23–0,25 m, i sumat en metres de món en feien 0,50–0,60. La lectura de l'asm deia «en món»: per tornar a mirar.
  float k = mask * u_WPO_Mult * iDyn.x;        // × DynamicParameter.x (STI: v0.x) [V]
  return p + mix(sineObj, n1 + n2, u_Use_WPOUseTextureInstead) * k;
}
`;
reg(WPO_ERO, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P0),
  vertexChunk: WPO_ERO_VS,
  fragmentShader: frag(declare(P0), /* glsl */ `
  float e = fxS(t_ErosionMap, fxDX(vUv) * u_ErosionMap_UV).r;
  float th = 1.0 - vColor.a;                                   // 1 − _MeshVertexColor.a
  float a = mix(1.0, fxSs(th - u_SoftnessErosion, th + u_SoftnessErosion, e), u_Use_Erosion);
  if (a < 0.5) discard;                                        // a·Fade − 0,5·Fade < 0
  vec3 c2 = mix(vColor.rgb, u_EmissiveColor, u_Use_EmissiveColorInsteadOfMVC) * u_Emissive_Mult;
  float g = fxSs(u_MaskedGlow_SmoothStep.x, u_MaskedGlow_SmoothStep.y, fxSat(vObjP.z)) * vDyn.y;
  vec3 glow = mix(vColor.rgb, u_MaskedGlow_Color * u_MaskedGlow_Intensity, g);
  vec3 col = mix(c2, glow, u_Use_MaskedGlow);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`, 'varying vec3 vObjP;'),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  font: FONT(WPO_ERO, 'AlphaTest (discard a < 0,5); necessita iDyn.x (Material Appearance.Dynamic Value X) i iColor.xy com a llavor'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 2. VFX_Model_Additive_SphereMask_Fake_Raymarch_01 (Fireball, Bless, Guiding Bolt). VS (FOR_0_vs.asm 14-77): la
//    malla s'orienta cap a la càmera (eixos R = U×F, U = amunt de càmera, F = càmera→objecte) amb l'escala de
//    l'objecte. PS (FOR_1_ps.asm 21-51): màscara esfèrica per distància al centre: radi = Dyn.x, brillantor = Dyn.y,
//    radi de la resta = Dyn.z. Additiu.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const RAYM = 'VFX_Model_Additive_SphereMask_Fake_Raymarch_01';
const P1: ParamDefs = {
  s: { Hardness: 2.333, SphereMaskEXP: -5.0, SubtractiveHardness: 2.333, SubtractiveSphereMaskEXP: -5.0, Use_SubtractiveSphereMask: 0.0, DepthDistanceBlend: 1.0, Intensity: 1.0 },
  v: { Color: [1.0, 1.0, 1.0], ObjectPos_Offset: [0.0, 0.0, 0.0] },
  t: [],
};
const RAYM_VS = VS_LIB + /* glsl */ `
varying vec3 vFxCenter;
vec3 fxPosition(vec3 p){
  vFxCenter = iPos.xyz;                                       // o2 = cb0[3] (STI: o4 = translació d'instància)
  vec3 F = normalize(iPos.xyz - cameraPosition);
  vec3 U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 R = normalize(cross(U, F));
  vec3 s = abs(iScale.xyz);
  return fxW2O(R * (p.x * s.x) + U * (p.y * s.y) + F * (p.z * s.z));   // món = centre + aquest vector
}
`;
reg(RAYM, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P1),
  vertexChunk: RAYM_VS,
  fragmentShader: frag(declare(P1), /* glsl */ `
  float d = length(vWorldPos - (vFxCenter - u_ObjectPos_Offset));
  vec2 r = d / max(abs(vDyn.xz), vec2(1e-6));                  // div per Dyn.x / Dyn.z (0 → màscara 0, com el joc)
  float m1 = fxPow(r.x * u_Hardness, u_SphereMaskEXP);
  float m2 = fxPow(r.y * u_SubtractiveHardness, u_SubtractiveSphereMaskEXP);
  float m = fxSat(m1 - u_Use_SubtractiveSphereMask * m2);
  vec3 col = vColor.rgb * vDyn.y * u_Color * m * u_Intensity; // × soft depth (=1) × Fade
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`, 'varying vec3 vFxCenter;'),
  blend: 'add',
  twoSided: false,
  depthWrite: false,
  font: FONT(RAYM, 'Additive; malla orientada a càmera al VS; necessita vDyn.xyz (radi, brillantor, radi de resta)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 3/4. VFX_Model_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01 (Bless, Stinking
//    Cloud) i …_NoLateAlpha_01 (Fireball aftermath). VS: desplaçament cap a la càmera (CameraOffset) i per Dyn.z al
//    llarg de WPO_Offset_Direction (FOR_0_vs.asm 15-24). PS: màscara girada × dues capes de MainTexture (UV normal o
//    polar, distorsió), fons radial, Fresnel, color = rampa[luminància].
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const CM3 = 'VFX_Model_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01';
const CM3N = 'VFX_Model_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_NoLateAlpha_01';
const P2: ParamDefs = {
  s: { CameraOffset: 0.0, Switch_WPO_AlongX: 0.0, Switch_InvertFresnel: 0.0, FresnelPower: 1.0, Add_Vertex_Colour: 0.0, Rotation_Angle: 0.0, MaskEXP: 1.0, PolarUVExp: 1.0, Switch_UsePolarUV: 0.0, Switch_UseDynParam: 0.0, DistortionIntensity: 0.0, MainTextureEXP: 1.0, BackgroundExp: 1.0, BackgroundIntensity: 0.0, Opacity_Power: 1.0, Switch_UseMaskEXP: 0.0, Switch_UseDynParamOpacityPower: 0.0, Opacity: 1.0, DepthDifferenceBlendDistance: 0.25, DepthDifferenceBlendEXP: 1.0, Radius: 5.0, Hardness: 2.333, UseNearCameraFade: 0.0, HackParamNeverChange: 0.0, ClipTest: 0.0, PostRamp_Intensity: 8.0, PreRamp_Intensity: 1.0, AdditiveDepthDifferenceBlendDistance: 0.25, AdditiveDepthDifferenceBlendEXP: 1.0, AdditiveDepthDifferenceBlendIntensity: 1.0, AdditiveDepthDifferenceBlend: 0.0, PostRamp_EXP: 1.0, Switch_ColorInsteadOfGradientMap: 0.0 },
  v: { MaskRotationCentre: [0.5, 0.5], UV_Stretch: [1.0, 1.0], UV_Center: [0.0, 0.0], DistortionTiling: [0.1, 1.0], DistortionScrollingSpeed: [-0.1, 0.0], Tiling_01: [0.1, 1.0], ScrollingSpeed_01: [-0.1, 0.0], Tiling_02: [0.1, 1.0], ScrollingSpeed_02: [-0.1, 0.0], WPO_Offset_Direction: [1.0, 0.0, 0.0], ColorOffset: [1.0, 1.0, 1.0] },
  t: ["MaskTexture", "DistortionTexture", "MainTexture", "ID_Depth_Root_Alpha_MSKA", "basecolor", "ColorRamp"],
};
const P3: ParamDefs = {
  s: { CameraOffset: 0.0, Switch_WPO_AlongX: 0.0, Switch_InvertFresnel: 0.0, FresnelPower: 1.0, Rotation_Angle: 0.0, MaskEXP: 1.0, PolarUVExp: 1.0, Switch_UsePolarUV: 0.0, Switch_UseDynParam: 0.0, DistortionIntensity: 0.0, MainTextureEXP: 1.0, BackgroundExp: 1.0, BackgroundIntensity: 0.0, Opacity_Power: 1.0, Switch_UseDynParamOpacityPower: 0.0, Opacity: 1.0, DepthDifferenceBlendDistance: 0.25, DepthDifferenceBlendEXP: 1.0, Radius: 5.0, Hardness: 2.333, UseNearCameraFade: 0.0, PostRamp_Intensity: 8.0, PreRamp_Intensity: 1.0, PostRamp_EXP: 1.0 },
  v: { MaskRotationCentre: [0.5, 0.5], UV_Stretch: [1.0, 1.0], UV_Center: [0.0, 0.0], DistortionTiling: [0.1, 1.0], DistortionScrollingSpeed: [-0.1, 0.0], Tiling_01: [0.1, 1.0], ScrollingSpeed_01: [-0.1, 0.0], Tiling_02: [0.1, 1.0], ScrollingSpeed_02: [-0.1, 0.0], WPO_Offset_Direction: [1.0, 0.0, 0.0], ColorOffset: [1.0, 1.0, 1.0] },
  t: ["MaskTexture", "DistortionTexture", "MainTexture", "ColorRamp"],
};
const CM3_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  vec3 wp = fxO2Wp(p);
  vec3 off = normalize(wp - cameraPosition) * u_CameraOffset            // direcció càmera→vèrtex × CameraOffset
           + iDyn.z * u_WPO_Offset_Direction * u_Switch_WPO_AlongX;     // en món, sense passar per la matriu [V]
  return p + fxW2O(off);
}
`;
/** cos comú (A = …_01; NOLATE = …_NoLateAlpha_01) */
const CM3_FS = /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime;
  // ── Fresnel (lin. 33-49): |N·V|, opcionalment invertit, ^FresnelPower ──
  float f = min(abs(dot(normalize(vNormal), vViewDir)), 1.0);
  f = mix(f, 1.0 - f, u_Switch_InvertFresnel);
  float fres = fxPow(f, u_FresnelPower);
#ifdef NOLATE
  vec4 C = vColor;
#else
  vec4 C = mix(vColor, MESH_COLOR * vColor, u_Add_Vertex_Colour);       // lin. 50-51
#endif
  // ── màscara girada (lin. 52-65) ──
  vec2 q = uv - u_MaskRotationCentre;
  float sn = sin(u_Rotation_Angle), cs = cos(u_Rotation_Angle);
  vec2 ruv = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y) + u_MaskRotationCentre;
  float mask = min(fxPow(fxS(t_MaskTexture, ruv).r, u_MaskEXP), 1.0);
  // ── coordenades polars (lin. 66-100): p = (V·Sy + Cy, U·Sx + Cx)·2 − 1 ──
  vec2 pp = vec2(uv.y * u_UV_Stretch.y + u_UV_Center.y, uv.x * u_UV_Stretch.x + u_UV_Center.x) * 2.0 - 1.0;
  float len = length(pp);
  float radial = 1.0 - fxPow(1.0 - len, u_PolarUVExp);
  float ang = (atan(pp.x, pp.y) + 3.14159) * 0.159155;                 // atan2(p.x, p.y) → 0..1
#ifdef NOLATE
  vec2 puvM = mix(uv + vDyn.w, vec2(radial, ang), u_Switch_UsePolarUV); // UV + Dyn.w (NoLate, lin. 61/97-98) [V]
  vec2 puvD = mix(uv * vDyn.w, vec2(len, ang), u_Switch_UsePolarUV);    // UV · Dyn.w (lin. 99-101) [V]
#else
  vec2 puvM = mix(uv, vec2(radial, ang), u_Switch_UsePolarUV);
  vec2 puvD = mix(uv, vec2(len, ang), u_Switch_UsePolarUV);             // la distorsió fa servir la longitud, no radial
#endif
  // ── distorsió i dues capes de MainTexture (temps fraccionari o Dyn.xy) ──
  vec2 tD = mix(fract(T * u_DistortionScrollingSpeed), vDyn.xy, u_Switch_UseDynParam);
  puvM += fxSeamDX(t_DistortionTexture, puvD, u_DistortionTiling, tD).r * u_DistortionIntensity;
  vec2 t1 = mix(fract(T * u_ScrollingSpeed_01), vDyn.xy, u_Switch_UseDynParam);
  vec2 t2 = mix(fract(T * u_ScrollingSpeed_02), vDyn.xy * vec2(0.51, 0.77), u_Switch_UseDynParam);
  float l1 = fxSeamDX(t_MainTexture, puvM, u_Tiling_01, t1).r;
  float l2 = fxSeamDX(t_MainTexture, puvM, u_Tiling_02, t2).r;
  float mainT = fxPow(mask * l1 * l2, u_MainTextureEXP);
  // ── fons radial + opacitat ──
  float bg = min(fxPowP(1.0 - min(len, 1.0), u_BackgroundExp), 1.0);
  bg = bg * bg * (3.0 - 2.0 * bg);
  float o0 = fxSat(bg * u_BackgroundIntensity + mainT);
#ifdef NOLATE
  float opw = mix(u_Opacity_Power, vDyn.z, u_Switch_UseDynParamOpacityPower);
#else
  float opw = mix(mix(u_Opacity_Power, u_MaskEXP, u_Switch_UseMaskEXP), vDyn.z, u_Switch_UseDynParamOpacityPower);
#endif
  float op = fxSat(fxPowP(o0, opw) * u_Opacity);
  float soft = 1.0;                                                     // soft depth omès (t30)
  float near = mix(1.0, fxSat(length(vWorldPos - cameraPosition) / u_Radius * u_Hardness), floor(u_UseNearCameraFade));
  float alpha = C.a * soft * op * fres * near;
#ifndef NOLATE
  alpha += fxS(t_basecolor, uv).a * u_HackParamNeverChange * fxS(t_ID_Depth_Root_Alpha_MSKA, uv).a;
  if (alpha < u_ClipTest) discard;
#endif
  // ── color: (color × capes × PreRamp × Fresnel) → rampa[luminància] ──
  vec3 c = C.rgb * (mainT * soft * u_PreRamp_Intensity) * fres;
  // (A) terme additiu per profunditat: sense profunditat d'escena val 0 [I]
  vec3 g = fxPow3(fxClamp0(t_ColorRamp, vec2(fxLum(c), 0.0)).rgb * u_PostRamp_Intensity, u_PostRamp_EXP);
#ifdef NOLATE
  vec3 col = g * u_ColorOffset;
#else
  vec3 col = mix(g, c, u_Switch_ColorInsteadOfGradientMap) * u_ColorOffset;
#endif
  gl_FragColor = vec4(max(col, 0.0), clamp(alpha, 0.0, 1.0));
`;
reg(CM3, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P2),
  vertexChunk: CM3_VS,
  fragmentShader: frag(declare(P2), CM3_FS),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(CM3, 'AlphaBlend; terme additiu per profunditat i soft depth omesos'),
}));
reg(CM3N, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P3),
  vertexChunk: CM3_VS,
  fragmentShader: frag(declare(P3), CM3_FS, '#define NOLATE 1'),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(CM3N, 'AlphaBlend; sense ClipTest/Hack; UV + Dyn.w i distorsió a UV·Dyn.w (llegit així)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 5. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_TextureDistortion_01 (cilindres sense tapa). FOR_1_ps.asm 27-119.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const TDIST = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_TextureDistortion_01';
const P4: ParamDefs = {
  s: { Texture_PanningSpeed: 0.0, Distortion_PanningSpeed: 0.25, Distortion_Invert: 0.0, Distortion_Intensity: 0.1, Distortion_Use_DypX: 0.0, UseDistortion: 1.0, Texture_Power: 1.0, Texture_Mult: 1.0, MaskTexture_PanningSpeed: 0.25, MaskTexture_Power: 1.0, MaskTexture_Mult: 1.0, _Switch_UseMaskTexture: 0.0, _Switch_UseDynYForOpacityPower: 0.0, _Switch_UseAlsoHorizontalSideMask: 0.0, _Switch_UseProceduralMask: 0.0, OpacityMult: 1.0, DepthBlendDistance: 0.1, InvertDepthBlend: 0.0, Switch_MultColorWithTexture: 0.0, Switch_UseGradientMap: 0.0 },
  v: { Texture_UV: [1.0, 1.0], Texture_PanningAxis: [1.0, 1.0], Distortion_MapUV: [1.0, 1.0], Distortion_PanningAxis: [1.0, -1.0], MaskTexture_UV: [1.0, 1.0], MaskTexture_PanningAxis: [1.0, -1.0], UpperPart_Smoothstep: [0.0, 0.6], BottomPart_Smoothstep: [0.0, 0.6], RightSidePart_Smoothstep: [0.0, 0.6], LeftSidePart_Smoothstep: [0.0, 0.6] },
  t: ["Distortion_Map", "Texture_Map", "MaskTexture_Map", "GradientMap"],
};
reg(TDIST, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P4),
  fragmentShader: frag(declare(P4), /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime;
  vec2 uvT = uv * u_Texture_UV + T * u_Texture_PanningSpeed * u_Texture_PanningAxis;
  float d = fxS(t_Distortion_Map, uv * u_Distortion_MapUV + T * u_Distortion_PanningSpeed * u_Distortion_PanningAxis).r;
  d = mix(d, 1.0 - d, u_Distortion_Invert >= 0.001 ? 1.0 : 0.0);
  float I = mix(u_Distortion_Intensity, u_Distortion_Intensity * vDyn.x, u_Distortion_Use_DypX);
  uvT += u_UseDistortion * (2.0 * d * I - 1.0);                // dp2 (d,d)·(I,I) − 1 [V] (el −1 no es veu: wrap)
  float t = fxPow(fxS(t_Texture_Map, uvT).r, u_Texture_Power) * u_Texture_Mult;
  float mk = fxPow(fxS(t_MaskTexture_Map, uv * u_MaskTexture_UV + T * u_MaskTexture_PanningSpeed * u_MaskTexture_PanningAxis).r, u_MaskTexture_Power) * u_MaskTexture_Mult;
  t = mix(t, t * mk, u_Switch_UseMaskTexture);
  t = mix(t, fxPow(t, vDyn.y), u_Switch_UseDynYForOpacityPower);
  // ── màscara procedural (dalt/baix, i opcionalment costats) ──
  float vm = fxSs(u_UpperPart_Smoothstep.x, u_UpperPart_Smoothstep.y, 1.0 - uv.y) * fxSs(u_BottomPart_Smoothstep.x, u_BottomPart_Smoothstep.y, uv.y);
  float hm = min(vm * fxSs(u_RightSidePart_Smoothstep.x, u_RightSidePart_Smoothstep.y, 1.0 - uv.x) * fxSs(u_LeftSidePart_Smoothstep.x, u_LeftSidePart_Smoothstep.y, uv.x), 1.0);
  float pm = mix(min(vm, 1.0), hm, u_Switch_UseAlsoHorizontalSideMask);
  float t2 = mix(t, t * pm, u_Switch_UseProceduralMask);
  float depth = mix(1.0, 0.0, u_InvertDepthBlend);              // soft depth omès (=1; invertit → 0) [I]
  float alpha = fxSat(depth * t2 * u_OpacityMult * vColor.a);
  vec3 c = mix(vColor.rgb, vColor.rgb * t2, u_Switch_MultColorWithTexture);
  c = mix(c, fxClamp0(t_GradientMap, vec2(fxSat(t2), 0.0)).rgb, u_Switch_UseGradientMap);
  gl_FragColor = vec4(max(c, 0.0), alpha);
`),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(TDIST, 'AlphaBlend dues cares; soft depth omès'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 6. VFX_Model_AlphaTest_Unlit_Emissive_WPO_01 (esfera que tremola a la mà: àcid, verí). VS (FOR_0_vs.asm 68-133):
//    tres sinus sobre els eixos de l'objecte × WPO_Mult × Dyn.x (+ ondulacions per mapa normal). PS: color del
//    component (o, amb _Use_TexturesInstead, textura triplanar + Fresnel + segona textura).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const WPO1 = 'VFX_Model_AlphaTest_Unlit_Emissive_WPO_01';
const P5: ParamDefs = {
  s: { WPO_X_Speed: -12.0, WPO_X_Tiling: 10.0, WPO_X_Sine: 3.0, WPO_Y_Speed: 15.0, WPO_Y_Tiling: 5.0, WPO_Y_Sine: 5.0, WPO_Z_Tiling: 5.0, WPO_Z_Sine: 3.0, WPO_Mult: 0.01, Ripples_WPO_Mult: 0.5, _Use_Ripples: 0.0, MainTexture_TriplanarBlendContrast: 1.0, _Switch_UseWorldPositionInsteadOfLocal: 0.0, MainTexture_Tiling: 1.0, MainTexture_DistoTiling: 1.0, MainTexture_DistoMult: 0.0, MainTexturePower: 1.0, FresnelGlow_EmissiveMult: 1.0, FresnelGlow_PowerSpeed: 1.0, _Use_AddGlowFresnel: 0.0, SecondTexture_EmissiveMult: 1.0, SecondTexture_DistoMult: 0.0, SecondTexture_Power: 1.0, _Use_MaskSecondTextureEdge: 1.0, _Use_AddSecondTexture: 0.0, _Use_TexturesInstead: 0.0 },
  v: { Ripples_Speed: [-0.02, -0.3], MainTexture_Speed: [0.5, 0.5], MainTexture_DistoSpeed: [0.5, 0.5], FresnelGlow_PowerMinMax: [0.0, 1.0], FresnelGlow_SmoothStepMinMax: [0.0, 1.0], SecondTexture_Tiling: [1.0, 1.0], SecondTexture_Speed: [0.5, 0.5], SecondTexture_DistoTiling: [1.0, 1.0], SecondTexture_DistoSpeed: [0.5, 0.5], SecondTexture_EdgeMaskSmoothStep: [0.0, 1.0], MainTexture_ColorMin: [0.0, 0.0, 0.0], MainTexture_ColorMax: [1.0, 1.0, 1.0], FresnelGlow_Color: [1.0, 1.0, 1.0], SecondTexture_Color: [1.0, 1.0, 1.0] },
  t: ["t0", "DistoTexture_Map", "MainTexture_Map", "SecondTexture_Map"],
};
const WPO1_VS = VS_LIB + /* glsl */ `
varying vec3 vObjP;
varying vec3 vObjN;
vec3 fxPosition(vec3 p){
  vObjP = p;                                           // o7 = posició d'objecte (abans del WPO)
  vObjN = normal;                                      // o6 = normal del QTangent sense matriu (triplanar) [I]
  float T = uTime;
  float ty = T * u_WPO_Y_Speed;
  float sx = mix(-u_WPO_X_Sine, u_WPO_X_Sine, sin(T * u_WPO_X_Speed + p.z * u_WPO_X_Tiling) * 0.5 + 0.5);
  float sy = mix(-u_WPO_Y_Sine, u_WPO_Y_Sine, sin(ty + p.z * u_WPO_Y_Tiling) * 0.5 + 0.5);
  float sz = mix(-u_WPO_Z_Sine, u_WPO_Z_Sine, sin(ty + p.x * u_WPO_Z_Tiling) * 0.5 + 0.5);
  vec3 off = vec3(sx, sy, sz) * u_WPO_Mult * iDyn.x;  // eixos de l'objecte → espai d'objecte directe
  // ondulacions (lin. 104-119): normal de món × component Y del mapa normal (a,b,g) × (1,0,1) × Ripples_WPO_Mult
  vec4 nm = fxSL(t_t0, fxDX(uv) + T * u_Ripples_Speed, 0.0);
  vec3 r = vec3(nm.a, nm.b, nm.g) * 2.0 - 1.0;
  float ny = -r.z * inversesqrt(max(dot(r, r), 1e-8));
  vec3 nW = normalize(fxO2W(normal * iScale.xyz));
  vec3 rip = nW * ny * vec3(1.0, 0.0, 1.0) * u_Ripples_WPO_Mult;
  return p + off + fxW2O(rip) * u_Use_Ripples;
}
`;
reg(WPO1, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P5),
  vertexChunk: WPO1_VS,
  fragmentShader: frag(declare(P5), /* glsl */ `
  float T = uTime;
  vec3 N = normalize(vNormal);
  vec3 V = vViewDir;
  float ndv = fxSat(dot(N, V));
  // ── camí per defecte: color del component (× terme d'ondulació si _Use_Ripples) ──
  vec4 rs = fxS(t_t0, fxDX(vUv) + T * u_Ripples_Speed);
  vec3 rn = normalize(vec3(rs.a, rs.b, rs.g) * 2.0 - 1.0);
  float rf = fxSat(dot(normalize(vec3(rn.y, rn.x, -rn.z)), vec3(ndv, 0.0, 0.0)));  // base de tangents omesa [I]
  float fr0 = max(1.0 - rf, 1e-4);
  vec3 col0 = mix(vColor.rgb, vColor.rgb * (fr0 * fr0 + 2.0 * (-rn.z)), u_Use_Ripples);
  // ── camí de textures (lin. 58-140): triplanar de MainTexture amb distorsió ──
  vec3 w = fxPow3(normalize(vObjN), u_MainTexture_TriplanarBlendContrast);
  w = min(w / (w.x + w.y + w.z), 1.0);
  vec3 P = mix(vObjP, vWorldPos, u_Switch_UseWorldPositionInsteadOfLocal);
  vec2 tM = T * u_MainTexture_Speed, tD = T * u_MainTexture_DistoSpeed;
  float s1 = fxS(t_MainTexture_Map, P.zy * u_MainTexture_Tiling + tM + fxS(t_DistoTexture_Map, P.zy * u_MainTexture_DistoTiling + tD).r * u_MainTexture_DistoMult).r;
  float s2 = fxS(t_MainTexture_Map, P.xz * u_MainTexture_Tiling + tM + fxS(t_DistoTexture_Map, P.xz * u_MainTexture_DistoTiling + tD).r * u_MainTexture_DistoMult).r;
  float s3 = fxS(t_MainTexture_Map, P.xy * u_MainTexture_Tiling + tM + fxS(t_DistoTexture_Map, P.xy * u_MainTexture_DistoTiling + tD).r * u_MainTexture_DistoMult).r;
  float m = min(fxPow(w.x * s1 + w.y * s2 + w.z * s3, u_MainTexturePower), 1.0);
  vec3 base = mix(u_MainTexture_ColorMin, u_MainTexture_ColorMax, m);
  float pw = mix(u_FresnelGlow_PowerMinMax.x, u_FresnelGlow_PowerMinMax.y, abs(fract(T * u_FresnelGlow_PowerSpeed + 0.5) * 2.0 - 1.0));
  float fr = fxSs(u_FresnelGlow_SmoothStepMinMax.x, u_FresnelGlow_SmoothStepMinMax.y, 1.0 - fxPowP(1.0 - ndv, pw)) * m * u_Use_AddGlowFresnel;
  vec2 dS = vec2(fxS(t_DistoTexture_Map, fxDX(vUv) * u_SecondTexture_DistoTiling + T * u_SecondTexture_DistoSpeed).r * u_SecondTexture_DistoMult);
  float st = fxPow(fxS(t_SecondTexture_Map, fxDX(vUv) * u_SecondTexture_Tiling + T * u_SecondTexture_Speed + dS).r, u_SecondTexture_Power);
  float edge = fxSs(u_SecondTexture_EdgeMaskSmoothStep.x, u_SecondTexture_EdgeMaskSmoothStep.y, abs(fract(fxDX(vUv).y + 0.5) * 2.0 - 1.0));
  st = mix(st, st * edge, u_Use_MaskSecondTextureEdge) * m * u_Use_AddSecondTexture;
  vec3 colT = base + u_FresnelGlow_Color * u_FresnelGlow_EmissiveMult * fr + u_SecondTexture_Color * u_SecondTexture_EmissiveMult * st;
  vec3 col = mix(col0, colT, u_Use_TexturesInstead);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
`, 'varying vec3 vObjP;\nvarying vec3 vObjN;'),
  blend: 'alphatest',
  twoSided: false,
  depthWrite: true,
  font: FONT(WPO1, 'AlphaTest (discard només si Fade < 0); necessita iDyn.x; terme d\'ondulació del PS aproximat [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 7. VFX_Model_AlphaTest_Lit_TwoSided_Threshold_MicroDetail_01 (roques del tro i de les lianes). PBR il·luminat:
//    tall per corba de llindar (Opacity_ThresholdCurve[(màscara, alfa del color)] ≥ 0,5), albedo × color.
//    PBR amb la llum de l'escena (light.ts fxPbr) [I]. FOR_1_ps.asm 46-114.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const ROCK = 'VFX_Model_AlphaTest_Lit_TwoSided_Threshold_MicroDetail_01';
const P6: ParamDefs = {
  s: { DetailNormalStrength: 1.0, MicroDetailTiling: 2.0, Reflectance: 0.5, DetailAOStrength: 1.0, DetailRoughnessStrength: 1.0 },
  v: { Opacity_UV: [1.0, 1.0] },
  t: ["Opacity_Mask", "Opacity_ThresholdCurve", "MicroDetailNormalMap", "normalmap", "basecolor", "physicalmap", "MicroDetailMap"],
};
const ROCK_VS = /* glsl */ `
varying vec3 vObjP;
varying vec3 vFxCenter;
varying float vObjScale;
vec3 fxPosition(vec3 p){
  vObjP = p;
  vFxCenter = iPos.xyz;
  vObjScale = length(p * iScale.xyz) / max(length(p), 1e-6);   // |món − centre| / |objecte| (lin. 54-61)
  return p;
}
`;
reg(ROCK, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P6),
  vertexChunk: ROCK_VS,
  fragmentShader: frag(declare(P6), /* glsl */ `
  vec2 uv = fxDX(vUv);
  float mk = fxClamp(t_Opacity_Mask, uv * u_Opacity_UV).r;                 // sampler de clamp (s14) [V]
  float a = fxClamp(t_Opacity_ThresholdCurve, vec2(mk, vColor.a)).r;
  if (a < 0.5) discard;
  vec2 duv = uv * vObjScale * u_MicroDetailTiling;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;                                             // dues cares
  vec2 nb = ${nrmAt(inp, 'normalmap', 'fxDX(uv)')} * 2.0 - 1.0;
  vec2 nd = (${nrmAt(inp, 'MicroDetailNormalMap', 'fxDX(duv)')} * 2.0 - 1.0) * u_DetailNormalStrength;
  vec3 nW = fxTangent(N, fxDX(uv), vec3(nb + nd, sqrt(max(1.0 - dot(nb, nb), 1e-4))));   // detall × (1,0,1) en l'ordre del joc
  vec3 bc = fxS(t_basecolor, uv).rgb * vColor.rgb;
  vec3 ph = ${physAt(inp, 'physicalmap', 'fxDX(uv)')};                           // x metall, y rugositat, z AO
  float ao = ph.z * min(fxPow(fxS(t_MicroDetailMap, duv).r, u_DetailAOStrength), 1.0);
  gl_FragColor = vec4(fxPbr(bc, ph.x, ph.y, u_Reflectance, ao, nW), 1.0);
`, 'varying vec3 vObjP;\nvarying vec3 vFxCenter;\nvarying float vObjScale;'),
  blend: 'alphatest',
  twoSided: true,
  depthWrite: true,
  scene: true,
  font: FONT(ROCK, 'Lit: tall d\'alfa i albedo [V]; PBR amb la llum de l\'escena [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 8/9. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_3LayersPanning_VertexAlpha_01 (ona del Magic Missile) i
//    …_3LayersPanning_01 (flama d'espelma). Tres capes (textures R) amb panning o posició absoluta per Dyn, combinades
//    per a l'opacitat i per a l'emissiu amb modes 0 = suma, 1 = producte, 2 = màxim, 3 = mínim (paritat i ≥ 2,
//    llegit així a FOR_1_ps.asm). Color = emissiu × color o rampa[luminància].
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const L3VA = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_3LayersPanning_VertexAlpha_01';
const L3 = 'VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_3LayersPanning_01';
const P7: ParamDefs = {
  s: { Opacity_BakedMeshVertexAlpha_Amount: 1.0, Layer_03_Blending_Opacity: 0.0, Time_Acceleration: 1.0, UV_Power: 1.0, Layer_03_Clamp_U: 0.0, Layer_03_Clamp_V: 0.0, Layer_03_AbsolutePosition_Min: -1.0, Layer_03_AbsolutePosition_Max: 1.0, Layer_03_PanOrAbsolutePosition: 0.0, Layer_01_Clamp_U: 0.0, Layer_01_Clamp_V: 0.0, Layer_01_AbsolutePosition_Min: -1.0, Layer_01_AbsolutePosition_Max: 1.0, Layer_01_PanOrAbsolutePosition: 0.0, Layer_03_Visibility_Opacity: 1.0, Layer_02_Blending_Opacity: 1.0, Layer_02_Clamp_U: 0.0, Layer_02_Clamp_V: 0.0, Layer_02_AbsolutePosition_Min: -1.0, Layer_02_AbsolutePosition_Max: 1.0, Layer_02_PanOrAbsolutePosition: 0.0, Layer_02_Visibility_Opacity: 1.0, Layer_01_Blending_Opacity: 1.0, Layer_01_Visibility_Opacity: 1.0, Background_Opacity_Color: 0.0, Opacity_Min: 0.0, Opacity_Max: 1.0, Opacity_Multiply: 1.0, Opacity_Contrast: 1.0, Opacity_UseErosion: 0.0, Opacity_DepthDifferenceBlendDistance: 0.25, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1.0, ClipTest: 0.0, Brightness: 1.0, Layer_03_Blending_Emissive: 0.0, Layer_03_Visibility_Emissive: 1.0, Layer_02_Blending_Emissive: 1.0, Layer_02_Visibility_Emissive: 1.0, Layer_01_Blending_Emissive: 1.0, Layer_01_Visibility_Emissive: 1.0, Emissive_Contrast: 1.0, ColorOrGradientMap: 0.0 },
  v: { Layer_03_Pan_Axis: [0.0, 0.0], Layer_03_Offset: [0.0, 0.0], Layer_03_Tiling: [1.0, 1.0], Layer_03_AbsolutePosition_Axis: [0.0, 1.0], Layer_01_Pan_Axis: [0.0, 0.0], Layer_01_Offset: [0.0, 0.0], Layer_01_Tiling: [1.0, 1.0], Layer_01_AbsolutePosition_Axis: [0.0, 1.0], Distortion_Scale_Layer01ToLayer03: [0.0, 0.0], Layer_02_Pan_Axis: [0.0, 0.0], Layer_02_Offset: [0.0, 0.0], Layer_02_Tiling: [1.0, 1.0], Layer_02_AbsolutePosition_Axis: [0.0, 1.0], Distortion_Scale_Layer01ToLayer02: [0.0, 0.0], Colour: [1.0, 1.0, 1.0], Background_Emissive_Color: [0.0, 0.0, 0.0] },
  t: ["Layer_01_Texture", "Layer_03_Texture", "Layer_02_Texture", "Opacity_ErosionMap", "GradientMap"],
};
const P8: ParamDefs = {
  s: { SeeThroughEnabled: 0.0, Layer_03_Blending_Opacity: 0.0, Time_Acceleration: 1.0, UV_Power: 1.0, Layer_03_Clamp_U: 0.0, Layer_03_Clamp_V: 0.0, Layer_03_AbsolutePosition_Min: -1.0, Layer_03_AbsolutePosition_Max: 1.0, Layer_03_PanOrAbsolutePosition: 0.0, Layer_01_Clamp_U: 0.0, Layer_01_Clamp_V: 0.0, Layer_01_AbsolutePosition_Min: -1.0, Layer_01_AbsolutePosition_Max: 1.0, Layer_01_PanOrAbsolutePosition: 0.0, Layer_03_Visibility_Opacity: 1.0, Layer_02_Blending_Opacity: 1.0, Layer_02_Clamp_U: 0.0, Layer_02_Clamp_V: 0.0, Layer_02_AbsolutePosition_Min: -1.0, Layer_02_AbsolutePosition_Max: 1.0, Layer_02_PanOrAbsolutePosition: 0.0, Layer_02_Visibility_Opacity: 1.0, Layer_01_Blending_Opacity: 1.0, Layer_01_Visibility_Opacity: 1.0, Background_Opacity_Color: 0.0, Opacity_Min: 0.0, Opacity_Max: 1.0, Opacity_Multiply: 1.0, Opacity_Contrast: 1.0, Use_OpacityUVGradient: 0.0, Use_SmoothStepOnTexturesCombined: 0.0, Opacity_UseErosion: 0.0, Use_ProceduralBorderMask: 0.0, Opacity_FresnelInvert: 0.0, Opacity_FresnelPower: 1.0, Opacity_UseFresnel: 0.0, Opacity_DepthDifferenceBlendDistance: 0.25, NearCameraFadeFalloffMin: 0.25, NearCameraFadeFalloffMax: 0.5, UseNearCameraFade: 1.0, ClipTest: 0.0001, Brightness: 1.0, Layer_03_Blending_Emissive: 0.0, Layer_03_Visibility_Emissive: 1.0, Layer_02_Blending_Emissive: 1.0, Layer_02_Visibility_Emissive: 1.0, Layer_01_Blending_Emissive: 1.0, Layer_01_Visibility_Emissive: 1.0, Use_OpacityUVGradientAffectsEmissive: 0.0, Use_OpacitySmoothStepAffectsEmissive: 0.0, Use_OpacityBorderMaskAffectsEmissive: 0.0, Emissive_Contrast: 1.0, ColorOrGradientMap: 0.0 },
  v: { Layer_03_Pan_Axis: [0.0, 0.0], Layer_03_Offset: [0.0, 0.0], Layer_03_Tiling: [1.0, 1.0], Layer_03_AbsolutePosition_Axis: [0.0, 1.0], Layer_01_Pan_Axis: [0.0, 0.0], Layer_01_Offset: [0.0, 0.0], Layer_01_Tiling: [1.0, 1.0], Layer_01_AbsolutePosition_Axis: [0.0, 1.0], Distortion_Scale_Layer01ToLayer03: [0.0, 0.0], Layer_02_Pan_Axis: [0.0, 0.0], Layer_02_Offset: [0.0, 0.0], Layer_02_Tiling: [1.0, 1.0], Layer_02_AbsolutePosition_Axis: [0.0, 1.0], Distortion_Scale_Layer01ToLayer02: [0.0, 0.0], Opacity_SmoothStepOnTexturesCombined_MinMax: [0.0, 1.0], Opacity_ProceduralBorderMask_SmoothStepMinMax: [0.0, 1.0], Colour: [1.0, 1.0, 1.0], Background_Emissive_Color: [0.0, 0.0, 0.0] },
  t: ["t0", "Layer_01_Texture", "Layer_03_Texture", "Layer_02_Texture", "Opacity_ErosionMap", "GradientMap"],
};
const L3_VS = /* glsl */ `
varying vec3 vFxCenter;
vec3 fxPosition(vec3 p){ vFxCenter = iPos.xyz; return p; }   // o3/o6 = cb0[3] (centre de l'objecte)
`;
const L3_LIB = /* glsl */ `
varying vec3 vFxCenter;
// mul 0.5 / ge / frc |x| / movc / ge 0.25: el mode és senar
float fxOdd(float b){ float h = b * 0.5; float f = fract(abs(h)); f = h >= -h ? f : -f; return f >= 0.25 ? 1.0 : 0.0; }
// capa amb visibilitat: senar → mix(1, L, vis); parell → L · vis
float fxLay(float L, float b, float vis){ float o = fxOdd(b); return vis * (L - o) + o; }
// combinació: 0 suma, 1 producte, 2 màxim, 3 mínim
float fxBl(float a, float c, float b){ float o = fxOdd(b); float s = a + c; float r1 = s + o * (a * c - s);
  float mx = max(a, c); float r2 = mx + o * (min(a, c) - mx); return b >= 2.0 ? r2 : r1; }
vec3 fxBl3(vec3 a, vec3 c, float b){ float o = fxOdd(b); vec3 s = a + c; vec3 r1 = s + o * (a * c - s);
  vec3 mx = max(a, c); vec3 r2 = mx + o * (min(a, c) - mx); return b >= 2.0 ? r2 : r1; }
// UV d'una capa: (uvP + offset)·tiling; panning = temps·eix + base, o absoluta = base + eix·mix(min,max,dyn); clamp opcional
vec2 fxLUV(vec2 uvP, float T, vec2 off, vec2 til, vec2 pan, vec2 clampUV, float amin, float amax, float dyn, vec2 axis, float sel){
  vec2 base = (uvP + off) * til;
  vec2 p = T * pan + base; p = mix(p, clamp(p, 0.0, 1.0), clampUV);
  vec2 a = base + axis * mix(amin, amax, dyn); a = mix(a, clamp(a, 0.0, 1.0), clampUV);
  return mix(p, a, sel);
}
`;
/** cos comú: VA = …_VertexAlpha_01 */
const L3_FS = /* glsl */ `
  vec2 uv = fxDX(vUv);
  float T = uTime * u_Time_Acceleration;
  vec2 uvP = vec2(abs(uv.x), fxPow(uv.y, u_UV_Power));             // només V elevat a UV_Power [V]
  vec2 uv1 = fxLUV(uvP, T, u_Layer_01_Offset, u_Layer_01_Tiling, u_Layer_01_Pan_Axis, vec2(u_Layer_01_Clamp_U, u_Layer_01_Clamp_V),
    u_Layer_01_AbsolutePosition_Min, u_Layer_01_AbsolutePosition_Max, vDyn.x, u_Layer_01_AbsolutePosition_Axis, u_Layer_01_PanOrAbsolutePosition);
  float L1 = fxS(t_Layer_01_Texture, uv1).r;
  float dist = L1 * 2.0 - 1.0;                                     // la capa 1 distorsiona les capes 2 i 3
  vec2 uv3 = fxLUV(uvP, T, u_Layer_03_Offset, u_Layer_03_Tiling, u_Layer_03_Pan_Axis, vec2(u_Layer_03_Clamp_U, u_Layer_03_Clamp_V),
    u_Layer_03_AbsolutePosition_Min, u_Layer_03_AbsolutePosition_Max, vDyn.z, u_Layer_03_AbsolutePosition_Axis, u_Layer_03_PanOrAbsolutePosition)
    + dist * u_Distortion_Scale_Layer01ToLayer03;
  float L3v = fxS(t_Layer_03_Texture, uv3).r;
  vec2 uv2 = fxLUV(uvP, T, u_Layer_02_Offset, u_Layer_02_Tiling, u_Layer_02_Pan_Axis, vec2(u_Layer_02_Clamp_U, u_Layer_02_Clamp_V),
    u_Layer_02_AbsolutePosition_Min, u_Layer_02_AbsolutePosition_Max, vDyn.y, u_Layer_02_AbsolutePosition_Axis, u_Layer_02_PanOrAbsolutePosition)
    + dist * u_Distortion_Scale_Layer01ToLayer02;
  float L2 = fxS(t_Layer_02_Texture, uv2).r;
  // ── opacitat: ((L1 ∘ fons) ∘ L2) ∘ L3 ──
  float o = fxBl(fxLay(L1, u_Layer_01_Blending_Opacity, u_Layer_01_Visibility_Opacity), u_Background_Opacity_Color, u_Layer_01_Blending_Opacity);
  o = fxBl(o, fxLay(L2, u_Layer_02_Blending_Opacity, u_Layer_02_Visibility_Opacity), u_Layer_02_Blending_Opacity);
  o = fxBl(o, fxLay(L3v, u_Layer_03_Blending_Opacity, u_Layer_03_Visibility_Opacity), u_Layer_03_Blending_Opacity);
  float oc = fxPowP(fxSat((o - u_Opacity_Min) * fxInv(u_Opacity_Max - u_Opacity_Min) * u_Opacity_Multiply), u_Opacity_Contrast);
  float a = oc * vColor.a;
#ifndef VA
  a = mix(a, a * uv.y, u_Use_OpacityUVGradient);
  float ssT = fxSs(u_Opacity_SmoothStepOnTexturesCombined_MinMax.x, u_Opacity_SmoothStepOnTexturesCombined_MinMax.y, a);
  a = mix(a, ssT, u_Use_SmoothStepOnTexturesCombined);
#endif
  a = mix(a, fxClamp(t_Opacity_ErosionMap, vec2(oc, vColor.a)).r, u_Opacity_UseErosion);
#ifndef VA
  vec2 eg = abs(fract(uv + 0.5) * 2.0 - 1.0);
  float border = fxSs(u_Opacity_ProceduralBorderMask_SmoothStepMinMax.x, u_Opacity_ProceduralBorderMask_SmoothStepMinMax.y, eg.x * eg.y);
  a = mix(a, a * border, u_Use_ProceduralBorderMask);
  float nv = abs(dot(normalize(vNormal), vViewDir));
  a *= mix(1.0, fxPow(mix(1.0 - nv, nv, u_Opacity_FresnelInvert), u_Opacity_FresnelPower), u_Opacity_UseFresnel);
#endif
  // × soft depth (=1) × esvaïment per distància càmera–centre de l'objecte
  float dc = length(cameraPosition - vFxCenter);
  a *= mix(1.0, fxSat((dc - u_NearCameraFadeFalloffMin) * fxInv(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin)), floor(u_UseNearCameraFade));
#ifdef VA
  a *= fxPow(MESH_COLOR.a, u_Opacity_BakedMeshVertexAlpha_Amount);   // alfa de vèrtex de la malla
#endif
  if (a < u_ClipTest) discard;
  // ── emissiu: ((L1 ∘ fons) ∘ L2) ∘ L3 en vec3 ──
  vec3 e = fxBl3(vec3(fxLay(L1, u_Layer_01_Blending_Emissive, u_Layer_01_Visibility_Emissive)), u_Background_Emissive_Color, u_Layer_01_Blending_Emissive);
  e = fxBl3(e, vec3(fxLay(L2, u_Layer_02_Blending_Emissive, u_Layer_02_Visibility_Emissive)), u_Layer_02_Blending_Emissive);
  e = fxBl3(e, vec3(fxLay(L3v, u_Layer_03_Blending_Emissive, u_Layer_03_Visibility_Emissive)), u_Layer_03_Blending_Emissive);
#ifndef VA
  e = mix(e, e * uv.y, u_Use_OpacityUVGradientAffectsEmissive);
  e = mix(e, e * ssT, u_Use_OpacitySmoothStepAffectsEmissive);
  e = mix(e, e * border, u_Use_OpacityBorderMaskAffectsEmissive);
#endif
  e = fxPow3(e, u_Emissive_Contrast);
  vec3 C = vColor.rgb * u_Colour;
  vec3 col = mix(e * C, fxClamp0(t_GradientMap, vec2(fxLum(e), 0.0)).rgb, u_ColorOrGradientMap) * u_Brightness;
  gl_FragColor = vec4(max(col, 0.0), clamp(a, 0.0, 1.0));
`;
reg(L3VA, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P7),
  vertexChunk: L3_VS,
  fragmentShader: frag(declare(P7), L3_FS, '#define VA 1\n' + L3_LIB),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(L3VA, 'AlphaBlend dues cares; alfa de vèrtex de malla ^ Opacity_BakedMeshVertexAlpha_Amount'),
}));
reg(L3, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P8),
  vertexChunk: L3_VS,
  fragmentShader: frag(declare(P8), L3_FS, L3_LIB),
  blend: 'alpha',
  twoSided: true,
  depthWrite: false,
  font: FONT(L3, 'AlphaBlend dues cares; «SeeThrough» (càpsules de jugadors, cb7) omès = 1'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 10. VFX_Model_AlphaBlend_Unlit_Emissive_Refraction_Masked_2LayersPanning_01 (calitja de calor del Burning Hands).
//    El PS (FOR_1_ps.asm 22-89) NOMÉS torna el color d'escena (t29) llegit a una UV desplaçada per dues capes de mapa
//    normal × màscara: és refracció pura. Fora de la passada HDR (sense escena) no pinta res.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const HAZE = 'VFX_Model_AlphaBlend_Unlit_Emissive_Refraction_Masked_2LayersPanning_01';
const P9: ParamDefs = {
  s: { Refraction_Intensity_use_DypW: 0.0, PanningSpeed: 0.5, Refraction_Use_xGBR_Compression: 0.0, Refraction_Use_R_G_Channel: 0.0, Refraction_Intensity: 0.25, DepthDifferenceBlendDistance: 1.0 },
  v: { UV_Tiling_02: [2.0, 2.0], UV_Panning_02: [0.1, 0.67], UV_Tiling: [1.0, 1.0], UV_Panning: [-0.05, 0.5] },
  t: ["Refraction_Texture", "Refraction_Mask"],
};
reg(HAZE, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P9),
  fragmentShader: frag(declare(P9), /* glsl */ `
  if (uFxHasScene < 0.5) discard;
  // dues capes del mapa normal que corren (UV_Tiling/UV_Panning · PanningSpeed), × màscara [V]; canals: RG, o xGBR (A i G)
  // amb «xGBR_Compression» [I la combinació de les dues capes: suma, per confirmar amb l'asm]
  vec2 uv = fxDX(vUv);
  float T = uTime * u_PanningSpeed;
  vec4 a = fxS(t_Refraction_Texture, uv * u_UV_Tiling + T * u_UV_Panning), b = fxS(t_Refraction_Texture, uv * u_UV_Tiling_02 + T * u_UV_Panning_02);
  vec2 n = mix(a.rg, a.ag, u_Refraction_Use_xGBR_Compression) + mix(b.rg, b.ag, u_Refraction_Use_xGBR_Compression) - 1.0;
  n *= fxS(t_Refraction_Mask, uv).r * u_Refraction_Intensity * mix(1.0, vDyn.w, u_Refraction_Intensity_use_DypW) * vColor.a;
  gl_FragColor = vec4(fxSceneAt(vec2(n.x * uFxViewport.y / uFxViewport.x, n.y) * 0.1), 1.0);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  refracts: true,
  font: FONT(HAZE, 'escala de la refracció i suma de les capes [I]'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 11. VFX_Model_AlphaBlend_Unlit_Emissive_Panning_VertexAnimation_Thunderwave_01 (Thunderwave). VS (FOR_0_vs.asm
//    20-63): VAT de posició (PosTex a UV1, fotograma = frac((1 − t)·Framerate/N_of_Frames) o Dyn.x) SUMAT a la
//    posició, × escala de l'objecte × Dyn.x × WPO_Mult. PS (FOR_1_ps.asm 25-140): flipbook 8×8 (R opacitat,
//    G emissiu, B fum), màscares de vora en U i V.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const TWAVE = 'VFX_Model_AlphaBlend_Unlit_Emissive_Panning_VertexAnimation_Thunderwave_01';
const P10: ParamDefs = {
  s: { Framerate: -50.0, N_of_Frames: 64.0, Use_GPU_Time: 1.0, WPO_Mult: 1.0, FB_FrameRate: 2.0, Opacity_Power: 1.2, Textures_Opacity: 2.0, DepthDifferenceBlendDistance: 0.25, ClipTest: 0.002, Emissive_Power: 1.5, FogAmount: 0.0 },
  v: { Bounding: [162.52652, -132.50076], EdgeMask_X_Size: [0.0, 0.5], EdgeMask_Y_Size_Start: [0.0, 0.0], EdgeMask_Y_Size_End: [0.2, 1.0], FB_XY: [8.0, 8.0], Emissive_EdgeMask_Y_Size_Start: [0.4, 0.0], SmokeColor_Front: [0.42084944, 0.44321042, 1.0], SmokeColor: [0.34749034, 0.33946875, 0.33273205] },
  t: ["PosTex", "t0"],
};
const TWAVE_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
  float f = fract((1.0 - uTime) * u_Framerate / u_N_of_Frames);
  f = mix(iDyn.x, f, u_Use_GPU_Time);
  vec3 P = fxSV(t_PosTex, fxDX(FX_UV1) + vec2(0.0, f)).xyz;   // _LinearWrapSampler, nivell 0
  float bmax = u_Bounding.x * 0.01, bmin = u_Bounding.y * 0.01;
  P = bmin + (bmax - bmin) * P;
  float sc = length(p * iScale.xyz) / max(length(p), 1e-6);              // escala estimada |món−origen|/|p| [V]
  return p + sc * vec3(P.x, P.z, -P.y) * iDyn.x * u_WPO_Mult;           // eixos (x, z, −y) [V lin. 56-60]
}
`;
reg(TWAVE, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P10),
  vertexChunk: TWAVE_VS,
  fragmentShader: frag(declare(P10), /* glsl */ `
  vec2 uv = fxDX(vUv);
  float iv = 1.0 - uv.y;
  float m = fxSs(u_EdgeMask_X_Size.x, u_EdgeMask_X_Size.y, abs(fract(uv.x + 0.5) * 2.0 - 1.0))
          * min(fxSs(u_EdgeMask_Y_Size_Start.x, u_EdgeMask_Y_Size_Start.y, iv), 1.0)
          * min(fxSs(u_EdgeMask_Y_Size_End.x, u_EdgeMask_Y_Size_End.y, uv.y), 1.0);
  // flipbook per temps (lin. 52-62): fotograma = t·FB_FrameRate·24
  float t = uTime * u_FB_FrameRate * 24.0 + 1e-5;
  vec2 cell = trunc(fxSFrac2(vec2(t, t / u_FB_XY.x) / u_FB_XY) * u_FB_XY);
  vec3 tx = fxS(t_t0, (cell + uv) / u_FB_XY).rgb;
  float a = fxSat(fxPow(tx.r, u_Opacity_Power) * u_Textures_Opacity);
  float alpha = fxSat(m * a * vColor.a);                                  // × soft depth (=1)
  if (alpha < u_ClipTest) discard;
  float es = fxSs(u_Emissive_EdgeMask_Y_Size_Start.x, u_Emissive_EdgeMask_Y_Size_Start.y, iv);
  vec3 col = 2.0 * es * tx.b * tx.b * u_SmokeColor_Front + fxPow(tx.g, u_Emissive_Power) * u_SmokeColor;
  col *= vColor.rgb * mix(vec3(1.0), fxEnvLight(), u_FogAmount);
  gl_FragColor = vec4(max(col, 0.0), alpha);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(TWAVE, 'VAT sumat a la posició; necessita UV1 de la malla, PosTex (RGB10A2) i iDyn.x (amplitud)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 12. VFX_Model_AlphaBlend_Unlit_NoDepthWrite_VC_GradientMap_WPO_MaskScrolling_01 (cadenes del Hold Person).
//    VS (FOR_0_vs.asm 24-85): corba que es desplaça (ScrollingCurve[R del color de vèrtex + temps]) mou la malla al
//    llarg de WPO_AxisAffected. PS (FOR_1_ps.asm 27-91): opacitat = corba estàtica[R de vèrtex] × Fresnel; color =
//    rampa[Fresnel × corba] × EmissiveMult (NO pel color del component).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const CHAIN = 'VFX_Model_AlphaBlend_Unlit_NoDepthWrite_VC_GradientMap_WPO_MaskScrolling_01';
const P11: ParamDefs = {
  s: { ScrollingCurve_Speed: -0.25, WPO_ScrollingCurvePower: 1.5, WPO_Intensity: 0.1, _Use_WPOAdaptToObjectScale: 0.0, Opacity_Fresnel: 0.5, StaticCurve_Power: 0.5, _Use_ScrollingCurveIntoOpacity: 1.0, _Use_OnlyFresnelForOpacity: 0.0, ClipTest: 0.05, Emissive_Fresnel: 1.0, ScrollingCurve_Mult: 1.0, _Use_ScrollingCurveIntoEmissive: 1.0, Contrast: 1.0, _Use_ColorGradientInsteadGM: 0.0, EmissiveMult: 15.0 },
  v: { ScrollingCurve_RemapMinMaxNew: [0.0, 1.0], WPO_AxisAffected: [0.0, 1.0, 0.0], ColorGradient_MinColor: [0.0, 0.0, 0.0], ColorGradient_MaxColor: [1.0, 1.0, 1.0] },
  t: ["ScrollingCurve_Texture", "NormalMap", "StaticCurve_Texture", "GradientMap_Texture"],
};
const CHAIN_VS = VS_LIB + /* glsl */ `
vec3 fxPosition(vec3 p){
#ifdef FX_MESH
  float vr = color.r;                                                    // color de vèrtex de la malla (v0.x)
#else
  float vr = 1.0;
#endif
  float s = fract(uTime * u_ScrollingCurve_Speed) * 2.0 - 1.0;
  float hx = 0.5 / float(textureSize(t_ScrollingCurve_Texture, 0).x);   // mig texel: la textura es carrega amb repetició
  float c = fxSL(t_ScrollingCurve_Texture, vec2(clamp(vr + s, hx, 1.0 - hx), 0.0), 0.0).r;
  c = fxPowV(c, u_WPO_ScrollingCurvePower) * 2.0 - 1.0;
  vec3 axW = fxO2W(u_WPO_AxisAffected * iScale.xyz);                     // eix de l'objecte en món (amb escala)
  vec3 off = c * axW * 2.0 - 1.0;                                        // (·2/1 − 1) tal com és a l'asm [V]
  vec3 sc = max(abs(iScale.xyz), vec3(1e-6));
  off *= mix(vec3(u_WPO_Intensity), u_WPO_Intensity / sc, u_Use_WPOAdaptToObjectScale);
  return p + off;                                                        // el joc el torna a passar per la matriu
}
`;
reg(CHAIN, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P11, ['NormalMap']),
  vertexChunk: CHAIN_VS,
  fragmentShader: frag(declare(P11) + '\nuniform float u_fxHas_NormalMap;', /* glsl */ `
  vec3 N = normalize(vNormal);
  vec3 nW = u_fxHas_NormalMap > 0.5 ? fxNmWorld(texture2D(t_NormalMap, vUv), N) : N;
  float f = max(1.0 - fxSat(dot(nW, vViewDir)), 1e-4);
  float fo = fxPowP(f, u_Opacity_Fresnel);
  float vr = MESH_COLOR.r;
  float st = fxPow(fxClamp0(t_StaticCurve_Texture, vec2(vr, 0.0)).r, u_StaticCurve_Power);
  float sc = fxClamp0(t_ScrollingCurve_Texture, vec2(fract(uTime * u_ScrollingCurve_Speed) * 2.0 + vr - 1.0, 0.0)).r;
  st = mix(st, st * sc, u_Use_ScrollingCurveIntoOpacity);
  float a = fxSat(mix(st * fo, fo, u_Use_OnlyFresnelForOpacity) * vColor.a);
  if (a < u_ClipTest) discard;
  float fe = fxPowP(f, u_Emissive_Fresnel);
  float e = mix(fe, fe * mix(u_ScrollingCurve_RemapMinMaxNew.x, u_ScrollingCurve_RemapMinMaxNew.y, sc) * u_ScrollingCurve_Mult, u_Use_ScrollingCurveIntoEmissive);
  e = min(fxPow(e, u_Contrast), 1.0);
  vec3 col = mix(fxClamp0(t_GradientMap_Texture, vec2(e, 0.0)).rgb, mix(u_ColorGradient_MinColor, u_ColorGradient_MaxColor, e), u_Use_ColorGradientInsteadGM) * u_EmissiveMult;
  gl_FragColor = vec4(max(col, 0.0), a);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(CHAIN, 'AlphaBlend sense escriure profunditat; necessita el color de vèrtex de la malla (R)'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 13. VFX_Model_AlphaBlend_Unlit_FX_Refraction_Cubemap_ColorRamp_01 (Mage Armor). PS (FOR_1_ps.asm 30-89):
//    reflex del vector de vista sobre la normal (amb mapa normal) → «cubemap» 2D llegit a (R.x, R.z) → rampa.
//    Es compon sobre l'escena refractada (t29): aquí mescla alfa normal sense refracció [I].
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const MARMOR = 'VFX_Model_AlphaBlend_Unlit_FX_Refraction_Cubemap_ColorRamp_01';
const P12: ParamDefs = {
  s: { Distortion_Intensity: 0.0, Opactiy_Intensity: 0.15, FresnelPower: 1.0, FresnelPower_Contrast: 1.0, Use_Fresnel: 0.0, ClipTest: 0.005, Cubemap_ContrastIntensity: 2.0, PreRamp_Intensity: 1.0, PostRamp_Intensity: 1.0, Use_ColorRamp: 0.0, Light_Intensity: 2.0, Reflection_Intensity: 0.2 },
  v: { Distortion_TextureUV: [1.0, 1.0], Distortion_PanSpeed: [1.0, 1.0] },
  t: ["Distortion_Texture", "OpacityMap", "NM_Map", "Cubemap_Map", "ColorRamp"],
};
reg(MARMOR, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P12, ['NM_Map']),
  fragmentShader: frag(declare(P12) + '\nuniform float u_fxHas_NM_Map;', /* glsl */ `
  float T = uTime;
  vec2 uv0 = fxDX(vUv), uv = uv0 + (fxS(t_Distortion_Texture, uv0 * u_Distortion_TextureUV + T * u_Distortion_PanSpeed).r * 2.0 - 1.0) * u_Distortion_Intensity;
  float o = fxS(t_OpacityMap, uv).r * u_Opactiy_Intensity;
  vec3 N = normalize(vNormal);
  vec3 V = vViewDir;
  vec3 nW = u_fxHas_NM_Map > 0.5 ? fxNmWorld(fxS(t_NM_Map, uv), N) : N;
  float d = dot(nW, V);
  float fr = fxPowP(1.0 - fxSat(d), u_FresnelPower) * u_FresnelPower_Contrast;
  float a = fxSat(mix(o, o * fr, u_Use_Fresnel) * vColor.a);
  if (a < u_ClipTest) discard;
  vec3 R = normalize(2.0 * nW * d - V);
  vec2 cs = fxPow2(fxS(t_Cubemap_Map, R.xz).rg, u_Cubemap_ContrastIntensity);
  float s = cs.x + cs.y;
  vec3 g = fxClamp0(t_ColorRamp, vec2(s * u_PreRamp_Intensity, 0.0)).rgb;
  vec3 col = mix(vec3(s), g * u_PostRamp_Intensity, u_Use_ColorRamp) * u_Light_Intensity;   // no × color del component [V]
  gl_FragColor = vec4(max(col, 0.0), a);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(MARMOR, 'refracció d\'escena (t29, Reflection_Intensity) omesa: mescla alfa'),
}));

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 14. VFX_Model_AlphaBlend_Unlit_Emissive_Cubemap_01 (bombolla del Sleeping). PS (FOR_1_ps.asm 25-98): com l'anterior
//    però el «cubemap» dona la màscara (× opacitat) i el color és un degradat de 3 colors × color del component.
// ═══════════════════════════════════════════════════════════════════════════════════════════════
const CUBE = 'VFX_Model_AlphaBlend_Unlit_Emissive_Cubemap_01';
const P13: ParamDefs = {
  s: { Distortion_Intensity: 0.0, Cubemap_ContrastIntensity: 2.0, CubeMap_Mult: 5.0, Opactiy_Intensity: 0.15, FresnelPower: 1.0, FresnelPower_Contrast: 1.0, Use_Fresnel: 0.0, ClipTest: 0.005, ColorGradient_ExponentMinToMid: 1.0, ColorGradient_ExponentMidToMax: 1.0, ColorGradient_PositionMid: 0.5, Use_ColorGradient: 0.0, Emissive_Mult: 1.0 },
  v: { Distortion_TextureUV: [1.0, 1.0], Distortion_PanSpeed: [1.0, 1.0], ColorGradient_MinColor: [0.0, 0.0, 0.0], ColorGradient_MidColor: [0.06392728, 0.0032199929, 0.4169884], ColorGradient_MaxColor: [0.36293435, 0.40387613, 1.0] },
  t: ["Distortion_Texture", "NM_Map", "Cubemap_Map", "OpacityMap"],
};
reg(CUBE, (inp: FxMatInput): FxMatSpec => ({
  uniforms: uniformsOf(inp, P13, ['NM_Map']),
  fragmentShader: frag(declare(P13) + '\nuniform float u_fxHas_NM_Map;', /* glsl */ `
  float T = uTime;
  vec2 uv0 = fxDX(vUv), uv = uv0 + (fxS(t_Distortion_Texture, uv0 * u_Distortion_TextureUV + T * u_Distortion_PanSpeed).r * 2.0 - 1.0) * u_Distortion_Intensity;
  vec3 N = normalize(vNormal);
  vec3 V = vViewDir;
  vec3 nW = u_fxHas_NM_Map > 0.5 ? fxNmWorld(fxS(t_NM_Map, uv), N) : N;
  float d = dot(nW, V);
  vec3 R = normalize(2.0 * nW * d - V);
  vec2 cs = fxPow2(fxS(t_Cubemap_Map, R.xz).rg, u_Cubemap_ContrastIntensity);
  float m = fxSat((cs.x + cs.y) * u_CubeMap_Mult);
  float oI = fxS(t_OpacityMap, uv).r * u_Opactiy_Intensity;
  float frC = fxPowP(1.0 - fxSat(d), u_FresnelPower) * u_FresnelPower_Contrast;
  float a = fxSat(mix(oI, oI * frC, u_Use_Fresnel) * vColor.a * m);
  if (a < u_ClipTest) discard;
  float mid = u_ColorGradient_PositionMid;
  vec3 c = mix(u_ColorGradient_MinColor, u_ColorGradient_MidColor, fxPowP(fxSat(m / mid), u_ColorGradient_ExponentMinToMid));
  c = mix(c, u_ColorGradient_MaxColor, fxPowP(fxSat((m - mid) / (1.0 - mid)), u_ColorGradient_ExponentMidToMax));
  vec3 col = mix(vColor.rgb, c * vColor.rgb, u_Use_ColorGradient) * u_Emissive_Mult;
  gl_FragColor = vec4(max(col, 0.0), a);
`),
  blend: 'alpha',
  twoSided: false,
  depthWrite: false,
  font: FONT(CUBE, 'AlphaBlend; mapa normal amb base de tangents per derivades [I]'),
}));
