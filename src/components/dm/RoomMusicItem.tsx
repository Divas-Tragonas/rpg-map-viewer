'use client';
import React, { useState } from 'react';
import { MusicIcon, X } from '@/components/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { C, FS } from '@/constants';
import type { SpotifyRef } from '@/lib/spotify/api';
import { MusicPicker } from './MusicPicker';

/**
 * «Música de la sala» al menú del clic dret i al desplegable del panell de sales (v6.30):
 * quan el grup és dins de la sala, sona aquesta en lloc de la del mapa.
 */
export function RoomMusicItem({ music, ready, onChange, iconSize = 14 }: {
  music: SpotifyRef | null | undefined; ready: boolean; onChange: (m: SpotifyRef | null) => void; iconSize?: number;
}) {
  const [picking, setPicking] = useState(false);
  if (picking) return (
    <div style={{ padding: '2px 0' }} onMouseDown={e => e.stopPropagation()}>
      <MusicPicker onPick={r => { onChange(r); setPicking(false); }} onCancel={() => setPicking(false)} />
    </div>
  );
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <MenuItem icon={<MusicIcon size={iconSize} />} disabled={!ready && !music}
          title={ready ? 'Quan el grup és dins de la sala, sona aquesta música' : 'Connecta Spotify al botó «Música» de la barra de dalt'}
          label={music ? <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span>Música de la sala</span>
            <span style={{ fontSize: FS.xs, color: C.dim, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{music.name}</span>
          </span> : 'Música de la sala'}
          hint={!ready && !music ? 'Spotify' : undefined}
          onClick={() => { if (ready) setPicking(true); }} />
      </div>
      {music && (
        <button type="button" onMouseDown={e => { e.stopPropagation(); e.preventDefault(); onChange(null); }}
          aria-label="Treure la música de la sala" title="Treure la música de la sala"
          style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 4 }}><X size={12} /></button>
      )}
    </div>
  );
}
