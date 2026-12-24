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
