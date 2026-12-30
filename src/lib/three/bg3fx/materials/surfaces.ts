/**
 * Superfícies del joc (SURFACE_*, v6.95 ronda 2), traduïdes de l'asm (`build/shaders/<família>/FOR_1_ps.asm`, DX11).
 *
 * Al joc les superfícies són decals diferits: el PS reconstrueix la posició de món des de la profunditat, fa UV planars
 * amb el món (xz / Tilling) i llegeix dues entrades del motor: `_SurfaceMask` (graella de cel·les de la superfície:
 * gather4 de l'id de cel·la, filtrat bilineal) i `_AiHeightAndWalkableMask` (alçada del terra caminable). Totes dues
 * s'exporten com a Engine_White; aquí la malla és el disc `fx/mesh/SURFACE_Disc_01.glb` i la màscara es refà al shader
 * (`fxMask`): cel·les de 0,5 m amb el centre dins del radi, filtrades bilineals, amb la consulta desplaçada pel soroll
 * (`Tilling_WarpNoise`, `Intensity`), × alfa del component [V graella, filtre i paràmetres; I mida de la cel·la i soroll].
 * Sense això el toll era una el·lipse perfecta. L'alfa del component porta l'entrada i la sortida de la superfície
 * (`FadeInSpeed`/`FadeOutSpeed`, player.ts): com que multiplica la MÀSCARA i no l'opacitat, el toll creix pel llindar de
 * la vora (primer les taques més denses), com al vídeo de Grease [V vídeo].
 * UV planars amb `vWorldPos.xz` en unitats de l'app (metres).
 * Les il·luminades (greix, àcid, lianes, fulles i arrels) es pinten amb l'escena (contract.ts `scene`) i fan el PBR amb el
 * mapa físic (R metall, G rugositat, B oclusió), el de normals i `Reflectance` (light.ts `fxPbr`); s'omet la iridescència [I].
 *
 *  1. VFX_Surface_AlphaBlend_Distortion — Grease (il·luminada)
 *  2. VFX_Surface_AlphaBlend_Unlit_Emissive_UVDistortion_Dual_Flowmap — Stinking Cloud (núvol a terra, emissiu)
 *  3. VFX_Surface_Base_GM_AlphaBlend — lianes de terra (il·luminada + emissiu)
 *  4. VFX_Surface_Base_AlphaBlend_Fluid_Bubbles — àcid (il·luminada)
 *  5. IP_VFX_Surface_AlphaBlend_Unlit_Emissive_WPO_VAT_FakeParticles_Flipbook_01 — partícules VAT del núvol
 */
import { normalSwizzle } from '../data';
import { registerFamily, type FxMatInput, type FxMatSpec } from './contract';
import { COMMON, uni } from './malles4';
import { nrmAt, physAt } from './maps';
import { FX_DX_GLSL } from './sample';

type V = number[];
/** proves: `?fxdbg=<nom>` pinta variables internes d'un shader (només a la pàgina de proves) */
const DBG = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxdbg') ?? '' : '';
const SURF = /* glsl */`${COMMON}
varying vec3 vWorldPos;
// mescla de vora comuna (Distortion l.122-139 / Fluid_Bubbles): ew = max(1 − clamp(Edge_Width, 0,1..1), 0,2),
// interval clamp(ew + Edge_Range, 0,3..1) − ew, smoothstep. Amb Edge_Range 0 el joc fa un tall net: aquí, d'un píxel
float fxEdge(float s, float width, float range) {
  float ew = max(1.0 - clamp(width, 0.1, 1.0), 0.2);
  float er = clamp(ew + range, 0.3, 1.0) - ew;
  return fxSm((s - ew) / max(er, 1.5 * fwidth(s) + 1e-4));
}
`;

