'use client';
import { AUTOS, DEFAULT_AUTO, DEFAULT_BOARD, SOUNDS_BY_ID, soundFiles, type AutoId } from './sfx-catalog';

/**
 * Efectes de so (v6.32): sonen al navegador del DM amb Web Audio, damunt de la música de
 * Spotify (Spotify no pot barrejar dos sons, aquí sí). Mòdul únic: qualsevol part de l'app
 * fa `playSfx('cop')` o `autoSfx('atac', 'cop')` sense passar res per props.
 *
 * - Volum propi i un interruptor per a cada so automàtic (`AUTOS`), al navegador (`rpg_sfx`).
 * - Sons del DM: un fitxer seu substitueix el d'un botó o n'afegeix un de nou. Els fitxers es
 *   desen a IndexedDB (`rpg_sfx_v1`), no a la partida ni a la API.
 * - Els navegadors (sobretot l'iPhone) no deixen sonar res fins al primer toc: el context
 *   d'àudio es crea i es desbloqueja al primer `pointerdown`/`keydown` (`installUnlock`).
 * - Sons forts (`duck`): la música baixa un moment (`setDuckHandler`, el registra `useMusic`).
 */

export interface CustomSound { id: string; label: string; icon: string }

export interface SfxSettings {
  /** 0–100. */
  volume: number;
  muted: boolean;
  auto: Record<AutoId, boolean>;
  /** Botons del tauler, per ordre (els 9 primers amb Maj+1…9). */
  board: string[];
  /** Sons nous del DM (el fitxer és a IndexedDB amb el mateix id). */
  custom: CustomSound[];
  /** Sons de l'app que el DM ha canviat per un fitxer seu. */
  replaced: string[];
}

const K_SETTINGS = 'rpg_sfx';
const DEFAULTS: SfxSettings = { volume: 70, muted: false, auto: DEFAULT_AUTO, board: DEFAULT_BOARD, custom: [], replaced: [] };

function parse(raw: string | null): SfxSettings {
  try {
    const o = raw ? JSON.parse(raw) as Partial<SfxSettings> : {};
    return {
      volume: typeof o.volume === 'number' ? Math.max(0, Math.min(100, o.volume)) : DEFAULTS.volume,
      muted: !!o.muted,
      auto: { ...DEFAULT_AUTO, ...(o.auto ?? {}) },
      board: Array.isArray(o.board) ? o.board.filter(x => typeof x === 'string') : DEFAULTS.board,
      custom: Array.isArray(o.custom) ? o.custom.filter(c => c && typeof c.id === 'string') : [],
      replaced: Array.isArray(o.replaced) ? o.replaced.filter(x => typeof x === 'string') : [],
    };
  } catch { return DEFAULTS; }
}

// ── Configuració (petit magatzem per a `useSyncExternalStore`) ────────────────────────────────

let settings: SfxSettings = DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();

function ensureLoaded() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try { settings = parse(localStorage.getItem(K_SETTINGS)); } catch { /* per defecte */ }
}

