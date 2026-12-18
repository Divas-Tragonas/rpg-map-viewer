import { accessToken } from './auth';

/**
 * Crides a la Web API de Spotify que fa servir el visor (v6.30). Totes amb la clau del DM.
 * Febrer de 2026: la cerca torna com a molt 10 resultats i d'una llista d'una altra persona
 * només se'n pot llegir la fitxa (nom, imatge), no les cançons. Per reproduir-la n'hi ha prou
 * amb l'`uri` (`context_uri`), així que no ens cal.
 */

/** Una llista, àlbum, artista o cançó de Spotify triada pel DM (es desa a la partida i al navegador). */
export interface SpotifyRef { uri: string; name: string; sub?: string; image?: string }

export type SpotifyKind = 'playlist' | 'album' | 'artist' | 'track';

export class SpotifyError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string) { super(message); }
}

const API = 'https://api.spotify.com/v1';

export async function sp<T = unknown>(path: string, init: RequestInit & { query?: Record<string, string | undefined> } = {}): Promise<T | null> {
  const tok = await accessToken();
  if (!tok) throw new SpotifyError('No connectat a Spotify', 401);
  const q = init.query ? '?' + new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined) as [string, string][]) : '';
  const res = await fetch(`${API}${path}${q}`, {
    ...init,
    headers: { Authorization: `Bearer ${tok}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  });
  if (res.status === 204 || res.status === 202) return null;
  // Algunes ordres (pausa, següent) contesten 200 amb un text que no és JSON (un id): no és cap error.
  const txt = await res.text();
  let j: { error?: { reason?: string; message?: string } } | null = null;
  try { j = txt ? JSON.parse(txt) : null; } catch { j = null; }
  if (!res.ok) {
    const reason = j?.error?.reason as string | undefined;
    throw new SpotifyError(spotifyMessage(res.status, reason, j?.error?.message), res.status, reason);
  }
  return j as T;
}

function spotifyMessage(status: number, reason?: string, msg?: string): string {
  if (reason === 'PREMIUM_REQUIRED') return 'Cal Spotify Premium';
  if (reason === 'NO_ACTIVE_DEVICE' || status === 404) return 'No hi ha cap aparell de Spotify a punt';
  if (status === 401) return 'La connexió amb Spotify ha caducat';
  if (status === 403) return msg?.includes('not be registered') || msg?.includes('not approved')
    ? 'Aquest compte no és a la llista d\'usuaris de l\'app de Spotify' : `Spotify no ho permet (${msg ?? status})`;
  if (status === 429) return 'Massa peticions a Spotify: espera uns segons';
  return msg || `Error de Spotify (${status})`;
}

/** `https://open.spotify.com/intl-es/playlist/ID?si=…` o `spotify:playlist:ID` → uri. */
export function parseSpotifyLink(text: string): { kind: SpotifyKind; id: string; uri: string } | null {
  const t = text.trim();
  let m = /^spotify:(playlist|album|artist|track):([A-Za-z0-9]{10,})$/.exec(t);
  if (!m) m = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|artist|track)\/([A-Za-z0-9]{10,})/.exec(t);
  if (!m) return null;
  return { kind: m[1] as SpotifyKind, id: m[2], uri: `spotify:${m[1]}:${m[2]}` };
}

export const kindOf = (uri: string) => uri.split(':')[1] as SpotifyKind;
export const KIND_LABEL: Record<SpotifyKind, string> = { playlist: 'Llista', album: 'Àlbum', artist: 'Artista', track: 'Cançó' };

interface Img { url: string; width?: number }
const pickImg = (imgs?: Img[] | null) => imgs?.length ? (imgs.find(i => (i.width ?? 0) <= 320) ?? imgs[0]).url : undefined;

interface RawItem {
  uri: string; name: string; type: SpotifyKind; images?: Img[];
  owner?: { display_name?: string }; artists?: { name: string }[]; album?: { images?: Img[] };
}
const toRef = (x: RawItem): SpotifyRef => ({
  uri: x.uri, name: x.name,
  sub: x.type === 'playlist' ? x.owner?.display_name : x.artists?.map(a => a.name).join(', '),
  image: pickImg(x.images ?? x.album?.images),
});

/** Fitxa d'un enllaç enganxat (nom i imatge). */
export async function lookup(link: string): Promise<SpotifyRef | null> {
  const p = parseSpotifyLink(link);
  if (!p) return null;
  const fields = p.kind === 'playlist' ? { fields: 'uri,name,type,images,owner(display_name)' } : undefined;
  const j = await sp<RawItem>(`/${p.kind}s/${p.id}`, { query: fields });
  return j ? toRef(j) : null;
}

/** Cerca llistes i àlbums (i cançons): Spotify en torna 10 com a molt per tipus. */
export async function search(q: string, types: SpotifyKind[] = ['playlist', 'album']): Promise<SpotifyRef[]> {
  const j = await sp<Record<string, { items: (RawItem | null)[] }>>('/search', { query: { q, type: types.join(','), limit: '8' } });
  if (!j) return [];
  const out: SpotifyRef[] = [];
  for (const t of types) for (const it of j[`${t}s`]?.items ?? []) if (it) out.push(toRef(it));
  return out;
}

export interface PlaybackState {
  is_playing: boolean;
  progress_ms: number | null;
  device?: { id: string | null; name: string; volume_percent: number | null; type: string; supports_volume?: boolean };
  context?: { uri: string } | null;
  item?: { uri: string; name: string; duration_ms: number; artists?: { name: string }[]; album?: { images?: Img[] } } | null;
}

export interface NowPlaying { trackUri: string; title: string; artist: string; image?: string; contextUri: string | null; positionMs: number; playing: boolean; device: string | null }

export async function playback(): Promise<PlaybackState | null> {
  return sp<PlaybackState>('/me/player', { query: { additional_types: 'track' } });
}

export function nowPlayingOf(s: PlaybackState | null): NowPlaying | null {
  if (!s?.item) return null;
  return {
    trackUri: s.item.uri, title: s.item.name, artist: s.item.artists?.map(a => a.name).join(', ') ?? '',
    image: pickImg(s.item.album?.images), contextUri: s.context?.uri ?? null,
    positionMs: s.progress_ms ?? 0, playing: s.is_playing, device: s.device?.name ?? null,
  };
}

export interface Device { id: string; name: string; type: string; is_active: boolean; volume_percent: number | null }
export async function devices(): Promise<Device[]> {
  return (await sp<{ devices: Device[] }>('/me/player/devices'))?.devices ?? [];
}

/**
 * Posa a sonar una llista, àlbum o artista (`context_uri`) o una cançó (`uris`). `resume` torna
 * al punt on anava (cançó i posició) si encara és d'aquell context.
 */
export async function play(uri: string, deviceId: string | null, resume?: { trackUri: string; positionMs: number } | null, shuffle = true) {
  const kind = kindOf(uri);
  const body: Record<string, unknown> = kind === 'track' ? { uris: [uri] } : { context_uri: uri };
  if (resume && kind !== 'track' && kind !== 'artist') { body.offset = { uri: resume.trackUri }; body.position_ms = resume.positionMs; }
  if (resume && kind === 'track') body.position_ms = resume.positionMs;
  const device = deviceId ?? undefined;
  // La barreja només en començar de nou: en tornar, el punt on anava ja mana.
  if (!resume && kind !== 'track') await sp('/me/player/shuffle', { method: 'PUT', query: { state: String(shuffle), device_id: device } }).catch(() => {});
  await sp('/me/player/play', { method: 'PUT', query: { device_id: device }, body: JSON.stringify(body) });
  if (kind === 'track') await sp('/me/player/repeat', { method: 'PUT', query: { state: 'track', device_id: device } }).catch(() => {});
  else await sp('/me/player/repeat', { method: 'PUT', query: { state: 'context', device_id: device } }).catch(() => {});
}

export const pause = (deviceId: string | null) => sp('/me/player/pause', { method: 'PUT', query: { device_id: deviceId ?? undefined } });
export const resumePlay = (deviceId: string | null) => sp('/me/player/play', { method: 'PUT', query: { device_id: deviceId ?? undefined } });
export const next = (deviceId: string | null) => sp('/me/player/next', { method: 'POST', query: { device_id: deviceId ?? undefined } });
export const setRemoteVolume = (pct: number, deviceId: string | null) =>
  sp('/me/player/volume', { method: 'PUT', query: { volume_percent: String(Math.round(Math.max(0, Math.min(100, pct)))), device_id: deviceId ?? undefined } });
export const transfer = (deviceId: string, playNow = false) =>
  sp('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play: playNow }) });
