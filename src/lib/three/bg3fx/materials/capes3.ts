/**
 * Grup «capes» (3): les sis capes sobre el personatge que faltaven — Hold Person, Light, Sacred Flame (×2), Shocked i
 * Feared.
 *
 * ESBORRANYS [I]: escrits amb els noms i els valors dels paràmetres de cada material i amb la forma de les famílies germanes
 * ja llegides (capes.ts, capes2.ts); el shader compilat encara no s'ha llegit. Substitueixen la capa genèrica, que deixava
 * el personatge tot blanc. Per comprovar línia a línia amb `build/shaders/<font>/` (docs/3d/bg3fx/capes3.md).
 */
import { ALPHA, COMMON, declare, uniformsOf, type ParamDefs } from './capes';
import { registerFamily, type FxMatSpec } from './contract';
import { nrmAt } from './maps';

/** posició de repòs (abans dels ossos) i origen del personatge al món (els peus) */
const VS = /* glsl */ `
varying vec3 vRestPos;
varying vec3 vObjO;
vec3 fxPosition(vec3 p) {
  vRestPos = p;
  vObjO = modelMatrix[3].xyz;
  return p;
}
`;

const HEAD = (d: ParamDefs) => /* glsl */ `
${COMMON}
${declare(d)}
varying vec3 vRestPos;
varying vec3 vObjO;
float fxSat(float x) { return clamp(x, 0.0, 1.0); }
float fxStep(vec2 e, float x) { return fxSS((x - e.x) / (abs(e.y - e.x) < 1e-6 ? 1e-6 : e.y - e.x)); }
float fxNdv(vec3 N) { return min(abs(dot(N, normalize(vViewDir))), 1.0); }
// «ScreenSpaceUV»: posició a la pantalla respecte del personatge, en metres (dreta, amunt). La trama no rellisca quan es mou
// la càmera ni canvia de mida amb la distància
vec2 fxScreenUV() { return (viewMatrix * vec4(vWorldPos - vObjO, 0.0)).xy; }
// alfa de la textura del personatge (forats del cabell i les fulles)
float fxCharAlpha() {
  float a = u_has_basemap_RGBA > 0.5 ? fxWrap(t_basemap_RGBA, vUv).a : 1.0;
  return a * (u_has_basemap_A > 0.5 ? fxWrap(t_basemap_A, vUv).a : 1.0);
}
`;

const capa = (nom: string, d: ParamDefs, main: string, o: Partial<FxMatSpec> = {}) => registerFamily(nom, inp => ({
  fragmentShader: HEAD(d) + main,
  vertexChunk: VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, d),
  font: `${nom}: esborrany dels paràmetres, falta comprovar-lo amb l'asm [I]`,
  ...o,
}));

// ═════════════ 1. Hold Person (VFX_Status_HoldPerson_01) ═════════════
// Al joc (bg3.wiki, fotogrames 56–77) és sobretot el contorn: vores i plecs de color rosa clar, i l'interior tal com era.

