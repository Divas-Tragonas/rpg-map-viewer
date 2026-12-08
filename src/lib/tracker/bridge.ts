import { RELAY_URL } from './link';

/**
 * Repetidor del tracker remot a la **pantalla de figures** (`/player?tauler=1`, v5.57).
 *
 * Quan el tracker és en un altre aparell (l'iPhone que fa de càmera), no comparteix el
 * `BroadcastChannel` del PC. La pantalla de figures sí, i és al PC: escolta el pont del servidor
 * (`/api/tracker/relay?side=pc`) i fa de pont en els dos sentits.
 * - **Del tracker**: `TOKEN_MOVE` i `PLAYER_READY` van al DM pel `BroadcastChannel`; `FIG_HIDE`,
 *   `FIG_PLACE`, `FIG_SNAP_WANT` i `FIG_CALIB` són per a ella mateixa (`local`).
 * - **Cap al tracker**: del que el DM envia (`STATE`, `STRUCT`, `TOKEN_RELAY`) només els camps que
 *   li calen (sense retrats ni parets: el `players` es retalla), agrupats cada 100 ms; la seva mida
 *   (`VIEWPORT` amb `tauler: true`) i les fotos de la pantalla (`FIG_SNAP`, en JPEG).
 * Mentre no hi ha cap tracker connectat al pont no s'envia res.
 */

type Msg = Record<string, unknown> & { type: string };

const WORLD_KEYS = ['pos', 'cam', 'board', 'gridSize', 'gridOriginX', 'gridOriginY', 'gridSnap', 'tokenSizeOverride', 'turn'] as const;
const TO_DM = new Set(['TOKEN_MOVE', 'PLAYER_READY']);
const TO_SELF = new Set(['FIG_HIDE', 'FIG_PLACE', 'FIG_SNAP_WANT', 'FIG_CALIB']);

export interface TrackerBridge {
  /** Un missatge del `BroadcastChannel` (del DM). */
  fromBC(m: Msg): void;
  /** Foto de la pantalla (el llenç on s'ha dibuixat), si hi ha un tracker remot. */
  snap(cv: HTMLCanvasElement): void;
  /** Hi ha algun tracker connectat al pont. */
  active(): boolean;
  stop(): void;
}

export function startTrackerBridge(o: {
  toDM: (m: Msg) => void;
  local: (m: Msg) => void;
  viewport: () => { id: string; w: number; h: number };
}): TrackerBridge {
  let trackers = 0, closed = false;
  let es: EventSource | null = null, retry: ReturnType<typeof setTimeout> | null = null;
  let pendWorld: Record<string, unknown> | null = null, pendStruct = false;
  let out: Msg[] = [], outTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (m: Msg) => {
    if (!trackers) return;
    out.push(m);
    outTimer ??= setTimeout(() => {
      outTimer = null;
      const batch = out; out = [];
      if (batch.length) void fetch(`${RELAY_URL}?from=pc`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) }).catch(() => {});
    }, 30);
  };
  const sendViewport = () => { const v = o.viewport(); send({ type: 'VIEWPORT', id: v.id, w: v.w, h: v.h, tauler: true }); };

  const flushWorld = setInterval(() => {
    if (!pendWorld) return;
    send({ type: pendStruct ? 'STRUCT' : 'STATE', ...pendWorld });
    pendWorld = null; pendStruct = false;
  }, 100);
  const beat = setInterval(() => { if (trackers) sendViewport(); }, 5000);

  const connect = () => {
    if (closed) return;
    es = new EventSource(`${RELAY_URL}?side=pc`);
    es.onmessage = ev => {
      let m: Msg;
      try { m = JSON.parse(ev.data as string) as Msg; } catch { return; }
      if (!m || typeof m.type !== 'string') return;
      if (m.type === 'RELAY_PEERS') {
        const was = trackers;
        trackers = Number(m.tracker) || 0;
        if (trackers && !was) { sendViewport(); o.toDM({ type: 'PLAYER_READY' }); }
        return;
      }
      if (TO_DM.has(m.type)) {
        o.toDM(m);
        if (m.type === 'PLAYER_READY') sendViewport();
      } else if (TO_SELF.has(m.type)) o.local(m);
    };
    es.onerror = () => { trackers = 0; es?.close(); es = null; if (!closed) retry = setTimeout(connect, 3000); };
  };
  connect();

  return {
    fromBC(m) {
      if (!trackers) return;
      if (m.type === 'STRUCT' || m.type === 'STATE') {
        const part: Record<string, unknown> = {};
        let any = false;
        for (const k of WORLD_KEYS) if (m[k] !== undefined) { part[k] = m[k]; any = true; }
        if (Array.isArray(m.players)) {
          part.players = (m.players as Record<string, unknown>[]).map(p => ({ id: p.id, name: p.name, color: p.color, visible: p.visible }));
          any = true;
        }
        if (!any && m.type !== 'STRUCT') return;
        pendWorld = { ...(pendWorld ?? {}), ...part };
        if (m.type === 'STRUCT') pendStruct = true;
      } else if (m.type === 'TOKEN_RELAY') send({ type: 'TOKEN_RELAY', id: m.id, x: m.x, y: m.y });
    },
    snap(cv) {
      if (!trackers) return;
      try { send({ type: 'FIG_SNAP', jpeg: cv.toDataURL('image/jpeg', 0.9) }); } catch { /* llenç brut */ }
    },
    active: () => trackers > 0,
    stop() {
      closed = true;
      clearInterval(flushWorld); clearInterval(beat);
      if (retry) clearTimeout(retry);
      if (outTimer) clearTimeout(outTimer);
      es?.close();
    },
  };
}
