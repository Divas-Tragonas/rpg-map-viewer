'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C, FS, RADIUS, SHADOW, tint } from '@/constants';

/** Una ordre de la paleta: el que fa, on viu (grup) i, si en té, la seva tecla. */
export interface Command {
  id: string;
  label: string;
  group: string;
  keys?: string;
  /** Paraules de més per trobar-la (sinònims, el nom antic…). No es mostren. */
  extra?: string;
  run: () => void;
}

/** Minúscules i sense accents: «cami» troba «Camí». */
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const MAX = 60;

/**
 * Paleta d'ordres (v5.80, Ctrl+K): totes les accions de l'app en una llista que es busca
 * escrivint, amb la seva tecla al costat, com Linear, Notion, Figma o VS Code. Serveix per
 * trobar una eina sense saber on és i, de passada, aprendre'n la drecera. També troba les
 * criatures del bestiari per afegir-les («goblin» → «Afegir Goblin»).
 * ↑ ↓ per triar, Enter per fer-la, Esc per tancar.
 */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    if (!words.length) return commands.filter(c => c.group !== 'Criatures').slice(0, MAX);
    return commands.filter(c => {
      const hay = norm(`${c.label} ${c.group} ${c.keys ?? ''} ${c.extra ?? ''}`);
      return words.every(w => hay.includes(w));
    }).slice(0, MAX);
  }, [q, commands]);

  useEffect(() => { setSel(0); }, [q]); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (c: Command | undefined) => { if (!c) return; onClose(); c.run(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(i => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  let lastGroup = '';
  return createPortal(
    <div onMouseDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.45)', fontFamily: 'system-ui,sans-serif', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: '12vh' }}>
      <div role="dialog" aria-label="Ordres" onMouseDown={e => e.stopPropagation()}
        style={{ width: 520, maxWidth: 'calc(100% - 24px)', background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.float, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '70vh' }}>
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey}
          placeholder="Què vols fer? (eina, menú, criatura…)" aria-label="Cercar una ordre"
          style={{ border: 'none', borderBottom: `1px solid ${C.border}`, outline: 'none', background: 'transparent', fontFamily: 'inherit', color: C.bright, fontSize: FS.lg, padding: '12px 14px' }} />
        <div ref={listRef} style={{ overflowY: 'auto', padding: 6 }}>
          {shown.length === 0 && <div style={{ padding: 12, color: C.dim, fontSize: FS.sm }}>Cap ordre</div>}
          {shown.map((c, i) => {
            const head = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <React.Fragment key={c.id}>
                {head && <div style={{ padding: '8px 8px 3px', fontSize: FS.xs, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{head}</div>}
                <div data-i={i} onMouseEnter={() => setSel(i)} onMouseDown={e => { e.preventDefault(); run(c); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: RADIUS.md, cursor: 'pointer',
                    background: i === sel ? tint(C.accent, 0.14) : 'transparent', color: i === sel ? C.bright : C.text, fontSize: FS.md }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.label}</span>
                  {c.keys && <kbd style={{ padding: '1px 6px', borderRadius: RADIUS.sm, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.05)', color: C.dim, fontSize: FS.xs, fontWeight: 700, fontFamily: 'inherit' }}>{c.keys}</kbd>}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