/** Màscara de superfície (`_SurfaceMask`): el disc surt una mica més gran perquè el soroll pugui treure la vora enfora. */
const MASK_VS = /* glsl */`
varying vec3 vFxDisc;     // xz centre (món), radi
varying float vFxMaskA;   // alfa del component (sense la vora fosa del disc)
vec3 fxPosition(vec3 p) {
  float R = max(iScale.x, 1e-3);
  vFxDisc = vec3(iPos.xz, R);
  vFxMaskA = iColor.a;
  return p * (1.0 + (u_Intensity + 0.5) / R);
}`;
const MASK = /* glsl */`
varying vec3 vFxDisc;
varying float vFxMaskA;
float fxHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float fxNoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + 1.0), f.x), f.y);
}
// cel·la de 0,5 m: 1 si té el centre dins de la superfície
float fxCell(vec2 c) { return step(distance((c + 0.5) * 0.5, vFxDisc.xy), vFxDisc.z); }
// P: posició (m); tile: metres per rajola del soroll; amp: recorregut del desplaçament (m); off: desplaçament del soroll
float fxMask(vec2 P, float tile, float amp, vec2 off) {
  vec2 q = P / max(tile, 1e-2) + off;
  vec2 n = 0.65 * vec2(fxNoise(q * 3.0), fxNoise(q * 3.0 + 31.7)) + 0.35 * vec2(fxNoise(q * 7.0 + 5.3), fxNoise(q * 7.0 + 47.1));
  vec2 g = (P + (n - 0.5) * amp) * 2.0 - 0.5, c = floor(g), f = g - c;
  float m = mix(mix(fxCell(c), fxCell(c + vec2(1.0, 0.0)), f.x), mix(fxCell(c + vec2(0.0, 1.0)), fxCell(c + 1.0), f.x), f.y);
  return m * clamp(vFxMaskA, 0.0, 1.0);
}
`;

/** Lectura del mapa físic i del de normals d'una superfície il·luminada: el paràmetre es busca pel nom (cada una en té un). */
function maps(inp: FxMatInput): string {
  const key = (re: RegExp) => Object.keys(inp.textures).find(k => re.test(k) && inp.textures[k]);
  const pm = key(/^_?physical/i), nm = key(/normal|^_?NM(?:_|$)/i);
  const t = (k: string) => 't_' + k.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '').replace(/__+/g, '_');
  return `
vec3 fxPhys(vec2 uv) { return ${pm ? `texture2D(${t(pm)}, uv).rgb` : 'vec3(0.0, 0.5, 1.0)'}; }
vec3 fxNrm(vec2 uv, float k) { return ${nm ? `fxUpNormal(texture2D(${t(nm)}, uv).${normalSwizzle(inp.textures[nm])}, k)` : 'vec3(0.0, 1.0, 0.0)'}; }
`;
}

// ═══════════ 1. Grease ═══════════
const GREASE = 'VFX_Surface_AlphaBlend_Distortion';
const GREASE_S = { Tilling_WarpNoise: 2, Intensity: 0.8, Tilling: 4, Tilling_FlowMap: 4, Speed_Distortion: 0.025, Distortion_Intensity: 0.25, Edge_Width: 0.5, Edge_Range: 0, MinOpacity: 1, Normal_Intensity: 1, Reflectance: 0.5 };
const GREASE_V: Record<string, V> = { GM_Color: [0, 0, 0] };
const GREASE_FS = (inp: FxMatInput) => /* glsl */`${SURF}${MASK}${maps(inp)}
void main() {
  vec2 P = vWorldPos.xz;
  // UV (ps l.55-64): Basecolor a P/Tilling + FlowMap(P/Tilling_FlowMap + t·Speed·(−½,½)).xy × Distortion_Intensity
  vec2 fuv = P / u_Tilling_FlowMap + uTime * u_Speed_Distortion * vec2(-0.5, 0.5);
  vec2 uv = P / u_Tilling + texture2D(t_FlowMap, fuv).xy * u_Distortion_Intensity;
  vec4 base = texture2D(t_Basecolor, uv);
  // màscara (l.66-120): m = màscara de superfície; s = sat(smoothstep(m ≥ 0,95) + base.a)
  float m = fxMask(P, u_Tilling_WarpNoise, u_Intensity, vec2(0.0));
  float s = fxSat(fxSm(step(0.95, m)) + base.a);
  float e = fxEdge(m * s, u_Edge_Width, u_Edge_Range);
  float a = (base.a * s * m * (1.0 - u_MinOpacity) + u_MinOpacity) * e;
  if (a < 0.004) discard;
  // color (l.143-144, 224-240): PBR; emissiu = base.a × base × GM_Color
  vec3 pm = fxPhys(uv);
  vec3 col = fxPbr(base.rgb, pm.r, pm.g, u_Reflectance, pm.b, fxNrm(uv, u_Normal_Intensity)) + base.a * base.rgb * u_GM_Color;
  gl_FragColor = vec4(max(col, 0.0), a);
}`;
registerFamily(GREASE, (inp): FxMatSpec => ({
  fragmentShader: GREASE_FS(inp), vertexChunk: MASK_VS, uniforms: uni(inp, GREASE_S, GREASE_V, []),
  blend: 'alpha', twoSided: true, depthWrite: false, scene: true,
  font: `${GREASE} FOR_1_ps [V]; màscara de cel·les refeta al shader, PBR amb la llum de l'escena [I]`,
}));

