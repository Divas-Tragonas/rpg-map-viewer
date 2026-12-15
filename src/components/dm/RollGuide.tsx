'use client';
import React from 'react';
import { C, FS, RADIUS } from '@/constants';
import { useStoredFlag } from '@/hooks/useStoredFlag';

/**
 * Guia de tirada (v5.43): els passos que cal tirar a la taula, numerats i curts, a dalt dels pop-ups
 * de dany i de conjurs. Les línies buides no surten. `note` = línies petites sense número (crític…).
 *
 * Plegada per defecte (v5.75): una sola línia amb els passos seguits; un clic la desplega i el
 * navegador ho recorda (qui ja sap tirar no la torna a veure sencera a cada atac).
 */
export function RollGuide({ steps, notes = [] }: { steps: (string | null | undefined | false)[]; notes?: (string | null | undefined | false)[] }) {
  const [open, setOpen] = useStoredFlag('rpg_roll_guide_open', false);
  const s = steps.filter((x): x is string => !!x);
  const n = notes.filter((x): x is string => !!x);
  if (!s.length && !n.length) return null;
  const box: React.CSSProperties = { background: C.dark, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '6px 8px' };
  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} title="Veure els passos de la tirada"
      style={{ ...box, display: 'flex', alignItems: 'center', gap: 6, width: '100%', cursor: 'pointer', color: C.text, fontSize: FS.sm, textAlign: 'left' }}>
      <span style={{ color: C.dim, flexShrink: 0 }}>▸</span>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.join(' · ') || n.join(' · ')}</span>
    </button>
  );
  return (
    <div style={{ ...box, display: 'flex', flexDirection: 'column', gap: 3, position: 'relative' }}>
      <button type="button" onClick={() => setOpen(false)} title="Plegar" aria-label="Plegar la guia"
        style={{ position: 'absolute', top: 4, right: 4, border: 'none', background: 'transparent', color: C.dim, cursor: 'pointer', fontSize: FS.sm, padding: '0 4px' }}>▾</button>
      {s.map((t, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, fontSize: FS.sm, color: C.text, lineHeight: 1.3, paddingRight: 14 }}>
          <span style={{ flexShrink: 0, width: 14, height: 14, borderRadius: 7, background: C.border, color: C.bright, fontSize: FS.xs, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>{i + 1}</span>
          <span>{t}</span>
        </div>
      ))}
      {n.map((t, i) => <div key={`n${i}`} style={{ fontSize: FS.xs, color: C.dim, marginLeft: 20 }}>{t}</div>)}
    </div>
  );
}
