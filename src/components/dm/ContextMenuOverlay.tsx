'use client';
import type { SpotifyRef } from '@/lib/spotify/api';
import { RoomMusicItem } from './RoomMusicItem';
import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { X, GripIcon, MoonIcon, Eye, EyeOff, DoorIcon, RotateCcw, Trash2, UnlinkIcon, LinkIcon, SkullIcon, ZapIcon, SpeechIcon, PlayIcon, SwordsIcon } from '@/components/icons';
import { ConditionPicker } from '@/components/ui/ConditionPicker';
import { useSwipeDismiss } from '@/hooks/useSwipe';
import { ConditionChips } from '@/components/ui/ConditionChips';
import { DeathSavesPanel } from '@/components/dm/DeathSavesPanel';
import { useStoredFlag } from '@/hooks/useStoredFlag';
import { Fold } from '@/components/ui/Fold';
import { HpControl } from '@/components/ui/HpControl';
import { MenuItem, MenuDivider } from '@/components/ui/MenuItem';
import { Button } from '@/components/ui/Button';
import { NameField, TokenFields, resolveToken, type TokenEditProps } from '@/components/dm/TokenFields';
import { CharacterSection, type CharacterMenuProps } from '@/components/dm/CharacterSection';
import { C, FS, RADIUS, SHADOW, tint, FONT_SERIF, BP } from '@/constants';
import type { ContextMenuState, ConditionsMap, DefeatedMap, SavedDialog } from '@/types';
import { characterFor, monsterFromCharacter } from '@/lib/characters';
import { monsterForEnemy } from '@/lib/db-enemies';
import { enemyDefenses } from '@/lib/rules/damage';
import { MonsterBlock } from '@/components/dm/MonsterBlock';

/** Posició d'un menú flotant, en píxels de la finestra (cantonada de dalt a l'esquerra). */
export interface MenuPos { x: number; y: number }

interface Props {
  /**
   * Menú flotant: el DM l'ha arrossegat i es queda on l'ha deixat, obert mentre treballa al mapa
   * (un clic fora no el tanca). Els menús nous (clic dret a un altre token) surten al mateix lloc.
   * `onFloat(null)` = deixa de ser flotant (✕ o Esc).
   */
  floatPos: MenuPos | null;
  onFloat: (p: MenuPos | null) => void;
  contextMenu: ContextMenuState | null;
  conditions: ConditionsMap;
  defeated: DefeatedMap;
  rDefeated: React.MutableRefObject<DefeatedMap>;
  defeatedAnimRef: React.MutableRefObject<Record<string, number>>;
  rConditions: React.MutableRefObject<ConditionsMap>;
  /** Fitxa del token (estat, no refs: el menú la llegeix durant el render) i com editar-la. */
  edit: TokenEditProps;
  onRemovePlayer: (id: number) => void;
  onClose: () => void;
  onToggleCondition: (tokenId: string, condId: string) => void;
  onDeletePaintedZone: (id: string) => void;
  onDeleteAreaSpell: (id: string) => void;
  onOpenSceneConfig: () => void;
  onBroadcast: () => void;
  /** Desfer: desa l'estat d'aquests tokens ABANS d'un canvi fet aquí mateix (derrotat, estats). */
  onBeforeTokens: (label: string, keys: string[]) => void;
  setDefeated: (v: DefeatedMap) => void;
  setConditions: (v: ConditionsMap) => void;
  removeLibEnemy: (id: number) => void;
  onCreateGroup: (ids: (number | string)[], at: { x: number; y: number }) => void;
  onDissolveGroup: (groupId: string) => void;
  onLeaveGroup: (id: number | string) => void;
  onSetRoomDark: (id: string, dark: boolean) => void;
  /** Música de la sala del menú (Spotify) i com canviar-la; `musicReady` = connectat. */
  roomMusic: SpotifyRef | null;
  onSetRoomMusic: (id: string, music: SpotifyRef | null) => void;
  musicReady: boolean;
  onToggleRoomReveal: (id: string) => void;
  onRenameRoom: (id: string, name: string) => void;
  onDeleteRoom: (id: string) => void;
  onAddDoor: (id: string) => void;
  onResetExplored: (id: string) => void;
  /** Obre el panell d'accions (atacs, poders, conjurs) amb aquest token. */
  onOpenActions?: (tokenKey: string) => void;
  /** Amb el combat començat: ¿el token és a la cua? (`null` = no hi ha combat) i afegir-lo o treure'l. */
  combatHas?: (tokenKey: string) => boolean | null;
  onToggleInCombat?: (tokenKey: string) => void;
  /** Token invisible: una ona a les pantalles on és (fa soroll, deixa petjades). */
  onRipple?: (tokenKey: string) => void;
  /** Diàlegs preparats de cada token (veure `useDialog`). */
  dialogs: Record<string, SavedDialog[]>;
  /** Frase improvisada: globus sobre el token (combat) o escena (barres i càmera). */
  onSpeak: (tokenKey: string, text: string, kind: 'scene' | 'bubble') => void;
  onPlayDialog: (tokenKey: string, id: string) => void;
  /** Obre la pestanya «Diàleg» per preparar-ne un per a aquest token. */
  onEditDialogs: (tokenKey: string) => void;
  /** Fitxes de la API i experiència (secció «Fitxa» dels jugadors). */
  characters: CharacterMenuProps;
}

