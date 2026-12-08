import { BASE } from './link';

/**
 * Gravació del tracker (v5.57), per analitzar després què ha passat en una partida de veritat:
 * - **Vídeo** de la càmera (`MediaRecorder`, a trossos de 2 s: si el mòbil es penja, el que ja
 *   s'ha pujat es queda);
 * - **Registre** (`log.jsonl`): una línia per fotograma processat (estat de cada figureta, taques,
 *   mà a sobre, model de pantalla…) i una per esdeveniment (moviment enviat, resposta del DM,
 *   calibratge, tauler buit, marques de l'usuari «ha fallat ara»…). `t` = ms des de l'inici del
 *   vídeo, per trobar el moment al vídeo;
 * - **Captures** (`img-*.jpg`): el que veu el programa (càmera + màscara) cada 2 s, i les fotos de
 *   la pantalla de figures (`snap-*.jpg`).
 * Tot es puja al servidor del PC (`/api/tracker/rec`) i es desa a `recordings/<id>/`.
 */

const REC_URL = `${BASE}/api/tracker/rec`;

export interface RecStatus { on: boolean; id: string; secs: number; mb: number; error: string; dir: string }

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function pickMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const [mime, ext] of [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm']] as const) {
    try { if (MediaRecorder.isTypeSupported(mime)) return { mime, ext }; } catch { /* no */ }
  }
  return { mime: '', ext: 'webm' };
}

export class TrackerRecorder {
  id = '';
  on = false;
  t0 = 0;
  bytes = 0;
  error = '';
  private mr: MediaRecorder | null = null;
  private lines: string[] = [];
  private chain: Promise<void> = Promise.resolve();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private videoName = 'video.webm';
  private fails = 0;

  static supported(): boolean { return typeof MediaRecorder !== 'undefined'; }

  /** Temps del registre: ms des de l'inici del vídeo. */
  now(): number { return Math.round(performance.now() - this.t0); }

  status(): RecStatus {
    return { on: this.on, id: this.id, secs: this.on ? Math.round((performance.now() - this.t0) / 1000) : 0, mb: Math.round(this.bytes / 1e5) / 10, error: this.error, dir: this.id ? `recordings/${this.id}` : '' };
  }

  private upload(kind: 'video' | 'log' | 'file', name: string, body: Blob | string) {
    // En ordre (el vídeo i el registre s'afegeixen al final del fitxer).
    this.chain = this.chain.then(async () => {
      try {
        const res = await fetch(`${REC_URL}?id=${encodeURIComponent(this.id)}&kind=${kind}&name=${encodeURIComponent(name)}`, { method: 'POST', body });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
        this.bytes += typeof body === 'string' ? body.length : body.size;
      } catch (e) {
        this.fails++;
        this.error = `No es pot desar la gravació (${(e as Error).message}). Cal el servidor del PC (npm run dev).`;
      }
    });
  }

  async start(stream: MediaStream | null, meta: Record<string, unknown>): Promise<void> {
    if (this.on) return;
    this.id = stamp();
    this.bytes = 0; this.error = ''; this.fails = 0; this.lines = [];
    this.t0 = performance.now();
    this.on = true;
    const pick = pickMime();
    if (stream && pick) {
      try {
        this.mr = new MediaRecorder(stream, { ...(pick.mime ? { mimeType: pick.mime } : {}), videoBitsPerSecond: 3_000_000 });
        this.videoName = `video.${(this.mr.mimeType || pick.mime).includes('mp4') ? 'mp4' : pick.ext}`;
        this.mr.ondataavailable = e => { if (e.data.size > 0) this.upload('video', this.videoName, e.data); };
        this.mr.start(2000);
        this.t0 = performance.now();
      } catch (e) { this.mr = null; this.error = `Sense vídeo: ${(e as Error).message}`; }
    }
    this.file('meta.json', JSON.stringify({ ...meta, id: this.id, start: new Date().toISOString(), video: this.mr ? this.videoName : null, mime: this.mr?.mimeType ?? null, userAgent: navigator.userAgent }, null, 1));
    this.flushTimer = setInterval(() => this.flush(), 2000);
  }

  /** Una línia del registre (`k` = tipus). */
  log(k: string, data: Record<string, unknown> = {}) {
    if (!this.on) return;
    this.lines.push(JSON.stringify({ t: this.now(), k, ...data }));
  }

  file(name: string, body: Blob | string) { if (this.id) this.upload('file', name, body); }

  private flush() {
    if (!this.lines.length) return;
    const text = this.lines.join('\n') + '\n';
    this.lines = [];
    this.upload('log', 'log.jsonl', text);
  }

  async stop(summary: Record<string, unknown> = {}): Promise<RecStatus> {
    if (!this.on) return this.status();
    this.log('stop', summary);
    const mr = this.mr;
    if (mr && mr.state !== 'inactive') {
      await new Promise<void>(res => { mr.onstop = () => res(); try { mr.requestData(); } catch { /* */ } mr.stop(); setTimeout(res, 3000); });
    }
    this.mr = null;
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = null;
    this.flush();
    this.on = false;
    await this.chain;
    return this.status();
  }
}
