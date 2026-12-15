/**
 * Forats entre parets que tanquen sala (v5.71). Una sala només surt d'un circuit de parets
 * TANCAT (`detectRooms`): una cova o una sala amb una arcada sense porta no en donava cap, i
 * sense sala no hi ha foscor. Aquí es busquen els extrems de paret «penjants» (que no toquen
 * cap altra paret) i, si dos queden a prop (fins a `GAP_CELLS` caselles), s'uneixen amb un
 * **tancament**: un tram que només compta per detectar la sala. No és una paret: la llum i el
 * moviment hi passen, no es desa i no es pot editar. El DM el veu amb punts (eina Parets).
 */
import type { Point, Wall } from '@/types';
import { segmentsIntersect } from '@/lib/geometry';

/** Forat més ample que tanca sala, en caselles (una arcada de 10 peus). */
export const GAP_CELLS = 2;
/** Mateixa tolerància que la detecció de sales per dir que dos punts són el mateix. */
const TOL = 7;

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Tancaments dels forats entre parets (veure la capçalera). Buit sense graella. `skip` és la
 * punta de la cadena que el DM està dibuixant: encara no s'ha acabat i no ha de tancar res
 * (si no, la sala es tancaria sola en acostar-se al primer punt).
 */
export function gapClosures(walls: Wall[], gridSize: number, skip?: Point | null): Wall[] {
  if (!(gridSize > 0) || walls.length < 2) return [];
  const maxGap = GAP_CELLS * gridSize + TOL;
  // Extrems penjants: cap altra paret hi té un extrem a sobre ni hi passa per sobre (unió en T).
  const ends: { p: Point; wall: number }[] = [];
  walls.forEach((w, i) => {
    for (const p of [w.a, w.b]) {
      let free = true;
      for (let j = 0; j < walls.length && free; j++) {
        if (j !== i && distToSeg(p, walls[j].a, walls[j].b) <= TOL) free = false;
      }
      if (free && skip && Math.hypot(p.x - skip.x, p.y - skip.y) <= TOL) free = false;
      if (free) ends.push({ p, wall: i });
    }
  });
  // Cada extrem amb el seu veí més proper (d'una altra paret i a menys de `maxGap`).
  const nearest = ends.map((e, i) => {
    let best = -1, bd = maxGap;
    ends.forEach((o, j) => {
      if (j === i || o.wall === e.wall) return;
      const d = Math.hypot(o.p.x - e.p.x, o.p.y - e.p.y);
      if (d > TOL && d <= bd) { bd = d; best = j; }
    });
    return best;
  });
  // Només les parelles que es trien l'una a l'altra, i si el tancament no travessa cap paret.
  const out: Wall[] = [];
  nearest.forEach((j, i) => {
    if (j < 0 || j < i || nearest[j] !== i) return;
    const a = ends[i].p, b = ends[j].p;
    const crosses = walls.some(w => segmentsIntersect(a, b, w.a, w.b));
    if (!crosses) out.push({ a, b });
  });
  return out;
}
