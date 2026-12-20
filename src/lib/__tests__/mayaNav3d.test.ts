import { describe, expect, it } from 'vitest';
import { dollyFactor, dollyView, frameView, ZOOM_MAX, type ViewBox } from '@/lib/three/coords';

const b: ViewBox = { W: 1000, H: 800, mw: 2000, mh: 1600 };
const base = 0.5;
const screenOf = (v: { zoom: number; pan: { x: number; y: number } }, p: { x: number; y: number }) => {
  const sc = base * v.zoom;
  return { x: (b.W - b.mw * sc) / 2 + v.pan.x + p.x * sc, y: (b.H - b.mh * sc) / 2 + v.pan.y + p.y * sc };
};

describe('navegació Maya', () => {
  it('dolly: el punt d\'ancoratge no es mou', () => {
    const v0 = { zoom: 2, pan: { x: 30, y: -40 } };
    const a = { x: 500, y: 400 };
    const v1 = dollyView(v0, 1.7, a, b);
    expect(v1.zoom).toBeCloseTo(3.4);
    // el punt de mapa que era sota l'ancoratge hi continua
    const sc0 = base * v0.zoom;
    const p = { x: (a.x - ((b.W - b.mw * sc0) / 2 + v0.pan.x)) / sc0, y: (a.y - ((b.H - b.mh * sc0) / 2 + v0.pan.y)) / sc0 };
    const s = screenOf(v1, p);
    expect(s.x).toBeCloseTo(a.x); expect(s.y).toBeCloseTo(a.y);
  });
  it('dolly limitat', () => {
    expect(dollyView({ zoom: 9, pan: { x: 0, y: 0 } }, 5, { x: 0, y: 0 }, b).zoom).toBe(ZOOM_MAX);
  });
  it('arrossegar a la dreta o avall apropa', () => {
    expect(dollyFactor(100, 0)).toBeGreaterThan(1);
    expect(dollyFactor(0, 100)).toBeGreaterThan(1);
    expect(dollyFactor(-100, 0)).toBeLessThan(1);
  });
  it('enquadrar: la caixa queda centrada i hi cap', () => {
    const box = { x0: 800, y0: 600, x1: 1000, y1: 700 };
    const v = frameView(box, 50, b);
    const c = screenOf(v, { x: 900, y: 650 });
    expect(c.x).toBeCloseTo(500); expect(c.y).toBeCloseTo(400);
    const a = screenOf(v, { x: 750, y: 550 }), z = screenOf(v, { x: 1050, y: 750 });
    expect(a.x).toBeGreaterThanOrEqual(-1e-6); expect(z.x).toBeLessThanOrEqual(1000 + 1e-6);
    expect(a.y).toBeGreaterThanOrEqual(-1e-6); expect(z.y).toBeLessThanOrEqual(800 + 1e-6);
  });
});
