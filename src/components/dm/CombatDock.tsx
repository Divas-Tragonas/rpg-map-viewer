'use client';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SwordsIcon, StepForward, GearIcon, FastForwardIcon, ScrollIcon, CheckIcon, RotateCcw, ChevronDown, X, CrosshairIcon } from '@/components/icons';
import { Button } from '@/components/ui/Button';
import { hpColor } from '@/components/ui/HpControl';
import { deathPhase } from '@/lib/rules/death-saves';
import { C, FS, RADIUS, SHADOW, tint, BP } from '@/constants';
import { useMediaQuery } from '@/hooks/useCompact';
import { useSwipe as useBaseSwipe } from '@/hooks/useSwipe';
import { resolveToken, type TokenEditProps } from '@/components/dm/TokenFields';
import { type TokenActionsProps } from '@/components/dm/TokenActions';
import { RAIL_TOP } from '@/components/dm/RightRail';
import { CombatStartDialog } from '@/components/dm/CombatStartDialog';
import { Avatar, TokenDetail, LogList, MemberChips, buildSlots, tokenInfo, label, type Slot } from '@/components/dm/CombatColumn';
import { movementLimit } from '@/lib/rules/conditions';
import { budgetFor, isTurnToken } from '@/lib/turn';
import type { ApiCharacter } from '@/lib/api';
import type { CombatLogEntry, ConditionsMap, DefeatedMap, LibEnemy, Player, TurnState } from '@/types';

/**
 * Moll de combat del mòbil (v5.97): el que a l'escriptori és la columna de la dreta (`CombatColumn`),
 * en un full enganxat a baix, a l'abast del polze. Substitueix la barra de torns i el panell flotant
 * d'accions que hi havia abans al mòbil (la barra només hi cabia el xip del torn i el panell tapava
 * mig mapa per dalt). De baix a dalt:
 *
 *  - Controls: ronda, ordenar, historial, saltar ronda, acabar i **Següent** (gran, a la dreta).
 *  - Cua: un avatar per participant (o grup), amb la vida a sota. Tocar-lo mostra les seves accions;
 *    mantenir-lo premut obre el menú del token.
 *  - Detall plegable del token vist: vida, estats (+ Estat), atacs/poders/conjurs i «Fitxa i dades»,
 *    les mateixes peces que la columna (`TokenDetail`).
 *
 * Mentre una acció espera el destí, el detall es plega sol i queda una franja «Toca l'objectiu»:
 * el mapa queda lliure per apuntar. Fora de combat: el botó «Iniciar combat» i, si s'obre amb ⚔,
 * les accions del token seleccionat.
 */

interface Props {
  turn: TurnState;
  players: Player[];
  libEnemies: LibEnemy[];
  defeated: DefeatedMap;
  conditions: ConditionsMap;
  onToggleCondition: (key: string, id: string) => void;
  pixel?: boolean;
  log: CombatLogEntry[];
  characters: ApiCharacter[];
  tokenGroupsRef: React.MutableRefObject<Map<number | string, string>>;
  groupNamesRef: React.MutableRefObject<Map<string, string>>;
  onStart: (ids: (number | string)[], groups: { id: string; name: string; ids: (number | string)[] }[]) => void;
  onEnd: () => void;
  onAdvance: () => void;
  onAdvanceRound: () => void;
  onRecoverTurn: (id: number | string) => void;
  onReorder: (order: (number | string)[]) => void;
  selectedKey: string | null;
  pickKey: string | null;
  onPick: (key: string | null) => void;
  onSelectToken: (key: string) => void;
  onTokenMenu: (key: string, x: number, y: number) => void;
  /** Detall obert (en combat) o accions obertes (fora de combat): el botó ⚔ de la rail el commuta. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cancel·la l'acció que espera el destí (com l'Esc). */
  onCancelArmed: () => void;
  /** Alçada que ocupa a baix (per als avisos i els panells que no s'hi han de posar a sota). */
  onHeight?: (h: number) => void;
  edit: TokenEditProps;
  getArmed: () => string | null;
  /** Nom i abast de l'acció que espera el destí («Javalina · 30/120 ft»). */
  getArmedHint?: () => string | null;
  actions: Omit<TokenActionsProps, 'tokenKey' | 'player' | 'lib' | 'armed'>;
}

