'use client';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { C, FONT_SERIF, RADIUS, SHADOW } from '@/constants';
import { X } from '@/components/icons';
import { useSwipeDismiss } from '@/hooks/useSwipe';

/**
 * Capçalera comuna de les finestres (v5.85): icona opcional, títol, accions a la dreta i ✕.
 * ✕ vol dir sempre «tancar» (mai eliminar). La fan servir `Dialog` i els diàlegs que tenen
 * el seu propi marc (`CombatStartDialog`).
 */
export function DialogHeader({ icon, title, actions, onClose }: {
  icon?: React.ReactNode; title: React.ReactNode; actions?: React.ReactNode; onClose?: () => void;
}) {
  return (
    <div className="ui-dialog-head" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 10px 10px 16px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
      {icon && <span style={{ display: 'flex', color: C.text, flexShrink: 0 }}>{icon}</span>}
      <span className="ui-dialog-title" style={{ flex: 1, minWidth: 0, color: C.bright, fontFamily: FONT_SERIF, fontWeight: 600, fontSize: 19, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
      {actions}
      {onClose && (
        <button type="button" className="ui-close" onClick={onClose} title="Tancar (Esc)" aria-label="Tancar"
          style={{ width: 28, height: 28, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: RADIUS.sm, color: C.dim, cursor: 'pointer' }}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}

/**
 * Finestra modal comuna (v5.85): fons fosc, capçalera amb ✕, Esc i clic fora per tancar.
 * Va en un portal al `body` (dins de menús amb scroll o d'elements amb `transform` quedava retallada).
 * `canClose: false` (p. ex. mentre desa) desactiva Esc, ✕ i el clic fora.
 * Al mòbil dret (≤ 760 px) és un full inferior a tota l'amplada (classes `ui-dialog*` a `globals.css`).
 */
export function Dialog({ title, icon, actions, width = 480, onClose, canClose = true, closeKeys, keepMenu, label, children }: {
  title: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode;
  width?: number | string; onClose: () => void; canClose?: boolean;
  /** Tecles de més que també la tanquen (p. ex. «?» a la finestra de dreceres). */
  closeKeys?: string[];
  /** Obert des del menú del clic dret: que el clic a dins no el tanqui (`data-ctxmenu`). */
  keepMenu?: boolean;
  label?: string;
  children: React.ReactNode;
}) {
  // Al dit, lliscar la nansa o la capçalera avall la tanca (al mòbil dret és un full inferior).
  const swipe = useSwipeDismiss('down', onClose, { enabled: canClose });
  const st = useRef({ onClose, canClose, closeKeys });
  useEffect(() => { st.current = { onClose, canClose, closeKeys }; });
  useEffect(() => {
    // Captura: que l'Esc tanqui aquesta finestra i no arribi a canviar l'eina activa.
    const onKey = (e: KeyboardEvent) => {
      const { onClose: close, canClose: ok, closeKeys: keys } = st.current;
      if (e.key !== 'Escape' && !keys?.includes(e.key)) return;
      if (e.key !== 'Escape' && e.target instanceof HTMLInputElement) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (ok) close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return createPortal(
    <div data-ctxmenu={keepMenu ? '1' : undefined}
      className="ui-dialog-backdrop"
      onMouseDown={e => { if (e.target === e.currentTarget && canClose) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, fontFamily: 'system-ui,sans-serif' }}>
      <div role="dialog" className="ui-dialog" aria-label={label ?? (typeof title === 'string' ? title : undefined)}
        style={{ width, maxWidth: '100%', maxHeight: 'calc(100dvh - 48px)', display: 'flex', flexDirection: 'column', background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.menu, overflow: 'hidden', ...swipe.style }}>
        <div {...swipe.handlers} style={{ touchAction: 'none', flexShrink: 0 }}>
          <div className="ui-sheet-grip" />
          <DialogHeader icon={icon} title={title} actions={actions} onClose={canClose ? onClose : undefined} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
