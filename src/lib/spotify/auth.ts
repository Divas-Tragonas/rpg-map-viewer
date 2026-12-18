/**
 * Connexió amb Spotify (v6.30): OAuth amb PKCE, tot al navegador del DM (sense servidor ni secret).
 *
 * - El **Client ID** és el de l'app que el DM crea a developer.spotify.com (no és cap secret):
 *   `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` o, si no n'hi ha, el que s'escriu al botó «So» (localStorage).
 * - L'adreça de tornada és `<origen><base>/spotify` (`app/spotify/page.tsx`) i ha de ser a la
 *   llista de «Redirect URIs» de l'app de Spotify. Spotify no accepta `localhost`: en local,
 *   `http://127.0.0.1:3001/spotify`.
 * - Spotify exigeix Premium (des del febrer de 2026, també al propietari de l'app).
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
// L'app «RPG Map Viewer» del compte de Spotify del DM (creada el 18-12-2026). El Client ID no és
// cap secret (PKCE, sense «client secret»); `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` el canvia.
const ENV_CLIENT_ID = process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID || '103728f8588446cd83048b78659a135c';

const K_CLIENT = 'rpg_spotify_client';
const K_TOKEN = 'rpg_spotify_token';
const K_VERIFIER = 'rpg_spotify_verifier';
const K_RETURN = 'rpg_spotify_return';

export const SCOPES = [
  'streaming', 'user-read-email', 'user-read-private',
  'user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'playlist-read-private', 'playlist-read-collaborative',
].join(' ');

export interface SpotifyToken { access: string; refresh: string; expires: number; scope: string }

export const redirectUri = () => `${window.location.origin}${BASE}/spotify`;

export function clientId(): string {
  if (ENV_CLIENT_ID) return ENV_CLIENT_ID;
  try { return localStorage.getItem(K_CLIENT) ?? ''; } catch { return ''; }
}
export const clientIdFromEnv = () => !!ENV_CLIENT_ID;
export function setClientId(id: string) {
  try { localStorage.setItem(K_CLIENT, id.trim()); } catch { /* finestra privada */ }
}

export function loadToken(): SpotifyToken | null {
  try { const t = localStorage.getItem(K_TOKEN); return t ? JSON.parse(t) as SpotifyToken : null; } catch { return null; }
}
function saveToken(t: SpotifyToken | null) {
  try { if (t) localStorage.setItem(K_TOKEN, JSON.stringify(t)); else localStorage.removeItem(K_TOKEN); } catch { /* res */ }
}
export const logout = () => saveToken(null);

const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Porta el DM a la pàgina d'autorització de Spotify; en tornar, `/spotify` acaba la feina. */
export async function login(): Promise<void> {
  const id = clientId();
  if (!id) throw new Error('Falta el Client ID de l\'app de Spotify');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem(K_VERIFIER, verifier);
  sessionStorage.setItem(K_RETURN, window.location.pathname + window.location.search);
  const q = new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES,
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${q}`);
}

async function tokenRequest(body: Record<string, string>): Promise<SpotifyToken> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...body }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error_description || j.error || `Spotify ${res.status}`);
  const prev = loadToken();
  const t: SpotifyToken = {
    access: j.access_token, refresh: j.refresh_token ?? prev?.refresh ?? '',
    expires: Date.now() + (j.expires_in ?? 3600) * 1000 - 60_000, scope: j.scope ?? prev?.scope ?? '',
  };
  saveToken(t);
  return t;
}

/** Pàgina de tornada: canvia el `code` per les claus. Retorna on tornar. */
export async function finishLogin(params: URLSearchParams): Promise<string> {
  const back = sessionStorage.getItem(K_RETURN) || `${BASE}/`;
  const err = params.get('error');
  if (err) throw new Error(err === 'access_denied' ? 'Has cancel·lat la connexió' : err);
  const code = params.get('code'), verifier = sessionStorage.getItem(K_VERIFIER);
  if (!code || !verifier) throw new Error('Falta el codi de Spotify: torna-ho a provar des del visor');
  await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });
  sessionStorage.removeItem(K_VERIFIER); sessionStorage.removeItem(K_RETURN);
  return back;
}

let refreshing: Promise<SpotifyToken | null> | null = null;

/** Una clau vàlida (la renova si ha caducat); null = cal tornar a connectar. */
export async function accessToken(): Promise<string | null> {
  const t = loadToken();
  if (!t) return null;
  if (Date.now() < t.expires) return t.access;
  if (!t.refresh) { saveToken(null); return null; }
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh })
    .catch(() => { saveToken(null); return null; })
    .finally(() => { refreshing = null; });
  return (await refreshing)?.access ?? null;
}
