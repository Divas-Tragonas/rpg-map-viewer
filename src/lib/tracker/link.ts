import { BC_CHANNEL } from '@/constants';

/**
 * Com parla el tracker amb el DM i la pantalla de figures (v5.57).
 * - **Al PC** (`localhost`): pel `BroadcastChannel`, com sempre.
 * - **En un altre aparell** (l'iPhone que fa de càmera): pel pont del servidor de Next
 *   (`/api/tracker/relay`, Server-Sent Events + POST). A l'altra banda hi ha la pantalla de
 *   figures, que ho passa al `BroadcastChannel` del PC (`bridge.ts`). Les fotos de la pantalla
 *   (`FIG_SNAP`) hi viatgen en JPEG i aquí es tornen a píxels.
 */

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const RELAY_URL = `${BASE}/api/tracker/relay`;

export type LinkMsg = Record<string, unknown> & { type: string };

export interface TrackerLink {
  kind: 'bc' | 'relay';
  post(msg: LinkMsg): void;
  close(): void;
}

/** La pàgina s'ha obert des d'un altre aparell (no és el PC del DM): el tracker va pel pont. */
export function isRemotePage(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return !(h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1');
}

/** Connexió del pont: obert, quants n'hi ha a l'altra banda. */
export interface RelayState { open: boolean; pc: number }

async function decodeJpeg(src: string): Promise<{ w: number; h: number; data: Uint8ClampedArray } | null> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return { w: cv.width, h: cv.height, data: ctx.getImageData(0, 0, cv.width, cv.height).data };
  } catch { return null; }
}

export function openTrackerLink(onMsg: (m: LinkMsg) => void, onRelay?: (s: RelayState) => void): TrackerLink | null {
  if (!isRemotePage()) {
    let bc: BroadcastChannel;
    try { bc = new BroadcastChannel(BC_CHANNEL); } catch { return null; }
    bc.onmessage = e => { const m = e.data as LinkMsg | null; if (m && typeof m.type === 'string') onMsg(m); };
    return { kind: 'bc', post: m => bc.postMessage(m), close: () => bc.close() };
  }

  let es: EventSource | null = null, closed = false, retry: ReturnType<typeof setTimeout> | null = null;
  const state: RelayState = { open: false, pc: 0 };
  const connect = () => {
    if (closed) return;
    es = new EventSource(`${RELAY_URL}?side=tracker`);
    es.onopen = () => { state.open = true; onRelay?.({ ...state }); };
    es.onmessage = ev => {
      let m: LinkMsg;
      try { m = JSON.parse(ev.data as string) as LinkMsg; } catch { return; }
      if (m.type === 'RELAY_PEERS') { state.pc = Number(m.pc) || 0; onRelay?.({ ...state }); return; }
      if (m.type === 'FIG_SNAP' && typeof m.jpeg === 'string') {
        void decodeJpeg(m.jpeg).then(d => { if (d) onMsg({ type: 'FIG_SNAP', w: d.w, h: d.h, data: d.data }); });
        return;
      }
      onMsg(m);
    };
    es.onerror = () => {
      state.open = false; state.pc = 0; onRelay?.({ ...state });
      es?.close(); es = null;
      if (!closed) retry = setTimeout(connect, 2000);
    };
  };
  connect();

  // Els missatges d'un mateix moment van junts en un sol POST.
  let queue: LinkMsg[] = [], timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    const batch = queue; queue = [];
    if (!batch.length) return;
    void fetch(`${RELAY_URL}?from=tracker`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch), keepalive: true }).catch(() => {});
  };
  return {
    kind: 'relay',
    post: m => { queue.push(m); timer ??= setTimeout(flush, 30); },
    close: () => { closed = true; if (retry) clearTimeout(retry); if (timer) clearTimeout(timer); es?.close(); },
  };
}