export function getSfxSettings(): SfxSettings { ensureLoaded(); return settings; }
export function getServerSfxSettings(): SfxSettings { return DEFAULTS; }
export function subscribeSfx(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function updateSfx(fn: (s: SfxSettings) => SfxSettings) {
  ensureLoaded();
  settings = fn(settings);
  try { localStorage.setItem(K_SETTINGS, JSON.stringify(settings)); } catch { /* res */ }
  if (master && ctx) master.gain.setTargetAtTime(gainOf(settings), ctx.currentTime, 0.02);
  listeners.forEach(l => l());
}

const gainOf = (s: SfxSettings) => s.muted ? 0 : (s.volume / 100) ** 2;  // corba de volum perceptual

// ── Web Audio ────────────────────────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = gainOf(getSfxSettings());
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

/** Crea i desbloqueja el context d'àudio al primer gest (l'iPhone ho exigeix). */
export function installUnlock(): () => void {
  const go = () => {
    const a = audio();
    if (a && a.state === 'running') off();
    // L'iPhone només desbloqueja si dins del gest sona alguna cosa: un buffer buit n'hi ha prou.
    if (a) { const b = a.createBufferSource(); b.buffer = a.createBuffer(1, 1, 22050); b.connect(a.destination); b.start(0); }
  };
  const off = () => { window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
  return off;
}

const buffers = new Map<string, Promise<AudioBuffer | null>>();

function decode(key: string, get: () => Promise<ArrayBuffer | null>): Promise<AudioBuffer | null> {
  let p = buffers.get(key);
  if (!p) {
    p = (async () => {
      const a = audio(); if (!a) return null;
      try {
        const data = await get(); if (!data) return null;
        return await a.decodeAudioData(data);
      } catch { return null; }
    })();
    buffers.set(key, p);
    // Si falla, que es pugui tornar a provar (sense xarxa un moment, per exemple).
    void p.then(b => { if (!b) buffers.delete(key); });
  }
  return p;
}

const fetchBuf = (url: string) => () => fetch(url).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);

/** Les fonts d'un so: el fitxer del DM si n'hi ha, si no les variants de l'app. */
function sourcesOf(id: string): { key: string; get: () => Promise<ArrayBuffer | null> }[] {
  const s = getSfxSettings();
  if (s.replaced.includes(id) || s.custom.some(c => c.id === id)) {
    return [{ key: `dm:${id}:${fileRev.get(id) ?? 0}`, get: () => loadFile(id).then(f => f?.data ?? null) }];
  }
  const def = SOUNDS_BY_ID.get(id);
  return def ? soundFiles(def).map(u => ({ key: u, get: fetchBuf(u) })) : [];
}

/** Baixa i descodifica per endavant els sons (perquè el primer cop no arribi tard). */
export function preloadSfx(ids: string[]) {
  for (const id of ids) for (const s of sourcesOf(id)) void decode(s.key, s.get);
}

const lastAt = new Map<string, number>();
const lastPick = new Map<string, number>();
let duckHandler: ((ms: number) => void) | null = null;

/** `useMusic` hi registra qui baixa la música mentre sona un efecte fort. */
export function setDuckHandler(fn: ((ms: number) => void) | null) { duckHandler = fn; }

/** Fa sonar un so (una variant a l'atzar, amb una mica de to diferent cada cop). */
export async function playSfx(id: string, opts: { gain?: number; delayMs?: number } = {}): Promise<boolean> {
  const s = getSfxSettings();
  if (s.muted || s.volume === 0) return false;
  const now = performance.now();
  if (now - (lastAt.get(id) ?? -1e9) < 70) return false;  // el mateix so dues vegades alhora: un
  lastAt.set(id, now);
  const srcs = sourcesOf(id); if (!srcs.length) return false;
  // Variant a l'atzar, però mai la mateixa dues vegades seguides.
  let i = Math.floor(Math.random() * srcs.length);
  if (srcs.length > 1 && i === lastPick.get(id)) i = (i + 1) % srcs.length;
  lastPick.set(id, i);
  const buf = await decode(srcs[i].key, srcs[i].get);
  const a = audio();
  if (!buf || !a || !master) return false;
  const node = a.createBufferSource();
  node.buffer = buf;
  const isDm = srcs[i].key.startsWith('dm:');
  if (!isDm) node.playbackRate.value = 0.94 + Math.random() * 0.12;
  const g = a.createGain(); g.gain.value = opts.gain ?? 1;
  node.connect(g); g.connect(master);
  const at = a.currentTime + (opts.delayMs ?? 0) / 1000;
  node.start(at);
  const def = SOUNDS_BY_ID.get(id);
  if ((def?.duck || isDm && buf.duration > 1.5) && duckHandler) {
    const ms = (opts.delayMs ?? 0) + buf.duration * 1000;
    if (opts.delayMs) window.setTimeout(() => duckHandler?.(buf.duration * 1000), opts.delayMs);
    else duckHandler(ms);
  }
  return true;
}

/** Un so automàtic: només si el DM té encès aquell tipus (`AUTOS`). */
export function autoSfx(kind: AutoId, id: string | null, opts?: { gain?: number; delayMs?: number }) {
  if (!id || !getSfxSettings().auto[kind]) return;
  void playSfx(id, opts);
}

/** El botó n-èsim del tauler (Maj+1…9). */
export function playBoardSlot(n: number): boolean {
  const id = getSfxSettings().board[n];
  if (!id) return false;
  void playSfx(id);
  return true;
}

export const AUTO_IDS = AUTOS.map(a => a.id);

// ── Fitxers del DM (IndexedDB) ───────────────────────────────────────────────────────────────

const DB_NAME = 'rpg_sfx_v1';
const STORE = 'files';
/** Si el DM torna a pujar un fitxer, la clau de la memòria canvia i se n'agafa el nou. */
const fileRev = new Map<string, number>();
/** Sense IndexedDB (navegació privada): només mentre la pàgina és oberta. */
const memFiles = new Map<string, { id: string; name: string; data: ArrayBuffer }>();

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(DB_NAME, 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | null): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    return await new Promise<T | null>(resolve => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? (req.result as T) ?? null : (true as T));
      t.onerror = () => resolve(null);
      t.onabort = () => resolve(null);
    });
  } catch { return null; } finally { db.close(); }
}

