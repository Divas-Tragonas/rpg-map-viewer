/**
 * Materials dels efectes del joc (bg3fx): talls suaus amb l'escena, llum dels il·luminats, mapes i tolls de terra.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { softDistance, unnamedAlias, withLight } from '@/lib/three/bg3fx/material';
import { flipMeshUv, normalSwizzle, texIsSrgb } from '@/lib/three/bg3fx/data';
import { FX_LIGHT, FX_TONE, sceneLight, setFxSceneLight } from '@/lib/three/bg3fx/materials/light';
import { bloomWeights } from '@/lib/three/bg3fx/materials/hdr';
import { drawOrder, fxCameraShake, playLoaded, surfaceFade, surfaceTime, withFxShake, type FxLoaded } from '@/lib/three/bg3fx/player';

describe('talls suaus amb l’escena (Depth Difference Blend)', () => {
  it('llegeix tots els noms que fan servir els materials del joc', () => {
    for (const n of ['DepthDifferenceBlendDistance', 'DDB_Distance', 'DepthDifferenceBlend', 'DepthBlend_Distance', 'Opacity_DepthDifference_Distance'])
      expect(softDistance({ [n]: 0.7 }), n).toBeCloseTo(0.7);
  });
  it('sense paràmetre, o amb l’interruptor apagat, no se’n fa', () => {
    expect(softDistance({ Emissive: 3 })).toBe(0);
    expect(softDistance({ Opacity_DepthDifference_Distance: 0.7, _Use_DepthDifferenceBlend: 0 })).toBe(0);
  });
});

describe('materials il·luminats dels efectes', () => {
  it('cada família rep només el codi de llum que fa servir, i la posició del món una sola vegada', () => {
    const pbr = withLight('varying vec3 vWorldPos;\nvoid main() { gl_FragColor = vec4(fxPbr(vec3(1.0), 0.0, 1.0, 0.5, 1.0, vec3(0.0, 1.0, 0.0)), 1.0); }');
    expect(pbr).toContain('vec3 fxPbr(vec3 base');
    expect(pbr.match(/varying vec3 vWorldPos;/g)).toHaveLength(1);
    const fx = withLight('void main() { gl_FragColor = vec4(fxEnvLight(), 1.0); }');
    expect(fx).toContain('vec3 fxEnvLight()');
    expect(fx).toContain('vec3 fxEffectLight()');
    expect(fx).not.toContain('vec3 fxPbr(');
  });
  it('els que no miren cap llum es queden igual', () => {
    const src = 'void main() { gl_FragColor = vec4(1.0); }';
    expect(withLight(src)).toBe(src);
  });
  it('tenen la claror de l’escena: blanc al sol = el mateix blanc que un personatge', () => {
    const s = new THREE.Scene(), sun = new THREE.DirectionalLight(0xffffff, 2);
    s.add(new THREE.HemisphereLight(0xffffff, 0x000000, 1), sun);
    sun.position.set(0, 10, 0);
    s.updateMatrixWorld(true);
    setFxSceneLight(sceneLight(s));
    expect(FX_LIGHT.sunColor.value.x * FX_TONE.value).toBeCloseTo(2 / Math.PI);
    expect(FX_LIGHT.ambient.value.x * FX_TONE.value).toBeCloseTo(0.5 / Math.PI);
    expect(FX_LIGHT.sunDir.value.y).toBeCloseTo(1);
  });
});

describe('textures del joc', () => {
  it('la marca sRGB no compta en els formats que la targeta gràfica llegeix sempre lineals', () => {
    const srgb = (f: string, marca = true) => texIsSrgb({ f, srgb: marca, actiu: true });
    expect(srgb('fx/tex/VFX_BC4_Tileable_Noise_Perlin_01.png')).toBe(false);
    expect(srgb('fx/tex/VFX_BC5_MSK_08x08_Smoke_01.png')).toBe(false);
    expect(srgb('fx/tex/VFX_BC6H_GM_Color_Fire_02.hdr')).toBe(false);
    expect(srgb('fx/tex/VFX_BC7_02x02_Debris_01.png')).toBe(true);
    expect(srgb('fx/tex/VFX_BC7_02x02_Debris_01.png', false)).toBe(false);
  });
  it('canals X i Y dels mapes de normals segons el format', () => {
    const t = (name: string) => Object.assign(new THREE.Texture(), { name });
    expect(normalSwizzle(t('fx/tex/VFX_BC5_NM_Splash_Viscous_B_01.png'))).toBe('rg');
    expect(normalSwizzle(t('fx/tex/VFX_DXT5_NM_06x06_Bubbles_01.png'))).toBe('ag');
    expect(normalSwizzle(t('fx/tex/VFX_Surface_Grease_01_NM.png'))).toBe('ag');
  });
});

describe('textures sense nom del material', () => {
  const T = {};
  it('si el shader en demana una amb un altre número i n’hi ha una de sola, és aquella', () => {
    expect(unnamedAlias({ t6: T, NormalMap: T }, 'texture2D(t_t7, uv) + texture2D(t_NormalMap, uv)')).toEqual(['t7', 't6']);
  });
  it('amb el mateix número, o si n’hi ha més d’una de possible, no s’endevina', () => {
    expect(unnamedAlias({ t7: T }, 'texture2D(t_t7, uv)')).toBeNull();
    expect(unnamedAlias({ t5: T, t6: T }, 'texture2D(t_t7, uv)')).toBeNull();
    expect(unnamedAlias({ t6: null }, 'texture2D(t_t7, uv)')).toBeNull();
    expect(unnamedAlias({ t6: T }, 'texture2D(t_NormalMap, uv)')).toBeNull();
  });
});

describe('tolls de terra', () => {
  it('surten i se’n van a la velocitat de la superfície del joc', () => {
    const eff = { durada: 10, superficie: { FadeInSpeed: 2, FadeOutSpeed: 1 } };
    expect(surfaceFade(eff, 0)).toBe(0);
    expect(surfaceFade(eff, 0.25)).toBeCloseTo(0.5);
    expect(surfaceFade(eff, 5)).toBe(1);
    expect(surfaceFade(eff, 9.5)).toBeCloseTo(0.5);
    expect(surfaceFade(eff, 10)).toBe(0);
    expect(surfaceFade({ durada: 10 }, 0.1)).toBeCloseTo(0.3);
  });
  it('s’esperen sencers fins que els deixen anar, i llavors s’esvaeixen', () => {
    const eff = { durada: 10, superficie: { FadeInSpeed: 2, FadeOutSpeed: 1 } };
    const hiHa = (w: number, release: number) => surfaceFade(eff, surfaceTime(eff, w, release));
    expect(hiHa(0.25, Infinity)).toBeCloseTo(0.5);
    expect(hiHa(500, Infinity)).toBe(1);      // molt més enllà dels 10 torns: l'àrea encara és al mapa
    expect(hiHa(500.5, 500)).toBeCloseTo(0.5);
    expect(hiHa(501, 500)).toBe(0);
    expect(surfaceTime(eff, 501, 500)).toBe(10);
  });
});

describe('tremolor de càmera (CameraShake)', () => {
  const eff = (props: Record<string, unknown>) => ({
    eff: { nom: 'prova', durada: 0.5, bucle: false, fases: [{ d: 0.5, n: 1 }], comps: [{ tipus: 'CameraShake', nom: 'CameraShake', t0: 0, t1: 0.5, pista: 0, props }] },
    mats: {}, meshes: new Map(),
  }) as unknown as FxLoaded;
  /** el tremolor de cada fotograma, amb la càmera a `lluny` metres */
  const corre = (props: Record<string, unknown>, lluny = 5, dt = 1 / 60) => {
    const scene = new THREE.Scene(), ull = new THREE.Vector3(0, 0, lluny), out: { x: number; y: number }[] = [];
    const fx = playLoaded(scene, eff(props), { k: 1, at: () => new THREE.Vector3() });
    for (let i = 0; i < 40 && fx.update(dt); i++) { const s = fxCameraShake(scene, ull); if (s) out.push(s); }
    expect(fxCameraShake(scene, ull)).toBeNull();
    return out;
  };
  const max = (s: { x: number; y: number }[]) => Math.max(0, ...s.flatMap(p => [Math.abs(p.x), Math.abs(p.y)]));

  it('mou la càmera fins a la força de l’efecte mentre dura, i para', () => {
    const s = corre({ 'Shake.Strength': 130, 'Shake.Vibration Frequency': 30 });
    expect(s.length).toBeGreaterThan(25);
    expect(max(s)).toBeGreaterThan(0.08);
    expect(max(s)).toBeLessThanOrEqual(0.2);
    expect(max(corre({ 'Shake.Vibration Frequency': 30 }))).toBe(0);
  });
  it('minva amb la distància segons Falloff Start-End', () => {
    const p = { 'Shake.Strength': 130, 'Shake.Vibration Frequency': 30, 'Falloff.Falloff Start-End': { r: [10, 30] } };
    expect(max(corre(p, 5))).toBeGreaterThan(0.08);
    expect(max(corre(p, 28))).toBeLessThanOrEqual(0.02);
    expect(max(corre(p, 40))).toBe(0);
  });
  it('només es mou mentre es pinta: apuntar i posar els noms és amb la càmera quieta', () => {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 0, 5);
    const fx = playLoaded(scene, eff({ 'Shake.Strength': 130 }), { k: 1, at: () => new THREE.Vector3() });
    for (let i = 0; i < 3; i++) fx.update(1 / 60);
    let vist = 0;
    withFxShake(scene, cam, false, () => { vist = Math.hypot(cam.position.x, cam.position.y); });
    expect(vist).toBeGreaterThan(0);
    expect(cam.position.toArray()).toEqual([0, 0, 5]);
    withFxShake(scene, cam, true, () => { vist = Math.hypot(cam.position.x, cam.position.y); });
    expect(vist).toBe(0);
  });
});

