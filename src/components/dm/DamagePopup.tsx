'use client';
import React, { useState } from 'react';
import { C, FS } from '@/constants';
import { critDice, rollsText, type DamageRoll, type DamageType } from '@/lib/characters';
import { applyDefenses, damageLabel, type Defenses } from '@/lib/rules/damage';
import { advLine, advShort, hitLine, hitShort } from '@/lib/rules/roll-guide';
import { ResolveCard, AmountRow, CritToggle, Check, TargetRow } from '@/components/dm/ResolveCard';
import { ConditionChips } from '@/components/ui/ConditionChips';
import type { DamagePrompt } from '@/types';

/** Alçada aproximada del pop-up, per centrar-lo respecte del token (com el menú del token). */
const POPUP_H = 280;

/** Una fila de dany del pop-up: el que ha tret el DM d'una tirada, amb el seu tipus. */
interface Part { raw: string; type: DamageType | ''; dice: string; label?: string; optional: boolean; on: boolean }

/** Un tros del dany aplicat (per a l'historial): tirat, final, tipus i el perquè del canvi. */
export interface DamagePart { rolled: number; final: number; type?: DamageType; label?: string; reasons: string[] }

function partsFrom(prompt: DamagePrompt): Part[] {
  const main: DamageRoll[] = prompt.rolls?.length ? prompt.rolls : [{ dice: '', type: prompt.damageType }];
  return [
    ...main.map(r => ({ raw: '', type: (r.type ?? '') as DamageType | '', dice: r.dice, label: r.label, optional: false, on: true })),
    ...(prompt.riders ?? []).map(r => ({ raw: '', type: (r.type ?? main[0]?.type ?? '') as DamageType | '', dice: r.dice, label: r.label, optional: true, on: false })),
  ];
}

/** Text curt dels trossos per a l'historial: «14 perforant + 4 verí (resistent a verí: la meitat)». */
export function partsText(parts: readonly DamagePart[]): string {
  return parts.map(p => {
    const t = p.type ? ` ${damageLabel(p.type)}` : '';
    const lbl = p.label ? ` (${p.label})` : '';
    const why = p.reasons.length ? ` (${p.rolled} tirat · ${p.reasons.join(', ').toLowerCase()})` : '';
    return `${p.final}${t}${lbl}${why}`;
  }).join(' + ');
}

/**
 * Resolució d'un atac (targeta de resolució comuna, `ResolveCard`, v6.10): s'obre al costat del token
 * objectiu en clicar-lo mentre s'apunta un atac. Xifres clau a dalt (què cal treure al d20, daus de
 * dany), una fila per tipus de dany (principal, extres i opcionals que el DM marca) i la fila de
 * l'objectiu amb el resultat segons les seves defenses i **«+ Estat»** (si toca, queda tombat…).
 * Enter aplica (un sol pas de desfer el dany), Esc cancel·la. Els atacs compten com a armes NO màgiques.
 */
