/**
 * Passada HDR dels efectes (v6.95 ronda 2; llums, enfosquiment i difuminat com els del joc a la v6.98,
 * docs/3d-bg3-lsfx.md §7.1 i §7.2).
 *
 * El joc barreja els efectes en un buffer HDR lineal amb l'escena i en fa el tonemapping UN sol cop (ACES,
 * `PPToneMap_ApplyLUT`) [V asm]. Aquí:
 *  1. Els objectes amb material d'efecte (`mat.userData.bg3fx`) es passen a la capa FX_LAYER a cada fotograma
 *     (`FxHdr.tag`): la passada de l'escena no els pinta i la profunditat de l'escena no els inclou.
 *  2. L'escena es pinta en HDR (HalfFloat) amb la seva profunditat en una textura.
 *  3. Llums i «Darken Environment» dels efectes sobre l'escena (RELIGHT_FS, només si n'hi ha): (escena + albedo × llums) ×
 *     color de l'enfosquiment. Les llums són diferides: la posició i la normal surten de la profunditat, i l'albedo, del
 *     que ja és pintat; així il·luminen igual el mapa (MeshBasic, sense llum) que els models, sense recompilar cap material.
 *  4. Els efectes es pinten a un target HDR propi `fxRT`: rgb = color premultiplicat acumulat, a = transmitància
 *     (comença a 1; AlphaBlend la multiplica per 1−α, l'additiu no la toca). Cada fragment llegeix la profunditat de
 *     l'escena: s'amaga darrere dels personatges i del terra (prova de profunditat al shader) i, si el material té
 *     distància de «Depth Difference Blend», s'esvaeix en tocar-los (partícules toves) [V t30 dels PS del joc]. Els materials
 *     de refracció hi llegeixen el color de l'escena (FX_SCENE_COLOR), ja il·luminada, com la còpia t29 del joc [V asm].
 *  5. Resplendor («bloom») dels efectes: fxRT difuminat amb una piràmide de meitats (BLOOM_*_FS), sense llindar.
 *  6. Composició lineal: escena × T + efectes + resplendor; postprocés (POST_FS, només si n'hi ha): difuminat radial i
 *     aberració cromàtica; gradació i, al final, el tonemapping del renderitzador (ACES) + sRGB.
 * Quan no hi ha cap efecte visible no es fa res de tot això (pintat directe, com sempre).
 */
import * as THREE from 'three';
import type { FxPostState } from '../player';
import { lum, sceneLight, setFxLitLights, setFxSceneLight } from './light';

/** capa dels objectes d'efecte (només la passada d'efectes la mira) */
export const FX_LAYER = 29;
/** Capa del dibuix de prova de `FxHdr.warmDraw` (només mentre dura). */
const WARM_LAYER = 30;
/** 1 = els materials escriuen HDR lineal al target d'efectes; 0 = pintat directe al llenç (tonemapping per fragment) */
export const FX_HDR: THREE.IUniform<number> = { value: 0 };
/** profunditat de l'escena (DepthTexture) per a la passada d'efectes; null fora de la passada */
export const FX_DEPTH: THREE.IUniform<THREE.Texture | null> = { value: null };
/** (near, far, 1/amplada, 1/alçada) del target d'efectes */
export const FX_DEPTH_INFO: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0.1, 100, 1, 1) };
/** 1 si FX_DEPTH és vàlida */
export const FX_DEPTH_ON: THREE.IUniform<number> = { value: 0 };
/** color de l'escena sense efectes (lineal de three.js) per als materials de refracció; null fora de la passada */
export const FX_SCENE_COLOR: THREE.IUniform<THREE.Texture | null> = { value: null };
/** 1 si FX_SCENE_COLOR és vàlid */
export const FX_HAS_SCENE: THREE.IUniform<number> = { value: 0 };
/** mida (px) del target d'efectes */
export const FX_VIEWPORT: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2(1, 1) };
/** llums d'efecte que es componen alhora (les més fortes; player.ts fxPostProcess) */
export const FX_MAX_LIGHTS = 16;
/** mostres del difuminat radial (amb 8 i sense soroll es veien les còpies, com un traç repetit) */
const BLUR_SAMPLES = 24;

/** resplendor dels efectes: 1 = la del joc, 0 = sense (proves: `?fxbloom=`) */
export const FX_BLOOM = { value: 1 };
/**
 * Pes de cada octava de la resplendor del joc. [M] mesurat als arcs de Lightning Bolt (radiància 40): el que hi ha entre 3,5
 * i 45 px del traç és la suma de gaussianes de σ 4, 8, 16 i 32 px (a 720 d'alçada) amb el mateix pes, sense llindar
 * (calculat/mesurat: 0,37/0,35 a 4 px, 0,18/0,18 a 8, 0,063/0,063 a 17, 0,009/0,006 a 36). Lliga amb les espurnes de Detect Magic.
 */
const BLOOM_OCTAVE = 0.0225;
/** abast de la resplendor: log2 de la σ mínima i màxima (px a 720 d'alçada); de 2,8 a 45 px */
const BLOOM_RANGE = [1.5, 5.5];
/** log2 de la σ (en píxels del seu nivell) amb què la piràmide difumina cada nivell: 1,21 × 2^nivell px */
const BLOOM_SIGMA = 0.275;

/**
 * Pes de cada nivell de la piràmide (índex = nivell; 1 = meitat de mida) per a una pantalla de `h` píxels d'alçada: la
 * resplendor ocupa la mateixa part de la pantalla a qualsevol resolució.
 */
