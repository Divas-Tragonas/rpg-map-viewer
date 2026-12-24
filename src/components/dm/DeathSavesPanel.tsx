'use client';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { SkullIcon } from '@/components/icons';
import { C, FS, RADIUS, tint } from '@/constants';
import { useCoarsePointer } from '@/hooks/useCompact';
import { deathPhase, type DeathSaveAction } from '@/lib/rules/death-saves';
import type { Player } from '@/types';

function Pips({ label, n, color }: { label: string; n: number; color: string }) {
  return (
    <span role="img" aria-label={`${label}: ${n} de 3`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: FS.sm, color: C.text }}>
      {label}
      {[0, 1, 2].map(i => <span key={i} style={{ width: 12, height: 12, boxSizing: 'border-box', border: `2px solid ${i < n ? color : C.dim}`, background: i < n ? color : 'transparent' }} />)}
    </span>
  );
}

/**
 * Tirades de salvació contra la mort d'un jugador a 0 de vida (v7.10). El dau es tira a taula: aquí només
 * s'apunta. Surt a la columna de combat, al moll del mòbil i al menú del token. La mort sempre es confirma.
 */
export function DeathSavesPanel({ player, dead, onSave }: { player: Player; dead: boolean; onSave: (id: number, a: DeathSaveAction) => void }) {
  const coarse = useCoarsePointer();
  const phase = deathPhase(player, dead);
  if (phase === 'up' || phase === 'dead') return null;
  const d = player.deathSaves ?? { s: 0, f: 0 };
  const btn = (a: DeathSaveAction, text: string, title: string, color?: string, variant: 'tint' | 'secondary' | 'danger' = color ? 'tint' : 'secondary') => (
    <Button size="md" variant={variant} color={color} title={title} style={{ flex: '1 1 40%', minHeight: coarse ? 44 : undefined }}
      // Sense focus: si no, l'Enter de «Següent» tornaria a apuntar la mateixa tirada.
      onClick={e => { e.currentTarget.blur(); onSave(player.id, a); }}>{text}</Button>
  );
  return (
    <div data-death-saves={phase} style={{ margin: '6px 8px', padding: 8, borderRadius: RADIUS.md, border: `1px solid ${tint(C.enemy, 0.4)}`, background: tint(C.enemy, 0.07), display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: FS.md, fontWeight: 700, color: C.bright }}>
        <SkullIcon size={13} /> {phase === 'stable' ? 'Estable: ja no tira' : phase === 'confirm' ? 'Tres fallades' : 'Salvació contra la mort'}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
        <Pips label="Èxits" n={d.s} color={C.ok} />
        <Pips label="Fallades" n={d.f} color={C.enemy} />
      </div>
      {phase === 'dying' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {btn('ok', 'Èxit · 10 o més', 'Ha tret 10 o més', C.ok)}
          {btn('ko', 'Fallada · 9 o menys', 'Ha tret 9 o menys', C.enemy)}
          {btn('nat20', '20 natural', "S'aixeca amb 1 punt de vida")}
          {btn('nat1', '1 natural', 'Compta com dues fallades')}
          {btn('stable', 'Estabilitzar', 'Un company el salva (Medicina CD 10, Spare the Dying…): inconscient, però ja no tira')}
        </div>
      )}
      {phase === 'confirm' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {btn('die', 'Confirmar la mort', 'Surt amb la X, perd la visió i se li salta el torn', undefined, 'danger')}
          {btn('spare', 'Encara no', 'Treu una fallada')}
        </div>
      )}
      {phase !== 'confirm' && <div style={{ fontSize: FS.xs, color: C.dim }}>{phase === 'stable' ? "Una cura l'aixeca. Un cop el fa tornar a tirar." : "Els cops d'atacs i màgies apunten la fallada sols."}</div>}
    </div>
  );
}
