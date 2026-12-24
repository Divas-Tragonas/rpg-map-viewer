/**
 * Contracte dels materials d'efecte de BG3 a l'app (v6.95, docs/3d-bg3-lsfx.md §7).
 *
 * Cada material font del joc (`VFX_<Tipus>_<Mescla>_…_01.lsf`) és una «família». Una família és un
 * mòdul de `src/lib/three/bg3fx/materials/` que registra amb `registerFamily` una funció que, a partir dels
 * paràmetres del material concret, torna el shader de fragments (i, si cal, el de vèrtexs) traduït del shader
 * compilat del joc (`*_ST(I)_FOR_DX11.bshd`, desassemblat amb `tools/divas3d/vfx_shader.py`).
 *
 * El renderitzador (bg3fx/player.ts) posa la geometria i els atributs; la família només decideix el color i l'opacitat
 * (i, per a les malles amb WPO/VAT, la posició).
 *
 * ── Entrades que dona el renderitzador (GLSL, ShaderMaterial de three.js, WebGL2) ──
 * Varyings disponibles al fragment shader (declarar-los igual):
 *   varying vec2  vUv;        // UV 0 (quadre de la partícula: 0..1; malla: UV0 del GLB)
 *   varying vec2  vUv1;       // UV 1 de la malla (si no en té, = vUv)
 *   varying vec4  vColor;     // color de la partícula/component × color de vèrtex de la malla, LINEAL; rgb pot ser > 1
 *                             // (Brightness/HDR); a = alfa de la partícula × alfa de vèrtex
 *   varying float vFrame;     // fotograma del flipbook (amb decimals: la part fraccionària és la barreja)
 *   varying float vLife;      // 0..1 vida de la partícula (malla/billboard: vida del component)
 *   varying vec4  vDyn;       // «Dynamic Parameters» del component (x,y,z,w), 0 si no n'hi ha
 *   varying vec3  vWorldPos;
 *   varying vec3  vNormal;    // normal de món (quadre: cap a la càmera)
 *   varying vec3  vViewDir;   // de la superfície cap a la càmera, normalitzat
 *   varying float vRandom;    // 0..1 aleatori fix per partícula
 * Uniforms comuns (ja declarats pel renderitzador al prefix; NO tornar-los a declarar):
 *   uniform float uTime;      // segons des de l'inici de l'efecte (el temps «global» dels shaders del joc)
 *   uniform float uCompTime;  // segons des de l'inici del component
 *   uniform vec2  uFlipbook;  // columnes, files del flipbook (del component; si no, del material)
 *   // escena sota l'efecte (només dins la passada HDR):
 *   float fxSceneGap();       // m entre el fragment i l'escena del darrere (t30 del joc); −1 si no se sap
 *   vec3  fxSceneAt(vec2 o);  // color de l'escena a la UV de pantalla + o (t29 del joc), si uFxHasScene > 0,5
 * Paràmetres del material: cada ScalarParameter → `uniform float u_<ParameterName>`; Vector2/3/4 → `vec2/3/4
 * u_<ParameterName>`; Texture2DParameter → `uniform sampler2D t_<ParameterName>` (ParameterName buit → `t_<n>` amb
 * n = registre tN del shader del joc). Els noms amb caràcters no vàlids es passen a `_`. Els valors són els del
 * material de l'efecte o, si `Enabled = false`, els per defecte del material font (com fa el joc).
 * Les textures arriben tal com les dona el joc descomprimides (BC4: el valor és al canal R; BC5: R i G; BC7/BC1:
 * RGBA). Rampes (GradientMap, BC6H) com a textura flotant lineal.
 *
 *   // material il·luminat (materials/light.ts FX_PBR_GLSL): amb una crida a fxPbr ja s'hi afegeix sol
 *   vec3  fxPbr(vec3 base, float metall, float rugositat, float reflectance, float oclusio, vec3 N);
 *
 * ── Sortida ──
 * El fragment shader escriu `gl_FragColor` = (color LINEAL, alfa). El renderitzador fa la mescla segons `blend`.
 * No fer boira. La llum de l'escena, només amb fxPbr (materials il·luminats del joc).
 */
import type * as THREE from 'three';

export type FxKind = 'particle' | 'billboard' | 'model' | 'decal' | 'overlay' | 'ribbon';

export interface FxMatInput {
  /** nom del material font sense `.lsf` (p. ex. `VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01`) */
  family: string;
  kind: FxKind;
  scalars: Record<string, number>;
  vectors: Record<string, number[]>;
  /** clau = ParameterName (o `t<n>` si és buit) */
  textures: Record<string, THREE.Texture | null>;
}

export interface FxMatSpec {
  fragmentShader: string;
  /** opcional: cos del vertex shader per a malles amb WPO/VAT; ha de definir `vec3 fxPosition(vec3 p)` (espai d'objecte) */
  vertexChunk?: string;
  /** mescla del joc: 'alpha' (AlphaBlend, no premultiplicada), 'add' (Additive), 'premul', 'alphatest' */
  blend: 'alpha' | 'add' | 'premul' | 'alphatest';
  twoSided: boolean;
  depthWrite: boolean;
  /** sense partícules toves (p. ex. superfícies: al joc són decals diferits projectats sobre la profunditat) */
  noSoft?: boolean;
  /**
   * refracció: pinta el color de l'escena desplaçat (`fxSceneAt`), opac. Es pinta abans que els altres efectes: la còpia de
   * l'escena no els inclou, i si anés després els esborraria (BlendStateID 7, IsRefracting al joc)
   */
  refracts?: boolean;
  /**
   * es pinta amb l'escena, no a la passada d'efectes: els materials del GBuffer del joc (superfícies, decals diferits i malles
   * AlphaTest il·luminats). Així reben les llums i l'enfosquiment dels altres efectes com el terra, el fum s'hi esvaeix a
   * tocar i la refracció els veu [V: al joc són a la passada diferida]
   */
  scene?: boolean;
  /** uniforms extra que la família vulgui afegir (a part dels u_/t_ de paràmetres) */
  uniforms?: Record<string, THREE.IUniform>;
  /** text curt: d'on surt (fitxer .bshd, [V]/[I]) */
  font: string;
}

export type FxFamily = (inp: FxMatInput) => FxMatSpec;

const families = new Map<string, FxFamily>();
const prefixes: [string, FxFamily][] = [];

/** Registra una família per nom exacte del material font, o per prefix si `name` acaba en `*`. */
export function registerFamily(name: string, f: FxFamily): void {
  if (name.endsWith('*')) prefixes.push([name.slice(0, -1), f]);
  else families.set(name, f);
}

export function familyFor(name: string): FxFamily | null {
  const f = families.get(name);
  if (f) return f;
  let best: [string, FxFamily] | null = null;
  for (const p of prefixes) if (name.startsWith(p[0]) && (!best || p[0].length > best[0].length)) best = p;
  return best ? best[1] : null;
}

export function registeredFamilies(): string[] {
  return [...families.keys(), ...prefixes.map(p => p[0] + '*')];
}
