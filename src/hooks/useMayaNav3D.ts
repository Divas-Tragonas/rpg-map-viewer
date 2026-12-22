'use client';
import { useEffect } from 'react';
import type { DMRefs } from './useDMRefs';
import { getTokenPos } from './useMouseHandlers';
import { drawing3D, view3d } from '@/lib/three/bridge';
import { frameView, type View2D, type ViewBox } from '@/lib/three/coords';

/**
 * Tecla F de la càmera 3D (v6.40), al DM en mode Jugar: enquadrar la selecció (sense selecció,
 * tots els tokens). La navegació amb Alt + botons (Maya) es va treure a la v6.63: en 3D, el botó
 * del mig desplaça, el botó esquerre en buit gira i la roda fa zoom, sense cap modificador
 * (`useMouseHandlers`). No hi ha tipus de missatge nou: el zoom i el pan viatgen com sempre.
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

    let anim = 0;

    const onKey = (e: KeyboardEvent) => {
      if (!active()) return;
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

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      cancelAnimationFrame(anim);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
