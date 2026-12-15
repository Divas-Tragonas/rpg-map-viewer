'use client';
import React from 'react';
import { useSwipe } from '@/hooks/useSwipe';
import { C, FS } from '@/constants';
import { useCompactLayout, useMediaQuery } from '@/hooks/useCompact';

export type ShowTab = 'escena' | 'dialeg' | 'fitxa' | 'cinema';

// «Escena» = imatges o vídeos de fons + text en subtítols (veure `ScenePanel`). Va substituir
// les pestanyes «Imatge o vídeo» (Expositor) i «Text» (Revelador de text) a la v5.
const TABS: [ShowTab, string][] = [['escena', 'Narració'], ['dialeg', 'Diàleg'], ['fitxa', 'Fitxa'], ['cinema', 'Cinemàtica']];
// v6.11: «Cinemàtica» (abans només una finestreta des del menú del token, veure `CinematicPanel`).

/**
 * Capçalera del panell «Mostrar als jugadors»: pestanyes Escena · Diàleg · Fitxa. El Diàleg
 * té prioritat (en començar-ne un, amaga l'Escena). Un punt verd a la pestanya diu què
 * s'està mostrant ara mateix, així es veu també des de l'altra.
 */
export function ShowPanelHeader({ tab, onTab, sceneActive = false, dialogActive = false, sheetActive = false, hint, onClose, peek = false, onPeek }: {
  tab: ShowTab;
  onTab: (t: ShowTab) => void;
  sceneActive?: boolean;
  dialogActive?: boolean;
  sheetActive?: boolean;
  /** Dreceres de teclat de la pestanya oberta. */
  hint: string;
  onClose: () => void;
  /** Mòbil: plegat (només aquesta capçalera) o no, i com canviar-ho lliscant. */
  peek?: boolean;
  onPeek?: (p: boolean) => void;
}) {
  const compact = useCompactLayout();
  const active: Record<ShowTab, boolean> = { escena: sceneActive, dialeg: dialogActive, fitxa: sheetActive, cinema: false };
  // Al mòbil el panell és un full a baix i la capçalera en fa de nansa (`useSwipe`, v6.08): avall
  // (ajagut, amunt) el plega (només queda aquesta fila, amb les pestanyes i la ✕), amunt o un toc el torna a obrir.
  // Plegat, la segona vegada avall el tanca. Els tocs a les pestanyes i a la ✕ fan el de sempre.
  // Ajagut el panell és a dalt: plegar és lliscar cap amunt (cap a la vora on és).
  const bottomSheet = useMediaQuery('(max-width: 760px)');
  const sw = useSwipe('y', {
    onEnd: (d0, v0) => {
      const d = bottomSheet ? d0 : -d0, v = bottomSheet ? v0 : -v0;
      if (d > 40 || (d > 15 && v > 0.5)) { if (peek) onClose(); else onPeek?.(true); }
      else if (d < -30 || (d < -10 && v < -0.5)) onPeek?.(false);
    },
    onTap: () => { if (peek) onPeek?.(false); },
  });
  return (
    <div {...(compact ? sw.handlers : {})}
      style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 2, padding: '0 6px 0 12px', borderBottom: `1px solid ${C.border}`, flexShrink: 0, touchAction: compact ? 'none' : undefined }}>
      {compact && <div className="show-panel-grip" />}
      <span style={{ color: C.bright, fontWeight: 700, fontSize: FS.md, marginRight: 10, whiteSpace: 'nowrap' }}>{compact ? 'Mostrar' : 'Mostrar als jugadors'}</span>
      <div role="tablist" style={{ display: 'flex' }}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTab(id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: compact ? '14px 7px 12px' : '10px 10px 8px', border: 'none', background: 'transparent',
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
