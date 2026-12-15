'use client';
import React, { useEffect } from 'react';
import { C, FS, RADIUS, SHADOW } from '@/constants';
import { BookIcon } from '@/components/icons';

export interface LastAdded {
  /** Canvia a cada criatura afegida: reinicia el compte enrere. */
  key: number;
  name: string;
  /** Quantes se n'han afegit seguides (amb «＋1»). */
  count: number;
  again: () => void;
}

/**
 * Mòbil (v6.09): en tocar una criatura de la Biblioteca, el calaix es tanca perquè el DM la vegi
 * al mapa, i surt aquesta píndola uns segons: «＋1» n'afegeix una altra sense tornar a obrir el
 * calaix, i «Biblioteca» el torna a obrir (amb la mateixa cerca). Com el «Desfer» d'un snackbar.
 */
export function LibraryAddedChip({ last, bottom, onAgain, onLibrary, onDone }: {
  last: LastAdded; bottom: number;
  onAgain: () => void; onLibrary: () => void; onDone: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [last.key, onDone]);
  const btn: React.CSSProperties = {
    minHeight: 40, padding: '0 14px', border: 'none', borderLeft: `1px solid ${C.border}`, background: 'transparent',
    color: C.accent, fontWeight: 700, fontSize: FS.md, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
  };
  return (
    <div role="status" style={{
      position: 'absolute', left: '50%', bottom, transform: 'translateX(-50%)', zIndex: 61,
      display: 'flex', alignItems: 'center', maxWidth: 'calc(100% - 24px)',
      background: C.float, border: `1px solid ${C.border}`, borderRadius: RADIUS.pill, boxShadow: SHADOW.float,
      animation: 'libChipIn .18s ease',
    }}>
      <style>{'@keyframes libChipIn{from{opacity:0;transform:translate(-50%,6px)}to{opacity:1;transform:translate(-50%,0)}}'}</style>
      <span style={{ padding: '0 12px 0 16px', color: C.text, fontSize: FS.md, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        {last.count > 1 ? `${last.count}× ` : ''}<b style={{ color: C.bright }}>{last.name}</b>
      </span>
      <button onClick={onAgain} aria-label={`Afegir un altre ${last.name}`} style={{ ...btn, whiteSpace: 'nowrap' }}>＋1</button>
      <button onClick={onLibrary} aria-label="Tornar a la Biblioteca" style={{ ...btn, color: C.dim, borderRadius: `0 ${RADIUS.pill}px ${RADIUS.pill}px 0` }}>
        <BookIcon size={14} />
      </button>
    </div>
  );
}
