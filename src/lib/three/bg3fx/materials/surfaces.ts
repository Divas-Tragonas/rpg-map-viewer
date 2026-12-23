/**
 * Superfícies del joc (SURFACE_*, v6.95 ronda 2), traduïdes de l'asm (`build/shaders/<família>/FOR_1_ps.asm`, DX11).
 *
 * Al joc les superfícies són decals diferits: el PS reconstrueix la posició de món des de la profunditat, fa UV planars
 * amb el món (xz / Tilling) i llegeix dues entrades del motor: `_SurfaceMask` (graella de cel·les de la superfície:
 * gather4 de l'id de cel·la, filtrat bilineal) i `_AiHeightAndWalkableMask` (alçada del terra caminable). Totes dues
 * s'exporten com a Engine_White; aquí la superfície és el disc `fx/mesh/SURFACE_Disc_01.glb` i la màscara és l'alfa
 * del seu color de vèrtex (COLOR_0.a, que s'esvaeix a la vora) × alfa del component (`vColor.a`) [I]. Com que la
 * màscara és per vèrtex, la deformació de la vora pel soroll (desplaçament de la consulta de la màscara) no es fa [I].
 * UV planars amb `vWorldPos.xz` en unitats de l'app (= metres del joc quan k = 1, com a la demo) [I].
 * Les il·luminades fan aquí només el difús amb la llum compartida FX_LIGHT; s'ometen l'especular/IBL, el mapa de normals
 * (normal = amunt), la iridescència i les ombres [I].
 *
 *  1. VFX_Surface_AlphaBlend_Distortion — Grease (il·luminada)
 *  2. VFX_Surface_AlphaBlend_Unlit_Emissive_UVDistortion_Dual_Flowmap — Stinking Cloud (núvol a terra, emissiu)
 *  3. VFX_Surface_Base_GM_AlphaBlend — lianes de terra (il·luminada + emissiu)
 *  4. VFX_Surface_Base_AlphaBlend_Fluid_Bubbles — àcid (il·luminada)
 *  5. IP_VFX_Surface_AlphaBlend_Unlit_Emissive_WPO_VAT_FakeParticles_Flipbook_01 — partícules VAT del núvol
 */
import { registerFamily, type FxMatSpec } from './contract';
import { COMMON, uni } from './malles4';

type V = number[];
/** proves: `?fxdbg=<nom>` pinta variables internes d'un shader (només a la pàgina de proves) */
const DBG = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxdbg') ?? '' : '';
const SURF = /* glsl */`${COMMON}
varying vec3 vWorldPos;
const vec3 UP = vec3(0.0, 1.0, 0.0);
// mescla de vora comuna (Distortion l.122-139 / Fluid_Bubbles): ew = max(1 − clamp(Edge_Width, 0,1..1), 0,2),
// interval clamp(ew + Edge_Range, 0,3..1) − ew, smoothstep
float fxEdge(float s, float width, float range) {
  float ew = max(1.0 - clamp(width, 0.1, 1.0), 0.2);
  float er = clamp(ew + range, 0.3, 1.0) - ew;
  return fxSm((s - ew) / er);
}
// llum de l'entorn per als no il·luminats que la barregen (Enviro_Lightning_Mix): SH ambient + sol × fase de
// Henyey-Greenstein (ps Dual_Flowmap l.182-203, FakeParticles l.181-202: (1 − g²)/(4π·(1 + g² − 2g·cos)^1,5), g = cb6[20].z)
// [V]. g no es coneix: fase isòtropa [I]. Unitats: la llum de l'app és la d'un blanc difús (blanc = sol·cos, sense 1/π;
// fxDiffuse), és a dir sol_app = E_sol/π; la radiància dispersada és E_sol·fase = π·sol_app/(4π) = sol_app/4 [V
// unitats]. Abans s'hi posava 1/(4π) sobre sol_app (π vegades massa fosc).
vec3 fxEnvLight() { return uFxAmbient + uFxSunColor * 0.25; }
`;

