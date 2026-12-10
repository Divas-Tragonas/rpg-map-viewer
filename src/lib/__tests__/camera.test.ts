import { describe, expect, it } from 'vitest';
import { camToView, viewRect } from '@/lib/camera';

describe('càmera compartida', () => {
  it('sense zoom ni pan, el DM veu el mapa sencer centrat', () => {
    expect(viewRect(1920, 1080, 1920, 1080, 1, { x: 0, y: 0 })).toEqual({ cx: 960, cy: 540, w: 1920, h: 1080 });
  });
  it('el rectangle del DM, traduït a una pantalla del mateix format, dona el mateix zoom i pan', () => {
    const cam = viewRect(1600, 900, 4000, 3000, 2.5, { x: -120, y: 80 });
    const v = camToView(cam, 1600, 900, 4000, 3000);
    expect(v.zoom).toBeCloseTo(2.5, 6);
    expect(v.pan.x).toBeCloseTo(-120, 6);
    expect(v.pan.y).toBeCloseTo(80, 6);
  });
  it('una pantalla d’un altre format no veu mai menys mapa que el DM', () => {
    const cam = viewRect(2560, 1440, 4000, 3000, 2, { x: 0, y: 0 });
    const v = camToView(cam, 1024, 768, 4000, 3000);
    const seen = viewRect(1024, 768, 4000, 3000, v.zoom, v.pan);
    expect(seen.w).toBeGreaterThanOrEqual(cam.w - 1e-6);
    expect(seen.h).toBeGreaterThanOrEqual(cam.h - 1e-6);
  });
});
