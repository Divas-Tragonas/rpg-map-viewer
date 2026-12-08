import { BASE } from './link';

/**
 * Gravació del tracker (v5.57), per analitzar després què ha passat en una partida de veritat:
 * - **Vídeo** de la càmera (`MediaRecorder`, a trossos de 2 s: si el mòbil es penja, el que ja
 *   s'ha desat es queda);
 * - **Registre** (`log.jsonl`): una línia per fotograma processat (estat de cada figureta, taques,
 *   mà a sobre, model de pantalla…) i una per esdeveniment (moviment enviat, resposta del DM,
 *   calibratge, tauler buit, marques de l'usuari «ha fallat ara»…). `t` = ms des de l'inici del
 *   vídeo, per trobar el moment al vídeo;
 * - **Captures** (`img-*.jpg`): el que veu el programa (càmera + màscara) cada 2 s, i les fotos de
 *   la pantalla de figures (`snap-*.jpg`).
 *
 * On es desa (`sink`):
 * - **`server`**: al servidor del PC (`/api/tracker/rec` → `recordings/<id>/`), si el tracker s'ha
 *   obert des del PC (`npm run dev` / `dev:iphone`);
 * - **`device`** (v5.58): al mateix aparell (IndexedDB), si el servidor no pot desar (Vercel no té
 *   disc). En acabar, `exportDeviceRecording` en fa dos fitxers per enviar o desar amb el menú de
 *   compartir del mòbil: el vídeo i `dades-<id>.jsonl` (el registre, `meta.json` i les captures en
 *   base64, una per línia: `{"file":…,"b64":…}`).
 */

const REC_URL = `${BASE}/api/tracker/rec`;
const DB_NAME = 'rpg_tracker_rec', STORE = 'parts';

export type RecSink = 'server' | 'device' | '';
export interface RecStatus { on: boolean; id: string; secs: number; mb: number; error: string; dir: string; sink: RecSink }

interface Part { rec: string; kind: 'video' | 'log' | 'file'; name: string; blob: Blob }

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

// ── Desat al mateix aparell (IndexedDB) ──────────────────────────────────────
let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbP ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { autoIncrement: true }).createIndex('rec', 'rec'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbP = null; rej(r.error); };
  });
  return dbP;
}
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

async function putPart(p: Part): Promise<void> {
  const t = (await db()).transaction(STORE, 'readwrite');
  t.objectStore(STORE).add(p);
  await done(t);
}

async function partsOf(id: string): Promise<Part[]> {
  const t = (await db()).transaction(STORE, 'readonly');
  const r = t.objectStore(STORE).index('rec').getAll(IDBKeyRange.only(id));
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result as Part[]); r.onerror = () => rej(r.error); });
}

/** Gravacions desades al mateix aparell (la més nova primer). */
export async function listDeviceRecordings(): Promise<{ id: string; mb: number }[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const t = (await db()).transaction(STORE, 'readonly');
    const sizes = new Map<string, number>();
    await new Promise<void>((res, rej) => {
      const c = t.objectStore(STORE).openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) { res(); return; }
        const p = cur.value as Part;
        sizes.set(p.rec, (sizes.get(p.rec) ?? 0) + (p.blob?.size ?? 0));
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
    return [...sizes.entries()].map(([id, b]) => ({ id, mb: Math.round(b / 1e5) / 10 })).sort((a, b) => (a.id < b.id ? 1 : -1));
  } catch { return []; }
}

export async function deleteDeviceRecording(id: string): Promise<void> {
  const t = (await db()).transaction(STORE, 'readwrite');
  const st = t.objectStore(STORE), r = st.index('rec').openKeyCursor(IDBKeyRange.only(id));
  r.onsuccess = () => { const c = r.result; if (c) { st.delete(c.primaryKey); c.continue(); } };
  await done(t);
}