export function bloomWeights(h: number): number[] {
  const s = Math.log2(Math.max(1, h) / 720), a = BLOOM_RANGE[0] + s, b = BLOOM_RANGE[1] + s, out = [0];
  for (let l = 1; l < 12; l++) {
    const m = l + BLOOM_SIGMA, w = Math.min(b, m + 0.5) - Math.max(a, m - 0.5);
    if (w <= 0 && l > 1 && m > b) break;
    out[l] = BLOOM_OCTAVE * Math.max(0, w);
  }
  return out;
}

const QUAD_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** posició en espai de càmera a partir de la profunditat (càmera en perspectiva) */
const VIEW_POS = /* glsl */`
uniform sampler2D tDepth;
uniform float uHasDepth;
uniform vec4 uProj;       // P00, P11, P02, P12 de la matriu de projecció
uniform vec2 uNF;         // near, far
vec3 viewPosAt(vec2 uv, float d) {
  float z = (uNF.x * uNF.y) / (uNF.y - (uNF.y - uNF.x) * d);
  return vec3((uv * 2.0 - 1.0 + uProj.zw) / uProj.xy * z, -z);
}
vec3 viewPos(vec2 uv) { return viewPosAt(uv, texture2D(tDepth, uv).x); }`;

/** gradació de color i sortida (l'última passada) */
const FINISH = /* glsl */`
uniform vec3 uGrade;      // to (graus), saturació, lluminositat
vec3 grade(vec3 c) {
  if (uGrade == vec3(0.0, 1.0, 0.0)) return c;
  // «Color Grading»: to (rotació YIQ, graus), saturació (×), lluminositat (× (1 + l)) [I]
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uGrade.y);
  float h = radians(uGrade.x), ch = cos(h), sh = sin(h);
  vec3 yiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c;
  yiq.yz = vec2(yiq.y * ch - yiq.z * sh, yiq.y * sh + yiq.z * ch);
  c = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * yiq;
  return c * max(0.0, 1.0 + uGrade.z);
}`;