capa('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01', {
  s: {
    Ramp_Speed: -0.5, Ramp_UseDynamicParameterXToScroll: 0, Ramp_Amplitude: 1, HeightGradient_MultScaleLocalPosition: 1,
    HeightGradient_InvertGradient: 0, HeightGradient_UseTriangleWaveForGradient: 0, Ramp_Power: 1, Texture_01_Power: 1,
    Texture01_Affect_Ramp: 0, FresnelEmissive_Power: 1, FresnelEmissive_UseFresnelToAddContour: 0, FresnelOpacity_Power: 1,
    FresnelOpacity_RevertFresnel: 0, FresnelOpacity_UseFresnel: 0, Opacity_Mult: 1, NearCameraFadeFalloffMin: 0.75,
    NearCameraFadeFalloffMax: 1.5, UseNearcameraFade: 0, Use_MultDataBeforeGradientMapWithAlphaFromEffect: 0,
    GradientMap_Power: 1, Emissive_Intensity: 1,
  },
  v: {
    Ramp_OffsetMiddleGradientPosition: [0, 0], Texture01_Ramp_Range: [-1, 1], Texture_01_UV: [1, 1],
    Texture_01_PanningSpeed: [0, 0], FresnelOpacity_SmoothStep: [0, 1], _WorldExtents: [1, 1, 1],
    DynamicParameter: [0, 0, 0, 0], Color: [1, 1, 1, 1],
  },
  t: ['Texture_01_Map', 'Ramp_Map', 'basemap_RGBA', 'basemap_A', 'GradientMap_Map'],
}, /* glsl */ `
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  float A = fxCharAlpha();
  if (A - 0.001 < 0.0) discard;
  // «TargetHeight»: de 0 als peus a 1 a dalt del personatge
  float h = fxSat((vWorldPos.y - vObjO.y) * u_HeightGradient_MultScaleLocalPosition / max(2.0 * u__WorldExtents.y, 0.01));
  h = mix(h, 1.0 - abs(2.0 * h - 1.0), u_HeightGradient_UseTriangleWaveForGradient);
  h = mix(h, 1.0 - h, u_HeightGradient_InvertGradient);
  vec2 su = fxScreenUV();
  float tex = u_has_Texture_01_Map > 0.5 ? fxWrap(t_Texture_01_Map, su * u_Texture_01_UV + uTime * u_Texture_01_PanningSpeed).r : 1.0;
  float scroll = mix(uTime * u_Ramp_Speed, dyn.x, u_Ramp_UseDynamicParameterXToScroll);
  float x = h * u_Ramp_Amplitude + u_Ramp_OffsetMiddleGradientPosition.y + scroll
          + u_Texture01_Affect_Ramp * mix(u_Texture01_Ramp_Range.x, u_Texture01_Ramp_Range.y, tex);
  float ramp = u_has_Ramp_Map > 0.5 ? fxClamp0(t_Ramp_Map, vec2(x, 0.0)).r : fxSat(x);
  ramp = fxPow(ramp, u_Ramp_Power);
  float ndv = fxNdv(fxCosN());
  float contorn = u_FresnelEmissive_UseFresnelToAddContour * fxPow(1.0 - ndv, u_FresnelEmissive_Power);
  float v = fxSat(ramp * fxPow(tex, u_Texture_01_Power) + contorn);
  float fo = mix(1.0 - ndv, ndv, u_FresnelOpacity_RevertFresnel);
  fo = fxStep(u_FresnelOpacity_SmoothStep, fxPow(fo, u_FresnelOpacity_Power));
  float cam = clamp((distance(vWorldPos, cameraPosition) - u_NearCameraFadeFalloffMin) / max(u_NearCameraFadeFalloffMax - u_NearCameraFadeFalloffMin, 1e-4), 0.0, 1.0);
  float op = v * mix(1.0, fo, u_FresnelOpacity_UseFresnel) * u_Opacity_Mult * mix(1.0, cam, u_UseNearcameraFade);
  float g = fxPow(mix(v, v * vColor.a, u_Use_MultDataBeforeGradientMapWithAlphaFromEffect), u_GradientMap_Power);
  vec3 col = u_has_GradientMap_Map > 0.5 ? fxClamp0(t_GradientMap_Map, vec2(g, 0.0)).rgb : vec3(g);
  gl_FragColor = max(vec4(col * u_Color.rgb * vColor.rgb * u_Emissive_Intensity, fxSat(op * vColor.a) * A), 0.0);
}
`);

// ═════════════ 2. Light (VFX_Status_Light_Cantrip_01): un esclat d'1 s sobre el cos ═════════════

