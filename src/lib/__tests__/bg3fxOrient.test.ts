/**
 * Cap on miren les peces de partícula (player.ts): «Align To Velocity», «Orientation», «Use Random Orientation» i les
 * peces que es queden al món. Els casos surten de peces del joc comparades amb els vídeos (docs/3d/bg3fx/motor_lsfx.md §1.6).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { playLoaded, type FxLoaded, type FxPlayOpts } from '@/lib/three/bg3fx/player';
import type { FxComp } from '@/lib/three/bg3fx/data';

const AA = 'Particle.Appearance.Render Options - Axis Aligned.';
const k = (x: number) => ({ k: [[0, x], [1, x]] as [number, number][] });

function peca(props: Record<string, unknown>, malla?: string): FxComp {
  return {
    tipus: 'ParticleSystem', nom: 'P', t0: 0, t1: 10, pista: 0, malla,
    props: {
      'Emitter.Type': 3, 'Coordinate Space': 1, 'Emitter.Behavior.Initial Particle Count': { r: [1, 1] },
      'Emitter.Behavior.Lifespan': k(10), 'Emitter.Behavior.Maximum Particle Count': 8, ...props,
    } as FxComp['props'],
  } as FxComp;
}
/** toca l'efecte i torna, de cada partícula, on van a parar els eixos X, Y i Z de la peça (món) */
function eixos(c: FxComp, o: Partial<FxPlayOpts> = {}, passos = 3) {
  const L: FxLoaded = { eff: { nom: 'test', lsfx: '', durada: 10, bucle: false, fases: [], comps: [c] }, mats: {}, meshes: new Map(c.malla ? [[c.malla, new THREE.PlaneGeometry(1, 1)]] : []) };
  const fx = playLoaded(new THREE.Scene(), L, { k: 1, at: () => new THREE.Vector3(), ...o });
  for (let i = 0; i < passos; i++) fx.update(1 / 60);
  const g = (fx.root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
  const q = g.attributes.iQuat.array as Float32Array, s = g.attributes.iScale.array as Float32Array;
  return Array.from({ length: g.instanceCount }, (_, i) => {
    const Q = new THREE.Quaternion(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(Q);
    return { x: v(1, 0, 0), y: v(0, 1, 0), z: v(0, 0, 1), dir: new THREE.Vector3(q[i * 4], q[i * 4 + 1], q[i * 4 + 2]), mode: s[i * 4 + 3] };
  });
}
const prop = (a: THREE.Vector3, b: [number, number, number]) => {
  const w = new THREE.Vector3(...b).normalize();
  expect(a.x).toBeCloseTo(w.x, 4); expect(a.y).toBeCloseTo(w.y, 4); expect(a.z).toBeCloseTo(w.z, 4);
};
const surt = (eix: number[], v = 0) => ({ 'Emitter.Behavior.Emit Velocity Axis': eix, 'Emitter.Behavior.Initial Velocity': k(v), [AA + 'Align To Velocity']: true });
const E1 = { 'Particle.Appearance.Render Style': 1 };

describe('bg3fx: cap on miren les peces', () => {
  it('quadre alineat i quiet: dret al llarg de la direcció de sortida (raig de llum de Stinking Cloud, Bless)', () => {
    const [p] = eixos(peca({ ...E1, ...surt([0, 1, 0]), [AA + 'Orientation']: [0, 0, -1] }));
    prop(p.y, [0, 1, 0]);
    // el mateix, girat cap a la càmera al voltant de l'eix
    const [c] = eixos(peca({ ...E1, ...surt([0, 1, 0]), [AA + 'Orientation']: [0, 0, -1], [AA + 'Align To Camera']: true }));
    expect(c.mode).toBe(2);
    prop(c.dir, [0, 1, 0]);
  });

  it('quadre alineat que es mou: al llarg de la velocitat', () => {
    const [p] = eixos(peca({ ...E1, ...surt([1, 0, 0], 2), [AA + 'Orientation']: [0, 1, 0] }));
    prop(p.y, [1, 0, 0]);
  });

  it('malla alineada: l’eix Y va cap on es mou (l’anell de Ray of Frost envolta el raig)', () => {
    for (const v of [0, 0.1]) {
      const [p] = eixos(peca({ ...E1, ...surt([0, 0, -1], v), [AA + 'Orientation']: [0, 0, -1] }, 'disc'));
      prop(p.y, [0, 0, -1]);
    }
  });

  it('malla alineada: `Orientation` la gira abans, dins del seu marc', () => {
    // disc de normal Z amb sortida 1 0 0 (Vanish): la normal segueix cap endavant
    const [d] = eixos(peca({ ...E1, ...surt([1, 0, 0], 0.01), [AA + 'Orientation']: [0, 0, -1] }, 'disc'));
    prop(d.z, [0, 0, 1]);
    // cúpula amb la punta a −Y i Orientation 0 −1 0 (Eldritch Blast): la punta, al llarg del raig i cap a qui llança
    const [c] = eixos(peca({ ...E1, ...surt([1, 0, 0], 0.01), [AA + 'Orientation']: [0, -1, 0] }, 'cupula'));
    prop(c.y.clone().negate(), [0, 0, 1]);
    // la mateixa cúpula amb sortida 0 1 −0,5 (Acid Arrow): la punta mira cap d'on ve la fletxa, endarrere i amunt
    const [a] = eixos(peca({ ...E1, ...surt([0, 1, -0.5], 0.01), [AA + 'Orientation']: [0, -1, 0] }, 'cupula'));
    prop(a.y.clone().negate(), [0, 0.5, 1]);
    // con d'alè quiet amb sortida 0 1 0: tal com és
    const [n] = eixos(peca({ ...E1, ...surt([0, 1, 0]), [AA + 'Orientation']: [0, 0, -1] }, 'con'));
    prop(n.z, [0, 0, 1]); prop(n.y, [0, 1, 0]);
  });

  it('segueix el marc de l’efecte', () => {
    // `forward` és el +Z de l'efecte: amb +Z cap a −X del món, la sortida 0 0 −1 va cap a +X
    const [p] = eixos(peca({ ...E1, ...surt([0, 0, -1]), [AA + 'Orientation']: [0, 0, -1] }, 'disc'), { forward: () => new THREE.Vector3(-1, 0, 0) });
    prop(p.y, [1, 0, 0]);
  });

  it('«Use Random Orientation»: cada peça amb una inclinació diferent (les dues cintes de Cure Wounds)', () => {
    const P = eixos(peca({ ...E1, 'Emitter.Behavior.Initial Particle Count': { r: [8, 8] }, [AA + 'Orientation']: [0, 0, -1], [AA + 'Use Random Orientation']: true }, 'cinta'));
    expect(P.length).toBe(8);
    for (const eix of ['x', 'y', 'z'] as const) {
      let min = 1;
      for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) min = Math.min(min, P[i][eix].dot(P[j][eix]));
      expect(min).toBeLessThan(0.3);
    }
  });

  it('alineada i a l’atzar: gira al voltant de la direcció, sense desalinear-se', () => {
    const P = eixos(peca({ ...E1, ...surt([0, 0, -1], 0.1), 'Emitter.Behavior.Initial Particle Count': { r: [6, 6] }, [AA + 'Orientation']: [0, 1, 0], [AA + 'Use Random Orientation']: true }));
    for (const p of P) prop(p.y, [0, 0, -1]);
    expect(Math.min(...P.map(p => p.x.dot(P[0].x)))).toBeLessThan(0.8);
  });

  it('una peça que es queda al món no gira amb la mà; una de local, sí', () => {
    const gira = (espai: number) => {
      let n = 0;
      return eixos(peca({ ...E1, 'Coordinate Space': espai, [AA + 'Orientation']: [0, 0, -1] }, 'cinta'),
        { forward: () => { n++; return n < 3 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(1, 0, 0); } }, 10)[0].z;
    };
    prop(gira(2), [0, 0, -1]);
    prop(gira(1), [1, 0, 0]);
  });

  /** un Billboard sol: mida i orientació del seu quadre */
  function cartell(props: Record<string, unknown>) {
    const c = { tipus: 'Billboard', nom: 'B', t0: 0, t1: 1, pista: 0, props } as unknown as FxComp;
    const L: FxLoaded = { eff: { nom: 'test', lsfx: '', durada: 1, bucle: false, fases: [], comps: [c] }, mats: {}, meshes: new Map() };
    const fx = playLoaded(new THREE.Scene(), L, { k: 1, at: () => new THREE.Vector3() });
    fx.update(0.5);
    const g = ((fx.root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).attributes;
    const s = g.iScale.array as Float32Array, q = g.iQuat.array as Float32Array;
    return { w: s[0], h: s[1], mode: s[3], normal: new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3])) };
  }

  it('Billboard: les dues corbes de «Size» són amplada i alçada (els raigs que pugen de Grease)', () => {
    const c = (a: number) => ({ k: [[0, a], [1, 0]] });
    const b = cartell({ 'Appearance.Size': { mm: [c(5), c(30)] } });
    expect(b.w).toBeCloseTo(2.5, 4); expect(b.h).toBeCloseTo(15, 4);
    expect(b.mode).toBe(0);
    // amb una de sola, quadrat; «Uniform Scale» multiplica les dues
    const q = cartell({ 'Appearance.Size': c(4), 'Appearance.Uniform Scale': 2 });
    expect(q.w).toBeCloseTo(4, 4); expect(q.h).toBeCloseTo(4, 4);
  });

  it('Billboard amb «Facing» 1 i Orientation 90 0 0: estirat a terra (els raigs del terra de Grease)', () => {
    const b = cartell({ 'Appearance.Size': k(20), 'Appearance.Facing': 1, 'Behavior.Orientation': { xyz: [k(90), k(0), k(0)] } });
    expect(b.mode).toBe(1);
    expect(Math.abs(b.normal.y)).toBeCloseTo(1, 5);
  });
});
