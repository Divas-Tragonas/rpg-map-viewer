import { describe, expect, it } from 'vitest';
import { COVER_ON, coverOf, doorVoxels, reliefMap } from '@/lib/three/relief';
import type { TileLive } from '@/lib/tilemap/render';

// 5 × 5: una fila de paret (r = 2) amb una porta al mig (c = 2).
const live: TileLive = {
  anims: [], doors: [], solid: { cols: 5, rows: 5, cells: '0'.repeat(25) },
  relief: { cells: [10, 1, 2, 11, 1, 2, 13, 1, 2, 14, 1, 2], doors: [{ id: 'td_12', i: 12, ax: 'h', tile: 3 }] },
};
const m = reliefMap(live)!;
const shut = () => true, open = () => false;
/** Càmera al sud, a 10 caselles, amb la inclinació donada. */
const cam = (x: number, z: number, deg: number) => ({ x, z: z + 10, y: 10 * Math.tan(deg * Math.PI / 180) });

describe('relleu del 3D: quan una paret tapa algú', () => {
  it('sense dades de relleu no hi ha parets', () => {
    expect(reliefMap({ anims: [], doors: [] })).toBeNull();
  });
  it('just darrere la paret i amb la càmera baixa, passa del llindar; des de dalt, no', () => {
    const p = { x: 1.5, z: 1.8 };
    expect(coverOf(m, shut, p, 1.2, cam(p.x, p.z, 22))).toBeGreaterThanOrEqual(COVER_ON);
    expect(coverOf(m, shut, p, 1.2, cam(p.x, p.z, 75))).toBeLessThan(COVER_ON);
  });
  it('lluny de la paret o al davant, no el tapa res', () => {
    expect(coverOf(m, shut, { x: 1.5, z: 0.2 }, 1.2, cam(1.5, 0.2, 45))).toBe(0);
    expect(coverOf(m, shut, { x: 1.5, z: 3.5 }, 1.2, cam(1.5, 3.5, 22))).toBe(0);
  });
  it('una porta tapa només si és tancada', () => {
    const p = { x: 2.5, z: 2 };
    expect(coverOf(m, shut, p, 1.2, cam(p.x, p.z, 25))).toBeGreaterThanOrEqual(COVER_ON);
    expect(coverOf(m, open, p, 1.2, cam(p.x, p.z, 25))).toBe(0);
  });
});

describe('porta de cubets', () => {
  it('surt una fulla per banda i el muntant; una reixa conserva els forats', () => {
    const px = new Uint8ClampedArray(48 * 48 * 4);
    for (let y = 4; y < 44; y++) for (let x = 3; x < 45; x++) {
      if (x === 10 && y === 20) continue;
      px.set([90, 60, 30, 255], (y * 48 + x) * 4);
    }
    const bars = doorVoxels(px, true), wood = doorVoxels(px, false);
    expect(bars.left.has('7,23,0')).toBe(false);
    expect(bars.left.has('8,23,0')).toBe(true);
    expect(wood.left.size).toBeGreaterThan(1000);
    expect(wood.right.size).toBeGreaterThan(1000);
    expect(wood.post.size).toBe(4 * 44 * 9);
  });
});
