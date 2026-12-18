import { accessToken } from './auth';

/**
 * Web Playback SDK (v6.30): el navegador del DM es converteix en un aparell de Spotify
 * («RPG Map Viewer»). Així la música surt pels altaveus del PC del DM sense obrir l'app de
 * Spotify, i el volum es pot baixar i pujar aquí mateix (les transicions).
 * No funciona al navegador del mòbil (Spotify ho bloqueja): allà es controla un altre aparell.
 */

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(ev: string, cb: (arg: Record<string, unknown>) => void): boolean;
  setVolume(v: number): Promise<void>;
  getVolume(): Promise<number>;
  activateElement?(): Promise<void>;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => SdkPlayer };
  }
}

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js'; s.async = true;
    s.onerror = () => { loading = null; reject(new Error('No s\'ha pogut carregar el reproductor de Spotify')); };
    document.head.appendChild(s);
  });
  return loading;
}

export interface LocalPlayer {
  deviceId: string;
  setVolume(v: number): Promise<void>;
  /** Cal cridar-ho dins d'un clic (Safari i Chrome no deixen sonar sense un gest). */
  activate(): Promise<void>;
  disconnect(): void;
}

/** Engega el reproductor del navegador. `onError` rep els errors de Spotify (Premium, compte…). */
export async function startLocalPlayer(onError: (msg: string) => void, onLost: () => void): Promise<LocalPlayer> {
  await loadScript();
  const Player = window.Spotify!.Player;
  const p = new Player({
    name: 'RPG Map Viewer',
    getOAuthToken: cb => { void accessToken().then(t => t && cb(t)); },
    volume: 0.8,
  });
  const ready = new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('El reproductor de Spotify no respon')), 15_000);
    p.addListener('ready', a => { clearTimeout(t); resolve(String(a.device_id)); });
    p.addListener('initialization_error', a => { clearTimeout(t); reject(new Error(String(a.message))); });
    p.addListener('authentication_error', a => { clearTimeout(t); reject(new Error(`Spotify: ${String(a.message)}`)); });
    p.addListener('account_error', () => { clearTimeout(t); reject(new Error('Cal Spotify Premium')); });
  });
  p.addListener('playback_error', a => onError(String(a.message)));
  p.addListener('not_ready', () => onLost());
  const ok = await p.connect();
  if (!ok) throw new Error('El reproductor de Spotify no s\'ha pogut connectar');
  const deviceId = await ready;
  return {
    deviceId,
    setVolume: v => p.setVolume(Math.max(0, Math.min(1, v))),
    activate: async () => { await p.activateElement?.(); },
    disconnect: () => p.disconnect(),
  };
}