// ═══════════ 2. Stinking Cloud (Dual Flowmap) ═══════════
const CLOUD = 'VFX_Surface_AlphaBlend_Unlit_Emissive_UVDistortion_Dual_Flowmap';
const CLOUD_S = {
  Layer_02_Dist: 0.36, Layer_02_Flow_Speed: 0.25, Layer_02_Flow_TimeCurve: 0.5, _Layer_02_Blend: 0.6, Layer_01_Dist: 0.1,
  Layer_01_Flow_Speed: 0.5, Layer_01_Flow_TimeCurve: 1.5, Opacity_Contrast: 2, Tilling_Edge_Mask: 4, Intensity: 0.8,
  DeformationRange: 0.8, Alpha_Clip: 0.01, Gradient_Min_Emissive: 1, Gradient_Mid_Emissive: 1, Gradient_Max_Emissive: 1,
  Mid_Pos: 0.5, Enviro_Lightning_Mix: 0,
};
const CLOUD_V: Record<string, V> = {
  Layer_02_Tiling: [2, 2], Layer_Scroll_02: [-0.01, 0.01], Layer2_Tilling_Dist: [4, 4], Dist_Scroll_02: [0.001, 0.1],
  Tilling: [4, 4], Layer_Scroll_01: [-0.02, 0.02], Tilling_Dist: [4, 4], Dist_Scroll_01: [0.02, 0.025], Edge_Scroll: [-0.02, 0.02],
  Gradient_Min: [0.01, 0.01, 0.01], Gradient_Mid: [0.027, 0.027, 0.027], Gradient_Max: [0.216, 0.216, 0.216],
};
const CLOUD_FS = /* glsl */`${SURF}${MASK}
// capa amb dues fases de flux (ps l.42-73 / 77-104): fase a = fract(t·speed), b = fract(t·speed + ½), desplaçament
// d × a^corba, barreja |2a − 1|
float fxFlow(vec2 uv, vec2 d, float speed, float curve) {
  float a = fract(uTime * speed);
  float b = fract(uTime * speed + 0.5);
  float sA = texture2D(t_Layers_Texture, uv + d * fxPw(max(a, 1e-4), curve)).r;
  float sB = texture2D(t_Layers_Texture, uv + d * fxPw(max(b, 1e-4), curve)).r;
  return mix(sA, sB, abs(a * 2.0 - 1.0));
}
void main() {
  vec2 P = vWorldPos.xz;
  // capa 2: distorsió (1 − Dist_RG)·2 − 1 a P/Layer2_Tilling_Dist + sin(t·Dist_Scroll_02)
  vec2 d2 = ((1.0 - texture2D(t_Dist_RG_Texture, P / u_Layer2_Tilling_Dist + sin(uTime * u_Dist_Scroll_02)).xy) * 2.0 - 1.0) * u_Layer_02_Dist;
  float m2 = fxFlow(P / u_Layer_02_Tiling + uTime * u_Layer_Scroll_02, d2, u_Layer_02_Flow_Speed, u_Layer_02_Flow_TimeCurve);
  m2 = (m2 - 0.5) * u_Layer_02_Blend + 0.5;
  // capa 1: distorsió Dist_RG·2 − 1 a P/Tilling_Dist + cos(t·Dist_Scroll_01)
  vec2 d1 = (texture2D(t_Dist_RG_Texture, P / u_Tilling_Dist + cos(uTime * u_Dist_Scroll_01)).xy * 2.0 - 1.0) * u_Layer_01_Dist;
  float m1 = fxFlow(P / u_Tilling + uTime * u_Layer_Scroll_01, d1, u_Layer_01_Flow_Speed, u_Layer_01_Flow_TimeCurve);
  float v = 2.0 * m2 * m1;                                      // dp2(m2, m1) (l.105)
  // opacitat (l.140-166): min(|v|^Opacity_Contrast, 1) × màscara^DeformationRange; tall a Alpha_Clip
  float op = min(fxPw(v, u_Opacity_Contrast), 1.0);
  float m = fxMask(P, u_Tilling_Edge_Mask, u_Intensity, uTime * u_Edge_Scroll);
  float a = m > 0.0 ? op * fxPw(m, u_DeformationRange) : 0.0;
  if (a - u_Alpha_Clip < 0.0) discard;
  // color (l.212-224): gradient Min → Mid → Max per v (Mid_Pos), × (Enviro_Lightning_Mix·(L − 1) + 1)
  vec3 c = u_Gradient_Min * u_Gradient_Min_Emissive;
  c = mix(c, u_Gradient_Mid * u_Gradient_Mid_Emissive, fxSat(v / u_Mid_Pos));
  c = mix(c, u_Gradient_Max * u_Gradient_Max_Emissive, fxSat((v - u_Mid_Pos) / (1.0 - u_Mid_Pos)));
  c *= u_Enviro_Lightning_Mix * (fxEnvLight() - 1.0) + 1.0;
  gl_FragColor = vec4(max(c, 0.0), a);
}`;
registerFamily(CLOUD, (inp): FxMatSpec => ({
  fragmentShader: CLOUD_FS, vertexChunk: MASK_VS, uniforms: uni(inp, CLOUD_S, CLOUD_V, []),
  blend: 'alpha', twoSided: true, depthWrite: false, noSoft: true,
  font: `${CLOUD} FOR_1_ps [V]; màscara de cel·les refeta al shader (el soroll de la vora és el t2 del joc) [I]`,
}));

