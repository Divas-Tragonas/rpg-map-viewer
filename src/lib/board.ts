import type { BoardView, CamRect } from '@/types';

/**
 * Mode tauler: les figuretes físiques són damunt d'un monitor horitzontal. Perquè hi caben
 * (bases d'una polzada) i perquè no es desquadrin quan el DM fa pan o zoom, la pantalla del
 * tauler (`/player?tauler=1`) mostra el mapa a escala fixa: **1 casella = 1 polzada física**,
 * centrada on diu el DM (`BoardView.cx/cy`). Ho fan servir la pantalla del tauler, el tracker
 * (`/tracker`, per passar de pantalla a mapa) i el DM (per pintar el rectangle del tauler).
 */

export const CM_PER_INCH = 2.54;

/**
 * Moviment d'una figureta que el DM ha rebutjat (no era el seu torn, paret, peus…). La
 * figureta física ja és allà i no es pot fer rebotar: el DM veu una silueta i tria
 * «Acceptar» (el token hi va igualment) o «Ignorar» (el jugador torna la figureta).
 */
export interface PhysPending { x: number; y: number; reason: string; t: number }

/**
 * Rectangle de mapa que mostra una pantalla de tauler de W×H px CSS. `null` si el mode està
 * apagat o no es pot calcular (sense graella o sense amplada física): llavors mana `cam`.
 */
export function boardCam(b: BoardView | null | undefined, W: number, H: number, gs: number): CamRect | null {
  if (!b?.on || !(b.widthCm > 0) || !(gs > 0) || !(W > 0) || !(H > 0)) return null;
  const cellPx = (W / b.widthCm) * CM_PER_INCH; // px de pantalla per polzada
  const sc = cellPx / gs;                        // px de pantalla per unitat de mapa
  return { cx: b.cx, cy: b.cy, w: W / sc, h: H / sc };
}

/** Caselles senceres que hi caben (per informar el DM). */
export function boardCells(b: BoardView, W: number, H: number): { cols: number; rows: number } {
  const inchW = b.widthCm / CM_PER_INCH;
  return { cols: Math.floor(inchW), rows: Math.floor(inchW * (H / Math.max(W, 1))) };
}

/** Pàgina amb `?tauler=1`: és la pantalla de jugador del tauler. */
export function isTableScreenUrl(search: string): boolean {
  const v = new URLSearchParams(search).get('tauler');
  return v === '1' || v === 'true' || v === 'si' || v === 'sí';
}

// ── Seguir el grup (v5.56) ────────────────────────────────────────────────────

/** Un token per al seguiment: centre i radi, en coordenades de mapa. */
export interface BoardBody { x: number; y: number; r: number }

/**
 * Quantes caselles com a mínim ha de lliscar el tauler en mode «vora». Lliscar-lo és car (totes les
 * figuretes s'han de moure), així que es fa poques vegades i a pàgines grans, mai a petits tocs.
 */
export const FOLLOW_MIN_CELLS = 3;

/** Algun token té el centre fora del rectangle del tauler (no s'hi pot posar cap figureta). */
export function bodiesOutside(cur: CamRect, bodies: BoardBody[]): boolean {
  const x0 = cur.cx - cur.w / 2, x1 = cur.cx + cur.w / 2, y0 = cur.cy - cur.h / 2, y1 = cur.cy + cur.h / 2;
  return bodies.some(b => b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1);
}

/**
 * Centre nou d'un eix. `fit`: el grup al mig. `edge`: només si algú és a la casella de la vora, i
 * llavors el grup queda a la banda d'on ve amb tot l'espai possible endavant (com passar pàgina):
 * així el següent lliscament triga.
 */
function followAxis(c: number, ext: number, bodies: BoardBody[], key: 'x' | 'y', gs: number,
  mapExt: number | null, mode: 'edge' | 'fit'): number {
  let cmin = Infinity, cmax = -Infinity, lo = Infinity, hi = -Infinity;
  for (const b of bodies) {
    const v = b[key];
    cmin = Math.min(cmin, v); cmax = Math.max(cmax, v);
    lo = Math.min(lo, v - b.r); hi = Math.max(hi, v + b.r);
  }
  const a = c - ext / 2, z = c + ext / 2;
  const nearLo = cmin < a + gs, nearHi = cmax > z - gs;
  const span = hi - lo;
  let t = c;
  if (mode === 'fit' || (nearLo && nearHi) || ((nearLo || nearHi) && span > ext - 3 * gs)) {
    if (mode === 'fit' || nearLo || nearHi) t = (lo + hi) / 2;
  } else if (nearHi) {
    // Van cap a la vora alta: el grup a la banda baixa, amb una mica de marge darrere.
    const behind = Math.max(gs, Math.min(0.2 * ext, ext - span - 2 * gs));
    t = lo - behind + ext / 2;
  } else if (nearLo) {
    const behind = Math.max(gs, Math.min(0.2 * ext, ext - span - 2 * gs));
    t = hi + behind - ext / 2;
  }
  // Sense ensenyar res de fora del mapa (si el mapa és més petit que el tauler, centrat).
  if (mapExt != null && mapExt > 0) t = mapExt >= ext ? Math.min(Math.max(t, ext / 2), mapExt - ext / 2) : mapExt / 2;
  // Caselles senceres: la graella no es mou de lloc al monitor i cada figureta es desplaça un
  // nombre exacte de caselles.
  return Math.round((t - c) / gs) * gs;
}

/**
 * On ha d'anar el centre del tauler perquè el grup hi càpiga (`null` = no cal moure'l).
 * - `edge` (fora de combat, automàtic): només quan algú arriba a la casella de la vora i el mapa
 *   continua, i com a mínim `FOLLOW_MIN_CELLS` caselles (si algú ja és fora del tauler, sempre).
 * - `fit` (a mà, inici de combat, algú fora del tauler): el grup centrat.
 */
export function followCenter(cur: CamRect, bodies: BoardBody[], gs: number,
  map: { w: number; h: number } | null, mode: 'edge' | 'fit'): { cx: number; cy: number } | null {
  if (!bodies.length || !(gs > 0) || !(cur.w > 0) || !(cur.h > 0)) return null;
  const dx = followAxis(cur.cx, cur.w, bodies, 'x', gs, map?.w ?? null, mode);
  const dy = followAxis(cur.cy, cur.h, bodies, 'y', gs, map?.h ?? null, mode);
  if (dx === 0 && dy === 0) return null;
  if (mode === 'edge' && !bodiesOutside(cur, bodies) && Math.max(Math.abs(dx), Math.abs(dy)) < FOLLOW_MIN_CELLS * gs) return null;
  return { cx: cur.cx + dx, cy: cur.cy + dy };
}
