'use client';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { CheckIcon, X } from '@/components/icons';
import { C, FS, RADIUS, SHADOW, tint } from '@/constants';

/**
 * Primers passos (v5.77): el camí mapa → jugadors → TV, que abans no sortia enlloc. Una targeta
 * petita a baix al centre del mapa amb els tres passos; cadascun es marca sol quan passa
 * (hi ha mapa, hi ha jugadors, hi ha una pantalla de jugadors oberta) i porta l'única acció que
 * cal. Quan els tres estan fets, o el DM la tanca, no torna a sortir (`rpg_first_steps_done`).
 * Patró: la checklist d'onboarding de Notion, Linear o Figma.
 */
export function FirstSteps({ hasMap, hasPlayers, hasScreen, onAddParty, onOpenScreen, onClose }: {
  hasMap: boolean; hasPlayers: boolean; hasScreen: boolean;
  onAddParty: () => void; onOpenScreen: () => void; onClose: () => void;
}) {
  const steps: { label: string; done: boolean; action?: React.ReactNode }[] = [
    { label: 'Mapa', done: hasMap },
    { label: 'Jugadors', done: hasPlayers, action: <Button size="sm" variant="primary" onClick={onAddParty}>Afegir el grup</Button> },
    { label: 'Pantalla de la TV', done: hasScreen, action: <Button size="sm" variant="primary" onClick={onOpenScreen}>Obrir-la</Button> },
  ];
  // Només el primer pas pendent porta el botó: un sol «què faig ara».
  const next = steps.findIndex(s => !s.done);
  return (
    <div role="region" aria-label="Primers passos"
      style={{
        position: 'absolute', left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: 14,
        display: 'flex', alignItems: 'center', gap: 14, padding: '8px 10px 8px 14px', maxWidth: 'calc(100% - 24px)',
        background: C.float, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.float,
      }}>
      {steps.map((s, i) => (
        <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' }}>
          <span style={{
            width: 18, height: 18, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            fontSize: FS.xs, fontWeight: 700,
            background: s.done ? tint(C.ok, 0.2) : i === next ? tint(C.accent, 0.2) : 'transparent',
            border: `1px solid ${s.done ? C.ok : i === next ? C.accent : C.border}`,
            color: s.done ? C.ok : i === next ? C.accent : C.dim,
          }}>{s.done ? <CheckIcon size={11} /> : i + 1}</span>
          <span style={{ fontSize: FS.sm, fontWeight: i === next ? 700 : 500, color: s.done ? C.dim : C.bright, textDecoration: s.done ? 'line-through' : 'none' }}>{s.label}</span>
          {i === next && s.action}
        </div>
      ))}
      <button onClick={onClose} aria-label="Amagar els primers passos" title="Amagar"
        style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', padding: 4, display: 'flex' }}>
        <X size={14} />
      </button>
    </div>
  );
}
