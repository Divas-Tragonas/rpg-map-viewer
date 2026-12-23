/**
 * Semàntica del reproductor d'efectes (player.ts) sense GPU: forces (Vortex, Spin, Drag, Radial amb Lock Distance),
 * Axis Scale de les malles, Keyframed Offset, llums i postprocés. Efectes sintètics d'un sol sistema de partícules.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fxPostProcess, playLoaded, type FxLoaded } from '@/lib/three/bg3fx/player';
import type { FxComp } from '@/lib/three/bg3fx/data';

const k = (x: number) => ({ k: [[0, x], [1, x]] as [number, number][] });
const xyz = (a: number, b: number, c: number) => ({ xyz: [k(a), k(b), k(c)] as [ReturnType<typeof k>, ReturnType<typeof k>, ReturnType<typeof k>] });

/** un sistema d'una partícula al punt `at` (local, espai 1), sense velocitat, que viu 10 s */
function ps(extra: Record<string, unknown> = {}): FxComp {
  return {
    tipus: 'ParticleSystem', nom: 'P', t0: 0, t1: 10, pista: 0,
    props: {
      'Emitter.Type': 3, 'Coordinate Space': 1, 'Emitter.Behavior.Initial Particle Count': { r: [1, 1] },
      'Emitter.Behavior.Lifespan': k(10), 'Emitter.Behavior.Maximum Particle Count': 4, ...extra,
    } as FxComp['props'],
  };
}
function force(tipus: string, props: Record<string, unknown>): FxComp {
  return { tipus, nom: tipus, t0: 0, t1: 10, pista: 0, props: props as FxComp['props'] };
}
function run(comps: FxComp[], steps: number, dt = 1 / 60) {
  const scene = new THREE.Scene();
  const L: FxLoaded = { eff: { nom: 'test', lsfx: '', durada: 10, bucle: false, fases: [], comps }, mats: {}, meshes: new Map() };
  const fx = playLoaded(scene, L, { k: 1, at: () => new THREE.Vector3(0, 0, 0) });
  for (let i = 0; i < steps; i++) fx.update(dt);
  const m = fx.root.children[0] as THREE.Mesh;
  const g = m.geometry as THREE.InstancedBufferGeometry;
  const a = g.attributes.iPos.array as Float32Array;
  return { scene, fx, pos: new THREE.Vector3(a[0], a[1], a[2]), scale: Array.from((g.attributes.iScale.array as Float32Array).slice(0, 3)) };
}