describe('resplendor dels efectes', () => {
  const total = (h: number) => bloomWeights(h).reduce((a, b) => a + b, 0);
  it('escampa la mateixa part de la llum a qualsevol resolució', () => {
    for (const h of [720, 1080, 1440, 2160]) expect(total(h), String(h)).toBeCloseTo(0.09, 6);
  });
  it('ocupa la mateixa part de la pantalla: el doble de píxels, un nivell més avall', () => {
    const a = bloomWeights(1080), b = bloomWeights(2160);
    expect(b).toHaveLength(a.length + 1);
    a.slice(1).forEach((w, i) => expect(b[i + 2]).toBeCloseTo(w, 6));
  });
});

describe('ordre de pintat (RenderChannel)', () => {
  it('els discos de fons van darrere de les estrelles del mateix lloc, i la refracció abans que tot', () => {
    const disc = 'VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_Glow_Circle_PrepareBackground_01', star = 'VFX_ParticleSystem_Additive_Unlit_01';
    const o = (n: string, canal?: number, spec = {}) => drawOrder(spec, n, { canal });
    expect(o(disc)).toBeLessThan(o(star));
    expect(o(star, 1)).toBeLessThan(o(star, 2));
    expect(o(star, 2)).toBeLessThan(o(star, 0));
    expect(o(star, 0)).toBeLessThan(o(star, 4));
    expect(o(star, 4)).toBeLessThan(o(star, 3));
    expect(o(star, 0, { refracts: true })).toBeLessThan(o(disc));
    // el canal del fitxer mana sobre el nom
    expect(o(disc, 0)).toBe(o(star, 0));
    // «Render Order» de l'emissor (0–255) només ordena dins del canal
    expect(drawOrder({}, disc, {}, 255)).toBeLessThan(o(star));
  });
});

