'use client';
import React, { useState } from 'react';
import { MusicIcon, PauseIcon, PlayIcon, SkipIcon, VolumeIcon, PenLine, PlusIcon, X, AlertTriangle, RotateCcw, ExternalLink } from '@/components/icons';
import { Button, IconButton } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { C, FS, RADIUS, tint } from '@/constants';
import { useCompact } from '@/hooks/useCompact';
import type { MusicApi } from '@/hooks/useMusic';
import type { Moment, SourceKind } from '@/lib/audio/music';
import { clientIdFromEnv, redirectUri, setClientId } from '@/lib/spotify/auth';
import { BarButton, Label, Popover, StateDot } from './TopBarParts';
import { Cover, MusicPicker, MusicSlot } from './MusicPicker';
import { SoundPanel } from './SoundMenu';

const KIND_TEXT: Record<SourceKind, string> = {
  moment: 'Moment', combat: 'Combat', sala: 'Sala', mapa: 'Mapa', exploracio: 'Exploració',
};

const SPOTIFY_GREEN = '#1db954';

const sectionTitle: React.CSSProperties = { fontSize: FS.xs, fontWeight: 800, color: C.dim, textTransform: 'uppercase', letterSpacing: '.06em' };

/**
 * Botó «Música» de la barra de dalt (v6.30): Spotify connectat al visor. Què sona i per què,
 * reproduir/aturar, següent, volum, l'automàtic (combat i localització), els moments i on es
 * configura la música de cada cosa. La lògica és a `hooks/useMusic.ts`.
 */
export function MusicMenu({ open, onToggle, onClose, music: m, mapName }: {
  open: boolean; onToggle: () => void; onClose: () => void; music: MusicApi; mapName: string | null;
}) {
  const compact = useCompact();
  const [tab, setTab] = useState<'musica' | 'sons'>('musica');
  const playing = m.on && !!m.now?.playing;
  const title = m.status !== 'ready' ? 'Música amb Spotify (sense connectar)'
    : playing && m.now ? `Sona: ${m.now.title} · ${m.now.artist}` : 'Música amb Spotify (aturada)';
  return (
    <div style={{ position: 'relative' }}>
      <BarButton active={open} onClick={onToggle} title={title} ariaLabel="Música">
        <MusicIcon size={14} color={playing ? SPOTIFY_GREEN : undefined} />
        <Label>Música</Label>
        <StateDot color={m.error ? C.enemy : m.moment ? C.magic : null} />
      </BarButton>
      {open && (
        <Popover onClose={onClose} width={380} padding={12}>
          {/* Al mòbil la barra no té lloc per a un botó «Sons» a part: és una pestanya d'aquí. */}
          {compact && <AudioTabs tab={tab} onTab={setTab} />}
          {compact && tab === 'sons' ? <SoundPanel /> : m.status === 'ready' ? <Connected m={m} mapName={mapName} /> : <Setup m={m} />}
        </Popover>
      )}
    </div>
  );
}

function ErrorLine({ m }: { m: MusicApi }) {
  if (!m.error) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, padding: '6px 8px', borderRadius: RADIUS.md, background: tint(C.enemy, 0.1), border: `1px solid ${tint(C.enemy, 0.3)}` }}>
      <AlertTriangle size={13} color={C.enemy} style={{ marginTop: 1, flexShrink: 0 }} />
      <span style={{ flex: 1, color: C.text, fontSize: FS.sm, lineHeight: 1.4 }}>{m.error}</span>
      <button type="button" onClick={m.clearError} aria-label="Tancar l'avís" style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 0 }}><X size={12} /></button>
    </div>
  );
}

