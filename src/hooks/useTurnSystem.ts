'use client';
import { useCallback } from 'react';
import { DEFAULT_SPEED_FT } from '@/constants';
import type { DMRefs } from '@/hooks/useDMRefs';
import type { useDMActions } from '@/hooks/useDMActions';
import type { PhysPending } from '@/lib/board';
import { logJournal } from '@/lib/journal';
import { movementLimit } from '@/lib/rules/conditions';
import { terrainCost } from '@/lib/rules/terrain';
import { effectiveWalls } from '@/lib/rooms/doors';
import { computeReachableCells, segmentBlocked, buildMovePath } from '@/lib/rooms/pathing';
import { tileBlocker } from '@/lib/tilemap/render';
import { turnSkips } from '@/lib/rules/death-saves';
import { addToTurn, budgetFor, firstActive, isTurnToken, nextActive, removeFromTurn } from '@/lib/turn';
import type { PosMap, TurnState } from '@/types';

type Actions = ReturnType<typeof useDMActions>;

/**
 * Sistema per torns del DM (v5.64, tret de `DMView`): començar i acabar el combat, passar torn
 * i ronda, recuperar o reordenar torns, i el moviment que arriba d'una pantalla de jugador o
 * d'una figureta (el DM és l'autoritat: valida torn, peus, estats i parets).
 */
