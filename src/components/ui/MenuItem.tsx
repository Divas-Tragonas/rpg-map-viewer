'use client';
import React from 'react';
import { C, FS, RADIUS, tint } from '@/constants';

/**
 * Fila de menú comuna (v5.86): icona + verb, i una pista opcional a la dreta (drecera, estat).
 * La fan servir el menú ☰, el de Pantalles i els menús del clic dret. `danger` per a eliminar.
 * Actua al `mousedown` (els menús del clic dret es tanquen al `mousedown` de fora).
 */
export function MenuItem({ icon, label, hint, onClick, disabled, title, danger }: {
  icon?: React.ReactNode; label: React.ReactNode; hint?: React.ReactNode; onClick: () => void;
  disabled?: boolean; title?: string; danger?: boolean;
}) {
  const color = disabled ? tint(C.dim, 0.5) : danger ? C.enemy : C.text;
  return (
    <button type="button" className="dm-menu-item ui-menu-item" disabled={disabled} title={title}
      onMouseDown={e => { e.stopPropagation(); e.preventDefault(); if (!disabled) onClick(); }}
      style={{
        display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '7px 10px', border: 'none',
        borderRadius: RADIUS.md, background: 'transparent', textAlign: 'left', fontSize: FS.md, fontWeight: 600,
        color, cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit',
      }}>
      {icon && <span style={{ display: 'flex', color: danger && !disabled ? C.enemy : disabled ? tint(C.dim, 0.5) : C.dim, flexShrink: 0 }}>{icon}</span>}
      <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
      {hint && <span style={{ fontSize: FS.xs, color: C.dim, fontWeight: 500 }}>{hint}</span>}
    </button>
  );
}

/** Línia que separa grups de files d'un menú. */
export const MenuDivider = () => <div style={{ height: 1, background: C.border, margin: '4px 2px' }} />;