const PRESS_MS = 450;
const CHIP = 32;        // avatar d'un participant
const CHIP_ON = 38;     // avatar del que té el torn
const SWIPE = 36;       // px de lliscament per canviar d'alçada

export function CombatDock(p: Props) {
  const { turn, players, libEnemies, defeated, conditions, pixel, log, edit, getArmed, actions, open, onOpenChange } = p;
  const [armed, setArmed] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const getHint = p.getArmedHint;
  useEffect(() => {
    const iv = window.setInterval(() => {
      setArmed(a => { const n = getArmed(); return n === a ? a : n; });
      setHint(h => { const n = getHint?.() ?? null; return n === h ? h : n; });
    }, 150);
    return () => window.clearInterval(iv);
  }, [getArmed, getHint]);
  const [starting, setStarting] = useState<null | { groups: Map<number | string, string>; names: Map<string, string> }>(null);
  const [pop, setPop] = useState<null | 'round' | 'end' | 'log'>(null);
  const [editMode, setEditMode] = useState(false);
  // Alçada del moll (v6.02): 0 = mínim (només el torn i «Següent»), 1 = la cua i els controls,
  // 2 = també el detall del token. Es canvia lliscant amunt o avall (o tocant la nansa).
  const [mini, setMini] = useState(false);
  // Mòbil ajagut: no hi ha alçada per a un full a baix; el moll va a la dreta, com la columna de l'escriptori.
  const side = useMediaQuery(`(min-width: ${BP.phone + 1}px)`);
  const activeKey = turn.active ? String(turn.order[turn.turnIndex] ?? '') : '';
  const viewKey = p.pickKey ?? (turn.active ? activeKey : p.selectedKey);

  // Alçada ocupada (mesurada): la fan servir el `DMView` per als avisos i els panells.
  const rootRef = useRef<HTMLDivElement>(null);
  const onHeight = useRef(p.onHeight);
  const sideRef = useRef(side);
  useEffect(() => { onHeight.current = p.onHeight; sideRef.current = side; });
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => onHeight.current?.(sideRef.current ? 0 : Math.round(window.innerHeight - el.getBoundingClientRect().top)));
    ro.observe(el);
    return () => { ro.disconnect(); onHeight.current?.(0); };
  }, []);

  // En passar el torn, l'avatar actiu es desplaça sol a la vista.
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stripRef.current?.querySelector('[data-active="1"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [activeKey, turn.round]);
  // Torn d'un jugador que està morint: el detall s'obre sol, que hi ha la tirada de salvació.
  const dyingTurn = turn.active && players.some(pl => `pl_${pl.id}` === activeKey && deathPhase(pl, !!defeated[activeKey]) === 'dying');
  const openDock = useRef(onOpenChange);
  useEffect(() => { openDock.current = onOpenChange; });
  useEffect(() => { if (dyingTurn) openDock.current(true); }, [dyingTurn, activeKey, turn.round]);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (pop === 'log' && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [pop, log.length]);

  // Mantenir premut un avatar = menú del token (al dit no hi ha clic dret).
  const press = useRef<{ t: ReturnType<typeof setTimeout>; fired: boolean } | null>(null);
  const pressStart = (key: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const { clientX: x, clientY: y } = e;
    pressEnd();
    press.current = { fired: false, t: setTimeout(() => { if (press.current) press.current.fired = true; p.onTokenMenu(key, x, y); }, PRESS_MS) };
  };
  const pressEnd = () => { if (press.current) clearTimeout(press.current.t); };

  const info = (id: number | string) => tokenInfo(id, players, libEnemies, pixel);
  const feetFor = (key: string) => {
    if (!turn.active || key !== activeKey || !key.startsWith('pl_')) return undefined;
    return { left: movementLimit(turn.activeRemainingFt, conditions[key]).ft, total: budgetFor(key, players) };
  };
  const detail = (key: string) => (
    <TokenDetail tokenKey={key} edit={edit} conditions={conditions} onToggleCondition={p.onToggleCondition} armed={armed} actions={actions} feet={feetFor(key)} />
  );

  const swipe = useSwipe(side);
  // Tocar el mapa amb el dit plega el detall (queda la cua): el mapa recupera la pantalla sense
  // haver de lliscar. Només en combat, al full de baix.
  const openRef = useRef(open);
  const toggleRef = useRef(onOpenChange);
  useEffect(() => { openRef.current = open && turn.active && !side; toggleRef.current = onOpenChange; });
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && openRef.current && e.target instanceof HTMLCanvasElement) toggleRef.current(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const shell = (children: React.ReactNode) => (
    <div ref={rootRef} data-combat-dock="1" style={{
      position: 'absolute', right: 0, bottom: 0, zIndex: 13, display: 'flex', flexDirection: 'column', pointerEvents: 'none',
      ...(side ? { top: RAIL_TOP + 48, width: 320, justifyContent: 'flex-end' } : { left: 0, maxHeight: 'calc(100% - 96px)' }),
    }}>
      {children}
      {starting && (
        <CombatStartDialog players={players} libEnemies={libEnemies} defeated={defeated} characters={p.characters}
          tokenGroups={starting.groups} groupNames={starting.names}
          avatar={(id, size) => <Avatar info={info(id)} size={size} />}
          onCancel={() => setStarting(null)}
          onStart={(ids, groups) => { setStarting(null); p.onStart(ids, groups); }} />
      )}
    </div>
  );
  // El full té dues parts (v6.14): la de dalt (nansa, cua, detall) segueix el dit i canvia d'alçada;
  // la de baix (ronda, botonets i «Següent») no es mou mai, a cap alçada ni mentre es llisca, perquè
  // el polze els trobi sempre al mateix lloc. Lliscant avall, la part de dalt baixa per sota dels
  // botons; lliscant amunt, s'estira (un espai buit al final, el full no es despega de baix).
  const sheetFace: React.CSSProperties = {
    background: C.float, borderTop: `1px solid ${C.border}`, borderRadius: `${RADIUS.lg + 4}px ${RADIUS.lg + 4}px 0 0`, boxShadow: SHADOW.float,
    ...(side ? { borderLeft: `1px solid ${C.border}`, borderRadius: `${RADIUS.lg + 4}px 0 0 0` } : {}),
  };
  const dockSheet = (upper: React.ReactNode, lower: React.ReactNode, onUp?: () => void, onDown?: () => void) => (
    <div style={{ pointerEvents: 'auto', display: 'flex', flexDirection: 'column', minHeight: 0, ...(side ? { maxHeight: '100%' } : {}), touchAction: swipe.style.touchAction }}
      {...(side || !onUp || !onDown ? {} : swipe.bind(onUp, onDown))}>
      <div style={{ ...sheetFace, display: 'flex', flexDirection: 'column', minHeight: 0, flex: '0 1 auto', transform: swipe.upperShift, transition: swipe.style.transition }}>
        {upper}
        <div aria-hidden style={{ flexShrink: 0, height: swipe.stretch, transition: swipe.style.transition }} />
      </div>
      <div style={{ position: 'relative', zIndex: 1, flexShrink: 0, background: C.float, paddingBottom: 'var(--safe-bottom, env(safe-area-inset-bottom))', ...(side ? { borderLeft: `1px solid ${C.border}` } : {}) }}>
        {lower}
      </div>
    </div>
  );
  // Alçada del cos (detall, ordre, historial): al full de baix, una part de la pantalla; ajagut, el que quedi.
  const bodyMax = side ? 'none' : '32dvh';
  const openStart = () => setStarting({ groups: new Map(p.tokenGroupsRef.current), names: new Map(p.groupNamesRef.current) });

  // ── Fora de combat ─────────────────────────────────────────────────────────
  if (!turn.active) {
    const startBtn = (
      <Button variant={open ? 'primary' : 'secondary'} size="lg" block={open} onClick={openStart}
        style={open ? undefined : { borderRadius: 22, padding: '0 20px', height: 44, boxShadow: '0 4px 16px rgba(0,0,0,0.5)', background: 'rgba(13,17,23,0.95)' }}>
        <SwordsIcon size={16} /> Iniciar combat
      </Button>
    );
    if (!open) return shell(
      <div style={{ display: 'flex', justifyContent: 'center', padding: '0 8px calc(8px + var(--safe-bottom, env(safe-area-inset-bottom)))', pointerEvents: 'auto', alignSelf: 'center' }}>{startBtn}</div>,
    );
    return shell(dockSheet(
      <>
        <Grip onClick={() => onOpenChange(false)} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px 4px' }}>
          <span style={{ ...label, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Accions{viewKey ? <> · <b style={{ color: C.bright, textTransform: 'none', letterSpacing: 0, fontSize: FS.md }}>{info(viewKey).name}</b></> : null}
          </span>
          <CloseBtn onClick={() => onOpenChange(false)} />
        </div>
        {armed ? <ArmedBar hint={hint} onCancel={p.onCancelArmed} /> : (
          <div data-dock-body style={{ flex: '0 1 auto', minHeight: 0, maxHeight: bodyMax, overflowY: 'auto', overscrollBehavior: 'contain', touchAction: 'pan-y' }}>
            {viewKey ? detail(viewKey) : <div style={{ padding: '4px 12px 10px', color: C.dim, fontSize: FS.sm }}>Toca un token del mapa per veure les seves accions.</div>}
          </div>
        )}
      </>,
      <div style={{ padding: '6px 12px 8px' }}>{startBtn}</div>,
      () => {}, () => onOpenChange(false),
    ));
  }

  // ── En combat ──────────────────────────────────────────────────────────────
  const slots = buildSlots(turn);
  const slotActive = (s: Slot) => turn.turnIndex >= s.start && turn.turnIndex < s.start + s.ids.length;
  const moveSlot = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= slots.length) return;
    const n = [...slots]; [n[i], n[j]] = [n[j], n[i]];
    p.onReorder(n.flatMap(s => s.ids));
  };
  const viewSlot = viewKey ? slots.find(s => s.ids.map(String).includes(viewKey)) : undefined;
  const viewActive = !!viewKey && isTurnToken(turn, viewKey);

  // Cua horitzontal: un avatar per entrada, amb la vida a sota.
  const strip = (
    <div ref={stripRef} style={{ flexShrink: 0, display: 'flex', gap: 6, overflowX: 'auto', padding: '2px 12px 4px', scrollbarWidth: 'none', alignItems: 'flex-end', touchAction: 'pan-x' }}>
      {slots.map(s => {
        const active = slotActive(s);
        const grouped = s.ids.length > 1;
        const lead = active ? turn.order[turn.turnIndex] : (s.ids.find(k => !defeated[String(k)]) ?? s.ids[0]);
        const inf = grouped ? { ...info(lead), name: turn.groupNames?.[s.group ?? ''] ?? 'Grup' } : info(lead);
        const alive = s.ids.filter(k => !defeated[String(k)]).length;
        const dead = grouped ? alive === 0 : !!defeated[String(lead)];
        const seen = !!viewKey && s.ids.map(String).includes(viewKey);
        const t = grouped ? null : resolveToken(String(lead), edit);
        const hp = t && t.hpMax > 0 ? t.hp / t.hpMax : null;
        const size = active ? CHIP_ON : CHIP;
        return (
          <button key={String(s.ids[0])} type="button" data-active={active ? '1' : undefined}
            aria-label={`${inf.name}${active ? ' · té el torn' : ''}${dead ? ' · derrotat' : ''}`}
            onPointerDown={e => pressStart(String(lead), e)} onPointerUp={pressEnd} onPointerCancel={pressEnd} onPointerLeave={pressEnd}
            onContextMenu={e => { e.preventDefault(); p.onTokenMenu(String(lead), e.clientX, e.clientY); }}
            onClick={() => {
              if (press.current?.fired) { press.current = null; return; }
              if (swipe.justDragged()) return;
              if (seen && !active) p.onPick(null);
              else { p.onPick(String(lead)); p.onSelectToken(String(lead)); onOpenChange(true); }
            }}
            style={{
              flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: 0, background: 'none', border: 'none', cursor: 'pointer',
              WebkitTouchCallout: 'none', userSelect: 'none', touchAction: 'pan-x',
            }}>
            <span style={{
              position: 'relative', display: 'flex', borderRadius: '50%', padding: 2,
              boxShadow: active ? `0 0 0 2px ${C.accent}, 0 0 12px ${tint(C.accent, 0.5)}` : seen ? `0 0 0 2px ${tint(C.accent, 0.45)}` : undefined,
            }}>
              <Avatar info={inf} size={size} dim={dead} />
              {grouped && <span style={{ position: 'absolute', right: -4, bottom: -2, fontSize: 10, fontWeight: 800, color: C.bright, background: C.dark, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0 3px' }}>{alive}/{s.ids.length}</span>}
            </span>
            <span style={{ width: size - 6, height: 3, borderRadius: 2, background: C.dark, overflow: 'hidden', visibility: hp === null ? 'hidden' : undefined }}>
              <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(1, hp ?? 0)) * 100}%`, background: t ? hpColor(t.hp, t.hpMax) : C.dim }} />
            </span>
          </button>
        );
      })}
    </div>
  );

  // Capçalera del token vist (toca-la per plegar o desplegar el detall).
  const head = viewKey && (
    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px 2px', minHeight: 34 }}>
      <button type="button" onClick={() => onOpenChange(!open)} aria-expanded={open} aria-label={open ? 'Plegar' : 'Desplegar'}
        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: C.bright, minHeight: 32 }}>
        <span style={{ ...label, flexShrink: 0, color: viewActive ? C.accent : C.dim }}>{viewActive ? 'Torn de' : 'Mirant'}</span>
        <span style={{ fontWeight: 700, fontSize: FS.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{info(viewKey).name}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', color: C.dim, transform: open ? undefined : 'rotate(180deg)', transition: 'transform .2s' }}><ChevronDown size={16} /></span>
      </button>
      {!viewActive && viewSlot && !viewSlot.ids.some(k => isTurnToken(turn, String(k))) && (
        <Button size="sm" variant="secondary" onClick={() => p.onRecoverTurn(viewSlot.ids[0])} title="Torna el torn a aquest token amb els peus que li quedaven"><RotateCcw size={11} /> Tornar-li el torn</Button>
      )}
    </div>
  );

  let body: React.ReactNode = null;
  if (pop === 'log') body = <div data-dock-body style={{ flex: '0 1 auto', minHeight: 0, maxHeight: bodyMax, display: 'flex', flexDirection: 'column', touchAction: 'pan-y' }}><LogList log={log} listRef={logRef} /></div>;
  else if (editMode) body = (
    <div data-dock-body style={{ flex: '0 1 auto', minHeight: 0, maxHeight: bodyMax, overflowY: 'auto', overscrollBehavior: 'contain', padding: '4px 8px', touchAction: 'pan-y' }}>
      <div style={{ ...label, padding: '0 4px 6px' }}>Ordre del combat</div>
      {slots.map((s, i) => {
        const grouped = s.ids.length > 1;
        const inf = grouped ? { ...info(s.ids[0]), name: turn.groupNames?.[s.group ?? ''] ?? 'Grup' } : info(s.ids[0]);
        return (
          <div key={String(s.ids[0])} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', marginBottom: 4, borderRadius: RADIUS.md, background: C.panel, border: `1px solid ${slotActive(s) ? C.accent : C.border}` }}>
            <span style={{ width: 16, textAlign: 'right', color: C.dim, fontSize: FS.xs, fontWeight: 700 }}>{i + 1}</span>
            <Avatar info={inf} size={28} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 600, color: C.bright, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inf.name}</span>
            <Button size="sm" variant="secondary" disabled={i === 0} onClick={() => moveSlot(i, -1)} aria-label="Pujar" style={{ width: 40 }}>▲</Button>
            <Button size="sm" variant="secondary" disabled={i === slots.length - 1} onClick={() => moveSlot(i, 1)} aria-label="Baixar" style={{ width: 40 }}>▼</Button>
          </div>
        );
      })}
    </div>
  );
  else if (armed) body = <ArmedBar hint={hint} onCancel={p.onCancelArmed} />;
  else if (open && viewKey) body = (
    <div data-dock-body style={{ flex: '0 1 auto', minHeight: 0, maxHeight: bodyMax, overflowY: 'auto', overscrollBehavior: 'contain', borderTop: `1px solid ${C.border}`, background: C.bg, touchAction: 'pan-y' }}>
      {viewSlot && viewSlot.ids.length > 1 && <MemberChips ids={viewSlot.ids.map(String)} viewKey={viewKey} info={k => info(k)} defeated={defeated} onPick={k => { p.onPick(k); p.onSelectToken(k); }} />}
      {detail(viewKey)}
    </div>
  );

  const confirm = (pop === 'round' || pop === 'end') && (
    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, margin: '0 12px 6px', padding: '6px 10px', borderRadius: RADIUS.md, background: tint(pop === 'end' ? C.enemy : C.accent, 0.1), border: `1px solid ${tint(pop === 'end' ? C.enemy : C.accent, 0.35)}` }}>
      <span style={{ flex: 1, fontSize: FS.sm, color: C.bright, fontWeight: 700 }}>{pop === 'end' ? 'Finalitzar el combat?' : `Saltar a la ronda ${turn.round + 1}?`}</span>
      <Button size="sm" variant={pop === 'end' ? 'danger' : 'primary'} onClick={() => { setPop(null); if (pop === 'end') p.onEnd(); else p.onAdvanceRound(); }}>Sí</Button>
      <Button size="sm" onClick={() => setPop(null)}>No</Button>
    </div>
  );

  const round = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 34, lineHeight: 1 }} aria-label={`Ronda ${turn.round}`}>
      <span style={{ ...label, fontSize: 9, letterSpacing: 0 }}>Ronda</span>
      <span style={{ color: C.bright, fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{turn.round}</span>
    </div>
  );
  const level = side ? 2 : mini && !editMode && pop !== 'log' ? 0 : open ? 2 : 1;
  const up = () => { if (level === 0) setMini(false); else if (level === 1) onOpenChange(true); };
  const down = () => { if (level === 2) onOpenChange(false); else if (level === 1) { setMini(true); setPop(null); setEditMode(false); } };

  const controls = (
    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderTop: `1px solid ${C.border}` }}>
      {round}
      <DockBtn active={editMode} title={editMode ? 'Acabar d\'ordenar' : 'Canviar l\'ordre'} onClick={() => { setEditMode(v => !v); setPop(null); }}><GearIcon size={16} /></DockBtn>
      <DockBtn active={pop === 'log'} title="Historial del combat" onClick={() => setPop(v => (v === 'log' ? null : 'log'))} badge={log.length || undefined}><ScrollIcon size={16} /></DockBtn>
      <DockBtn active={pop === 'round'} title="Acabar la ronda ara" onClick={() => setPop(v => (v === 'round' ? null : 'round'))}><FastForwardIcon size={14} /></DockBtn>
      <DockBtn active={pop === 'end'} danger title="Acabar el combat" onClick={() => setPop(v => (v === 'end' ? null : 'end'))}><X size={16} /></DockBtn>
      {editMode
        ? <Button variant="primary" size="lg" onClick={() => setEditMode(false)} style={{ flex: 1, height: 38 }}><CheckIcon size={14} /> Fet</Button>
        : <Button variant="primary" size="lg" onClick={p.onAdvance} title="Passar el torn al següent (Enter)" style={{ flex: 1, height: 38 }}>Següent <StepForward size={14} /></Button>}
    </div>
  );

  // Mínim: el nom de qui té el torn (tocar-lo torna a obrir el moll) i, a sota, els mateixos controls
  // que a les altres alçades, al mateix lloc.
  if (level === 0) {
    const inf = info(activeKey);
    return shell(dockSheet(
      <>
        <Grip onClick={up} />
        {armed ? <ArmedBar hint={hint} onCancel={p.onCancelArmed} /> : (
          <button type="button" onClick={() => { if (!swipe.justDragged()) up(); }} aria-label="Obrir el moll de combat"
            style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, margin: '0 12px 6px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.bright, minHeight: 32, textAlign: 'left' }}>
            <span style={{ display: 'flex', borderRadius: '50%', padding: 1, boxShadow: `0 0 0 2px ${C.accent}` }}><Avatar info={inf} size={24} /></span>
            <span style={{ ...label, flexShrink: 0, color: C.accent }}>Torn de</span>
            <span style={{ fontWeight: 700, fontSize: FS.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{inf.name}</span>
          </button>
        )}
        {confirm}
      </>,
      controls, up, down,
    ));
  }

  return shell(dockSheet(
    <>
      {!side && <Grip onClick={() => (level === 2 ? down() : up())} />}
      {strip}
      {level === 2 && !editMode && pop !== 'log' && head}
      {(level === 2 || editMode || pop === 'log' || armed) && body}
      {confirm}
    </>,
    controls, up, down,
  ));
}

/**
 * Lliscar el moll amunt o avall amb el dit (v6.03, sobre `useSwipe` de `hooks/useSwipe.ts`): el full
 * segueix el dit i, en deixar-lo anar, puja o baixa una alçada si s'ha mogut prou (o ha anat de
 * pressa). No comença dins del cos (`data-dock-body`, que fa scroll) ni dels camps; la cua llisca
 * de costat (`pan-x`) i, si el gest és vertical, també serveix. Un toc que ha acabat en lliscament
 * no és clic (la captura passa al full).
 */
function useSwipe(off: boolean) {
  const cb = useRef<{ up: () => void; down: () => void }>({ up: () => {}, down: () => {} });
  const last = useRef(0);
  const sw = useBaseSwipe('y', {
    onEnd: (d, v) => {
      last.current = Date.now();
      if (d > SWIPE || (d > 20 && v > 0.5)) cb.current.down();
      else if (d < -SWIPE || (d < -20 && v < -0.5)) cb.current.up();
    },
  });
  const bind = (onUp: () => void, onDown: () => void) => {
    cb.current = { up: onUp, down: onDown };
    if (off) return {};
    return {
      ...sw.handlers,
      onPointerDown: (e: React.PointerEvent) => {
        if ((e.target as Element).closest('[data-dock-body], input, textarea, select')) return;
        sw.handlers.onPointerDown(e);
      },
    };
  };
  const dy = sw.drag;
  return {
    bind,
    style: { transition: dy ? 'none' : 'transform .2s ease, height .2s ease', touchAction: off ? undefined : 'none' } as React.CSSProperties,
    /** Avall: la part de dalt baixa (per sota dels controls, que no es mouen). */
    upperShift: dy > 0 ? `translateY(${dy}px)` : undefined,
    /** Amunt: la part de dalt s'estira (amb resistència) sense despegar el full de baix. */
    stretch: dy < 0 ? Math.round(-dy * 0.3) : 0,
    /** El clic que ve just després d'un lliscament no compta. */
    justDragged: () => Date.now() - last.current < 300,
  };
}

/** Nansa del full: es veu que es pot lliscar; tocar-la puja o baixa una alçada. */
function Grip({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Canviar l'alçada del moll"
      style={{ flexShrink: 0, alignSelf: 'stretch', height: 16, padding: 0, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ width: 36, height: 4, borderRadius: 2, background: C.border }} />
    </button>
  );
}

/** Franja de mentre una acció espera el destí: el mapa queda lliure per tocar l'objectiu. */
function ArmedBar({ onCancel, inline, hint }: { onCancel: () => void; inline?: boolean; hint?: string | null }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: inline ? 0 : '0 12px 6px', padding: '6px 6px 6px 12px', borderRadius: RADIUS.md, background: tint(C.accent, 0.1), border: `1px solid ${tint(C.accent, 0.4)}` }}>
      <CrosshairIcon size={15} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
        <span style={{ color: C.bright, fontSize: FS.sm, fontWeight: 600 }}>Toca l&apos;objectiu al mapa</span>
        {hint && <span style={{ color: C.dim, fontSize: FS.xs, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{hint}</span>}
      </span>
      <Button size="sm" variant="secondary" onClick={onCancel}>Cancel·lar</Button>
    </div>
  );
}

function CloseBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ui-close" onClick={onClick} aria-label="Tancar"
      style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', color: C.dim, cursor: 'pointer', borderRadius: RADIUS.md }}>
      <X size={15} />
    </button>
  );
}

function DockBtn({ children, onClick, title, active, danger, badge }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean; danger?: boolean; badge?: number }) {
  const col = danger ? C.enemy : C.accent;
  return (
    <button type="button" onClick={onClick} title={title} aria-label={title}
      style={{ position: 'relative', flexShrink: 0, width: 36, height: 36, borderRadius: RADIUS.md, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        border: `1px solid ${active ? col : C.border}`, background: active ? tint(col, 0.13) : 'transparent', color: active ? col : C.dim }}>
      {children}
      {badge !== undefined && <span style={{ position: 'absolute', top: -5, right: -5, minWidth: 16, height: 16, padding: '0 3px', boxSizing: 'border-box', borderRadius: 8, background: C.panel, border: `1px solid ${C.border}`, color: C.text, fontSize: 9, lineHeight: '14px', textAlign: 'center' }}>{badge}</span>}
    </button>
  );
}