capa('VFX_OverlayMaterial_AlphaBlend_Emissive_Unlit_SphereMask_GradientMap_MultiTexture_Panning_01', {
  s: {
    ClipTest_AlphaBaseMap: 0.01, SphereMask_MultSize: 1, SphereMask_FadeOutExp: 1, SphereMask_Size_X: 1, SphereMask_Size_Y: 1,
    SphereMask_Size_Z: 1, _Use_SphereMask_Size_XYZ: 0, BoneMask_Radius: 0.25, BoneMask_Intensity: 0,
    _Use_BonePositionForMask: 0, Texture_01_Power: 1, Texture_02_Power: 1, Opacity_FresnelPower: 1, _Use_FresnelGeneral: 0,
    BorderFresnel_FresnelPower: 1, _Use_BorderFresnel: 0, Opacity_Mult: 1, BorderFresnel_Intensity: 1,
    GradientMap_Contrast: 1, IfEffectColor_Contrast: 1, _Use_EffectColorInsteadOfGM: 0, Intensity: 1,
  },
  v: {
    Texture_01_UV: [1, 1], Texture_01_Panning: [0, 0], Texture_02_UV: [1, 1], Texture_02_Panning: [0, 0],
    Textures_SmoothStep: [0, 1], BonePosition_Offset: [0, 0, 0], BonePosition: [-0.65, 1.2, -0.04], Color: [1, 1, 1, 1],
  },
  t: ['basemap_RGBA', 'basemap_A', 'Texture_01_Map', 'Texture_02_Map', 'GradientMap_Map'],
}, /* glsl */ `
void main() {
  float A = fxCharAlpha();
  if (A - u_ClipTest_AlphaBaseMap < 0.0) discard;
  // màscara esfèrica (repòs) al voltant de l'os o de l'origen
  vec3 C = mix(vec3(0.0), u_BonePosition + u_BonePosition_Offset, u__Use_BonePositionForMask);
  vec3 size = mix(vec3(1.0), vec3(u_SphereMask_Size_X, u_SphereMask_Size_Y, u_SphereMask_Size_Z), u__Use_SphereMask_Size_XYZ);
  float sph = fxPow(fxSat(1.0 - length((vRestPos - C) / size) / max(u_SphereMask_MultSize, 1e-3)), u_SphereMask_FadeOutExp);
  float R = length(vec3(u_BoneMask_Radius));
  sph *= u_BoneMask_Intensity > 0.0 ? fxPow(fxSat((R - length(C - vRestPos)) / R), u_BoneMask_Intensity) : 1.0;
  // dos sorolls que es creuen
  float t1 = u_has_Texture_01_Map > 0.5 ? fxPow(fxWrap(t_Texture_01_Map, vUv * u_Texture_01_UV + uTime * u_Texture_01_Panning).r, u_Texture_01_Power) : 1.0;
  float t2 = u_has_Texture_02_Map > 0.5 ? fxPow(fxWrap(t_Texture_02_Map, vUv * u_Texture_02_UV + uTime * u_Texture_02_Panning).r, u_Texture_02_Power) : 1.0;
  float tt = fxStep(u_Textures_SmoothStep, 2.0 * t1 * t2);
  float f = 1.0 - fxNdv(fxCosN());
  float v = tt * mix(1.0, fxPow(f, u_Opacity_FresnelPower), u__Use_FresnelGeneral);
  v = fxSat(v + u__Use_BorderFresnel * u_BorderFresnel_Intensity * fxPow(f, u_BorderFresnel_FresnelPower) * f);
  float op = fxSat(v * sph * u_Opacity_Mult) * vColor.a * A;
  vec3 gm = u_has_GradientMap_Map > 0.5 ? fxClamp0(t_GradientMap_Map, vec2(fxPow(v, u_GradientMap_Contrast), 0.0)).rgb : vec3(fxPow(v, u_GradientMap_Contrast));
  vec3 col = mix(gm, u_Color.rgb * vColor.rgb * fxPow(v, u_IfEffectColor_Contrast), u__Use_EffectColorInsteadOfGM);
  gl_FragColor = max(vec4(col * u_Intensity, op), 0.0);
}
`);

// ═════════════ 3. Sacred Flame (Root #3 i BodyFX_Textkey_02 #7): el cos encès, de blau a taronja ═════════════

