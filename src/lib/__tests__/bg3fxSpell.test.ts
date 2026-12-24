/**
 * Qui rep cada efecte d'una màgia i de quina mida (spell.ts), sense GPU: les dades i el reproductor són de mentida i es
 * mira amb quines opcions s'engega cada efecte.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { FxComp, FxEffect, FxMaterial, FxSpell, FxSpellEffect, FxTex } from '@/lib/three/bg3fx/data';
import type { FxPlayOpts } from '@/lib/three/bg3fx/player';

const played: { nom: string; o: FxPlayOpts }[] = [];
const ef = (nom: string, extra: Partial<FxSpellEffect> = {}): FxSpellEffect => ({ nom, actiu: true, ossos: ['Dummy_BodyFX'], ...extra });
const claus = { HUM_M: { llancar: { Cast: 0.5, VFX_Tret: 0.4 }, llancar_durada: 1.2 } };
const SPELLS: Record<string, FxSpell> = {
  vanish: { bg3: 'Target_Invisibility', claus, fases: {
    diana: { camp: 'TargetEffect', efectes: [ef('explosio', { clau: 'VFX_Propi' })] },
    cop: { camp: 'HitEffect', efectes: [ef('cop')] },
    estat: { camp: 'StatusEffect', qui: 'diana', efectes: [ef('invisible')] },
  } },
  thunder: { bg3: 'Zone_Thunderwave', claus, fases: {
    llancar: { camp: 'CastEffect', efectes: [ef('ona')] },
    diana: { camp: 'TargetEffect', efectes: [ef('tret')] },
  } },
  shield: { bg3: 'Shout_Shield_Wizard', claus, fases: {
    diana: { camp: 'TargetEffect', efectes: [ef('no')] },
    posicio: { camp: 'PositionEffect', efectes: [ef('terra')] },
    estat: { camp: 'InterruptPrototype', qui: 'llancador', efectes: [ef('escut')] },
  } },
  fireball: { bg3: 'Projectile_Fireball', claus, projectil: { InitialSpeed: 10 }, fases: {
    projectil: { camp: 'Trajectories', efectes: [ef('bola')] },
    impacte: { camp: 'Trajectories', efectes: [ef('impacte')] },
    cop: { camp: 'HitEffect', efectes: [ef('cop')] },
  } },
  ray_of_frost: { bg3: 'Projectile_RayOfFrost', claus, projectil: { InitialSpeed: 10, PathRadius: 1 }, fases: {
    raig: { camp: 'Trajectories BeamEffect', efectes: [ef('raig')] },
  } },
  hold: { bg3: 'Target_HoldPerson', claus, fases: {
    diana: { camp: 'TargetEffect', efectes: [
      ef('a_prop', { marques: ['UseDistance'], MaxDistance: 4 }), ef('lluny', { marques: ['UseDistance'], MinDistance: 4 }),
      ef('del_cos', { marques: ['UseScaleOverride'] }), ef('mai', { clau: 'VFX_No_Hi_Es' }),
    ] },
  } },
  light: { bg3: 'Target_Light', claus, fases: { estat: { camp: 'StatusEffect', qui: 'arma', efectes: [ef('llum', { ossos: [] })] } } },
  prestidigitation: { bg3: 'Target_MinorIllusion', claus, fases: { estat: { camp: 'StatusEffect', qui: 'invocat', efectes: [ef('illusio', { ossos: ['Dummy_ChestFX'] })] } } },
  dread: { bg3: 'Shout_FrightfulPresence_Dragon', claus, fases: {
    llancar: { camp: 'CastEffect', efectes: [ef('crit')] },
    estat: { camp: 'StatusEffect', qui: 'diana', efectes: [ef('por')] },
  } },
  necrotic_ray: { bg3: 'Projectile_RayOfEnfeeblement', claus, projectil: { InitialSpeed: 10 }, fases: {
    estat: { camp: 'StatusEffect', qui: 'diana', efectes: [ef('feble')] },
  } },
  cloud: { bg3: 'Target_StinkingCloud', claus, fases: {
    superficie: { camp: 'CreateSurface', efectes: [ef('SURFACE_Cloud')] },
  } },
};
/** el que porta el fitxer de cada efecte, a banda del nom i la durada */
const EFFECTS: Record<string, Partial<FxEffect>> = {
  por: { durada: 10 },
  SURFACE_Cloud: { durada: 60, superficie: { radi: 6 }, repartits: [
    { nom: 'fum', grup: 'FX', punts: [[0, 0.5, 0, 1, 0], [2, 0.1, -1, 1.4, 90]] },
    { nom: 'no_hi_es', grup: 'IntroFX', punts: [[0, 0, 0, 1, 0]] },
  ] },
};

