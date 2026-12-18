'use client';
import React, { useState } from 'react';
import { Eye, EyeOff, Trash2, WallIcon, SunIcon, MoonIcon, DoorIcon, ChevronRight, RotateCcw } from '@/components/icons';
import { C, FS, RADIUS, tint } from '@/constants';
import { SidebarSection } from '@/components/ui/SidebarSection';
import { MenuItem } from '@/components/ui/MenuItem';
import type { Room, LightSource } from '@/types';
import type { SpotifyRef } from '@/lib/spotify/api';
import { RoomMusicItem } from './RoomMusicItem';

interface Props {
  rooms: Room[];
  lights: LightSource[];
  wallsCount: number;
  selectedLightId: string | null;
  /** Ref del hover de sala: pintar-hi l'id ressalta la sala al canvas (renderRooms). */
  hoveredRoomRef: React.MutableRefObject<string | null>;
  onSetRoomDark: (id: string, dark: boolean) => void;
  onToggleRoomReveal: (id: string) => void;
  onRenameRoom: (id: string, name: string) => void;
  onDeleteRoom: (id: string) => void;
  /** Música de la sala (Spotify); `musicReady` = connectat (si no, la fila ho diu). */
  onSetRoomMusic: (id: string, music: SpotifyRef | null) => void;
  musicReady: boolean;
  onAddDoor: (id: string) => void;
  onResetExplored: (id: string) => void;
  onSelectLight: (id: string | null) => void;
  onRemoveLight: (id: string) => void;
}

