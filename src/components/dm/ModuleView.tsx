'use client';
import React, { useState } from 'react';
import { C, FS, RADIUS, FONT_SERIF, tint } from '@/constants';
import { Button } from '@/components/ui/Button';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { BookIcon, CheckIcon, ChevronDown, ChevronRight, PlayIcon, ScrollIcon, SpeechIcon, SwordsIcon } from '@/components/icons';
import type { StoryActions } from '@/hooks/useStory';
import { templateForFoe } from '@/hooks/useStory';
import { STATUS_LABEL, type ModulesData, type StoredModule } from '@/lib/modules';
import { ModuleCapsules } from './ModuleCapsules';
import { useCompactLayout } from '@/hooks/useCompact';

const label: React.CSSProperties = { fontSize: FS.xs, color: C.dim, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' };
const row: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: RADIUS.md,
  background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}`,
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={label}>{title}</span>
      {children}
    </div>
  );
}

/** Comprimeix un text llarg per a la fila (el sencer es veu al Revelador). */
const preview = (t: string, n = 110) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n).trimEnd()}…` : s; };

const kindIcon: React.CSSProperties = { display: 'flex', color: C.dim, flexShrink: 0, paddingTop: 2 };
/** El botó ▶ de cada moment: el verb va al nom accessible i al `title`. */
const PlayBtn = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button size="sm" onClick={onClick} title={label} aria-label={label} style={{ width: 30, padding: 0, flexShrink: 0 }}>
    <PlayIcon size={11} />
  </Button>
);