/** textures que s'han alliberat */
const alliberades: string[] = [];
const MATS: Record<string, FxMaterial> = Object.fromEntries(['a', 'c', 'd', 'lenta'].map(f => [`M_${f}`, { tex: { Texture: { f: `${f}.webp`, srgb: false }, Buida: null } } as unknown as FxMaterial]));
/** textures que encara s'estan baixant */
const baixant = new Map<string, Promise<void>>();
vi.mock('@/lib/three/bg3fx/data', async imp => ({
  ...await imp<object>(), loadFxSpells: async () => SPELLS,
  fxTextureLoaded: async (t: FxTex) => baixant.get(t.f),
  freeFxTexture: (t: FxTex) => { alliberades.push(t.f); },
}));
vi.mock('@/lib/three/bg3fx/player', () => ({
  loadEffect: async (nom: string) => (nom === 'no_hi_es' ? null : { eff: { nom, durada: 2, comps: [], ...EFFECTS[nom] }, mats: MATS }),
  playLoaded: (_: unknown, L: { eff: { nom: string } }, o: FxPlayOpts) => { played.push({ nom: L.eff.nom, o }); return {}; },
}));
const { GAME_FX_TYPES, SERVER_LAG, gameSpellReady, hasSurface, playGameSpell, playGameSurface, preloadGameSpell } = await import('@/lib/three/bg3fx/spell');

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function cos(x: number): THREE.Object3D {
  const o = new THREE.Object3D(), b = new THREE.Object3D();
  o.position.set(x, 0, 0); b.name = 'Dummy_BodyFX'; b.position.set(0, 1, 0); o.add(b);
  o.updateMatrixWorld(true);
  return o;
}
const jo = cos(0), ell = cos(6);
const noms = () => played.map(p => p.nom).sort();
const de = (nom: string) => played.find(p => p.nom === nom)!;

async function llanca(type: string, amb: boolean, k = 1): Promise<number | null> {
  played.length = 0;
  await preloadGameSpell(type);
  return playGameSpell(new THREE.Scene(), type, {
    hand: () => V(0.3, 1.2, 0), feet: () => V(0, 0, 0), facing: () => V(1, 0, 0), to: amb ? () => V(6, 1, 0) : null,
    casterObj: () => jo, targetObj: () => (amb ? ell : null), targetK: 0.6,
  }, 0.5, k, { push: () => {} });
}