// ═══════════ 3. Lianes de terra (Base_GM) ═══════════
const VINES = 'VFX_Surface_Base_GM_AlphaBlend';
const VINES_S = { Tilling: 3, Intensity: 0.8, DeformationRange: 0.8, Emissive_Intensity: 1, Mask_On_Off: 0, Mask_Tilling: 3, Flickering_Speed: 0.1, Normal_Intensity: 1, Reflectance: 0.5 };
const VINES_V: Record<string, V> = { Emmissive_color: [0, 0.2997, 1] };
const VINES_FS = (inp: FxMatInput) => /* glsl */`${SURF}${MASK}${maps(inp)}
void main() {
  vec2 P = vWorldPos.xz;
  vec2 uv = P / u_Tilling;
  // opacitat (ps l.70-102): màscara^DeformationRange × BaseColor.a
  vec4 base = texture2D(t_BaseColor, uv);
  float m = fxMask(P, 2.0, u_Intensity, vec2(0.0));
  float a = m > 0.0 ? fxPw(m, u_DeformationRange) * base.a : 0.0;
  if (a < 0.004) discard;
  // emissiu (l.103-114): Emissive × Emmissive_color × Emissive_Intensity × (1 − Mask_On_Off·(1 − Noise))
  vec2 nuv = P / u_Mask_Tilling;
  nuv += u_Flickering_Speed * (uTime * vec2(1.0, -1.0) + nuv);
  float n = fxSat(texture2D(t_Noise, nuv).r);
  vec3 E = texture2D(t_Emissive, uv).rgb * u_Emmissive_color * u_Emissive_Intensity * (1.0 - fxSat(u_Mask_On_Off) * (1.0 - n));
  vec3 pm = fxPhys(uv);
  gl_FragColor = vec4(max(fxPbr(base.rgb, pm.r, pm.g, u_Reflectance, pm.b, fxNrm(uv, u_Normal_Intensity)) + E, 0.0), a);
}`;
registerFamily(VINES, (inp): FxMatSpec => ({
  fragmentShader: VINES_FS(inp), vertexChunk: MASK_VS, uniforms: uni(inp, VINES_S, VINES_V, []),
  blend: 'alpha', twoSided: true, depthWrite: false, scene: true,
  font: `${VINES} FOR_1_ps [V]; màscara de cel·les refeta al shader, PBR amb la llum de l'escena [I]`,
}));

