'use client';
import React, { useRef, useState } from 'react';
import { VolumeIcon, VolumeOffIcon, PenLine, PlusIcon, X, RotateCcw, Upload } from '@/components/icons';
import { Button, IconButton } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { C, FS, RADIUS, tint } from '@/constants';
import { useCompact } from '@/hooks/useCompact';
import { useSfxSettings } from '@/hooks/useSfx';
import { AUTOS, SOUNDS } from '@/lib/audio/sfx-catalog';
import {
  addCustomSound, addToBoard, getSfxSettings, playSfx, removeFromBoard, replaceWithFile, restoreOriginal, soundMeta, updateSfx,
  type SfxSettings,
} from '@/lib/audio/sfx';
import { BarButton, Label, Popover } from './TopBarParts';

const sectionTitle: React.CSSProperties = { fontSize: FS.xs, fontWeight: 800, color: C.dim, textTransform: 'uppercase', letterSpacing: '.06em' };

/**
 * Botó «Sons» de la barra de dalt (v6.32): volum dels efectes, els sons que l'app fa sola i el
 * tauler de botons per tocar-ne a mà (Maj+1…9). El motor és a `lib/audio/sfx.ts`.
 */
export function SoundMenu({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const s = useSfxSettings();
  const off = s.muted || s.volume === 0;
  return (
    <div style={{ position: 'relative' }}>
      <BarButton active={open} onClick={onToggle} title={off ? 'Efectes de so (silenciats)' : 'Efectes de so'} ariaLabel="Sons">
        {off ? <VolumeOffIcon size={14} color={C.dim} /> : <VolumeIcon size={14} />}
        <Label>Sons</Label>
      </BarButton>
      {open && (
        <Popover onClose={onClose} width={400} padding={12}>
          <SoundPanel />
        </Popover>
      )}
    </div>
  );
}

/** El contingut del menú (també és la pestanya «Efectes de so» del menú Música, al mòbil). */
export function SoundPanel() {
  const s = useSfxSettings();
  const compact = useCompact();
  const [edit, setEdit] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {compact ? <span style={{ flex: 1 }} /> : <span style={{ fontSize: FS.lg, fontWeight: 700, color: C.bright, flex: 1 }}>Efectes de so</span>}
        <IconButton size={28} variant="ghost" onClick={() => updateSfx(x => ({ ...x, muted: !x.muted }))}
          aria-label={s.muted ? 'Treure el silenci' : 'Silenciar'} title={s.muted ? 'Treure el silenci' : 'Silenciar tots els efectes'}>
          {s.muted ? <VolumeOffIcon size={14} color={C.enemy} /> : <VolumeIcon size={14} />}
        </IconButton>
        <input type="range" min={0} max={100} value={s.volume} aria-label="Volum dels efectes"
          onChange={e => updateSfx(x => ({ ...x, volume: Number(e.target.value), muted: false }))}
          onPointerUp={() => void playSfx('cop')}
          style={{ width: 120, accentColor: C.accent, opacity: s.muted ? 0.4 : 1 }} />
        <span style={{ width: 24, textAlign: 'right', color: C.dim, fontSize: FS.xs, fontVariantNumeric: 'tabular-nums' }}>{s.volume}</span>
      </div>

      {/* Tauler */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ ...sectionTitle, flex: 1 }}>Tauler</span>
          {!edit && !compact && <span style={{ fontSize: FS.xs, color: C.dim }}>Maj + 1…9</span>}
          <IconButton size={24} variant="ghost" active={edit} onClick={() => setEdit(v => !v)}
            aria-label="Editar el tauler" title={edit ? 'Fet' : 'Canviar, afegir o treure sons'}>
            <PenLine size={12} />
          </IconButton>
        </div>
        {edit ? <BoardEditor s={s} onDone={() => setEdit(false)} /> : <Board s={s} onEdit={() => setEdit(true)} />}
      </div>

      {/* Automàtics */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={sectionTitle}>Sons automàtics</span>
        {AUTOS.map(a => (
          <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 30 }}>
            <span aria-hidden style={{ width: 20, textAlign: 'center', fontSize: 14 }}>{a.icon}</span>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
              <span style={{ fontSize: FS.md, color: C.text, fontWeight: 600 }}>{a.label}</span>
              <span style={{ fontSize: FS.xs, color: C.dim }}>{a.hint}</span>
            </div>
            <Switch on={s.auto[a.id]} label={a.label}
              onChange={() => updateSfx(x => ({ ...x, auto: { ...x.auto, [a.id]: !x.auto[a.id] } }))} />
          </div>
        ))}
      </div>
      <span style={{ fontSize: FS.xs, color: C.dim, lineHeight: 1.5 }}>
        Sonen en aquest aparell, damunt de la música (que baixa un moment amb els sons forts). Són sons lliures (CC0): es poden emetre a Twitch.
      </span>
    </div>
  );
}