describe('bg3fx: forces i propietats del motor (B1–B7)', () => {
  it('VortexForce: gira la posició al voltant de Rotation Axis a Spin Velocity voltes/s', () => {
    const { pos } = run([
      ps({ Offset: [1, 0, 0] }),
      force('VortexForce', { 'Behavior.Rotation Axis': [0, 1, 0], 'Behavior.Spin Velocity': k(0.25), Offset: [0, 0, 0] }),
    ], 60);
    // 1 s a 0,25 voltes/s = 90°: el punt (1, 0, 0) acaba a prop de (0, 0, −1) i a la mateixa distància de l'eix
    expect(Math.hypot(pos.x, pos.z)).toBeCloseTo(1, 1);
    expect(pos.y).toBeCloseTo(0, 3);
    expect(Math.abs(pos.z)).toBeGreaterThan(0.9);
  });

  it('SpinForce: gira la velocitat (no la posició) al voltant de Spin Axis', () => {
    const { pos } = run([
      ps({ 'Emitter.Behavior.Initial Velocity': k(1), 'Emitter.Behavior.Emit Velocity Axis': [1, 0, 0] }),
      force('SpinForce', { 'Behavior.Spin Axis': [0, 1, 0], 'Behavior.Spin Velocity': k(0.5), Offset: [0, 0, 0] }),
    ], 120, 1 / 60);
    // mitja volta per segon: en 2 s fa una volta sencera i torna a prop de l'origen (cercle de radi 1/π)
    expect(pos.length()).toBeLessThan(0.15);
  });

  it('DragForce: amortiment per eix (Damping X/Y/Z)', () => {
    const { pos } = run([
      ps({ 'Emitter.Behavior.Initial Velocity': k(1), 'Emitter.Behavior.Emit Velocity Axis': [1, 1, 0] }),
      force('DragForce', { 'Behavior.Damping': xyz(0, 10, 0), Offset: [0, 0, 0] }),
    ], 60);
    // Y frenada (exp(−10 t)): ≈ 0,707 / 10; X lliure: ≈ 0,707
    expect(pos.x).toBeCloseTo(Math.SQRT1_2, 1);
    expect(pos.y).toBeLessThan(0.08);
  });

  it('RadialForce amb Lock Distance Applied: la partícula queda a Lock Distance del centre', () => {
    const { pos } = run([
      ps({ Offset: [0.5, 0, 0] }),
      force('RadialForce', { 'Behavior.Acceleration': k(50), 'Behavior.Lock Distance Applied': true, 'Behavior.Lock Distance': k(0.2), Offset: [0, 0, 0] }),
    ], 30);
    expect(pos.length()).toBeCloseTo(0.2, 3);
  });

  it('Influence Radius Applied: fora del radi la força no fa res', () => {
    const { pos } = run([
      ps({ Offset: [3, 0, 0] }),
      force('VortexForce', { 'Behavior.Rotation Axis': [0, 1, 0], 'Behavior.Spin Velocity': k(1), 'Behavior.Influence Radius Applied': true, 'Behavior.Influence Radius': k(1), Offset: [0, 0, 0] }),
    ], 30);
    expect(pos.x).toBeCloseTo(3, 4);
  });

  it('Model: Axis Scale són tres corbes X, Y, Z', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const scene = new THREE.Scene();
    const c: FxComp = { tipus: 'Model', nom: 'M', t0: 0, t1: 1, malla: 'm.glb', props: { 'Scale And Rotation.Axis Scale': xyz(1, 0.5, 3) } as FxComp['props'] };
    const fx = playLoaded(scene, { eff: { nom: 't', lsfx: '', durada: 1, bucle: false, fases: [], comps: [c] }, mats: {}, meshes: new Map([['m.glb', geo]]) }, { k: 1, at: () => new THREE.Vector3() });
    fx.update(0.1);
    const g = (fx.root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    expect(Array.from((g.attributes.iScale.array as Float32Array).slice(0, 3))).toEqual([1, 0.5, 3]);
  });

  it('Keyframed Offset mou el component al llarg de la seva vida', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const scene = new THREE.Scene();
    const c: FxComp = { tipus: 'Model', nom: 'M', t0: 0, t1: 1, malla: 'm.glb', props: { 'Keyframed Offset': { xyz: [k(0), k(0), { k: [[0, 2], [1, -2]] }] } } as unknown as FxComp['props'] };
    const fx = playLoaded(scene, { eff: { nom: 't', lsfx: '', durada: 1, bucle: false, fases: [], comps: [c] }, mats: {}, meshes: new Map([['m.glb', geo]]) }, { k: 1, at: () => new THREE.Vector3() });
    fx.update(0.5);
    const g = (fx.root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    expect((g.attributes.iPos.array as Float32Array)[2]).toBeCloseTo(0, 5);
  });

  it('PostProcess: valors actius per al renderitzador', () => {
    const c: FxComp = {
      tipus: 'PostProcess', nom: 'PP', t0: 0, t1: 1, props: {
        'Darken Environment.Enabled': true, 'Darken Environment.Opacity': k(0.3), 'Darken Environment.Color': { g: [[0, 0.2, 0.1, 0.05, 1], [1, 0.2, 0.1, 0.05, 1]] },
        'Darken Environment.Falloff': { mm: [k(0), k(3)] }, 'Radial Blur.Enabled': false,
      } as FxComp['props'],
    };
    const { scene, fx } = run([ps(), c], 6);
    const s = fxPostProcess(scene);
    expect(s.darken?.opacity).toBeCloseTo(0.3);
    expect(s.darken?.falloff).toEqual([0, 3]);
    expect(s.radialBlur).toBeNull();
    fx.dispose();
    expect(fxPostProcess(scene).darken).toBeNull();
  });

  it('llums: més de dues alhora', () => {
    const light = (): FxComp => ({ tipus: 'Light', nom: 'Light', t0: 0, t1: 1, props: { 'Appearance.Intensity': k(1), 'Appearance.Radius': k(5), 'Appearance.Color': { g: [[0, 1, 0.5, 0.2, 1], [1, 1, 0.5, 0.2, 1]] } } as FxComp['props'] });
    const { scene } = run([ps(), light(), light(), light(), light()], 3);
    const on: THREE.PointLight[] = [];
    scene.traverse(o => { if ((o as THREE.PointLight).isPointLight && (o as THREE.PointLight).intensity > 0) on.push(o as THREE.PointLight); });
    expect(on.length).toBe(4);
  });
});
