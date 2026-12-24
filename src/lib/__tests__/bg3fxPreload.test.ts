/** Una màgia del joc no és a punt fins que ho té tot (spell.ts, `preloadGameSpell`): les dades i les textures són de mentida. */
import { expect, it, vi } from 'vitest';
import type { FxComp, FxMaterial, FxSpell, FxTex } from '@/lib/three/bg3fx/data';

const demanades: string[] = [];
let arriba = () => {};
const espera = new Promise<void>(r => { arriba = r; });
const efecte = (nom: string, actiu = true) => ({ nom, actiu, ossos: [] });
const SPELLS = { ray_of_frost: { bg3: 'Projectile_RayOfFrost', fases: { llancar: { camp: 'CastEffect', efectes: [efecte('pare'), efecte('apagat', false)] } } } } as unknown as Record<string, FxSpell>;
const COMPS: Record<string, Partial<FxComp>[]> = { pare: [{ mat: 'a', adjunt: 'fill' }, { mat: 'a', mort: 'pare' }], fill: [{ mat: 'b' }, {}], apagat: [{ mat: 'c' }] };
const MATS = Object.fromEntries(['a', 'b', 'c'].map(f => [f, { tex: { Texture: { f: `${f}.webp`, srgb: false }, Buida: null } } as unknown as FxMaterial]));
vi.mock('@/lib/three/bg3fx/data', async imp => ({
  ...await imp<object>(), loadFxSpells: async () => SPELLS, fxTextureLoaded: (t: FxTex) => { demanades.push(t.f); return espera; },
}));
vi.mock('@/lib/three/bg3fx/player', () => ({ loadEffect: async (nom: string) => ({ eff: { nom, comps: COMPS[nom] }, mats: MATS }), playLoaded: () => ({}) }));
const { gameSpellReady, preloadGameSpell } = await import('@/lib/three/bg3fx/spell');

it('espera totes les textures, també les dels efectes que porten les partícules', async () => {
  const p = preloadGameSpell('ray_of_frost');
  await new Promise(r => setTimeout(r, 5));
  expect(demanades).toEqual(['a.webp', 'b.webp']);
  expect(gameSpellReady('ray_of_frost')).toBe(false);
  arriba();
  expect(await p).toBe(true);
  expect(gameSpellReady('ray_of_frost')).toBe(true);
});

it('una màgia que no és del joc, o que no hi té dades, no ho és mai', async () => {
  expect(await preloadGameSpell('no_hi_es')).toBe(false);
  expect(await preloadGameSpell('fireball')).toBe(false);
  expect(gameSpellReady('fireball')).toBe(false);
});
