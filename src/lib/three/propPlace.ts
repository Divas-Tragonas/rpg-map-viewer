/**
 * On va cada objecte amb volum del mode 3D (v7.26). Pur. Tot en caselles (x, z del mapa).
 *
 * El dibuix marca el peu de davant de la peça. El fons de debò sol ser més gran que el pintat (la perspectiva
 * l'aixafa), així que els objectes s'aparten sols de les parets i dels veïns. El que al dibuix és damunt d'una
 * taula, una caixa o un altar, s'hi queda a sobre.
 */
export interface PlaceIn {
  /** Centre de l'àncora, i l'art respecte d'aquest centre (sense girar). */
  x: number; z: number; q: number;
  art: { x0: number; y0: number; x1: number; y1: number };
  /** Planta, fons del model sencer i alçada. */
  bw: number; bd: number; h: number;
  /** Alçada (en l'art) de la cara de dalt, si s'hi poden posar coses. */
  top?: number;
  /** Peça ajaguda: es queda on és pintada i no empeny ningú. */
  low?: boolean;
}
export interface Placed { x: number; y: number; z: number; on: number }

const turn = (x: number, z: number, q: number): [number, number] => (q === 1 ? [-z, x] : q === 2 ? [-x, -z] : q === 3 ? [z, -x] : [x, z]);
/** Mou com a molt això un objecte (caselles): abans que marxi lluny del seu lloc, que es toquin. */
export const MAX_MOVE = 0.75;

export function placeProps(items: readonly PlaceIn[], wall: (c: number, r: number) => boolean): Placed[] {
  const P = items.map(o => {
    const cx = (o.art.x0 + o.art.x1) / 2, foot = o.art.y1, [dx, dz] = turn(cx, foot - o.bd / 2, o.q), odd = o.q % 2 === 1;
    return { x: o.x + dx, z: o.z + dz, y: 0, on: -1, hw: (odd ? o.bd : o.bw) / 2, hd: (odd ? o.bw : o.bd) / 2, x0: o.x + dx, z0: o.z + dz };
  });
  // Damunt d'una altra: el peu cau dins de la cara de dalt d'una peça anterior, més ampla.
  items.forEach((o, i) => {
    if (o.q || o.h > 1.2) return;
    const fx = o.x + (o.art.x0 + o.art.x1) / 2, fz = o.z + o.art.y1, w = o.art.x1 - o.art.x0;
    for (let j = i - 1; j >= 0; j--) {
      const t = items[j]; if (!t.top || t.q || t.low || P[j].on >= 0) continue;
      const l = t.x + t.art.x0, r = t.x + t.art.x1, a = t.z + t.art.y0, b = a + t.top;
      if (w > (r - l) * 0.75 || fx - w / 2 < l - 0.04 || fx + w / 2 > r + 0.04 || fz < a + 0.08 || fz > b + 0.1) continue;
      P[i].on = j; P[i].y = t.h;
      // De la cara aixafada del dibuix a la fondària de debò.
      const v = Math.min(1, Math.max(0, (fz - a) / t.top));
      P[i].x = fx - P[j].x0; P[i].z = Math.min(P[j].hd - P[i].hd, Math.max(P[i].hd - P[j].hd, (v * 2 - 1) * P[j].hd - P[i].hd));
      return;
    }
  });
  const E = 0.03;
  const hits = (p: typeof P[number], x: number, z: number) => {
    for (const fx of [-1, 0, 1]) for (const fz of [-1, 0, 1]) if (wall(Math.floor(x + fx * (p.hw - E)), Math.floor(z + fz * (p.hd - E)))) return true;
    return false;
  };
  const live = P.map((_, i) => i).filter(i => !items[i].low && P[i].on < 0);
  // Fora de les parets pel camí més curt.
  for (const i of live) {
    const p = P[i]; if (!hits(p, p.x, p.z)) continue;
    out: for (let d = 0.02; d <= MAX_MOVE; d += 0.02) for (const [ux, uz] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      if (!hits(p, p.x + ux * d, p.z + uz * d)) { p.x += ux * d; p.z += uz * d; break out; }
    }
  }
  const step = (i: number, dx: number, dz: number) => {
    const p = P[i], x = p.x + dx, z = p.z + dz;
    if (Math.hypot(x - p.x0, z - p.z0) > MAX_MOVE || (hits(p, x, z) && !hits(p, p.x, p.z))) return false;
    p.x = x; p.z = z; return true;
  };
  for (let it = 0; it < 200; it++) {
    let any = false;
    for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) {
      const i = live[a], j = live[b], p = P[i], q = P[j];
      const ox = p.hw + q.hw - Math.abs(p.x - q.x), oz = p.hd + q.hd - Math.abs(p.z - q.z);
      if (ox <= 0.01 || oz <= 0.01) continue;
      const push = (ax: 0 | 1, over: number) => {
        const s = (ax ? Math.sign(p.z - q.z) : Math.sign(p.x - q.x)) || 1, d = Math.min(0.02, over / 2 + 0.001) * s;
        const m = step(i, ax ? 0 : d, ax ? d : 0), n = step(j, ax ? 0 : -d, ax ? -d : 0);
        return m || n;
      };
      if (ox < oz ? push(0, ox) || push(1, oz) : push(1, oz) || push(0, ox)) any = true;
    }
    if (!any) break;
  }
  return P.map(p => (p.on < 0 ? { x: p.x, y: 0, z: p.z, on: -1 } : { x: P[p.on].x + p.x, y: p.y, z: P[p.on].z + p.z, on: p.on }));
}