capa('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Triplannar_DynamicParamWPO_01', {
  s: { BlendContrast: 1, Tiling: 1, DistortionIntensity: 0, Power: 1, RimPower: 1 },
  v: { ScrollingSpeed: [0, 0], Color: [1, 1, 1, 1] },
  t: ['DistortionTexture', 'MainTexture', 'basemap_RGBA', 'basemap_A'],
}, /* glsl */ `
float tri(sampler2D t, vec3 p, vec3 w, vec2 pan) {
  return dot(vec3(fxWrap(t, p.zy + pan).r, fxWrap(t, p.xz + pan).r, fxWrap(t, p.xy + pan).r), w);
}
void main() {
  float A = fxCharAlpha();
  if (A - 0.001 < 0.0) discard;
  vec3 w = fxPow3(abs(normalize(vNormal)), max(u_BlendContrast, 1e-3));
  w /= w.x + w.y + w.z;
  vec3 p = (vWorldPos - vObjO) * u_Tiling;
  vec2 pan = uTime * u_ScrollingSpeed;
  float d = u_has_DistortionTexture > 0.5 ? tri(t_DistortionTexture, p, w, pan) : 0.0;
  float m = u_has_MainTexture > 0.5 ? tri(t_MainTexture, p + d * u_DistortionIntensity, w, pan) : 1.0;
  float rim = fxPow(1.0 - fxNdv(normalize(vNormal)), u_RimPower);
  gl_FragColor = max(vec4(u_Color.rgb * vColor.rgb * m * u_Power, fxSat(rim * vColor.a) * A), 0.0);
}
`);

// ═════════════ 4. Sacred Flame (VFX_Combat_Radiant_Damage_Overlay_01): cremada al pit durant 10 s ═════════════
// Calc il·luminat (BMA = color i alfa, NM, PM = metall/rugositat/oclusió) projectat de davant a la posició de repòs, amb la
// brasa que es refreda (color del component: blanc blavós → taronja).

const CREMADA: ParamDefs = {
  s: {
    MaskRadius: 0.2, MaskRadius_ClampMax: 1.5, _Use_MaskRadiusAdjustToCharacterSize: 0, MaskRadius_Use_DynParam: 0, Tiling: 1,
    UVDist_Tiling: 1, UV_Distortion_Intensity: 0, MaskEdge_Distortion: 0, MaskIntensity: 1, OpacityMult: 1, ClipValue: 0.01,
    Glow_Use_PM_Occlusion: 0, Glow_Rim_Offset: 0.2, Rim_Sharpness: 5, Use_Glow_Mask_Rim: 0, Reflectance: 0.5,
  },
  v: {
    Offset: [0, 0], Mask_Feather_MinMax: [0, 1], BonePosition: [0, 1.3, -0.13], _WorldExtents: [1, 1, 1],
    Projection_1_XYZ: [1, 0, 0], Projection_2_XYZ: [0, 1, 0], Color: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0],
  },
  // t1: textura sense nom del material (soroll BC5) per deformar les UV i la vora de la màscara
  t: ['t1', 'NM_Map', 'PM_Map', 'BMA_Map', 'basemap_RGBA', 'basemap_A'],
};
const CREMADA_FONT = 'VFX_OverlayMaterial_AlphaBlend_DefaultLit_AlphaErosion_UVDist_Glow_Preskinned_Decal_01';
registerFamily(CREMADA_FONT, inp => ({
  fragmentShader: HEAD(CREMADA) + /* glsl */ `
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  float A = fxCharAlpha();
  if (A - 0.001 < 0.0) discard;
  vec3 rp = vRestPos - u_BonePosition;
  // radi: Dyn.x si el component el porta; si no, MaskRadius
  float r0 = u_MaskRadius_Use_DynParam > 0.5 && dyn.x > 0.0 ? dyn.x : u_MaskRadius;
  float R = length(mix(vec3(r0), clamp(u__WorldExtents * r0, 0.0, u_MaskRadius_ClampMax), u__Use_MaskRadiusAdjustToCharacterSize));
  vec2 pla = vec2(dot(rp, u_Projection_1_XYZ), dot(rp, u_Projection_2_XYZ));
  vec2 dist = u_has_t1 > 0.5 ? fxWrap(t_t1, pla * u_UVDist_Tiling).rg * 2.0 - 1.0 : vec2(0.0);
  float m0 = fxSat((R - length(rp)) / max(R, 1e-3) + dist.x * u_MaskEdge_Distortion);
  float mask = fxPow(fxStep(u_Mask_Feather_MinMax, m0), u_MaskIntensity);
  vec2 uv = pla * u_Tiling + dist * u_UV_Distortion_Intensity + u_Offset + 0.5;
  vec4 bma = u_has_BMA_Map > 0.5 ? fxWrap(t_BMA_Map, uv) : vec4(0.02, 0.015, 0.012, 1.0);
  vec4 pm = u_has_PM_Map > 0.5 ? fxWrap(t_PM_Map, uv) : vec4(0.0, 0.8, 1.0, 0.0);
  float op = bma.a * mask * u_OpacityMult * vColor.a * A;
  if (op - u_ClipValue < 0.0) discard;
  // brasa: al canal lliure del PM (o a l'oclusió)
  float glow = mix(pm.a, 1.0 - pm.b, u_Glow_Use_PM_Occlusion);
  float rim = fxPow(fxSat(1.0 - abs(m0 - u_Glow_Rim_Offset)), u_Rim_Sharpness);
  glow *= mix(1.0, rim, u_Use_Glow_Mask_Rim);
  vec3 N = normalize(vNormal);
  if (u_has_NM_Map > 0.5) { vec2 n = ${nrmAt(inp, 'NM_Map', 'uv')}; N = fxNormalMap(N, uv, n, 1.0); }
  vec3 lit = fxPbr(bma.rgb, pm.r, pm.g, u_Reflectance, pm.b, N);
  gl_FragColor = max(vec4(lit + u_Color.rgb * vColor.rgb * glow, fxSat(op)), 0.0);
}
`,
  vertexChunk: VS,
  ...ALPHA,
  twoSided: false,
  uniforms: uniformsOf(inp, CREMADA),
  font: `${CREMADA_FONT}: esborrany dels paràmetres, falta comprovar-lo amb l'asm [I]`,
}));

