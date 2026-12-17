'use client';
import React, { useState } from 'react';
import { C, FS } from '@/constants';
import { ChevronRight } from '@/components/icons';

/**
 * Secció plegable amb capçalera («Fitxa i dades» del menú del token i de la columna de combat).
 * Substitueix el `<details>`, que s'obria de cop: aquí el cos s'obre i es tanca lliscant
 * (`grid-template-rows: 0fr → 1fr`, el mateix truc que `SidebarSection`) i el triangle gira.
 * El contingut no es munta fins que s'obre per primer cop (la fitxa d'un monstre pesa) i,
 * plegat, és `inert` (no s'hi arriba amb el tabulador). Els `<details>` que queden a l'app s'animen
 * igual des de `globals.css` (`::details-content`).
 */
export function Fold({ title, open, onToggle, headPadding = '7px 10px', children }: {
  title: React.ReactNode; open: boolean; onToggle: (open: boolean) => void;
  headPadding?: string; children: React.ReactNode;
}) {
  return (
    <div style={{ borderTop: `1px solid ${C.border}` }}>
      <button type="button" aria-expanded={open} onClick={() => onToggle(!open)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: headPadding, background: 'none', border: 'none', cursor: 'pointer', fontSize: FS.xs, color: open ? C.text : C.dim, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, textAlign: 'left', transition: 'color .15s' }}>
        <FoldChevron open={open} />
        {title}
      </button>
      <FoldBody open={open}>{children}</FoldBody>
    </div>
  );
}

/** El triangle d'un plegable: gira en obrir-se. */
export function FoldChevron({ open, size = 10 }: { open: boolean; size?: number }) {
  return (
    <span style={{ display: 'flex', flexShrink: 0, transition: 'transform .2s ease', transform: open ? 'rotate(90deg)' : 'none' }}>
      <ChevronRight size={size} />
    </span>
  );
}

/**
 * Només el cos animat d'un plegable, per als que ja tenen capçalera pròpia (p. ex. la «Fitxa 5e»
 * de `MonsterBlock`). Munta el contingut el primer cop que s'obre i, plegat, és `inert`.
 */
export function FoldBody({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return (
    <div className="ui-fold" style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows .24s cubic-bezier(.2,.8,.2,1)' }}>
      <div style={{ overflow: 'hidden', minHeight: 0, opacity: open ? 1 : 0, transition: 'opacity .2s ease' }} inert={!open}>
        {mounted && children}
      </div>
    </div>
  );
}
