import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Token3D } from '@/lib/three/Token3D';
import type { CatalogModel, CatalogRig, CatalogWeapon } from '@/lib/three/catalog';
import type { ModelInstance } from '@/lib/three/loader';

/** Esquelet mínim (com BG3: Dummy_R_Hand a la mà, Dummy_Sheath_Upper_R a l'esquena) i clips buits. */
function fakeModel(): ModelInstance {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  const hip = new THREE.Bone(); hip.name = 'Root_M';
  const hand = new THREE.Bone(); hand.name = 'Dummy_R_Hand'; hand.position.set(0.4, 1, 0);
  const back = new THREE.Bone(); back.name = 'Dummy_Sheath_Upper_R'; back.position.set(0, 1.4, -0.2);
  hip.add(hand, back);
  inner.add(hip);
  const names = ['idle', 'idle_combat', 'walk', 'attack_melee_1', 'cast_short', 'hit', 'death', '1HS:idle_combat', '1HS:attack_melee_1', 'SPL:fire_bolt', 'SPL:fire_bolt_rec'];
  const clips = new Map(names.map(n => [n, new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('Root_M.position[x]', [0, 1], [0, 0])])]));
  const rig: CatalogRig = {
    id: 'HUM', hi: '', lo: '', velocitats: { walk: 1.4 }, impacte: { attack_melee_1: 0.4 }, durades: {}, extres: [],
    slots: { idle: 'idle', idle_combat: 'idle_combat', walk: 'walk', attack_melee_1: 'attack_melee_1', cast_short: 'cast_short', hit: 'hit', death: 'death' },
    subconjunts: { '1HS': { idle_combat: '1HS:idle_combat', attack_melee_1: '1HS:attack_melee_1' } },
    conjurs: { fire_bolt: { llancar: 'SPL:fire_bolt', impacte_t: 0.3 } },
  };
  const model = { id: 'hum', nom: 'Humà', rig: 'HUM', hi: '', lo: '', thumb: null, alcada: 1.8, mida: 'Medium', escala: 1, offsetPeus: 0, yaw: 0 } as CatalogModel;
  return { root, inner, clips, model, rig };
}

const sword: CatalogWeapon = { id: 'WPN_Longsword', hi: 'w.glb', lo: 'w.glb', tipus: 'espasa', os: 'Dummy_R_Hand', subconjunt: '1HS',
  enfundada: { os: 'Dummy_Sheath_Upper_R', matriu: new THREE.Matrix4().toArray() } };

async function setup() {
  const tok = new Token3D('pl_1');
  tok.gameWeapons = { byKind: k => (k === 'espasa' ? sword : undefined), own: null, load: async () => new THREE.Group() };
  tok.attach(fakeModel());
  tok.setState({ hp: 10, hpMax: 10, defeated: false, conditions: [], combat: true });
  tok.update(0.016);
  return tok;
}
const flush = () => new Promise(r => setTimeout(r, 0));

describe('Token3D: l\'arma com BG3 (v6.68)', () => {
  it('l\'atac amb espasa la desenfunda i fa servir el clip del subconjunt de l\'arma', async () => {
    const tok = await setup();
    tok.attack('melee', 'espasa');
    await flush();
    tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ kind: 'espasa', drawn: true, where: 'mà', clip: '1HS:attack_melee_1' });
  });

  it('acabat l\'atac es queda a la mà (idle de combat armat); caminant, a la funda; quiet, torna a la mà', async () => {
    const tok = await setup();
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 90; i++) tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ where: 'mà', clip: '1HS:idle_combat' });
    tok.speed = 1.4; tok.intent = 1.4;
    for (let i = 0; i < 5; i++) tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ where: 'funda', clip: 'walk' });
    tok.speed = 0; tok.intent = 0;
    for (let i = 0; i < 5; i++) tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ where: 'mà', clip: '1HS:idle_combat' });
  });

  it('un conjur la guarda i fa servir el clip del conjur del joc', async () => {
    const tok = await setup();
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 90; i++) tok.update(0.016);
    const d = tok.attack('cast', null, 'fire_bolt');
    tok.update(0.016);
    expect(d).toBeCloseTo(0.3);
    expect(tok.weaponState()).toMatchObject({ drawn: false, where: 'funda', clip: 'SPL:fire_bolt' });
  });

  it('un atac que el subconjunt no té (clip de sempre) es fa amb l\'arma a la mà', async () => {
    const tok = await setup();
    delete tok.inst!.rig!.subconjunts!['1HS'].attack_melee_1;
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 3; i++) tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ where: 'mà', clip: 'attack_melee_1' });
    for (let i = 0; i < 40; i++) tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ where: 'mà', clip: 'attack_melee_1' });
  });

  it('després de llançar fa el clip de recuperar del conjur i torna a la postura', async () => {
    const tok = await setup();
    tok.inst!.rig!.conjurs!.fire_bolt.recuperar = 'SPL:fire_bolt_rec';
    tok.attack('cast', null, 'fire_bolt');
    tok.update(0.016);
    expect(tok.weaponState().clip).toBe('SPL:fire_bolt');
    for (let i = 0; i < 70; i++) tok.update(0.016);
    expect(tok.weaponState().clip).toBe('SPL:fire_bolt_rec');
    for (let i = 0; i < 70; i++) tok.update(0.016);
    expect(tok.weaponState().clip).not.toMatch(/^SPL:/);
  });

  it('si el subconjunt de l\'arma té el conjur (com al joc), es llança amb l\'arma a la mà', async () => {
    const tok = await setup();
    tok.inst!.rig!.subconjunts!['1HS'].cast_short = 'cast_short';
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 90; i++) tok.update(0.016);
    tok.attack('cast', null, 'fire_bolt');
    tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ drawn: true, where: 'mà', clip: 'SPL:fire_bolt' });
  });

  it('un atac natural («mans») la guarda; s\'acaba el combat, s\'enfunda', async () => {
    const tok = await setup();
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 90; i++) tok.update(0.016);
    tok.attack('melee', 'mans');
    tok.update(0.016);
    expect(tok.weaponState().drawn).toBe(false);
    for (let i = 0; i < 90; i++) tok.update(0.016);   // cops seguits de menys d'1,2 s són el mateix atac
    tok.attack('melee', 'espasa');
    for (let i = 0; i < 90; i++) tok.update(0.016);
    expect(tok.weaponState().drawn).toBe(true);
    tok.setState({ hp: 10, hpMax: 10, defeated: false, conditions: [], combat: false });
    tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ drawn: false, where: 'funda' });
  });

  it('sense arma dita, ataca amb la que ja porta', async () => {
    const tok = await setup();
    tok.attack('melee', 'espasa');
    await flush();
    for (let i = 0; i < 90; i++) tok.update(0.016);
    tok.attack('melee', 'mans');
    for (let i = 0; i < 90; i++) tok.update(0.016);
    tok.attack('melee', null);
    tok.update(0.016);
    expect(tok.weaponState()).toMatchObject({ kind: 'espasa', drawn: true, where: 'mà' });
  });
});