/** L'escena activa: tot el que cal tenir a mà mentre es juga. */
export function ModuleView({ mod, lib, story, onGoLibrary, onNew }: {
  mod: StoredModule | undefined; lib: ModulesData; story: StoryActions; onGoLibrary: () => void; onNew: () => void;
}) {
  const [notesOpen, setNotesOpen] = useState(false);
  // Mòbil: el full és baix (50dvh), així que tot més junt i el títol més petit.
  const compact = useCompactLayout();
  if (!mod) {
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
        {/* Estat buit amb una sola acció (v5.75). Importar és al botó Importar de la barra. */}
        <span style={{ color: C.text, fontSize: FS.md, lineHeight: 1.45 }}>
          {lib.order.length ? 'Cap escena oberta.' : 'Encara no hi ha cap escena.'}
        </span>
        {lib.order.length
          ? <Button size="md" onClick={onGoLibrary}><BookIcon size={13} /> Triar-ne un</Button>
          : <Button size="md" variant="primary" onClick={onNew}>+ Nova escena</Button>}
      </div>
    );
  }
  const p = mod.pack;
  const meta = [p.kind, p.level ? `Nivell ${p.level}` : null, p.duration].filter(Boolean).join(' · ');
  return (
    <ScrollArea style={{ flex: 1, minHeight: 0 }}>
      <div style={{ padding: compact ? '8px 10px 12px' : 12, display: 'flex', flexDirection: 'column', gap: compact ? 10 : 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 2 : 4 }}>
          <span style={{ fontFamily: FONT_SERIF, fontSize: compact ? 16 : 19, fontWeight: 600, color: C.bright, lineHeight: 1.2 }}>{p.title}</span>
          <span style={{ fontSize: FS.xs, color: C.dim }}>
            {STATUS_LABEL[mod.status]}{meta ? ` · ${meta}` : ''}{p.quests.length ? ` · ${p.quests.join(', ')}` : ''}
          </span>
        </div>

        {p.trigger && <Section title="Disparador"><span style={{ fontSize: FS.md, color: C.text, lineHeight: 1.45 }}>{p.trigger}</span></Section>}

        {p.scene.length > 0 && (
          <Section title="Descripció">
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 3, color: C.text, fontSize: FS.md, lineHeight: 1.4 }}>
              {p.scene.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </Section>
        )}

        {/* Moments (v5.90): el que es llegeix, es col·loca o es parla, en una sola llista amb ▶.
            La icona de l'esquerra diu de quin tipus és. */}
        {(p.readAloud.length > 0 || p.foes.length > 0 || p.dialogs.length > 0) && (
          <Section title="Moments">
            {p.readAloud.map(r => (
              <div key={r.id} style={{ ...row, alignItems: 'flex-start' }}>
                <span style={kindIcon}><ScrollIcon size={13} /></span>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: FS.sm, fontWeight: 700, color: C.bright }}>{r.label}</span>
                  <span style={{ fontSize: FS.sm, color: C.dim, fontFamily: FONT_SERIF, lineHeight: 1.4 }}>{preview(r.text)}</span>
                </div>
                <PlayBtn label="Llegir (a la Narració)" onClick={() => story.readAloud(r.text)} />
              </div>
            ))}
            {p.foes.map((f, i) => (
              <div key={`f${i}`} style={row}>
                <span style={kindIcon}><SwordsIcon size={13} /></span>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span style={{ fontSize: FS.md, fontWeight: 700, color: C.bright }}>{f.count}× {f.name ?? templateForFoe(f).name}</span>
                  {f.note && <span style={{ fontSize: FS.xs, color: C.dim, lineHeight: 1.35 }}>{f.note}</span>}
                </div>
                <PlayBtn label="Col·locar al mapa" onClick={() => story.placeFoes([f], p.title)} />
              </div>
            ))}
            {p.foes.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => story.placeFoes(p.foes, p.title)} style={{ alignSelf: 'flex-end' }}>Col·locar tots els enemics</Button>
            )}
            {p.dialogs.map(dl => (
              <div key={dl.id} style={row}>
                <span style={kindIcon}><SpeechIcon size={13} /></span>
                <span style={{ flex: 1, minWidth: 0, fontSize: FS.md, fontWeight: 700, color: C.bright, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dl.title}</span>
                <PlayBtn label="Començar el diàleg" onClick={() => story.playDialog(dl)} />
              </div>
            ))}
          </Section>
        )}

        <ModuleCapsules moduleId={p.id} story={story} />

        {p.npcs.length > 0 && (
          <Section title="PNJ i llocs">
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 3, color: C.text, fontSize: FS.md, lineHeight: 1.4 }}>
              {p.npcs.map((n, i) => <li key={i}><b style={{ color: C.bright }}>{n.name}</b>{n.note ? ` — ${n.note}` : ''}</li>)}
            </ul>
          </Section>
        )}

        {p.exits.length > 0 && (
          <Section title="Sortides">
            {p.exits.map(ex => {
              const target = ex.to ? lib.library[ex.to] : undefined;
              const missing = !!ex.to && !target;
              return (
                <div key={ex.id} style={row}>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <span style={{ fontSize: FS.md, fontWeight: 700, color: C.bright }}>{ex.label}</span>
                    <span style={{ fontSize: FS.xs, color: missing ? C.warn : C.dim, lineHeight: 1.35 }}>
                      {target ? `→ ${target.pack.title}` : missing ? `→ ${ex.to} (no està importat)` : ex.text ?? ''}
                    </span>
                  </div>
                  <Button size="sm" onClick={() => story.takeExit(p.id, ex)} title="Acaba aquesta escena i passa a la següent">
                    Anar-hi <ChevronRight size={11} />
                  </Button>
                </div>
              );
            })}
          </Section>
        )}

        {p.dmNotes && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button onClick={() => setNotesOpen(v => !v)} aria-expanded={notesOpen}
              style={{ ...label, display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
              {notesOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />} Notes del DM
            </button>
            {notesOpen && (
              <div style={{ fontSize: FS.md, color: C.text, lineHeight: 1.45, whiteSpace: 'pre-wrap', padding: '8px 10px', borderRadius: RADIUS.md, background: tint(C.accent, 0.05), border: `1px solid ${C.border}` }}>
                {p.dmNotes}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', paddingTop: 4, borderTop: `1px solid ${C.border}` }}>
          {p.notionUrl ? <a href={p.notionUrl} target="_blank" rel="noreferrer" style={{ fontSize: FS.xs, color: C.dim }}>Obrir a Notion</a> : <span />}
          <Button size="sm" variant={mod.status === 'jugat' ? 'ghost' : 'secondary'} disabled={mod.status === 'jugat'} onClick={() => story.finish(p.id)}>
            <CheckIcon size={11} /> {mod.status === 'jugat' ? 'Jugat' : 'Marcar com a jugat'}
          </Button>
        </div>
      </div>
    </ScrollArea>
  );
}
