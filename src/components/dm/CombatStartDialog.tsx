'use client';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C, FS, RADIUS, BP } from '@/constants';
import { useCoarsePointer, useMediaQuery } from '@/hooks/useCompact';
import { Button } from '@/components/ui/Button';
import { DialogHeader } from '@/components/ui/Dialog';
import { CheckIcon, EyeOff, SkullIcon, SwordsIcon } from '@/components/icons';
import type { Player, LibEnemy, DefeatedMap } from '@/types';
import type { ApiCharacter } from '@/lib/api';
import { characterFor, sheetOf } from '@/lib/characters';
import { monsterForEnemy } from '@/lib/db-enemies';

/** Un participant possible: un token, o un grup d'enemics que juga junt (un sol torn). */
export interface StartEntry {
  key: string;
  ids: (number | string)[];
  name: string;
  isPlayer: boolean;
  /** Grup que juga junt (id i nom). */
  group?: { id: string; name: string };
  /** Amagat als jugadors (ull tancat) o derrotat: surten sense marcar. */
  hidden: boolean;
  defeated: boolean;
  /** Modificador d'iniciativa de la fitxa o del bloc («+2»), només de referència. */
  initMod?: string;
}

interface Props {
  players: Player[];
  libEnemies: LibEnemy[];
  defeated: DefeatedMap;
  characters: ApiCharacter[];
  /** Grups de tokens (`clau → id del grup`) i els seus noms. */
  tokenGroups: Map<number | string, string>;
  groupNames: Map<string, string>;
  /** Avatar d'un token (el mateix dels xips de la barra). */
  avatar: (id: number | string, size: number) => React.ReactNode;
  /** `order`: tots els participants en ordre de torn; `groups`: els que juguen junts. */
  onStart: (order: (number | string)[], groups: { id: string; name: string; ids: (number | string)[] }[]) => void;
  onCancel: () => void;
}

const modText = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** Tots els participants possibles: jugadors, grups d'enemics (un sol element) i la resta d'enemics. */
function buildEntries(p: Props): StartEntry[] {
  const out: StartEntry[] = [];
  for (const pl of p.players) {
    const key = `pl_${pl.id}`;
    const ch = characterFor(pl, p.characters);
    const init = ch ? sheetOf(ch).initiative : undefined;
    out.push({ key, ids: [key], name: pl.name, isPlayer: true, hidden: false, defeated: !!p.defeated[key], initMod: init?.trim() || undefined });
  }
  // Grups: només els seus enemics (els jugadors sempre juguen el seu torn).
  const members = new Map<string, string[]>();
  p.tokenGroups.forEach((gid, tid) => {
    const k = String(tid);
    if (!k.startsWith('lib_') || !p.libEnemies.some(en => `lib_${en.id}` === k)) return;
    members.set(gid, [...(members.get(gid) ?? []), k]);
  });
  const inGroup = new Set<string>();
  members.forEach((ids, gid) => {
    if (ids.length < 2) return;
    ids.forEach(k => inGroup.add(k));
    const ens = ids.map(k => p.libEnemies.find(en => `lib_${en.id}` === k)!);
    const mo = monsterForEnemy(ens[0]);
    const dex = mo?.abilities?.[1];
    out.push({
      key: `grp:${gid}`, ids, name: p.groupNames.get(gid) ?? 'Grup', isPlayer: false, group: { id: gid, name: p.groupNames.get(gid) ?? 'Grup' },
      hidden: ens.every(en => en.visible === false), defeated: ids.every(k => p.defeated[k]),
      initMod: dex !== undefined ? modText(Math.floor((dex - 10) / 2)) : undefined,
    });
  });
  for (const en of p.libEnemies) {
    const key = `lib_${en.id}`;
    if (inGroup.has(key)) continue;
    const dex = monsterForEnemy(en)?.abilities?.[1];
    out.push({
      key, ids: [key], name: en.name, isPlayer: false, hidden: en.visible === false, defeated: !!p.defeated[key],
      initMod: dex !== undefined ? modText(Math.floor((dex - 10) / 2)) : undefined,
    });
  }
  return out;
}

/**
 * Iniciar un combat **en un sol pas** (v5.83; abans eren dos: qui hi entra i ordre). Una fila per
 * participant amb casella, nom i camp d'iniciativa (les tirades les fa la taula: l'app NO tira
 * daus). Jugadors i enemics visibles surten marcats; els amagats i els derrotats, no, i van a baix.
 * En prémer Enter en un camp, la fila salta al seu lloc i el focus va a la següent buida; quan no
 * en queda cap, Enter comença. ▲▼ per desempatar. Els que no tenen número juguen al final.
 * Va en un portal al `body`: la barra de torns té `transform` i hi quedaria tancat.
 */