/** Sense connectar: el Client ID (si no ve de l'entorn) i el botó de connectar. */
function Setup({ m }: { m: MusicApi }) {
  const [id, setId] = useState('');
  const [hasId, setHasId] = useState(m.hasClientId());
  const compact = useCompact();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <MusicIcon size={18} color={SPOTIFY_GREEN} />
        <span style={{ fontSize: FS.lg, fontWeight: 700, color: C.bright }}>Música amb Spotify</span>
      </div>
      <span style={{ color: C.dim, fontSize: FS.sm, lineHeight: 1.5 }}>
        La música canvia sola quan comença un combat o el grup canvia de lloc, i tens botons per als moments
        (tensió, riure…). Cal un compte de <b style={{ color: C.text }}>Spotify Premium</b>.
      </span>
      {m.status === 'connecting' && <span style={{ color: C.dim, fontSize: FS.sm }}>Connectant…</span>}
      <ErrorLine m={m} />
      {!hasId ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ color: C.text, fontSize: FS.sm, fontWeight: 700 }}>Client ID de la teva app de Spotify</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={id} onChange={e => setId(e.target.value)} placeholder="p. ex. 8f3c…" aria-label="Client ID de Spotify"
              style={{ flex: 1, minWidth: 0, background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '6px 8px', color: C.text, fontSize: compact ? 16 : FS.md, outline: 'none', fontFamily: 'monospace' }} />
            <Button size="md" disabled={id.trim().length < 16} onClick={() => { setClientId(id); setHasId(true); }}>Desar</Button>
          </div>
          <span style={{ color: C.dim, fontSize: FS.xs, lineHeight: 1.5 }}>
            Es crea a <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer" style={{ color: C.room }}>developer.spotify.com/dashboard <ExternalLink size={10} /></a> →
            «Create app», amb «Web API» i «Web Playback SDK» i aquesta adreça a «Redirect URIs»:
          </span>
          <code style={{ fontSize: FS.xs, color: C.bright, background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '4px 6px', userSelect: 'all', wordBreak: 'break-all' }}>{redirectUri()}</code>
        </div>
      ) : (
        <>
          <Button variant="primary" block onClick={() => void m.connect()} style={{ gap: 6, background: SPOTIFY_GREEN, borderColor: SPOTIFY_GREEN, color: '#000' }}>
            <MusicIcon size={13} /> Connectar amb Spotify
          </Button>
          {!clientIdFromEnv() && (
            <button type="button" onClick={() => setHasId(false)}
              style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: C.dim, fontSize: FS.xs, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
              Canviar el Client ID
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Connected({ m, mapName }: { m: MusicApi; mapName: string | null }) {
  const [editMoments, setEditMoments] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const now = m.now;
  const why = m.current ? `${KIND_TEXT[m.current.kind]}${m.current.kind === 'sala' || m.current.kind === 'moment' ? `: ${m.current.label}` : ''}` : null;
  const configured = !!(m.config.explore || m.config.combat || Object.keys(m.config.maps).length);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Què sona */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Cover src={now?.image} size={48} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.3 }}>
          <span style={{ color: C.bright, fontSize: FS.md, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {now ? now.title : 'No sona res'}
          </span>
          <span style={{ color: C.dim, fontSize: FS.sm, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {now ? now.artist : m.on ? 'Esperant…' : 'Prem play per començar'}
          </span>
          {(why || m.busy) && (
            <span style={{ fontSize: FS.xs, color: m.current?.kind === 'combat' ? C.enemy : m.current?.kind === 'moment' ? C.magicBright : C.accent, fontWeight: 700 }}>
              {m.busy ? 'Canviant…' : why}
            </span>
          )}
        </div>
        <IconButton size={36} variant="primary" onClick={() => void (m.on ? m.stop() : m.start())}
          aria-label={m.on ? 'Aturar la música' : 'Engegar la música'} title={m.on ? 'Aturar' : 'Engegar'}
          style={{ borderRadius: '50%', background: SPOTIFY_GREEN, borderColor: SPOTIFY_GREEN, color: '#000' }}>
          {m.on ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
        </IconButton>
        <IconButton size={32} variant="ghost" onClick={() => void m.skip()} disabled={!m.on} aria-label="Cançó següent" title="Cançó següent">
          <SkipIcon size={14} />
        </IconButton>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <VolumeIcon size={14} color={C.dim} />
        <input type="range" min={0} max={100} value={m.volume} aria-label="Volum"
          onChange={e => m.setVolume(Number(e.target.value))} style={{ flex: 1, accentColor: SPOTIFY_GREEN }} />
        <span style={{ width: 28, textAlign: 'right', color: C.dim, fontSize: FS.xs, fontVariantNumeric: 'tabular-nums' }}>{m.volume}</span>
      </div>

      <ErrorLine m={m} />

      {/* Moments */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ ...sectionTitle, flex: 1 }}>Moments</span>
          {m.moment && (
            <Button size="sm" onClick={() => void m.triggerMoment(null)} style={{ gap: 4 }} title="Tornar a la música d'abans, pel punt on anava">
              <RotateCcw size={11} /> Tornar
            </Button>
          )}
          <IconButton size={24} variant="ghost" active={editMoments} onClick={() => setEditMoments(v => !v)}
            aria-label="Editar els moments" title={editMoments ? 'Fet' : 'Editar els moments'}>
            <PenLine size={12} />
          </IconButton>
        </div>
        {editMoments ? <MomentsEditor m={m} /> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {m.config.moments.map(mo => {
              const active = m.moment?.id === mo.id;
              return (
                <button key={mo.id} type="button" disabled={!mo.ref}
                  onClick={() => void m.triggerMoment(mo)}
                  title={mo.ref ? (active ? 'Tornar a la música d\'abans' : `Posar «${mo.ref.name}»`) : 'Sense música: toca el llapis per triar-ne'}
                  style={{
                    minHeight: 38, padding: '6px 6px', borderRadius: RADIUS.md, cursor: mo.ref ? 'pointer' : 'default',
                    border: `1px solid ${active ? C.magic : mo.ref ? C.border : tint(C.border, 0.6)}`,
                    background: active ? tint(C.magic, 0.22) : mo.ref ? C.bg : 'transparent',
                    color: active ? C.bright : mo.ref ? C.text : tint(C.dim, 0.6), fontSize: FS.sm, fontWeight: 700,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                  {mo.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Automàtic */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: FS.md, fontWeight: 700, color: C.bright }}>Canviar sola</span>
          <span style={{ fontSize: FS.xs, color: C.dim, lineHeight: 1.4 }}>Combat, sala, mapa i exploració</span>
        </div>
        <Switch on={m.config.auto} onChange={() => m.setConfig(c => ({ ...c, auto: !c.auto }))} label="Canviar la música sola" />
      </div>

      {/* Configurar */}
      <details open={showConfig || !configured} onToggle={e => setShowConfig((e.target as HTMLDetailsElement).open)}>
        <summary style={{ ...sectionTitle, cursor: 'pointer', listStyle: 'revert' }}>Quina música va a cada lloc</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10 }}>
          <MusicSlot label="Combat" hint="en començar els torns" value={m.config.combat}
            onChange={r => m.setConfig(c => ({ ...c, combat: r }))} />
          {mapName && (
            <MusicSlot label="Aquest mapa" hint="la localització" value={m.config.maps[mapName] ?? null}
              onChange={r => m.setConfig(c => {
                const maps = { ...c.maps };
                if (r) maps[mapName] = r; else delete maps[mapName];
                return { ...c, maps };
              })} />
          )}
          <MusicSlot label="Per defecte" hint="si el lloc no en té" value={m.config.explore}
            onChange={r => m.setConfig(c => ({ ...c, explore: r }))} />
          <span style={{ color: C.dim, fontSize: FS.xs, lineHeight: 1.5 }}>
            Cada sala també pot tenir la seva: clic dret a la sala → «Música de la sala».
            {m.room ? <> Ara el grup és a <b style={{ color: C.text }}>{m.room.name}</b>.</> : null}
          </span>
        </div>
      </details>

      <DeviceRow m={m} />

      <button type="button" onClick={m.disconnect}
        style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: C.dim, fontSize: FS.xs, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
        Desconnectar Spotify
      </button>
    </div>
  );
}

function DeviceRow({ m }: { m: MusicApi }) {
  const compact = useCompact();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ ...sectionTitle, flexShrink: 0 }}>Sona a</span>
      <select value={m.deviceChoice} aria-label="On sona la música"
        onFocus={() => void m.refreshDevices()} onMouseDown={() => void m.refreshDevices()}
        onChange={e => void m.chooseDevice(e.target.value)}
        style={{ flex: 1, minWidth: 0, background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '5px 6px', fontSize: compact ? 16 : FS.sm }}>
        <option value="local">{m.localOk === false ? 'L\'aparell on tinguis Spotify obert' : 'Aquest navegador'}</option>
        {m.deviceChoice !== 'local' && !m.deviceList.some(d => d.id === m.deviceChoice) && <option value={m.deviceChoice}>L&apos;aparell triat</option>}
        {m.deviceList.filter(d => d.name !== 'RPG Map Viewer').map(d => (
          <option key={d.id} value={d.id}>{d.name}{d.is_active ? ' (actiu)' : ''}</option>
        ))}
      </select>
    </div>
  );
}

/** Editar els moments: nom, música, treure i afegir. */
function MomentsEditor({ m }: { m: MusicApi }) {
  const [picking, setPicking] = useState<string | null>(null);
  const compact = useCompact();
  const update = (id: string, fn: (mo: Moment) => Moment | null) =>
    m.setConfig(c => ({ ...c, moments: c.moments.map(mo => mo.id === id ? fn(mo) : mo).filter((x): x is Moment => !!x) }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {m.config.moments.map(mo => (
        <div key={mo.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input defaultValue={mo.label} aria-label="Nom del moment"
              onBlur={e => { const v = e.target.value.trim(); if (v && v !== mo.label) update(mo.id, x => ({ ...x, label: v })); }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              style={{ width: 92, flexShrink: 0, background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '4px 6px', color: C.text, fontSize: compact ? 16 : FS.sm, fontWeight: 700, outline: 'none' }} />
            <button type="button" onClick={() => setPicking(p => p === mo.id ? null : mo.id)}
              style={{ flex: 1, minWidth: 0, background: 'none', border: 'none', textAlign: 'left', padding: 0, cursor: 'pointer', color: mo.ref ? C.text : C.dim, fontSize: FS.sm, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title="Canviar la música">
              {mo.ref ? mo.ref.name : '+ Triar música'}
            </button>
            <button type="button" onClick={() => update(mo.id, () => null)} aria-label={`Treure el moment ${mo.label}`} title="Treure el moment"
              style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 2 }}><X size={12} /></button>
          </div>
          {picking === mo.id && (
            <MusicPicker onPick={r => { update(mo.id, x => ({ ...x, ref: r })); setPicking(null); }} onCancel={() => setPicking(null)} />
          )}
        </div>
      ))}
      <Button size="sm" onClick={() => m.setConfig(c => ({ ...c, moments: [...c.moments, { id: `m_${Date.now().toString(36)}`, label: 'Moment nou', ref: null }] }))}
        style={{ alignSelf: 'flex-start', gap: 4 }}>
        <PlusIcon size={11} /> Afegir un moment
      </Button>
    </div>
  );
}

/** Mòbil: Música i Sons al mateix menú (dues pestanyes). */
function AudioTabs({ tab, onTab }: { tab: 'musica' | 'sons'; onTab: (t: 'musica' | 'sons') => void }) {
  const b = (id: 'musica' | 'sons', label: string) => (
    <button type="button" onClick={() => onTab(id)} aria-pressed={tab === id}
      style={{ flex: 1, height: 36, borderRadius: RADIUS.md, border: 'none', cursor: 'pointer', fontSize: FS.md, fontWeight: 700,
        background: tab === id ? C.bg : 'transparent', color: tab === id ? C.bright : C.dim }}>
      {label}
    </button>
  );
  return (
    <div style={{ display: 'flex', gap: 4, padding: 3, marginBottom: 10, borderRadius: RADIUS.lg, background: tint(C.border, 0.6) }}>
      {b('musica', 'Música')}{b('sons', 'Efectes de so')}
    </div>
  );
}
