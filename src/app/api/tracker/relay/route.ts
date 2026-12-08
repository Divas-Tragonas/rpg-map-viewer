import type { NextRequest } from 'next/server';
import { type RelaySide, other, publish, subscribe } from '@/lib/tracker/relayHub';

/**
 * Pont del tracker remot (veure `lib/tracker/relayHub.ts`).
 * - `GET ?side=tracker|pc`: Server-Sent Events amb el que envia l'altra banda.
 * - `POST ?from=tracker|pc` amb un missatge JSON (o una llista): cap a l'altra banda.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const sideOf = (v: string | null): RelaySide | null => (v === 'tracker' || v === 'pc' ? v : null);

export function GET(request: NextRequest) {
  const side = sideOf(request.nextUrl.searchParams.get('side'));
  if (!side) return Response.json({ error: 'side' }, { status: 400 });
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      let open = true;
      let beat: ReturnType<typeof setInterval> | null = null;
      let unsub = () => {};
      const end = () => { if (!open) return; open = false; if (beat) clearInterval(beat); unsub(); try { ctrl.close(); } catch { /* ja tancat */ } };
      // Un client que ha marxat sense avisar (mòbil adormit): el primer missatge que falla el treu.
      const write = (s: string) => { if (!open) return; try { ctrl.enqueue(enc.encode(s)); } catch { end(); } };
      // Safari no lliura res d'un flux fins que n'ha rebut 1 KB: farciment inicial.
      write(`: ${' '.repeat(2048)}\n\n`);
      unsub = subscribe(side, text => write(`data: ${text}\n\n`), end);
      beat = setInterval(() => write(': batec\n\n'), 15_000);
      stop = end;
      request.signal.addEventListener('abort', end);
    },
    cancel() { stop(); },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Content-Encoding': 'none',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  });
}

export async function POST(request: NextRequest) {
  const from = sideOf(request.nextUrl.searchParams.get('from'));
  if (!from) return Response.json({ error: 'from' }, { status: 400 });
  const text = await request.text();
  let msgs: unknown;
  try { msgs = JSON.parse(text); } catch { return Response.json({ error: 'json' }, { status: 400 }); }
  const list = Array.isArray(msgs) ? msgs : [msgs];
  let n = 0;
  for (const m of list) if (m && typeof m === 'object' && typeof (m as { type?: unknown }).type === 'string') n = publish(other(from), JSON.stringify(m));
  return Response.json({ ok: true, delivered: n });
}