// ═══════════ 1. Grease ═══════════
const GREASE = 'VFX_Surface_AlphaBlend_Distortion';
const GREASE_S = { Tilling_WarpNoise: 2, Intensity: 0.8, Tilling: 4, Tilling_FlowMap: 4, Speed_Distortion: 0.025, Distortion_Intensity: 0.25, Edge_Width: 0.5, Edge_Range: 0, MinOpacity: 1, Normal_Intensity: 1, Reflectance: 0.5 };
const GREASE_V: Record<string, V> = { GM_Color: [0, 0, 0] };
const GREASE_T = ['Basecolor', 'PhysicalMap'];
const GREASE_FS = /* glsl */`${SURF}
void main() {
  vec2 P = vWorldPos.xz;
  // UV (ps l.55-64): Basecolor a P/Tilling + FlowMap(P/Tilling_FlowMap + t·Speed·(−½,½)).xy × Distortion_Intensity
  vec2 fuv = P / u_Tilling_FlowMap + uTime * u_Speed_Distortion * vec2(-0.5, 0.5);
  vec2 uv = P / u_Tilling + texture2D(t_FlowMap, fuv).xy * u_Distortion_Intensity;
  vec4 base = texture2D(t_Basecolor, uv);
  // màscara (l.66-120): m = màscara de superfície; s = sat(smoothstep(m ≥ 0,95) + base.a)
  float m = fxSat(vColor.a);
  float s = fxSat(fxSm(step(0.95, m)) + base.a);
  float e = fxEdge(m * s, u_Edge_Width, u_Edge_Range);
  float a = (base.a * s * m * (1.0 - u_MinOpacity) + u_MinOpacity) * e;
  // color (l.143-144, 224-240): difús = base × (1 − metall); emissiu = base.a × base × GM_Color
  float metal = u_fxHas_PhysicalMap > 0.5 ? texture2D(t_PhysicalMap, uv).r : 0.0;
  vec3 col = fxDiffuse(base.rgb * (1.0 - metal), UP) + base.a * base.rgb * u_GM_Color;
  gl_FragColor = vec4(max(col, 0.0), a);
}`;
registerFamily(GREASE, (inp): FxMatSpec => ({
  fragmentShader: GREASE_FS, uniforms: uni(inp, GREASE_S, GREASE_V, GREASE_T),
  blend: 'alpha', twoSided: true, depthWrite: false, noSoft: true,
  font: `${GREASE} FOR_1_ps [V]; màscara = COLOR_0.a del disc [I]; difús FX_LIGHT, sense especular ni normals [I]`,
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
const CLOUD_FS = /* glsl */`${SURF}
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
  float a = op * fxPw(fxSat(vColor.a), u_DeformationRange);
  if (a - u_Alpha_Clip < 0.0) discard;
  // color (l.212-224): gradient Min → Mid → Max per v (Mid_Pos), × (Enviro_Lightning_Mix·(L − 1) + 1)
  vec3 c = u_Gradient_Min * u_Gradient_Min_Emissive;
  c = mix(c, u_Gradient_Mid * u_Gradient_Mid_Emissive, fxSat(v / u_Mid_Pos));
  c = mix(c, u_Gradient_Max * u_Gradient_Max_Emissive, fxSat((v - u_Mid_Pos) / (1.0 - u_Mid_Pos)));
  c *= u_Enviro_Lightning_Mix * (fxEnvLight() - 1.0) + 1.0;
  gl_FragColor = vec4(max(c, 0.0), a);
}`;
registerFamily(CLOUD, (inp): FxMatSpec => ({
  fragmentShader: CLOUD_FS, uniforms: uni(inp, CLOUD_S, CLOUD_V, []),
  blend: 'alpha', twoSided: true, depthWrite: false, noSoft: true,
  font: `${CLOUD} FOR_1_ps [V]; màscara = COLOR_0.a del disc, vora sense soroll (t2) [I]`,
}));

// ═══════════ 3. Lianes de terra (Base_GM) ═══════════
const VINES = 'VFX_Surface_Base_GM_AlphaBlend';
const VINES_S = { Tilling: 3, Intensity: 0.8, DeformationRange: 0.8, Emissive_Intensity: 1, Mask_On_Off: 0, Mask_Tilling: 3, Flickering_Speed: 0.1, Normal_Intensity: 1 };
const VINES_V: Record<string, V> = { Emmissive_color: [0, 0.2997, 1] };
const VINES_T = ['BaseColor', 'Emissive', 'Noise', 'Physical'];
const VINES_FS = /* glsl */`${SURF}
void main() {
  vec2 P = vWorldPos.xz;
  vec2 uv = P / u_Tilling;
  // opacitat (ps l.70-102): màscara^DeformationRange × BaseColor.a
  vec4 base = texture2D(t_BaseColor, uv);
  float a = fxPw(fxSat(vColor.a), u_DeformationRange) * base.a;
  // emissiu (l.103-114): Emissive × Emmissive_color × Emissive_Intensity × (1 − Mask_On_Off·(1 − Noise))
  vec2 nuv = P / u_Mask_Tilling;
  nuv += u_Flickering_Speed * (uTime * vec2(1.0, -1.0) + nuv);
  float n = fxSat(texture2D(t_Noise, nuv).r);
  vec3 E = texture2D(t_Emissive, uv).rgb * u_Emmissive_color * u_Emissive_Intensity * (1.0 - fxSat(u_Mask_On_Off) * (1.0 - n));
  float metal = u_fxHas_Physical > 0.5 ? texture2D(t_Physical, uv).r : 0.0;
  gl_FragColor = vec4(max(fxDiffuse(base.rgb * (1.0 - metal), UP) + E, 0.0), a);
}`;
registerFamily(VINES, (inp): FxMatSpec => ({
  fragmentShader: VINES_FS, uniforms: uni(inp, VINES_S, VINES_V, VINES_T),
  blend: 'alpha', twoSided: true, depthWrite: false, noSoft: true,
  font: `${VINES} FOR_1_ps [V]; màscara = COLOR_0.a del disc [I]; difús FX_LIGHT [I]`,
}));

// ═══════════ 4. Àcid (Fluid_Bubbles) ═══════════
const ACID = 'VFX_Surface_Base_AlphaBlend_Fluid_Bubbles';
const ACID_S = {
  Tilling_WarpNoise: 2, Intensity: 0.8, Tilling: 3, IntensityMap: 1, Edge_Width: 0.5, Edge_Range: 0, MinOpacity: 1,
  Emissive_Intensity: 1, Mask_On_Off: 0, Noise_Tilling: 1, Flickering_Speed: 0.1, Wave_Intensity: 1, Tilling_Waves: 3,
  Speed_Waves: 0.5, Normal_Intensity: 1, Iridescence_Opacity: 0, Reflectance: 0.5,
};
const ACID_V: Record<string, V> = { Distortion_Min_Max_Range: [-0.03, 0.1] };
const ACID_T = ['BaseColor', 'Emissive', 'Noise', 'Physical'];
const ACID_FS = /* glsl */`${SURF}
void main() {
  vec2 P = vWorldPos.xz;
  // UV (ps l.62-81): flux Flow_map.xy·2 − 1 × llindar animat Threshold_map(u) → Distortion_Min_Max_Range
  vec2 uv = P / u_Tilling;
  vec3 fl = texture2D(t_Flow_map, uv).xyz;
  float u = mix(fl.z, u_Intensity * 0.5, u_IntensityMap) * 8.0 - 4.0 + fract(uTime * 0.125) * 4.0 - 4.0;
  float th = texture2D(t_Threshold_map, vec2(u)).r;
  uv += (fl.xy * 2.0 - 1.0) * mix(u_Distortion_Min_Max_Range.y, u_Distortion_Min_Max_Range.x, th);
  vec4 base = texture2D(t_BaseColor, uv);
  // màscara (l.98-140): s = sat(min(smoothstep(sat((m − 0,9)·10)) + smoothstep(sat((base.a − 0,5)·100)), 1) × m)
  float m = fxSat(vColor.a);
  float s = fxSat(min(fxSm((m - 0.9) * 10.0) + fxSm((base.a - 0.5) * 100.0), 1.0) * m);
  float e = fxEdge(s, u_Edge_Width, u_Edge_Range);
  float a = (base.a * s * (1.0 - u_MinOpacity) + u_MinOpacity) * e;
  // emissiu (l.141-152) amb parpelleig de Noise
  vec2 nuv = uv * u_Noise_Tilling + u_Flickering_Speed * (uTime * vec2(1.0, -1.0) + uv * u_Noise_Tilling);
  float n = fxSat(texture2D(t_Noise, nuv).r);
  vec3 E = texture2D(t_Emissive, uv).rgb * u_Emissive_Intensity * (1.0 - fxSat(u_Mask_On_Off) * (1.0 - n));
  float metal = u_fxHas_Physical > 0.5 ? texture2D(t_Physical, uv).r : 0.0;
  gl_FragColor = vec4(max(fxDiffuse(base.rgb * (1.0 - metal), UP) + E, 0.0), a);
}`;
registerFamily(ACID, (inp): FxMatSpec => ({
  fragmentShader: ACID_FS, uniforms: uni(inp, ACID_S, ACID_V, ACID_T),
  blend: 'alpha', twoSided: true, depthWrite: false, noSoft: true,
  font: `${ACID} FOR_1_ps [V]; màscara = COLOR_0.a del disc [I]; ones/iridescència/especular omesos [I]`,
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
// aleatoris per instància (VS l.1-12: hash de l'instance_id + llavor de l'objecte) → aquí del nombre aleatori de la
// instància (iMisc.z) [I]
const VATF_RND = /* glsl */`
vec4 fxVatRnd(float r) { return fract(sin(vec4(r * 91.7, r * 47.3 + 0.31, r * 13.1 + 0.67, r * 71.9 + 0.13)) * 43758.5453); }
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
const VATF_VS = VATF_RND + /* glsl */`
varying vec2 vVatIdx;
varying vec4 vVatR;
#ifdef FX_MESH
#define FX_VAT_IDX uv1
#else
#define FX_VAT_IDX uv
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
  vec2 tc = fxVatUv(FX_VAT_IDX, R, uTime);
  vec3 P = texture2D(t_Pos_Texture, tc).xyz;
  float mn = u_BoundingMin * 0.01, mx = u_BoundingMax * 0.01;
  vec3 t = mn + (mx - mn) * P;
  vec3 q = p + vec3(t.x, t.z, -t.y) + u_Particle_xyz_Offset;
  vec3 S = abs(iScale.xyz);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 camB = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 W = camR * S.x * q.x + camU * S.y * q.y + camB * S.z * q.z;
  vec3 Wc = camR * S.x * p.x + camU * S.y * p.y + camB * S.z * p.z;
  float life = texture2D(t_Cmp_Texture, tc).r;
  float cv = texture2D(t_t_1, vec2(life, 0.0)).r;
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
  vec2 tc = fxVatUv(vVatIdx, vVatR, uTime);
  vec2 cmp = texture2D(t_Cmp_Texture, tc).xy;                 // x = vida, y = esvaïment
  // fotograma (ps l.53-73): vida → inici/velocitat aleatoris → Flipbook_Frames, barreja amb el següent
  vec2 rr = clamp(floor(vVatR.xyz * 100.0 + 0.5).yz / 100.0, 0.0, 1.0);
  float st = mix(u_Random_Flipbook_Start.x, u_Random_Flipbook_Start.y, rr.x);
  float sp = mix(u_Random_Flipbook_Speed.x, u_Random_Flipbook_Speed.y, rr.x);
  float f = fract(sp * (clamp(cmp.x, 0.0, 0.99) * (1.0 - st) + st));
  float fb = fract(f * u_Flipbook_Frames);
  float fr = f * u_Flipbook_Frames - fb;
  // distorsió (l.74-84)
  vec2 duv = vUv * u_Distortion_UVTiling + (uTime * u_Distortion_PanningSpeed + rr.y) * u_Distortion_PanningAxis;
  vec2 d = texture2D(t_Distortion_Map, duv).xy;
  d = mix(d, 1.0 - d, u_Distortion_Invert) * 2.0 - 1.0;
  d = mix(vec2(d.x), d, u_Distortion_Map_Use_RG) * u_Distortion_Mult;
  vec2 inv = 1.0 / u_Flipbook_XY;
  vec2 c0 = vec2(mod(fr, u_Flipbook_XY.x), floor(fr * inv.x));
  vec2 c1 = vec2(mod(fr + 1.0, u_Flipbook_XY.x), floor((fr + 1.0) * inv.x));
  vec4 s = mix(texture2D(t_Flipbook_Texture, (c0 + vUv) * inv + d), texture2D(t_Flipbook_Texture, (c1 + vUv) * inv + d), fb);
  // opacitat (l.125-163): ((1 − esvaïment) × corba t3(vida) × màscara)^Opacity_Power × màscara de superfície
  float mk = mix(s.r, max(max(s.r, s.g), s.b), u_Lightmap_MaskHack);
  float op = fxPw((1.0 - cmp.y) * texture2D(t_t3, vec2(cmp.x, 0.0)).r * mk, u_Opacity_Power);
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
registerFamily(VATF, (inp): FxMatSpec => ({
  fragmentShader: VATF_FS, vertexChunk: VATF_VS, uniforms: uni(inp, VATF_S, VATF_V, VATF_T),
  blend: 'alpha', twoSided: true, depthWrite: false,
  font: `${VATF} FOR_0_vs/FOR_1_ps [V]; aleatoris per instància de iMisc.z, mida en unitats de l'app [I]; esvaïment a prop de la càmera omès`,
}));

// ═══════════ 6–7. Fulles i arrels de les lianes de terra (malles il·luminades AlphaTest de dues cares) ═══════════
// IP_Wind_GrassFlowers_AlphaTest_2S_No_Decals (ps l.52-98): tall basecolor.a × alfa < 0,2 × alfa (SeeThrough = 0);
// IP_VFX_Model_AlphaTest_DefaultLit_Emissive_TwoSided_Wind_01 (ps l.52-96): tall a 0,5 × alfa i emissiu
// Emissive_Map × Noise(món.xy/Noise_Tilling + (−1,1)·t·Flickering_Speed + uv) × Emissive × Emissive_Intensity [V].
// El vent del VS (Soupleness) s'omet [I]; difús FX_LIGHT, sense especular ni normals [I].
const LEAVES = 'IP_Wind_GrassFlowers_AlphaTest_2S_No_Decals';
const ROOTS = 'IP_VFX_Model_AlphaTest_DefaultLit_Emissive_TwoSided_Wind_01';
const FOLIAGE_FS = (clip: string, emissive: boolean) => /* glsl */`${SURF}
void main() {
  vec4 base = texture2D(t_basecolor, vUv);
  if (base.a * vColor.a - ${clip} * vColor.a < 0.0) discard;
  float metal = u_fxHas_physicalmap > 0.5 ? texture2D(t_physicalmap, vUv).r : 0.0;
  vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 col = fxDiffuse(base.rgb * (1.0 - metal), N);
${emissive ? `  float n = texture2D(t_Noise, vWorldPos.xy / u_Noise_Tilling + uTime * u_Flickering_Speed * vec2(-1.0, 1.0) + vUv).r;
  col += texture2D(t_Emissive_Map, vUv).rgb * n * u_Emissive * u_Emissive_Intensity;` : ''}
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
registerFamily(LEAVES, (inp): FxMatSpec => ({
  fragmentShader: FOLIAGE_FS('0.2', false), uniforms: uni(inp, {}, {}, ['physicalmap']),
  blend: 'alphatest', twoSided: true, depthWrite: true,
  font: `${LEAVES} FOR_1_ps [V]; vent omès, difús FX_LIGHT [I]`,
}));
registerFamily(ROOTS, (inp): FxMatSpec => ({
  fragmentShader: FOLIAGE_FS('0.5', true), uniforms: uni(inp, { Noise_Tilling: 6, Flickering_Speed: 0.1, Emissive_Intensity: 1 }, { Emissive: [1, 1, 1] }, ['physicalmap']),
  blend: 'alphatest', twoSided: true, depthWrite: true,
  font: `${ROOTS} FOR_1_ps [V]; vent omès, difús FX_LIGHT [I]`,
}));
