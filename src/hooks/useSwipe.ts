'use client';
/**
 * Gest de lliscar amb el dit (v6.03) per amagar i tornar a obrir panells al mòbil. Retorna els
 * gestors de pointer per posar a la nansa (o a tot el panell) i el desplaçament en directe
 * (`drag`, en px sobre l'eix), perquè el panell segueixi el dit mentre llisca.
 *
 * ```tsx
 * const sw = useSwipe('y', { onEnd: (d, v) => { if (d > 50 || v > 0.5) collapse(); } });
 * <div {...sw.handlers} style={{ transform: `translateY(${Math.max(0, sw.drag)}px)`, touchAction: 'none' }} />
 * ```
 *
 * - `onEnd(delta, velocity)`: delta en px (positiu = avall/dreta) i velocitat en px/ms.
 * - `onTap()`: el dit no s'ha mogut (menys de `TAP_PX`): p. ex. tocar la nansa per obrir.
 * - Només el dit i el llapis; amb el ratolí no fa res (a l'escriptori no hi ha gestos).
 * - L'element ha de portar `touch-action: none` (o `pan-x` si l'eix és `y` i hi ha scroll horitzontal).
 */
import { useEffect, useRef, useState } from 'react';

export const TAP_PX = 8;

export function useSwipe(axis: 'x' | 'y', opts: { onEnd?: (delta: number, velocity: number) => void; onTap?: () => void; mouse?: boolean }) {
  const st = useRef<{ id: number; start: number; prev: number; prevT: number; last: number; lastT: number; moved: boolean } | null>(null);
  const [drag, setDrag] = useState(0);
  const optsRef = useRef(opts);
  useEffect(() => { optsRef.current = opts; });
  const pos = (e: React.PointerEvent) => (axis === 'y' ? e.clientY : e.clientX);

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && !optsRef.current.mouse) return;
      st.current = { id: e.pointerId, start: pos(e), prev: pos(e), prevT: e.timeStamp, last: pos(e), lastT: e.timeStamp, moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = st.current;
      if (!s || s.id !== e.pointerId) return;
      const p = pos(e);
      // La captura només quan ja és un gest: si es capturés al tocar, el clic d'un botó de dins
      // (pestanyes d'una capçalera que fa de nansa) aniria a parar al contenidor.
      if (!s.moved && Math.abs(p - s.start) > TAP_PX) { s.moved = true; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); }
      s.prev = s.last; s.prevT = s.lastT; s.last = p; s.lastT = e.timeStamp;
      if (s.moved) setDrag(p - s.start);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = st.current;
      if (!s || s.id !== e.pointerId) return;
      st.current = null;
      setDrag(0);
      const delta = pos(e) - s.start;
      if (!s.moved) { optsRef.current.onTap?.(); return; }
      // Velocitat dels últims mil·lisegons (un cop sec i curt també compta).
      const velocity = (pos(e) - s.prev) / Math.max(1, e.timeStamp - s.prevT);
      optsRef.current.onEnd?.(delta, velocity);
    },
    onPointerCancel: () => { st.current = null; setDrag(0); },
  };
  return { handlers, drag, dragging: drag !== 0 };
}

/**
 * Lliscar per tancar (v6.03): el panell segueix el dit cap a `dir` (només cap allà) i, si passa
 * de `threshold` px o el gest és ràpid, crida `onDismiss`. Retorna els gestors per a la nansa (o
 * per a tot el panell, si no té scroll) i l'estil amb el desplaçament en directe.
 *
 * ```tsx
 * const sd = useSwipeDismiss('down', onClose);
 * <div style={{ ...panell, ...sd.style }}>
 *   <div {...sd.handlers} style={{ touchAction: 'none' }}>nansa / capçalera</div>
 * </div>
 * ```
 * Fulls inferiors: `'down'`; menús que baixen de la barra de dalt: `'up'`; calaix esquerre: `'left'`.
 */
export function useSwipeDismiss(dir: 'up' | 'down' | 'left' | 'right', onDismiss: () => void, opts: { threshold?: number; enabled?: boolean } = {}) {
  const { threshold = 60, enabled = true } = opts;
  const axis = dir === 'up' || dir === 'down' ? 'y' : 'x';
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;
  const sw = useSwipe(axis, {
    onEnd: (d, v) => { if (enabled && (d * sign > threshold || (d * sign > 20 && v * sign > 0.5))) onDismiss(); },
  });
  const off = enabled ? Math.max(0, sw.drag * sign) * sign : 0;
  const style: React.CSSProperties = off
    ? { transform: axis === 'y' ? `translateY(${off}px)` : `translateX(${off}px)`, transition: 'none' }
    : {};
  return { handlers: enabled ? sw.handlers : {}, style, dragging: sw.dragging };
}
