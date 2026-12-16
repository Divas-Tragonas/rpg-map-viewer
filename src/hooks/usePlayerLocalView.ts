'use client';
import { useCallback, useRef } from 'react';
import type { RefObject } from 'react';
import type { CamRect } from '@/types';
import { wake } from '@/lib/render/wake';

/** Moviment (px) a partir del qual un dit sobre el mapa és un desplaçament i no un toc. */
const PAN_SLOP = 8;
/** Com més a prop es pot acostar: la vuitena part del mapa sencer. */
const MAX_ZOOM_IN = 8;
/** Quantes caselles es pot desplaçar com a molt el jugador respecte del DM, per cada banda. */
export const LOCAL_PAN_TILES = 2;

/**
 * Vista pròpia de la pantalla de jugador: un DESPLAÇAMENT respecte de l'enquadrament del DM
 * (no un rectangle absolut), perquè la pantalla el continuï seguint. `dx`/`dy` en unitats de
 * mapa (com a molt `LOCAL_PAN_TILES` caselles), `z` = quant més a prop que el DM (≥ 1: mai més
 * lluny, veuria més mapa) i la mida del mapa on es va fer.
 */
export interface LocalOffset { dx: number; dy: number; z: number; mw: number; mh: number }

/** Enquadrament que es veu amb el desplaçament propi sobre el del DM. */
export function offsetCam(dm: CamRect, o: LocalOffset): CamRect {
  return { cx: dm.cx + o.dx, cy: dm.cy + o.dy, w: dm.w / o.z, h: dm.h / o.z };
}