function RoomRow({
  room, open, onToggleOpen, confirmDel, setConfirmDel, hoveredRoomRef,
  onSetRoomDark, onToggleRoomReveal, onRenameRoom, onDeleteRoom, onAddDoor, onResetExplored, onSetRoomMusic, musicReady,
}: {
  room: Room; open: boolean; onToggleOpen: () => void;
  confirmDel: boolean; setConfirmDel: (v: string | null) => void;
  hoveredRoomRef: React.MutableRefObject<string | null>;
  onSetRoomDark: (id: string, dark: boolean) => void;
  onToggleRoomReveal: (id: string) => void;
  onRenameRoom: (id: string, name: string) => void;
  onDeleteRoom: (id: string) => void;
  onAddDoor: (id: string) => void;
  onResetExplored: (id: string) => void;
  onSetRoomMusic: (id: string, music: SpotifyRef | null) => void;
  musicReady: boolean;
}) {
  return (
    <div
      onMouseEnter={() => { hoveredRoomRef.current = room.id; }}
      onMouseLeave={() => { if (hoveredRoomRef.current === room.id) hoveredRoomRef.current = null; }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 6px 2px 10px', background: open ? 'rgba(100,210,255,.08)' : 'transparent' }}>
        <button onClick={() => onSetRoomDark(room.id, !room.dark)}
          title={room.dark ? 'Amb boira (clic per treure-la)' : 'Sense boira (clic per posar-ne)'}
          style={{ background: 'none', border: 'none', padding: 1, cursor: 'pointer', color: room.dark ? C.text : tint(C.dim, 0.5), display: 'flex', flexShrink: 0 }}>
          <MoonIcon size={11} />
        </button>
        {room.dark ? (
          <button onClick={() => onToggleRoomReveal(room.id)}
            title={room.revealed ? 'Revelada (clic per tornar a tapar)' : 'Tapada (clic per revelar)'}
            style={{ background: 'none', border: 'none', padding: 1, cursor: 'pointer', color: room.revealed ? C.room : C.dim, display: 'flex', flexShrink: 0 }}>
            {room.revealed ? <Eye size={11} /> : <EyeOff size={11} />}
          </button>
        ) : <span style={{ width: 13, flexShrink: 0 }} />}
        <input
          defaultValue={room.name}
          title="Clic per reanomenar la sala"
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onFocus={e => { e.target.style.background = '#0d1117'; e.target.style.borderColor = C.border; }}
          onBlur={e => {
            e.target.style.background = 'transparent'; e.target.style.borderColor = 'transparent';
            if (e.target.value !== room.name) onRenameRoom(room.id, e.target.value);
          }}
          style={{ flex: 1, minWidth: 0, background: 'transparent', border: '1px solid transparent', borderRadius: RADIUS.sm, padding: '1px 3px', color: C.text, fontSize: FS.sm, outline: 'none' }}
        />
        <button onClick={onToggleOpen} title="Més accions"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dim, padding: '0 2px', display: 'flex', flexShrink: 0 }}>
          <ChevronRight size={11} style={{ transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none' }} />
        </button>
      </div>

      {/* Desplegable d'accions (mateixes que el menú contextual de la sala) */}
      <div style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows .18s ease' }}>
        <div style={{ overflow: 'hidden' }}>
          <div style={{ padding: '2px 6px 6px 20px', display: 'flex', flexDirection: 'column' }}>
            {/* Les mateixes files que el menú del clic dret de la sala (v5.86). */}
            {room.dark && <MenuItem icon={<RotateCcw size={13} />} label="Tapar el que s'ha explorat" onClick={() => onResetExplored(room.id)} />}
            <MenuItem icon={<DoorIcon size={13} />} label="Afegir una porta" onClick={() => onAddDoor(room.id)} />
            <RoomMusicItem music={room.music} ready={musicReady} onChange={m => onSetRoomMusic(room.id, m)} iconSize={13} />
            {confirmDel ? (
              <div style={{ display: 'flex', gap: 5, padding: '2px 4px' }}>
                <button onClick={() => { onDeleteRoom(room.id); setConfirmDel(null); onToggleOpen(); }}
                  style={{ flex: 1, padding: '4px 7px', borderRadius: RADIUS.md, border: `1px solid ${tint(C.enemy, 0.5)}`, background: tint(C.enemy, 0.18), color: C.enemy, cursor: 'pointer', fontSize: FS.sm, fontWeight: 700 }}>
                  Eliminar
                </button>
                <button onClick={() => setConfirmDel(null)}
                  style={{ flex: 1, padding: '4px 7px', borderRadius: RADIUS.md, border: `1px solid ${C.border}`, background: 'transparent', color: C.dim, cursor: 'pointer', fontSize: FS.sm }}>
                  Cancel·lar
                </button>
              </div>
            ) : (
              <MenuItem danger icon={<Trash2 size={13} />} label="Eliminar la sala" onClick={() => setConfirmDel(room.id)} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Les sales detectades a partir de les parets i els punts de llum: llistar-les, veure'n
 * l'estat i controlar-les sense haver de buscar-les al canvas amb el clic dret.
 *
 * Les sales i les llums van cadascuna dins d'una secció plegable amb el seu comptador:
 * en un mapa amb moltes sales la llista sencera empenyia els jugadors fora de la pantalla.
 */
export function RoomsPanel({
  rooms, lights, wallsCount, selectedLightId, hoveredRoomRef,
  onSetRoomDark, onToggleRoomReveal,
  onRenameRoom, onDeleteRoom, onAddDoor, onResetExplored, onSelectLight, onRemoveLight, onSetRoomMusic, musicReady,
}: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  // Es desa l'id pendent de confirmar (no un booleà) perquè obrir una altra sala no
  // arribi ja confirmada — mateix criteri que el menú contextual de sala.
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const darkCount = rooms.filter(r => r.dark).length;
  const revealedCount = rooms.filter(r => r.dark && r.revealed).length;

  return (
    <>
      <SidebarSection
        title="Sales" icon={<WallIcon size={13} />} count={rooms.length}
        defaultOpen={false} maxBodyHeight={230}>
        {/* Sense accions a la capçalera: les eines Parets i Llums i el desfer dels canvis del
            mapa viuen a la barra d'eines del mode Preparar. */}
        {rooms.length === 0 ? (
          <div style={{ padding: '2px 12px 8px', color: C.dim, fontSize: FS.sm, lineHeight: 1.5 }}
            title={wallsCount > 0
              ? 'Tanca les parets per fer una sala'
              : 'Dibuixa parets (tecla 5)'}>
            {wallsCount > 0 ? 'Cap recinte tancat' : 'Cap sala'}
          </div>
        ) : (
          <>
            {darkCount > 0 && (
              <div style={{ padding: '0 10px 4px', fontSize: FS.xs, color: C.dim }}>
                {darkCount} amb boira · {revealedCount} {revealedCount === 1 ? 'revelada' : 'revelades'}
              </div>
            )}
            {rooms.map(room => (
              <RoomRow key={room.id} room={room}
                open={openId === room.id}
                onToggleOpen={() => { setOpenId(o => (o === room.id ? null : room.id)); setConfirmDelId(null); }}
                confirmDel={confirmDelId === room.id} setConfirmDel={setConfirmDelId}
                hoveredRoomRef={hoveredRoomRef}
                onSetRoomDark={onSetRoomDark} onToggleRoomReveal={onToggleRoomReveal}
                onRenameRoom={onRenameRoom} onDeleteRoom={onDeleteRoom}
                onAddDoor={onAddDoor} onResetExplored={onResetExplored}
                onSetRoomMusic={onSetRoomMusic} musicReady={musicReady} />
            ))}
          </>
        )}
      </SidebarSection>

      {lights.length > 0 && (
        <SidebarSection title="Punts de llum" icon={<SunIcon size={13} />} count={lights.length}
          defaultOpen={false} maxBodyHeight={160}>
          {lights.map((l, i) => (
            <div key={l.id} onClick={() => onSelectLight(l.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 8px 3px 12px', cursor: 'pointer', background: selectedLightId === l.id ? tint(C.room, 0.12) : 'transparent' }}>
              <span style={{ color: C.warn, display: 'flex', flexShrink: 0 }}><SunIcon size={12} /></span>
              <span style={{ flex: 1, fontSize: FS.sm, color: C.text }}>Llum {i + 1}</span>
              <span style={{ fontSize: FS.xs, color: C.dim }}>{l.radiusFt} ft</span>
              <button onClick={e => { e.stopPropagation(); onRemoveLight(l.id); }} title="Eliminar llum"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dim, padding: 1, display: 'flex', flexShrink: 0 }}>
                <Trash2 size={10} />
              </button>
            </div>
          ))}
        </SidebarSection>
      )}
    </>
  );
}
