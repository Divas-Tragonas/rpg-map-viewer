'use client';
import React from 'react';
import { C, FS, RADIUS, SHADOW, tint } from '@/constants';
import { Button } from '@/components/ui/Button';
import { ChevronRight, X } from '@/components/icons';

const ell: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

/** Una cosa que els jugadors veuen davant del mapa ara mateix. */
export interface LiveItem {
  /** «Narració», «Fitxa»… */
  kind: string;
  /** El detall (primeres paraules del text, nom del personatge…). */
  detail: string;
  onRemove: () => void;
  /** Següent (frase, imatge): opcional. */
  onNext?: () => void;
  nextTitle?: string;
}

/**
 * «En directe» (v5.78): què veuen ara els jugadors davant del mapa, sempre a la vista del DM encara
 * que el panell Mostrar sigui tancat (abans l'únic avís era un punt de 8 px a la rail). Una
 * píndola a dalt a l'esquerra de l'escenari, com la barra de presentador de Keynote o el «LIVE»
 * d'OBS, amb ▶ (següent) i ✕ Treure per a cada cosa. L'escenari porta un marc vermell.
 * El Diàleg ja té la seva barra (`DialogControls`); aquí no es repeteix.
 */
export function LiveIndicator({ items }: { items: LiveItem[] }) {
  if (!items.length) return null;
  return (
    <div role="status" aria-label="Els jugadors veuen" className="live-indicator"
      style={{
        position: 'absolute', top: 8, left: 12, zIndex: 69, maxWidth: 'calc(100% - 430px)', minWidth: 300,
        display: 'flex', alignItems: 'center', gap: 10, padding: '5px 6px 5px 10px',
        background: C.float, border: `1px solid ${tint(C.enemy, 0.55)}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.float,
      }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, color: C.enemy, fontSize: FS.xs, fontWeight: 800, letterSpacing: '0.08em' }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: C.enemy, boxShadow: `0 0 6px ${C.enemy}` }} />
        <span className="live-wide">A LA TV</span>
      </span>
      {items.map(it => (
        <div key={it.kind} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ color: C.bright, fontWeight: 700, fontSize: FS.sm, flexShrink: 0 }}>{it.kind}</span>
          <span style={{ ...ell, color: C.dim, fontSize: FS.sm, minWidth: 0 }}>{it.detail}</span>
          {it.onNext && (
            <Button size="sm" variant="ghost" onClick={it.onNext} title={it.nextTitle ?? 'Següent'} aria-label={it.nextTitle ?? 'Següent'}>
              <ChevronRight size={13} />
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={it.onRemove} title={`Treure ${it.kind.toLowerCase()} (B: tot)`} style={{ gap: 4, flexShrink: 0 }}>
            <X size={11} /><span className="live-wide">Treure</span>
          </Button>
        </div>
      ))}
    </div>
  );
}
