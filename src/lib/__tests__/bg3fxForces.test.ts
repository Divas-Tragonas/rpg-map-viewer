/**
 * Semàntica del reproductor d'efectes (player.ts) sense GPU: forces (Vortex, Spin, Drag, Radial amb Lock Distance),
 * Axis Scale de les malles, Keyframed Offset, llums i postprocés. Efectes sintètics d'un sol sistema de partícules.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fxPostProcess, phaseTime, playLoaded, type FxLoaded, type FxPlayOpts } from '@/lib/three/bg3fx/player';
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

  it('el valor de la força va sobre l’edat de la partícula, no sobre la durada de la força (les espurnes de Detectar pensaments s’obren i tornen)', () => {
    // una força de 10 s que empeny enfora i acaba atraient; l'espurna en viu 0,75
    const comps = () => [
      ps({ Offset: [0.5, 0, 0], 'Emitter.Behavior.Lifespan': k(0.75) }),
      force('RadialForce', { 'Behavior.Acceleration': { k: [[0, 14], [1, -35]] }, Offset: [0, 0, 0] }),
    ];
    const r = [0, 9, 18, 27, 36, 43].map(n => run(comps(), n + 1).pos.x);
    expect(r[2]).toBeGreaterThan(r[0] + 0.1);          // primer s'allunya
    expect(r[5]).toBeLessThan(Math.max(...r) - 0.1);   // i abans de morir ja torna
  });

  it('Velocity Offset: empeny cap on va la partícula en aquell moment, i sense moviment cap on ha sortit', () => {
    const offset = { 'Particle.Appearance.Velocity Offset': k(10), 'Emitter.Behavior.Emit Velocity Axis': [0, 1, 0] };
    // quieta i sense forces: amunt, a 10 m/s
    const quieta = run([ps(offset)], 13).pos;
    expect(quieta.y).toBeCloseTo(10 * 13 / 60, 3);
    expect(quieta.x).toBeCloseTo(0, 5);
    // surt amunt a 1 m/s i una força l'empeny de costat (20 m/s²): l'empenta es gira amb ella
    const girada = run([ps({ ...offset, 'Emitter.Behavior.Initial Velocity': k(1) }), force('GravityForce', { 'Behavior.Acceleration': k(20), 'Behavior.Direction': [1, 0, 0] })], 13).pos;
    expect(girada.x).toBeGreaterThan(1);               // la força sola només faria 0,4 m
    expect(girada.y).toBeLessThan(quieta.y);
  });

  it('cilindre ple: el radi és uniforme (més espès al centre), com les flames de terra de Fireball', () => {
    const scene = new THREE.Scene(), N = 600;
    const c = ps({ 'Emitter.Type': 2, 'Emitter.Cylinder.Radius': k(2), 'Emitter.Cylinder.Height': k(0.05), 'Emitter.Behavior.Initial Particle Count': { r: [N, N] }, 'Emitter.Behavior.Maximum Particle Count': N });
    const fx = playLoaded(scene, { eff: { nom: 't', lsfx: '', durada: 10, bucle: false, fases: [], comps: [c] }, mats: {}, meshes: new Map() }, { k: 1, at: () => new THREE.Vector3() });
    fx.update(1 / 60);
    const { array: a, itemSize: e } = ((fx.root.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).attributes.iPos as THREE.InstancedBufferAttribute;
    const r = Array.from({ length: N }, (_, i) => Math.hypot(a[i * e], a[i * e + 2]));
    expect(Math.max(...r)).toBeLessThanOrEqual(2.0001);
    expect(r.filter(x => x < 1).length / N).toBeGreaterThan(0.42);   // per àrea en serien 0,25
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

  const light = (extra: Record<string, unknown> = {}): FxComp => ({
    tipus: 'Light', nom: 'Light', t0: 0, t1: 1,
    props: { 'Appearance.Intensity': k(1), 'Appearance.Radius': k(5), 'Appearance.Color': { g: [[0, 1, 0.5, 0, 1], [1, 1, 0.5, 0, 1]] }, ...extra } as FxComp['props'],
  });
  it('llums: totes les enceses arriben a la composició, la més forta primer', () => {
    const { scene } = run([ps(), light(), light({ 'Appearance.Intensity': k(3) }), light(), light({ 'Appearance.Intensity': k(0) })], 3);
    const on = fxPostProcess(scene).lights;
    expect(on.length).toBe(3);
    expect(on[0].rgb[0]).toBeGreaterThan(on[1].rgb[0]);
    expect(on[0].radius).toBeCloseTo(5);
  });
  it('llums: color de pantalla passat a lineal (x^2,2) i força × la de la plantilla del joc', () => {
    const { scene } = run([ps(), light()], 3);
    const [l] = fxPostProcess(scene).lights;
    expect(l.rgb[1] / l.rgb[0]).toBeCloseTo(0.5 ** 2.2, 4);
    const s2 = new THREE.Scene();
    const L: FxLoaded = {
      eff: { nom: 'test', lsfx: '', durada: 10, bucle: false, fases: [], comps: [light({ 'Appearance.Light UUID': 'forta' }), light({ 'Appearance.Light UUID': 'plana' })] },
      mats: {}, meshes: new Map(), lights: { forta: { n: 'forta', I: 5000, R: 2 }, plana: { n: 'plana', I: 1000, R: 1, pla: true } },
    };
    const fx = playLoaded(s2, L, { k: 1, at: () => new THREE.Vector3(0, 0, 0) });
    fx.update(1 / 60);
    const [forta, plana] = fxPostProcess(s2).lights;
    expect(forta.rgb[0] / l.rgb[0]).toBeCloseTo(5, 4);
    expect(forta.radius).toBeCloseTo(10);
    expect(plana.flat).toBe(true);
    // en acabar no en queda cap d'encesa
    fx.dispose();
    expect(fxPostProcess(s2).lights.length).toBe(0);
  });
  it('llums: amb l’escena a escala k, la mateixa claror a la mateixa distància del joc (k²)', () => {
    const at = (kk: number) => {
      const sc = new THREE.Scene();
      const fx = playLoaded(sc, { eff: { nom: 't', lsfx: '', durada: 10, bucle: false, fases: [], comps: [light()] }, mats: {}, meshes: new Map() }, { k: kk, at: () => new THREE.Vector3() });
      fx.update(1 / 60);
      const [x] = fxPostProcess(sc).lights;
      return { E: x.rgb[0] / (2 * kk) ** 2, r: x.radius / kk };
    };
    expect(at(3).E).toBeCloseTo(at(1).E, 5);
    expect(at(3).r).toBeCloseTo(at(1).r, 5);
  });
});

describe('bg3fx: fases, bucles i vida de les partícules', () => {
  const FASES = [{ d: 0.3, n: 1 }, { d: 0.1, n: -1 }, { d: 1, n: 1 }];
  /** efecte d'entrada 0,3 s, bucle 0,1 s i sortida 1 s */
  const loop = (comps: FxComp[], o: Partial<FxPlayOpts> = {}) => {
    const scene = new THREE.Scene();
    const L: FxLoaded = { eff: { nom: 'test', lsfx: '', durada: 1.4, bucle: false, fases: FASES, comps }, mats: {}, meshes: new Map() };
    return playLoaded(scene, L, { k: 1, at: () => new THREE.Vector3(0, 0, 0), ...o });
  };
  const mesh = (fx: ReturnType<typeof loop>) => fx.root.children[0] as THREE.Mesh;
  const alive = (fx: ReturnType<typeof loop>) => (mesh(fx).geometry as THREE.InstancedBufferGeometry).instanceCount;
  const go = (fx: ReturnType<typeof loop>, s: number, dt = 1 / 30) => { let on = true; for (let i = 0; i < Math.round(s / dt); i++) on = fx.update(dt); return on; };

  it('phaseTime: el bucle es repeteix fins que es deixa anar i llavors segueix per la sortida', () => {
    expect(phaseTime(FASES, 0.2)).toBeCloseTo(0.2);
    expect(phaseTime(FASES, 2.05)).toBeGreaterThanOrEqual(0.3);
    expect(phaseTime(FASES, 2.05)).toBeLessThan(0.4);
    expect(phaseTime(FASES, 2, 2)).toBeCloseTo(0.4);
    expect(phaseTime(FASES, 2.5, 2)).toBeCloseTo(0.9);
    // deixat anar abans d'arribar al bucle: l'entrada sencera i cap volta
    expect(phaseTime(FASES, 0.35, 0.1)).toBeCloseTo(0.45);
    // una fase que es toca 3 cops ocupa un sol tram de la línia de temps
    expect(phaseTime([{ d: 0.2, n: 3 }, { d: 1, n: 1 }], 0.5)).toBeCloseTo(0.1);
    expect(phaseTime([{ d: 0.2, n: 3 }, { d: 1, n: 1 }], 0.7)).toBeCloseTo(0.3);
    expect(phaseTime([], 1.5)).toBeCloseTo(1.5);
  });

  it('Infinite Lifespan: dura tot el bucle, amb les corbes al temps del component, i mor amb ell', () => {
    // opacitat: 0 → 1 a u 0,5 (0,3 s), altiplà fins a u 0,7 (0,42 s) i 0 al final (0,6 s)
    const c: FxComp = { ...ps({ 'Emitter.Behavior.Infinite Lifespan': true, 'Emitter.Behavior.Lifespan': k(0.1), 'Particle.Appearance.Alpha': { k: [[0, 0], [0.5, 1], [0.7, 1], [1, 0]] } }), t1: 0.6 };
    const fx = loop([c], { release: 3 });
    const alpha = () => ((mesh(fx).geometry as THREE.InstancedBufferGeometry).attributes.iColor.array as Float32Array)[3];
    go(fx, 2.5);
    expect(alive(fx)).toBe(1);
    expect(alpha()).toBeCloseTo(1, 3);
    go(fx, 0.6);   // 0,1 s després de deixar-lo anar: temps de l'efecte 0,5
    expect(alpha()).toBeGreaterThan(0.2);
    expect(alpha()).toBeLessThan(0.9);
    expect(go(fx, 0.2)).toBe(false);
  });

  it('dins del bucle les partícules i els shaders van a temps real', () => {
    const fx = loop([ps({ 'Emitter.Behavior.Initial Velocity': k(1), 'Emitter.Behavior.Emit Velocity Axis': [1, 0, 0] })]);
    go(fx, 2);
    const g = mesh(fx).geometry as THREE.InstancedBufferGeometry;
    expect((g.attributes.iPos.array as Float32Array)[0]).toBeCloseTo(2, 1);
    // uTime = hora global del joc (cb13[0].x): l'origen de la instància (`epoch`) més el rellotge
    expect((mesh(fx).material as THREE.ShaderMaterial).uniforms.uTime.value).toBeCloseTo(fx.epoch + 2, 5);
  });

  it('cinta: la cua fa «Particle Life» s també dins del bucle (no tot el camí del projectil)', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 0, 20);
    cam.updateMatrixWorld();
    scene.userData.bg3fxCamera = cam;
    const c: FxComp = { tipus: 'Ribbon 2.0', nom: 'R', t0: 0, t1: 0.6, props: { 'Lifetime.Particle Life': 0.2, 'Emission Behavior': 1, 'Emit Distance': 0.05, 'Scale.Value': k(0.1) } as FxComp['props'] };
    let x = 0;
    const fx = playLoaded(scene, { eff: { nom: 'test', lsfx: '', durada: 1.4, bucle: false, fases: FASES, comps: [c] }, mats: {}, meshes: new Map() }, { k: 1, at: () => new THREE.Vector3(x, 0, 0) });
    for (let i = 0; i < 60; i++) { x += 0.1; fx.update(1 / 60); }   // 6 m/s durant 1 s
    const m = mesh(fx), pos = m.geometry.attributes.position.array as Float32Array;
    const n = m.geometry.drawRange.count / 3 + 2;
    let lo = Infinity, hi = -Infinity;
    for (let v = 0; v < n; v++) { lo = Math.min(lo, pos[v * 3]); hi = Math.max(hi, pos[v * 3]); }
    expect(hi).toBeCloseTo(6, 1);
    expect(hi - lo).toBeGreaterThan(0.9);
    expect(hi - lo).toBeLessThan(1.5);
  });

  it('amb bucle, `maxLife` el deixa anar i l’efecte s’acaba (no queda cap instància viva)', () => {
    const fx = loop([{ ...ps({ 'Emitter.Behavior.Infinite Lifespan': true }), t1: 0.6 }], { maxLife: 1 });
    expect(go(fx, 1)).toBe(true);
    expect(go(fx, 1.2)).toBe(false);
    // `stop` a mig bucle fa el mateix
    const f2 = loop([{ ...ps({ 'Emitter.Behavior.Infinite Lifespan': true }), t1: 0.6 }]);
    go(f2, 1);
    f2.stop();
    expect(go(f2, 1.2)).toBe(false);
  });
});