/** Punt del dit dins del canvas. */
const rel = (e: React.PointerEvent<HTMLCanvasElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

/** El que cal saber per començar el gest: la finestra, el mapa, la càmera del DM i la casella. */
export interface ViewNow { W: number; H: number; mw: number; mh: number; dm: CamRect; tile: number }

/**
 * Vista pròpia de la pantalla de jugador al mòbil (v5.97; acotada a la v6.22): **pessigar** acosta
 * i **arrossegar un dit** pel mapa (fora dels tokens) el mou, però **com a molt dues caselles per
 * banda** i mai més lluny que el DM, perquè els jugadors no es facin spoilers. És un desplaçament
 * sobre la càmera del DM: quan el DM la mou, la pantalla la segueix (el LERP de sempre) i es
 * queda desplaçada igual. No hi ha «Seguir el DM»: no es perd mai.
 *
 * Només amb el dit (`pointerType === 'touch'`): a la TV del PC la roda o un clic no han de moure
 * res. El drag dels tokens té prioritat: si `usePlayerTokenDrag` s'ha quedat el dit (token o
 * pulsació llarga sobre un munt), aquest gest no el compta, fins que hi arriba un segon dit.
 */
export function usePlayerLocalView(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  /** Pantalla de figures, incrustada a la wiki o sense mapa: res de vista pròpia. */
  enabled: () => boolean,
  viewNow: () => ViewNow | null,
  /** El dit és del drag dels tokens (token o pulsació llarga sobre un munt). */
  tokenOwns: (pointerId: number) => boolean,
  /** Atura el drag del token (el segon dit converteix el gest en un pessic). */
  cancelToken: () => void,
) {
  const localRef = useRef<LocalOffset | null>(null);
  /** Hi ha un gest en marxa: la pantalla segueix el dit sense LERP. */
  const gestureRef = useRef(false);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  /** Tots els dits que toquen el mapa, siguin o no del gest (per adoptar-los en un pessic). */
  const seen = useRef(new Map<number, { x: number; y: number }>());
  // Inici del gest: desplaçament i punts de llavors (es refà en posar o treure un dit).
  const base = useRef<{ dx: number; dy: number; z: number; mid: { x: number; y: number }; dist: number; moved: boolean } | null>(null);

  const restart = useCallback(() => {
    const v = viewNow();
    const list = [...pts.current.values()];
    if (!v || list.length === 0) { base.current = null; return; }
    const o = localRef.current;
    const same = o && o.mw === v.mw && o.mh === v.mh;
    const mid = list.length >= 2 ? { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 } : list[0];
    const dist = list.length >= 2 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) : 0;
    base.current = { dx: same ? o.dx : 0, dy: same ? o.dy : 0, z: same ? o.z : 1, mid, dist, moved: base.current?.moved ?? false };
  }, [viewNow]);

  /**
   * Es crida dues vegades: abans del drag dels tokens (`first`: un segon dit durant un gest és
   * del gest, no ha d'agafar cap token) i després (un dit que el drag no s'ha quedat). Torna
   * `true` si el dit és del gest.
   */
  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>, first: boolean): boolean => {
    if (e.pointerType !== 'touch') return false;
    if (first) seen.current.set(e.pointerId, rel(e));
    if (!enabled()) return false;
    const c = canvasRef.current;
    if (!c) return false;
    // Segon dit amb el primer sobre un token: és un pessic. El token es queda on era.
    if (first && pts.current.size === 0 && seen.current.size >= 2) {
      cancelToken();
      for (const [id, p] of seen.current) {
        if (pts.current.size >= 2) break;
        try { c.setPointerCapture(id); } catch { /* no crític */ }
        pts.current.set(id, p);
      }
      restart();
      return true;
    }
    if (first && pts.current.size === 0) return false;
    if (!first && tokenOwns(e.pointerId)) return false;
    if (pts.current.size >= 2) return first;
    try { c.setPointerCapture(e.pointerId); } catch { /* no crític */ }
    pts.current.set(e.pointerId, rel(e));
    restart();
    return true;
  }, [enabled, restart, cancelToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (seen.current.has(e.pointerId)) seen.current.set(e.pointerId, rel(e));
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, rel(e));
    const b = base.current;
    if (!b) return;
    const v = viewNow();
    if (!v) return;
    const list = [...pts.current.values()];
    const mid = list.length >= 2 ? { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 } : list[0];
    if (!b.moved) {
      const far = Math.hypot(mid.x - b.mid.x, mid.y - b.mid.y) > PAN_SLOP;
      const pinch = list.length >= 2 && Math.abs(Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) - b.dist) > PAN_SLOP;
      if (!far && !pinch) return;
      b.moved = true;
    }
    const { W, H, mw, mh, dm } = v;
    // Zoom (amb dos dits): mai més lluny que el DM (z ≥ 1) ni més a prop que el ×8 del mapa sencer.
    const fitW = Math.max(mw, (mh * W) / H);
    const zMax = Math.max(1, (dm.w * MAX_ZOOM_IN) / fitW);
    const ratio = list.length >= 2 && b.dist > 0 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) / b.dist : 1;
    const z = Math.min(zMax, Math.max(1, b.z * ratio));
    // Escala (px de pantalla per unitat de mapa) a l'inici i ara, amb la regla contain de `camToView`.
    const sc0 = Math.min(W / (dm.w / b.z), H / (dm.h / b.z));
    const sc1 = sc0 * (z / b.z);
    // Punt de mapa que hi havia sota el dit en començar, ara sota el dit d'ara.
    const mx = dm.cx + b.dx + (b.mid.x - W / 2) / sc0, my = dm.cy + b.dy + (b.mid.y - H / 2) / sc0;
    const lim = LOCAL_PAN_TILES * (v.tile > 0 ? v.tile : 70);
    const clamp = (n: number) => Math.min(lim, Math.max(-lim, n));
    // El mapa s'atura al límit: com a molt dues caselles respecte del centre del DM.
    const dx = clamp(mx - (mid.x - W / 2) / sc1 - dm.cx);
    const dy = clamp(my - (mid.y - H / 2) / sc1 - dm.cy);
    localRef.current = { dx, dy, z, mw, mh };
    gestureRef.current = true;
    wake();
  }, [viewNow]);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    seen.current.delete(e.pointerId);
    if (!pts.current.delete(e.pointerId)) return;
    if (pts.current.size === 0) { base.current = null; gestureRef.current = false; wake(); return; }
    // Queda un dit: continua el desplaçament des d'on és ara.
    restart();
  }, [restart]);

  /** Treu el desplaçament (el DM ha canviat de mapa). */
  const reset = useCallback(() => {
    localRef.current = null;
    gestureRef.current = false;
  }, []);

  return { localRef, gestureRef, reset, onPointerDown, onPointerMove, onPointerUp };
}
