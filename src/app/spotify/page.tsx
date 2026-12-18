'use client';
import { useEffect, useState } from 'react';
import { finishLogin } from '@/lib/spotify/auth';
import { C, FS } from '@/constants';

/**
 * Tornada de Spotify després de connectar-se (v6.30, `lib/spotify/auth.ts`): canvia el codi per
 * les claus i torna al visor. Aquesta adreça ha de ser a les «Redirect URIs» de l'app de Spotify.
 */
export default function SpotifyCallback() {
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    finishLogin(new URLSearchParams(window.location.search))
      .then(back => window.location.replace(back))
      .catch(e => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', background: C.bg, color: C.text, fontSize: FS.md, padding: 24, textAlign: 'center' }}>
      {err ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
          <strong style={{ color: C.enemy }}>No s&apos;ha pogut connectar amb Spotify</strong>
          <span style={{ color: C.dim }}>{err}</span>
          <a href="./" style={{ color: C.accent }}>Tornar al visor</a>
        </div>
      ) : <span style={{ color: C.dim }}>Connectant amb Spotify…</span>}
    </main>
  );
}