describe('qui rep la màgia', () => {
  beforeEach(() => { played.length = 0; });

  it('Target_* sense diana: se la fa a si mateix, i els efectes de la diana surten al seu cos', async () => {
    await llanca('vanish', false);
    expect(noms()).toEqual(['cop', 'explosio', 'invisible']);
    for (const p of played) { expect(p.o.body!()).toBe(jo); expect(p.o.at()!.x).toBeCloseTo(0); expect(p.o.at()!.y).toBeCloseTo(1); }
    // la clau només és al clip «sobre un mateix»: surt quan la màgia arriba (Cast, 0,5 s)
    expect(de('explosio').o.delay).toBeCloseTo(0.5);
  });

  it('el cop i l\'estat surten una mica després del gest; els efectes de la diana, alhora', async () => {
    const arriba = await llanca('vanish', false);
    for (const n of ['cop', 'invisible']) expect(de(n).o.delay).toBeCloseTo(0.5 + SERVER_LAG);
    expect(arriba).toBeCloseTo(0.5 + SERVER_LAG);
    await llanca('hold', true);
    expect(de('lluny').o.delay).toBeCloseTo(0.5);
  });

  it('Target_* amb diana: al cos de la diana', async () => {
    await llanca('hold', true);
    expect(de('lluny').o.body!()).toBe(ell);
    expect(de('lluny').o.at()!.x).toBeCloseTo(6);
  });

  it('una zona (Zone_*) només toca la diana si n\'hi ha; mai qui la llança', async () => {
    await llanca('thunder', false);
    expect(noms()).toEqual(['ona']);
    await llanca('thunder', true);
    expect(noms()).toEqual(['ona', 'tret']);
    expect(de('ona').o.body!()).toBe(jo);
    expect(de('tret').o.body!()).toBe(ell);
  });

  it('un crit (Shout_*) no té diana encara que el DM assenyali algú', async () => {
    await llanca('shield', true);
    expect(noms()).toEqual(['escut', 'terra']);
    expect(de('escut').o.body!()).toBe(jo);
    expect(de('terra').o.at()!.x).toBeCloseTo(0);
  });

  it('un crit que afecta els altres (Dread) posa la por a qui assenyala el DM, mai a qui crida', async () => {
    await llanca('dread', true);
    expect(noms()).toEqual(['crit', 'por']);
    expect(de('crit').o.body!()).toBe(jo);
    expect(de('por').o.body!()).toBe(ell);
    expect(de('por').o.at()!.x).toBeCloseTo(6);
    await llanca('dread', false);
    expect(noms()).toEqual(['crit']);
  });

  it('l’estat d’un raig sense diana no el porta ningú', async () => {
    await llanca('necrotic_ray', false);
    expect(noms()).toEqual([]);
    await llanca('necrotic_ray', true);
    expect(de('feble').o.body!()).toBe(ell);
  });

  it('Light encén l’arma, no el cos', async () => {
    const arma = new THREE.Group(); arma.name = 'arma:espasa'; arma.position.set(0.4, 0.8, 0);
    ell.add(arma); ell.updateMatrixWorld(true);
    await llanca('light', true);
    expect(de('llum').o.body!()).toBe(arma);
    expect(de('llum').o.at()!.toArray().map(v => +v.toFixed(3))).toEqual([6.4, 0.8, 0]);
    // sense arma a la vista: cap capa, i la llum surt igualment (a la mà; aquí no hi ha l'os i és l'arrel)
    arma.visible = false;
    await llanca('light', true);
    expect(de('llum').o.body!()).toBeNull();
    expect(de('llum').o.at()).not.toBeNull();
    arma.removeFromParent();
  });

  it('l’estat d’una invocació surt al lloc, sense pintar el personatge que hi hagi', async () => {
    await llanca('prestidigitation', true);
    expect(de('illusio').o.body!()).toBeNull();
    expect(de('illusio').o.at()!.y).toBeCloseTo(0.25);
    expect(de('illusio').o.at()!.x).toBeCloseTo(6);
  });

  it('un efecte més llarg de 8 s no es talla a mitges', async () => {
    await llanca('dread', true);
    expect(de('por').o.maxLife).toBe(10);
    expect(de('crit').o.maxLife).toBe(8);
  });

  it('un projectil sense diana no esclata damunt de qui el llança', async () => {
    await llanca('fireball', false);
    expect(noms()).toEqual([]);
    const arriba = await llanca('fireball', true);
    expect(noms()).toEqual(['bola', 'cop', 'impacte']);
    expect(arriba).toBeGreaterThan(0.5 + 0.5);
  });
});

