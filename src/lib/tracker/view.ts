/**
 * Peces de `TrackerView` sense estat (v5.64): ajustos desats, constants dels llindars, imatges de
 * depuració i geometria del tauler. Veure «Figuretes físiques amb càmera» a `docs/tokens-i-combat.md`.
 */

import { type TrackerWorld } from '@/hooks/useTrackerSync';
import { boardCam } from '@/lib/board';
import type { CamRect, Point } from '@/types';
import { C } from '@/constants';
import { type BlobState, type ColorSlot, DEFAULT_SLOTS } from '@/lib/tracker/detect';
import type { Blob } from '@/lib/tracker/detect';
import type { TurnState } from '@/types';

export const STORE_KEY = 'rpg_tracker_v1';
export type ViewMode = 'camera' | 'mix' | 'mask';

export interface Settings {
  slots: ColorSlot[];
  procW: number;
  minArea: number;
  view: ViewMode;
  deviceId: string;
  res: 720 | 1080;
  /** Cantonades de la imatge del monitor al vídeo (normalitzades 0..1), en l'ordre de `CORNER_NAMES`. */
  corners: Point[] | null;
  /** Mida (px CSS) de la pantalla de jugador del tauler, triada de les que envien `VIEWPORT`. 0 = cap. */
  screenW: number;
  screenH: number;
  /** Amagar la rodona de la pantalla de figures mentre la seva figureta es mou de debò. */
  hideOnMove: boolean;
  /** Ajustar sols els llindars de cada color als canvis de llum (`baseStats`). */
  adaptLight: boolean;
  /**
   * Orientació del calibratge (0..7): quina de les 4 cantonades clicades és la de dalt a l'esquerra
   * i si la imatge va en mirall (`orientCorners`). Es canvia amb un clic fins que quadra.
   */
  orient: number;
  /** Fer servir el tauler buit capturat (`Background`) per ignorar el que ja hi era. */
  useBg: boolean;
  /**
   * Mida d'una base (v5.50): àrea / (amplada del tauler en px)², independent de la resolució de
   * procés. 0 = encara no se sap. Es pren en clicar una base, en «Detectar els colors» i s'aprèn
   * de les figuretes quietes. Una taca de menys de mitja base no pot ser una figureta nova.
   */
  baseFrac: number;
  /** Exposició i balanç de blancs fixos (v5.50); `null` = automàtics. Temps en unitats de la càmera. */
  expoFix: { time: number; temp: number | null } | null;
  /**
   * Com es troben les figuretes (v5.51): `color` = cada slot pel seu color; `shape` = qualsevol
   * taca nova de mida de base (fitxes de paper, colors apagats), i de qui és per on es posa,
   * per continuïtat i pel torn (`lib/tracker/shape.ts`).
   */
  detectMode: 'color' | 'shape';
}

export const DEFAULTS: Settings = {
  slots: DEFAULT_SLOTS, procW: 480, minArea: 40, view: 'camera', deviceId: '', res: 1080,
  corners: null, screenW: 0, screenH: 0, hideOnMove: true, adaptLight: true, orient: 0, useBg: true,
  baseFrac: 0, expoFix: null, detectMode: 'color',
};

/** Una taca de figureta ha de fer almenys aquesta fracció d'una base (la resta poden ser trossos de mapa). */
export const ANCHOR_FRAC = 0.45;
/**
 * Mida màxima creïble d'una base (fracció de l'amplada del tauler al quadrat): una de 12 % d'ample.
 * Una base de 25 mm en un monitor de 24" en fa un 5 %. Més grossa és un tros de mapa.
 */
export const MAX_BASE_FRAC = Math.PI * 0.06 * 0.06;
/** Brillantor (percentil 95 del canal més alt, dins del tauler; v5.54) que busca l'exposició fixa. */
export const EXPO_TARGET = 205;

export function parseSettings(raw: string): Settings {
  try {
    if (!raw) return DEFAULTS;
    const s = JSON.parse(raw) as Partial<Settings>;
    const baseFrac = typeof s.baseFrac === 'number' && s.baseFrac > 0 && s.baseFrac <= MAX_BASE_FRAC ? s.baseFrac : 0;
    return { ...DEFAULTS, ...s, baseFrac, slots: Array.isArray(s.slots) && s.slots.length ? s.slots : DEFAULTS.slots };
  } catch { return DEFAULTS; }
}

export interface Status {
  state: BlobState; area: number; extra: number; cx: number; cy: number;
  /** Hi ha una mà a sobre (activitat al voltant). */
  hand: boolean;
  /** El color de la base també surt al mapa (moltes taques de més): cal un altre color (v5.59). */
  clash?: boolean;
  /** Detecció mixta: ja se'n coneix l'aspecte (per distingir-la de les altres). */
  look: boolean;
  /** Es veu aquest fotograma (una figureta «quieta» pot no veure's uns instants). */
  seen: boolean;
  /** És quieta a sobre de la rodona del seu token (v5.57, per als passos). */
  onToken: boolean;
}

