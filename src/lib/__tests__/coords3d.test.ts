import { describe, it, expect } from 'vitest';
import {
  frameForGrid, mapToWorld, panDelta3D, worldToMap, modelScaleFor, cameraFromRect, clampPitch,
  PITCH_MIN, PITCH_MAX, DEFAULT_CAM3D, sizeFromRadius, rayHitsToken,
} from '../three/coords';
import { enemySize3d, playerSize3d } from '../three/size';
import { radiusFromFeet } from '@/constants';
import { findTemplate } from '@/lib/bestiary';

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

  it('escala del model: mida real de BG3, només la categoria de 5e la canvia (v6.50)', () => {
    // Sense mida de token (jugador) o amb la mateixa categoria: escala 1.
    expect(modelScaleFor('Medium')).toBe(1);
    expect(modelScaleFor('Medium', 1, 'M')).toBe(1);
    expect(modelScaleFor('Small', 1, 'Medium')).toBe(1);   // petita i mitjana: una casella
    expect(modelScaleFor('Large', 1, 'L')).toBe(1);
    // Drac Huge com a drac jove (Large): 2/3.
    expect(modelScaleFor('Huge', 1, 'L')).toBeCloseTo(2 / 3);
    // Engrandit pel DM (Large) un model Medium: el doble. Escala del catàleg / del token multiplica.
    expect(modelScaleFor('Medium', 1, 'Large')).toBe(2);
    expect(modelScaleFor('Medium', 1.1)).toBeCloseTo(1.1);
    // Mida desconeguda: com si no n'hi hagués.
    expect(modelScaleFor('Medium', 1, 'X')).toBe(1);
  });

  it('el radi del token en px ja no canvia l\'escala (jugador 22 vs bandit 35)', () => {
    expect(modelScaleFor('Medium', 1, enemySize3d({ templateId: 'bandit' }))).toBe(modelScaleFor('Medium', 1, playerSize3d(undefined, 70)));
    expect(enemySize3d({ templateId: 'goblin' })).toBe('S');
    expect(enemySize3d({ templateId: 'troll' })).toBe('L');
    expect(enemySize3d({ templateId: 'no_existeix' })).toBeNull();
  });

  it('la mida automàtica de la graella no canvia la mida de 5e d\'un enemic; la del DM, sí', () => {
    // La mida automàtica posa el radi de `sm` (que no és la mida de 5e): es queda la del bloc.
    const auto = (id: string, gs: number) => Math.round(gs * findTemplate(id)!.sm / 2);
    for (const [id, sz] of [['bear', 'L'], ['goblin', 'S'], ['troll', 'L'], ['bandit', 'M'], ['dragon', 'L']] as const) {
      for (const gs of [50, 70, 100]) expect(enemySize3d({ templateId: id }, auto(id, gs), gs)).toBe(sz);
    }
    // El DM el posa a 15 peus (Huge) al menú del token.
    expect(enemySize3d({ templateId: 'bear' }, radiusFromFeet(15, 70), 70)).toBe('Huge');
  });

  it('mida d\'un token canviat pel DM (peus → categoria)', () => {
    expect(sizeFromRadius(radiusFromFeet(5, 70), 70)).toBe('Medium');
    expect(sizeFromRadius(radiusFromFeet(10, 70), 70)).toBe('Large');
    expect(sizeFromRadius(radiusFromFeet(15, 120), 120)).toBe('Huge');
    expect(sizeFromRadius(radiusFromFeet(2.5, 50), 50)).toBe('Tiny');
    expect(playerSize3d(Math.round(70 * 0.45), 70)).toBe('Medium');   // mida automàtica de la graella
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

  describe('clic sobre un token (rayHitsToken)', () => {
    // càmera a 10 m, inclinada 45°, mirant el punt (0, 0, 0) des de z = +7
    const cam: [number, number, number] = [0, 7.07, 7.07];
    const toward = (x: number, y: number, z: number): [number, number, number] => {
      const v = [x - cam[0], y - cam[1], z - cam[2]]; const l = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const tok = { x: 0, z: 0 }, h = 1.95, r = 0.47; // humà a la mida real, token de 22 px

    it('toca el cos (peus, cintura, cap) i dona la distància', () => {
      for (const y of [0.05, 1, 1.9]) expect(rayHitsToken(cam, toward(0, y, 0), tok, h, r)).not.toBeNull();
      const d = rayHitsToken(cam, toward(0, 1, 0), tok, h, r)!;
      expect(d).toBeGreaterThan(8); expect(d).toBeLessThan(10.5);
    });

    it('el terra a 1 m del token (al costat o al davant) ja no és el token', () => {
      // amb l'esfera d'abans (radi ~1 m a 0,9 m d'alçada) aquests punts eren el token
      expect(rayHitsToken(cam, toward(1, 0, 0), tok, h, r)).toBeNull();
      expect(rayHitsToken(cam, toward(-0.8, 0, 0.3), tok, h, r)).toBeNull();
      expect(rayHitsToken(cam, toward(0, 0, 1), tok, h, r)).toBeNull();
    });

    it('darrere, només el que el cos tapa de debò', () => {
      expect(rayHitsToken(cam, toward(0, 0, -1), tok, h, r)).not.toBeNull(); // el raig hi passa a 0,9 m d'alçada
      expect(rayHitsToken(cam, toward(0, 0, -5), tok, h, r)).toBeNull(); // passa per sobre del cap
    });

    it('per sobre del cap, no', () => {
      expect(rayHitsToken(cam, toward(0, 2.6, 0), tok, h, r)).toBeNull();
    });

    it('raig vertical (vista zenital): dins del radi sí, fora no', () => {
      expect(rayHitsToken([0.3, 20, 0], [0, -1, 0], tok, h, r)).not.toBeNull();
      expect(rayHitsToken([0.6, 20, 0], [0, -1, 0], tok, h, r)).toBeNull();
    });
  });
});
