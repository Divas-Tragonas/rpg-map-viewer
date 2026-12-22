import { describe, expect, it } from 'vitest';
import { createCloth, stepCloth, renderCloth, clothBlend, resetCloth, CLOTH_HZ, type ClothData } from '../three/cloth.mjs';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const translate = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

/**
 * Tira de roba: 3 files de 2 partícules (y = 1, 0.9, 0.8); la de dalt enganxada (R = 0), les altres lliures.
 * Un os (repòs = identitat). La malla visible: un vèrtex a cada partícula + un al mig de cada quadre.
 */
function strip(): ClothData {
  const rest = [0, 1, 0, 0.1, 1, 0, 0, 0.9, 0, 0.1, 0.9, 0, 0, 0.8, 0, 0.1, 0.8, 0];
  const R = [0, 0, 1, 1, 1, 1];
  const tris = [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5];
  const L = (a: number, b: number) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const E = [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3], [2, 4], [3, 4], [3, 5], [4, 5]];
  const j = Array(6 * 4).fill(0), w = Array.from({ length: 24 }, (_, k) => (k % 4 === 0 ? 1 : 0));
  // malla visible: els 6 punts de partícula (amb el seu triangle) + 1 vèrtex enganxat a dalt
  const rv = [...rest, 0.05, 1.05, 0];
  const rtri = [0, 0, 1, 1, 2, 3, 0];
  const bary = [[1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 0, 1], [0, 1, 0], [0, 0, 1], [0.5, 0, 0.5]];
  return {
    versio: 1, model: 'prova', hi: 'x',
    bones: [{ name: 'B', restInv: I }],
    capsules: [],
    peces: [{
      malla: 'm', proxy: 'p', n: 7,
      params: { animSpring: 20, animDamping: 0, stretch: 1.2, compression: 0.8, linear: 1, bending: 1, damping: 0.02, inertia: 0.5, tetherScale: 1, tetherStiffness: 1, solverHz: 30, friction: 0.1, drag: 0.4 },
      particles: { rest, R, j, w },
      tris, edges: E.flatMap(([a, b]) => [a, b, L(a, b)]), bend: [],
      tethers: [-1, 0, -1, 0, 0, 0.1, 1, 0.1, 0, 0.2, 1, 0.2],
      render: {
        rest: rv, j: Array(28).fill(0), w: Array.from({ length: 28 }, (_, k) => (k % 4 === 0 ? 1 : 0)),
        R: [0, 0, 1, 1, 1, 1, 0], tri: rtri,
        b: bary.flatMap((b, i) => [...b, i === 6 ? 0.05 : 0]),
      },
    }],
  };
}

describe('cloth.mjs (roba simulada v6.78)', () => {
  it('en repòs, les partícules enganxades són on diu la pell i la roba reconstrueix la malla visible', () => {
    const d = strip(), p = d.peces[0], st = createCloth(d, p);
    resetCloth(st, I, 1);
    expect(Array.from(st.x.slice(0, 6))).toEqual([0, 1, 0, 0.1, 1, 0]);
    // la gravetat no la deixa caure més enllà dels límits d'estirament
    for (let i = 2; i < 6; i++) expect(st.x[i * 3 + 1]).toBeGreaterThan(p.particles.rest[i * 3 + 1] - 0.2 * 1.2 - 1e-6);
    const out = new Float64Array(p.n * 3), a = clothBlend(d, p);
    // a la posa de repòs sense moure res: penjat(x) ≈ repòs (la roba només cau una mica)
    st.x.set(st.s);
    renderCloth(st, out);
    for (let i = 0; i < p.n; i++) for (let k = 0; k < 3; k++) expect(p.render.rest[i * 3 + k] * a[i] + out[i * 3 + k]).toBeCloseTo(p.render.rest[i * 3 + k], 5);
  });

  it('cap aresta s’estira més de StretchLimit encara que l’animació l’estiri', () => {
    const d = strip(), p = d.peces[0], st = createCloth(d, p);
    resetCloth(st, I, 1);
    // l'os baixa de cop 0,3 m (menys que el llindar de teletransport): les lliures queden enrere i les estira
    for (let f = 0; f < 30; f++) stepCloth(st, translate(0, -0.3 * Math.min(1, f / 10), 0), 1 / CLOTH_HZ, { teleport: 1 });
    const E = p.edges as number[];
    for (let e = 0; e < E.length; e += 3) {
      const a = E[e], b = E[e + 1];
      const len = Math.hypot(st.x[a * 3] - st.x[b * 3], st.x[a * 3 + 1] - st.x[b * 3 + 1], st.x[a * 3 + 2] - st.x[b * 3 + 2]);
      expect(len / E[e + 2]).toBeLessThanOrEqual(1.2 + 0.02);
    }
    // les enganxades segueixen l'os
    expect(st.x[1]).toBeCloseTo(0.7, 5);
  });

  it('teletransport: un salt gran torna a la posa en lloc d’arrossegar la roba', () => {
    const d = strip(), p = d.peces[0], st = createCloth(d, p);
    stepCloth(st, I, 0);
    expect(st.resets).toBe(1);
    stepCloth(st, translate(5, 0, 0), 1 / CLOTH_HZ);
    expect(st.resets).toBe(2);
    for (let i = 0; i < 6; i++) expect(st.x[i * 3]).toBeGreaterThan(4.9);
  });

  it('pas fix: 1/30 s són 2 passos; un fotograma llarg en fa com a molt 4', () => {
    const d = strip(), p = d.peces[0], st = createCloth(d, p);
    stepCloth(st, I, 0);
    expect(stepCloth(st, I, 1 / 30 + 1e-6)).toBe(2);
    expect(stepCloth(st, I, 1)).toBe(4);
  });

  it('les càpsules empenyen la roba fora de la cama', () => {
    const d = strip(); const p = d.peces[0];
    d.bones = [{ name: 'B', restInv: I }, { name: 'C', restInv: I }];
    // càpsula vertical just sota la tira (de y 0,95 a 0,75), radi 0,08, a x = 0
    d.capsules = [{ a: 1, b: 2, r: 0.08 }];
    d.bones.push({ name: 'D', restInv: I });
    const st = createCloth(d, p);
    const bw = [...I, ...translate(0, 0.95, 0), ...translate(0, 0.75, 0)];
    resetCloth(st, bw, 1);
    for (let f = 0; f < 20; f++) stepCloth(st, bw, 1 / CLOTH_HZ);
    for (const i of [2, 4]) expect(Math.hypot(st.x[i * 3], st.x[i * 3 + 2])).toBeGreaterThanOrEqual(0.08 - 1e-3);
  });
});