export type StepId = 'conn' | 'cam' | 'board' | 'figs' | 'play';
export const STEPS: [StepId, string][] = [['conn', 'Connexió'], ['cam', 'Càmera'], ['board', 'Tauler'], ['figs', 'Figuretes'], ['play', 'Jugar']];
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const r3 = (v: number | undefined) => (v === undefined ? null : Math.round(v * 1000) / 1000);
/** Mida màxima de la imatge per al calibratge automàtic (més que la de procés: cantonades més fines). */
export const CALIB_W = 960;

/** Màscara de la vista «Màscara»: cada figureta del seu color, el primer pla sense color en gris. */
export function maskImage(pw: number, ph: number, labels: Uint8Array, fg: Uint8Array | null, slots: ColorSlot[], opaque: boolean): ImageData {
  const out = new ImageData(pw, ph);
  const rgb = slots.map(sl => [1, 3, 5].map(i => parseInt(sl.swatch.slice(i, i + 2), 16)));
  for (let p = 0, k = 0; p < labels.length; p++, k += 4) {
    const lab = labels[p];
    if (lab === 0) {
      if (fg && fg[p]) { out.data[k] = 70; out.data[k + 1] = 70; out.data[k + 2] = 70; out.data[k + 3] = 255; }
      else out.data[k + 3] = opaque ? 255 : 0;
      continue;
    }
    const c = rgb[lab - 1] ?? [255, 255, 255];
    out.data[k] = c[0]; out.data[k + 1] = c[1]; out.data[k + 2] = c[2]; out.data[k + 3] = 255;
  }
  return out;
}

export function canvasJpeg(cv: HTMLCanvasElement, q = 0.8): Promise<globalThis.Blob | null> {
  return new Promise(res => { try { cv.toBlob(b => res(b), 'image/jpeg', q); } catch { res(null); } });
}

