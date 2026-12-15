'use client';
import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { CamRect } from '@/types';
import { wake } from '@/lib/render/wake';

/** Moviment (px) a partir del qual un dit sobre el mapa és un desplaçament i no un toc. */
const PAN_SLOP = 8;
/** Com més a prop es pot acostar: la vuitena part del mapa sencer. */
const MAX_ZOOM_IN = 8;

/** Enquadrament propi de la pantalla de jugador (rectangle de MAPA) i el mapa on es va fer. */
export interface LocalCam { cam: CamRect; mw: number; mh: number }

/** Punt del dit dins del canvas. */
const rel = (e: React.PointerEvent<HTMLCanvasElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

/** El que es veu ara a la pantalla, per començar el gest des d'aquí (mateixa regla que `viewRect`). */
export interface ViewNow { W: number; H: number; mw: number; mh: number; view: CamRect }

/**
 * Vista pròpia de la pantalla de jugador al mòbil (v5.97): **pessigar** fa zoom i **arrossegar
 * un dit** pel mapa (fora dels tokens) el mou. Mentre hi ha vista pròpia, la càmera del DM no
 * la toca; «Seguir el DM» la treu i la pantalla hi torna lliscant (el LERP de sempre).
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
  const localRef = useRef<LocalCam | null>(null);
  /** Hi ha un gest en marxa: la pantalla segueix el dit sense LERP. */
  const gestureRef = useRef(false);
  const [local, setLocal] = useState(false);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  /** Tots els dits que toquen el mapa, siguin o no del gest (per adoptar-los en un pessic). */
  const seen = useRef(new Map<number, { x: number; y: number }>());
  // Inici del gest: enquadrament i punts de llavors (es refà en posar o treure un dit).
  const base = useRef<{ cam: CamRect; W: number; H: number; mw: number; mh: number; mid: { x: number; y: number }; dist: number; moved: boolean } | null>(null);

  const restart = useCallback(() => {
    const v = viewNow();
    const list = [...pts.current.values()];
    if (!v || list.length === 0) { base.current = null; return; }
    const cam = localRef.current?.cam ?? v.view;
    const mid = list.length >= 2 ? { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 } : list[0];
    const dist = list.length >= 2 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) : 0;
    base.current = { cam: { ...cam }, W: v.W, H: v.H, mw: v.mw, mh: v.mh, mid, dist, moved: base.current?.moved ?? false };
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
    const list = [...pts.current.values()];
    const mid = list.length >= 2 ? { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 } : list[0];
    if (!b.moved) {
      const far = Math.hypot(mid.x - b.mid.x, mid.y - b.mid.y) > PAN_SLOP;
      const pinch = list.length >= 2 && Math.abs(Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) - b.dist) > PAN_SLOP;
      if (!far && !pinch) return;
      b.moved = true;
    }
    // Zoom (amb dos dits) al voltant del punt mig, i desplaçament del punt mig.
    const fitW = Math.max(b.mw, (b.mh * b.W) / b.H);       // amplada del rectangle amb el mapa sencer
    const ratio = list.length >= 2 && b.dist > 0 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) / b.dist : 1;
    const w = Math.min(fitW, Math.max(fitW / MAX_ZOOM_IN, b.cam.w / ratio));
    const h = (w * b.H) / b.W;
    const sc0 = b.W / b.cam.w, sc1 = b.W / w;
    // Punt de mapa que hi havia sota el dit en començar, ara sota el dit d'ara.
    const mx = b.cam.cx - b.cam.w / 2 + b.mid.x / sc0, my = b.cam.cy - b.cam.h / 2 + b.mid.y / sc0;
    let cx = mx - mid.x / sc1 + w / 2, cy = my - mid.y / sc1 + h / 2;
    // El centre no surt del mapa (sempre se'n veu almenys mitja pantalla).
    cx = Math.min(Math.max(cx, 0), b.mw); cy = Math.min(Math.max(cy, 0), b.mh);
    localRef.current = { cam: { cx, cy, w, h }, mw: b.mw, mh: b.mh };
    gestureRef.current = true;
    if (!local) setLocal(true);
    wake();
  }, [local]);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    seen.current.delete(e.pointerId);
    if (!pts.current.delete(e.pointerId)) return;
    if (pts.current.size === 0) { base.current = null; gestureRef.current = false; wake(); return; }
    // Queda un dit: continua el desplaçament des d'on és ara.
    restart();
  }, [restart]);

  /** Torna a la càmera del DM. */
  const follow = useCallback(() => {
    localRef.current = null;
    gestureRef.current = false;
    setLocal(false);
    wake();
  }, []);

  return { localRef, gestureRef, local, follow, onPointerDown, onPointerMove, onPointerUp };
}
