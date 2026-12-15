'use client';
import React, { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { X } from '@/components/icons';
import { C, FS, RADIUS, tint } from '@/constants';
import { anchoredBox, phoneSheet } from '@/components/dm/ContextMenuOverlay';
import { useSwipeDismiss } from '@/hooks/useSwipe';
import { useCoarsePointer } from '@/hooks/useCompact';
import { RollGuide } from '@/components/dm/RollGuide';
import { DAMAGE_TYPES, type DamageType } from '@/lib/characters';

/**
 * Targeta de resolució (v6.10): **una sola** per a atacs, poders i conjurs. Abans hi havia dos
 * pop-ups (`DamagePopup`, `SpellEffectPopup`) amb la mateixa idea —resoldre una acció sobre uns
 * objectius— i dues gramàtiques: camps de mides diferents, botons diferents, i l'atac no podia posar
 * estats. Ara tots dos són aquesta closca amb les mateixes peces, de dalt a baix:
 *
 *  1. Capçalera: icona, «Javalina → Goblin 1» o «Mans ardents · 3 afectats», ✕.
 *  2. Xifres clau en xips (`facts`): «toca amb 10+», «CD 13 DES», «1d6+3 perforant», «avantatge…».
 *  3. Guia de tirada (`RollGuide`), plegada per defecte (els números ja són als xips).
 *  4. Files de dany o cura (`AmountRow`) i Crític (`CritToggle`).
 *  5. Una fila per objectiu (`TargetRow`): resultat «−7 · 7→0», «supera», estats i empenta.
 *  6. Peu: Aplicar ↵ · Només l'efecte (si n'hi ha) · Cancel·lar.
 *
 * Al costat del token a l'escriptori i en full de baix al mòbil dret (`anchoredBox`), amb lliscar
 * avall per tancar. Enter aplica i Esc tanca (en fase de captura, abans que les dreceres globals).
 */
export function ResolveCard({ anchor, estH, icon, title, facts = [], guide, onApply, onClose, applyDisabled, onCastOnly, children }: {
  anchor: { l: number; r: number; t: number; b: number };
  /** Alçada aproximada, per centrar-la respecte del token a l'escriptori. */
  estH: number;
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** Xifres clau (les línies buides no surten). */
  facts?: (string | null | undefined | false)[];
  guide?: { steps: (string | null | undefined | false)[]; notes?: (string | null | undefined | false)[] };
  onApply: () => void;
  onClose: () => void;
  applyDisabled?: boolean;
  /** Conjurs: llançar l'efecte sense tocar vida ni estats. */
  onCastOnly?: () => void;
  children: React.ReactNode;
}) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  // Esc tanca també si el focus ja no és a la targeta (el DM ha clicat el mapa).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const phone = !!phoneSheet();
  const sd = useSwipeDismiss('down', onClose, { enabled: phone });
  const f = facts.filter((x): x is string => !!x);

  return (
    <div data-ctxmenu="1" data-resolve-card="1"
      onMouseDown={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!applyDisabled) onApply(); } }}
      style={{ ...anchoredBox(anchor, estH), padding: 10, display: 'flex', flexDirection: 'column', gap: 8, ...sd.style }}>
      <div {...sd.handlers} style={{ display: 'flex', flexDirection: 'column', gap: 6, touchAction: phone ? 'none' : undefined }}>
        {phone && <span aria-hidden style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, background: C.border, marginTop: -2 }} />}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {icon}
          <span style={{ flex: 1, minWidth: 0, fontSize: FS.md, color: C.bright, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          <Button size="sm" variant="ghost" title="Cancel·lar (Esc)" aria-label="Tancar" onClick={onClose}><X size={12} /></Button>
        </div>
        {f.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {f.map((t, i) => (
              <span key={i} style={{ fontSize: FS.sm, fontWeight: i === 0 ? 700 : 600, color: i === 0 ? C.bright : C.text, padding: '2px 8px', borderRadius: RADIUS.pill, background: i === 0 ? tint(C.accent, 0.14) : C.dark, border: `1px solid ${i === 0 ? tint(C.accent, 0.4) : C.border}` }}>{t}</span>
            ))}
          </div>
        )}
      </div>
      {guide && <RollGuide steps={guide.steps} notes={guide.notes} />}
      {children}
      <div style={{ display: 'flex', gap: 6 }}>
        <Button variant="primary" disabled={applyDisabled} onClick={onApply} style={{ flex: 1 }}>Aplicar ↵</Button>
        {onCastOnly && <Button variant="secondary" onClick={onCastOnly} title="Llança l'efecte sense tocar vida ni estats">{"Només l'efecte"}</Button>}
        <Button variant="ghost" onClick={onClose} title="Cancel·lar (Esc)">Cancel·lar</Button>
      </div>
    </div>
  );
}

const field = (coarse: boolean): React.CSSProperties => ({
  height: coarse ? 38 : 30, boxSizing: 'border-box', background: C.bg, border: `1px solid ${C.border}`,
  borderRadius: RADIUS.sm, padding: '0 8px', color: C.bright, fontSize: FS.lg, outline: 'none',
});

