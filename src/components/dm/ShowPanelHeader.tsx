'use client';
import React from 'react';
import { C, FS } from '@/constants';
import { useCompactLayout } from '@/hooks/useCompact';

export type ShowTab = 'escena' | 'dialeg' | 'fitxa';

// «Escena» = imatges o vídeos de fons + text en subtítols (veure `ScenePanel`). Va substituir
// les pestanyes «Imatge o vídeo» (Expositor) i «Text» (Revelador de text) a la v5.
const TABS: [ShowTab, string][] = [['escena', 'Narració'], ['dialeg', 'Diàleg'], ['fitxa', 'Fitxa']];

/**
 * Capçalera del panell «Mostrar als jugadors»: pestanyes Escena · Diàleg · Fitxa. El Diàleg
 * té prioritat (en començar-ne un, amaga l'Escena). Un punt verd a la pestanya diu què
 * s'està mostrant ara mateix, així es veu també des de l'altra.
 */
export function ShowPanelHeader({ tab, onTab, sceneActive = false, dialogActive = false, sheetActive = false, hint, onClose }: {
  tab: ShowTab;
  onTab: (t: ShowTab) => void;
  sceneActive?: boolean;
  dialogActive?: boolean;
  sheetActive?: boolean;
  /** Dreceres de teclat de la pestanya oberta. */
  hint: string;
  onClose: () => void;
}) {
  const compact = useCompactLayout();
  const active: Record<ShowTab, boolean> = { escena: sceneActive, dialeg: dialogActive, fitxa: sheetActive };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '0 6px 0 12px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
      <span style={{ color: C.bright, fontWeight: 700, fontSize: FS.md, marginRight: 10, whiteSpace: 'nowrap' }}>{compact ? 'Mostrar' : 'Mostrar als jugadors'}</span>
      <div role="tablist" style={{ display: 'flex' }}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTab(id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: compact ? '14px 10px 12px' : '10px 10px 8px', border: 'none', background: 'transparent',
              borderBottom: `2px solid ${tab === id ? C.accent : 'transparent'}`, color: tab === id ? C.accent : C.dim,
              fontSize: FS.sm, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
            }}>
            {label}
            {active[id] && <span title="S'està mostrant als jugadors" style={{ width: 6, height: 6, borderRadius: '50%', background: C.ok, boxShadow: `0 0 6px ${C.ok}` }} />}
          </button>
        ))}
      </div>
      <span style={{ flex: 1, minWidth: 8 }} />
      {/* Les dreceres, al `title` (abans una línia tallada amb «…» a la capçalera). */}
      <span title={hint} className="kbd-hint" style={{ color: C.dim, fontSize: FS.xs, cursor: 'help', padding: '0 4px' }}>⌨</span>
      <button onClick={onClose} aria-label="Tancar el panell" title="Tancar" className="ui-close"
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dim, fontSize: FS.xl, lineHeight: 1, padding: '0 6px', marginLeft: 4 }}>×</button>
    </div>
  );
}