export function DamagePopup({ prompt, target, adv = [], dis = [], endInvis, onApply, onClose }: {
  prompt: DamagePrompt;
  target: { name: string; hp: number; hpMax: number; defenses?: Defenses; ac?: number; conditions?: string[] };
  /** Motius d'avantatge i de desavantatge de l'atac (per a la guia). */
  adv?: string[]; dis?: string[];
  /** L'atacant és invisible: atacar acaba la Invisibilitat (no la superior ni la natural). */
  endInvis?: { name: string; defaultOn: boolean };
  /** Dany final total i els trossos (per a l'historial), i els estats que se li posen. */
  onApply: (amount: number, info: { rolled: number; reasons: string[]; type?: DamageType; parts: DamagePart[]; endInvis?: boolean; addConditions: string[]; crit?: boolean }) => void;
  onClose: () => void;
}) {
  const [parts, setParts] = useState<Part[]>(() => partsFrom(prompt));
  const [crit, setCrit] = useState(false);
  const [endInv, setEndInv] = useState(!!endInvis?.defaultOn);
  const [conds, setConds] = useState<string[]>([]);
  const setPart = (i: number, patch: Partial<Part>) => setParts(ps => ps.map((p, j) => j === i ? { ...p, ...patch } : p));
  const live = parts.filter(p => p.on && p.raw.trim() !== '');
  const results: DamagePart[] = live.map(p => {
    const rolled = Math.max(0, parseInt(p.raw) || 0);
    const r = applyDefenses(rolled, p.type || undefined, target.defenses, false);
    return { rolled, final: r.final, type: p.type || undefined, label: p.optional ? p.label : undefined, reasons: r.reasons };
  });
  const total = results.reduce((s, r) => s + r.final, 0);
  const rolledTotal = results.reduce((s, r) => s + r.rolled, 0);
  const hpAfter = Math.max(0, target.hp - total);
  const addConditions = conds.filter(c => !(target.conditions ?? []).includes(c) && !target.defenses?.conditionImmunities?.includes(c));
  // Sense dany però amb un estat (una empenta que tomba) també s'aplica.
  const can = live.length > 0 || addConditions.length > 0;
  const apply = () => {
    if (!can) return;
    onApply(total, { rolled: rolledTotal, reasons: results.flatMap(r => r.reasons), type: results[0]?.type, parts: results, endInvis: !!endInvis && endInv, addConditions, crit });
  };

  const fixed = parts.filter(p => !p.optional);
  const dmgRolls = fixed.filter(p => p.dice).map(p => ({ dice: p.dice, type: p.type || undefined }));
  const dmgText = rollsText(dmgRolls, crit);
  const opt = parts.filter(p => p.optional);
  const disAll = [...dis, ...(prompt.longRange ? ['abast llarg'] : [])];
  const firstFixed = parts.findIndex(p => !p.optional);
  return (
    <ResolveCard anchor={prompt.anchor} estH={POPUP_H} onClose={onClose} onApply={apply} applyDisabled={!can}
      title={<>⚔ {prompt.label} → {target.name}</>}
      facts={[hitShort(prompt.bonus, target.ac), dmgText && `${dmgText}${crit ? ' (crític)' : ''}`, advShort(adv, disAll)]}
      guide={{
        steps: [
          hitLine(prompt.bonus, target.ac),
          advLine(adv, disAll),
          dmgText ? `Si toca, tira el dany: ${dmgText}${crit ? ' (crític)' : ''}` : 'Si toca, tira el dany de l\'arma',
          opt.length ? `Si escau, afegeix-hi: ${rollsText(opt.map(p => ({ dice: p.dice, label: p.label })), crit)}` : null,
        ],
        notes: [
          dmgText && !crit ? `Un 20 al dau = crític: dobla els daus (${rollsText(dmgRolls, true)})` : null,
          'Un 1 al dau falla sempre',
        ],
      }}>
      {parts.map((p, i) => (
        <AmountRow key={i} value={p.raw} onValue={v => setPart(i, { raw: v })} autoFocus={i === firstFixed}
          placeholder={p.dice ? (crit ? critDice(p.dice) : p.dice) : 'Dany'}
          type={p.type} onType={t => setPart(i, { type: t })} label={p.label}
          optional={p.optional ? { on: p.on, onToggle: v => setPart(i, { on: v }) } : undefined}
          trailing={i === firstFixed ? <CritToggle on={crit} onChange={setCrit} /> : undefined} />
      ))}
      <TargetRow first name={target.name}
        result={target.hpMax > 0 && live.length ? { sign: '−', amount: total, hp: target.hp, after: hpAfter, warn: total !== rolledTotal } : null}
        reasons={results.filter(r => r.reasons.length).map(r => `${r.type ? `${damageLabel(r.type)}: ` : ''}${r.reasons.join(', ')} → ${r.final}`)}>
        <span style={{ fontSize: FS.xs, color: C.dim }}>Si toca, queda:</span>
        <ConditionChips active={conds} onToggle={id => setConds(cs => cs.includes(id) ? cs.filter(c => c !== id) : [...cs, id])} />
      </TargetRow>
      {endInvis && (
        <Check on={endInv} onChange={setEndInv} title="L'encanteri Invisibilitat s'acaba quan ataca o llança un conjur. La Invisibilitat superior i la natural (caçador invisible) no">
          S&apos;acaba la invisibilitat de {endInvis.name}
        </Check>
      )}
    </ResolveCard>
  );
}
