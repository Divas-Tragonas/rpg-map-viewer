import { describe, expect, it } from 'vitest';
import { decodeHeightmap, heightAt } from '@/lib/three/heightmap';

/** Mapa de w×h mostres a partir d'alçades (m); null = sense terra. */
function make(rows: (number | null)[][], max = 2, limits: [number, number, number, number] = [0, 0, 4, 2]) {
  const h = rows.length, w = rows[0].length;
  const px: number[] = [];
  for (const r of rows) for (const v of r) {
    if (v === null) { px.push(0, 0, 0, 0); continue; }
    const q = Math.round((v / max) * 65535);
    px.push(q >> 8, q & 255, 0, 255);
  }
  return decodeHeightmap(px, w, h, max, limits);
}

describe('mapa d\'alçades (3D)', () => {
  it('descodifica 16 bits (R alt, G baix) i el canal A com a «sense terra»', () => {
    const hm = make([[0, 0.45, null, 2]]);
    expect(hm.v[0]).toBe(0);
    expect(hm.v[1]).toBeCloseTo(0.45, 4);
    expect(Number.isNaN(hm.v[2])).toBe(true);
    expect(hm.v[3]).toBeCloseTo(2, 4);
  });

  it('al centre d\'una mostra torna la seva alçada', () => {
    // 4×2 mostres sobre 4×2 m: cada mostra és 1 m; el centre de (1, 0) és x = 1,5, z = 0,5.
    const hm = make([[0, 1, 1, 0], [0, 1, 1, 0]]);
    expect(heightAt(hm, 1.5, 0.5)).toBeCloseTo(1, 4);
    expect(heightAt(hm, 0.5, 1.5)).toBeCloseTo(0, 4);
  });

  it('interpola entre mostres (graó suau a la vora d\'una tarima)', () => {
    const hm = make([[0, 1, 1, 0], [0, 1, 1, 0]]);
    expect(heightAt(hm, 1.0, 0.5)).toBeCloseTo(0.5, 4);
  });

  it('les mostres sense terra no compten (no s\'enfonsa a la vora d\'una paret)', () => {
    const hm = make([[0.4, null, 0, 0], [0.4, null, 0, 0]]);
    expect(heightAt(hm, 1.0, 0.5)).toBeCloseTo(0.4, 4);
  });

  it('fora del mapa o dins d\'una paret torna el valor per defecte', () => {
    const hm = make([[null, null], [null, null]], 2, [0, 0, 2, 2]);
    expect(heightAt(hm, 1, 1, 7)).toBe(7);
    expect(heightAt(make([[1]], 2, [0, 0, 1, 1]), -5, 0.5, 3)).toBe(3);
    expect(heightAt(null, 1, 1)).toBe(0);
  });

  it('respecta els límits que no comencen a zero', () => {
    const hm = make([[0, 2]], 2, [10, 20, 12, 21]);
    expect(heightAt(hm, 11.5, 20.5)).toBeCloseTo(2, 4);
  });
});
