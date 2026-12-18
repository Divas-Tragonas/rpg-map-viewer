'use client';
import React, { useEffect, useRef, useState } from 'react';
import { SearchIcon, X, MusicIcon } from '@/components/icons';
import { C, FS, RADIUS, tint } from '@/constants';
import { useCompact } from '@/hooks/useCompact';
import { KIND_LABEL, kindOf, lookup, parseSpotifyLink, search, type SpotifyRef } from '@/lib/spotify/api';

/** Caràtula petita d'una llista o cançó (o una nota si no en té). */
export function Cover({ src, size = 32 }: { src?: string; size?: number }) {
  return src
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: RADIUS.sm, objectFit: 'cover', flexShrink: 0 }} />
    : <span style={{ width: size, height: size, borderRadius: RADIUS.sm, background: C.bg, border: `1px solid ${C.border}`, display: 'grid', placeItems: 'center', flexShrink: 0 }}><MusicIcon size={size * 0.45} color={C.dim} /></span>;
}

/** Una llista triada: caràtula, nom i qui l'ha fet (o «Llista», «Àlbum»…). */
export function RefLine({ value, empty = 'Cap música' }: { value: SpotifyRef | null | undefined; empty?: string }) {
  if (!value) return <span style={{ color: C.dim, fontSize: FS.sm }}>{empty}</span>;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <Cover src={value.image} size={26} />
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.25 }}>
        <span style={{ color: C.bright, fontSize: FS.sm, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value.name}</span>
        <span style={{ color: C.dim, fontSize: FS.xs, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {KIND_LABEL[kindOf(value.uri)] ?? ''}{value.sub ? ` · ${value.sub}` : ''}
        </span>
      </span>
    </span>
  );
}

/**
 * Triar música de Spotify: enganxar un enllaç («Compartir → Copiar l'enllaç» a Spotify) o cercar.
 * Spotify torna com a molt 10 resultats per tipus (febrer de 2026).
 */
export function MusicPicker({ onPick, onCancel, autoFocus = true }: {
  onPick: (r: SpotifyRef) => void; onCancel: () => void; autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<SpotifyRef[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const compact = useCompact();

  useEffect(() => {
    const text = q.trim();
    const id = ++seq.current;
    if (text.length < 2) return;
    const t = setTimeout(async () => {
      setLoading(true); setErr(null);
      try {
        const out = parseSpotifyLink(text)
          ? [await lookup(text)].filter((x): x is SpotifyRef => !!x)
          : await search(text, ['playlist', 'album', 'track']);
        if (id === seq.current) setRes(out);
      } catch (e) {
        if (id === seq.current) { setErr(e instanceof Error ? e.message : String(e)); setRes(null); }
      } finally { if (id === seq.current) setLoading(false); }
    }, parseSpotifyLink(text) ? 0 : 400);
    return () => clearTimeout(t);
  }, [q]);

  // Amb menys de 2 lletres no s'ensenya res del que hi hagués abans.
  const short = q.trim().length < 2;
  const shown = short ? null : res;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 6, borderRadius: RADIUS.md, background: tint(C.room, 0.06), border: `1px solid ${tint(C.room, 0.25)}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <SearchIcon size={13} color={C.dim} />
        <input autoFocus={autoFocus} value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } if (e.key === 'Enter' && shown?.[0]) onPick(shown[0]); }}
          placeholder="Cerca o enganxa un enllaç de Spotify" aria-label="Cerca o enllaç de Spotify"
          style={{ flex: 1, minWidth: 0, background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '6px 8px', color: C.text, fontSize: compact ? 16 : FS.md, outline: 'none' }} />
        <button type="button" onClick={onCancel} aria-label="Cancel·lar" title="Cancel·lar"
          style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 2 }}><X size={14} /></button>
      </div>
      {loading && !short && <span style={{ color: C.dim, fontSize: FS.xs, padding: '0 4px' }}>Cercant…</span>}
      {err && !short && <span style={{ color: C.enemy, fontSize: FS.xs, padding: '0 4px' }}>{err}</span>}
      {shown && shown.length === 0 && !loading && <span style={{ color: C.dim, fontSize: FS.xs, padding: '0 4px' }}>Res. Prova un altre nom o enganxa l&apos;enllaç.</span>}
      {shown && shown.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', maxHeight: 220, overflowY: 'auto' }}>
          {shown.map(r => (
            <button key={r.uri} type="button" className="ui-menu-item" onClick={() => onPick(r)}
              style={{ display: 'flex', alignItems: 'center', padding: '5px 6px', border: 'none', background: 'transparent', borderRadius: RADIUS.sm, cursor: 'pointer', textAlign: 'left' }}>
              <RefLine value={r} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Fila «etiqueta → música» amb canviar i treure (exploració, combat, mapa, sala). */
export function MusicSlot({ label, hint, value, onChange, disabled }: {
  label: string; hint?: string; value: SpotifyRef | null | undefined; onChange: (r: SpotifyRef | null) => void; disabled?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 82, flexShrink: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
          <span style={{ color: C.text, fontSize: FS.sm, fontWeight: 700 }}>{label}</span>
          {hint && <span style={{ color: C.dim, fontSize: FS.xs }}>{hint}</span>}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}><RefLine value={value} /></span>
        {!picking && (
          <button type="button" disabled={disabled} onClick={() => setPicking(true)}
            style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, color: disabled ? C.dim : C.text, fontSize: FS.xs, padding: '3px 7px', cursor: disabled ? 'default' : 'pointer', flexShrink: 0 }}>
            {value ? 'Canviar' : 'Triar'}
          </button>
        )}
        {value && !picking && (
          <button type="button" onClick={() => onChange(null)} aria-label={`Treure la música: ${label}`} title="Treure"
            style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 2, flexShrink: 0 }}><X size={12} /></button>
        )}
      </div>
      {picking && <MusicPicker onPick={r => { onChange(r); setPicking(false); }} onCancel={() => setPicking(false)} />}
    </div>
  );
}
