/**
 * Lògica pura de l'escenari 3D obert (`scene3d` del STATE), sense three: es pot provar a Vitest.
 */

/** Alçada del tall de sostre si l'escenari no en porta cap (m sobre el terra). */
export const DEFAULT_CUT_M = 2.6;

/** Tall de sostre que toca segons l'escenari obert: el seu, el per defecte, o cap (null). */
export function cutOf(sc: { tallSostre?: number; sostre?: boolean } | null | undefined): number | null {
  if (!sc || sc.sostre === false) return null;
  return sc.tallSostre && sc.tallSostre > 0 ? sc.tallSostre : DEFAULT_CUT_M;
}
