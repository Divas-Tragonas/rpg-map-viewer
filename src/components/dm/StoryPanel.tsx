'use client';
import React, { useMemo, useState } from 'react';
import { C, FS, RADIUS, SHADOW } from '@/constants';
import { X } from '@/components/icons';
import { useCompactLayout } from '@/hooks/useCompact';
import type { StoryActions } from '@/hooks/useStory';
import { useJsonStore } from '@/lib/localStore';
import { journalStore } from '@/lib/journal';
import { modulesStore } from '@/lib/modules';
import { ModuleView } from './ModuleView';
import { ModuleLibrary } from './ModuleLibrary';
import { JournalView } from './JournalView';
import { RAIL_W } from '@/components/dm/RightRail';
import { Sheet, type SheetState } from '@/components/ui/Sheet';

export type StoryTab = 'modul' | 'moduls' | 'diari';

const TABS: [StoryTab, string][] = [['modul', 'Escena'], ['moduls', 'Escenes'], ['diari', 'Diari']];

/** Alçada de la barra superior més el marge: el panell queda sota el zoom i la càmera del mapa. */
const TOP = 56;
export const STORY_PANEL_W = 380;
/* zIndex 11: per sota de la barra de torns (12), perquè els seus globus («Finalitzar el combat?») es vegin sobre el panell. */
/** Espai que ocupa la barra de torns a baix de l'escenari (les files de xips + el marge). */
const TURN_BAR_GAP = 104;

/**
 * «Història»: el mòdul que s'està jugant (disparador, textos per llegir, enemics, sortides…),
 * la biblioteca de mòduls importats i el diari de la sessió. Va a la dreta del mapa, sota el
 * zoom, i és DM-only (no es sincronitza res).
 */
export function StoryPanel({ tab, onTab, onClose, story, notify, noteFocus, onGoLibrary, avoidTurnBar, bottomGap = 0 }: {
  tab: StoryTab;
  onTab: (t: StoryTab) => void;
  onClose: () => void;
  story: StoryActions;
  notify: (text: string, kind?: 'error' | 'warn' | 'info') => void;
  /** Canvia cada cop que el DM prem N: el camp de nota del diari agafa el focus. */
  noteFocus: number;
  onGoLibrary: () => void;
  /** Hi ha combat a la vista: el panell s'acaba on comença la barra de torns (si no, en tapa els botons). */
  avoidTurnBar: boolean;
  /** Mòbil sense combat: el botó «Iniciar combat» flota a baix i el panell no hi ha d'arribar. */
  bottomGap?: number;
}) {
  const compact = useCompactLayout();
  // Al mòbil la barra d'eines és horitzontal a dalt (`top: 56`): el panell hi va a sota.
  const top = compact ? 112 : TOP;
  const lib = useJsonStore(modulesStore);
  const journal = useJsonStore(journalStore);
  const active = lib.active ? lib.library[lib.active] : undefined;
  // «+ Nou mòdul» des de l'estat buit: obre la biblioteca amb el formulari ja obert.
  const [newPending, setNewPending] = useState(false);
  // Mòbil (v6.09): full inferior lliscable (`Sheet`). Avall = plegat (només les pestanyes, el mapa
  // sencer es toca), avall un altre cop = tancat. En col·locar enemics, començar un diàleg o
  // tornar a posar un moment, es plega sol perquè el DM vegi el mapa.
  const [snap, setSnap] = useState<SheetState>('open');
  const storyHere = useMemo<StoryActions>(() => compact ? {
    ...story,
    placeFoes: (...a) => { story.placeFoes(...a); setSnap('peek'); },
    playDialog: (...a) => { story.playDialog(...a); setSnap('peek'); },
    fireCapsule: (...a) => { const r = story.fireCapsule(...a); setSnap('peek'); return r; },
  } : story, [compact, story]);
  const pickTab = (t: StoryTab) => { onTab(t); setSnap('open'); };

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '0 6px 0 12px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
      <span style={{ color: C.bright, fontWeight: 700, fontSize: FS.md, marginRight: 8, whiteSpace: 'nowrap' }}>Aventura</span>
      <div role="tablist" style={{ display: 'flex' }}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => pickTab(id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: compact ? '12px 9px 10px' : '10px 9px 8px', border: 'none', background: 'transparent',
              borderBottom: `2px solid ${tab === id ? C.accent : 'transparent'}`, color: tab === id ? C.accent : C.dim,
              fontSize: FS.sm, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
            }}>
            {label}
            {id === 'diari' && journal.current.entries.length > 0 && <span style={{ color: C.dim, fontWeight: 500 }}>{journal.current.entries.length}</span>}
          </button>
        ))}
      </div>
      <span style={{ flex: 1 }} />
      <button onClick={onClose} aria-label="Tancar el panell" title="Tancar" className="ui-close"
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dim, padding: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <X size={14} />
      </button>
    </div>
  );
  const body = (
    <>
      {tab === 'modul' && <ModuleView mod={active} lib={lib} story={storyHere} onGoLibrary={onGoLibrary}
        onNew={() => { setNewPending(true); onTab('moduls'); }} />}
      {tab === 'moduls' && <ModuleLibrary lib={lib} story={storyHere} onOpened={() => onTab('modul')}
        startNew={newPending} onStartNewHandled={() => setNewPending(false)} />}
      {tab === 'diari' && <JournalView journal={journal} lib={lib} story={storyHere} notify={notify} noteFocus={noteFocus} />}
    </>
  );

  if (compact) {
    return (
      <Sheet modal={false} header={header} state={snap} onStateChange={setSnap} onClose={onClose} maxHeight="50dvh" bottom={bottomGap}>
        {body}
      </Sheet>
    );
  }
  return (
    <div role="dialog" aria-label="Aventura"
      style={{
        position: 'absolute', top, right: 12 + RAIL_W, zIndex: 11, width: STORY_PANEL_W, maxWidth: 'calc(100% - 24px)',
        maxHeight: `calc(100% - ${top + 12 + (avoidTurnBar ? TURN_BAR_GAP : bottomGap)}px)`, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: C.float, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.float,
      }}>
      {header}
      {body}
    </div>
  );
}
