/** Preparar una màgia abans que surti (warm.ts): què es compila, un sol cop, i quan s'allibera. Sense GPU. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { FxHdr } from '@/lib/three/bg3fx/materials/hdr';

const mesh = (mat: THREE.Material) => new THREE.Mesh(new THREE.BufferGeometry(), mat);
/** màgies carregades (tipus → la càrrega) i peces fetes de cada efecte */
const punt = new Map<string, { fx: Map<string, { nom: string }>; tex: { f: string }[] }>();
const carrega = (t: string, noms: string[]) => punt.set(t, { fx: new Map(noms.map(n => [n, { nom: n }])), tex: [{ f: `${t}.webp` }] });
const fetes: { nom: string; morta: boolean }[] = [];
vi.mock('@/lib/three/bg3fx/data', () => ({ fxTexture: (t: { f: string }) => t.f }));
vi.mock('@/lib/three/bg3fx/spell', () => ({
  preloadGameSpell: async (t: string) => punt.has(t),
  readySpell: (t: string) => punt.get(t) ?? null,
}));
vi.mock('@/lib/three/bg3fx/player', () => ({
  playLoaded: (_: unknown, L: { nom: string }) => {
    const f = { nom: L.nom, morta: false };
    fetes.push(f);
    const m = mesh(new THREE.ShaderMaterial());
    m.name = L.nom;
    return { prepare: () => [m], dispose: () => { f.morta = true; } };
  },
}));
const { FxWarmer } = await import('@/lib/three/bg3fx/warm');

const compilat: string[] = [], pujades: string[] = [];
let passades = 0;
const hdr = { compile: (_: unknown, o: THREE.Object3D) => { compilat.push(o.name); }, compilePasses: () => { passades++; } } as unknown as FxHdr;
const renderer = { initTexture: (t: unknown) => { pujades.push(String(t)); } } as unknown as THREE.WebGLRenderer;
const espera = () => new Promise(r => setTimeout(r, 60));

describe('preparar una màgia', () => {
  beforeEach(() => { punt.clear(); fetes.length = 0; compilat.length = 0; pujades.length = 0; passades = 0; });

  it('compila els materials de l\'escena i les peces, i puja les textures; el segon cop, res', async () => {
    const scene = new THREE.Scene(), pell = new THREE.MeshStandardMaterial();
    const [a, b] = [mesh(pell), mesh(pell)];
    a.name = 'cos'; b.name = 'cap'; scene.add(a, b);
    carrega('fireball', ['bola', 'esclat']);
    const w = new FxWarmer(renderer, hdr, scene, new THREE.PerspectiveCamera());
    w.add('fireball', () => a);
    w.add('fireball', () => a);
    await espera();
    expect(passades).toBe(1);
    expect(compilat).toEqual(['cos', 'bola', 'esclat']);   // el mateix material, un sol cop
    expect(pujades).toEqual(['fireball.webp']);
    const nou = mesh(new THREE.MeshStandardMaterial());
    nou.name = 'token nou'; scene.add(nou);
    w.add('fireball', () => a);
    await espera();
    expect(compilat.slice(3)).toEqual(['token nou']);
    expect(fetes).toHaveLength(2);
  });

  it('guarda les peces mentre la màgia és a la memòria, i les deixa anar quan en surt', async () => {
    const w = new FxWarmer(renderer, hdr, new THREE.Scene(), new THREE.PerspectiveCamera());
    carrega('hold', ['aura']);
    w.add('hold', () => null);
    await espera();
    expect(fetes[0].morta).toBe(false);
    punt.delete('hold');
    carrega('sleep', ['pols']);
    w.add('sleep', () => null);
    await espera();
    expect(fetes.map(f => f.morta)).toEqual([true, false]);
    w.dispose();
    expect(fetes.map(f => f.morta)).toEqual([true, true]);
  });

  it('una màgia que se n\'ha anat de la memòria i es torna a carregar es prepara de nou', async () => {
    const w = new FxWarmer(renderer, hdr, new THREE.Scene(), new THREE.PerspectiveCamera());
    carrega('hold', ['aura']);
    w.add('hold', () => null);
    await espera();
    carrega('hold', ['aura']);
    w.add('hold', () => null);
    await espera();
    expect(fetes.map(f => f.morta)).toEqual([true, false]);
    expect(pujades).toEqual(['hold.webp', 'hold.webp']);
  });

  it('una màgia que el joc no té no fa res', async () => {
    const w = new FxWarmer(renderer, hdr, new THREE.Scene(), new THREE.PerspectiveCamera());
    w.add('no_hi_es', () => null);
    await espera();
    expect([passades, compilat.length, fetes.length]).toEqual([0, 0, 0]);
  });
});
