'use client';
import React, { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { C, FS, RADIUS, SHADOW, tint } from '@/constants';
import { useCompact } from '@/hooks/useCompact';
import { useSwipeDismiss } from '@/hooks/useSwipe';

/** Alçada de la barra superior (el lateral i l'escenari comencen just a sota). */
export const TOP_BAR_H = 48;

// ── Peces comunes dels menús ─────────────────────────────────────────────────

/**
 * Menú desplegable sota un botó de la barra. Un clic fora o Esc el tanquen; l'Esc es
 * captura abans que `useKeyboardHandlers`, si no també tornaria a l'eina de selecció.
 */
export function Popover({ onClose, width, padding = 6, children }: {
  onClose: () => void; width: number; padding?: number; children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const compact = useCompact();
  const scroll = useRef<HTMLDivElement>(null);
  // Lliscar cap amunt el tanca (`useSwipeDismiss`). Des de la nansa sempre; des de tot el menú
  // només si no fa scroll (si no, el dit ha de poder fer scroll: `pan-y` i el gest es cancel·la).
  const sd = useSwipeDismiss('up', onClose, { enabled: compact });
  useEffect(() => {
    const el = scroll.current; if (!el || !compact) return;
    el.style.touchAction = el.scrollHeight > el.clientHeight + 1 ? 'pan-y' : 'none';
  });
  // Mòbil: full que baixa de la barra (a la dreta, fins a 380 px: ajagut no s'estira de punta a
  // punta), amb nansa a baix; es tanca lliscant-lo cap amunt o tocant el mapa.
  const place: React.CSSProperties = compact
    ? { position: 'fixed', top: TOP_BAR_H + 4, right: 'max(6px, env(safe-area-inset-right))', width: 'min(380px, calc(100vw - 12px))', maxHeight: `calc(100dvh - ${TOP_BAR_H + 60}px)` }
    : { position: 'absolute', top: 'calc(100% + 8px)', right: 0, width, maxHeight: `calc(100dvh - ${TOP_BAR_H + 20}px)` };
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 1 }} onClick={onClose} />
      {compact && <style>{'@keyframes topbar-sheet-in{from{transform:translateY(-14px);opacity:.4}}'}</style>}
      <div {...sd.handlers} style={{
        ...place, zIndex: 2, display: 'flex', flexDirection: 'column',
        background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.menu,
        ...(compact ? { animation: 'topbar-sheet-in .18s cubic-bezier(.2,.8,.2,1)', opacity: sd.dragging ? 0.85 : 1 } : {}),
        ...sd.style,
      }}>
        <div ref={scroll} style={{ overflowY: 'auto', overscrollBehavior: 'contain', padding, display: 'flex', flexDirection: 'column', gap: 2, minHeight: 0 }}>
          {children}
        </div>
        {compact && (
          <div aria-hidden style={{ flexShrink: 0, height: 18, display: 'grid', placeItems: 'center', touchAction: 'none', cursor: 'grab' }}>
            <span style={{ width: 36, height: 4, borderRadius: RADIUS.pill, background: tint(C.text, 0.25) }} />
          </div>
        )}
      </div>
    </>
  );
}

/** Text d'un botó de la barra: al mòbil (barra compacta) només hi queda la icona. */
export const Label = ({ children }: { children: React.ReactNode }) => (useCompact() ? null : <>{children}</>);

export const Dot = ({ color }: { color: string }) => (
  <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, boxShadow: `0 0 6px ${color}`, flexShrink: 0 }} />
);

/** Punt d'estat que **sempre ocupa el seu lloc** (7 px): sense color queda buit. Així el botó no
 *  canvia d'amplada quan l'estat s'encén o s'apaga (veure «Botons de mida estable» a docs/ui-dm.md). */
export const StateDot = ({ color }: { color?: string | null }) => (
  <span aria-hidden style={{ width: 7, height: 7, flexShrink: 0, display: 'inline-block' }}>{color ? <Dot color={color} /> : null}</span>
);

/**
 * Quantes pantalles de JUGADORS hi ha obertes (la de figures no hi compta): verd amb el número si
 * n'hi ha una, vermell si n'hi ha més d'una (normalment és un error: una finestra oblidada), punt
 * d'avís buit si no n'hi ha cap. Amplada fixa, com `StateDot`, perquè el botó no balli.
 */
export const CountDot = ({ n }: { n: number }) => {
  const color = n === 0 ? C.warn : n === 1 ? C.ok : C.enemy;
  return (
    <span aria-hidden style={{ width: 16, height: 16, flexShrink: 0, display: 'inline-grid', placeItems: 'center' }}>
      {n === 0 ? <Dot color={color} /> : (
        <span style={{
          width: 16, height: 16, borderRadius: RADIUS.pill, background: color, boxShadow: `0 0 6px ${color}`,
          color: C.onAccent, fontSize: FS.xs, fontWeight: 800, lineHeight: '16px', textAlign: 'center', fontVariantNumeric: 'tabular-nums',
        }}>{n > 9 ? '9+' : n}</span>
      )}
    </span>
  );
};

/** Botó de la barra. `color` pinta el text i el contorn (estat de pantalles, de desat…). */
/** Botó de la barra. Sempre neutre: els estats (avís, desat) els diu un punt o la icona,
 *  no el color de tot el botó (el daurat queda per a l'acció principal i el que és actiu). */
export function BarButton({ active, onClick, title, ariaLabel, children }: {
  active?: boolean; onClick: () => void; title?: string; ariaLabel?: string; children: React.ReactNode;
}) {
  const compact = useCompact();
  return (
    <Button size="md" active={active} onClick={onClick} title={title} aria-label={ariaLabel ?? (compact ? title : undefined)} aria-expanded={active}
      style={{ height: compact ? 36 : 32, gap: compact ? 4 : 7, ...(compact ? { padding: '0 9px' } : {}) }}>
      {children}
    </Button>
  );
}

