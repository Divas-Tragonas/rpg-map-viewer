'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG, parseConfig, partyRoom, pickSource, type Moment, type MusicConfig, type Source } from '@/lib/audio/music';
import { clientId, loadToken, login, logout } from '@/lib/spotify/auth';
import {
  devices as listDevices, next as apiNext, nowPlayingOf, pause as apiPause, play as apiPlay, playback,
  resumePlay, setRemoteVolume, SpotifyError, transfer, type Device, type NowPlaying,
} from '@/lib/spotify/api';
import { startLocalPlayer, type LocalPlayer } from '@/lib/spotify/sdk';
import { setDuckHandler } from '@/lib/audio/sfx';
import type { Player, PosMap, Room, DefeatedMap } from '@/types';

const K_CONFIG = 'rpg_music';
const K_VOLUME = 'rpg_music_volume';
const K_DEVICE = 'rpg_music_device';
/** Quant ha d'estar quiet el grup en una sala nova abans de canviar de música (no a cada pas). */
const ROOM_SETTLE_MS = 2500;
const FADE_MS = 1100;

export type MusicStatus = 'disconnected' | 'connecting' | 'ready' | 'error';

/** `'local'` = el reproductor d'aquest navegador; si no, l'id d'un aparell de Spotify Connect. */
export type DeviceChoice = 'local' | string;

/** El reproductor del navegador no funciona als mòbils (Spotify ho bloqueja): allà es fa sonar un altre aparell. */
const isMobile = () => typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

/**
 * Música amb Spotify al DM (v6.30). Decideix què ha de sonar (`pickSource`: moment, combat, sala
 * del grup, mapa, exploració) i hi fa la transició: baixa el volum, canvia de llista i el torna a
 * pujar. Spotify no deixa encavalcar cançons (normes de desenvolupador), així que no hi ha fos creuat.
 * En tornar a una llista (en acabar el combat o un moment) continua des del punt on anava.
 */
