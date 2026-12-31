'use client';
import { useEffect } from 'react';
import type { DMRefs } from './useDMRefs';
import { drawing3D, effectiveCam, groundPoint3D, panKeeping3D, viewMoved3D } from '@/lib/three/bridge';
import { panDelta3D } from '@/lib/three/coords';

export function useWheelZoom(R: DMRefs, setZoom: (v: number) => void, setDmPrivateActive: (v: boolean) => void, _broadcastState: (extra?: Record<string, unknown>) => void) {
  useEffect(() => {
    const canvas = R.canvasRef.current; if (!canvas) return;
    // Un gest de roda dispara desenes d'events seguits; broadcastegem a ~20Hz amb un
    // enviament final (trailing) garantit perquè el jugador acabi exactament on el DM.
    // El jugador ja suavitza zoom i pan amb LERP, així que 20Hz es veu igual de fluid.
    let lastBcast = 0;
    let trailing: ReturnType<typeof setTimeout> | null = null;
    const throttledBroadcast = () => {
      const now = Date.now();
      if (trailing) { clearTimeout(trailing); trailing = null; }
      if (now - lastBcast > 48) { lastBcast = now; _broadcastState({}); }
      else trailing = setTimeout(() => { trailing = null; lastBcast = Date.now(); _broadcastState({}); }, 60);
    };
    // Trackpad: dos dits = desplaçar el mapa, pinça = zoom. Roda del ratolí = zoom (com sempre).
    // El navegador no diu d'on ve una roda, així que ho decideix el PRIMER esdeveniment de
    // cada ràfega i es manté fins que s'atura (GESTURE_GAP ms sense esdeveniments):
    //  · ctrlKey            → pinça del trackpad (o Ctrl+roda): zoom
    //  · deltaMode ≠ píxels → roda per línies (Firefox): zoom
    //  · hi ha deltaX, o un deltaY petit → dos dits del trackpad: desplaçar
    //  · la resta (osques de 100/120 px) → roda del ratolí: zoom
    const GESTURE_GAP = 220;
    let gesture: 'zoom' | 'pan' | null = null;
    let lastWheel = 0;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheel > GESTURE_GAP) gesture = null;
      lastWheel = now;
      if (!gesture) {
        gesture = e.ctrlKey || e.deltaMode !== 0 ? 'zoom'
          : (e.deltaX !== 0 || Math.abs(e.deltaY) < 50) ? 'pan'
          : 'zoom';
      }
      if (gesture === 'pan' && !e.ctrlKey) {
        // En 3D, el desplaçament es gira amb la càmera (com el botó del mig).
        const d = drawing3D() ? panDelta3D(-e.deltaX, -e.deltaY, effectiveCam()) : { x: -e.deltaX, y: -e.deltaY };
        if (R.rShiftPanToggle.current) {
          R.dmLocalPan.current = { x: R.dmLocalPan.current.x + d.x, y: R.dmLocalPan.current.y + d.y };
          setDmPrivateActive(true);
        } else {
          R.rPanOffset.current = { x: R.rPanOffset.current.x + d.x, y: R.rPanOffset.current.y + d.y };
        }
        throttledBroadcast(); return;
      }
      // La pinça envia molts deltas petits: zoom continu. La roda, un graó fix per osca.
      const factor = e.ctrlKey && Math.abs(e.deltaY) < 50
        ? Math.exp(-e.deltaY * 0.01)
        : (e.deltaY < 0 ? 1.12 : 1 / 1.12);
      const m = R.mediaRef.current;
      const r = canvas.getBoundingClientRect();
      const W = r.width, H = r.height;
      let mw = 1920, mh = 1080;
      if (m?.tagName === 'IMG' && (m as HTMLImageElement).naturalWidth) { mw = (m as HTMLImageElement).naturalWidth; mh = (m as HTMLImageElement).naturalHeight; }
      if (m?.tagName === 'VIDEO' && (m as HTMLVideoElement).videoWidth) { mw = (m as HTMLVideoElement).videoWidth; mh = (m as HTMLVideoElement).videoHeight; }

      // En 3D (v7.48): el punt de terra de sota el ratolí no es mou mentre t'hi apropes o te n'allunyes
      // (el «dolly cap al ratolí» de Houdini). Les fórmules del 2D de sota el feien desviar 20-25 px.
      const P3 = drawing3D() ? groundPoint3D(e.clientX - r.left, e.clientY - r.top, true) : null;
      if (P3) {
        viewMoved3D(R.rSelectedToken.current);
        const priv = R.rShiftPanToggle.current;
        const z0 = priv ? R.dmLocalZoom.current : R.rZoom.current;
        const z1 = priv ? Math.min(5, Math.max(0.2, z0 * factor)) : Math.min(10, Math.max(0.2, z0 * factor));
        if (z1 === z0) return;
        const totalZoom = priv ? R.rZoom.current * z1 : z1;
        const pan0 = priv ? { x: R.rPanOffset.current.x + R.dmLocalPan.current.x, y: R.rPanOffset.current.y + R.dmLocalPan.current.y } : { ...R.rPanOffset.current };
        const np = panKeeping3D({ W, H, mw, mh, zoom: totalZoom, pan: pan0 }, effectiveCam(), P3, e.clientX - r.left, e.clientY - r.top);
        if (np) {
          if (priv) {
            R.dmLocalZoom.current = z1;
            R.dmLocalPan.current = { x: np.x - R.rPanOffset.current.x, y: np.y - R.rPanOffset.current.y };
            setDmPrivateActive(true);
          } else { R.rZoom.current = z1; R.rPanOffset.current = np; setZoom(z1); }
          throttledBroadcast(); return;
        }
      }
      if (R.rShiftPanToggle.current) {
        const newPrivZoom = Math.min(5, Math.max(0.2, R.dmLocalZoom.current * factor));
        const scOld = Math.min(W / mw, H / mh) * R.rZoom.current * R.dmLocalZoom.current;
        const scNew = Math.min(W / mw, H / mh) * R.rZoom.current * newPrivZoom;
        const totalPanX = R.rPanOffset.current.x + R.dmLocalPan.current.x;
        const totalPanY = R.rPanOffset.current.y + R.dmLocalPan.current.y;
        const cxOld = (W - mw * scOld) / 2 + totalPanX, cyOld = (H - mh * scOld) / 2 + totalPanY;
        const mxc = (e.clientX - r.left - cxOld) / scOld, myc = (e.clientY - r.top - cyOld) / scOld;
        R.dmLocalPan.current = {
          x: (e.clientX - r.left - mxc * scNew) - (W - mw * scNew) / 2 - R.rPanOffset.current.x,
          y: (e.clientY - r.top - myc * scNew) - (H - mh * scNew) / 2 - R.rPanOffset.current.y,
        };
        R.dmLocalZoom.current = newPrivZoom;
        setDmPrivateActive(true); throttledBroadcast(); return;
      }

      const newZoom = Math.min(10, Math.max(0.2, R.rZoom.current * factor));
      if (newZoom === R.rZoom.current) return;
      const scOld = Math.min(W / mw, H / mh) * R.rZoom.current;
      const scNew = Math.min(W / mw, H / mh) * newZoom;
      const pan = R.rPanOffset.current;
      const cxOld = (W - mw * scOld) / 2 + pan.x, cyOld = (H - mh * scOld) / 2 + pan.y;
      const mx = (e.clientX - r.left - cxOld) / scOld, my = (e.clientY - r.top - cyOld) / scOld;
      R.rPanOffset.current = {
        x: (e.clientX - r.left - mx * scNew) - (W - mw * scNew) / 2,
        y: (e.clientY - r.top - my * scNew) - (H - mh * scNew) / 2,
      };
      R.rZoom.current = newZoom; setZoom(newZoom); throttledBroadcast();
    };
    canvas.addEventListener('wheel', handler, { passive: false });
    return () => { canvas.removeEventListener('wheel', handler); if (trailing) clearTimeout(trailing); };
  }, [setZoom, setDmPrivateActive, _broadcastState]);
}