function Tile({ id, index, s, onClick, onContext, children, dim }: {
  id: string; index: number; s: SfxSettings; onClick: () => void; onContext?: (e: React.MouseEvent) => void; children?: React.ReactNode; dim?: boolean;
}) {
  const m = soundMeta(id, s);
  const compact = useCompact();
  const [hit, setHit] = useState(0);
  if (!m) return null;
  return (
    <button type="button" onClick={() => { setHit(h => h + 1); onClick(); }} onContextMenu={onContext}
      title={`${m.label}${index < 9 ? ` (Maj+${index + 1})` : ''}${m.replaced ? ' · so teu' : ''}`}
      style={{
        position: 'relative', width: '100%', minHeight: 58, padding: '6px 4px 5px', borderRadius: RADIUS.md, cursor: 'pointer',
        border: `1px solid ${m.replaced || m.custom ? tint(C.accent, 0.5) : C.border}`, background: C.bg,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
        color: C.text, opacity: dim ? 0.55 : 1,
      }}>
      <span key={hit} aria-hidden style={{ fontSize: 20, lineHeight: 1, animation: hit ? 'sfx-pop .25s ease-out' : undefined }}>{m.icon}</span>
      <span style={{ fontSize: FS.sm, fontWeight: 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.label}</span>
      {index < 9 && !compact && <span aria-hidden style={{ position: 'absolute', top: 3, left: 5, fontSize: 9, color: C.dim, fontVariantNumeric: 'tabular-nums' }}>{index + 1}</span>}
      {children}
    </button>
  );
}

function Board({ s, onEdit }: { s: SfxSettings; onEdit: () => void }) {
  const compact = useCompact();
  return (
    <>
      <style>{'@keyframes sfx-pop{0%{transform:scale(1)}40%{transform:scale(1.35)}100%{transform:scale(1)}}'}</style>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${compact ? 3 : 4}, 1fr)`, gap: 6 }}>
        {s.board.map((id, i) => (
          <Tile key={id} id={id} index={i} s={s} onClick={() => void playSfx(id)}
            onContext={e => { e.preventDefault(); onEdit(); }} />
        ))}
      </div>
    </>
  );
}

/** Edició: tocar un botó en mostra les accions; a baix, afegir-ne. */
function BoardEditor({ s, onDone }: { s: SfxSettings; onDone: () => void }) {
  const compact = useCompact();
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileFor = useRef<string | 'new' | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pick = (target: string | 'new') => { fileFor.current = target; setErr(null); input.current?.click(); };
  const onFile = async (f: File | undefined) => {
    const target = fileFor.current; if (!f || !target) return;
    setBusy(true);
    const e = target === 'new' ? await addCustomSound(f, '') : await replaceWithFile(target, f);
    setBusy(false); setErr(e);
    if (!e) { setAdding(false); const id = target === 'new' ? getSfxSettings().custom.at(-1)?.id : target; if (id) void playSfx(id); }
  };
  const meta = sel ? soundMeta(sel, s) : null;
  const notOnBoard = SOUNDS.filter(d => !s.board.includes(d.id));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input ref={input} type="file" accept="audio/*" style={{ display: 'none' }}
        onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <span style={{ fontSize: FS.xs, color: C.dim }}>Toca un botó per canviar-ne el so o treure&apos;l.</span>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${compact ? 3 : 4}, 1fr)`, gap: 6 }}>
        {s.board.map((id, i) => (
          <div key={id} style={{ outline: sel === id ? `2px solid ${C.accent}` : 'none', borderRadius: RADIUS.md }}>
            <Tile id={id} index={i} s={s} onClick={() => { setSel(sel === id ? null : id); setAdding(false); void playSfx(id); }} />
          </div>
        ))}
        <button type="button" onClick={() => { setAdding(a => !a); setSel(null); }}
          style={{ minHeight: 58, borderRadius: RADIUS.md, border: `1px dashed ${adding ? C.accent : C.border}`, background: 'transparent', color: C.dim, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, fontSize: FS.sm }}>
          <PlusIcon size={16} /> Afegir
        </button>
      </div>

      {sel && meta && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', padding: 8, borderRadius: RADIUS.md, background: tint(C.accent, 0.06), border: `1px solid ${tint(C.accent, 0.25)}` }}>
          <span style={{ width: '100%', fontSize: FS.sm, color: C.bright, fontWeight: 700 }}>{meta.icon} {meta.label}{meta.replaced ? ' · so teu' : ''}</span>
          {!meta.custom && <Button size="sm" disabled={busy} onClick={() => pick(sel)} style={{ gap: 4 }}><Upload size={11} /> {meta.replaced ? 'Un altre fitxer' : 'Canviar per un fitxer meu'}</Button>}
          {meta.replaced && <Button size="sm" onClick={() => void restoreOriginal(sel)} style={{ gap: 4 }}><RotateCcw size={11} /> Tornar a l&apos;original</Button>}
          <Button size="sm" onClick={() => { void removeFromBoard(sel); setSel(null); }} style={{ gap: 4 }}><X size={11} /> {meta.custom ? 'Esborrar' : 'Treure del tauler'}</Button>
        </div>
      )}

      {adding && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: RADIUS.md, background: C.bg, border: `1px solid ${C.border}` }}>
          <Button size="sm" disabled={busy} onClick={() => pick('new')} style={{ gap: 4, alignSelf: 'flex-start' }}><Upload size={11} /> Un fitxer meu (MP3, WAV, OGG)</Button>
          {notOnBoard.length > 0 && <>
            <span style={{ fontSize: FS.xs, color: C.dim }}>O un dels de l&apos;app:</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {notOnBoard.map(d => (
                <Button key={d.id} size="sm" onClick={() => { addToBoard(d.id); void playSfx(d.id); }}>{d.icon} {d.label}</Button>
              ))}
            </div>
          </>}
        </div>
      )}
      {busy && <span style={{ fontSize: FS.xs, color: C.dim }}>Llegint el fitxer…</span>}
      {err && <span style={{ fontSize: FS.sm, color: C.enemy }}>{err}</span>}
      <Button size="sm" variant="primary" onClick={onDone} style={{ alignSelf: 'flex-end' }}>Fet</Button>
    </div>
  );
}
