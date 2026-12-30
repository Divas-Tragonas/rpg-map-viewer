/**
 * Lectura de les textures en coordenades polars (raigs, anells, ones i decals del BG3).
 *
 * L'angle salta d'1 a 0 en un costat del dibuix i allà la derivada automàtica és enorme: hi sortiria una ratlla amb el
 * nivell més petit de la textura. El joc ho evita llegint sempre el nivell 0 (`sample_l … l(0)`), i el seu suavitzat
 * temporal (TAA) esborra els puntets que en surten. L'app no té TAA: amb el nivell 0, l'anell de terra de Dread (mosaic
 * de 32×64) sortia ple de puntets. Aquí es treu el salt de la derivada i es llegeix el nivell que toca.
 */
export const FX_SEAM_GLSL = /* glsl */ `
// b = coordenades abans del mosaic (l'angle, de 0 a 1), til = mosaic, off = desplaçament
void fxSeamD(vec2 b, out vec2 dx, out vec2 dy) { dx = dFdx(b); dy = dFdy(b); dx -= round(dx); dy -= round(dy); }
vec4 fxSeam(sampler2D t, vec2 b, vec2 til, vec2 off) {
  vec2 dx, dy;
  fxSeamD(b, dx, dy);
  return textureGrad(t, b * til + fract(off), dx * til, dy * til);
}
// el mateix a les famílies que escriuen les UV com el joc (V cap avall)
vec4 fxSeamDX(sampler2D t, vec2 b, vec2 til, vec2 off) {
  vec2 dx, dy;
  fxSeamD(b, dx, dy);
  vec2 g = b * til + fract(off), s = vec2(til.x, -til.y);
  return textureGrad(t, vec2(g.x, 1.0 - g.y), dx * s, dy * s);
}
`;

/**
 * UV del joc (DirectX, v = 0 a dalt) a les famílies de malla. `fxMesh` deixa la V de cara amunt (1 − v del joc) i
 * les textures es carreguen amb flipY: una mostra quieta amb `vUv` surt bé, però tot el que el shader CALCULA amb la v
 * (màscares que corren, desplaçaments, degradats verticals, centres polars, cel·les d'un flipbook) sortiria cap per avall.
 * Per això els cossos treballen amb `fxDX(vUv)` i tota mostra d'una textura passa per `fxS`, igual que `particules.ts`.
 * Les textures VAT (`.f16`) no es giren mai en carregar-les: es llegeixen amb la UV del joc, sense `fxS`.
 */
export const FX_DX_GLSL = /* glsl */ `
vec2 fxDX(vec2 uv) { return vec2(uv.x, 1.0 - uv.y); }                       // UV de three ↔ UV del joc
vec4 fxS(sampler2D t, vec2 g) { return texture2D(t, vec2(g.x, 1.0 - g.y)); }
vec4 fxSL(sampler2D t, vec2 g, float lod) { return textureLod(t, vec2(g.x, 1.0 - g.y), lod); }
// textura VAT (sense girar i amb la vora tallada): el joc la llegeix en mode repetició
vec4 fxSV(sampler2D t, vec2 g) { return textureLod(t, fract(g), 0.0); }
`;
