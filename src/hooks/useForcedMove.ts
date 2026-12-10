'use client';
import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { ELEMENTS_BY_ID, FORCED_PATH_SPEED } from '@/constants';
import type { DMRefs } from '@/hooks/useDMRefs';
import type { useDMActions } from '@/hooks/useDMActions';
import { setForcedPreview } from '@/lib/render/forced';
import { tokenSlots } from '@/lib/render/token-geom';
import { gridOf } from '@/lib/rules/cells';
import { forcedImpactStore, forcedMove, forcedMoveAll, forcedText, impactDice, type ForcedResult } from '@/lib/rules/forced-move';
import { effectiveWalls } from '@/lib/rooms/doors';
import { mapToClient } from '@/lib/screen';
import { tileBlocker } from '@/lib/tilemap/render';
import type { CombatLogEntry, DamagePrompt, Notify, Point, PosMap } from '@/types';

type Actions = ReturnType<typeof useDMActions>;

/**
 * Moviment forçat (empènyer i estirar, v5.44; tret de `DMView` a la v5.64): previsualització amb
 * fletxes, aplicar-lo amb un sol pas de desfer, i la cua de pop-ups de dany pels cops contra una
 * paret o una criatura (regla de la casa).
 */
export function useForcedMove(R: DMRefs, deps: {
  setDamagePrompt: Dispatch<SetStateAction<DamagePrompt | null>>;
  setPos: (p: PosMap) => void;
  _recordTokens: Actions['_recordTokens'];
  _broadcastState: Actions['_broadcastState'];
  notify: Notify;
  logCombat: (text: string, tone: CombatLogEntry['tone']) => CombatLogEntry | null;
  tokNameOf: (key: string) => string;
}) {
  const { setDamagePrompt, setPos, _recordTokens, _broadcastState, notify, logCombat, tokNameOf } = deps;
  // Pop-ups de dany en cua: el cop per estampar-se (regla de la casa) pot afectar dos tokens alhora.
  const damageQueueRef = useRef<DamagePrompt[]>([]);
  const queueDamage = useCallback((p: DamagePrompt) => {
    setDamagePrompt(cur => { if (cur) { damageQueueRef.current.push(p); return cur; } return p; });
  }, []);
  const closeDamage = useCallback(() => { setDamagePrompt(damageQueueRef.current.shift() ?? null); }, []);
  /** Capsa d'un token a la finestra (per col·locar-hi un pop-up al costat). */
  const anchorOf = useCallback((key: string) => {
    const s = tokenSlots(R, false).find(x => x.key === key);
    if (!s) return null;
    const a = mapToClient(R, { x: s.x - s.R, y: s.y - s.R }), z = mapToClient(R, { x: s.x + s.R, y: s.y + s.R });
    return a && z ? { l: a.x, t: a.y, r: z.x, b: z.y } : null;
  }, [R]);
  /** Geometria per al moviment forçat: graella, parets efectives, objectes sòlids i zones. */
  const forcedBase = useCallback(() => {
    const g = gridOf(R.rGridSize.current, R.rGridOriginX.current, R.rGridOriginY.current);
    if (!g) return null;
    return {
      grid: g, slots: tokenSlots(R, false),
      walls: effectiveWalls(R.rWalls.current, R.rDoors.current),
      blocked: tileBlocker(R.rTileLive.current, R.rDoors.current),
      zones: R.rPaintedZones.current,
    };
  }, [R]);
  /** Mou els tokens empesos o estirats: animació ràpida, un sol pas de desfer, avisos i historial. */
  const applyForced = useCallback((results: ForcedResult[], label: string) => {
    const moved = results.filter(r => r.movedFt > 0);
    if (moved.length) {
      _recordTokens(label, moved.map(r => r.key));
      const np = { ...R.rPos.current };
      for (const r of moved) {
        const isPl = r.key.startsWith('pl_');
        const Rv = isPl ? (R.rTokenSizeOverride.current[r.key] ?? 22) : 0;
        const from = R.rPos.current[r.key] ?? { x: r.from.x - Rv, y: r.from.y - Rv };
        const to = { x: r.to.x - Rv, y: r.to.y - Rv };
        np[r.key] = to;
        R.rMovePath.current[r.key] = { pts: [{ ...from }, to], t: 0, speed: FORCED_PATH_SPEED };
        R.visualPosRef.current[r.key] = { ...from };
        if (isPl) {
          const relay = { type: 'TOKEN_RELAY', id: r.key, x: to.x, y: to.y, fast: true };
          R.bcRef.current?.postMessage(relay);
          R.wsRef.current?.send(JSON.stringify(relay));
        }
      }
      R.rPos.current = np; setPos(np);
      _broadcastState({});
    }
    const impact = forcedImpactStore.get();
    for (const r of results) {
      const name = tokNameOf(r.key);
      const zoneTxt = r.zones.length ? ` · entra a ${r.zones.map(z => `la zona de ${(ELEMENTS_BY_ID.get(z)?.label ?? z).toLowerCase()}`).join(' i ')}` : '';
      const txt = `${forcedText(r, name, tokNameOf)}${zoneTxt}`;
      logCombat(txt, 'effect');
      if (r.stop?.kind === 'wall' || r.stop?.kind === 'creature' || r.zones.length) notify(txt, 'info');
      const dice = impact ? impactDice(r) : null;
      if (dice) {
        const hit = (key: string, what: string) => {
          const anchor = anchorOf(key);
          if (anchor) queueDamage({ targetKey: key, label: what, anchor, damageType: 'bludgeoning', rolls: [{ dice, type: 'bludgeoning' }] });
        };
        hit(r.key, r.stop?.kind === 'wall' ? 'Cop contra la paret' : `Xoc amb ${r.stop?.who ? tokNameOf(r.stop.who) : 'una criatura'}`);
        if (r.stop?.kind === 'creature' && r.stop.who) hit(r.stop.who, `Xoc amb ${name}`);
      }
    }
  }, [R, _recordTokens, _broadcastState, setPos, notify, logCombat, anchorOf, queueDamage]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Resultats d'una empenta de diversos afectats (o `null` sense graella). */
  const planForced = useCallback((keys: string[], origin: Point, ft: number, casterKey?: string) => {
    const base = forcedBase();
    if (!base) return null;
    return forcedMoveAll(keys, { ...base, origin, ft, casterKey });
  }, [forcedBase]);
  /** Fletxes de la previsualització a partir d'uns resultats. */
  const forcedArrows = useCallback((rs: ForcedResult[]) => rs.map(r => {
    const s = tokenSlots(R, false).find(x => x.key === r.key);
    return { from: r.from, to: r.to, R: s?.R ?? 20, blocked: !!r.stop && r.stop.kind !== 'caster' && r.movedFt < r.wantedFt, label: r.movedFt < r.wantedFt && r.stop && r.stop.kind !== 'caster' ? `${r.movedFt} de ${r.wantedFt} ft` : `${r.movedFt} ft` };
  }), [R]);

  /** Menú del token → «Moure a la força»: el ratolí tria la direcció (fletxa i silueta), el clic l'aplica. */
  const startForced = useCallback((key: string, ft: number) => {
    if (!gridOf(R.rGridSize.current, R.rGridOriginX.current, R.rGridOriginY.current)) { notify('Per moure a la força cal la graella (les distàncies es mesuren en caselles).', 'warn'); return; }
    R.rAreaPlacementPending.current = null; R.rAttackPending.current = null; R.rSpellPreview.current = null;
    R.rForcedPending.current = { key, ft };
  }, [R, notify]);
  const forcedAim = useCallback((p: Point, commit: boolean) => {
    const pend = R.rForcedPending.current;
    const base = pend ? forcedBase() : null;
    if (!pend || !base) { R.rForcedPending.current = null; setForcedPreview(null); return; }
    const r = forcedMove({ ...base, key: pend.key, origin: p, toward: p, ft: pend.ft });
    if (!commit) { setForcedPreview(r ? forcedArrows([r]) : null); return; }
    R.rForcedPending.current = null; setForcedPreview(null);
    if (r) applyForced([r], `moure ${tokNameOf(pend.key)} a la força`);
  }, [R, forcedBase, forcedArrows, applyForced]); // eslint-disable-line react-hooks/exhaustive-deps

  return { queueDamage, closeDamage, anchorOf, forcedBase, applyForced, planForced, forcedArrows, startForced, forcedAim };
}
