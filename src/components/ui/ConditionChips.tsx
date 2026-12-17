'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { C, CONDITIONS, CONDITIONS_BY_ID, FS, RADIUS, SHADOW, tint } from '@/constants';
import { conditionInk } from '@/lib/conditions';
import { createPortal } from 'react-dom';
import { ConditionIcon } from './ConditionIcon';
import { useCoarsePointer } from '@/hooks/useCompact';

/** Els que més surten a la taula: van a dalt de la llista. */
const COMMON = ['prone', 'grappled', 'poisoned', 'frightened', 'unconscious', 'charmed'];

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Estats d'un token com a **xips amb nom** (isotip + «Tombat» + ✕) i un botó «+ Estat» que obre
 * una llista curta amb cerca (v5.81). És el selector de la fila del torn: no cal anar al menú
 * del clic dret ni endevinar isotips sense nom.
 */
export function ConditionChips({ active, onToggle }: { active: string[]; onToggle: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null);
  // Al dit: xips i files més altes, i sense obrir el teclat sol (taparia mitja pantalla).
  const coarse = useCoarsePointer();
  const chipH = coarse ? 32 : 22;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (!boxRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const list = useMemo(() => {
    const free = CONDITIONS.filter(c => !active.includes(c.id));
    const f = fold(q.trim());
    if (f) return free.filter(c => fold(`${c.label} ${c.es} ${c.en}`).includes(f));
    const rank = (id: string) => { const i = COMMON.indexOf(id); return i < 0 ? 99 : i; };
    return [...free].sort((a, b) => rank(a.id) - rank(b.id));
  }, [active, q]);

  const nCommon = q.trim() ? -1 : list.filter(c => COMMON.includes(c.id)).length;
  const pick = (id: string) => { onToggle(id); setOpen(false); setQ(''); setSel(0); };
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, list.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && list[sel]) { e.preventDefault(); pick(list[sel].id); }
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
      {active.map(id => {
        const c = CONDITIONS_BY_ID.get(id);
        const col = c?.color ?? C.text;
        return (
          <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: chipH, padding: '0 2px 0 3px', borderRadius: 11, background: tint(col, 0.14), border: `1px solid ${tint(col, 0.4)}`, color: C.bright, fontSize: FS.xs, fontWeight: 600 }}>
            <span style={{ width: 16, height: 16, borderRadius: '50%', background: col, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ConditionIcon id={id} size={11} color={conditionInk(col)} on={col} />
            </span>
            {c?.label ?? id}
            <button aria-label={`Treure ${c?.label ?? id}`} onClick={() => onToggle(id)}
              style={{ width: coarse ? 28 : 16, height: coarse ? 28 : 16, border: 'none', borderRadius: '50%', background: 'transparent', color: C.dim, cursor: 'pointer', padding: 0, fontSize: 11, lineHeight: 1 }}>✕</button>
          </span>
        );
      })}
      <div ref={boxRef} style={{ position: 'relative' }}>
        <button onClick={e => {
          // A baix de la pantalla (el moll de combat del mòbil) la llista s'obre cap amunt.
          const r = e.currentTarget.getBoundingClientRect();
          const up = window.innerHeight - r.bottom < 300 && r.top > window.innerHeight - r.bottom;
          setAt({ x: Math.max(8, Math.min(r.left, window.innerWidth - 218)), y: up ? window.innerHeight - r.top + 4 : r.bottom + 4, up });
          setOpen(o => !o);
        }}
          style={{ height: chipH, padding: '0 8px', borderRadius: 11, border: `1px dashed ${C.border}`, background: open ? tint(C.accent, 0.12) : 'transparent', color: open ? C.bright : C.dim, cursor: 'pointer', fontSize: FS.xs, fontWeight: 600, fontFamily: 'inherit' }}>
          + Estat
        </button>
        {open && at && createPortal(
          <div ref={popRef} data-ctxmenu="1" style={{ position: 'fixed', ...(at.up ? { bottom: at.y } : { top: at.y }), left: at.x, zIndex: 10001, fontFamily: 'system-ui,sans-serif', width: 200, background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.md, boxShadow: SHADOW.float, overflow: 'hidden', transformOrigin: at.up ? 'bottom left' : 'top left', animation: 'ui-pop-in .16s cubic-bezier(.2,.8,.2,1)' }}>
            <input autoFocus={!coarse} value={q} placeholder="Cercar…" aria-label="Cercar un estat"
              onChange={e => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
              style={{ width: '100%', boxSizing: 'border-box', border: 'none', borderBottom: `1px solid ${C.border}`, outline: 'none', background: 'transparent', color: C.bright, fontSize: FS.sm, padding: '7px 9px', fontFamily: 'inherit' }} />
            <div style={{ maxHeight: 220, overflowY: 'auto', padding: 3 }}>
              {list.length === 0 && <div style={{ padding: 8, color: C.dim, fontSize: FS.xs }}>Cap estat</div>}
              {list.map((c, i) => (
                <div key={c.id} onMouseEnter={() => setSel(i)} onMouseDown={e => { e.preventDefault(); pick(c.id); }}
                  title={`${c.es} · ${c.en}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 7, padding: coarse ? '9px 8px' : '4px 6px', borderRadius: RADIUS.sm, cursor: 'pointer', fontSize: FS.sm,
                    background: i === sel ? tint(C.accent, 0.14) : 'transparent', color: i === sel ? C.bright : C.text,
                    borderTop: i === nCommon && i > 0 ? `1px solid ${C.border}` : undefined }}>
                  <span style={{ width: 18, height: 18, borderRadius: '50%', background: c.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <ConditionIcon id={c.id} size={12} color={conditionInk(c.color)} on={c.color} />
                  </span>
                  {c.label}
                </div>
              ))}
            </div>
          </div>, document.body,
        )}
      </div>
    </div>
  );
}
