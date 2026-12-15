'use client';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C, RADIUS, SHADOW } from '@/constants';
import { useCompactLayout } from '@/hooks/useCompact';
import { useSwipe } from '@/hooks/useSwipe';
import { DialogHeader } from '@/components/ui/Dialog';

export type SheetState = 'open' | 'peek';

/**
 * Full inferior per al mòbil (v5.96; lliscable des de la v6.03). Pensat per als panells i menús
 * que a l'escriptori van enganxats a un botó o a una columna (flyouts de la barra d'eines,
 * Aventura, Narració, Mostrar…): a l'escriptori pinta `desktop ?? children` tal qual; en
 * pantalla compacta (`useCompactLayout`) el porta en un portal al `body`, a baix de tot, a tota
 * l'amplada, amb nansa, scroll propi i la vora segura de l'iPhone.
 *
 * **Dos estats** (per treballar amb el menú i el mapa alhora):
 *  - `open`: el full sencer (fins a `maxHeight`, per defecte 45dvh: el mapa es continua veient).
 *  - `peek`: plegat, només la nansa i la capçalera (~48 px); tot el mapa es pot tocar.
 * Gestos a la nansa i a la capçalera: lliscar **avall** = plegar (i, ja plegat, `onClose` si n'hi
 * ha); lliscar **amunt** o **tocar** la nansa plegada = obrir. Amb `modal={false}`, **tocar el
 * mapa** (fora del full) el plega (`peekOnOutsideTap`), sense robar el toc al mapa.
 *
 * ```tsx
 * <Sheet title="Dibuix" modal={false} onClose={close}>…</Sheet>
 * // Controlat des de fora i amb capçalera pròpia (pestanyes) que fa de nansa:
 * <Sheet header={<Tabs …/>} state={st} onStateChange={setSt} modal={false}>…</Sheet>
 * ```
 * - `modal` (per defecte `true`): vel fosc que el tanca en tocar-lo (els fulls modals no es pleguen).
 * - `onClose` opcional: sense, el full no es tanca mai lliscant (es queda plegat).
 * - Esc el tanca (en fase de captura, com `Dialog`, perquè no arribi a canviar l'eina).
 * - Clics a dins marcats amb `data-ctxmenu` perquè els menús del clic dret no es tanquin.
 * - ⚠️ A la capçalera pròpia, els botons i pestanyes funcionen (un toc sense moure no és gest).
 */
export function Sheet({
  title, icon, actions, header, onClose, modal = true, maxHeight = '45dvh', desktop,
  state, onStateChange, defaultState = 'open', peekOnOutsideTap, bottom = 0, children,
}: {
  title?: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode;
  /** Capçalera pròpia (p. ex. pestanyes) en lloc de `title`: fa de nansa i es veu plegada. */
  header?: React.ReactNode;
  onClose?: () => void; modal?: boolean; maxHeight?: string;
  /** Què pintar a l'escriptori en lloc de `children` (per defecte, `children`). */
  desktop?: React.ReactNode;
  state?: SheetState; onStateChange?: (s: SheetState) => void; defaultState?: SheetState;
  /** Tocar fora (el mapa) el plega. Per defecte, sí si no és `modal`. */
  peekOnOutsideTap?: boolean;
  /** Espai a deixar a baix (px), p. ex. el moll del combat (`dockH`), perquè el full no el tapi. */
  bottom?: number;
  children: React.ReactNode;
}) {
  const compact = useCompactLayout();
  const [ownState, setOwnState] = useState<SheetState>(defaultState);
  const st: SheetState = modal ? 'open' : (state ?? ownState);
  const setSt = (s: SheetState) => { if (state === undefined) setOwnState(s); onStateChange?.(s); };
  const live = useRef({ onClose, setSt, st });
  useEffect(() => { live.current = { onClose, setSt, st }; });
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!compact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const { onClose: close, setSt: set, st: cur } = live.current;
      e.stopImmediatePropagation(); e.preventDefault();
      if (close) close(); else if (cur === 'open') set('peek');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [compact]);

  // Tocar el mapa plega el full (sense aturar l'esdeveniment: el toc arriba igual al mapa).
  const outside = peekOnOutsideTap ?? !modal;
  useEffect(() => {
    if (!compact || modal || !outside) return;
    const onDown = (e: PointerEvent) => {
      if (live.current.st !== 'open') return;
      const t = e.target as Node | null;
      if (sheetRef.current && t && sheetRef.current.contains(t)) return;
      // Els menús del clic dret, les finestres i les barres (portals, botons) no compten com a «mapa».
      if (t instanceof Element && t.closest('[data-ctxmenu], [role="dialog"], .ui-dialog-backdrop, button, input, a')) return;
      live.current.setSt('peek');
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [compact, modal, outside]);

  const sw = useSwipe('y', {
    onTap: () => { if (st === 'peek') setSt('open'); },
    onEnd: (d, v) => {
      const down = d > 50 || (d > 16 && v > 0.45);
      const up = d < -40 || (d < -16 && v < -0.45);
      if (down) {
        if (modal || st === 'peek') onClose?.();
        else setSt('peek');
      } else if (up && st === 'peek') setSt('open');
    },
  });

  if (!compact) return <>{desktop ?? children}</>;

  const peek = st === 'peek';
  const off = sw.drag > 0 ? sw.drag : peek ? Math.max(sw.drag, -40) : 0;
  return createPortal(
    <div data-ctxmenu="1" style={{ position: 'fixed', inset: 0, zIndex: 9000, pointerEvents: modal ? 'auto' : 'none', fontFamily: 'system-ui,sans-serif' }}>
      {modal && <div onPointerDown={e => { e.preventDefault(); onClose?.(); }} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)' }} />}
      <div ref={sheetRef} role="dialog" className="ui-sheet" data-state={st}
        style={{
          position: 'absolute', left: 0, right: 0, bottom, maxHeight, pointerEvents: 'auto',
          display: 'flex', flexDirection: 'column', background: C.panel,
          border: `1px solid ${C.border}`, borderBottom: 'none', borderRadius: `${RADIUS.lg + 4}px ${RADIUS.lg + 4}px 0 0`,
          boxShadow: SHADOW.menu, paddingBottom: 'var(--safe-bottom)',
          transform: off ? `translateY(${off}px)` : undefined,
          transition: sw.dragging ? 'none' : 'transform .2s ease',
          animation: 'ui-sheet-in .22s cubic-bezier(.2,.8,.2,1)',
        }}>
        {/* Nansa: franja de 20 px fàcil d'agafar; la capçalera també llisca. */}
        <div {...sw.handlers} style={{ touchAction: 'none', cursor: peek ? 'pointer' : 'grab', flexShrink: 0 }}>
          <div aria-label={peek ? 'Obrir el panell' : 'Plegar el panell'} role="button"
            style={{ height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ width: 36, height: 4, borderRadius: 999, background: 'rgba(201,209,217,.3)' }} />
          </div>
          {header ?? (title != null && <DialogHeader icon={icon} title={title} actions={actions} onClose={onClose} />)}
        </div>
        <div className="ui-sheet-body" hidden={peek}
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