// ═════════════ 5. Shocking Grasp (VFX_Status_Shocked_BodyFX_01): fils elèctrics que corren pel cos ═════════════
// El material porta el blau (Color 0,05 0,21 1, Brightness 50) i el component, blanc: es multipliquen. A la resta de capes
// el Color del material és blanc i és el mateix que substituir-lo.

capa('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_AlphaErosion_ScreenSpaceUV_MultiLayerTexture_Panning_Electricity_01', {
  s: {
    Opacity: 1, Layer_01_Time: 1, Layer_01_Use_DynX_Scroll: 0, Layer_02_Time: 1, Layer_02_TimeOffset: 0.5,
    Layer_02_Use_DynX_Scroll: 0, _Use_Layer_02: 0, ColorRamp_Power: 1, _Use_ColorRampInsteadOfColorNode: 0, Brightness: 1,
  },
  v: {
    Layer_01_Scale: [1, 1], Layer_01_Pan: [0, 0], Mask_01_SmoothStep_Min_Max: [0, 1], Layer_02_Scale: [1, 1],
    Layer_02_Pan: [0, 0], Mask_02_SmoothStep_Min_Max: [0, 1], Color: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0],
  },
  t: ['Layer_01_Mask_Texture', 'Layer_01_Noise_Texture', 'Layer_02_Mask_Texture', 'Layer_02_Noise_Texture', 'ThresholdCurve_Texture',
    'basemap_RGBA', 'basemap_A', 'ColorRamp_Map'],
}, /* glsl */ `
// una capa: el soroll, desplaçat amb el temps, passa per la corba de llindar (un pic estret = un fil prim); la màscara el talla
float fil(sampler2D mt, sampler2D nt, vec2 su, vec2 esc, vec2 pan, vec2 ss, float t) {
  vec2 uv = su * esc + pan;
  float n = fxWrap(nt, uv).r;
  float c = u_has_ThresholdCurve_Texture > 0.5 ? fxClamp0(t_ThresholdCurve_Texture, vec2(fract(n + t), 0.0)).r
                                               : fxPow(1.0 - abs(2.0 * fract(n + t) - 1.0), 24.0);
  return c * fxStep(ss, fxWrap(mt, uv).r);
}
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  float A = fxCharAlpha();
  if (A - 0.001 < 0.0) discard;
  vec2 su = fxScreenUV();
  float e = 0.0;
  if (u_has_Layer_01_Mask_Texture > 0.5 && u_has_Layer_01_Noise_Texture > 0.5)
    e = fil(t_Layer_01_Mask_Texture, t_Layer_01_Noise_Texture, su, u_Layer_01_Scale,
      mix(uTime * u_Layer_01_Pan, dyn.x * u_Layer_01_Pan, u_Layer_01_Use_DynX_Scroll), u_Mask_01_SmoothStep_Min_Max, uTime * u_Layer_01_Time);
  if (u__Use_Layer_02 > 0.5 && u_has_Layer_02_Mask_Texture > 0.5 && u_has_Layer_02_Noise_Texture > 0.5)
    e = max(e, fil(t_Layer_02_Mask_Texture, t_Layer_02_Noise_Texture, su, u_Layer_02_Scale,
      mix(uTime * u_Layer_02_Pan, dyn.x * u_Layer_02_Pan, u_Layer_02_Use_DynX_Scroll), u_Mask_02_SmoothStep_Min_Max, uTime * u_Layer_02_Time + u_Layer_02_TimeOffset));
  vec3 col = u_Color.rgb * vColor.rgb * e;
  if (u_has_ColorRamp_Map > 0.5) col = mix(col, fxClamp0(t_ColorRamp_Map, vec2(fxPow(e, u_ColorRamp_Power), 0.0)).rgb, u__Use_ColorRampInsteadOfColorNode);
  gl_FragColor = max(vec4(col * u_Brightness, fxSat(e * u_Opacity * vColor.a) * A), 0.0);
}
`);

