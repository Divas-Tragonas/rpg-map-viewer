/**
 * Paràmetres d'una pujada de gravació del tracker (`/api/tracker/rec`). Els noms passen a ser
 * carpetes i fitxers dins de `recordings/`, així que no poden començar per punt: `id=..` faria
 * escriure a l'arrel del projecte (p. ex. sobreescriure `next.config.ts`).
 */
const SAFE = /^[\w.-]{1,80}$/;
export type RecKind = 'video' | 'log' | 'file';

export function recParams(id: string, kind: string, name: string): { id: string; kind: RecKind; name: string } | null {
  const ok = (s: string) => SAFE.test(s) && !s.startsWith('.');
  if (!ok(id) || !ok(name) || !['video', 'log', 'file'].includes(kind)) return null;
  return { id, kind: kind as RecKind, name };
}
