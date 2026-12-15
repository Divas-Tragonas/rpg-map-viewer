'use client';
import React from 'react';
import { GridIcon, X } from '@/components/icons';
import { C, FS, RADIUS, tint } from '@/constants';
import { Switch } from '@/components/ui/Switch';
import { useCompactLayout } from '@/hooks/useCompact';

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 };
const rowLabel: React.CSSProperties = { flex: 1, fontSize: FS.sm, color: C.text };

interface Props {
  gridVisible: boolean; gridSize: number; gridSnap: boolean;
  gridAutoSize: boolean; gridLineWidth: number; gridCalibrating: boolean;
  rGridVisible: React.MutableRefObject<boolean>;
  rGridSize: React.MutableRefObject<number>;
  rGridSnap: React.MutableRefObject<boolean>;
  rGridAutoSize: React.MutableRefObject<boolean>;
  rGridLineWidth: React.MutableRefObject<number>;
  rGridCalibrating: React.MutableRefObject<boolean>;
  rTokenSizeOverride: React.MutableRefObject<import('@/types').TokenSizeMap>;
  setGridVisible: (v: boolean) => void;
  setGridSize: (v: number) => void;
  setGridSnap: (v: boolean) => void;
  setGridAutoSize: (v: boolean) => void;
  setGridLineWidth: (v: number) => void;
  setGridCalibrating: (v: boolean) => void;
  setTokenSizeOverride: (v: import('@/types').TokenSizeMap) => void;
  onSnapAll: () => void;
  onSizeAll: () => void;
  onBroadcast: () => void;
  gridCalibRef: React.MutableRefObject<{ sx: number; sy: number } | null>;
  gridCalibCurrRef: React.MutableRefObject<{ cx: number; cy: number } | null>;
}

export function GridPanel({ gridVisible, gridSize, gridSnap, gridAutoSize, gridLineWidth, gridCalibrating, rGridVisible, rGridSize, rGridSnap, rGridAutoSize, rGridLineWidth, rGridCalibrating, setGridVisible, setGridSize, setGridSnap, setGridAutoSize, setGridLineWidth, setGridCalibrating, onSnapAll, onSizeAll, onBroadcast, gridCalibRef, gridCalibCurrRef }: Props) {
  // Mòbil: dins del full inferior (sense marc propi) i botons −/+ de la mida del dit.
  const compact = useCompactLayout();
  const btnPx = compact ? 36 : 20;
  return (
    // Panell flotant (flyout de la barra d'eines): mateix aspecte que la resta de flyouts.
    <div style={compact ? { padding: '4px 2px', pointerEvents: 'auto' } : { padding: '9px 11px', borderRadius: RADIUS.lg, background: C.float, border: `1px solid ${C.border}`, boxShadow: '0 4px 16px rgba(0,0,0,0.5)', width: 250, pointerEvents: 'auto' }}>
      {/* Llenguatge de DM (v5.74): interruptors amb el que fan, en lloc de «Activar», «Imantar» i «Mida». */}
{!compact && <div style={{ fontSize: FS.xs, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>Graella</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 4 : 6, marginBottom: gridVisible ? 8 : 0 }}>
        <div style={row}>
          <span style={rowLabel}>Mostrar la graella</span>
          <Switch on={gridVisible} label="Mostrar la graella" onChange={() => {
            const nv = !gridVisible; setGridVisible(nv); rGridVisible.current = nv;
            if (nv && !gridCalibrating) { setGridCalibrating(true); rGridCalibrating.current = true; gridCalibRef.current = null; gridCalibCurrRef.current = null; }
            if (!nv) { setGridCalibrating(false); rGridCalibrating.current = false; }
            onBroadcast();
          }} />
        </div>
        <div style={row}>
          <span style={rowLabel}>Enganxar als quadres</span>
          <Switch on={gridSnap} label="Enganxar els tokens als quadres" onChange={() => { const v = !gridSnap; setGridSnap(v); rGridSnap.current = v; if (v) onSnapAll(); }} />
        </div>
        <div style={row}>
          <span style={rowLabel}>Tokens de la mida del quadre</span>
          <Switch on={gridAutoSize} label="Tokens de la mida del quadre" onChange={() => {
            const v = !gridAutoSize; setGridAutoSize(v); rGridAutoSize.current = v;
            onSizeAll();  // apagat: torna les mides per defecte (i recentra els jugadors)
          }} />
        </div>
      </div>
      {gridVisible && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
            <button
              onClick={() => { setGridCalibrating(true); rGridCalibrating.current = true; gridCalibRef.current = null; gridCalibCurrRef.current = null; }}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', minHeight: compact ? 36 : undefined, borderRadius: RADIUS.md, border: `1px solid ${gridCalibrating ? C.accent : C.border}`, background: gridCalibrating ? `${C.accent}22` : 'transparent', cursor: 'pointer', color: gridCalibrating ? C.accent : C.dim, fontSize: FS.xs }}>
              <GridIcon size={10} />
              {gridCalibrating ? 'Marca un quadre al mapa…' : 'Ajustar a la imatge'}
            </button>
            {gridCalibrating && (
              <button onClick={() => { setGridCalibrating(false); rGridCalibrating.current = false; gridCalibRef.current = null; gridCalibCurrRef.current = null; }}
                style={{ marginLeft: 'auto', padding: '3px 7px', borderRadius: RADIUS.sm, border: `1px solid ${tint(C.enemy, 0.4)}`, background: 'transparent', cursor: 'pointer', color: C.enemy, display: 'flex', alignItems: 'center' }} title="Cancel·lar el calibratge" aria-label="Cancel·lar el calibratge"><X size={11} /></button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: compact ? 'wrap' : undefined }}>
            {[
              { label: 'Quadre', value: gridSize, min: 1, max: 400, step: 1, set: (v: number) => { setGridSize(v); rGridSize.current = v; if (rGridSnap.current) onSnapAll(); onBroadcast(); } },
              { label: 'Gruix', value: gridLineWidth, min: 0.5, max: 10, step: 0.1, set: (v: number) => { setGridLineWidth(v); rGridLineWidth.current = v; onBroadcast(); } },
            ].map(({ label, value, min, max, step, set }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 3, flex: 1 }}>
                <span style={{ color: C.dim, fontSize: FS.xs, flexShrink: 0 }}>{label}</span>
                <button onClick={() => set(Math.max(min, +(value - step).toFixed(1)))}
                  style={{ width: btnPx, height: btnPx, borderRadius: RADIUS.sm, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,.04)', cursor: 'pointer', color: C.dim, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: FS.lg, fontWeight: 700, flexShrink: 0 }}>−</button>
                <span style={{ color: C.text, fontSize: FS.sm, minWidth: step < 1 ? 28 : 32, textAlign: 'center', flexShrink: 0 }}>{step < 1 ? value : Math.round(value)}px</span>
                <button onClick={() => set(Math.min(max, +(value + step).toFixed(1)))}
                  style={{ width: btnPx, height: btnPx, borderRadius: RADIUS.sm, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,.04)', cursor: 'pointer', color: C.dim, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: FS.lg, fontWeight: 700, flexShrink: 0 }}>+</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