/** soroll de gradient intercalat (Jimenez 2014): cada píxel comença a una altra fracció de mostra */
const IGN = /* glsl */`
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const RELIGHT_FS = /* glsl */`
uniform sampler2D tScene;
uniform vec2 uPx;         // 1/amplada, 1/alçada
// llums dels efectes (player.ts Light), en espai de càmera
uniform float uLN;
uniform vec4 uLP[${FX_MAX_LIGHTS}];     // xyz posició, w radi (m)
uniform vec4 uLC[${FX_MAX_LIGHTS}];     // rgb color lineal × J, w 1 = «FlatFalloff» (sense decaïment quadràtic)
// llum fixa de l'escena, per treure l'albedo del que ja és pintat
uniform vec3 uAmb;        // cel, terra, sol: relatius a una cara blanca que mira amunt (= 1)
uniform vec3 uUp;         // amunt (espai de càmera)
uniform vec3 uSun;        // cap al sol (espai de càmera)
uniform float uWhite;     // valor pintat d'una cara blanca que mira amunt
// ombra del sol: el que és a l'ombra es veu fosc perquè hi arriba menys llum, no perquè sigui fosc
uniform highp sampler2DShadow uSunMap;
uniform mat4 uSunMat;     // espai de càmera → mapa d'ombres
uniform vec4 uSunSh;      // x intensitat (0 = no es mira), y bias, zw radi del filtre (UV)
// «Darken Environment»
uniform vec4 uDarkC;      // rgb color (lineal), a opacitat
uniform vec3 uDarkP;      // centre (espai de càmera)
uniform vec2 uDarkF;      // falloff [ple, s'acaba] (m)
varying vec2 vUv;
${VIEW_POS}
${IGN}
float sunLit(vec3 P) {
  if (uSunSh.x <= 0.0) return 1.0;
  vec4 c = uSunMat * vec4(P, 1.0);
  c.xyz /= c.w;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  // el mateix filtre que three (PCF de 5 mostres), perquè la vora de l'ombra quadri
  float phi = ign(gl_FragCoord.xy) * 6.2831853, s = 0.0;
  for (int i = 0; i < 5; i++) {
    float a = float(i) * 2.3999632 + phi;
    s += texture(uSunMap, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 5.0) * uSunSh.zw, c.z + uSunSh.y));
  }
  return mix(1.0, s * 0.2, uSunSh.x);
}
/** llum dels efectes que torna la superfície del píxel uv; edge = cap a on és l'altra cara, si el píxel és en una vora */
vec3 shade(vec2 uv, out vec2 edge) {
  edge = vec2(0.0);
  float d = texture2D(tDepth, uv).x;
  if (d >= 1.0) return vec3(0.0);
  vec2 px = vec2(uPx.x, 0.0), py = vec2(0.0, uPx.y);
  float l = texture2D(tDepth, uv - px).x, r = texture2D(tDepth, uv + px).x;
  float b = texture2D(tDepth, uv - py).x, t = texture2D(tDepth, uv + py).x;
  // normal amb els veïns de profunditat més semblant (les vores no s'inventen cares)
  float sx = abs(r - d) < abs(d - l) ? 1.0 : -1.0, sy = abs(t - d) < abs(d - b) ? 1.0 : -1.0;
  vec3 P = viewPosAt(uv, d);
  vec3 N = cross((viewPosAt(uv + sx * px, sx > 0.0 ? r : l) - P) * sx, (viewPosAt(uv + sy * py, sy > 0.0 ? t : b) - P) * sy);
  float len = length(N);
  N = len > 0.0 ? N / len : vec3(0.0, 0.0, 1.0);
  // sobre un pla, el valor del buffer de profunditat és lineal a la pantalla: si no ho és, hi ha una vora
  if (abs(l + r - 2.0 * d) > 0.5 * abs(r - l) + 3e-7) edge.x = -sx;
  if (abs(b + t - 2.0 * d) > 0.5 * abs(t - b) + 3e-7) edge.y = -sy;
  vec3 base = texture2D(tScene, uv).rgb;
  // el píxel de la vora barreja (MSAA) el color de les dues cares: l'albedo es treu del de dins
  if (edge != vec2(0.0)) base = min(base, texture2D(tScene, uv - edge * uPx).rgb);
  // albedo ≈ el que es veu / la llum fixa que hi arriba
  float e = mix(uAmb.y, uAmb.x, 0.5 + 0.5 * dot(N, uUp)), ns = dot(N, uSun);
  if (ns > 0.0 && uAmb.z > 0.0) e += uAmb.z * ns * sunLit(P + 0.02 * N);
  vec3 alb = min(base / (uWhite * max(e, 0.12)), vec3(0.9)), add = vec3(0.0);
  for (int i = 0; i < ${FX_MAX_LIGHTS}; i++) {
    if (float(i) >= uLN) break;
    vec3 L = uLP[i].xyz - P;
    float d2 = dot(L, L), w = d2 / (uLP[i].w * uLP[i].w);
    if (w >= 1.0) continue;
    // 1/d² amb la finestra (1 − (d/R)⁴)² que l'apaga al radi [V mesurat a fireball i burning_hands]
    w = 1.0 - w * w; w *= w;
    // una mica de volta (0,1): la normal de la profunditat és plana per cara i tallaria la llum de cop
    float ndl = max(0.0, (dot(N, L) / sqrt(max(d2, 1e-6)) + 0.1) / 1.1);
    add += uLC[i].rgb * (ndl * w * (uLC[i].w > 0.5 ? 1.0 : 1.0 / max(d2, 0.01)));
  }
  return alb * add;
}
void main() {
  vec3 sc = texture2D(tScene, vUv).rgb;
  if (uLN > 0.5) {
    vec2 edge, other;
    vec3 add = shade(vUv, edge);
    if (edge != vec2(0.0)) {
      // vores sense dents: quina part del píxel és de cada cara surt del color que ja hi ha pintat (si les dues cares tenen
      // el mateix color no es pot saber: meitat i meitat)
      vec2 o = edge * uPx;
      vec3 F = texture2D(tScene, vUv - o).rgb, B = texture2D(tScene, vUv + o).rgb, v = F - B;
      float eps = 5e-4 * dot(F + B, F + B) + 1e-9, c = clamp((dot(sc - B, v) + 0.5 * eps) / (dot(v, v) + eps), 0.0, 1.0);
      if (c < 0.99) add = mix(shade(vUv + o, other), add, c);
    }
    sc += add;
  }
  float depth = texture2D(tDepth, vUv).x;
  if (uDarkC.a > 0.0 && depth < 1.0) {
    // MULTIPLICA l'entorn (no els efectes) pel color, no el barreja cap al color: blanc = cap efecte [V mesurat a
    // ray_of_frost: 0,74/0,75/0,78 dels canals contra 0,752/0,757/0,776 calculat]
    float k = uDarkC.a * (1.0 - smoothstep(uDarkF.x, max(uDarkF.y, uDarkF.x + 1e-3), distance(viewPosAt(vUv, depth), uDarkP)));
    sc *= mix(vec3(1.0), uDarkC.rgb, k);
  }
  gl_FragColor = vec4(max(sc, 0.0), 1.0);
}`;

/** redueix a la meitat amb 13 lectures (Jimenez 2014): les espurnes d'un píxel no parpellegen */
const BLOOM_DOWN_FS = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTx;         // mida d'un píxel de l'origen (UV)
uniform float uTop;       // 1 = l'origen és el target dels efectes: es treuen els NaN i els infinits, que s'escamparien
varying vec2 vUv;
vec3 T(float x, float y) {
  vec3 c = texture2D(tSrc, vUv + vec2(x, y) * uTx).rgb;
  return uTop > 0.5 ? min(max(vec3(0.0), c), vec3(1000.0)) : c;
}
void main() {
  vec3 c = T(0.0, 0.0) * 0.125;
  c += (T(-2.0, -2.0) + T(2.0, -2.0) + T(-2.0, 2.0) + T(2.0, 2.0)) * 0.03125;
  c += (T(0.0, -2.0) + T(-2.0, 0.0) + T(2.0, 0.0) + T(0.0, 2.0)) * 0.0625;
  c += (T(-1.0, -1.0) + T(1.0, -1.0) + T(-1.0, 1.0) + T(1.0, 1.0)) * 0.125;
  gl_FragColor = vec4(c, 1.0);
}`;

/** ampliació suau (tenda de 3 × 3) d'un nivell de la piràmide */
const TENT = /* glsl */`
vec3 tent(sampler2D t, vec2 uv, vec2 e) {
  vec3 c = texture2D(t, uv).rgb * 4.0;
  c += (texture2D(t, uv + vec2(-e.x, 0.0)).rgb + texture2D(t, uv + vec2(e.x, 0.0)).rgb + texture2D(t, uv + vec2(0.0, -e.y)).rgb + texture2D(t, uv + vec2(0.0, e.y)).rgb) * 2.0;
  c += texture2D(t, uv - e).rgb + texture2D(t, uv + e).rgb + texture2D(t, uv + vec2(e.x, -e.y)).rgb + texture2D(t, uv + vec2(-e.x, e.y)).rgb;
  return c / 16.0;
}`;

