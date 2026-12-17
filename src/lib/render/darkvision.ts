/**
 * Visió a les fosques (pantalla de jugador): com es veu el que només es veu en gris.
 *
 * D&D: amb visió a les fosques, la foscor es veu com a llum tènue, però sense colors, només en
 * tons de gris. Els detalls s'han de distingir (les juntes del terra, les esquerdes, els objectes),
 * o sigui que no n'hi ha prou de treure el color: la lluminositat del gris es treu de la de
 * l'original, amb una mica més de contrast local (el que fa que una pedra es distingeixi de la del
 * costat) i les ombres una mica aixecades (hi veu com en penombra, no a les fosques).
 *
 * Abans (fins a la v6.23) es pintava una capa grisa amb `saturation` al llenç de la pantalla, però el
 * mapa és una `<img>` de sota del llenç: on el llenç és transparent, `saturation` no té res a sota i
 * deixa el gris tal qual. El terra i les parets sortien d'un gris pla, sense cap detall.
 */

/** Força del contrast local (0 = cap). */
const DV_DETAIL = 0.5;
/** Radi (px de l'original) del desenfocament d'on surt el contrast local. */
const DV_RADIUS = 3;
/** Corba de les ombres (< 1 les aixeca). */
const DV_GAMMA = 0.75;
/** Un punt de fred (la visió a les fosques sol pintar-se blavosa); 0 = gris pur. */
const DV_COOL = 6;

/** Converteix els píxels RGBA (en el lloc) al gris de la visió a les fosques. L'alfa no es toca. */
export function darkvisionPixels(d: Uint8ClampedArray, w: number, h: number): void {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) L[i] = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
  const blur = boxBlur(L, w, h, DV_RADIUS);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, DV_GAMMA));
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const v = L[i] + DV_DETAIL * (L[i] - blur[i]);
    const g = lut[v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)];
    d[o] = g - DV_COOL; d[o + 1] = g; d[o + 2] = g + DV_COOL;
  }
}

/** Desenfocament de caixa separable (sumes acumulades), vores retallades. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0, cnt = 0;
    for (let x = 0; x < Math.min(r, w); x++) { s += src[row + x]; cnt++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { s += src[row + x + r]; cnt++; }
      if (x - r - 1 >= 0) { s -= src[row + x - r - 1]; cnt--; }
      tmp[row + x] = s / cnt;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, cnt = 0;
    for (let y = 0; y < Math.min(r, h); y++) { s += tmp[y * w + x]; cnt++; }
    for (let y = 0; y < h; y++) {
      if (y + r < h) { s += tmp[(y + r) * w + x]; cnt++; }
      if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; cnt--; }
      out[y * w + x] = s / cnt;
    }
  }
  return out;
}

/** Còpia en gris de visió a les fosques d'una imatge o llenç (`null` si encara no es pot llegir). */
export function darkvisionCanvas(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || w <= 0 || h <= 0) return null;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(src, 0, 0, w, h);
  let img: ImageData;
  try { img = g.getImageData(0, 0, w, h); } catch { return null; }  // imatge d'un altre origen
  darkvisionPixels(img.data, w, h);
  g.putImageData(img, 0, 0);
  return cv;
}