// ═════════════ 6. Dread (VFX_Status_Feared_Apply_01): el cos roent durant 1 s ═════════════

capa('VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_AlphaErosion_SphereMask_GradientMap_01', {
  s: {
    FresnelEXP: 1, _Use_DynYForFresnelEXP: 0, Radius: 1, Hardness: 1, SphereMaskEXP: 1, Switch_InvertDensity: 0,
    PostRamp_Intensity: 1, AddFresnelEXP: 1, AddFresnel_Intensity: 0, PreRamp_Intensity: 1, Switch_ColorRamp: 0,
    PostRamp_EXP: 1, Mult_Col: 0, Wave_Speed: 1, Wave_MinValue: 0, Use_Wave: 0, _Use_FresnelMadeWithCharacterNM: 0,
  },
  v: { ObjectPos_Offset: [0, 0, 0], Col_Mult: [1, 1, 1], Color: [1, 1, 1, 1], DynamicParameter: [0, 0, 0, 0] },
  t: ['TextureMask', 'basemap_RGBA', 'basemap_A', 'ColorRamp'],
}, /* glsl */ `
void main() {
  vec4 dyn = fxDyn(u_DynamicParameter);
  float A = fxCharAlpha();
  if (A - 0.001 < 0.0) discard;
  // esfera: distància / Radius · Hardness (la mateixa forma que el fade de càmera de les malles)
  float s = fxSat(length(vWorldPos - vObjO - u_ObjectPos_Offset) / max(u_Radius, 1e-3) * u_Hardness);
  s = fxPow(mix(s, 1.0 - s, u_Switch_InvertDensity), u_SphereMaskEXP);
  vec3 N = normalize(mix(normalize(vNormal), fxCosN(), u__Use_FresnelMadeWithCharacterNM));
  float f = 1.0 - fxNdv(N), fe = mix(u_FresnelEXP, dyn.y, u__Use_DynYForFresnelEXP);
  float v = s * (fe > 0.0 ? fxPow(f, fe) : 1.0);
  if (u_has_TextureMask > 0.5) v *= fxWrap(t_TextureMask, vUv).r;
  v *= mix(1.0, mix(u_Wave_MinValue, 1.0, 0.5 + 0.5 * sin(uTime * u_Wave_Speed)), u_Use_Wave);
  // erosió amb Dyn.x quan el component la porta
  float op = dyn.x > 0.0 ? fxSat(v * dyn.x) : v;
  float x = (v + u_AddFresnel_Intensity * fxPow(f, u_AddFresnelEXP)) * u_PreRamp_Intensity * vColor.a;
  vec3 col = u_has_ColorRamp > 0.5 ? mix(vec3(x), fxPow3(fxClamp0(t_ColorRamp, vec2(x, 0.0)).rgb, u_PostRamp_EXP), u_Switch_ColorRamp) : vec3(x);
  col *= u_PostRamp_Intensity * vColor.rgb * mix(vec3(1.0), u_Col_Mult, u_Mult_Col);
  gl_FragColor = max(vec4(col, fxSat(op * vColor.a) * A), 0.0);
}
`);