// ═══════════ 4. Àcid (Fluid_Bubbles) ═══════════
const ACID = 'VFX_Surface_Base_AlphaBlend_Fluid_Bubbles';
const ACID_S = {
  Tilling_WarpNoise: 2, Intensity: 0.8, Tilling: 3, IntensityMap: 1, Edge_Width: 0.5, Edge_Range: 0, MinOpacity: 1,
  Emissive_Intensity: 1, Mask_On_Off: 0, Noise_Tilling: 1, Flickering_Speed: 0.1, Wave_Intensity: 1, Tilling_Waves: 3,
  Speed_Waves: 0.5, Normal_Intensity: 1, Iridescence_Opacity: 0, Reflectance: 0.5,
};
const ACID_V: Record<string, V> = { Distortion_Min_Max_Range: [-0.03, 0.1] };
const ACID_FS = (inp: FxMatInput) => /* glsl */`${SURF}${MASK}${maps(inp)}
void main() {
  vec2 P = vWorldPos.xz;
  // UV (ps l.62-81): flux Flow_map.xy·2 − 1 × llindar animat Threshold_map(u) → Distortion_Min_Max_Range
  vec2 uv = P / u_Tilling;
  vec3 fl = texture2D(t_Flow_map, uv).xyz;
  float u = mix(fl.z, u_Intensity * 0.5, u_IntensityMap) * 8.0 - 4.0 + fract(uTime * 0.125) * 4.0 - 4.0;
  float th = fxS(t_Threshold_map, vec2(u)).r;
  uv += (fl.xy * 2.0 - 1.0) * mix(u_Distortion_Min_Max_Range.y, u_Distortion_Min_Max_Range.x, th);
  vec4 base = texture2D(t_BaseColor, uv);
  // màscara (l.98-140): s = sat(min(smoothstep(sat((m − 0,9)·10)) + smoothstep(sat((base.a − 0,5)·100)), 1) × m)
  float m = fxMask(P, u_Tilling_WarpNoise, u_Intensity, vec2(0.0));
  float s = fxSat(min(fxSm((m - 0.9) * 10.0) + fxSm((base.a - 0.5) * 100.0), 1.0) * m);
  float e = fxEdge(s, u_Edge_Width, u_Edge_Range);
  float a = (base.a * s * (1.0 - u_MinOpacity) + u_MinOpacity) * e;
  if (a < 0.004) discard;
  // emissiu (l.141-152) amb parpelleig de Noise
  vec2 nuv = uv * u_Noise_Tilling + u_Flickering_Speed * (uTime * vec2(1.0, -1.0) + uv * u_Noise_Tilling);
  float n = fxSat(texture2D(t_Noise, nuv).r);
  vec3 E = texture2D(t_Emissive, uv).rgb * u_Emissive_Intensity * (1.0 - fxSat(u_Mask_On_Off) * (1.0 - n));
  vec3 pm = fxPhys(uv);
  gl_FragColor = vec4(max(fxPbr(base.rgb, pm.r, pm.g, u_Reflectance, pm.b, fxNrm(uv, u_Normal_Intensity)) + E, 0.0), a);
}`;
registerFamily(ACID, (inp): FxMatSpec => ({
  fragmentShader: ACID_FS(inp), vertexChunk: MASK_VS, uniforms: uni(inp, ACID_S, ACID_V, []),
  blend: 'alpha', twoSided: true, depthWrite: false, scene: true,
  font: `${ACID} FOR_1_ps [V]; màscara de cel·les refeta al shader, PBR amb la llum de l'escena; ones i iridescència omeses [I]`,
}));

