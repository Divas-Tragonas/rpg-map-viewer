'use client';
import React from 'react';
import { C } from '@/constants';
import { useCompactLayout } from '@/hooks/useCompact';

/**
 * Secció d'un formulari del back office que al mòbil es plega (v6.05): a l'escriptori pinta
 * `children` tal qual; al mòbil, un `<details>` tancat amb el títol i, si n'hi ha, un resum curt
 * del que hi ha a dins (p. ex. «3 atacs»). Així el formulari llarg cap en poques pantalles.
 */
export function Fold({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) {
  const compact = useCompactLayout();
  if (!compact) return <>{children}</>;
  return (
    <details className="adm-fold" style={{ borderTop: `1px solid ${C.border}` }}>
      <summary style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, cursor: 'pointer', listStyle: 'none' }}>
        <span className="adm-fold-arrow" aria-hidden style={{ color: C.dim, width: 12 }}>›</span>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: C.bright }}>{title}</span>
        {summary && <span style={{ fontSize: 12, color: C.dim }}>{summary}</span>}
      </summary>
      <div style={{ paddingBottom: 12 }}>{children}</div>
    </details>
  );
}