describe('vol d\'un projectil', () => {
  /** la llança una mà que es mou cap a un lloc que també es mou; torna quan arriba i com fer passar el temps */
  async function vola(type: string, ma: THREE.Vector3, on: THREE.Vector3): Promise<{ arriba: number; passa: (s: number) => void }> {
    await preloadGameSpell(type);
    played.length = 0;
    const fets: { update?: (dt: number) => boolean }[] = [];
    const arriba = playGameSpell(new THREE.Scene(), type, { hand: () => ma.clone(), feet: () => V(0, 0, 0), facing: () => V(1, 0, 0), to: () => on.clone() }, 0.5, 1,
      { push: f => { fets.push(f as never); } })!;
    return { arriba, passa: s => { for (const f of fets) f.update?.(s); } };
  }

  it('surt d\'on era la mà en deixar-lo anar i arriba a l\'hora encara que la mà i la diana es moguin', async () => {
    const ma = V(0, 1, 0), on = V(10, 1, 0), { arriba, passa } = await vola('fireball', ma, on);
    expect(arriba).toBeCloseTo(1.5 + SERVER_LAG);   // 0,5 s fins a Cast i 10 m a 10 m/s
    const x = () => de('bola').o.at()!.x;
    passa(0.5); ma.set(0.5, 1, 0);
    expect(x()).toBeCloseTo(0.5);      // la mà ja ha esclatat, i encara hi és
    passa(SERVER_LAG);
    expect(x()).toBeCloseTo(0.5);
    ma.set(-3, 1, 0);
    expect(x()).toBeCloseTo(0.5);
    passa(0.5); on.set(12.5, 1, 0);
    expect(x()).toBeCloseTo(6.5);
    passa(0.5);
    expect(x()).toBeCloseTo(12.5);
  });

  it('el raig que el segueix va de la mà, on sigui, fins al projectil', async () => {
    const ma = V(0, 1, 0), on = V(10, 1, 0), { passa } = await vola('ray_of_frost', ma, on);
    const o = de('raig').o, cap = V(5, 2, 0);   // la corba s'aparta 1 m a mig camí
    passa(0.5 + SERVER_LAG);
    expect(o.distance!()).toBeCloseTo(0);
    passa(0.5); ma.set(-1, 1, 0);
    expect(o.at()!.toArray()).toEqual([-1, 1, 0]);
    expect(o.distance!()).toBeCloseTo(cap.distanceTo(ma));
    const punta = () => o.at()!.clone().addScaledVector(o.forward!()!, -o.distance!());
    expect(punta().distanceTo(cap)).toBeLessThan(1e-6);
  });

  it('amb DetachBeam, el raig es queda on era la mà en sortir', async () => {
    SPELLS.ray_of_frost.projectil!.DetachBeam = true;
    const ma = V(0, 1, 0), { passa } = await vola('ray_of_frost', ma, V(10, 1, 0)), o = de('raig').o;
    passa(0.25); ma.set(0.5, 1, 0);
    expect(o.at()!.x).toBeCloseTo(0.5);
    passa(0.25 + SERVER_LAG); o.at(); ma.set(-1, 1, 0); passa(0.5);
    expect(o.at()!.toArray()).toEqual([0.5, 1, 0]);
    delete SPELLS.ray_of_frost.projectil!.DetachBeam;
  });

  it('clicat damunt de qui el llança, esclata allà', async () => {
    await preloadGameSpell('fireball');
    played.length = 0;
    playGameSpell(new THREE.Scene(), 'fireball', { hand: () => V(0.3, 1.2, 0), feet: () => V(0, 0, 0), facing: () => V(1, 0, 0), to: null, near: () => V(0, 0.9, 0), casterObj: () => jo },
      0.5, 1, { push: () => {} });
    expect(noms()).toEqual(['bola', 'cop', 'impacte']);
    expect(de('impacte').o.at()!.toArray()).toEqual([0, 0.9, 0]);
  });
});

describe('superfícies', () => {
  it('els efectes que la superfície reparteix surten un a cada cel·la, tant de temps com la superfície', async () => {
    await llanca('cloud', true);
    expect(noms()).toEqual(['SURFACE_Cloud', 'fum', 'fum']);
    const terra = de('SURFACE_Cloud').o.at()!;
    const [a, b] = played.filter(p => p.nom === 'fum').map(p => p.o);
    expect(a.at()!.clone().sub(terra).toArray()).toEqual([0, 0.5, 0]);
    expect(b.at()!.clone().sub(terra).toArray().map(v => +v.toFixed(6))).toEqual([2, 0.1, -1]);
    expect(b.k).toBe(1.4);
    expect(b.forward!()!.x).toBeCloseTo(1);
    for (const o of [a, b]) { expect(o.maxLife).toBe(10); expect(o.delay).toBe(de('SURFACE_Cloud').o.delay); expect(o.body!()).toBeNull(); }
  });

  it('una àrea del mapa fa la mida de l\'app, segueix el DM quan l\'arrossega i s\'hi queda fins que l\'esborra', async () => {
    await preloadGameSpell('cloud');
    expect(hasSurface('cloud')).toBe(true);
    expect(hasSurface('vanish')).toBe(false);
    played.length = 0;
    const at = V(1, 0, 1);
    let hi = true;
    expect(playGameSurface(new THREE.Object3D(), 'cloud', { at: () => at, radius: 3, stay: () => hi }, 0, { push: () => {} })).toBe(true);
    const toll = de('SURFACE_Cloud').o, fum = played.filter(p => p.nom === 'fum')[1].o;
    expect(toll.k).toBe(0.5);
    expect(fum.at()!.toArray().map(v => +v.toFixed(6))).toEqual([2, 0.05, 0.5]);
    at.set(5, 0, 1);
    expect(fum.at()!.x).toBeCloseTo(6);
    for (const o of [toll, fum]) { expect(o.maxLife).toBeUndefined(); expect(o.stay!()).toBe(true); }
    hi = false;
    expect(toll.stay!()).toBe(false);
  });
});