/** Casella amb text, de la mateixa mida a totes les files de la targeta. */
export function Check({ on, onChange, children, title, color, autoFocus, disabled }: {
  on: boolean; onChange: (v: boolean) => void; children?: React.ReactNode; title?: string; color?: string; autoFocus?: boolean; disabled?: boolean;
}) {
  const coarse = useCoarsePointer();
  return (
    <label title={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: FS.sm, color: on ? (color ?? C.bright) : C.dim, cursor: disabled ? 'default' : 'pointer', minHeight: coarse ? 32 : undefined, flexShrink: 0 }}>
      <input type="checkbox" checked={on} disabled={disabled} autoFocus={autoFocus} onChange={e => onChange(e.target.checked)}
        style={{ width: coarse ? 20 : 14, height: coarse ? 20 : 14, margin: 0, accentColor: C.accent }} />
      {children}
    </label>
  );
}

/** Crític: es doblen els daus que cal tirar (els números els escriu el DM). */
export function CritToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <Check on={on} onChange={onChange} title="Crític: els daus que cal tirar es doblen (els números els escrius tu)">Crític</Check>;
}

/**
 * Una fila de dany o de cura: el que han tret els daus (el placeholder diu quins) i el tipus.
 * `optional`: dany extra que el DM marca (sneak attack, verí…), amb casella i etiqueta.
 */
export function AmountRow({ value, onValue, placeholder, type, onType, heal, label, optional, autoFocus, trailing }: {
  value: string; onValue: (v: string) => void; placeholder: string;
  type?: DamageType | ''; onType?: (t: DamageType | '') => void;
  heal?: boolean; label?: string;
  optional?: { on: boolean; onToggle: (v: boolean) => void };
  autoFocus?: boolean; trailing?: React.ReactNode;
}) {
  const coarse = useCoarsePointer();
  const fs = field(coarse);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: optional && !optional.on ? 0.55 : 1 }}>
      {optional && <Check on={optional.on} onChange={optional.onToggle} title="Afegir aquest dany" />}
      <input autoFocus={autoFocus && !coarse} inputMode="numeric" placeholder={placeholder} value={value} aria-label={heal ? 'Cura' : 'Dany'}
        onFocus={() => { if (optional && !optional.on) optional.onToggle(true); }}
        onChange={e => { onValue(e.target.value.replace(/[^\d]/g, '')); if (optional && !optional.on) optional.onToggle(true); }}
        style={{ ...fs, width: 80, fontWeight: 700, textAlign: 'center', color: heal ? C.ok : C.bright }} />
      {onType && (
        <select value={type ?? ''} onChange={e => onType(e.target.value as DamageType | '')} aria-label="Tipus de dany"
          style={{ ...fs, flex: 1, minWidth: 0, fontSize: FS.md }}>
          <option value="">Sense tipus</option>
          {DAMAGE_TYPES.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      )}
      {label && <span style={{ fontSize: FS.xs, color: C.dim, maxWidth: 70, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={label}>{label}</span>}
      {trailing}
    </div>
  );
}

/**
 * Una fila per objectiu: (casella d'inclòs) nom, (supera la salvació) i el resultat «−7 · 7→0».
 * A sota, els estats, l'empenta, el benefici o els motius del canvi de dany (`children`, `reasons`).
 */
export function TargetRow({ name, include, save, result, reasons, children, first }: {
  name: string;
  include?: { on: boolean; onChange: (v: boolean) => void; autoFocus?: boolean };
  save?: { on: boolean; onChange: (v: boolean) => void; text: string; title?: string };
  result?: { sign: '−' | '+'; amount: number; hp: number; after: number; warn?: boolean } | null;
  reasons?: string[];
  children?: React.ReactNode;
  first?: boolean;
}) {
  const off = include && !include.on;
  return (
    <div style={{ borderTop: first ? undefined : `1px solid ${C.border}`, paddingTop: first ? 0 : 6, opacity: off ? 0.45 : 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: FS.md }}>
        {include && <Check on={include.on} onChange={include.onChange} title="Afectat" autoFocus={include.autoFocus} />}
        <span style={{ flex: 1, minWidth: 0, color: C.bright, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        {save && <Check on={save.on} onChange={save.onChange} title={save.title} color={C.ok}>{save.text}</Check>}
        {result && (
          <span style={{ fontSize: FS.sm, color: C.dim, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            {result.sign}<b style={{ fontSize: FS.lg, color: result.warn ? C.warn : C.bright }}>{result.amount}</b> · {result.hp}→<b style={{ color: result.after === 0 ? C.enemy : C.text }}>{result.after}</b>
          </span>
        )}
      </div>
      {!off && children && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', marginLeft: include ? 24 : 0 }}>{children}</div>}
      {!off && reasons && reasons.length > 0 && <div style={{ marginLeft: include ? 24 : 0, fontSize: FS.xs, color: C.warn }}>{reasons.join(' · ')}</div>}
    </div>
  );
}

/** Xip commutable d'una fila d'objectiu (estat proposat, empenta). */
export function RowChip({ on, onClick, disabled, title, color = C.accent, strike, children }: {
  on: boolean; onClick: () => void; disabled?: boolean; title?: string; color?: string; strike?: boolean; children: React.ReactNode;
}) {
  const coarse = useCoarsePointer();
  return (
    <button type="button" disabled={disabled} onClick={onClick} title={title}
      style={{ fontSize: FS.xs, padding: coarse ? '6px 10px' : '2px 7px', borderRadius: 12, cursor: disabled ? 'default' : 'pointer',
        textDecoration: strike ? 'line-through' : undefined,
        border: `1px solid ${on ? color : C.border}`, background: on ? tint(color, 0.2) : 'transparent', color: on ? C.bright : C.dim }}>
      {children}
    </button>
  );
}
