/**
 * Pont del tracker remot (v5.57, només servidor): el tracker obert en un altre aparell (l'iPhone
 * que fa de càmera) no comparteix el `BroadcastChannel` del PC, i la API (`divas_tragonas_api`)
 * només reenvia una llista tancada de tipus. Aquest pont viu dins del servidor de Next (el mateix
 * que serveix l'app al PC del DM) i té dues bandes:
 * - `tracker`: el tracker remot (`/tracker` a l'iPhone).
 * - `pc`: la pantalla de figures (`/player?tauler=1`), que és al PC i fa de repetidor amb el
 *   `BroadcastChannel` (`lib/tracker/bridge.ts`).
 * Cada banda escolta amb Server-Sent Events i envia amb POST (`app/api/tracker/relay`). Tot en
 * memòria: res no es desa.
 */

export type RelaySide = 'tracker' | 'pc';

interface Sub { id: number; send: (text: string) => void; close: () => void }
interface Hub { subs: Record<RelaySide, Map<number, Sub>>; seq: number }

const g = globalThis as unknown as { __rpgTrackerRelay?: Hub };
// En desenvolupament els mòduls es recarreguen: el pont va a `globalThis` per no perdre connexions.
const hub: Hub = (g.__rpgTrackerRelay ??= { subs: { tracker: new Map(), pc: new Map() }, seq: 0 });

export const other = (s: RelaySide): RelaySide => (s === 'tracker' ? 'pc' : 'tracker');

/** Quants n'hi ha connectats a cada banda (el tracker vol saber si la pantalla de figures hi és). */
export function peers() { return { tracker: hub.subs.tracker.size, pc: hub.subs.pc.size }; }

function announce() {
  const text = JSON.stringify({ type: 'RELAY_PEERS', ...peers() });
  for (const side of ['tracker', 'pc'] as const) for (const s of hub.subs[side].values()) s.send(text);
}

export function subscribe(side: RelaySide, send: (text: string) => void, close: () => void): () => void {
  const id = ++hub.seq;
  hub.subs[side].set(id, { id, send, close });
  announce();
  return () => { if (hub.subs[side].delete(id)) announce(); };
}

/** Envia un missatge (JSON ja serialitzat) a tots els de la banda `to`. */
export function publish(to: RelaySide, text: string): number {
  let n = 0;
  for (const s of hub.subs[to].values()) { try { s.send(text); n++; } catch { /* es tancarà sol */ } }
  return n;
}
