/**
 * Material three.js d'un component d'efecte del joc: el shader de la família (materials/*.ts, traduït del .bshd del joc)
 * o, si la família encara no hi és, un shader genèric (textura principal × color de la partícula) marcat [I].
 * Vegeu materials/contract.ts per a les entrades i sortides.
 */
import * as THREE from 'three';
import { familyFor, type FxKind, type FxMatSpec } from './materials/contract';
import { fxTexture, whiteTexture, type FxMaterial } from './data';
import './materials';
import { FX_TONE, FX_COS_GLSL, FX_CURVE, FX_ENV_GLSL, FX_LIGHT, FX_LIT, FX_LIT_GLSL, FX_PBR_GLSL, FX_SUN_GLSL, FX_TANGENT_GLSL } from './materials/light';
import { FX_HDR, FX_DEPTH, FX_DEPTH_INFO, FX_DEPTH_ON, FX_HAS_SCENE, FX_SCENE_COLOR, FX_VIEWPORT } from './materials/hdr';

const GLSL_TYPES = ['float', 'vec2', 'vec3', 'vec4'];
// GLSL ES (ANGLE) no accepta «__» en cap identificador: es col·lapsen (també al codi de les famílies)
export const glslName = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '').replace(/__+/g, '_');

/** Vertex shader comú (partícules instanciades, billboards i malles). */
export const VERTEX = /* glsl */`
attribute vec4 iPos;      // xyz posició (món), w rotació al pla (rad)
attribute vec4 iScale;    // xyz escala, w mode (0 càmera, 1 orientat per iQuat, 2 estirat per la velocitat iQuat.xyz)
attribute vec4 iQuat;     // orientació (mode 1) o direcció de la velocitat (mode 2)
attribute vec4 iColor;    // lineal, rgb pot ser > 1
attribute vec4 iMisc;     // x fotograma, y vida 0..1, z aleatori, w origen local Y del quadre (Local Origin)
attribute vec4 iDyn;
#ifdef FX_MESH
attribute vec4 color;
attribute vec2 uv1;
#endif
varying vec2 vUv;
varying vec2 vUv1;
varying vec4 vColor;
varying float vFrame;
varying float vLife;
varying vec4 vDyn;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vRandom;
uniform float uTime;
uniform float uCompTime;
uniform vec2 uFlipbook;
uniform float uFxCamOffset;
FX_VERTEX_CHUNK
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = position;
#ifdef FX_HAS_VCHUNK
  p = fxPosition(p);
#endif
  vec3 n = normal;
  vec3 wp;
#ifndef FX_MESH
  p.y -= iMisc.w;
#endif
  float mode = iScale.w;
  float c = cos(iPos.w), s = sin(iPos.w);
  if (mode < 0.5) {
    // quadre cap a la càmera, girat iPos.w. Primer la mida i després el gir: un reflex allargat («Axis Scale» 5 × 1) girat
    // 160° és una ratlla inclinada. Al revés quedava sempre horitzontal i deformat (rombe)
    vec2 q = p.xy * iScale.xy;
    q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    wp = iPos.xyz + right * q.x + up * q.y;
    n = normalize(cameraPosition - iPos.xyz);
  } else if (mode < 1.5) {
    vec3 lp = p * iScale.xyz;
    lp = vec3(lp.x * c - lp.y * s, lp.x * s + lp.y * c, lp.z);
    wp = iPos.xyz + qrot(iQuat, lp);
    n = qrot(iQuat, n);
  } else {
    // estirat al llarg de la velocitat, mirant la càmera (espurnes)
    vec3 ax = normalize(iQuat.xyz + vec3(1e-5));
    vec3 toCam = normalize(cameraPosition - iPos.xyz);
    vec3 side = normalize(cross(ax, toCam) + vec3(1e-5, 0.0, 0.0));
    wp = iPos.xyz + side * p.x * iScale.x + ax * p.y * iScale.y;
    n = toCam;
  }
  vUv = uv;
#ifdef FX_MESH
  vUv1 = uv1;
  vColor = iColor * color;
#else
  vUv1 = uv;
  vColor = iColor;
#endif
  vFrame = iMisc.x;
  vLife = iMisc.y;
  vRandom = iMisc.z;
  vDyn = iDyn;
  // «CameraOffset» del material: metres que la peça s'allunya de la càmera (negatiu: s'hi acosta) [V vs]
  wp += normalize(wp - cameraPosition) * uFxCamOffset;
  vWorldPos = wp;
  vNormal = normalize(n);
  vViewDir = normalize(cameraPosition - wp);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

/**
 * Vertex shader de les capes (OverlayMaterial): la mateixa malla del personatge (amb skinning) pintada un altre cop amb
 * el material de l'efecte. El color i l'alfa del component entren com a uniforms (capes.md §0.4) [I fort].
 */
export const OVERLAY_VERTEX = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
varying vec2 vUv;
varying vec2 vUv1;
varying vec4 vColor;
varying float vFrame;
varying float vLife;
varying vec4 vDyn;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vRandom;
uniform float uTime;
uniform float uCompTime;
uniform vec2 uFlipbook;
uniform vec4 uOvColor;
uniform vec4 uOvDyn;
uniform float uOvLife;
FX_VERTEX_CHUNK
void main() {
  vec3 transformed = position;
#ifdef FX_HAS_VCHUNK
  transformed = fxPosition(position);
#endif
  vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vUv = uv;
  vUv1 = uv;
  vColor = uOvColor;
  vFrame = 0.0;
  vLife = uOvLife;
  vRandom = 0.5;
  vDyn = uOvDyn;
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
  vViewDir = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/** Vertex shader de les cintes (Ribbon 2.0): la CPU ja calcula els vèrtexs al món, encarats a la càmera. */
export const RIBBON_VERTEX = /* glsl */`
attribute vec4 rColor;
attribute vec4 rMisc;     // x vida 0..1 del punt, y aleatori
attribute vec4 rDyn;
varying vec2 vUv;
varying vec2 vUv1;
varying vec4 vColor;
varying float vFrame;
varying float vLife;
varying vec4 vDyn;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vViewDir;
varying float vRandom;
uniform float uTime;
uniform float uCompTime;
uniform vec2 uFlipbook;
uniform float uFxCamOffset;
FX_VERTEX_CHUNK
void main() {
  vec3 wp = position + normalize(position - cameraPosition) * uFxCamOffset;
  vUv = uv; vUv1 = uv;
  vColor = rColor;
  vFrame = 0.0;
  vLife = rMisc.x;
  vRandom = rMisc.y;
  vDyn = rDyn;
  vWorldPos = wp;
  vViewDir = normalize(cameraPosition - wp);
  vNormal = vViewDir;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

/** Shader genèric [I]: textura principal (canal R o RGBA) × color. Només mentre la família no és traduïda. */
function fallback(m: FxMaterial): FxMatSpec {
  const keys = Object.keys(m.tex).filter(k => m.tex[k]);
  const main = keys.find(k => /^(Texture|Texture_Map|MainTexture|TextureMap|_Layer_1_Map|D_Texture|BMA)$/i.test(k)) ?? keys[0];
  const mask = keys.find(k => /mask/i.test(k) && k !== main);
  const add = /_Additive_/i.test(m.font ?? '');
  const rgba = main ? /_BC7|_DXT|_BC1|_BC3/i.test(m.tex[main]!.f) : false;
  const s = m.scalars;
  const pw = s.EmissivePower ?? s.Emissive_Power ?? s.Brightness ?? 1;
  const op = s.OpacityMult ?? s.Opacity_Mult ?? s.Opacity_Brightness ?? 1;
  return {
    blend: add ? 'add' : 'alpha', twoSided: true, depthWrite: false,
    font: `[I] genèric (família ${m.font} sense traduir)`,
    fragmentShader: `
varying vec2 vUv; varying vec4 vColor; varying float vFrame;
void main() {
  vec2 uv = vUv;
  if (uFlipbook.x * uFlipbook.y > 1.0) {
    float f = floor(mod(vFrame, uFlipbook.x * uFlipbook.y));
    uv = (vec2(mod(f, uFlipbook.x), floor(f / uFlipbook.x)) + uv) / uFlipbook;
  }
  ${main ? `vec4 tx = texture2D(t_${glslName(main)}, uv);` : 'vec4 tx = vec4(1.0);'}
  float a = ${rgba ? 'tx.a' : 'tx.r'};
  vec3 rgb = ${rgba ? 'tx.rgb' : 'vec3(1.0)'};
  ${mask ? `a *= texture2D(t_${glslName(mask)}, vUv).r;` : ''}
  gl_FragColor = vec4(rgb * vColor.rgb * ${pw.toFixed(4)}, clamp(a * vColor.a * ${op.toFixed(4)}, 0.0, 1.0));
}`,
  };
}

const COMMON_FRAG = /* glsl */`
uniform float uTime;
uniform float uCompTime;
uniform vec2 uFlipbook;
uniform float uFxExposure;
uniform float uFxHdr;
uniform sampler2D uFxDepth;
uniform vec4 uFxDepthInfo;
uniform float uFxDepthOn;
uniform sampler2D uFxSceneColor;
uniform float uFxHasScene;
uniform vec2 uFxViewport;
// distància a la càmera (m) d'una profunditat 0..1 de la càmera en perspectiva (perspectiveDepthToViewZ de three)
float fxDepthDist(float d) { float n = uFxDepthInfo.x, f = uFxDepthInfo.y; return (n * f) / (f - (f - n) * d); }
// metres entre aquest fragment i l'escena que té al darrere (z_escena − z_fragment, com el t30 dels PS del joc); −1 si no
// hi ha profunditat (pintat directe). Per a les famílies que fan alguna cosa on toquen la geometria
float fxSceneGap() {
  if (uFxHdr < 0.5 || uFxDepthOn < 0.5) return -1.0;
  return max(0.0, fxDepthDist(texture2D(uFxDepth, gl_FragCoord.xy * uFxDepthInfo.zw).x) - fxDepthDist(gl_FragCoord.z));
}
// color de l'escena sense efectes (còpia t29 del joc) a la UV de pantalla del fragment + off, en les unitats de l'emissiu (la
// sortida es torna a multiplicar per uFxExposure). Fora de la pantalla, en mirall, com el joc [V asm]; si el que hi ha allà és
// davant del fragment, es llegeix sense desplaçar (el joc ho comprova amb t30). Només val si uFxHasScene > 0,5
vec3 fxSceneAt(vec2 off) {
  vec2 uv = gl_FragCoord.xy / uFxViewport, s = uv + off;
  s = 1.0 - abs(1.0 - mod(s, 2.0));
  if (uFxDepthOn > 0.5 && fxDepthDist(texture2D(uFxDepth, s).x) < fxDepthDist(gl_FragCoord.z)) s = uv;
  return texture2D(uFxSceneColor, s).rgb / max(uFxExposure, 1e-3);
}
`;

/** Treu del codi de la família les declaracions que ja posa el renderitzador. */
function strip(src: string): string {
  src = src.replace(/__+/g, '_');
  return src.replace(/^\s*uniform\s+\w+\s+(u_\w+|t_\w+|pv_\w+|uTime|uCompTime|uFlipbook|uFxSceneColor|uFxHasScene|uFxViewport)\s*;.*$/gm, '');
}

/** Codi de la família amb el que demana de materials/light.ts: PBR sencer (`fxPbr`), la llum que escampa l'aire
 *  (`fxEnvLight`) o la normal del personatge (`fxCosN`). */
export function withLight(src: string): string {
  const pbr = /\bfxPbr\s*\(/.test(src), env = /\bfxEnvLight\s*\(/.test(src), cos = /\bfxCosN\s*\(/.test(src);
  if (!pbr && !env && !cos) return src;
  const vars = ['vec3 vWorldPos', ...(cos ? ['vec3 vNormal', 'vec2 vUv'] : [])];
  return vars.map(v => `varying ${v};\n`).join('') + (pbr || cos ? FX_TANGENT_GLSL : '') + (pbr || env ? FX_LIT_GLSL + FX_SUN_GLSL : '') +
    (env ? FX_ENV_GLSL : '') + (pbr ? FX_PBR_GLSL : '') + (cos ? FX_COS_GLSL : '') +
    vars.reduce((s, v) => s.replace(new RegExp(`varying\\s+${v.replace(' ', '\\s+')}\\s*;`), ''), src);
}

/**
 * Sortida dels materials que es pinten amb l'escena (contract.ts `scene`): color lineal com el dels altres objectes, amb el
 * tonemapping de three (només quan es pinta directe al llenç) i, al final, premultiplicat (la mescla és la de sempre).
 */
function sceneTone(src: string): string {
  if (!/void\s+main\s*\(\s*(void)?\s*\)/.test(src)) return src;
  return src.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void fxMain()') + `
void main() {
  fxMain();
  vec4 c = gl_FragColor;
  if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
  gl_FragColor = vec4(clamp(c.rgb * uFxExposure, 0.0, 30000.0), clamp(c.a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
#ifdef FX_PREMUL_OUT
  gl_FragColor.rgb *= gl_FragColor.a;
#endif
}`;
}

/**
 * Sortida comuna de totes les famílies: el main de la família passa a fxMain i aquí s'hi afegeix la profunditat de
 * l'escena (oclusió i partícules toves), l'exposició dels efectes i la mescla.
 * - Passada HDR (uFxHdr = 1, materials/hdr.ts): color LINEAL × FX_TONE, premultiplicat per l'alfa; el tonemapping es
 *   fa un sol cop a tota la imatge (ACES del renderitzador + sRGB), com el joc [V asm PPToneMap_ApplyLUT].
 * - Pintat directe (uFxHdr = 0, només si ningú no fa la passada HDR): tonemapping per fragment com abans [I].
 */
function tone(src: string): string {
  if (!/void\s+main\s*\(\s*(void)?\s*\)/.test(src)) return src;
  const wpos = /varying\s+vec3\s+vWorldPos\s*;/.test(src) ? '' : 'varying vec3 vWorldPos;\n';
  return src.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void fxMain()') + wpos + `
uniform float uFxCurve;
uniform float uFxSoftDist;
uniform float uFxSoftExp;
uniform float uFxOccBias;
vec3 fxAcesN(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// ACES RRT + ODT sRGB (ajust de S. Hill, el mateix que ACESFilmicToneMapping de three sense el ×1/0,6)
vec3 fxAcesH(vec3 x) {
  x = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
}
vec3 fxSrgbOut(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 fxAces(vec3 x) {
  if (uFxCurve < 0.5) return fxAcesN(x);
  vec3 c = fxAcesH(x);
  return uFxCurve > 1.5 ? fxSrgbOut(c) : c;
}
uniform vec2 uFxSoft;
void main() {
  fxMain();
  // NaN/inf (pow de negatius, divisions per 0 a les corbes) es pintarien negres amb la mescla additiva
  vec4 c = gl_FragColor;
  if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
  c.a = clamp(c.a, 0.0, 1.0);
  float soft = 1.0;
  if (uFxHdr > 0.5 && uFxDepthOn > 0.5) {
    // profunditat de l'escena (personatges, terra, mapa): el joc la llegeix a t30 i fa
    // soft = sat((z_escena − z_fragment) / DepthDifferenceBlendDistance) [V asm Billboard_..._TwoSided_01 PS l.92-97]
    float zs = fxDepthDist(texture2D(uFxDepth, gl_FragCoord.xy * uFxDepthInfo.zw).x);
    float zf = fxDepthDist(gl_FragCoord.z);
    if (zf > zs + uFxOccBias * (1.0 + 0.05 * zf)) discard;   // darrere de l'escena (prova de profunditat)
#ifdef FX_SOFT
    if (uFxSoftDist > 0.0) soft = pow(clamp((zs - zf) / uFxSoftDist, 0.0, 1.0), max(uFxSoftExp, 1e-3));
#endif
  } else {
#ifdef FX_SOFT
    // sense profunditat d'escena: només contra el pla del terra (y = uFxSoft.x) [I]
    soft = clamp((vWorldPos.y - uFxSoft.x) / max(uFxSoftDist > 0.0 ? uFxSoftDist : uFxSoft.y, 1e-4), 0.0, 1.0);
#endif
  }
#if defined(FX_SOFT) && FX_SOFT == 1
  c.rgb *= soft;
#elif defined(FX_SOFT) && FX_SOFT == 3
  c *= soft;
#else
  c.a *= soft;
#endif
#ifdef FX_PREMUL_OUT
  // AlphaBlend del joc no premultiplicat [V]: aquí es premultiplica i es barreja amb (One, 1−SrcAlpha)
  c.rgb *= c.a;
#endif
  if (uFxHdr > 0.5) gl_FragColor = vec4(min(c.rgb * uFxExposure, vec3(30000.0)), c.a);
  else gl_FragColor = vec4(fxAces(clamp(c.rgb, 0.0, 64.0) * uFxExposure / 0.6), c.a);
}`;
}

export { FX_TONE, FX_CURVE, FX_LIGHT, FX_LIGHT_BASE, setFxExposure } from './materials/light';
export { FxHdr, FX_BLOOM, FX_LAYER, FX_MAX_LIGHTS } from './materials/hdr';
/** terra per a les partícules toves: (alçada del terra, distància de fosa) en unitats de l'escena [I] */
export const FX_SOFT: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2(0, 0.3) };

/**
 * Noms que els materials del joc donen a la distància (m) de les partícules toves: soft = sat((z_escena − z_fragment) /
 * distància) [V asm Billboard_TwoSided]; 0 = no en fan. Amb un nom que no es reconeixia, la malla quedava tallada en recte
 * on toca el terra. `_Use_DepthDifferenceBlend` (Slash_GradientMap) l'apaga.
 */
export const SOFT_DIST = /^(?:Opacity_)?(?:DepthDifferenceBlendDistance|DDB_Distance|DepthDifferenceBlend|DepthBlendDistance|DepthBlend_Distance|DepthDistanceBlend|DepthDifference_Distance|DepthBlend)$/;
const SOFT_EXP = /^(?:Opacity_)?DepthDifferenceBlendEXP$/;
const SOFT_USE = /^_*Use_DepthDifferenceBlend$/;
export function softDistance(sc: Record<string, number>): number {
  for (const [k, v] of Object.entries(sc)) if (SOFT_USE.test(k) && !Number(v)) return 0;
  return softParam(sc, SOFT_DIST);
}

/** valor del primer paràmetre escalar que casa amb `re` (0 si no n'hi ha) */
function softParam(sc: Record<string, number>, re: RegExp): number {
  for (const [k, v] of Object.entries(sc)) if (re.test(k)) return Math.max(0, Number(v) || 0);
  return 0;
}

/**
 * Textures sense nom al material del joc: la clau és el registre (`t7`), però el número que en diu el material no sempre és
 * el que llegeix el shader compilat (RBD: `t6` i `t7`). Si el shader en demana una que el material no té i el material en té
 * exactament una que el shader no demana, és aquella: [la que demana, la que hi ha].
 */
export function unnamedAlias(tex: Record<string, unknown>, shader: string): [string, string] | null {
  const te = Object.keys(tex).filter(k => /^t\d+$/.test(k) && tex[k]);
  const demana = [...new Set([...shader.matchAll(/\bt_(t\d+)\b/g)].map(m => m[1]))];
  const sobren = te.filter(k => !demana.includes(k)), falten = demana.filter(k => !te.includes(k));
  return sobren.length === 1 && falten.length === 1 ? [falten[0], sobren[0]] : null;
}

export interface FxMat { mat: THREE.ShaderMaterial; spec: FxMatSpec; generic: boolean }

/** Crea el material d'un component. `mesh`: geometria de malla (té color de vèrtex i uv1). */
export function makeMaterial(name: string, m: FxMaterial | undefined, kind: FxKind, mesh: boolean, uv3 = false): FxMat {
  const mat0: FxMaterial = m ?? { font: null, scalars: {}, vectors: {}, tex: {} };
  const textures: Record<string, THREE.Texture | null> = {};
  for (const [k, t] of Object.entries(mat0.tex)) textures[k] = t ? fxTexture(t) : null;
  const fam = mat0.font ? familyFor(mat0.font) : null;
  let spec: FxMatSpec;
  let generic = !fam;
  try {
    const inp = { family: mat0.font ?? '', kind, scalars: mat0.scalars, vectors: mat0.vectors, textures };
    spec = fam ? fam(inp) : fallback(mat0);
    const alias = fam && unnamedAlias(textures, spec.fragmentShader + (spec.vertexChunk ?? ''));
    if (fam && alias) { textures[alias[0]] = textures[alias[1]]; spec = fam(inp); }
  } catch (e) {
    console.warn('[bg3fx] família', mat0.font, e);
    spec = fallback(mat0); generic = true;
  }
  const uniforms: Record<string, THREE.IUniform> = {
    uOvColor: { value: new THREE.Vector4(1, 1, 1, 1) }, uOvDyn: { value: new THREE.Vector4() }, uOvLife: { value: 0 },
    uTime: { value: 0 }, uCompTime: { value: 0 }, uFlipbook: { value: new THREE.Vector2(1, 1) }, uFxExposure: FX_TONE, uFxCurve: FX_CURVE, uFxSoft: FX_SOFT,
    uFxHdr: FX_HDR, uFxDepth: FX_DEPTH, uFxDepthInfo: FX_DEPTH_INFO, uFxDepthOn: FX_DEPTH_ON,
    // distància de les partícules toves: el paràmetre «Depth Difference Blend» del material (0 = el material no en fa) [V]
    uFxSoftDist: { value: softDistance(mat0.scalars) },
    uFxSoftExp: { value: softParam(mat0.scalars, SOFT_EXP) || 1 },
    uFxLitP: FX_LIT.pos, uFxLitC: FX_LIT.col, uFxLitN: FX_LIT.n,
    uFxPbrSky: FX_LIGHT.sky, uFxPbrGround: FX_LIGHT.ground, uFxPbrSun: FX_LIGHT.sunColor, uFxPbrDir: FX_LIGHT.sunDir,
    uFxSunMap: FX_LIGHT.sunMap, uFxSunMat: FX_LIGHT.sunMat, uFxSunSh: FX_LIGHT.sunSh,
    // marge de la prova de profunditat: les capes i els decals són damunt mateix de la superfície que tapen
    uFxOccBias: { value: kind === 'overlay' || kind === 'decal' ? 0.06 : 0.01 },
  };
  // les famílies de malla ja el llegeixen al seu vertexChunk
  if (kind !== 'overlay') uniforms.uFxCamOffset = { value: /CameraOffset/.test(spec.vertexChunk ?? '') ? 0 : mat0.scalars.CameraOffset ?? 0 };
  // relleu del personatge (`fxCosN`): el posa la capa
  if (kind === 'overlay') { uniforms.uFxCosNrm = { value: null }; uniforms.uFxCosK = { value: new THREE.Vector2() }; }
  let decl = '';
  for (const [k, v] of Object.entries(mat0.scalars)) {
    const n = 'u_' + glslName(k);
    if (uniforms[n]) continue;
    uniforms[n] = { value: Number(v) || 0 };
    decl += `uniform float ${n};\n`;
  }
  for (const [k, v] of Object.entries(mat0.vectors)) {
    const n = 'u_' + glslName(k);
    if (uniforms[n] || !v.length) continue;
    const t = GLSL_TYPES[Math.min(3, v.length - 1)];
    uniforms[n] = { value: v.length === 1 ? v[0] : v.length === 2 ? new THREE.Vector2(...v as [number, number]) : v.length === 3 ? new THREE.Vector3(...v as [number, number, number]) : new THREE.Vector4(...v.slice(0, 4) as [number, number, number, number]) };
    decl += `uniform ${t} ${n};\n`;
  }
  for (const [k, t] of Object.entries(textures)) {
    const n = 't_' + glslName(k);
    if (uniforms[n]) continue;
    uniforms[n] = { value: t ?? whiteTexture() };
    decl += `uniform sampler2D ${n};\n`;
  }
  // uniforms que la família faci servir (fragment o vertex) i el material no porti: tipus del valor que doni la família
  // (spec.uniforms) o, si no, textura blanca / 0
  // noms de la família amb «__» → col·lapsats, igual que al codi (strip)
  const famU: Record<string, THREE.IUniform> = {};
  for (const [k, v] of Object.entries(spec.uniforms ?? {})) famU[k.replace(/__+/g, '_')] = v;
  for (const [k, v] of Object.entries(famU)) if (k.startsWith('t_') && !(v.value instanceof THREE.Texture)) famU[k] = { value: whiteTexture() };
  const typeOf = (v: unknown): string => {
    const x = (v as { value?: unknown })?.value;
    if (x instanceof THREE.Texture) return 'sampler2D';
    if (x instanceof THREE.Vector4 || x instanceof THREE.Color && false) return 'vec4';
    if (x instanceof THREE.Vector3 || x instanceof THREE.Color) return 'vec3';
    if (x instanceof THREE.Vector2) return 'vec2';
    return 'float';
  };
  const used = strip(spec.fragmentShader) + '\n' + strip(spec.vertexChunk ?? '');
  for (const mm of new Set([...used.matchAll(/\b(?:[ut]|pv)_\w+/g)].map(x => x[0]))) {
    if (uniforms[mm]) continue;
    if (famU[mm]) { uniforms[mm] = famU[mm]; decl += `uniform ${typeOf(famU[mm])} ${mm};\n`; }
    else if (mm.startsWith('t_')) { uniforms[mm] = { value: whiteTexture() }; decl += `uniform sampler2D ${mm};\n`; }
    else { uniforms[mm] = { value: 0 }; decl += `uniform float ${mm};\n`; }
  }
  for (const [k, v] of Object.entries(famU)) if (!uniforms[k]) { uniforms[k] = v; if (/^(?:[ut]|pv)_/.test(k)) decl += `uniform ${typeOf(v)} ${k};\n`; }
  Object.assign(uniforms, famU);
  // color de l'escena per a la refracció: el posa la passada d'efectes (materials/hdr.ts renderFx)
  Object.assign(uniforms, { uFxSceneColor: FX_SCENE_COLOR, uFxHasScene: FX_HAS_SCENE, uFxViewport: FX_VIEWPORT });
  const defines: Record<string, string> = {};
  if (mesh) defines.FX_MESH = '';
  if (mesh && uv3) defines.FX_UV3 = '';
  // (abans un «else if»: les malles amb uv3 es quedaven sense partícules toves)
  // partícules toves: additiu → color, AlphaBlend → alfa, premultiplicat → tots dos. Les capes i els decals són damunt
  // la superfície (no se'n fan)
  const inScene = !!spec.scene;
  if (inScene) defines.FX_IN_SCENE = '';
  if (kind !== 'decal' && kind !== 'overlay' && !spec.noSoft && !inScene) defines.FX_SOFT = spec.blend === 'add' ? '1' : spec.blend === 'premul' ? '3' : '2';
  if (spec.vertexChunk) defines.FX_HAS_VCHUNK = '';
  // mescles amb el color sense premultiplicar: el tonemapping es fa sobre rgb × alfa (vegeu tone())
  if (spec.blend === 'alpha' || spec.blend === 'add') defines.FX_PREMUL_OUT = '';
  const src = strip(spec.fragmentShader);
  const mat = new THREE.ShaderMaterial({
    name: `bg3fx:${name}`,
    uniforms,
    defines,
    vertexShader: (kind === 'overlay' ? OVERLAY_VERTEX : kind === 'ribbon' ? RIBBON_VERTEX : VERTEX).replace('FX_VERTEX_CHUNK', spec.vertexChunk ? decl + strip(spec.vertexChunk) : ''),
    fragmentShader: COMMON_FRAG + decl + (inScene ? sceneTone : tone)(withLight(src)),
    transparent: spec.blend !== 'alphatest',
    depthWrite: spec.depthWrite || spec.blend === 'alphatest',
    depthTest: true,
    side: spec.twoSided ? THREE.DoubleSide : THREE.FrontSide,
    toneMapped: inScene,
  });
  // materials/hdr.ts: els objectes amb aquest material van a la passada d'efectes
  mat.userData.bg3fx = !inScene;
  // damunt mateix del terra: sense z-fighting (la passada d'efectes té el seu marge, uFxOccBias)
  if (inScene && spec.blend !== 'alphatest') { mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -8; }
  // capa damunt la mateixa malla: sense z-fighting (capes.md §0.5.7) [I]
  if (kind === 'overlay') { mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -4; mat.depthWrite = false; }
  // Mescla. Al target HDR dels efectes (materials/hdr.ts) l'alfa del framebuffer és la TRANSMITÀNCIA de l'escena
  // (comença a 1): AlphaBlend la multiplica per 1−α, l'additiu no la toca, l'opac la posa a 0. Al llenç directe
  // (alpha: false) l'alfa no es veu.
  mat.blending = THREE.CustomBlending;
  if (spec.blend === 'add') {
    mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor;
  } else if (spec.blend === 'alphatest') {
    mat.alphaTest = 0.5;
    mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.ZeroFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.ZeroFactor;
  } else {
    // AlphaBlend (BlendStateID 0 del material font, no premultiplicat al shader del joc [V .lsf/.bshd]): el color ja
    // arriba multiplicat per l'alfa (FX_PREMUL_OUT) → (One, 1−SrcAlpha); 'premul' igual
    mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  }
  // a la passada de l'escena l'alfa és la del llenç (opac): no es toca, que la pàgina s'hi veuria a través
  if (inScene) { mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor; }
  return { mat, spec, generic };
}