/**
 * «Parlar»: una frase al moment (globus sobre el token, que no trenca els torns, o escena
 * amb barres i càmera) i els diàlegs preparats d'aquest token.
 */
function TokenSpeech({ tokenKey, dialogs, onSpeak, onPlay, onEdit }: {
  tokenKey: string; dialogs: SavedDialog[];
  onSpeak: (text: string, kind: 'scene' | 'bubble') => void; onPlay: (id: string) => void; onEdit: () => void;
}) {
  const [text, setText] = useState('');
  const send = (kind: 'scene' | 'bubble') => { if (text.trim()) { onSpeak(text, kind); setText(''); } };
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, padding: '7px 8px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ ...sectionLabel, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 0 }}>
        <SpeechIcon size={11} /> Parlar
        <span style={{ flex: 1 }} />
        <button onMouseDown={e => { e.stopPropagation(); onEdit(); }} title="Preparar un diàleg per a aquest token"
          style={{ background: 'none', border: 'none', color: C.dim, fontSize: FS.xs, cursor: 'pointer', textDecoration: 'underline', padding: 0, textTransform: 'none', letterSpacing: 0 }}>Preparar…</button>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Què diu?" aria-label="Frase que diu el token"
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); send(e.shiftKey ? 'scene' : 'bubble'); } }}
          style={{ ...fieldStyle, flex: 1, minWidth: 0 }} data-token={tokenKey} />
        <Button size="sm" variant="secondary" disabled={!text.trim()} onMouseDown={e => { e.stopPropagation(); send('bubble'); }}
          title="Globus sobre el token, sense barres ni càmera (Enter)">Globus</Button>
        <Button size="sm" variant="secondary" disabled={!text.trim()} onMouseDown={e => { e.stopPropagation(); send('scene'); }}
          title="Amb franges i càmera (Maj+Enter)">Amb càmera</Button>
      </div>
      {dialogs.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {dialogs.map(dl => (
            <Button key={dl.id} size="sm" variant="tint" color={C.magicBright} onMouseDown={e => { e.stopPropagation(); onPlay(dl.id); }}
              title={dl.afterBoss ? 'Comença després de la cinemàtica de boss' : 'Començar aquest diàleg'}>
              <PlayIcon size={9} /> {dl.title || 'Diàleg'}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Amplada dels menús: prou per als quatre camps de la fitxa d'un jugador en una fila. */
const MENU_W = 336;

const menuBox = (x: number, y: number, maxH: number): React.CSSProperties => ({
  position: 'fixed',
  left: Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8)),
  top: Math.max(8, Math.min(y, window.innerHeight - maxH)),
  width: MENU_W, maxHeight: window.innerHeight - 16, overflowY: 'auto',
  background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg,
  zIndex: 9999, boxShadow: SHADOW.menu,
});

/** Distància entre el token i el menú obert al seu costat (px). */
const SIDE_GAP = 14;
/**
 * Menú d'un token obert des del mapa (`anchor` = capsa del token a la finestra): al costat del token
 * (a la dreta; si no hi cap, a l'esquerra), centrat verticalment respecte d'ell i sempre dins de la
 * finestra. Abans s'obria sota el cursor i tapava el token que s'estava editant. `h`: alçada mesurada.
 */
export const anchoredBox = (a: NonNullable<ContextMenuState['anchor']>, h: number, keepTop?: number): React.CSSProperties => {
  const sheet = phoneSheet();
  if (sheet) return sheet;
  const W = window.innerWidth;
  let left = a.r + SIDE_GAP;
  if (left + MENU_W > W - 8) left = a.l - SIDE_GAP - MENU_W;
  if (left < 8) left = Math.max(8, Math.min(a.r + SIDE_GAP, W - MENU_W - 8));  // pantalla estreta: no hi cap a cap costat
  const top = fitTop(keepTop ?? anchoredTop(a, h), h);
  return { ...menuBox(left, top, 0), left, top };
};

/** Dalt d'un menú centrat verticalment respecte del token (només en obrir-lo: després no es mou). */
const anchoredTop = (a: NonNullable<ContextMenuState['anchor']>, h: number) =>
  (a.t + a.b) / 2 - Math.min(h, window.innerHeight - 16) / 2;

/**
 * Dalt d'un menú d'alçada `h` que vol ser a `top`: hi és mentre hi càpiga, i només puja (i prou)
 * quan la part de baix sortiria de la pantalla. En desplegar una secció el menú creix cap avall.
 */
const fitTop = (top: number, h: number) => {
  const H = window.innerHeight;
  return Math.max(8, Math.min(top, H - Math.min(h, H - 16) - 8));
};

/**
 * Mòbil dret (v5.97): els menús i els pop-ups de combat (dany, conjur) són un full a baix, a tota
 * l'amplada i a l'abast del polze, en lloc d'una finestreta al costat del token que el tapava i
 * no hi cabia. `null` en una pantalla més ampla (ajagut o escriptori: al costat del token).
 */
export const phoneSheet = (): React.CSSProperties | null => {
  if (typeof window === 'undefined' || !window.matchMedia(`(max-width: ${BP.phone}px)`).matches) return null;
  return {
    position: 'fixed', left: 0, right: 0, bottom: 0, top: 'auto', width: 'auto',
    maxHeight: '62dvh', overflowY: 'auto', overscrollBehavior: 'contain',
    background: C.panel, border: `1px solid ${C.border}`, borderBottom: 'none',
    borderRadius: `${RADIUS.lg + 4}px ${RADIUS.lg + 4}px 0 0`, boxShadow: SHADOW.menu, zIndex: 9999,
    paddingBottom: 'var(--safe-bottom, env(safe-area-inset-bottom))', animation: 'ui-sheet-in .22s cubic-bezier(.2,.8,.2,1)',
  };
};

/**
 * Posició d'un menú flotant (l'ha mogut el DM): on l'ha deixat, amb la capçalera sempre a la vista.
 * Si en desplegar-se no hi cap per sota, puja el just (v6.28); en plegar-se torna on era.
 */
const floatBox = (p: MenuPos, h: number): React.CSSProperties => {
  const top = h ? fitTop(p.y, h) : Math.max(8, Math.min(p.y, window.innerHeight - 48));
  return {
    // Amb l'alçada mesurada, `fitTop` ja el puja si no hi cap: el límit és la pantalla, no el que
    // queda per sota (si no, en desplegar a baix de tot faria scroll en lloc de pujar).
    ...menuBox(p.x, top, 0), top, maxHeight: h ? window.innerHeight - 16 : window.innerHeight - top - 8,
    border: `1px solid ${tint(C.accent, 0.45)}`,
  };
};

const sectionLabel: React.CSSProperties = {
  fontSize: FS.xs, color: C.dim, marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.08em',
};

const fieldStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: C.bg, border: `1px solid ${C.border}`,
  borderRadius: RADIUS.sm, padding: '4px 6px', color: C.text, fontSize: FS.sm, outline: 'none',
};

/**
 * Treu el focus del camp que s'estigui editant: el seu `onBlur` aplica el valor. Cal fer-ho
 * ABANS de tancar el menú, perquè un camp que es desmunta amb el focus no rep el `blur`.
 */
function blurActive() {
  const el = document.activeElement;
  if (el instanceof HTMLElement) el.blur();
}

/**
 * Capçalera comuna dels menús: mànec per moure'l, títol, accessoris opcionals i ✕ de tancar
 * (✕ = tancar, sempre). S'arrossega pel mànec o per qualsevol tros buit de la capçalera.
 */
function MenuHeader({ title, children, onClose, onDrag, floating, swipe }: {
  title: React.ReactNode; children?: React.ReactNode; onClose: () => void;
  onDrag: (e: React.PointerEvent<HTMLElement>) => void; floating: boolean;
  /** Mòbil dret (full de baix): lliscar la capçalera avall tanca el menú, en lloc de moure'l. */
  swipe?: React.HTMLAttributes<HTMLDivElement>;
}) {
  return (
    <div {...(swipe ?? { onPointerDown: onDrag })}
      style={{ padding: '7px 8px 7px 4px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 6, cursor: 'grab', touchAction: 'none' }}>
      <span title={floating ? 'Menú flotant: es queda obert on l\'has deixat (✕ o Esc per tancar-lo)' : 'Arrossega per moure el menú i deixar-lo fix al costat del mapa'}
        style={{ display: 'flex', flexShrink: 0, color: floating ? C.accent : C.dim, padding: '2px 0' }}>
        <GripIcon size={13} />
      </span>
      {typeof title === 'string'
        ? <span style={{ flex: 1, minWidth: 0, color: C.bright, fontFamily: FONT_SERIF, fontWeight: 600, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        : <div style={{ flex: 1, minWidth: 0, display: 'flex' }}>{title}</div>}
      {children}
      <button onMouseDown={e => { e.stopPropagation(); onClose(); }} title="Tancar (Esc)"
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dim, padding: 2, display: 'flex', flexShrink: 0 }}>
        <X size={13} />
      </button>
    </div>
  );
}

/** Descans d'un jugador (v5.03): el curt torna les habilitats de descans curt; el llarg, totes i tota la vida. */
function RestButtons({ onRest }: { onRest: (kind: 'short' | 'long') => void }) {
  return (
    <div style={{ padding: '6px 8px', borderTop: `1px solid ${C.border}`, display: 'flex', gap: 4 }}>
      <Button size="sm" variant="tint" title="Torna les habilitats de descans curt" onMouseDown={e => { e.stopPropagation(); onRest('short'); }}>Descans curt</Button>
      <Button size="sm" variant="tint" color={C.ok} title="Torna tota la vida i totes les habilitats" onMouseDown={e => { e.stopPropagation(); onRest('long'); }}>Descans llarg</Button>
    </div>
  );
}

export function ContextMenuOverlay({
  contextMenu, conditions, defeated, rDefeated, defeatedAnimRef, rConditions,
  edit, onRemovePlayer,
  onClose: closeMenu, onToggleCondition, onDeletePaintedZone, onDeleteAreaSpell, onOpenSceneConfig, onBroadcast, onBeforeTokens,
  setDefeated, setConditions,
  removeLibEnemy,
  onCreateGroup, onDissolveGroup, onLeaveGroup,
  onSetRoomDark, roomMusic, onSetRoomMusic, musicReady, onToggleRoomReveal, onRenameRoom, onDeleteRoom, onAddDoor, onResetExplored, onOpenActions, combatHas, onToggleInCombat, onRipple,
  dialogs, onSpeak, onPlayDialog, onEditDialogs, floatPos, onFloat, characters,
}: Props) {
  // Confirmació d'eliminar sala: esborrar una sala també n'esborra les parets exclusives,
  // així que el botó demana confirmació en dos passos (com el ✕ del TurnTracker). Es desa
  // l'id de la sala en comptes d'un booleà: així obrir el menú d'una altra sala ja no arriba
  // confirmat, sense necessitat d'un efecte que reiniciï l'estat.
  const [confirmDelRoomId, setConfirmDelRoomId] = useState<string | null>(null);
  // Mateix criteri per eliminar un jugador (treu el jugador de la partida, no només del mapa).
  const [confirmDelPlayer, setConfirmDelPlayer] = useState<string | null>(null);
  // «Fitxa i dades» del menú del token (v5.91): plegat per defecte; es recorda.
  const [sheetOpen, setSheetOpen] = useStoredFlag('rpg_token_sheet_open', false);
  // Tancar = primer aplicar el camp a mig editar (nom, vida màxima…), després desmuntar.
  const onClose = useCallback(() => { blurActive(); closeMenu(); }, [closeMenu]);
  // ✕ i Esc tanquen del tot: també deixa de ser flotant (el pròxim s'obre al costat del cursor).
  // Les accions del menú que el tanquen (parlar, llançar un conjur…) conserven el lloc flotant.
  const onDismiss = useCallback(() => { onFloat(null); onClose(); }, [onFloat, onClose]);
  const floating = !!floatPos;
  // Alçada real del menú del token, per centrar-lo verticalment respecte del token (`anchoredBox`).
  // ResizeObserver avisa després del layout i abans de pintar: no es veu cap salt.
  const [menuEl, setMenuEl] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<{ el: HTMLDivElement; h: number } | null>(null);
  // Només l'alçada del menú que hi ha ara (en canviar de token se'n munta un altre).
  const menuH = measured && measured.el === menuEl ? measured.h : 0;
  useLayoutEffect(() => {
    if (!menuEl) return;
    const ro = new ResizeObserver(() => setMeasured({ el: menuEl, h: menuEl.offsetHeight }));
    ro.observe(menuEl);
    return () => ro.disconnect();
  }, [menuEl]);

  useEffect(() => {
    if (!contextMenu) return;
    // Flotant: un clic fora (al mapa, al lateral) no el tanca; per això s'ha mogut.
    const close = (e: MouseEvent) => { if (!floating && !(e.target as Element).closest?.('[data-ctxmenu]')) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onDismiss(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [contextMenu, onClose, onDismiss, floating]);

  /** Arrossegar el menú per la capçalera (no des dels camps ni dels botons que hi ha). */
  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest('input, textarea, select, button')) return;
    const menu = e.currentTarget.closest('[data-ctxmenu]');
    if (!menu) return;
    e.preventDefault();
    const r = menu.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev: PointerEvent) => onFloat({ x: ev.clientX - dx, y: ev.clientY - dy });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    onFloat({ x: r.left, y: r.top });
  };
  // Dalt del menú d'un token tal com s'ha obert (centrat al token, v6.28): després ja no es torna a
  // centrar quan canvia d'alçada (desplegar «Fitxa i dades» el feia saltar amunt); creix cap avall.
  // Es recorda per a cada obertura (mateix token i mateix clic) i es fixa amb la primera alçada mesurada.
  const openKey = contextMenu ? `${contextMenu.id}|${contextMenu.x}|${contextMenu.y}` : '';
  const [openTop, setOpenTop] = useState<{ key: string; top: number } | null>(null);
  const anchor = contextMenu?.anchor;
  if (anchor && menuH && openTop?.key !== openKey) setOpenTop({ key: openKey, top: anchoredTop(anchor, menuH) });
  const keepTop = openTop?.key === openKey ? openTop.top : undefined;
  // Obert des d'un token del mapa (`anchor`): al seu costat; si no, sota el cursor (sales, zones, lateral).
  // Si en créixer topa amb la vora de baix, puja just el que cal a cada fotograma del desplegament
  // (`Fold` anima l'alçada), o sigui que llisca amb ell. Una `transition` de `top` no serviria: es
  // reiniciaria a cada fotograma i el menú no es mouria fins al final.
  const box = (x: number, y: number, maxH: number) => (phone ? { ...phoneSheet(), ...sd.style } : null) ?? (floatPos ? floatBox(floatPos, menuH)
    : anchor ? anchoredBox(anchor, menuH || maxH, keepTop) : menuBox(x, y, maxH));
  const phone = !!phoneSheet();
  const sd = useSwipeDismiss('down', onDismiss, { enabled: phone });
  const head = { onClose: onDismiss, onDrag: startDrag, floating, swipe: phone ? sd.handlers : undefined };

  if (!contextMenu) return null;
  const id = String(contextMenu.id);

  // ── Menú de sala (eina Parets) ────────────────────────────────────────────
  if (contextMenu.isRoom) {
    const rid = String(contextMenu.id);
    const dark = !!contextMenu.roomDark;
    const revealed = !!contextMenu.roomRevealed;
    return (
      <div data-ctxmenu="1" style={box(contextMenu.x, contextMenu.y, 300)}>
        <MenuHeader title="Sala" {...head}>
          <span style={{ color: C.dim, fontSize: FS.xs }}>{dark ? (revealed ? 'boira · revelada' : 'amb boira') : 'sense boira'}</span>
        </MenuHeader>
        <div style={{ padding: '6px 8px', borderBottom: `1px solid ${C.border}` }}>
          <input aria-label="Nom de la sala"
            defaultValue={contextMenu.name}
            onKeyDown={e => { if (e.key === 'Enter') { onRenameRoom(rid, (e.target as HTMLInputElement).value); onClose(); } }}
            onBlur={e => onRenameRoom(rid, e.target.value)}
            style={fieldStyle}
          />
        </div>
        {/* Llista d'icona + verb (v5.86), com la resta de menús: «boira» en lloc de «sala fosca». */}
        <div style={{ padding: 4, display: 'flex', flexDirection: 'column' }}>
          {dark && <MenuItem icon={revealed ? <EyeOff size={14} /> : <Eye size={14} />} label={revealed ? 'Tornar a tapar' : 'Revelar'}
            onClick={() => onToggleRoomReveal(rid)} />}
          {dark && <MenuItem icon={<RotateCcw size={14} />} label="Tapar el que s'ha explorat" onClick={() => onResetExplored(rid)} />}
          <MenuItem icon={<DoorIcon size={14} />} label="Afegir una porta" hint="clic a la paret" onClick={() => onAddDoor(rid)} />
          <MenuItem icon={<MoonIcon size={14} />} label={dark ? 'Treure la boira' : 'Posar boira'} onClick={() => onSetRoomDark(rid, !dark)} />
          <RoomMusicItem music={roomMusic} ready={musicReady} onChange={m => onSetRoomMusic(rid, m)} />
          <MenuDivider />
          {confirmDelRoomId === rid ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '7px 8px', borderRadius: RADIUS.md, background: tint(C.enemy, 0.1), border: `1px solid ${tint(C.enemy, 0.35)}` }}>
              <span style={{ color: C.enemy, fontSize: FS.sm, fontWeight: 700 }}>Eliminar «{contextMenu.name}» i les seves parets?</span>
              <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                <Button style={{ flex: 1, background: C.enemy, borderColor: C.enemy, color: '#fff' }} onMouseDown={e => { e.stopPropagation(); onDeleteRoom(rid); onClose(); }}>
                  Eliminar
                </Button>
                <Button style={{ flex: 1 }} onMouseDown={e => { e.stopPropagation(); setConfirmDelRoomId(null); }}>
                  Cancel·lar
                </Button>
              </div>
            </div>
          ) : (
            <MenuItem danger icon={<Trash2 size={14} />} label="Eliminar la sala" onClick={() => setConfirmDelRoomId(rid)} />
          )}
        </div>
      </div>
    );
  }

  if (contextMenu.isMultiSelect && contextMenu.ids) {
    const ids = contextMenu.ids;
    const idsStr = ids.map(String);
    const libCount = ids.filter(tid => typeof tid === 'string' && tid.startsWith('lib_')).length;
    return (
      <div ref={setMenuEl} data-ctxmenu="1" style={box(contextMenu.x, contextMenu.y, 440)}>
        <MenuHeader title={contextMenu.name} {...head} />
        <ConditionPicker
          multi
          active={[]}
          onToggle={condId => idsStr.forEach(tid => onToggleCondition(tid, condId))}
          onClear={() => {
            onBeforeTokens('treure els estats', idsStr);
            const nc = { ...rConditions.current };
            idsStr.forEach(tid => delete nc[tid]);
            rConditions.current = nc; setConditions({ ...nc }); onBroadcast();
          }}
        />
        <div style={{ borderTop: `1px solid ${C.border}`, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {contextMenu.existingGroupId ? (
            <Button block variant="tint" color={C.magicBright} onMouseDown={e => { e.stopPropagation(); onDissolveGroup(contextMenu.existingGroupId!); onClose(); }}>
              <UnlinkIcon size={13} /> Dissoldre grup
            </Button>
          ) : (
            <Button block variant="tint" color={C.magicBright} onMouseDown={e => { e.stopPropagation(); onCreateGroup(ids, { x: e.clientX, y: e.clientY }); onClose(); }}>
              <LinkIcon size={13} /> Crear grup
            </Button>
          )}
          <Button block variant="danger" onMouseDown={e => {
            e.stopPropagation();
            onBeforeTokens('marcar tots derrotats', idsStr);
            const nd = { ...rDefeated.current };
            idsStr.forEach(tid => { if (!nd[tid]) { nd[tid] = true; defeatedAnimRef.current[tid] = 0; } });
            rDefeated.current = nd; setDefeated({ ...nd }); onBroadcast();
          }}>
            <SkullIcon size={13} /> Marcar tots derrotats
          </Button>
          {libCount > 0 && (
            <Button block variant="danger" onMouseDown={e => {
              e.stopPropagation();
              ids.forEach(tid => { if (typeof tid === 'string' && tid.startsWith('lib_')) removeLibEnemy(parseInt(tid.replace('lib_', ''))); });
              onClose();
            }}>
              <Trash2 size={13} /> Treure de l&apos;escena ({libCount})
            </Button>
          )}
        </div>
      </div>
    );
  }

  // ── Element del mapa (paret, porta, llum): menú curt amb les seves accions (v5.79) ──
  if (contextMenu.items) {
    return (
      <div data-ctxmenu="1" style={box(contextMenu.x, contextMenu.y, 170)}>
        <MenuHeader title={contextMenu.name} {...head}>
          {contextMenu.kindLabel && <span style={{ color: C.dim, fontSize: FS.xs }}>{contextMenu.kindLabel}</span>}
        </MenuHeader>
        <div style={{ padding: 4, display: 'flex', flexDirection: 'column' }}>
          {contextMenu.items.map(it => (
            <MenuItem key={it.label} danger={it.danger} icon={it.danger ? <Trash2 size={14} /> : undefined} label={it.label}
              onClick={() => { it.run(); onClose(); }} />
          ))}
        </div>
      </div>
    );
  }

  // ── Zona màgica / encanteri d'àrea ────────────────────────────────────────
  if (contextMenu.isPaintedZone || contextMenu.isAreaSpell) {
    return (
      <div data-ctxmenu="1" style={box(contextMenu.x, contextMenu.y, 140)}>
        <MenuHeader title={contextMenu.name} {...head}>
          <span style={{ color: C.dim, fontSize: FS.xs }}>{contextMenu.isPaintedZone ? 'Zona màgica' : 'Encanteri d\'àrea'}</span>
        </MenuHeader>
        <div style={{ padding: 8 }}>
          <Button block variant="danger" onMouseDown={e => { e.stopPropagation(); if (contextMenu.isPaintedZone) onDeletePaintedZone(id); else onDeleteAreaSpell(id); onClose(); }}>
            <Trash2 size={13} /> Eliminar {contextMenu.isPaintedZone ? 'zona' : 'encanteri'}
          </Button>
        </div>
      </div>
    );
  }

  // ── Token (jugador o enemic de la biblioteca) ────────────────────
  const isDefeated = !!defeated[id];
  const toggleDefeated = () => {
    onBeforeTokens(defeated[id] ? 'treure derrotat' : 'derrotar', [String(id)]);
    const nd = { ...rDefeated.current };
    if (nd[id]) delete nd[id]; else { nd[id] = true; defeatedAnimRef.current[id] = 0; }
    if (!nd[id]) delete defeatedAnimRef.current[id];
    rDefeated.current = nd; setDefeated({ ...nd }); onBroadcast();
  };

  // El nom, la vida i la resta de la fitxa es llegeixen de l'estat (no del `contextMenu`, que
  // és una foto del moment d'obrir-lo): així el menú es refresca mentre s'edita.
  const t = resolveToken(contextMenu.id, edit);
  if (!t) return null;
  const lib = t.lib;
  const pl = t.player;
  const actionBtn: React.CSSProperties = { flex: '1 1 auto', minWidth: 0 };
  return (
    <div key={t.key} ref={setMenuEl} data-ctxmenu="1" style={box(contextMenu.x, contextMenu.y, 460)}>
      <MenuHeader title={<NameField key={`${t.key}:${t.name}`} value={t.name} onCommit={t.rename} />} {...head}>
        {/* Derrotat és un interruptor amb nom: abans era un ✕ solt just on s'espera el botó
            de tancar el menú, i en tota la resta de l'app ✕ vol dir tancar o eliminar. */}
        <Button size="sm" variant="secondary" active={isDefeated} color={C.enemy}
          onMouseDown={e => { e.stopPropagation(); toggleDefeated(); }}
          title={isDefeated ? 'Derrotat · clic per tornar-lo a la vida' : 'Marcar com a derrotat (surt amb la X al mapa i se li salta el torn)'}>
          <SkullIcon size={12} /> {isDefeated ? 'Derrotat' : 'Derrotar'}
        </Button>
      </MenuHeader>

      {/* Menú curt (v5.91): a la vista, la vida, els estats amb nom, les accions ràpides i Parlar.
          La fitxa i els camps del token, plegats a «Fitxa i dades» (i també a la columna de la dreta). */}
      {pl && edit.onDeathSave && <DeathSavesPanel player={pl} dead={isDefeated} onSave={edit.onDeathSave} />}
      <div style={{ padding: '7px 8px 8px', display: 'flex', flexDirection: 'column', gap: 7 }}>
        {t.hpMax > 0 && <div style={{ display: 'flex' }}><HpControl hp={t.hp} hpMax={t.hpMax} onAdjust={t.adjustHp} size="md" /></div>}
        <ConditionChips active={conditions[id] || []} onToggle={condId => onToggleCondition(id, condId)} />
      </div>

      {/* Atacs, poders i conjurs: al panell d'accions de la dreta (v5.42). Aquí, un botó per obrir-lo. */}
      {(() => {
        const has = (pl || lib) && combatHas ? combatHas(t.key) : null;
        const showActions = contextMenu.canAttack && onOpenActions;
        if (!showActions && has === null) return null;
        return (
          <div style={{ padding: '6px 8px', borderTop: `1px solid ${C.border}`, display: 'flex', gap: 6 }}>
            {showActions && (
              <Button size="sm" variant="secondary" style={{ flex: 1 }} title="Veure'n les accions a la columna de la dreta"
                onMouseDown={e => { e.stopPropagation(); onOpenActions!(t.key); onClose(); }}>
                <SwordsIcon size={12} /> Accions
              </Button>
            )}
            {has !== null && onToggleInCombat && (
              <Button size="sm" variant="secondary" style={{ flex: 1 }}
                title={has ? 'Treure\'l de la cua d\'iniciativa' : 'Afegir-lo al final de la cua d\'iniciativa'}
                onMouseDown={e => { e.stopPropagation(); onToggleInCombat(t.key); }}>
                {has ? 'Treure del combat' : '+ Afegir al combat'}
              </Button>
            )}
          </div>
        );
      })()}

      {onRipple && (conditions[t.key] ?? []).includes('invisible') && (
        <div style={{ padding: '6px 8px', borderTop: `1px solid ${C.border}` }}>
          <Button size="sm" block variant="secondary" title="Invisible: una ona breu on és, però no el veuen"
            onMouseDown={e => { e.stopPropagation(); onRipple(t.key); }}>
            Fer soroll (ona on és)
          </Button>
        </div>
      )}

      <TokenSpeech tokenKey={t.key} dialogs={dialogs[t.key] ?? []}
        onSpeak={(text, kind) => { onSpeak(t.key, text, kind); onClose(); }}
        onPlay={dlgId => { onPlayDialog(t.key, dlgId); onClose(); }}
        onEdit={() => { onEditDialogs(t.key); onClose(); }} />

      <Fold title="Fitxa i dades" open={sheetOpen} onToggle={setSheetOpen}>
        <div style={{ padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 7 }}>
          <TokenFields t={t} p={edit} />
        </div>
        {pl && <RestButtons onRest={k => characters.onRest(pl.id, k)} />}
        {lib && <MonsterBlock monster={monsterForEnemy(lib)} defenses={enemyDefenses(lib)} />}
        {pl && (() => {
          const ch = characterFor(pl, characters.characters);
          return ch ? <MonsterBlock player monster={monsterFromCharacter(ch)} /> : null;
        })()}
        {pl && <CharacterSection player={pl} p={{ ...characters, onShowSheet: (cid, key) => { characters.onShowSheet(cid, key); onClose(); } }} />}
      </Fold>

      <div style={{ borderTop: `1px solid ${C.border}`, padding: '6px 8px 8px' }}>
        {pl && confirmDelPlayer === t.key ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: FS.sm, color: C.enemy, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Eliminar {t.name}?</span>
            <Button size="sm" variant="danger" onMouseDown={e => { e.stopPropagation(); onRemovePlayer(pl.id); onClose(); }}>Sí, eliminar</Button>
            <Button size="sm" onMouseDown={e => { e.stopPropagation(); setConfirmDelPlayer(null); }}>No</Button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {contextMenu.existingGroupId && (
              <Button size="sm" variant="secondary" style={actionBtn} onMouseDown={e => { e.stopPropagation(); onLeaveGroup(contextMenu.id); onClose(); }}>
                <UnlinkIcon size={11} /> Sortir del grup
              </Button>
            )}
            <Button size="sm" variant="tint" color={C.magicBright} style={actionBtn} title="Presentació del boss a les pantalles de jugador"
              onMouseDown={e => { e.stopPropagation(); onOpenSceneConfig(); }}>
              <ZapIcon size={11} /> Cinemàtica
            </Button>
            {lib && (
              <Button size="sm" variant="danger" style={actionBtn} onMouseDown={e => { e.stopPropagation(); removeLibEnemy(lib.id); onClose(); }}>
                <Trash2 size={11} /> Treure de l&apos;escena
              </Button>
            )}
            {pl && (
              <Button size="sm" variant="danger" style={actionBtn} title="Treu el jugador de la partida"
                onMouseDown={e => { e.stopPropagation(); setConfirmDelPlayer(t.key); }}>
                <Trash2 size={11} /> Eliminar jugador
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
