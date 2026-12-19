import { describe, it, expect } from 'vitest';
import {
  frameForGrid, mapToWorld, panDelta3D, worldToMap, modelScaleFor, cameraFromRect, clampPitch,
  PITCH_MIN, PITCH_MAX, DEFAULT_CAM3D,
} from '../three/coords';

describe('coords 3D', () => {
  it('una casella fa 1,5 m', () => {
    const f = frameForGrid(70);
    const w = mapToWorld(f, { x: 70, y: 140 });
    expect(w.x).toBeCloseTo(1.5);
    expect(w.z).toBeCloseTo(3);
  });

  it('anada i tornada mapa ↔ món', () => {
    const f = frameForGrid(64, { x: 10, y: -20 });
    for (const p of [{ x: 0, y: 0 }, { x: 123.4, y: 987.6 }, { x: -50, y: 7 }]) {
      const back = worldToMap(f, mapToWorld(f, p));
      expect(back.x).toBeCloseTo(p.x);
      expect(back.y).toBeCloseTo(p.y);
    }
  });

  it('mida de casella invàlida cau a 70', () => {
    expect(frameForGrid(0).pxPerMetre).toBeCloseTo(70 / 1.5);
  });

  it('escala del model segons el token', () => {
    // Token normal (R 22, casella 50): ~1 casella → escala ~1 per a Medium.
    expect(modelScaleFor(22.5, 50, 'Medium')).toBeCloseTo(1, 1);
    // El mateix token amb un model Large: la meitat.
    expect(modelScaleFor(22.5, 50, 'Large')).toBeCloseTo(0.5, 1);
    // Límits.
    expect(modelScaleFor(1, 50, 'Medium')).toBe(0.25);
    expect(modelScaleFor(9999, 50, 'Medium')).toBe(6);
    // escala del catàleg multiplica.
    expect(modelScaleFor(22.5, 50, 'Medium', 2)).toBeCloseTo(2, 1);
  });

  it('pitch limitat', () => {
    expect(clampPitch(0)).toBe(PITCH_MIN);
    expect(clampPitch(2)).toBe(PITCH_MAX);
  });

  it('la càmera mira al centre del rectangle i és darrere segons el yaw', () => {
    const f = frameForGrid(70);
    const r = cameraFromRect(f, { cx: 700, cy: 350, w: 1400, h: 700 }, 2, DEFAULT_CAM3D);
    expect(r.target[0]).toBeCloseTo(15);
    expect(r.target[2]).toBeCloseTo(7.5);
    expect(r.position[1]).toBeGreaterThan(0);
    // yaw 0: la càmera queda al sud (z major) del punt mirat: el nord del mapa a dalt.
    expect(r.position[2]).toBeGreaterThan(r.target[2]);
    // Rectangle el doble d'ample → el doble de lluny.
    const r2 = cameraFromRect(f, { cx: 700, cy: 350, w: 2800, h: 1400 }, 2, DEFAULT_CAM3D);
    expect(r2.distance / r.distance).toBeCloseTo(2);
  });

  it('arrossegar en 3D: sense gir és el pan de sempre (vertical escurçat), girat 90° es gira', () => {
    const top = { yaw: 0, pitch: Math.PI / 2 - 0.01 };
    const a = panDelta3D(10, 0, top);
    expect(a.x).toBeCloseTo(10); expect(a.y).toBeCloseTo(0);
    const b = panDelta3D(10, 0, { yaw: Math.PI / 2, pitch: Math.PI / 2 - 0.01 });
    expect(b.x).toBeCloseTo(0); expect(b.y).toBeCloseTo(-10);
    const c = panDelta3D(0, 10, { yaw: 0, pitch: Math.PI / 6 });
    expect(c.y).toBeCloseTo(20);
  });
});
