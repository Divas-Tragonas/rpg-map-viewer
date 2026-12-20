'use client';
import { useEffect } from 'react';
import type { DMRefs } from './useDMRefs';
import { getTokenPos } from './useMouseHandlers';
import { drawing3D, rotate3DEnd, rotate3DMove, rotate3DStart, view3d, effectiveCam } from '@/lib/three/bridge';
import { dollyFactor, dollyView, frameView, panDelta3D, type View2D, type ViewBox } from '@/lib/three/coords';

/**
 * Navegació de la càmera 3D a l'estil d'Autodesk Maya (v6.40), al DM en mode Jugar:
 *   · Alt + botó esquerre: orbitar (gir i inclinació al voltant del centre de la vista);
 *   · Alt + botó del mig: desplaçar (track);
 *   · Alt + botó dret: dolly (a la dreta o avall apropa, cap al centre de la vista);
 *   · F: enquadrar la selecció (sense selecció, tots els tokens).
 * Va per sobre dels gestors de sempre (escolta en captura a `window`): amb Alt sobre el canvas en
 * 3D, l'eina activa no rep el clic. Sense Alt, tot continua igual (roda, Q/E, T, botó del mig).
 * No hi ha tipus de missatge nou: el zoom i el pan viatgen com sempre i el gir com a `cam3d`.
 */
export function useMayaNav3D(R: DMRefs, setZoom: (v: number) => void, setDmPrivateActive: (v: boolean) => void, broadcast: () => void) {
  useEffect(() => {
    const active = () => R.rAppStyle.current === '3d' && !view3d.dmPrep && !!drawing3D();
    const box = (): ViewBox | null => {
      const c = R.canvasRef.current; if (!c) return null;
      const r = c.getBoundingClientRect();
      const m = R.mediaRef.current;
      let mw = 1920, mh = 1080;
      if (m?.tagName === 'IMG' && (m as HTMLImageElement).naturalWidth) { mw = (m as HTMLImageElement).naturalWidth; mh = (m as HTMLImageElement).naturalHeight; }
      if (m?.tagName === 'VIDEO' && (m as HTMLVideoElement).videoWidth) { mw = (m as HTMLVideoElement).videoWidth; mh = (m as HTMLVideoElement).videoHeight; }
      return { W: r.width, H: r.height, mw, mh };
    };
    // Vista que es mou: la compartida, o la privada del DM si té el pan privat activat (Maj).
    const getView = (): View2D => R.rShiftPanToggle.current
      ? { zoom: R.rZoom.current * R.dmLocalZoom.current, pan: { x: R.rPanOffset.current.x + R.dmLocalPan.current.x, y: R.rPanOffset.current.y + R.dmLocalPan.current.y } }
      : { zoom: R.rZoom.current, pan: { ...R.rPanOffset.current } };
    let lastB = 0;
    const setView = (v: View2D, final = false) => {
      if (R.rShiftPanToggle.current) {
        R.dmLocalZoom.current = v.zoom / R.rZoom.current;
        R.dmLocalPan.current = { x: v.pan.x - R.rPanOffset.current.x, y: v.pan.y - R.rPanOffset.current.y };
        setDmPrivateActive(true);
      } else {
        R.rZoom.current = v.zoom; R.rPanOffset.current = v.pan; setZoom(v.zoom);
      }
      const now = Date.now();
      if (final || now - lastB > 48) { lastB = now; broadcast(); }
    };

    let nav: null | { mode: 'orbit' | 'pan' | 'dolly'; x: number; y: number; v0: View2D; id: number } = null;
    let anim = 0;

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !e.altKey || e.target !== R.canvasRef.current || !active()) return;
      e.preventDefault(); e.stopPropagation();
      cancelAnimationFrame(anim);
      const mode = e.button === 0 ? 'orbit' : e.button === 1 ? 'pan' : e.button === 2 ? 'dolly' : null;
      if (!mode) return;
      if (mode === 'orbit') {
        // Orbitar des de la vista cenital: hi surt amb la mateixa inclinació.
        if (view3d.topDown) { view3d.cam = effectiveCam(); view3d.topDown = false; }
        rotate3DStart(e.clientX, e.clientY);
      }
      nav = { mode, x: e.clientX, y: e.clientY, v0: getView(), id: e.pointerId };
      try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* no crític */ }
    };
    const onMove = (e: PointerEvent) => {
      if (!nav || e.pointerId !== nav.id) return;
      e.stopPropagation();
      const dx = e.clientX - nav.x, dy = e.clientY - nav.y;
      if (nav.mode === 'orbit') { rotate3DMove(e.clientX, e.clientY); return; }
      if (nav.mode === 'pan') {
        const d = panDelta3D(dx, dy, effectiveCam());
        setView({ zoom: nav.v0.zoom, pan: { x: nav.v0.pan.x + d.x, y: nav.v0.pan.y + d.y } });
        return;
      }
      const b = box(); if (!b) return;
      setView(dollyView(nav.v0, dollyFactor(dx, dy), { x: b.W / 2, y: b.H / 2 }, b));
    };
    const onUp = (e: PointerEvent) => {
      if (!nav || e.pointerId !== nav.id) return;
      e.stopPropagation();
      if (nav.mode === 'orbit') rotate3DEnd(); else setView(getView(), true);
      nav = null;
    };
    // Alt + clic dret no obre el menú del token; i l'Alt sol no activa el menú del navegador.
    const onContext = (e: MouseEvent) => {
      if (e.target === R.canvasRef.current && (e.altKey || nav) && active()) { e.preventDefault(); e.stopPropagation(); }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.altKey && e.target === R.canvasRef.current && active()) { e.preventDefault(); e.stopPropagation(); }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!active()) return;
      if (e.key === 'Alt') { e.preventDefault(); return; }
      if (e.type !== 'keydown' || e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'f' && e.key !== 'F')) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      frameSelection();
    };
    const frameSelection = () => {
      const b = box(); if (!b) return;
      const sel = R.rMultiSelected.current.size > 0 ? [...R.rMultiSelected.current]
        : R.rSelectedToken.current != null ? [R.rSelectedToken.current]
        : [...new Set([...Object.keys(R.rPos.current), ...R.rPlayers.current.map(p => `pl_${p.id}`)])];
      const ps = sel.map(id => getTokenPos(R, id)).filter((p): p is { x: number; y: number } => !!p);
      if (!ps.length) return;
      const gs = R.rGridSize.current > 0 ? R.rGridSize.current : 70;
      const to = frameView({
        x0: Math.min(...ps.map(p => p.x)), y0: Math.min(...ps.map(p => p.y)),
        x1: Math.max(...ps.map(p => p.x)), y1: Math.max(...ps.map(p => p.y)),
      }, gs * 2, b);
      // Transició curta (Maya també hi llisca), en escala logarítmica per al zoom.
      const from = getView(), t0 = performance.now(), dur = 280;
      cancelAnimationFrame(anim);
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / dur), e2 = 1 - (1 - k) ** 3;
        setView({
          zoom: Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * e2),
          pan: { x: from.pan.x + (to.pan.x - from.pan.x) * e2, y: from.pan.y + (to.pan.y - from.pan.y) * e2 },
        }, k >= 1);
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    };

    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('contextmenu', onContext, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      cancelAnimationFrame(anim);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('contextmenu', onContext, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