// ═══════════ 5. Partícules VAT del núvol (FakeParticles_Flipbook) ═══════════
const VATF = 'IP_VFX_Surface_AlphaBlend_Unlit_Emissive_WPO_VAT_FakeParticles_Flipbook_01';
const VATF_S = {
  Frame_rate: 10, Frames: 256, BoundingMax: 42.077, BoundingMin: -26.158, Flipbook_Frames: 31, Distortion_PanningSpeed: 0.25,
  Distortion_Invert: 0, Distortion_Map_Use_RG: 0, Distortion_Mult: 0, Lightmap_MaskHack: 0, Opacity_Power: 2,
  DepthDifferenceBlendDistance: 0.25, FogColorAmount: 1, Enviro_Lightning_Mix: 1, Mid_Pos: 0.5,
};
const VATF_V: Record<string, V> = {
  ActivePixels_XY: [1, 256], PaddeSize_XY: [16, 256], Random_Speed_Min_Max: [0.8, 1], Part_Random_Scale_Min_Max: [0.5, 1.4],
  Random_Flipbook_Start: [0, 0.5], Random_Flipbook_Speed: [0.5, 1], Flipbook_XY: [8, 4], Distortion_UVTiling: [8, 4],
  Distortion_PanningAxis: [1, -1], Particle_xyz_Offset: [0, 0.2, 0], Gradient_Min: [0.01, 0.01, 0.01],
  Gradient_Mid: [0.027, 0.027, 0.027], Gradient_Max: [0.216, 0.216, 0.216], Part_Life_ScaleXY_Min_Max: [0.5, 0.5, 2.5, 2.5],
  UseChannel_RGBA: [0, 1, 0, 0],
};
const VATF_T = ['_Pos_Texture', '_Cmp_Texture', 't_1', 'Distortion_Map', 'Flipbook_Texture', 't3'];
// aleatoris per instància (VS l.1-12): hash de l'SV_InstanceID (+0, 682, 1367, 2039) + llavor de l'objecte (cb0[4], aquí
// 0 [I]). L'id ve a iMisc.z × 4093 (player.ts, InstanceVisual) [V].
const VATF_RND = /* glsl */`
vec4 fxVatRnd(float r) {
  vec4 a = fract((vec4(floor(r * 4093.0 + 0.5)) + vec4(0.0, 682.0, 1367.0, 2039.0)) / 2047.141602);
  vec4 b = a * 2047.141602;
  a = vec4(b.x, a.y, b.z, a.w);
  return fract(b * fract(a * vec4(1.618034, 3312.344727, 1.618034, 3312.344727)));
}
// El joc avança el VAT amb el rellotge GLOBAL del motor (cb13[0].x, VS l.57 / PS), no amb el de l'efecte: quan es crea el
// núvol, cada partícula ja és a una fase qualsevol del seu cicle (32 files = 8/velocitat s) i la boira és espessa des del
// primer moment. Amb el rellotge de l'efecte totes naixien alhora (vida ≈ 0: alfa de la corba t3 ≈ 0, mida mínima) i només
// es veien quatre brins. Rellotge = el de l'efecte + una volta sencera del VAT de la partícula més lenta
// (Frames / (Frame_rate · Random_Speed_Min)), que posa totes les fases en règim [V asm i dades; I l'origen exacte].
float fxVatT() { return uTime + u_Frames / max(u_Frame_rate * u_Random_Speed_Min_Max.x, 1e-3); }
vec2 fxVatUv(vec2 idx, vec4 R, float t) {
  vec2 tc = u_ActivePixels_XY / u_PaddeSize_XY * idx;
  vec2 rr = max(floor(R.xz * 100.0 + 0.5) / 100.0, 0.0);
  float speed = u_Random_Speed_Min_Max.x + rr.x * (u_Random_Speed_Min_Max.y - u_Random_Speed_Min_Max.x);
  return vec2(tc.x, tc.y + (rr.y + t) * speed * u_Frame_rate / u_Frames);
}
`;
// VS (FOR_0_vs.asm l.13-122): la base del quad és la de la càmera (cb11[0..2], files de la rotació vista → món) amb
// l'escala de l'objecte: el quad (malla d'un sol quad ±0,707 al pla XY) i el desplaçament del VAT (_Pos_Texture, x,z,−y
// entre BoundingMin/Max × 0,01, + Particle_xyz_Offset) giren amb la càmera («fake particles» encarades) [V: cb11 és el
// buffer de la vista; I: que les files 0..2 siguin la base de la càmera]. Mida = Part_Life_ScaleXY per la corba t_1 de
// la vida (_Cmp_Texture.x) × escala aleatòria, sumada en món per la direcció de la cantonada, sense l'escala de
// l'objecte [V]; en unitats de l'app (k = 1) [I].
const VATF_VS = FX_DX_GLSL + VATF_RND + /* glsl */`
varying vec2 vVatIdx;
varying vec4 vVatR;
#ifdef FX_MESH
#define FX_VAT_IDX fxDX(uv1)
#else
#define FX_VAT_IDX fxDX(uv)
#endif
vec3 fxVatQr(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 fxVatW2O(vec3 w) {
  vec3 l = fxVatQr(vec4(-iQuat.xyz, iQuat.w), w);
  float c = cos(iPos.w), s = sin(iPos.w);
  l = vec3(l.x * c + l.y * s, -l.x * s + l.y * c, l.z);
  return l / max(abs(iScale.xyz), vec3(1e-6));
}
vec3 fxPosition(vec3 p) {
  vec4 R = fxVatRnd(iMisc.z);
  vVatIdx = FX_VAT_IDX; vVatR = R;
  vec2 tc = fxVatUv(FX_VAT_IDX, R, fxVatT());
  vec3 P = FX_VAT_POS(t_Pos_Texture, tc).xyz;
  float mn = u_BoundingMin * 0.01, mx = u_BoundingMax * 0.01;
  vec3 t = mn + (mx - mn) * P;
  vec3 q = p + vec3(t.x, t.z, -t.y) + u_Particle_xyz_Offset;
  vec3 S = abs(iScale.xyz);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 camB = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 W = camR * S.x * q.x + camU * S.y * q.y + camB * S.z * q.z;
  vec3 Wc = camR * S.x * p.x + camU * S.y * p.y + camB * S.z * p.z;
  float life = FX_VAT_CMP(t_Cmp_Texture, tc).r;
  float cv = fxS(t_t_1, vec2(life, 0.0)).r;
  vec4 L = u_Part_Life_ScaleXY_Min_Max;
  vec3 sz = (L.xyy + cv * (L.zww - L.xyy)) * (u_Part_Random_Scale_Min_Max.x + floor(R.z * 100.0 + 0.5) / 100.0 * (u_Part_Random_Scale_Min_Max.y - u_Part_Random_Scale_Min_Max.x));
  W += (length(Wc) > 1e-6 ? normalize(Wc) : vec3(0.0)) * sz;
  return fxVatW2O(W);
}`;
const VATF_FS = /* glsl */`${SURF}
varying vec2 vVatIdx;
varying vec4 vVatR;
${VATF_RND}
void main() {
  vec2 tc = fxVatUv(vVatIdx, vVatR, fxVatT());
  vec2 cmp = FX_VAT_CMP(t_Cmp_Texture, tc).xy;                 // x = vida, y = esvaïment
  // fotograma (ps l.53-73): vida → inici/velocitat aleatoris → Flipbook_Frames, barreja amb el següent
  vec2 rr = clamp(floor(vVatR.xyz * 100.0 + 0.5).yz / 100.0, 0.0, 1.0);
  float st = mix(u_Random_Flipbook_Start.x, u_Random_Flipbook_Start.y, rr.x);
  float sp = mix(u_Random_Flipbook_Speed.x, u_Random_Flipbook_Speed.y, rr.x);
  float f = fract(sp * (clamp(cmp.x, 0.0, 0.99) * (1.0 - st) + st));
  float fb = fract(f * u_Flipbook_Frames);
  float fr = f * u_Flipbook_Frames - fb;
  // distorsió (l.74-84)
  vec2 uv = fxDX(vUv);
  vec2 duv = uv * u_Distortion_UVTiling + (uTime * u_Distortion_PanningSpeed + rr.y) * u_Distortion_PanningAxis;
  vec2 d = fxS(t_Distortion_Map, duv).xy;
  d = mix(d, 1.0 - d, u_Distortion_Invert) * 2.0 - 1.0;
  d = mix(vec2(d.x), d, u_Distortion_Map_Use_RG) * u_Distortion_Mult;
  vec2 inv = 1.0 / u_Flipbook_XY;
  vec2 c0 = vec2(mod(fr, u_Flipbook_XY.x), floor(fr * inv.x));
  vec2 c1 = vec2(mod(fr + 1.0, u_Flipbook_XY.x), floor((fr + 1.0) * inv.x));
  vec4 s = mix(fxS(t_Flipbook_Texture, (c0 + uv) * inv + d), fxS(t_Flipbook_Texture, (c1 + uv) * inv + d), fb);
  // opacitat (l.125-163): ((1 − esvaïment) × corba t3(vida) × màscara)^Opacity_Power × màscara de superfície
  float mk = mix(s.r, max(max(s.r, s.g), s.b), u_Lightmap_MaskHack);
  float op = fxPw((1.0 - cmp.y) * fxS(t_t3, vec2(cmp.x, 0.0)).r * mk, u_Opacity_Power);
  float a = op * vColor.a;
  ${DBG === 'vatf' ? 'gl_FragColor = vec4(cmp.x, 1.0 - cmp.y, mk, 1.0); return;' : ''}
  if (a - 0.01 < 0.0) discard;
  // color (l.237-249): gradient Min → Mid → Max pel canal UseChannel_RGBA × llum de l'entorn
  float g = fxSat(dot(s, vec4(u_UseChannel_RGBA)));
  vec3 c = mix(u_Gradient_Min, u_Gradient_Mid, fxSat(g / u_Mid_Pos));
  c = mix(c, u_Gradient_Max, fxSat((g - u_Mid_Pos) / (1.0 - u_Mid_Pos)));
  c *= u_Enviro_Lightning_Mix * (u_FogColorAmount * fxEnvLight() - 1.0) + 1.0;
  gl_FragColor = vec4(max(c, 0.0), a);
}`;
// una textura VAT (.f16) no es gira en carregar-la; si aquesta en particular ve d'una imatge normal, sí
const vatRead = (inp: FxMatInput): string => (['Pos', 'Cmp'] as const)
  .map(k => `#define FX_VAT_${k.toUpperCase()} ${inp.textures[`_${k}_Texture`]?.flipY === false ? 'fxSV' : 'fxS'}\n`).join('');
