'use client';
/**
 * Pantalla compacta (mòbil): el DM en un telèfon, dret (≤ 760 px d'ample) o ajagut (≤ 500 px
 * d'alt). La barra superior passa a icones, el lateral és un calaix per sobre del mapa i els
 * menús ocupen l'amplada de la pantalla. Es llegeix amb `useSyncExternalStore` (al servidor,
 * `false`), així no hi ha error d'hidratació.
 */
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import { BP } from '@/constants';

export const COMPACT_QUERY = `(max-width: ${BP.phone}px), (max-height: ${BP.phoneLandscapeH}px)`;
/** Dit (mòbil, tauleta): no hi ha «hover» i el que es toca ha de fer ≥ `TOUCH.min`. */
export const COARSE_QUERY = '(pointer: coarse)';

/**
 * Aparell de mà (telèfon o tauleta): dit com a punter principal, sense «hover» i fins a 1440 px
 * d'ample (l'iPad Pro de 13" ajagut en fa 1376). La TV i el PC tenen ratolí (`pointer: fine`),
 * per petita que sigui la finestra: allà no hi entra mai. El sostre d'amplada és per a una TV
 * intel·ligent amb navegador propi que es declari `coarse`: amb ≥ 1440 px és una pantalla gran.
 */
export const HANDHELD_QUERY = '(pointer: coarse) and (hover: none) and (max-width: 1440px)';

const serverSnapshot = () => false;

/** Llegeix una media query amb `useSyncExternalStore` (al servidor, `false`). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((cb: () => void) => {
    const mq = window.matchMedia(query);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
  }, [query]);
  const snapshot = useCallback(() => window.matchMedia(query).matches, [query]);
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function useCompactLayout(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}

/** Es fa servir el dit (sense cursor): amagar finestretes de hover, mantenir premut = clic dret. */
export function useCoarsePointer(): boolean {
  return useMediaQuery(COARSE_QUERY);
}

/** El mateix valor per als components de dins d'una barra o d'un menú, sense passar-lo per props. */
export const CompactContext = createContext(false);
export const useCompact = () => useContext(CompactContext);