describe('textures a la memòria', () => {
  /** una màgia amb un sol efecte, de les que no surten a dalt */
  const posa = (type: string, nom: string) => { SPELLS[type] = { bg3: 'Target_X', claus, fases: { diana: { camp: 'TargetEffect', efectes: [ef(nom)] } } }; };
  const lliures = () => [...GAME_FX_TYPES].filter(t => !SPELLS[t]);

  it('només es guarden les últimes: de les que fa estona que no es fan servir se n\'alliberen les textures que ningú més té', async () => {
    const ara = vi.spyOn(performance, 'now');
    ara.mockReturnValue(1e9);
    const [vella, ...noves] = lliures().slice(0, 11);
    EFFECTS.vell = { comps: [{ mat: 'M_a' }, { mat: 'M_c' }] as FxComp[] };
    EFFECTS.nou = { comps: [{ mat: 'M_a' }] as FxComp[] };
    posa(vella, 'vell');
    await preloadGameSpell(vella);
    ara.mockReturnValue(1e9 + 60_000);
    for (const t of noves) { posa(t, 'nou'); await preloadGameSpell(t); }
    expect(gameSpellReady(vella)).toBe(true);      // encara en pot quedar alguna peça a l'escena
    ara.mockReturnValue(1e9 + 100_000);
    const [una] = lliures();
    posa(una, 'nou');
    await preloadGameSpell(una);
    expect(gameSpellReady(vella)).toBe(false);
    expect(alliberades).toContain('c.webp');
    expect(alliberades).not.toContain('a.webp');
    ara.mockRestore();
  });

  it('no s\'allibera la que vol una màgia que encara s\'està carregant', async () => {
    const ara = vi.spyOn(performance, 'now');
    ara.mockReturnValue(1);   // la més antiga de totes: la primera d'anar-se'n
    const [vella, lenta, ultima] = lliures();
    EFFECTS.amb_d = { comps: [{ mat: 'M_d' }] as FxComp[] };
    EFFECTS.lent = { comps: [{ mat: 'M_d' }, { mat: 'M_lenta' }] as FxComp[] };
    posa(vella, 'amb_d'); posa(lenta, 'lent'); posa(ultima, 'nou');
    await preloadGameSpell(vella);
    ara.mockReturnValue(2e9);
    let ja = () => {};
    baixant.set('lenta.webp', new Promise(r => { ja = r; }));
    const p = preloadGameSpell(lenta);
    await new Promise(r => setTimeout(r, 5));
    await preloadGameSpell(ultima);
    expect(gameSpellReady(vella)).toBe(false);
    expect(gameSpellReady(lenta)).toBe(false);
    expect(alliberades).not.toContain('d.webp');
    ja();
    expect(await p).toBe(true);
    ara.mockRestore();
  });
});

describe('mida i distància', () => {
  it('la mida és la del fitxer, en metres; només UseScaleOverride segueix el cos', async () => {
    await llanca('hold', true, 2.5);
    expect(de('lluny').o.k).toBe(1);
    expect(de('del_cos').o.k).toBe(0.6);
    await llanca('vanish', false, 2.5);
    expect(de('explosio').o.k).toBe(1);
  });
  it('UseDistance: surt la variant de la distància que toca', async () => {
    await llanca('hold', true);
    expect(noms()).toEqual(['del_cos', 'lluny']);
    await llanca('hold', false);
    expect(noms()).toEqual(['a_prop', 'del_cos', 'mai']);
  });
});