export function CombatStartDialog(props: Props) {
  const { avatar, onStart, onCancel } = props;
  const phone = useMediaQuery(`(max-width: ${BP.phone}px)`);
  const coarse = useCoarsePointer();
  const entries = useMemo(() => buildEntries(props), []); // eslint-disable-line react-hooks/exhaustive-deps
  const byKey = useMemo(() => new Map(entries.map(e => [e.key, e])), [entries]);
  const [sel, setSel] = useState<Set<string>>(() => new Set(entries.filter(e => !e.hidden && !e.defeated).map(e => e.key)));
  const [order, setOrder] = useState<string[]>(() => entries.map(e => e.key));
  const [init, setInit] = useState<Record<string, string>>({});
  const inputs = useRef(new Map<string, HTMLInputElement>());
  // Camp que ha d'agafar el focus després del pròxim render (les files es mouen en fixar-ne una).
  const wantFocus = useRef<string | null>(entries.find(e => !e.hidden && !e.defeated)?.key ?? null);

  const toggle = (k: string) => setSel(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const enemyKeys = entries.filter(e => !e.isPlayer).map(e => e.key);
  const allEnemies = enemyKeys.length > 0 && enemyKeys.every(k => sel.has(k));
  const toggleEnemies = () => setSel(s => {
    const n = new Set(s);
    enemyKeys.forEach(k => { if (allEnemies) n.delete(k); else n.add(k); });
    return n;
  });

  const num = (k: string) => { const v = parseInt(init[k] ?? '', 10); return Number.isNaN(v) ? null : v; };

  const start = (list: string[] = order) => {
    const ids: (number | string)[] = [];
    const groups: { id: string; name: string; ids: (number | string)[] }[] = [];
    // Els marcats amb número, en l'ordre de la llista; després els que no en tenen.
    const marked = list.filter(k => sel.has(k));
    for (const k of [...marked.filter(k => num(k) !== null), ...marked.filter(k => num(k) === null)]) {
      const e = byKey.get(k);
      if (!e) continue;
      ids.push(...e.ids);
      if (e.group) groups.push({ ...e.group, ids: e.ids });
    }
    if (ids.length) onStart(ids, groups);
  };

  /** Fixa la iniciativa d'una fila: la treu i la posa abans del primer que en tingui menys o cap. */
  const commit = (k: string) => {
    const v = num(k);
    let next = order;
    if (v !== null) {
      const rest = order.filter(x => x !== k);
      let at = rest.findIndex(x => { const w = num(x); return w === null || w < v; });
      if (at < 0) at = rest.length;
      next = [...rest.slice(0, at), k, ...rest.slice(at)];
      setOrder(next);
    }
    // Amb número: la primera buida. Sense (Enter per saltar-la): la buida següent, i si no n'hi ha, comença.
    const blank = (x: string) => x !== k && sel.has(x) && num(x) === null;
    const empty = v !== null ? next.find(blank) : next.slice(next.indexOf(k) + 1).find(blank);
    if (!empty) { start(next); return; }
    if (next !== order) wantFocus.current = empty;  // es pinta de nou: el focus, després
    else { const el = inputs.current.get(empty); el?.focus(); el?.select(); }
  };

  const move = (k: string, d: -1 | 1) => setOrder(o => {
    const shown = o.filter(x => sel.has(x));
    const i = shown.indexOf(k), j = i + d;
    if (i < 0 || j < 0 || j >= shown.length) return o;
    const a = o.indexOf(shown[i]), b = o.indexOf(shown[j]);
    const n = [...o]; [n[a], n[b]] = [n[b], n[a]]; return n;
  });

  useLayoutEffect(() => {
    const k = wantFocus.current;
    if (!k) return;
    wantFocus.current = null;
    const el = inputs.current.get(k);
    if (el) { el.focus(); el.select(); }
  });

  // Teclat en fase de captura: Enter i Esc són del diàleg (Enter, si no, passaria el torn; Esc
  // tornaria a l'eina de selecció). L'Enter dels camps el gestionen ells mateixos.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onCancel(); return; }
    if (e.key !== 'Enter') return;
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault(); e.stopImmediatePropagation();
    start();
  };
  useLayoutEffect(() => { keyRef.current = onKey; });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  const inList = order.filter(k => sel.has(k));
  const outList = order.filter(k => !sel.has(k));

  const row = (k: string, i: number, on: boolean) => {
    const e = byKey.get(k);
    if (!e) return null;
    return (
      <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', marginBottom: 4, borderRadius: RADIUS.md, background: on ? C.panel : 'transparent', border: `1px solid ${on ? C.border : 'transparent'}`, opacity: on ? 1 : 0.55 }}>
        <button type="button" onClick={() => toggle(k)} aria-pressed={on} aria-label={on ? `Treure ${e.name}` : `Afegir ${e.name}`}
          style={{ width: coarse ? 28 : 20, height: coarse ? 28 : 20, flexShrink: 0, borderRadius: RADIUS.sm, cursor: 'pointer', padding: 0,
            border: `1px solid ${on ? C.accent : '#3a4048'}`, background: on ? C.accent : 'transparent', color: C.onAccent,
            display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{on && <CheckIcon size={13} />}</button>
        {!phone && <span style={{ width: 18, textAlign: 'right', color: C.dim, fontWeight: 700, fontSize: FS.md }}>{on ? i + 1 : ''}</span>}
        {e.group
          ? <span style={{ display: 'flex' }}>{e.ids.slice(0, 3).map((id, j) => <span key={String(id)} style={{ marginLeft: j ? -14 : 0 }}>{avatar(id, 32)}</span>)}</span>
          : avatar(e.ids[0], 34)}
        <span onClick={() => toggle(k)} style={{ flex: 1, minWidth: 0, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <span style={{ color: C.bright, fontWeight: 700, fontSize: FS.lg }}>{e.name}</span>
          <span style={{ color: C.dim, fontSize: FS.xs, marginLeft: 6 }}>
            {e.group && `${e.ids.length} · un torn `}
            {e.hidden && <><EyeOff size={11} /> amagat </>}
            {e.defeated && <><SkullIcon size={11} /> derrotat</>}
          </span>
        </span>
        {on && <>
          <input
            ref={el => { if (el) inputs.current.set(k, el); else inputs.current.delete(k); }}
            value={init[k] ?? ''} inputMode="numeric" aria-label={`Iniciativa de ${e.name}`}
            placeholder={e.initMod ? `${e.initMod}` : '—'} title={e.initMod ? `Modificador d'iniciativa: ${e.initMod}` : undefined}
            onChange={ev => setInit(m => ({ ...m, [k]: ev.target.value.replace(/[^0-9-]/g, '') }))}
            onKeyDown={ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(k); } }}
            style={{ width: 60, height: 34, textAlign: 'center', fontSize: 18, fontWeight: 700, background: C.bg, color: C.bright, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, outline: 'none' }} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <button type="button" onClick={() => move(k, -1)} disabled={i === 0} aria-label="Pujar" style={arrow(i === 0, coarse)}>▲</button>
            <button type="button" onClick={() => move(k, 1)} disabled={i === inList.length - 1} aria-label="Baixar" style={arrow(i === inList.length - 1, coarse)}>▼</button>
          </span>
        </>}
      </div>
    );
  };

  // Mòbil dret: full a baix a tota l'amplada (com `Dialog`), a l'abast del polze.
  const sheet = phone;
  const body = (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: sheet ? 'flex-end' : 'center', justifyContent: 'center', padding: sheet ? 0 : 16, fontFamily: 'system-ui,sans-serif' }}>
      <div role="dialog" aria-label="Iniciar combat"
        style={{
          width: 'min(560px, 100%)', maxHeight: 'min(86dvh, 860px)', display: 'flex', flexDirection: 'column',
          background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: '0 12px 48px rgba(0,0,0,0.8)',
          ...(sheet ? { borderRadius: `${RADIUS.lg + 4}px ${RADIUS.lg + 4}px 0 0`, borderBottom: 'none', paddingBottom: 'var(--safe-bottom, env(safe-area-inset-bottom))' } : {}),
        }}>
        <DialogHeader icon={<SwordsIcon size={18} />} title="Iniciar combat" onClose={onCancel}
          actions={enemyKeys.length > 0 && <Button size="sm" variant="ghost" onClick={toggleEnemies} style={{ color: C.text }}>{allEnemies ? 'Cap enemic' : 'Tots els enemics'}</Button>} />

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 14px' }}>
          {entries.length === 0 && <div style={{ color: C.dim }}>No hi ha cap token a l&apos;escena.</div>}
          {inList.map((k, i) => row(k, i, true))}
          {outList.length > 0 && <div style={{ margin: '10px 8px 4px', color: C.dim, fontSize: FS.xs, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Fora del combat</div>}
          {outList.map((k, i) => row(k, i, false))}
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '12px 14px', borderTop: `1px solid ${C.border}` }}>
          <Button style={{ flex: 1 }} onClick={onCancel}>Cancel·lar</Button>
          <Button variant="primary" style={{ flex: 2 }} disabled={inList.length === 0} onClick={() => start()}>Començar combat ({inList.length})</Button>
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}

const arrow = (off: boolean, coarse: boolean): React.CSSProperties => ({
  width: coarse ? 36 : 26, height: coarse ? 22 : 17, padding: 0, fontSize: coarse ? 11 : 9, lineHeight: 1, cursor: off ? 'default' : 'pointer',
  background: C.dark, color: off ? '#3a4048' : C.text, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm,
});