export function useTurnSystem(R: DMRefs, deps: {
  setTurn: (t: TurnState) => void;
  setPos: (p: PosMap) => void;
  setPhysPending: (fn: (p: Record<string, PhysPending>) => Record<string, PhysPending>) => void;
  _broadcastState: Actions['_broadcastState'];
  refreshUndo: () => void;
  tokensCmd: Actions['tokensCmd'];
  _record: Actions['_record'];
}) {
  const { setTurn, setPos, setPhysPending, _broadcastState, refreshUndo, tokensCmd, _record } = deps;

  // Peus amb què arrenca un token en agafar el torn: la velocitat del jugador. Els
  // enemics no tenen límit des de /player, així que un sentinella gran fa de "sense límit".
  // La primitiva viu a `lib/turn.ts` perquè `useDMActions` la comparteix (veure removeFromTurn).
  const _budgetFor = useCallback((id: number | string): number => budgetFor(id, R.rPlayers.current), [R]);

  // Un jugador morint conserva el torn (hi tira la salvació); els estables i els morts, no.
  const _skips = useCallback(() => turnSkips(R.rDefeated.current, R.rPlayers.current), [R]);

  const _applyTurn = useCallback((t: TurnState) => {
    // Cada canvi de torn fa caducar els moviments de combat de la pila (tornaven els peus del torn).
    R.rTurnGen.current++;
    R.rTurn.current = t; setTurn(t); _broadcastState({});
    refreshUndo();
  }, [R, _broadcastState, refreshUndo]);

  const startTurnCombat = useCallback((includeIds: (number | string)[], groups: { id: string; name: string; ids: (number | string)[] }[] = []) => {
    // `includeIds`: tots els participants en l'ordre de torn que ha triat el DM al diàleg d'iniciar
    // (v5.42; abans s'hi afegien sempre tots els jugadors al davant). Dedup.
    const order: (number | string)[] = [];
    const seen = new Set<string>();
    includeIds.forEach(id => {
      const k = String(id);
      if (!seen.has(k)) { seen.add(k); order.push(id); }
    });
    if (order.length === 0) return;
    // Els grups triats juguen junts: els seus membres van contigus a la cua i comparteixen torn.
    const together: Record<string, string> = {}, groupNames: Record<string, string> = {};
    for (const g of groups) {
      const keys = g.ids.map(String).filter(k => seen.has(k));
      if (keys.length < 2) continue;
      keys.forEach(k => { together[k] = g.id; });
      groupNames[g.id] = g.name;
    }
    if (Object.keys(together).length) {
      const placed = new Set<string>();
      const sorted: (number | string)[] = [];
      for (const id of order) {
        const k = String(id);
        if (placed.has(k)) continue;
        const g = together[k];
        if (!g) { placed.add(k); sorted.push(id); continue; }
        for (const m of order) { const mk = String(m); if (together[mk] === g && !placed.has(mk)) { placed.add(mk); sorted.push(m); } }
      }
      order.splice(0, order.length, ...sorted);
    }
    const first = firstActive(order, _skips());
    _applyTurn({
      active: true, order, turnIndex: first, round: 1, activeRemainingFt: _budgetFor(order[first]),
      ...(Object.keys(together).length ? { together, groupNames } : {}),
    });
    const nPl = order.filter(id => String(id).startsWith('pl_')).length;
    logJournal('combat', `Comença el combat: ${nPl} jugadors i ${order.length - nPl} enemics`, { data: { started: true, players: nPl, foes: order.length - nPl } });
  }, [_applyTurn, _budgetFor, _skips]);

  const endTurnCombat = useCallback(() => {
    _applyTurn({ active: false, order: [], turnIndex: 0, round: 1, activeRemainingFt: 0 });
  }, [_applyTurn]);

  const advanceTurn = useCallback(() => {
    const t = R.rTurn.current;
    if (!t.active || t.order.length === 0) return;
    // Desa el saldo amb què deixa el torn el token actual (per poder recuperar-lo després).
    const remaining = { ...(t.remaining ?? {}), [String(t.order[t.turnIndex])]: t.activeRemainingFt };
    // Se salten els derrotats (la X) i els jugadors estables a 0 de vida; qui està morint, no.
    const { index: ni, wraps } = nextActive(t.order, t.turnIndex, _skips(), t.together);
    const round = t.round + wraps;
    const rem = wraps > 0 ? {} : remaining;  // volta completa → nova ronda (neteja saldos)
    _applyTurn({ ...t, turnIndex: ni, round, remaining: rem, activeRemainingFt: _budgetFor(t.order[ni]) });
  }, [R, _applyTurn, _budgetFor, _skips]);

  const advanceRound = useCallback(() => {
    const t = R.rTurn.current;
    if (!t.active || t.order.length === 0) return;  // salta els que queden i comença ronda nova
    const first = firstActive(t.order, _skips());
    _applyTurn({ ...t, turnIndex: first, round: t.round + 1, remaining: {}, activeRemainingFt: _budgetFor(t.order[first]) });
  }, [R, _applyTurn, _budgetFor, _skips]);

  // Recupera el torn d'un token anterior tal com l'havia deixat (saldo de peus inclòs). Desa
  // abans el saldo del token actual perquè, en tornar cap endavant, es respecti el que li quedava.
  const recoverTurn = useCallback((id: number | string) => {
    const t = R.rTurn.current;
    if (!t.active) return;
    const idx = t.order.findIndex(o => String(o) === String(id));
    if (idx < 0 || idx === t.turnIndex) return;
    const remaining = { ...(t.remaining ?? {}), [String(t.order[t.turnIndex])]: t.activeRemainingFt };
    const restored = remaining[String(id)] ?? _budgetFor(id);
    _applyTurn({ ...t, turnIndex: idx, remaining, activeRemainingFt: restored });
  }, [R, _applyTurn, _budgetFor]);

  // Afegir o treure un token de la cua amb el combat començat (menú del token, v5.82).
  const toggleInCombat = useCallback((key: string) => {
    const t = R.rTurn.current;
    if (!t.active) return;
    const id: number | string = key;
    const nt = t.order.some(o => String(o) === key)
      ? removeFromTurn(t, key, R.rPlayers.current, _skips())
      : addToTurn(t, id);
    if (nt) _applyTurn(nt);
  }, [R, _applyTurn, _skips]);

  // Reordena la cua de torns (mode edició de la barra) mantenint actiu el mateix token.
  const reorderTurn = useCallback((newOrder: (number | string)[]) => {
    const t = R.rTurn.current;
    if (!t.active) return;
    const activeId = t.order[t.turnIndex];
    const turnIndex = Math.max(0, newOrder.findIndex(o => String(o) === String(activeId)));
    _applyTurn({ ...t, order: newOrder, turnIndex });
  }, [R, _applyTurn]);

  // Processa un TOKEN_MOVE rebut d'una pantalla de jugador (BC o WS). El DM és autoritat:
  // valida el bloqueig manual i, si hi ha combat, que sigui el token del torn actiu i que el
  // moviment no superi el saldo de peus (mateixa mètrica de disc que el clamp del drag). Si
  // rebutja, retorna la posició autoritzada (TOKEN_RELAY) perquè el token torni al lloc a l'instant.
  // `src: 'figureta'`: el mou una figureta física (`/tracker`). Si es rebutja, la figureta ja
  // és allà i no pot rebotar: es desa com a moviment pendent (silueta + «Acceptar»/«Ignorar»).
  // `force`: el DM accepta un moviment pendent; se salten les regles i no gasta peus.
  const handlePlayerTokenMove = useCallback((id: number | string, x: number, y: number, opts: { src?: string; force?: boolean } = {}) => {
    const sid = String(id);
    if (!sid.startsWith('pl_')) return;
    const fromFig = opts.src === 'figureta';
    // ECO DEL MATEIX MOVIMENT: la pantalla de jugador envia cada TOKEN_MOVE pel
    // BroadcastChannel **i** pel WebSocket, o sigui que una pantalla del mateix ordinador
    // (amb la API engegada) el fa arribar DUES vegades. La segona còpia ja no mou res
    // (rPos hi és), però abans esborrava el camí d'animació que acabava de fixar la
    // primera → el token semblava teletransportar-se al DM. Descartar-la del tot també
    // evita un TOKEN_RELAY i una entrada de rMoveHistory duplicats.
    const prev = R.rPos.current[id];
    if (prev && prev.x === x && prev.y === y) {
      // Una figureta que torna a la casella del seu token (p. ex. després d'un rebuig): ja no
      // hi ha res pendent, i es contesta perquè el tracker sàpiga que està bé.
      if (fromFig) {
        if (R.rPhysPending.current[sid]) setPhysPending(p => { const n = { ...p }; delete n[sid]; return n; });
        const ok = { type: 'TOKEN_RELAY', id, x, y };
        R.bcRef.current?.postMessage(ok);
      }
      return;
    }
    const bounceBack = (reason: string) => {
      if (fromFig) setPhysPending(p => ({ ...p, [sid]: { x, y, reason, t: Date.now() } }));
      const auth = R.rPos.current[id];
      if (!auth) return;
      const back = { type: 'TOKEN_RELAY', id, x: auth.x, y: auth.y };
      R.bcRef.current?.postMessage(back);
      R.wsRef.current?.send(JSON.stringify(back));
    };
    const turn = R.rTurn.current;
    // Parets efectives: els trams de porta no bloquegen (per allà sí que es passa).
    const walls = effectiveWalls(R.rWalls.current, R.rDoors.current);
    // Mapa de caselles: paret, buit i porta tancada són caselles on no es pot entrar (la
    // mateixa regla que pinta el rang del jugador, `tileBlocker`).
    const blocked = tileBlocker(R.rTileLive.current, R.rDoors.current);
    let consumedFt = 0;
    if (!opts.force) {
      const player = R.rPlayers.current.find(p => `pl_${p.id}` === sid);
      if (player?.canMove === false) { bounceBack('té el moviment bloquejat'); return; }
      // A 0 de vida el jugador no pot moure el token (fins recuperar-ne). El DM sí que pot
      // (el seu drag no passa per aquesta via).
      if (player && player.hpMax > 0 && player.hp <= 0) { bounceBack('és a 0 de vida'); return; }

      if (turn.active && !isTurnToken(turn, sid)) { bounceBack('no és el seu torn'); return; }  // no és el seu torn
      // Estats que limiten el moviment (Agafat, Retingut, Paralitzat… → 0; Tombat → meitat).
      // Mateix `movementLimit` que fa servir el clamp del drag i la pintura del rang, perquè
      // el jugador no vegi un rang que aquí li rebotem.
      const limit = movementLimit(
        turn.active ? turn.activeRemainingFt : (player?.speed ?? DEFAULT_SPEED_FT),
        R.rConditions.current[sid],
      );
      if (limit.immobile) { bounceBack('un estat li impedeix moure\'s'); return; }
      const gs = R.rGridSize.current;
      if (gs > 0) {
        const gox = ((R.rGridOriginX.current % gs) + gs) % gs;
        const goy = ((R.rGridOriginY.current % gs) + gs) % gs;
        const Rv = R.rTokenSizeOverride.current[id] ?? 22;
        const cur = R.rPos.current[id] ?? { x, y };
        const col = (px: number) => Math.floor((px + Rv - gox) / gs);
        const row = (py: number) => Math.floor((py + Rv - goy) / gs);
        if (turn.active) {
          const cells = Math.max(0, Math.ceil(Math.hypot(col(x) - col(cur.x), row(y) - row(cur.y)) - 0.5));
          consumedFt = cells * 5;
          if (consumedFt > limit.ft + 0.001) { bounceBack(`li queden ${limit.ft} peus i en vol fer ${consumedFt}`); return; }
        }
        // Parets: la casella de destí ha de tenir camí transitable des de l'origen (mateix
        // Dijkstra que el clamp/pintura del drag: no es travessa cap paret, cal una porta).
        // En combat, el cost passa a ser el del CAMÍ (vorejar una paret cobra el desvium).
        // Terreny difícil (cost doble): mateixa font que el drag del jugador (`terrainCost`).
        const cost = terrainCost(R.rDifficult.current, gs, gox, goy);
        if (walls.length > 0 || blocked || cost) {
          const budgetFt = limit.ft;
          const reach = computeReachableCells(walls, col(cur.x), row(cur.y), Math.max(0, Math.floor(budgetFt / 5)), { gs, gox, goy }, blocked, cost);
          if (reach) {
            const pathCost = reach.get(`${col(x) - col(cur.x)},${row(y) - row(cur.y)}`);
            if (pathCost === undefined) { bounceBack('no hi arriba sense travessar una paret'); return; }
            if (turn.active) consumedFt = Math.max(0, Math.ceil(pathCost - 0.5)) * 5;
          }
        }
      } else if (walls.length > 0) {
        // Sense grid: el tram directe entre centres no pot creuar cap paret.
        const Rv = R.rTokenSizeOverride.current[id] ?? 22;
        const cur = R.rPos.current[id] ?? { x, y };
        if (segmentBlocked({ x: cur.x + Rv, y: cur.y + Rv }, { x: x + Rv, y: y + Rv }, walls)) { bounceBack('travessaria una paret'); return; }
      }
    }
    // Moviment vàlid (o acceptat pel DM): el que hi hagués pendent d'aquest token ja no val.
    if (R.rPhysPending.current[sid]) setPhysPending(p => { const n = { ...p }; delete n[sid]; return n; });

    if (turn.active) {
      // Desfeible amb Ctrl+Z fins que canviï el torn: torna la posició i els peus gastats.
      const gen = R.rTurnGen.current;
      const base = tokensCmd(`moviment de ${R.rPlayers.current.find(p => `pl_${p.id}` === sid)?.name ?? 'un jugador'}`, [sid]);
      const ftBefore = turn.activeRemainingFt;
      let ftAfter = ftBefore;
      const setFt = (ft: number) => {
        const t = R.rTurn.current; if (!t.active) return;
        const nt = { ...t, activeRemainingFt: ft }; R.rTurn.current = nt; setTurn(nt);
      };
      _record({
        ...base, alive: () => R.rTurnGen.current === gen,
        undo() { ftAfter = R.rTurn.current.activeRemainingFt; setFt(ftBefore); base.undo(); },
        redo() { setFt(ftAfter); base.redo(); },
      });
    }

    // Animació de desplaçament a la pantalla del DM: el token recorre el camí real
    // (vorejant les parets, forma d'L) o la línia recta si no n'hi ha, en lloc de saltar de
    // cop de l'origen al destí — així el DM veu el moviment i per on ha passat. El camí es
    // calcula des de la posició ANTERIOR, abans d'escriure la nova a rPos.
    {
      const from = R.rPos.current[id];
      if (from) {
        const Rv = R.rTokenSizeOverride.current[id] ?? 22;
        const gsA = R.rGridSize.current;
        const grid = gsA > 0
          ? { gs: gsA, gox: ((R.rGridOriginX.current % gsA) + gsA) % gsA, goy: ((R.rGridOriginY.current % gsA) + gsA) % gsA }
          : { gs: 0, gox: 0, goy: 0 };
        const pts = buildMovePath(from, { x, y }, { walls, grid, R: Rv, straightFallback: true, blocked });
        if (pts) {
          R.rMovePath.current[sid] = { pts, t: 0 };
          // Ancorar ja la posició visual a l'origen: `renderRooms` (que hi centra la llum)
          // corre ABANS de `renderPlayerTokens`, i sense això el primer frame il·luminaria
          // el destí abans que el token hi arribi.
          R.visualPosRef.current[sid] = { ...from };
        } else {
          delete R.rMovePath.current[sid];
        }
      }
    }

    const np = { ...R.rPos.current, [id]: { x, y } };
    R.rPos.current = np; setPos(np);

    // Relay d'un sol token a la resta de pantalles de jugador: s'envia SEMPRE (també en
    // combat) i ABANS del STATE, perquè cada pantalla animi el token vorejant les parets
    // (forma d'L) des de la posició antiga. El STATE (en combat) reajusta rPos/saldo però
    // no toca el camí ja fixat.
    const relay = { type: 'TOKEN_RELAY', id, x, y };
    R.bcRef.current?.postMessage(relay);
    R.wsRef.current?.send(JSON.stringify(relay));

    if (turn.active) {
      // Descompta el saldo i propaga pos + saldo a totes les pantalles amb un STATE
      // (la font autoritzada de rPos, així el disc del jugador s'encongeix i res salta).
      if (consumedFt > 0) {
        const nt = { ...turn, activeRemainingFt: Math.max(0, turn.activeRemainingFt - consumedFt) };
        R.rTurn.current = nt; setTurn(nt);
      }
      _broadcastState({});
    }
  }, [R, _broadcastState, setPhysPending]); // eslint-disable-line react-hooks/exhaustive-deps

  // Moviments pendents de les figuretes: el DM decideix.
  const acceptPhys = useCallback((sid: string) => {
    const p = R.rPhysPending.current[sid];
    if (!p) return;
    handlePlayerTokenMove(sid, p.x, p.y, { force: true });
  }, [R, handlePlayerTokenMove]);
  const ignorePhys = useCallback((sid: string) => {
    setPhysPending(p => { const n = { ...p }; delete n[sid]; return n; });
  }, [setPhysPending]);

  return {
    _applyTurn, startTurnCombat, endTurnCombat, advanceTurn, advanceRound, recoverTurn, reorderTurn, toggleInCombat,
    handlePlayerTokenMove, acceptPhys, ignorePhys,
  };
}
