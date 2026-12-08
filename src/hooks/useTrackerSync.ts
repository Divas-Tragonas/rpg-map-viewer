'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BoardView, CamRect, FigCalibMode, Player, PosMap, TokenSizeMap, TurnState } from '@/types';
import type { ScreenSnap } from '@/lib/tracker/screenModel';
import { type LinkMsg, type RelayState, type TrackerLink, isRemotePage, openTrackerLink } from '@/lib/tracker/link';

/**
 * Connexió del tracker de figuretes (`/tracker`) amb el DM pel `BroadcastChannel`.
 *
 * El tracker es comporta com una pantalla de jugador sense pantalla: demana l'estat
 * (`PLAYER_READY`), n'escolta els camps que li calen (jugadors, posicions, graella,
 * enquadrament `cam`), veu les pantalles de jugador que hi ha (`VIEWPORT`) per saber la
 * mida de la del tauler, i mou tokens de jugador amb `TOKEN_MOVE`, com el drag de
 * `/player`. El DM valida el moviment (torn, parets, peus) i contesta amb `TOKEN_RELAY`:
 * a la posició nova si l'accepta, a la vella si el rebutja.
 *
 * Al PC va pel BroadcastChannel; obert des d'un altre aparell (l'iPhone que fa de càmera, v5.57),
 * pel pont del servidor amb la pantalla de figures fent de repetidor (`lib/tracker/link.ts`).
 * No envia `VIEWPORT`: el DM no el compta com a pantalla.
 */

export interface ScreenInfo { id: string; w: number; h: number; seen: number; tauler: boolean }

export interface TrackerWorld {
  players: Player[];
  pos: PosMap;
  cam: CamRect | null;
  /** Mode tauler (`lib/board.ts`): si està encès, la pantalla del tauler no mostra `cam`. */
  board: BoardView | null;
  gridSize: number;
  gridOriginX: number;
  gridOriginY: number;
  gridSnap: boolean;
  tokenSize: TokenSizeMap;
  /** Combat (v5.51): qui té el torn. Amb fitxes sense color, una fitxa que apareix en un altre lloc és la del torn. */
  turn: TurnState | null;
}

export type MoveResult = 'ok' | 'rebutjat' | 'sense resposta';

/** Per on parla el tracker: `bc` (al PC) o `relay` (des d'un altre aparell) i, si és el pont, si hi és la pantalla de figures. */
export interface LinkInfo { kind: 'bc' | 'relay' | 'none'; open: boolean; pc: number }

const noSubscribe = () => () => {};

const EMPTY: TrackerWorld = { players: [], pos: {}, cam: null, board: null, gridSize: 0, gridOriginX: 0, gridOriginY: 0, gridSnap: false, tokenSize: {}, turn: null };

