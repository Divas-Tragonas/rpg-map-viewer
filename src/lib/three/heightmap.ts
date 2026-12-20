/**
 * Mode 3D: mapa d'alçades d'un escenari (pur, sense three.js; ho fan servir l'escena i els tests).
 *
 * Format (el fa `tools/divas3d/maps/import_map.py`): PNG RGBA vist des de dalt, amb el mateix
 * origen que la imatge cenital (cantonada de dalt a l'esquerra = món x = 0, z = 0) i que cobreix
 * `limits` [x0, z0, x1, z1] en metres. Alçada de 16 bits = R·256 + G, de 0 a `alcadaMax` m.
 * A = 0 vol dir «aquí no hi ha terra» (dins d'una paret, fora del mapa).
 */
export interface HeightMap {
  w: number; h: number;
  /** Alçada (m) per mostra; NaN on no hi ha terra. Files de dalt a baix. */
  v: Float32Array;
  x0: number; z0: number; x1: number; z1: number;
}

/** Píxels RGBA (com els d'un `ImageData`) → mapa d'alçades. */
export function decodeHeightmap(
  rgba: ArrayLike<number>, w: number, h: number, alcadaMax: number,
  limits: readonly [number, number, number, number],
): HeightMap {
  const v = new Float32Array(w * h);
  const k = alcadaMax / 65535;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    v[i] = rgba[o + 3] < 128 ? NaN : (rgba[o] * 256 + rgba[o + 1]) * k;
  }
  return { w, h, v, x0: limits[0], z0: limits[1], x1: limits[2], z1: limits[3] };
}

/**
 * Alçada del terra a (x, z) del món: bilineal entre les mostres que tenen terra. Fora del mapa,
 * o envoltat de mostres sense terra (dins d'una paret), torna `fallback`.
 */
export function heightAt(hm: HeightMap | null, x: number, z: number, fallback = 0): number {
  if (!hm || hm.w < 1 || hm.h < 1) return fallback;
  // Les mostres són als centres de les cel·les.
  const fx = ((x - hm.x0) / (hm.x1 - hm.x0)) * hm.w - 0.5;
  const fz = ((z - hm.z0) / (hm.z1 - hm.z0)) * hm.h - 0.5;
  if (!(fx > -1 && fz > -1 && fx < hm.w && fz < hm.h)) return fallback;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  let sum = 0, wsum = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dx = 0; dx <= 1; dx++) {
      const cx = Math.min(hm.w - 1, Math.max(0, ix + dx)), cz = Math.min(hm.h - 1, Math.max(0, iz + dz));
      const s = hm.v[cz * hm.w + cx];
      if (Number.isNaN(s)) continue;
      const wgt = (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz);
      sum += s * wgt; wsum += wgt;
    }
  }
  return wsum > 1e-6 ? sum / wsum : fallback;
}
