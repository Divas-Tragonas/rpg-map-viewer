'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { getServerSfxSettings, getSfxSettings, installUnlock, preloadSfx, subscribeSfx, type SfxSettings } from '@/lib/audio/sfx';

/** La configuració dels efectes de so (es torna a pintar quan canvia). */
export function useSfxSettings(): SfxSettings {
  return useSyncExternalStore(subscribeSfx, getSfxSettings, getServerSfxSettings);
}

/**
 * Prepara els efectes de so a la vista del DM: desbloqueja l'àudio al primer gest i, un cop
 * desbloquejat, baixa els sons del tauler i els automàtics perquè el primer no arribi tard.
 */
export function useSfxSetup() {
  useEffect(() => {
    const off = installUnlock();
    const warm = () => {
      window.removeEventListener('pointerdown', warm, true);
      window.removeEventListener('keydown', warm, true);
      const s = getSfxSettings();
      preloadSfx([...s.board, 'cop', 'fallada', 'derrotat', 'caure', 'magia', 'foc', 'explosio', 'tro', 'cura', 'porta-obrir', 'porta-tancar', 'rugit', 'gong', 'torn']);
    };
    window.addEventListener('pointerdown', warm, true);
    window.addEventListener('keydown', warm, true);
    return () => { off(); window.removeEventListener('pointerdown', warm, true); window.removeEventListener('keydown', warm, true); };
  }, []);
}