export function useTrackerSync(onResult: (id: string, result: MoveResult) => void) {
  const world = useRef<TrackerWorld>({ ...EMPTY });
  const bcRef = useRef<TrackerLink | null>(null);
  const screensRef = useRef<Record<string, ScreenInfo>>({});
  const pending = useRef<Record<string, { x: number; y: number; t: number }>>({});
  /** Última foto de la pantalla de figures (`FIG_SNAP`), per refer el tauler buit quan el mapa canvia. */
  const snapRef = useRef<ScreenSnap | null>(null);
  const onResultRef = useRef(onResult);
  useEffect(() => { onResultRef.current = onResult; }, [onResult]);

  const [connected, setConnected] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  // Sense BroadcastChannel (Safari antic) el tracker del PC no pot parlar amb el DM (el remot no en fa servir).
  const available = useSyncExternalStore(noSubscribe, () => isRemotePage() || typeof BroadcastChannel !== 'undefined', () => true);
  const remote = useSyncExternalStore(noSubscribe, isRemotePage, () => false);
  const [relay, setRelay] = useState<RelayState>({ open: false, pc: 0 });
  const link: LinkInfo = !available ? { kind: 'none', open: false, pc: 0 } : remote ? { kind: 'relay', ...relay } : { kind: 'bc', open: true, pc: 1 };
  /** Missatges (rebuts i enviats) per a la gravació: qui vulgui, s'hi apunta. */
  const tapRef = useRef<((dir: 'in' | 'out', m: LinkMsg) => void) | null>(null);

  useEffect(() => {
    let gotStruct = false;
    const onMsg = (m: LinkMsg) => handle(m);
    const bc = openTrackerLink(onMsg, setRelay);
    if (!bc) return;
    bcRef.current = bc;

    const publishScreens = () => {
      const now = Date.now();
      for (const [id, s] of Object.entries(screensRef.current)) if (now - s.seen > 50_000) delete screensRef.current[id];
      setScreens(Object.values(screensRef.current).sort((a, b) => b.w * b.h - a.w * a.h));
    };

    function handle(m: LinkMsg) {
      if (m.type !== 'FIG_SNAP') tapRef.current?.('in', m);
      const w = world.current;
      if (m.type === 'STRUCT' || m.type === 'STATE') {
        if (m.type === 'STRUCT') { gotStruct = true; setConnected(true); }
        if (m.pos) w.pos = { ...(m.pos as PosMap) };
        if (m.cam) w.cam = m.cam as CamRect;
        if (m.board !== undefined) w.board = (m.board as BoardView | null) ?? null;
        if (Array.isArray(m.players)) { w.players = m.players as Player[]; setPlayers(w.players); }
        if (typeof m.gridSize === 'number') w.gridSize = m.gridSize;
        if (typeof m.gridOriginX === 'number') w.gridOriginX = m.gridOriginX;
        if (typeof m.gridOriginY === 'number') w.gridOriginY = m.gridOriginY;
        if (typeof m.gridSnap === 'boolean') w.gridSnap = m.gridSnap;
        if (m.tokenSizeOverride) w.tokenSize = m.tokenSizeOverride as TokenSizeMap;
        if (m.turn !== undefined) w.turn = (m.turn as TurnState | null) ?? null;
      } else if (m.type === 'TOKEN_RELAY' && m.id !== undefined) {
        const id = String(m.id), x = Number(m.x), y = Number(m.y);
        w.pos = { ...w.pos, [id]: { x, y } };
        const p = pending.current[id];
        if (p) {
          delete pending.current[id];
          onResultRef.current(id, Math.hypot(p.x - x, p.y - y) < 1 ? 'ok' : 'rebutjat');
        }
      } else if (m.type === 'VIEWPORT' && typeof m.id === 'string' && Number(m.w) > 0 && Number(m.h) > 0) {
        screensRef.current[m.id] = { id: m.id, w: Number(m.w), h: Number(m.h), seen: Date.now(), tauler: m.tauler === true };
        publishScreens();
      } else if (m.type === 'FIG_SNAP' && m.data instanceof Uint8ClampedArray && Number(m.w) > 0 && m.data.length === Number(m.w) * Number(m.h) * 4) {
        snapRef.current = { w: Number(m.w), h: Number(m.h), data: m.data, t: Date.now(), seq: (snapRef.current?.seq ?? 0) + 1 };
      }
    }

    // Demanar l'estat fins que arribi (el DM pot obrir-se després del tracker).
    bc.post({ type: 'PLAYER_READY' });
    bc.post({ type: 'FIG_SNAP_WANT' });
    const ask = setInterval(() => { if (!gotStruct) bc.post({ type: 'PLAYER_READY' }); }, 3000);
    // Moviments sense resposta (DM tancat) i pantalles que ja no diuen res.
    const tick = setInterval(() => {
      const now = Date.now();
      for (const [id, p] of Object.entries(pending.current)) {
        if (now - p.t > 2500) { delete pending.current[id]; onResultRef.current(id, 'sense resposta'); }
      }
      publishScreens();
      // La pantalla de figures només fa fotos mentre algú les demana.
      bc.post({ type: 'FIG_SNAP_WANT' });
    }, 1000);
    return () => { clearInterval(ask); clearInterval(tick); bc.close(); bcRef.current = null; };
  }, []);

  /** Mou un token de jugador (`pl_*`), com el drag de la pantalla de jugador. */
  const moveToken = useCallback((id: string, x: number, y: number) => {
    const bc = bcRef.current;
    if (!bc) return;
    pending.current[id] = { x, y, t: Date.now() };
    // `src`: el DM sap que és una figureta (si el rebutja, no pot rebotar: queda pendent).
    const m = { type: 'TOKEN_MOVE', id, x, y, src: 'figureta' };
    tapRef.current?.('out', m);
    bc.post(m);
  }, []);

  /**
   * Tokens que la pantalla de figures (`/player?tauler=1`) no ha de pintar: els de les figuretes
   * que es mouen o esperen la resposta del DM. Només BroadcastChannel; la pantalla els torna a
   * ensenyar si en 3 s no rep res.
   */
  const hideTokens = useCallback((ids: string[]) => {
    bcRef.current?.post({ type: 'FIG_HIDE', ids });
  }, []);
  const isPending = useCallback((id: string) => !!pending.current[id], []);
  /**
   * Recol·locació: quines figuretes encara no són a sobre de la seva rodona (`off`) i quines sí
   * (`ok`); `at`, on és ara (centre, coordenades de mapa) cada una de les `off` quietes, per a la
   * fletxa «porta-la allà» de la pantalla de figures.
   */
  const placeStatus = useCallback((off: string[], ok: string[], at: Record<string, { x: number; y: number }>) => {
    bcRef.current?.post({ type: 'FIG_PLACE', off, ok, at });
  }, []);
  /** Calibratge automàtic: què ha de mostrar la pantalla de figures (`null` = el mapa). */
  const calibScreen = useCallback((mode: FigCalibMode) => {
    bcRef.current?.post({ type: 'FIG_CALIB', mode });
  }, []);

  return { world, connected, players, screens, available, link, moveToken, hideTokens, isPending, placeStatus, calibScreen, snapRef, tapRef };
}