async function loadFile(id: string): Promise<{ name: string; data: ArrayBuffer } | null> {
  return memFiles.get(id) ?? await withStore<{ id: string; name: string; data: ArrayBuffer }>('readonly', s => s.get(id));
}

/** Mida màxima d'un fitxer del DM: un efecte, no una cançó. */
export const MAX_FILE_MB = 8;

/** Comprova que el fitxer és àudio que el navegador sap llegir. Torna un error en català o null. */
async function check(file: File): Promise<{ data: ArrayBuffer } | string> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `Massa gran (com a molt ${MAX_FILE_MB} MB): és per a efectes curts.`;
  const data = await file.arrayBuffer();
  const a = audio(); if (!a) return 'Aquest navegador no pot fer sonar àudio.';
  try { await a.decodeAudioData(data.slice(0)); } catch { return 'No és un àudio que el navegador sàpiga llegir (prova MP3, WAV o OGG).'; }
  return { data };
}

async function saveFile(id: string, name: string, data: ArrayBuffer) {
  const rec = { id, name, data };
  const ok = await withStore('readwrite', s => s.put(rec));
  if (!ok) memFiles.set(id, rec);
  fileRev.set(id, (fileRev.get(id) ?? 0) + 1);
}

/** Canvia el so d'un botó per un fitxer del DM. Torna un error o null. */
export async function replaceWithFile(id: string, file: File): Promise<string | null> {
  const r = await check(file); if (typeof r === 'string') return r;
  await saveFile(id, file.name, r.data);
  updateSfx(s => SOUNDS_BY_ID.has(id) && !s.replaced.includes(id) ? { ...s, replaced: [...s.replaced, id] } : { ...s });
  return null;
}

/** Afegeix un so nou del DM al tauler. Torna un error o null. */
export async function addCustomSound(file: File, label: string): Promise<string | null> {
  const r = await check(file); if (typeof r === 'string') return r;
  const id = `dm-${Date.now().toString(36)}`;
  await saveFile(id, file.name, r.data);
  updateSfx(s => ({ ...s, custom: [...s.custom, { id, label: label.trim() || file.name.replace(/\.[^.]+$/, ''), icon: '🎵' }], board: [...s.board, id] }));
  return null;
}

/** Torna un so de l'app a l'original (esborra el fitxer del DM). */
export async function restoreOriginal(id: string) {
  memFiles.delete(id);
  await withStore('readwrite', s => s.delete(id));
  fileRev.set(id, (fileRev.get(id) ?? 0) + 1);
  updateSfx(s => ({ ...s, replaced: s.replaced.filter(x => x !== id) }));
}

/** Treu un botó del tauler (si és un so del DM, l'esborra del tot). */
export async function removeFromBoard(id: string) {
  const isCustom = getSfxSettings().custom.some(c => c.id === id);
  if (isCustom) { memFiles.delete(id); await withStore('readwrite', s => s.delete(id)); }
  updateSfx(s => ({ ...s, board: s.board.filter(x => x !== id), custom: isCustom ? s.custom.filter(c => c.id !== id) : s.custom }));
}

export function addToBoard(id: string) {
  updateSfx(s => s.board.includes(id) ? s : { ...s, board: [...s.board, id] });
}

/** Mou un botó del tauler a una altra posició (arrossegar). */
export function moveOnBoard(id: string, to: number) {
  updateSfx(s => {
    const b = s.board.filter(x => x !== id);
    b.splice(Math.max(0, Math.min(b.length, to)), 0, id);
    return { ...s, board: b };
  });
}

export function renameCustom(id: string, label: string) {
  updateSfx(s => ({ ...s, custom: s.custom.map(c => c.id === id ? { ...c, label } : c) }));
}

/** Nom i icona d'un botó (sons de l'app o del DM). */
export function soundMeta(id: string, s: SfxSettings = getSfxSettings()): { label: string; icon: string; custom: boolean; replaced: boolean } | null {
  const c = s.custom.find(x => x.id === id);
  if (c) return { label: c.label, icon: c.icon, custom: true, replaced: false };
  const d = SOUNDS_BY_ID.get(id);
  return d ? { label: d.label, icon: d.icon, custom: false, replaced: s.replaced.includes(id) } : null;
}