function b64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).replace(/^data:[^,]*,/, ''));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** Els dos fitxers d'una gravació desada a l'aparell: el vídeo (si n'hi ha) i les dades. */
export async function exportDeviceRecording(id: string): Promise<File[]> {
  const parts = await partsOf(id);
  const video = parts.filter(p => p.kind === 'video');
  const out: File[] = [];
  if (video.length) {
    const name = video[0].name.replace(/^video/, `video-${id}`);
    out.push(new File(video.map(p => p.blob), name, { type: video[0].blob.type || (name.endsWith('mp4') ? 'video/mp4' : 'video/webm') }));
  }
  const data: BlobPart[] = [];
  for (const p of parts) {
    if (p.kind === 'log') data.push(p.blob);
    else if (p.kind === 'file') data.push(JSON.stringify({ file: p.name, b64: await b64(p.blob) }) + '\n');
  }
  out.push(new File(data, `dades-${id}.jsonl`, { type: 'application/x-ndjson' }));
  return out;
}

/** Enviar o desar fitxers amb el menú de compartir del mòbil (o descarregar-los a l'ordinador). */
export async function shareFiles(files: File[]): Promise<void> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files })) {
    try { await nav.share({ files, title: 'Gravació del tracker' }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
}

export class TrackerRecorder {
  id = '';
  on = false;
  t0 = 0;
  bytes = 0;
  error = '';
  sink: RecSink = '';
  private mr: MediaRecorder | null = null;
  private lines: string[] = [];
  private chain: Promise<void> = Promise.resolve();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private videoName = 'video.webm';

  static supported(): boolean { return typeof MediaRecorder !== 'undefined'; }

  /** Temps del registre: ms des de l'inici del vídeo. */
  now(): number { return Math.round(performance.now() - this.t0); }

  status(): RecStatus {
    return {
      on: this.on, id: this.id, secs: this.on ? Math.round((performance.now() - this.t0) / 1000) : 0, mb: Math.round(this.bytes / 1e5) / 10,
      error: this.error, dir: this.id && this.sink === 'server' ? `recordings/${this.id}` : '', sink: this.sink,
    };
  }

  private async toServer(kind: Part['kind'], name: string, body: Blob | string): Promise<void> {
    const res = await fetch(`${REC_URL}?id=${encodeURIComponent(this.id)}&kind=${kind}&name=${encodeURIComponent(name)}`, { method: 'POST', body });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  }

  private upload(kind: Part['kind'], name: string, body: Blob | string) {
    // En ordre (el vídeo i el registre s'afegeixen al final).
    this.chain = this.chain.then(async () => {
      const size = typeof body === 'string' ? body.length : body.size;
      if (this.sink === 'server') {
        try { await this.toServer(kind, name, body); this.bytes += size; return; } catch {
          // El servidor ha deixat de respondre: la resta es desa a l'aparell.
          this.sink = 'device';
          this.error = 'El servidor del PC no respon: la resta de la gravació es desa en aquest aparell.';
        }
      }
      try {
        await putPart({ rec: this.id, kind, name, blob: typeof body === 'string' ? new Blob([body], { type: 'text/plain' }) : body });
        this.bytes += size;
      } catch (e) {
        this.error = `No es pot desar la gravació en aquest aparell (${(e as Error).message || 'sense espai?'}).`;
      }
    });
  }

  /** On es pot desar: al servidor si accepta un fitxer de prova en 4 s; si no, a l'aparell. */
  private async pickSink(meta: string): Promise<RecSink> {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch(`${REC_URL}?id=${encodeURIComponent(this.id)}&kind=file&name=meta.json`, { method: 'POST', body: meta, signal: ctl.signal });
      if (res.ok) return 'server';
    } catch { /* sense servidor */ } finally { clearTimeout(to); }
    if (typeof indexedDB === 'undefined') return '';
    try { await (navigator.storage as StorageManager | undefined)?.persist?.(); } catch { /* és igual */ }
    await putPart({ rec: this.id, kind: 'file', name: 'meta.json', blob: new Blob([meta], { type: 'application/json' }) });
    return 'device';
  }

  async start(stream: MediaStream | null, meta: Record<string, unknown>): Promise<void> {
    if (this.on) return;
    this.id = stamp();
    this.bytes = 0; this.error = ''; this.lines = []; this.chain = Promise.resolve();
    const pick = pickMime();
    const metaText = JSON.stringify({ ...meta, id: this.id, start: new Date().toISOString(), mime: pick?.mime ?? null, userAgent: navigator.userAgent }, null, 1);
    try { this.sink = await this.pickSink(metaText); } catch (e) { this.sink = ''; this.error = `No es pot gravar: ${(e as Error).message}`; return; }
    if (!this.sink) { this.error = 'No es pot gravar: ni el servidor ni aquest navegador ho poden desar.'; return; }
    this.t0 = performance.now();
    this.on = true;
    if (stream && pick) {
      try {
        // A l'aparell, menys qualitat: una hora a 1,5 Mbps són ~700 MB.
        this.mr = new MediaRecorder(stream, { ...(pick.mime ? { mimeType: pick.mime } : {}), videoBitsPerSecond: this.sink === 'device' ? 1_500_000 : 3_000_000 });
        this.videoName = `video.${(this.mr.mimeType || pick.mime).includes('mp4') ? 'mp4' : pick.ext}`;
        this.mr.ondataavailable = e => { if (e.data.size > 0) this.upload('video', this.videoName, e.data); };
        this.mr.start(2000);
        this.t0 = performance.now();
      } catch (e) { this.mr = null; this.error = `Sense vídeo: ${(e as Error).message}`; }
    }
    this.flushTimer = setInterval(() => this.flush(), 2000);
  }

  /** Una línia del registre (`k` = tipus). */
  log(k: string, data: Record<string, unknown> = {}) {
    if (!this.on) return;
    this.lines.push(JSON.stringify({ t: this.now(), k, ...data }));
  }

  file(name: string, body: Blob | string) { if (this.on && this.id) this.upload('file', name, body); }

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