describe('capes sobre el personatge', () => {
  const nom = 'VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_WPO_InvisibleStatus_01';
  /** posa la capa a un cos i torna el material de cada malla */
  const capa = (...malles: [THREE.MeshStandardMaterial, boolean?][]) => {
    const cos = new THREE.Group();
    for (const [m, tangents] of malles) {
      const g = new THREE.PlaneGeometry(1, 1);
      if (tangents) g.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(16), 4));
      cos.add(new THREE.Mesh(g, m));
    }
    const L: FxLoaded = {
      eff: { nom: 'capa', lsfx: '', durada: 1, bucle: false, fases: [], comps: [{ tipus: 'OverlayMaterial', nom: 'capa', t0: 0, t1: 1, mat: 'M', props: {} }] },
      mats: { M: { font: nom, scalars: {}, vectors: {}, tex: { basemap_RGBA: null, normalmap: null } } }, meshes: new Map(),
    } as unknown as FxLoaded;
    playLoaded(new THREE.Scene(), L, { k: 1, at: () => new THREE.Vector3(), body: () => cos }).update(0.01);
    return cos.children.map(c => ((c.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms);
  };

  it('agafen el relleu de cada material del personatge, amb el verd cap amunt com al glTF', () => {
    const roba = new THREE.Texture(), pell = new THREE.Texture();
    const [a, b, c] = capa(
      // sense tangents, GLTFLoader ja ha girat el verd
      [new THREE.MeshStandardMaterial({ normalMap: roba, normalScale: new THREE.Vector2(1, -1) })],
      [new THREE.MeshStandardMaterial({ normalMap: pell, normalScale: new THREE.Vector2(0.5, 0.5) }), true],
      [new THREE.MeshStandardMaterial()]);
    expect(a.uFxCosNrm.value).toBe(roba);
    expect(a.uFxCosK.value.toArray()).toEqual([1, 1]);
    expect(b.uFxCosNrm.value).toBe(pell);
    expect(b.uFxCosK.value.toArray()).toEqual([0.5, 0.5]);
    expect(c.uFxCosK.value.toArray()).toEqual([0, 0]);
  });

  it('respecten els forats del cabell i les fulles, i només allà', () => {
    const cabell = new THREE.Texture(), pell = new THREE.Texture();
    const [a, b] = capa([new THREE.MeshStandardMaterial({ map: cabell, alphaTest: 0.5 })], [new THREE.MeshStandardMaterial({ map: pell })]);
    expect(a.t_basemap_RGBA.value).toBe(cabell);
    expect(a.u_has_basemap_RGBA.value).toBe(1);
    expect(b.u_has_basemap_RGBA.value).toBe(0);
  });

  it('el codi porta la base tangent un sol cop, també amb la llum', () => {
    const src = withLight('varying vec2 vUv; varying vec3 vNormal; varying vec3 vWorldPos;\nvoid main() { vec3 n = fxCosN(); fxPbr(n); }');
    expect(src.match(/vec3 fxTangent\(/g)).toHaveLength(1);
    expect(src.match(/vec3 fxCosN\(/g)).toHaveLength(1);
    for (const v of ['vUv', 'vNormal', 'vWorldPos']) expect(src.match(new RegExp(`varying\\s+vec\\d\\s+${v}\\s*;`, 'g')), v).toHaveLength(1);
  });
});

describe('UV de les famílies de malla', () => {
  it('la V dels GLB del joc es gira una sola vegada, i la del disc propi no', () => {
    const geo = () => { const g = new THREE.BufferGeometry(), a = new THREE.BufferAttribute(new Float32Array([0.25, 0.1]), 2); g.setAttribute('uv', a); g.setAttribute('uv1', a); return g; };
    const g = geo(), d = geo();
    flipMeshUv(g, 'fx/mesh/VFX_Dome.glb'); flipMeshUv(d, 'fx/mesh/SURFACE_Disc_01.glb');
    expect(g.attributes.uv.getY(0)).toBeCloseTo(0.9);
    expect(d.attributes.uv.getY(0)).toBeCloseTo(0.1);
  });
  // `fxMesh` deixa la V de cara amunt: calcular amb `vUv` directament deixa cap per avall màscares, desplaçaments i degradats
  it('calculen amb la UV del joc (fxDX) i llegeixen les textures amb fxS', () => {
    for (const f of ['malles', 'malles2', 'malles3', 'malles4']) {
      const src = readFileSync(new URL(`../three/bg3fx/materials/${f}.ts`, import.meta.url), 'utf8')
        .split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(src, f).toContain('fxDX(vUv)');
      expect(src.match(/vec2 \w+ = vUv\b|\bvUv(?:\.y)? *[*+/-]/g), f).toBeNull();
      // una textura llegida sense fxS només pot anar amb la UV de three tal com ve
      const directes = [...src.matchAll(/texture2D\(t_\w+, ([^;]*)/g)].map(m => m[1]).filter(a => !/^(vUv\)|fxFbUv\()/.test(a));
      expect(directes, f).toEqual([]);
    }
  });
});
