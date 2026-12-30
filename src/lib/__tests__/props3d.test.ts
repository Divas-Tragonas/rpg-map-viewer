import { describe, expect, it } from 'vitest';
import { artOf, foldRow, meshGrid, propModel, rgb } from '@/lib/three/propShapes';
import { MAX_MOVE, placeProps, type PlaceIn } from '@/lib/three/propPlace';
import { coverOf, reliefMap, COVER_ON } from '@/lib/three/relief';
import { propOf } from '@/lib/tilemap/props';
import { PACK_PIECES } from '@/lib/tilemap/packs';
import { tileLiveOf } from '@/lib/tilemap/render';
import { emptyTileMap } from '@/lib/tilemap/model';

/** Dibuix de prova: dalt clar i davant fosc, com una caixa. */
const boxArt = (w: number, h: number, cut: number) => artOf(w, h, Uint32Array.from({ length: w * h }, (_, i) => (Math.floor(i / w) < cut ? rgb(180, 140, 80) : rgb(90, 60, 30))));
const item = (x: number, z: number, o: Partial<PlaceIn> = {}): PlaceIn => ({ x, z, q: 0, art: { x0: -0.35, y0: -0.4, x1: 0.35, y1: 0.4 }, bw: 0.7, bd: 0.7, h: 0.5, ...o });
const none = () => false;

describe('objectes amb volum: quina forma té cada peça', () => {
  it('la peça decideix, no el mapa; el terreny es queda pla', () => {
    expect(propOf('crate')?.s).toBe('crate');
    expect(propOf('p:ox_throne_red')?.s).toBe('throne');
    expect(propOf('torch')).toBeNull();
    expect(propOf('p:gh_ws_016')).toBeNull();
    expect(propOf('p:cave128_magic_circle_light_shadow_128')).toBeNull();
    expect(propOf('no-existeix')).toBeNull();
  });
  it('totes les peces amb forma es poden fer, també amb un dibuix petit o estrany', () => {
    const shapes = new Map(PACK_PIECES.map(p => propOf(`p:${p.id}`)).filter(s => !!s).map(s => [JSON.stringify(s), s]));
    expect(shapes.size).toBeGreaterThan(25);
    for (const s of shapes.values()) for (const [w, h] of [[5, 6], [34, 39], [90, 100]]) {
      const m = propModel(s, boxArt(w, h, h >> 1));
      expect(m.grid.v.some(Boolean), `${s.s} ${w}×${h}`).toBe(true);
      expect(m.base[0]).toBeGreaterThan(0);
    }
  });
});

describe('objectes amb volum: del dibuix als cubets', () => {
  it('troba on s’acaba la tapa', () => { expect(foldRow(boxArt(34, 39, 21))).toBe(21); });
  it('només surten les cares de fora, i juntes si són del mateix color', () => {
    const G = propModel({ s: 'slab', n: 4 }, artOf(6, 5, new Uint32Array(30).fill(rgb(9, 9, 9)))).grid;
    expect(meshGrid(G).quads).toBe(5);   // la de sota no es veu mai
  });
});

describe('objectes amb volum: on van', () => {
  it('surten de la paret i no es trepitgen', () => {
    const at = placeProps([item(2.5, 1.2), item(2.7, 1.5), item(3.1, 1.3)], (_, r) => r === 0);
    for (const p of at) expect(p.z - 0.35).toBeGreaterThan(0.94);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.max(Math.abs(at[i].x - at[j].x), Math.abs(at[i].z - at[j].z))).toBeGreaterThan(0.65);
  });
  it('no marxen lluny encara que no hi càpiguen', () => {
    const at = placeProps(Array.from({ length: 12 }, () => item(1.5, 1.5)), (c, r) => c !== 1 || r !== 1);
    for (const p of at) expect(Math.hypot(p.x - 1.5, p.z - 1.55)).toBeLessThanOrEqual(MAX_MOVE + 0.01);
  });
  it('una copa pintada damunt d’una taula hi queda a sobre', () => {
    const table = item(3, 3, { art: { x0: -1.4, y0: -0.4, x1: 1.4, y1: 0.4 }, bw: 2.8, bd: 0.8, h: 0.4, top: 0.6 });
    const cup = item(3.2, 2.9, { art: { x0: -0.1, y0: -0.1, x1: 0.1, y1: 0.1 }, bw: 0.2, bd: 0.2, h: 0.3 });
    const [, c] = placeProps([table, cup], none);
    expect(c.on).toBe(0); expect(c.y).toBe(0.4); expect(c.x).toBeCloseTo(3.2);
  });
  it('girats, la planta també gira', () => {
    const [a] = placeProps([item(5, 5, { q: 1, bd: 0.2 })], none);
    expect(a.x).toBeCloseTo(5 - 0.3); expect(a.z).toBeCloseTo(5);
  });
  it('molts objectes, sense encallar-se', () => {
    const t = performance.now();
    placeProps(Array.from({ length: 300 }, (_, i) => item(1 + (i % 20) * 0.9, 1 + Math.floor(i / 20) * 0.9)), none);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('objectes amb volum: dades del mapa', () => {
  it('viatgen els que s’aixequen i les caselles que cal repintar', () => {
    const m = emptyTileMap(4, 4);
    m.ground.fill(3);
    expect(tileLiveOf(m).relief?.props).toBeUndefined();
    m.objects.push({ c: 1, r: 1, k: 'crate' }, { c: 2, r: 2, k: 'torch' }, { c: 1, r: 1, k: 't:641' });
    const p = tileLiveOf(m).relief!.props!;
    expect(p.objs.map(o => [o.k, o.up])).toEqual([['crate', 1], ['t:641', undefined]]);
    expect(p.cells.map(c => [c.c, c.r])).toEqual([[1, 1]]);
  });
});

describe('objectes amb volum: quan tapen algú', () => {
  const m = reliefMap({ anims: [], doors: [], solid: { cols: 9, rows: 9, cells: '0'.repeat(81) }, relief: { cells: [], doors: [] } })!;
  const box = { x: 4.5, z: 5.2, hw: 0.4, hd: 0.2, y0: 0, y1: 0.9 }, cam = { x: 4.5, y: 5, z: 14 };
  it('un moble alt al davant, sí; al darrere o al costat, no', () => {
    expect(coverOf(m, none, { x: 4.5, z: 4.6 }, 1.2, cam, [box])).toBeGreaterThanOrEqual(COVER_ON);
    expect(coverOf(m, none, { x: 4.5, z: 6 }, 1.2, cam, [box])).toBe(0);
    expect(coverOf(m, none, { x: 6, z: 4.6 }, 1.2, cam, [box])).toBe(0);
  });
});
