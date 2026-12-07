/**
 * Foto petita del que mostra la pantalla de figures (`/player?tauler=1`), per al tracker (v5.48).
 *
 * Sense polaritzador la càmera veu el mapa sencer; el tracker el treu com a «tauler buit», però
 * quan el mapa canvia (pan, zoom, un altre mapa, una rodona amagada) necessita saber què hi ha ara
 * a la pantalla per refer-lo (`ScreenModel` a `screenModel.ts`). Aquesta foto es fa redibuixant les
 * capes visibles (`<img>`, `<video>`, `<canvas>`) en ordre de document, a la seva posició, més la
 * cortina negra de les transicions. Els efectes de CSS (Fòsfor) no hi surten: el tracker se'n surt
 * igualment perquè el fons continua aprenent a poc a poc.
 */

export const SNAP_W = 320;

/** Dibuixa les capes de `root` a `ctx` (mida `W×H`, que representa tota la finestra). */
export function drawScreen(root: HTMLElement, ctx: CanvasRenderingContext2D, W: number, H: number, curtain: HTMLElement | null) {
  const sx = W / window.innerWidth, sy = H / window.innerHeight;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const els = root.querySelectorAll<HTMLElement>('img, video, canvas');
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    let alpha = Number(cs.opacity);
    for (let a = el.parentElement; a && a !== root && alpha > 0; a = a.parentElement) alpha *= Number(getComputedStyle(a).opacity);
    if (!(alpha > 0.02)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > window.innerWidth || r.top > window.innerHeight) continue;
    try {
      if (el instanceof HTMLVideoElement && el.readyState < 2) continue;
      if (el instanceof HTMLImageElement && (!el.complete || !el.naturalWidth)) continue;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(el as CanvasImageSource, r.left * sx, r.top * sy, r.width * sx, r.height * sy);
    } catch { /* una capa que no es pot dibuixar (encara carregant): es deixa */ }
  }
  ctx.globalAlpha = 1;
  if (curtain) {
    const o = Number(getComputedStyle(curtain).opacity);
    if (o > 0.02) { ctx.globalAlpha = o; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  }
}

/** Diferència mitjana (0..255) entre dues fotos de la mateixa mida (mostrejant 1 de cada 3 píxels). */
export function snapDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  if (a.length !== b.length) return 255;
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 12) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; }
  return n ? s / n : 0;
}