/** puja un nivell: el nivell mateix × el seu pes + els de sota, ampliats */
const BLOOM_UP_FS = /* glsl */`
uniform sampler2D tSrc;
uniform sampler2D tLow;
uniform vec2 uTx;         // mida d'un píxel de tLow (UV)
uniform vec2 uW;          // pes de tSrc i de tLow
varying vec2 vUv;
${TENT}
void main() { gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uW.x + tent(tLow, vUv, uTx) * uW.y, 1.0); }`;

const COMPOSE_FS = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tFx;
uniform sampler2D tBloom;
uniform vec4 uBloom;      // xy mida d'un píxel de tBloom (UV), z part de la llum dels efectes que s'escampa (0 = sense), w força
varying vec2 vUv;
${FINISH}
${TENT}
void main() {
  vec4 fx = texture2D(tFx, vUv);
  // la llum que s'escampa surt de l'efecte: al mig d'una taca gran i uniforme no hi canvia res
  if (uBloom.z > 0.0) fx.rgb = fx.rgb * (1.0 - uBloom.z) + tent(tBloom, vUv, uBloom.xy) * uBloom.w;
  gl_FragColor = vec4(max(grade(texture2D(tScene, vUv).rgb * fx.a + fx.rgb), 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const POST_FS = /* glsl */`
uniform sampler2D tComp;
uniform vec4 uRad;        // xy centre a la pantalla, z força (Blur Scale), w opacitat
uniform vec3 uRadP;       // centre (espai de càmera)
uniform vec2 uRadR;       // abast [mín, màx] (m)
uniform float uChroma;    // aberració cromàtica (intensitat × opacitat)
varying vec2 vUv;
${VIEW_POS}
${FINISH}
${IGN}
void main() {
  vec3 c;
  if (uChroma > 0.0) {
    vec2 o = (vUv - 0.5) * uChroma * 0.01;
    c = vec3(texture2D(tComp, vUv + o).r, texture2D(tComp, vUv).g, texture2D(tComp, vUv - o).b);
  } else c = texture2D(tComp, vUv).rgb;
  if (uRad.z * uRad.w > 0.0) {
    // «Radial Blur»: mitjana de mostres cap al centre; la llargada baixa amb la distància (m) al centre [I]
    float k = 0.7 * uRad.z;
    if (uHasDepth > 0.5) k *= 1.0 - clamp((distance(viewPos(vUv), uRadP) - uRadR.x) / max(uRadR.y - uRadR.x, 1e-3), 0.0, 1.0);
    if (k > 0.0) {
      float j = ign(gl_FragCoord.xy);
      vec3 acc = vec3(0.0);
      for (int i = 0; i < ${BLUR_SAMPLES}; i++) acc += texture2D(tComp, mix(vUv, uRad.xy, k * (float(i) + j) / ${BLUR_SAMPLES}.0)).rgb;
      c = mix(c, acc / ${BLUR_SAMPLES}.0, uRad.w);
    }
  }
  gl_FragColor = vec4(max(grade(c), 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class FxHdr {
  /** target dels efectes: color premultiplicat + transmitància */
  readonly fxRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false });
  /** target de l'escena (només Scene3D: `renderScene`); el demo fa servir el de three (outputBufferType) */
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  /** escena amb les llums i l'enfosquiment dels efectes (només si n'hi ha) */
  private litRT: THREE.WebGLRenderTarget | null = null;
  /** escena + efectes en lineal, abans del postprocés (només amb difuminat radial o aberració cromàtica) */
  private compRT: THREE.WebGLRenderTarget | null = null;
  /** piràmide de la resplendor: [nivell] = { d: reduït, u: acumulat dels de sota } */
  private pyr: { d: THREE.WebGLRenderTarget; u: THREE.WebGLRenderTarget | null }[] = [];
  private tagged = new Set<THREE.Object3D>();
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private relightMat: THREE.ShaderMaterial;
  private compose: THREE.ShaderMaterial;
  private postMat: THREE.ShaderMaterial;
  private downMat: THREE.ShaderMaterial;
  private upMat: THREE.ShaderMaterial;
  /** hi ha efectes visibles aquest fotograma (després de `tag`) */
  active = false;
  /** mostres MSAA del target de l'escena (Scene3D) */
  samples = 4;
  /**
   * Valor pintat (lineal) d'una superfície blanca que mira amunt: el que es veu dividit per això és l'albedo que
   * il·luminen les llums dels efectes. null = el que donen les llums de l'escena (tot materials il·luminats: el demo).
   * A Scene3D el mapa és una imatge sense llum, i es posa a mà.
   */
  whiteLevel: number | null = null;
  private clear = new THREE.Color();
  private v = new THREE.Vector3();

  constructor() {
    const mk = (name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      name, uniforms, vertexShader: QUAD_VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: true,
    });
    const view = () => ({ tDepth: { value: null }, uHasDepth: { value: 0 }, uProj: { value: new THREE.Vector4(1, 1, 0, 0) }, uNF: { value: new THREE.Vector2(0.1, 100) } });
    const grade = () => ({ uGrade: { value: new THREE.Vector3(0, 1, 0) } });
    const vec4s = () => Array.from({ length: FX_MAX_LIGHTS }, () => new THREE.Vector4());
    this.relightMat = mk('bg3fx:relight', RELIGHT_FS, {
      ...view(), tScene: { value: null }, uPx: { value: new THREE.Vector2(1, 1) },
      uLN: { value: 0 }, uLP: { value: vec4s() }, uLC: { value: vec4s() },
      uAmb: { value: new THREE.Vector3(1, 1, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uWhite: { value: 1 },
      uSunMap: { value: null }, uSunMat: { value: new THREE.Matrix4() }, uSunSh: { value: new THREE.Vector4() },
      uDarkC: { value: new THREE.Vector4() }, uDarkP: { value: new THREE.Vector3() }, uDarkF: { value: new THREE.Vector2() },
    });
    this.compose = mk('bg3fx:composite', COMPOSE_FS, {
      ...grade(), tScene: { value: null }, tFx: { value: this.fxRT.texture }, tBloom: { value: null }, uBloom: { value: new THREE.Vector4() },
    });
    this.downMat = mk('bg3fx:bloom-down', BLOOM_DOWN_FS, { tSrc: { value: null }, uTx: { value: new THREE.Vector2() }, uTop: { value: 0 } });
    this.upMat = mk('bg3fx:bloom-up', BLOOM_UP_FS, { tSrc: { value: null }, tLow: { value: null }, uTx: { value: new THREE.Vector2() }, uW: { value: new THREE.Vector2() } });
    this.postMat = mk('bg3fx:post', POST_FS, {
      ...view(), ...grade(), tComp: { value: null }, uRad: { value: new THREE.Vector4() }, uRadP: { value: new THREE.Vector3() }, uRadR: { value: new THREE.Vector2() }, uChroma: { value: 0 },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compose);
    this.quad.frustumCulled = false;
  }

  /**
   * Passa els objectes d'efecte a FX_LAYER (i torna els que ja no en són a la capa original). Torna si n'hi ha cap de
   * visible. Recorre l'escena visible (pocs mil·lisegons dècims fins i tot amb un mapa 3D carregat).
   */
  tag(scene: THREE.Object3D): boolean {
    // abans de pintar: els materials d'efecte de la passada de l'escena també la fan servir
    setFxSceneLight(sceneLight(scene));
    for (const o of this.tagged) {
      if (!isFx(o) || !o.parent) { o.layers.mask = (o.userData.bg3fxLayers as number | undefined) ?? 1; delete o.userData.bg3fxLayers; this.tagged.delete(o); }
    }
    let any = false;
    scene.traverseVisible(o => {
      if (!isFx(o)) return;
      any = true;
      if (!this.tagged.has(o)) { o.userData.bg3fxLayers = o.layers.mask; o.layers.set(FX_LAYER); this.tagged.add(o); }
    });
    this.active = any;
    return any;
  }

  /**
   * Pinta els efectes a fxRT (amb la profunditat de l'escena `depth` i el seu color `sceneTex` per a la refracció). Mida =
   * la del target de l'escena.
   */
  renderFx(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, depth: THREE.Texture | null, w: number, h: number, sceneTex: THREE.Texture | null = null): void {
    if (this.fxRT.width !== w || this.fxRT.height !== h) this.fxRT.setSize(w, h);
    const bg = scene.background, auto = renderer.autoClear, sh = renderer.shadowMap.autoUpdate, mask = camera.layers.mask;
    const prevRT = renderer.getRenderTarget(), ca = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    scene.background = null;
    renderer.setRenderTarget(this.fxRT);
    renderer.setClearColor(0x000000, 1);   // rgb = 0 (res acumulat), a = 1 (transmitància)
    renderer.clear(true, true, false);
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    camera.layers.set(FX_LAYER);
    const pc = camera as THREE.PerspectiveCamera;
    FX_DEPTH.value = depth;
    FX_DEPTH_ON.value = depth ? 1 : 0;
    FX_DEPTH_INFO.value.set(pc.near ?? 0.1, pc.far ?? 100, 1 / w, 1 / h);
    FX_HDR.value = 1;
    FX_SCENE_COLOR.value = sceneTex;
    FX_HAS_SCENE.value = sceneTex ? 1 : 0;
    FX_VIEWPORT.value.set(w, h);
    try {
      renderer.render(scene, camera);
    } finally {
      FX_HDR.value = 0;
      FX_DEPTH.value = null;
      FX_DEPTH_ON.value = 0;
      FX_SCENE_COLOR.value = null;
      FX_HAS_SCENE.value = 0;
      camera.layers.mask = mask;
      scene.background = bg;
      renderer.autoClear = auto;
      renderer.shadowMap.autoUpdate = sh;
      renderer.setClearColor(this.clear, ca);
      renderer.setRenderTarget(prevRT);
    }
  }

  /**
   * Postprocés dels efectes d'aquest fotograma: el que torna `fxPostProcess(scene)` de player.ts (B). Cal cridar-lo
   * abans de pintar; null o tot null = res.
   */
  get post(): FxPostState | null { return this._post; }
  set post(p: FxPostState | null) {
    this._post = p;
    setFxLitLights(p?.lights ?? []);
  }
  private _post: FxPostState | null = null;

  /** posició i profunditat de la càmera → uniforms de VIEW_POS */
  private setView(m: THREE.ShaderMaterial, camera: THREE.Camera, depth: THREE.Texture | null): void {
    const u = m.uniforms, pe = camera.projectionMatrix.elements, pc = camera as THREE.PerspectiveCamera;
    u.tDepth.value = depth;
    u.uHasDepth.value = depth ? 1 : 0;
    (u.uProj.value as THREE.Vector4).set(pe[0], pe[5], pe[8], pe[9]);
    (u.uNF.value as THREE.Vector2).set(pc.near ?? 0.1, pc.far ?? 100);
  }

  private draw(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(this.quad, this.ortho);
  }

  private plainRT(rt: THREE.WebGLRenderTarget | null, w: number, h: number): THREE.WebGLRenderTarget {
    if (!rt) return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    return rt;
  }

  /**
   * Escena amb les llums i l'enfosquiment dels efectes d'aquest fotograma. Torna `sceneTex` mateix si no n'hi ha cap (o no
   * hi ha profunditat, que cal per saber on toca la llum).
   */
  relight(renderer: THREE.WebGLRenderer, sceneTex: THREE.Texture, scene: THREE.Object3D, camera: THREE.Camera, depth: THREE.Texture | null, w: number, h: number): THREE.Texture {
    const P = this.post, lights = P?.lights ?? [];
    if (!depth || (!lights.length && !(P?.darken && P.darken.opacity > 0))) return sceneTex;
    const u = this.relightMat.uniforms;
    u.tScene.value = sceneTex;
    this.setView(this.relightMat, camera, depth);
    (u.uPx.value as THREE.Vector2).set(1 / w, 1 / h);
    const n = Math.min(lights.length, FX_MAX_LIGHTS);
    u.uLN.value = n;
    for (let i = 0; i < n; i++) {
      const L = lights[i], p = this.v.copy(L.pos).applyMatrix4(camera.matrixWorldInverse);
      (u.uLP.value as THREE.Vector4[])[i].set(p.x, p.y, p.z, Math.max(1e-3, L.radius));
      (u.uLC.value as THREE.Vector4[])[i].set(L.rgb[0], L.rgb[1], L.rgb[2], L.flat ? 1 : 0);
    }
    if (n) this.ambient(scene, camera);
    const dc = u.uDarkC.value as THREE.Vector4;
    if (P?.darken) {
      dc.set(P.darken.color[0], P.darken.color[1], P.darken.color[2], P.darken.opacity);
      (u.uDarkP.value as THREE.Vector3).copy(P.darken.center).applyMatrix4(camera.matrixWorldInverse);
      (u.uDarkF.value as THREE.Vector2).set(P.darken.falloff[0], P.darken.falloff[1]);
    } else dc.set(1, 1, 1, 0);
    this.litRT = this.plainRT(this.litRT, w, h);
    this.draw(renderer, this.relightMat, this.litRT);
    return this.litRT.texture;
  }

  /**
   * Resplendor dels efectes (fxRT) → uniforms de la composició: es redueix a meitats fins on arriba i es torna a pujar
   * sumant cada nivell amb el seu pes. Només quan hi ha efectes: l'escena no en fa, i així no canvia quan en surt un.
   */
  private bloom(renderer: THREE.WebGLRenderer): void {
    const u = this.compose.uniforms, B = u.uBloom.value as THREE.Vector4, k = FX_BLOOM.value;
    B.set(0, 0, 0, 0);
    if (!this.active || !(k > 0)) return;
    const W = this.fxRT.width, H = this.fxRT.height, w = bloomWeights(H);
    let top = w.length - 1, first = 1;
    while (top > 1 && Math.min(W, H) >> top < 2) top--;
    while (first < top && !w[first]) first++;
    const rt = (r: THREE.WebGLRenderTarget | null | undefined, l: number) => this.plainRT(r ?? null, Math.max(1, W >> l), Math.max(1, H >> l));
    const dn = this.downMat.uniforms;
    let src: THREE.WebGLRenderTarget = this.fxRT;
    for (let l = 1; l <= top; l++) {
      const p = this.pyr[l] ??= { d: rt(null, l), u: null };
      p.d = rt(p.d, l);
      dn.tSrc.value = src.texture;
      (dn.uTx.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
      dn.uTop.value = l === 1 ? 1 : 0;
      this.draw(renderer, this.downMat, p.d);
      src = p.d;
    }
    const up = this.upMat.uniforms;
    let low = this.pyr[top].d, lw = w[top];
    for (let l = top - 1; l >= first; l--) {
      const p = this.pyr[l];
      p.u = rt(p.u, l);
      up.tSrc.value = p.d.texture;
      up.tLow.value = low.texture;
      (up.uTx.value as THREE.Vector2).set(1 / low.width, 1 / low.height);
      (up.uW.value as THREE.Vector2).set(w[l], lw);
      this.draw(renderer, this.upMat, p.u);
      low = p.u;
      lw = 1;
    }
    u.tBloom.value = low.texture;
    B.set(1 / low.width, 1 / low.height, Math.min(1, k * w.slice(first, top + 1).reduce((a, b) => a + b, 0)), k * lw);
  }

  /** escena (HDR lineal) × transmitància + efectes → `target` (null = llenç: tonemapping + sRGB del renderitzador) */
  composite(renderer: THREE.WebGLRenderer, sceneTex: THREE.Texture, target: THREE.WebGLRenderTarget | null, camera: THREE.Camera, depth: THREE.Texture | null): void {
    const P = this.post, g = P?.grading;
    const setGrade = (m: THREE.ShaderMaterial, on: boolean) => (m.uniforms.uGrade.value as THREE.Vector3).set(on ? g?.hue ?? 0 : 0, on ? g?.saturation ?? 1 : 1, on ? g?.lightness ?? 0 : 0);
    const rb = P?.radialBlur && P.radialBlur.scale * P.radialBlur.opacity > 0 ? P.radialBlur : null;
    const chroma = P?.chromatic ? P.chromatic.intensity * P.chromatic.opacity : 0;
    const two = !!rb || chroma > 0;
    this.bloom(renderer);
    this.compose.uniforms.tScene.value = sceneTex;
    setGrade(this.compose, !two);
    if (two) this.compRT = this.plainRT(this.compRT, this.fxRT.width, this.fxRT.height);
    this.draw(renderer, this.compose, two ? this.compRT : target);
    if (!two) return;
    const u = this.postMat.uniforms;
    u.tComp.value = this.compRT!.texture;
    this.setView(this.postMat, camera, depth);
    const rd = u.uRad.value as THREE.Vector4;
    if (rb) {
      const sc = this.v.copy(rb.center).project(camera);
      // darrere de la càmera la projecció es gira: sense difuminat
      rd.set(sc.x * 0.5 + 0.5, sc.y * 0.5 + 0.5, sc.z > 1 ? 0 : Math.min(1, rb.scale), rb.opacity);
      (u.uRadP.value as THREE.Vector3).copy(rb.center).applyMatrix4(camera.matrixWorldInverse);
      (u.uRadR.value as THREE.Vector2).set(rb.range[0], rb.range[1]);
    } else rd.set(0.5, 0.5, 0, 0);
    u.uChroma.value = chroma;
    setGrade(this.postMat, true);
    this.draw(renderer, this.postMat, target);
  }

  /** llum fixa de l'escena (cel, terra i sol) → uAmb, uUp, uSun, uWhite i l'ombra, per treure l'albedo del que ja és pintat */
  private ambient(scene: THREE.Object3D, camera: THREE.Camera): void {
    const u = this.relightMat.uniforms, S = sceneLight(scene);
    const sky = S ? lum(S.sky) : 1, ground = S ? lum(S.ground) : 1, sun = S ? lum(S.sun) : 0;
    const dir = u.uSun.value as THREE.Vector3;
    if (S) dir.copy(S.dir); else dir.set(0, 1, 0);
    const up = Math.max(1e-4, sky + sun * Math.max(0, dir.y));
    (u.uAmb.value as THREE.Vector3).set(sky / up, ground / up, sun / up);
    dir.transformDirection(camera.matrixWorldInverse);
    (u.uUp.value as THREE.Vector3).set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    u.uWhite.value = Math.max(0.05, this.whiteLevel ?? up);
    // ombra: només si tot és il·luminat. Damunt d'un mapa sense llum (Scene3D) l'ombra és una capa fosca, no menys sol
    const sh = S?.light?.castShadow ? S.light.shadow : null, map = sh?.map?.depthTexture;
    const ss = u.uSunSh.value as THREE.Vector4;
    if (sh && map && map.compareFunction !== null && this.whiteLevel === null) {
      u.uSunMap.value = map;
      (u.uSunMat.value as THREE.Matrix4).multiplyMatrices(sh.matrix, camera.matrixWorld);
      ss.set(sh.intensity, sh.bias, sh.radius / sh.mapSize.x, sh.radius / sh.mapSize.y);
    } else {
      u.uSunMap.value = null;
      ss.set(0, 0, 0, 0);
    }
  }

  /** cal la passada d'efectes aquest fotograma (efectes visibles o postprocés) — després de `tag` */
  needed(): boolean { return this.active || this.hasPost(); }

  private hasPost(): boolean {
    const P = this.post;
    return !!P && !!(P.lights.length || P.darken || P.radialBlur || P.grading || P.chromatic);
  }

  /**
   * Scene3D: pintat de l'escena. Sense efectes, directe al llenç (com sempre). Amb efectes: escena → sceneRT (HDR,
   * MSAA, profunditat), llums i enfosquiment → litRT, efectes → fxRT, composició al llenç.
   */
  renderScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.tag(scene) && !this.hasPost()) { renderer.render(scene, camera); return; }
    const rt = this.sceneTarget(renderer), { width: w, height: h } = rt;
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const depth = rt.depthTexture;
    const lit = this.relight(renderer, rt.texture, scene, camera, depth, w, h);
    this.renderFx(renderer, scene, camera, depth, w, h, lit);
    this.composite(renderer, lit, null, camera, depth);
  }

  /** target de l'escena amb la mida del llenç */
  private sceneTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    if (!this.sceneRT) {
      this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true, stencilBuffer: false,
        depthTexture: new THREE.DepthTexture(w, h), resolveDepthBuffer: true,
      });
    } else if (this.sceneRT.width !== w || this.sceneRT.height !== h) this.sceneRT.setSize(w, h);
    return this.sceneRT;
  }

  /**
   * Compila abans d'hora el programa d'un objecte (el controlador ho fa en un altre fil), tal com el pintarà la passada
   * d'efectes o, si no és una peça d'efecte, la de l'escena quan n'hi ha, que no és el mateix programa que quan va directe
   * al llenç (sense tonemapping ni sRGB). three fa un programa per a cada combinació de target i llums: han de ser els
   * mateixos que a l'hora de pintar.
   */
  compile(renderer: THREE.WebGLRenderer, o: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): Promise<THREE.Material[]> {
    const rt = renderer.getRenderTarget(), mask = camera.layers.mask, fx = isFx(o);
    const done: Promise<unknown>[] = [];
    if (fx) camera.layers.set(FX_LAYER);
    try {
      // `compileAsync` (v7.72): la mateixa feina que `compile`, i avisa quan el controlador ha acabat d'enllaçar (amb
      // KHR_parallel_shader_compile, sense esperar). Fins llavors, el primer fotograma que el pinti s'encallaria.
      renderer.setRenderTarget(this.fxRT);
      done.push(renderer.compileAsync(o, camera, scene));
      // les peces que es pinten amb l'escena (`FX_IN_SCENE`) encara hi són quan ja no queda cap efecte: directe al llenç
      if (!fx && ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.bg3fx === false) {
        renderer.setRenderTarget(null);
        done.push(renderer.compileAsync(o, camera, scene));
      }
    } finally {
      camera.layers.mask = mask;
      renderer.setRenderTarget(rt);
    }
    return Promise.all(done).then(() => materialsOf(o));
  }

  /**
   * Un dibuix de debò de l'objecte (v7.74), a un target de 4×4 amb el format del de la seva passada (escena: HalfFloat, MSAA i
   * profunditat, com `sceneRT`; efecte: com `fxRT`). Amb ANGLE/D3D11, el programa enllaçat encara no és l'executable final: es
   * genera al primer dibuix (~27 ms de GPU per programa; 14 programes = 0,4 s de parada a la primera màgia). Amb els llums de
   * l'escena (la mateixa clau de programa), sense ombres i sense culling, i tot tornat com era.
   */
  warmDraw(renderer: THREE.WebGLRenderer, o: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera, holder?: THREE.Object3D): void {
    const fx = isFx(o);
    const target = fx ? (this.warmFx ??= new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false }))
      : (this.warmScene ??= new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true, stencilBuffer: false, depthTexture: new THREE.DepthTexture(4, 4), resolveDepthBuffer: true }));
    const saved: [THREE.Object3D, number, boolean, boolean][] = [];
    o.traverse(x => { saved.push([x, x.layers.mask, x.frustumCulled, x.visible]); x.layers.set(WARM_LAYER); x.frustumCulled = false; x.visible = true; });
    const lights: [THREE.Object3D, number][] = [];
    scene.traverse(x => { if ((x as THREE.Light).isLight) { lights.push([x, x.layers.mask]); x.layers.enable(WARM_LAYER); } });
    const rt = renderer.getRenderTarget(), mask = camera.layers.mask, bg = scene.background, sh = renderer.shadowMap.autoUpdate;
    const lone = !!holder && !holder.parent;
    if (lone) scene.add(holder!);
    // visibles pels pares: un fill d'un grup amagat no es pinta
    const hidden: THREE.Object3D[] = [];
    for (let p = o.parent; p && p !== scene; p = p.parent) if (!p.visible) { hidden.push(p); p.visible = true; }
    try {
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      camera.layers.set(WARM_LAYER);
      if (fx) FX_HDR.value = 1;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      FX_HDR.value = 0;
      for (const p of hidden) p.visible = false;
      if (lone) scene.remove(holder!);
      for (const [x, m, fc, v] of saved) { x.layers.mask = m; x.frustumCulled = fc; x.visible = v; }
      for (const [x, m] of lights) x.layers.mask = m;
      camera.layers.mask = mask;
      scene.background = bg;
      renderer.shadowMap.autoUpdate = sh;
      renderer.setRenderTarget(rt);
    }
  }
  private warmFx: THREE.WebGLRenderTarget | null = null;
  private warmScene: THREE.WebGLRenderTarget | null = null;

  /** El mateix per a les passades de pantalla sencera (llums, resplendor, composició), i reserva el target de l'escena. */
  compilePasses(renderer: THREE.WebGLRenderer): Promise<THREE.Material[]> {
    const rt = renderer.getRenderTarget(), done: Promise<unknown>[] = [];
    renderer.initRenderTarget(this.sceneTarget(renderer));
    try {
      for (const [m, target] of [[this.relightMat, this.fxRT], [this.downMat, this.fxRT], [this.upMat, this.fxRT], [this.compose, null], [this.compose, this.fxRT], [this.postMat, null]] as const) {
        this.quad.material = m;
        renderer.setRenderTarget(target);
        done.push(renderer.compileAsync(this.quad, this.ortho));
      }
    } finally {
      renderer.setRenderTarget(rt);
    }
    const mats: THREE.Material[] = [this.relightMat, this.downMat, this.upMat, this.compose, this.postMat];
    return Promise.all(done).then(() => mats);
  }

  /**
   * Demo (`WebGLRenderer({ outputBufferType: HalfFloatType })`): efecte per a `renderer.setEffects([…])`. three pinta
   * l'escena en HDR amb MSAA i ens dona la profunditat; aquí s'hi afegeixen els efectes i el tonemapping és el de three.
   * A cada fotograma, abans de `renderer.render`: `fxHdr.tag(scene); fxHdr.post = fxPostProcess(scene); effect.enabled = fxHdr.needed()`.
   */
  outputEffect(scene: THREE.Scene, camera: THREE.Camera) {
    let depth: THREE.Texture | null = null;
    return {
      enabled: true, needsSwap: true, needsDepthTexture: true,
      setDepthTexture: (t: THREE.Texture) => { depth = t; },
      setSize: () => { /* fxRT es redimensiona en pintar */ },
      render: (renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) => {
        const lit = this.relight(renderer, read.texture, scene, camera, depth, read.width, read.height);
        this.renderFx(renderer, scene, camera, depth, read.width, read.height, lit);
        this.composite(renderer, lit, write, camera, depth);
      },
    };
  }

  dispose(): void {
    for (const o of this.tagged) o.layers.mask = (o.userData.bg3fxLayers as number | undefined) ?? 1;
    this.tagged.clear();
    this.fxRT.dispose();
    this.warmFx?.dispose();
    this.warmScene?.depthTexture?.dispose();
    this.warmScene?.dispose();
    this.sceneRT?.depthTexture?.dispose();
    this.sceneRT?.dispose();
    this.litRT?.dispose();
    this.compRT?.dispose();
    for (const p of this.pyr) { p?.d.dispose(); p?.u?.dispose(); }
    this.pyr = [];
    this.relightMat.dispose();
    this.compose.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.postMat.dispose();
    this.quad.geometry.dispose();
  }
}

function isFx(o: THREE.Object3D): boolean {
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return false;
  return Array.isArray(m) ? m.some(x => x.userData.bg3fx) : !!m.userData?.bg3fx;
}

/** Materials d'un objecte i dels seus fills (per acabar-ne de preparar els programes, `FxWarmer`). */
function materialsOf(o: THREE.Object3D): THREE.Material[] {
  const out = new Set<THREE.Material>();
  o.traverse(x => {
    const m = (x as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (m) for (const y of Array.isArray(m) ? m : [m]) out.add(y);
  });
  return [...out];
}