registerFamily(VATF, (inp): FxMatSpec => ({
  fragmentShader: vatRead(inp) + VATF_FS, vertexChunk: vatRead(inp) + VATF_VS, uniforms: uni(inp, VATF_S, VATF_V, VATF_T),
  blend: 'alpha', twoSided: true, depthWrite: false,
  font: `${VATF} FOR_0_vs/FOR_1_ps [V]; aleatoris per instància de iMisc.z, mida en unitats de l'app [I]; esvaïment a prop de la càmera omès`,
}));

// ═══════════ 6–7. Fulles i arrels de les lianes de terra (malles il·luminades AlphaTest de dues cares) ═══════════
// IP_Wind_GrassFlowers_AlphaTest_2S_No_Decals (ps l.52-98): tall basecolor.a × alfa < 0,2 × alfa (SeeThrough = 0);
// IP_VFX_Model_AlphaTest_DefaultLit_Emissive_TwoSided_Wind_01 (ps l.52-96): tall a 0,5 × alfa i emissiu
// Emissive_Map × Noise(món.xy/Noise_Tilling + (−1,1)·t·Flickering_Speed + uv) × Emissive × Emissive_Intensity [V].
// El vent del VS (Soupleness) s'omet [I].
const LEAVES = 'IP_Wind_GrassFlowers_AlphaTest_2S_No_Decals';
const ROOTS = 'IP_VFX_Model_AlphaTest_DefaultLit_Emissive_TwoSided_Wind_01';
const FOLIAGE_FS = (inp: FxMatInput, clip: string, emissive: boolean) => /* glsl */`${SURF}
void main() {
  vec4 base = texture2D(t_basecolor, vUv);
  if (base.a * vColor.a - ${clip} * vColor.a < 0.0) discard;
  vec3 pm = ${physAt(inp, 'physicalmap', 'vUv')};
  vec3 N = fxNormalMap(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), vUv, ${nrmAt(inp, 'normalmap', 'vUv')}, 1.0);
  vec3 col = fxPbr(base.rgb, pm.r, pm.g, u_Reflectance, pm.b, N);
${emissive ? `  float n = texture2D(t_Noise, vWorldPos.xy / u_Noise_Tilling + uTime * u_Flickering_Speed * vec2(-1.0, 1.0) + vUv).r;
  col += texture2D(t_Emissive_Map, vUv).rgb * n * u_Emissive * u_Emissive_Intensity;` : ''}
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
registerFamily(LEAVES, (inp): FxMatSpec => ({
  fragmentShader: FOLIAGE_FS(inp, '0.2', false), uniforms: uni(inp, { Reflectance: 0.5 }, {}, []),
  blend: 'alphatest', twoSided: true, depthWrite: true, scene: true,
  font: `${LEAVES} FOR_1_ps [V]; vent omès, PBR amb la llum de l'escena [I]`,
}));
registerFamily(ROOTS, (inp): FxMatSpec => ({
  fragmentShader: FOLIAGE_FS(inp, '0.5', true), uniforms: uni(inp, { Noise_Tilling: 6, Flickering_Speed: 0.1, Emissive_Intensity: 1, Reflectance: 0.5 }, { Emissive: [1, 1, 1] }, []),
  blend: 'alphatest', twoSided: true, depthWrite: true, scene: true,
  font: `${ROOTS} FOR_1_ps [V]; vent omès, PBR amb la llum de l'escena [I]`,
}));
