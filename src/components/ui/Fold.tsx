'use client';
import React, { useState } from 'react';
import { C, FS } from '@/constants';
import { ChevronRight } from '@/components/icons';

/**
 * Secció plegable amb capçalera («Fitxa i dades» del menú del token i de la columna de combat).
 * Substitueix el `<details>`, que s'obria de cop: aquí el cos s'obre i es tanca lliscant
 * (`grid-template-rows: 0fr → 1fr`, el mateix truc que `SidebarSection`) i el triangle gira.
 * El contingut no es munta fins que s'obre per primer cop (la fitxa d'un monstre pesa) i,
 * plegat, és `inert` (no s'hi arriba amb el tabulador).
 */
export function Fold({ title, open, onToggle, headPadding = '7px 10px', children }: {
  title: React.ReactNode; open: boolean; onToggle: (open: boolean) => void;
  headPadding?: string; children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return (
    <div style={{ borderTop: `1px solid ${C.border}` }}>
      <button type="button" aria-expanded={open} onClick={() => onToggle(!open)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: headPadding, background: 'none', border: 'none', cursor: 'pointer', fontSize: FS.xs, color: open ? C.text : C.dim, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, textAlign: 'left', transition: 'color .15s' }}>
        <span style={{ display: 'flex', flexShrink: 0, transition: 'transform .2s ease', transform: open ? 'rotate(90deg)' : 'none' }}>
          <ChevronRight size={10} />
        </span>
        {title}
      </button>
      <div className="ui-fold" style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows .24s cubic-bezier(.2,.8,.2,1)' }}>
        <div style={{ overflow: 'hidden', minHeight: 0, opacity: open ? 1 : 0, transition: 'opacity .2s ease' }} inert={!open}>
          {mounted && children}
        </div>
      </div>
    </div>
  );
}