export function useMusic(o: {
  mapName: string | null; rooms: Room[]; pos: PosMap; players: Player[]; defeated: DefeatedMap;
  tokenSize: Record<string, number>; combat: boolean;
}) {
  // Configuració, volum i aparell recordats al navegador. No surten al primer render (el menú és
  // tancat), així que llegir-los ja d'entrada no dona error d'hidratació.
  const stored = (k: string) => { try { return typeof window === 'undefined' ? null : localStorage.getItem(k); } catch { return null; } };
  const [config, setConfigState] = useState<MusicConfig>(() => typeof window === 'undefined' ? DEFAULT_CONFIG : parseConfig(stored(K_CONFIG)));
  const [status, setStatus] = useState<MusicStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(() => Number(stored(K_VOLUME)) || 70);
  const [on, setOn] = useState(false);
  const [moment, setMoment] = useState<Moment | null>(null);
  const [now, setNow] = useState<NowPlaying | null>(null);
  const [current, setCurrent] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [deviceChoice, setDeviceChoice] = useState<DeviceChoice>(() => stored(K_DEVICE) || 'local');
  const [deviceList, setDeviceList] = useState<Device[]>([]);
  const [localOk, setLocalOk] = useState<boolean | null>(null);

  const local = useRef<LocalPlayer | null>(null);
  const currentUri = useRef<string | null>(null);
  const currentKind = useRef<Source['kind'] | null>(null);
  const resumeAt = useRef(new Map<string, { trackUri: string; positionMs: number }>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const volRef = useRef(volume);

  // L'estat de la connexió sí que surt al botó (el títol): es mira després de muntar.
  useEffect(() => {
    void Promise.resolve().then(() => { if (loadToken()) setStatus('connecting'); });
  }, []);

  const setConfig = useCallback((fn: (c: MusicConfig) => MusicConfig) => {
    setConfigState(c => {
      const n = fn(c);
      try { localStorage.setItem(K_CONFIG, JSON.stringify(n)); } catch { /* res */ }
      return n;
    });
  }, []);

  // `local` al mòbil = l'aparell que tingui Spotify obert ara (sense `device_id`).
  const useLocal = deviceChoice === 'local' && !isMobile();
  const deviceId = useCallback((): string | null =>
    deviceChoice === 'local' ? local.current?.deviceId ?? null : deviceChoice, [deviceChoice]);

  const fail = useCallback((e: unknown) => {
    const m = errMsg(e);
    setError(m);
    if (e instanceof SpotifyError && e.status === 401) { setStatus('disconnected'); }
  }, []);

  // ── Connexió: el reproductor del navegador ─────────────────────────────────────────────────
  const startLocal = useCallback(async () => {
    if (local.current) return local.current;
    try {
      local.current = await startLocalPlayer(m => setError(m), () => { local.current = null; setLocalOk(false); });
      setLocalOk(true);
      await local.current.setVolume(volRef.current / 100);
      return local.current;
    } catch (e) {
      setLocalOk(false);
      throw e;
    }
  }, []);

  useEffect(() => {
    if (status !== 'connecting') return;
    let dead = false;
    (async () => {
      try {
        // Comprova la clau i mira què sona (i on).
        const s = await playback();
        if (dead) return;
        setNow(nowPlayingOf(s));
        setStatus('ready'); setError(null);
        // El reproductor del navegador no funciona als mòbils (Spotify ho bloqueja).
        if (!isMobile()) await startLocal().catch(e => { if (!dead) setError(errMsg(e)); });
        else setLocalOk(false);
      } catch (e) {
        if (dead) return;
        setStatus(e instanceof SpotifyError && e.status === 401 ? 'disconnected' : 'error');
        fail(e);
      }
    })();
    return () => { dead = true; };
  }, [status, startLocal, fail]);

  useEffect(() => () => { local.current?.disconnect(); local.current = null; }, []);

  const connect = useCallback(async () => {
    setError(null);
    try { await login(); } catch (e) { fail(e); }
  }, [fail]);

  const disconnect = useCallback(() => {
    local.current?.disconnect(); local.current = null;
    logout(); setStatus('disconnected'); setOn(false); setNow(null); setCurrent(null); currentUri.current = null;
  }, []);

  const refreshDevices = useCallback(async () => {
    try { setDeviceList(await listDevices()); } catch (e) { fail(e); }
  }, [fail]);

  const chooseDevice = useCallback(async (d: DeviceChoice) => {
    setDeviceChoice(d);
    try { localStorage.setItem(K_DEVICE, d); } catch { /* res */ }
    const id = d === 'local' ? (isMobile() ? null : (await startLocal().catch(() => null))?.deviceId) : d;
    if (id && on) await transfer(id, true).catch(fail);
  }, [startLocal, on, fail]);

  // ── Volum i transicions ───────────────────────────────────────────────────────────────────
  const applyVolume = useCallback(async (pct: number) => {
    if (useLocal && local.current) await local.current.setVolume(pct / 100);
    else await setRemoteVolume(pct, deviceId()).catch(() => {});
  }, [useLocal, deviceId]);

  const fade = useCallback(async (from: number, to: number) => {
    // Al reproductor del navegador, un fos suau; a un altre aparell, pocs passos (cada pas és una petició).
    const steps = useLocal && local.current ? 14 : 3;
    for (let i = 1; i <= steps; i++) {
      await applyVolume(from + (to - from) * (i / steps));
      await sleep(FADE_MS / steps);
    }
  }, [applyVolume, useLocal]);

  const setVolume = useCallback((v: number) => {
    volRef.current = v; setVolumeState(v);
    try { localStorage.setItem(K_VOLUME, String(v)); } catch { /* res */ }
    void applyVolume(v);
  }, [applyVolume]);

  // Efectes de so forts (v6.32, `lib/audio/sfx.ts`): la música baixa un moment i torna a pujar.
  // Només amb el reproductor del navegador (a un altre aparell cada canvi de volum és una
  // petició i arribaria tard) i mai enmig d'una transició (que ja mou el volum).
  const busyRef = useRef(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  const onRef = useRef(on);
  useEffect(() => { onRef.current = on; }, [on]);
  useEffect(() => {
    if (!useLocal) { setDuckHandler(null); return; }
    let restore: number | null = null;
    let ducked = false;
    setDuckHandler(ms => {
      const p = local.current;
      if (!p || !onRef.current || busyRef.current) return;
      if (!ducked) { ducked = true; void p.setVolume(volRef.current / 100 * DUCK_TO); }
      if (restore) window.clearTimeout(restore);
      restore = window.setTimeout(() => {
        restore = null; ducked = false;
        if (!busyRef.current) void fadeLocal(p, volRef.current / 100 * DUCK_TO, volRef.current / 100);
      }, ms + 150);
    });
    return () => { setDuckHandler(null); if (restore) window.clearTimeout(restore); };
  }, [useLocal]);

  /** Canvia a una font (en cua: dues transicions no es trepitgen mai). */
  const switchTo = useCallback((src: Source, opts: { fresh?: boolean } = {}) => {
    queue.current = queue.current.then(async () => {
      if (currentUri.current === src.ref.uri) { currentKind.current = src.kind; setCurrent(src); return; }
      setBusy(true); setError(null);
      try {
        if (useLocal) await startLocal();
        const dev = deviceId();
        const playing = currentUri.current != null;
        if (playing) {
          // On anava la llista que deixem, per tornar-hi pel mateix punt.
          const s = await playback().catch(() => null);
          if (s?.item && s.context?.uri === currentUri.current) {
            resumeAt.current.set(currentUri.current!, { trackUri: s.item.uri, positionMs: s.progress_ms ?? 0 });
          }
          await fade(volRef.current, 0);
        } else {
          await applyVolume(0);
        }
        // Un moment i un combat que comença, des del principi (barrejat); en tornar d'un moment
        // (també al combat) i a la resta, des d'on anava.
        const fresh = opts.fresh || src.kind === 'moment' || (src.kind === 'combat' && currentKind.current !== 'moment');
        const resume = fresh ? null : resumeAt.current.get(src.ref.uri) ?? null;
        await apiPlay(src.ref.uri, dev, resume);
        currentUri.current = src.ref.uri; currentKind.current = src.kind; setCurrent(src);
        await sleep(350);
        await fade(0, volRef.current);
        setNow(nowPlayingOf(await playback().catch(() => null)));
      } catch (e) {
        fail(e);
        await applyVolume(volRef.current).catch(() => {});
      } finally { setBusy(false); }
    });
  }, [useLocal, deviceId, startLocal, fade, applyVolume, fail]);

  // ── Què ha de sonar ───────────────────────────────────────────────────────────────────────
  const centers = useMemo(() => o.players
    .filter(p => p.visible !== false && !o.defeated[`pl_${p.id}`])
    .map(p => {
      const k = `pl_${p.id}`, pt = o.pos[k] ?? { x: p.x, y: p.y }, R = o.tokenSize[k] ?? 22;
      return { x: pt.x + R, y: pt.y + R };
    }), [o.players, o.pos, o.defeated, o.tokenSize]);
  const room = useMemo(() => partyRoom(o.rooms, centers), [o.rooms, centers]);
  const desired = useMemo(() => pickSource({ config, moment, combat: o.combat, room, mapName: o.mapName }),
    [config, moment, o.combat, room, o.mapName]);

  const desiredKey = desired ? `${desired.kind}|${desired.ref.uri}` : null;
  useEffect(() => {
    if (!on || status !== 'ready' || !desired) return;
    // Canviar de sala espera que el grup s'hi quedi; combat, moments i mapa, de seguida.
    const wait = desired.kind === 'sala' || (current?.kind === 'sala' && desired.kind !== 'combat' && desired.kind !== 'moment') ? ROOM_SETTLE_MS : 150;
    const t = setTimeout(() => switchTo(desired), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desiredKey, on, status]);

  // Què sona: cada 8 s amb la música engegada (el DM pot canviar de cançó des de Spotify).
  useEffect(() => {
    if (status !== 'ready') return;
    const iv = setInterval(() => { void playback().then(s => setNow(nowPlayingOf(s))).catch(() => {}); }, on ? 8000 : 30000);
    return () => clearInterval(iv);
  }, [status, on]);

  // ── Accions del DM ────────────────────────────────────────────────────────────────────────
  const start = useCallback(async () => {
    setError(null);
    // Dins del clic: Chrome i Safari no deixen sonar el reproductor sense un gest.
    if (useLocal) await startLocal().then(l => l.activate()).catch(fail);
    setOn(true);
    if (!desired && currentUri.current == null) {
      // Res configurat: continua el que hi hagués a Spotify.
      await resumePlay(deviceId()).catch(fail);
    } else if (desired && currentUri.current === desired.ref.uri) {
      await resumePlay(deviceId()).catch(fail);
    }
  }, [useLocal, startLocal, fail, desired, deviceId]);

  const stop = useCallback(async () => {
    setOn(false);
    await fade(volRef.current, 0).catch(() => {});
    await apiPause(deviceId()).catch(() => {});
    await applyVolume(volRef.current).catch(() => {});
    setNow(n => n ? { ...n, playing: false } : n);
  }, [fade, applyVolume, deviceId]);

  const skip = useCallback(async () => {
    await apiNext(deviceId()).catch(fail);
    await sleep(500);
    setNow(nowPlayingOf(await playback().catch(() => null)));
  }, [deviceId, fail]);

  const triggerMoment = useCallback(async (m: Moment | null) => {
    if (m && !on) await start();
    setMoment(cur => cur?.id === m?.id ? null : m);
  }, [on, start]);

  return {
    config, setConfig, status, error, clearError: () => setError(null), connect, disconnect,
    hasClientId: () => !!clientId(), on, start, stop, skip, volume, setVolume, now, current, desired, busy,
    moment, triggerMoment, room, deviceChoice, chooseDevice, deviceList, refreshDevices, localOk,
  };
}

export type MusicApi = ReturnType<typeof useMusic>;

/** Fins on baixa la música mentre sona un efecte fort (fracció del volum). */
const DUCK_TO = 0.4;

async function fadeLocal(p: LocalPlayer, from: number, to: number) {
  for (let i = 1; i <= 6; i++) { await p.setVolume(from + (to - from) * (i / 6)); await sleep(70); }
}