export function pixelsJpeg(w: number, h: number, data: Uint8ClampedArray | Float32Array, channels: 3 | 4): Promise<globalThis.Blob | null> {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  const out = ctx.createImageData(w, h);
  for (let p = 0; p < w * h; p++) {
    out.data[p * 4] = data[p * channels]; out.data[p * 4 + 1] = data[p * channels + 1]; out.data[p * 4 + 2] = data[p * channels + 2]; out.data[p * 4 + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return canvasJpeg(cv, 0.85);
}
export interface SlotMsg { text: string; color: string }

/**
 * Mida de la pantalla del tauler: la triada a mà; si no, la oberta amb `?tauler=1`; si no, la
 * única que hi hagi.
 */
export function tableScreen(s: Settings, screens: { w: number; h: number; tauler: boolean }[]): { W: number; H: number } | null {
  if (s.screenW > 0 && s.screenH > 0) return { W: s.screenW, H: s.screenH };
  const t = screens.find(x => x.tauler) ?? (screens.length === 1 ? screens[0] : null);
  return t ? { W: t.w, H: t.h } : null;
}

/** Enquadrament que mostra la pantalla del tauler: el del mode tauler si està encès, si no el del DM. */
export function tableCam(w: TrackerWorld, scr: { W: number; H: number } | null): CamRect | null {
  return (scr ? boardCam(w.board, scr.W, scr.H, w.gridSize) : null) ?? w.cam;
}

/** L'enquadrament del DM ha canviat (pan o zoom) des de l'última sincronització? */
export function camMovedSince(a: CamRect | null, b: CamRect | null): boolean {
  if (!a || !b) return false;
  const tol = 0.005 * Math.max(a.w, 1);
  return Math.abs(a.cx - b.cx) > tol || Math.abs(a.cy - b.cy) > tol || Math.abs(a.w - b.w) > tol || Math.abs(a.h - b.h) > tol;
}

export const noSubscribe = () => () => {};

/** Fracció de píxels canviats al voltant d'una figureta a partir de la qual hi ha «una mà a sobre». */
export const ACTIVITY_FRAC = 0.18;

/**
 * Moviment amb prova (v5.59): un token només es mou si la seva figureta ha estat tocada (mà a sobre,
 * tapada o aixecada) en aquests últims ms. A la gravació del 8-12-2026 el token de l'Espardeny va
 * saltar 4 cops seguint trossos de terra taronja que el mapa ensenyava, sense cap mà a prop; tots els
 * moviments de debò en tenien.
 */
export const TOUCH_MS = 4000;
/** Figureta aixecada (es perd just després d'una mà): el token continua amagat fins que torna, com a molt aquests ms. */
export const LIFT_MS = 15000;
/** Un token que ja no cal amagar no torna a sortir fins al cap d'aquests ms (si no, apareixia i desapareixia en un fotograma). */
export const UNHIDE_MS = 400;
/** Una figureta de base petita pot quedar-se quieta amb el 60 % de la seva pròpia mida (mai menys de la meitat del mínim general). */
export const OWN_ANCHOR_FRAC = 0.6;
/** Taques de més del mateix color (mitjana) a partir de les quals s'avisa que el color surt al mapa. */
export const CLASH_EXTRA = 1.5;

/**
 * Les 8 orientacions possibles de les 4 cantonades clicades: 4 girs × amb o sense mirall. La de dalt
 * a l'esquerra de la imatge del monitor passa a ser la cantonada `rot`, i el mirall intercanvia
 * esquerra i dreta (càmera girada cap per avall, o cantonades clicades en un altre sentit).
 */
export function orientCorners(c: Point[], o: number): Point[] {
  const base = o >= 4 ? [c[1], c[0], c[3], c[2]] : c;
  const rot = o % 4;
  return [0, 1, 2, 3].map(i => base[(i + rot) % 4]);
}

/**
 * Cantonades en l'ordre de `CORNER_NAMES` tal com surten a la imatge (dalt a l'esquerra = la de
 * x+y més petit…), per quan les marques del calibratge automàtic no s'han vist.
 */
export function orderByImage(q: Point[]): Point[] {
  const by = (f: (p: Point) => number, max: boolean) => q.reduce((b, p) => ((max ? f(p) > f(b) : f(p) < f(b)) ? p : b), q[0]);
  const tl = by(p => p.x + p.y, false), br = by(p => p.x + p.y, true), tr = by(p => p.x - p.y, true), bl = by(p => p.x - p.y, false);
  return new Set([tl, tr, br, bl]).size === 4 ? [tl, tr, br, bl] : q;
}

/** Llindars d'un color ajustats a la llum d'ara (per sobre dels del slot, sense desar). */
export interface Adapt { hue: number; satMin: number; valMin: number }
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Diferència de to amb signe (−180..180). */
export const hueDelta = (a: number, b: number) => ((a - b + 540) % 360) - 180;

/**
 * Slots del jugador (o grup que juga junt) que té el torn. `null` fora de combat. Si el torn és
 * d'un enemic, un conjunt buit: cap fitxa nova no és de ningú.
 */
export function turnSlots(turn: TurnState | null, slots: ColorSlot[]): Set<number> | null {
  if (!turn?.active || !turn.order.length) return null;
  const cur = turn.order[turn.turnIndex];
  if (cur === undefined) return null;
  const grp = turn.together?.[String(cur)];
  const ids = new Set((grp ? turn.order.filter(o => turn.together?.[String(o)] === grp) : [cur]).map(String));
  const out = new Set<number>();
  slots.forEach((sl, i) => { if (sl.playerId != null && (ids.has(`pl_${sl.playerId}`) || ids.has(String(sl.playerId)))) out.add(i); });
  return out;
}

/** Restriccions per fixar l'exposició (temps) i, si es pot, el balanç de blancs i l'enfocament. */
export function expoConstraints(caps: Record<string, unknown>, time: number, temp: number | null): MediaTrackConstraintSet {
  const c: Record<string, string | number> = { exposureMode: 'manual', exposureTime: time };
  if ((caps.whiteBalanceMode as string[] | undefined)?.includes('manual')) {
    c.whiteBalanceMode = 'manual';
    if (temp !== null && caps.colorTemperature) c.colorTemperature = temp;
  }
  const f = caps.focusMode as string[] | undefined;
  if (f?.includes('manual')) c.focusMode = 'manual';
  return c as MediaTrackConstraintSet;
}

/**
 * Rellotge del bucle de detecció. **No és `requestAnimationFrame`**: el navegador l'atura quan la
 * finestra del tracker queda darrere de la del DM o minimitzada, i a la partida és on serà. Els
 * temporitzadors normals d'una pestanya de fons també s'alenteixen (1 per segon o menys); els d'un
 * *web worker*, no. El worker només fa tic-tac i el bucle corre al fil principal.
 */
export function startTicker(fn: () => void, fps: number): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = () => fn();
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const iv = setInterval(fn, Math.round(1000 / fps));
    return () => clearInterval(iv);
  }
}

export const STATE_LABEL: Record<BlobState, string> = { quieta: 'quieta', movent: 'es mou', perduda: 'no es veu' };
export const STATE_COLOR: Record<BlobState, string> = { quieta: C.ok, movent: C.warn, perduda: C.dim };
