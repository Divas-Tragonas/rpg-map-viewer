'use client';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { C, RADIUS, SHADOW } from '@/constants';
import { useCompactLayout } from '@/hooks/useCompact';
import { DialogHeader } from '@/components/ui/Dialog';

/**
 * Full inferior per al mòbil (v5.96). Pensat per als panells i menús flotants que a l'escriptori
 * van enganxats a un botó (flyouts de la barra d'eines, menús de la barra superior, panells del
 * lateral dret…): a l'escriptori pinta `children` tal qual, sense tocar-hi res; en pantalla
 * compacta (`useCompactLayout`) el porta en un portal al `body`, a baix de tot, a tota l'amplada,
 * amb nansa, capçalera (si hi ha `title`), scroll propi i la vora segura de l'iPhone.
 *
 * ```tsx
 * <Sheet title="Dibuix" onClose={close}>
 *   <DrawPanel … />   // el mateix panell de l'escriptori
 * </Sheet>
 * ```
 *
 * - `modal` (per defecte `true`): vel fosc que el tanca en tocar-lo. Amb `false` no hi ha vel i el
 *   mapa de sota es continua tocant (p. ex. el radi de les llums mentre es col·loquen).
 * - `maxHeight`: alçada màxima del full (per defecte el 60 % de la pantalla; el mapa es continua veient).
 * - Esc el tanca (en fase de captura, com `Dialog`, perquè no arribi a canviar l'eina).
 * - Clics a dins marcats amb `data-ctxmenu` perquè els menús del clic dret no es tanquin.
 */
export function Sheet({ title, icon, actions, onClose, modal = true, maxHeight = '60dvh', desktop, children }: {
  title?: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode;
  onClose: () => void; modal?: boolean; maxHeight?: string;
  /** Què pintar a l'escriptori en lloc de `children` (per defecte, `children`). */
  desktop?: React.ReactNode;
  children: React.ReactNode;
}) {
  const compact = useCompactLayout();
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!compact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); e.preventDefault(); close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [compact]);

  if (!compact) return <>{desktop ?? children}</>;

  return createPortal(
    <div data-ctxmenu="1" style={{ position: 'fixed', inset: 0, zIndex: 9000, pointerEvents: modal ? 'auto' : 'none', fontFamily: 'system-ui,sans-serif' }}>
      {modal && <div onPointerDown={e => { e.preventDefault(); onClose(); }} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)' }} />}
      <div role="dialog" className="ui-sheet"
        style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight, pointerEvents: 'auto',
          display: 'flex', flexDirection: 'column', background: C.panel,
          border: `1px solid ${C.border}`, borderBottom: 'none', borderRadius: `${RADIUS.lg + 4}px ${RADIUS.lg + 4}px 0 0`,
          boxShadow: SHADOW.menu, paddingBottom: 'var(--safe-bottom)',
          animation: 'ui-sheet-in .22s cubic-bezier(.2,.8,.2,1)',
        }}>
        <div className="ui-sheet-grip" />
        {title != null && <DialogHeader icon={icon} title={title} actions={actions} onClose={onClose} />}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: title != null ? 0 : '4px 0 0' }}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
