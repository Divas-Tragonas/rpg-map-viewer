/**
 * Revisió automàtica de les 36 màgies: llegeix les dades exportades del joc (`fx/`) i toca cada màgia sencera amb el
 * reproductor de l'app, sense pantalla. No diu si s'assembla al joc (això es mira als vídeos); troba el que les espatlla
 * sense avisar: un fitxer que no hi és, un material sense traduir, una peça que no surt mai, que no s'acaba o que se'n va
 * a cinquanta metres.
 *
 *   BG3FX_DIR=<WORK>/assets3d/fx npx vitest run src/lib/__tests__/bg3fxDades.test.ts
 *   BG3FX_INFORME=<fitxer.md>   hi escriu la llista sencera (la taula i tots els avisos)
 *   BG3FX_MAGIA=<tipus>         només aquesta màgia, amb totes les seves peces: quan surten, quantes, fins on arriben
 *
 * Els errors fan fallar el test; els avisos («!») són coses per mirar. Sense dades només es prova la revisió mateixa, amb
 * una carpeta de mentida.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { FxComp, FxEffect, FxMaterial, FxSpell, FxTex } from '@/lib/three/bg3fx/data';
import type { FxInstance } from '@/lib/three/bg3fx/player';

const REAL = process.env.BG3FX_DIR ?? (process.env.DIVAS_ASSETS_DIR ? `${process.env.DIVAS_ASSETS_DIR}/fx` : '');
const HI_ES = !!REAL && fs.existsSync(path.join(REAL, 'spells.json'));

/** carpeta que llegeixen els mòduls de l'app */
let DIR = '';
const llegeix = <T,>(rel: string): T | null => {
  const f = path.join(DIR, rel);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) as T : null;
};
/** camí d'un fitxer del catàleg (`fx/tex/…`, relatiu a assets3d) */
const fitxer = (rel: string) => path.join(DIR, '..', rel);

vi.mock('@/lib/three/bg3fx/data', async imp => {
  const memo = new Map<string, unknown>();
  const un = <T,>(rel: string, def: T): T => { const k = DIR + rel; if (!memo.has(k)) memo.set(k, llegeix<T>(rel) ?? def); return memo.get(k) as T; };
  return {
    ...await imp<object>(),
    loadFxSpells: async () => un('spells.json', null),
    loadFxMaterials: async () => un('materials.json', {}),
    loadFxLights: async () => un('lights.json', {}),
    loadFxEffect: async (nom: string) => un(`effects/${nom}.json`, null),
    fxTexture: (t: FxTex) => { const x = new THREE.Texture(); x.name = t.f; return x; },
    fxTextureLoaded: async () => undefined,
    fxMesh: async (rel: string) => {
      const f = fitxer(rel);
      if (!fs.existsSync(f)) return null;
      const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      const g = await new GLTFLoader().parseAsync(ab, '').catch(() => null);
      let geo: THREE.BufferGeometry | null = null;
      g?.scene.traverse(o => { if (!geo && (o as THREE.Mesh).isMesh) geo = (o as THREE.Mesh).geometry; });
      return geo;
    },
  };
});

/** textures que hi posa el motor (les del personatge o del terra): als materials són buides */
const DEL_MOTOR = /^(basemap(_RGBA|_A)?|basecolor|normalmap|NM|physicalmap|glowmap|VertexColor_MSK)$/i;
/**
 * Paràmetres que els nostres shaders no llegeixen i que ja s'han repassat un per un (docs/3d-bg3-lsfx.md §7.2): apagats, sense
 * efecte amb els valors que porten, o pendents de l'asm. Si en surt un de nou, cal mirar què fa.
 */
const REPASSATS = new Set(('1__Terrain_NM_Mix AdditionalRamp_MinMax AdditiveDepthDifferenceBlendDistance AdditiveDepthDifferenceBlendEXP ' +
  'AdditiveDepthDifferenceBlendIntensity Blackbody_DepthDifferenceColorRamp Blackbody_MultColor Blackbody_PreRamp_Intensity Blackbody_PreRamp_Power ' +
  'ClampDistort Cylinder_Height_Tiling Cylinder_Radius_Tiling DepthDifferenceBlendEXP DetailRoughnessStrength DirectionVariance Distort_Mesh ' +
  'Distort_Mesh_Amount DynamicParameter Erosion_EmissiveSoftness Erosion_OpacitySoftness Erosion_Texture Erosion_Tiling FadeInOutRamp_Map ' +
  'FadeInOutRamp_Power FogColorPower Hardness Length MaskTexture Mask_Direction Max_Wind_Amount NearCameraFadeClampMax NormalTex_XY ' +
  'Projection_Capsule_XYZ Radius Reflection_Intensity RefractionFactor Refraction_Use_R_G_Channel Rotate_Vertex_Normals SceneColor_Opacity ' +
  'Scroll_on_X_or_Y Soupleness SphereMaskEXP SphereMask_ClampMax TemperatureMax Temperature_MinMax TextureCycle_RampSpeed ' +
  'Texture_01_ParalaxProjection Texture_ParalaxProjection UV_Tiling_Offset UseVT WorldExtentMask_or_SphereMask Y_ramp_MinMax _MeshVertexColor ' +
  '_Use_DepthDifferenceBlend _Use_Wind _WorldExtents dodgedir').split(' '));

interface Fila { magia: string; bg3: string; arriba: number; acaba: number; peces: number; radi: number; alt: number; detall: string[] }
interface Revisio { errors: string[]; avisos: string[]; files: Fila[] }

// ── personatges de mentida: només els ossos on s'enganxen els efectes (m, humà d'1,8 m)
const OSSOS: Record<string, [number, number, number]> = {
  Dummy_Root: [0, 0, 0], Dummy_RootFX: [0, 0, 0], Dummy_FootFX: [0, 0, 0], Dummy_BodyFX: [0, 1, 0], Dummy_ChestFX: [0, 1.25, 0.1], Dummy_HeadFX: [0, 1.65, 0],
  Dummy_OverheadFX: [0, 1.95, 0], Dummy_MouthFX: [0, 1.6, 0.12], Dummy_CastFX: [0, 1.2, 0.5], Dummy_L_HandFX: [0.35, 1.2, 0.3], Dummy_R_HandFX: [-0.35, 1.2, 0.3],
};
function cos(z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  for (const [n, p] of Object.entries(OSSOS)) { const b = new THREE.Object3D(); b.name = n; b.position.set(...p); o.add(b); }
  const pell = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.3).translate(0, 0.9, 0), new THREE.MeshStandardMaterial());
  o.add(pell);
  o.position.z = z;
  o.updateMatrixWorld(true);
  return o;
}

/** el que es llegeix d'una instància en marxa (camps privats del reproductor) */
interface Drawn { c: FxComp; mesh: THREE.Mesh | null }
interface Dins { eff?: FxEffect; drawn: Drawn[]; ribbons: { c: FxComp; mesh: THREE.Mesh | null }[]; children: FxInstance[] }
interface Peca { t0: number; t1: number; n: number; r: number; h: number; mal: boolean }

/** nom d'una peça: efecte, número del component (com a `?fxonly=`), tipus i material */
const clau = (e: FxEffect, c: FxComp) => `${e.nom} · #${e.comps.indexOf(c)} ${c.tipus} ${(c.mat ?? '').replace(/^VFX_|(AlphaBlend|Unlit|Emissive|ParticleSystem|Billboard|TwoSided)_/g, '')}`;

/** toca la màgia fins que no queda res (o `LIMIT` s) i apunta quan, on i de quina mida surt cada peça */
const LIMIT = 40, DT = 1 / 30;
async function toca(tipus: string, sp: FxSpell, cam: THREE.Camera) {
  const { preloadGameSpell, playGameSpell } = await import('@/lib/three/bg3fx/spell');
  if (!await preloadGameSpell(tipus)) return null;
  const scene = new THREE.Scene();
  scene.userData.bg3fxCamera = cam;
  const sol = tipus === 'vanish' || tipus === 'mage_armor', jo = cos(0), ell = cos(6), centres = [jo.position, ell.position];
  const os = (o: THREE.Object3D, n: string) => () => o.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
  let viu: FxInstance[] = [];
  const cast = (sp.claus?.HUM_M ?? Object.values(sp.claus ?? {})[0])?.llancar?.Cast ?? 0.5;
  const arriba = playGameSpell(scene, tipus, {
    hand: os(jo, 'Dummy_R_HandFX'), handL: os(jo, 'Dummy_L_HandFX'), feet: () => jo.position.clone(), mouth: os(jo, 'Dummy_MouthFX'),
    to: sol ? null : os(ell, 'Dummy_ChestFX'), facing: () => new THREE.Vector3(0, 0, 1), casterObj: () => jo, targetObj: () => ell, prep: 1,
  }, cast, 1, { push: f => { viu.push(f); } }) ?? 0;
  const peces = new Map<string, Peca>(), surten = new Set<string>();
  let t = 0, total = 0;
  const p = new THREE.Vector3();
  const apunta = (quina: string, n: number, r: number, h: number, mal: boolean) => {
    const q = peces.get(quina) ?? { t0: t, t1: t, n: 0, r: 0, h: 0, mal: false };
    peces.set(quina, { t0: q.t0, t1: t, n: Math.max(q.n, n), r: Math.max(q.r, r), h: Math.max(q.h, h), mal: q.mal || mal });
  };
  const mira = (f: FxInstance): number => {
    const d = f as unknown as Dins;
    if (!d.eff) return 0;   // el rellotge de la màgia
    let suma = 0;
    for (const { c, mesh } of d.drawn) {
      const g = mesh?.geometry as THREE.InstancedBufferGeometry, m = mesh?.material as THREE.Material | undefined;
      if (!mesh?.visible || !m?.visible || !g.attributes.iPos) continue;
      const A = (k: string) => g.attributes[k].array as Float32Array, P = A('iPos'), S = A('iScale'), Q = A('iQuat'), C = A('iColor');
      if (!g.boundingSphere) g.computeBoundingSphere();
      const base = g.boundingSphere!.radius + g.boundingSphere!.center.length();
      let n = 0, r = 0, h = 0, mal = false;
      for (let i = 0; i < g.instanceCount; i++) {
        for (const [a, k] of [[P, 4], [S, 3], [Q, 4], [C, 4]] as const) for (let j = 0; j < k; j++) if (!Number.isFinite(a[i * 4 + j])) mal = true;
        const mida = Math.max(Math.abs(S[i * 4]), Math.abs(S[i * 4 + 1]), Math.abs(S[i * 4 + 2]));
        if (mida < 1e-4 || Math.max(C[i * 4], C[i * 4 + 1], C[i * 4 + 2], c.mat ? C[i * 4 + 3] : 0) < 0.004) continue;
        n++;
        p.set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2]);
        r = Math.max(r, Math.min(...centres.map(q => Math.hypot(p.x - q.x, p.z - q.z))) + base * mida);
        h = Math.max(h, p.y + base * mida);
      }
      if (n || mal) { apunta(clau(d.eff, c), n, r, h, mal); surten.add(d.eff.nom); }
      suma += n;
    }
    for (const { c, mesh } of d.ribbons) {
      if (!mesh?.visible) continue;
      const a = mesh.geometry.attributes.position.array as Float32Array, idx = mesh.geometry.index, fi = Math.min(mesh.geometry.drawRange.count, idx?.count ?? 0);
      let mal = false, r = 0, h = 0;
      for (let i = 0; i < fi; i++) {
        const j = idx!.getX(i) * 3;
        if (!Number.isFinite(a[j] + a[j + 1] + a[j + 2])) { mal = true; continue; }
        r = Math.max(r, Math.min(...centres.map(q => Math.hypot(a[j] - q.x, a[j + 2] - q.z)))); h = Math.max(h, a[j + 1]);
      }
      apunta(clau(d.eff, c), 1, r, h, mal); surten.add(d.eff.nom);
      suma++;
    }
    for (const k of d.children) suma += mira(k);
    return suma;
  };
  const efs = () => viu.flatMap(f => (f as unknown as Dins).eff ?? []), engegats = new Set(efs().map(e => e.nom));
  for (; t < LIMIT && viu.length; t += DT) {
    let n = 0;
    viu = viu.filter(f => { if (!f.update(DT)) { f.dispose(); return false; } n += mira(f); return true; });
    total = Math.max(total, n);
  }
  const queden = efs();
  for (const f of viu) f.dispose();
  return { arriba, peces, total, engegats, surten, queden };
}

export async function revisa(dir: string, nomes?: string): Promise<Revisio> {
  DIR = dir;
  vi.resetModules();
  const errors: string[] = [], avisos: string[] = [], files: Fila[] = [];
  const spells = Object.fromEntries(Object.entries(llegeix<Record<string, FxSpell>>('spells.json') ?? {}).filter(([t]) => !nomes || t === nomes)), mats = llegeix<Record<string, FxMaterial>>('materials.json') ?? {}, llums = llegeix<object>('lights.json');
  const { GAME_FX_TYPES } = await import('@/lib/three/bg3fx/spell');
  const { makeMaterial } = await import('@/lib/three/bg3fx/material');
  const falten = nomes ? [] : [...GAME_FX_TYPES].filter(t => !spells[t]);
  if (falten.length) errors.push(`no són a spells.json: ${falten.join(', ')}`);
  if (!llums) avisos.push('no hi ha lights.json: totes les llums surten com la normal (export_fx.py --llums)');

  // ── fitxers i materials, un sol cop cada un, amb les màgies que els fan servir
  const ambMat = new Map<string, { kind: string; malla: boolean; qui: Set<string> }>(), no = new Map<string, Set<string>>();
  const falta = (que: string, qui: string) => { if (!no.has(que)) no.set(que, new Set()); no.get(que)!.add(qui); };
  const visita = (nom: string, qui: string, vist: Set<string>): void => {
    if (vist.has(nom)) return;
    vist.add(nom);
    const e = llegeix<FxEffect>(`effects/${nom}.json`);
    if (!e) return falta(`effects/${nom}.json`, qui);
    for (const c of e.comps) {
      for (const m of [c.malla, c.emissor]) if (m && !fs.existsSync(fitxer(m))) falta(m, qui);
      for (const f of [c.mort, c.adjunt]) if (f) visita(f, qui, vist);
      if (!c.mat) continue;
      if (!mats[c.mat]) falta(`material ${c.mat}`, qui);
      const kind = { OverlayMaterial: 'overlay', Decal: 'decal', 'Ribbon 2.0': 'ribbon', Billboard: 'billboard', Model: 'model' }[c.tipus] ?? 'particle';
      const u = ambMat.get(c.mat) ?? { kind, malla: !!c.malla || kind === 'overlay', qui: new Set<string>() };
      u.qui.add(qui); ambMat.set(c.mat, u);
      if (kind === 'overlay' && !('Dynamic Parameters.Dynamic Value' in c.props)) falta(`«Dynamic Value» a la capa de ${nom} (exportació vella)`, qui);
    }
    for (const r of e.repartits ?? []) visita(r.nom, qui, vist);
  };
  const curt = (s: Set<string>) => [...s].slice(0, 5).join(', ') + (s.size > 5 ? ` i ${s.size - 5} més` : '');
  for (const [tipus, sp] of Object.entries(spells)) {
    if (!GAME_FX_TYPES.has(tipus)) continue;
    for (const [fase, f] of Object.entries(sp.fases)) {
      const actius = f.efectes.filter(e => e.actiu && !e.so);
      if (f.efectes.length && !actius.length && !f.efectes.every(e => e.so))
        avisos.push(`${tipus}: a «${fase}» no s'hi toca cap efecte (${[...new Set(f.efectes.map(e => (e as { motiu?: string }).motiu ?? '?'))].join('; ').slice(0, 160)})`);
      if (fase === 'estat' && !f.qui) avisos.push(`${tipus}: l'estat no diu qui el porta (exportació vella)`);
      for (const e of actius) visita(e.nom, tipus, new Set());
    }
  }
  const vells: string[] = [];
  for (const [nom, u] of [...ambMat].sort((a, b) => a[0].localeCompare(b[0]))) {
    const m = mats[nom];
    if (!m) continue;
    if (m.canal === undefined || !m.estat) vells.push(nom);
    for (const t of Object.values(m.tex)) if (t && !fs.existsSync(fitxer(t.f))) falta(t.f, [...u.qui][0]);
    const fm = makeMaterial(nom, m, u.kind as Parameters<typeof makeMaterial>[2], u.malla);
    const on = `${nom.replace(/^VFX_/, '')} (${curt(u.qui)})`;
    if (fm.generic) { errors.push(`material sense traduir: ${on} · ${m.font}`); continue; }
    if (/esborrany|reserva/i.test(fm.spec.font ?? '')) avisos.push(`material sense comprovar amb l'asm: ${on}`);
    // paràmetres que porta el material i que el nostre codi no llegeix
    const net = (k: string) => k.replace(/[^A-Za-z0-9_]/g, '_').replace(/__+/g, '_').replace(/^_/, '');
    const codi = (fm.spec.fragmentShader + (fm.spec.vertexChunk ?? '')).replace(/^\s*uniform[^;]*;/gm, '').replace(/__+/g, '_');
    const llegit = (k: string) => new RegExp(`\\b(?:u|pv|t)_${net(k)}\\b`).test(codi) || Object.keys(fm.spec.uniforms ?? {}).some(x => net(x.replace(/^(?:u|pv|t)_/, '')) === net(k));
    const nous = [...Object.entries(m.scalars), ...Object.entries(m.vectors), ...Object.entries(m.tex)].filter(([k, v]) => v && !DEL_MOTOR.test(k) && !REPASSATS.has(k) &&
      !(Array.isArray(v) && v.every(x => !x)) && !/Depth|DDB|Camera|ClipTest/i.test(k) && !llegit(k)).map(([k, v]) => `${k}=${typeof v === 'object' ? 'f' in v! ? path.basename((v as FxTex).f) : (v as number[]).join(' ') : v}`);
    if (nous.length) avisos.push(`paràmetres sense llegir a ${on}: ${nous.join(', ')}`);
  }
  if (vells.length) avisos.push(`${vells.length} materials sense «canal» ni «estat» (exportació vella): ${vells.slice(0, 3).join(', ')}…`);
  for (const [que, qui] of no) errors.push(`no hi és: ${que} (${curt(qui)})`);

  // ── cada màgia, tocada sencera
  const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
  cam.position.set(-7.6, 5, 0.4); cam.lookAt(0, 0.6, 3); cam.updateMatrixWorld();
  for (const tipus of Object.keys(spells).filter(t => GAME_FX_TYPES.has(t)).sort()) {
    const sp = spells[tipus], r = await toca(tipus, sp, cam).catch((e: Error) => { errors.push(`${tipus}: el reproductor falla: ${String(e.stack ?? e).split('\n').slice(0, 2).join(' ')}`); return null; });
    if (!r) continue;
    const fons = new Set([...sp.fases.superficie?.efectes ?? [], ...sp.fases.estat?.efectes ?? []].map(e => e.nom));
    const P = [...r.peces], acaba = Math.max(0, ...P.filter(([k]) => !fons.has(k.split(' · ')[0])).map(([, q]) => q.t1));
    files.push({ magia: tipus, bg3: sp.bg3, arriba: r.arriba, acaba, peces: r.total, radi: Math.max(0, ...P.map(([, q]) => q.r)), alt: Math.max(0, ...P.map(([, q]) => q.h)),
      detall: P.sort((a, b) => a[1].t0 - b[1].t0).map(([k, q]) => `${q.t0.toFixed(2)}–${q.t1.toFixed(2)} s · ${q.n} · ${q.r.toFixed(2)} m · ${q.h.toFixed(2)} m alt · ${k}`) });
    for (const [k, q] of P) {
      if (q.mal) errors.push(`${tipus}: posició o color sense sentit (NaN) a ${k}`);
      // els llampecs i resplendors de càmera del joc sí que fan desenes de metres
      if ((q.r > 14 || q.h > 14) && !/Flare|Sundog|Glow|Flash|Shape_|Refraction_Sphere/i.test(k)) avisos.push(`${tipus}: ${k} arriba a ${q.r.toFixed(0)} m i ${q.h.toFixed(0)} m d'alt`);
    }
    for (const e of r.queden) if (!fons.has(e.nom)) errors.push(`${tipus}: ${e.nom} no s'acaba (${LIMIT} s)`);
    if (acaba > r.arriba + 12) avisos.push(`${tipus}: encara es veu alguna peça ${(acaba - r.arriba).toFixed(0)} s després d'arribar`);
    for (const nom of r.engegats) {
      const comps = llegeix<FxEffect>(`effects/${nom}.json`)?.comps ?? [];
      if (!r.surten.has(nom) && comps.some(c => c.mat && c.tipus !== 'OverlayMaterial')) avisos.push(`${tipus}: ${nom} s'engega però no se'n veu cap peça`);
    }
    if (!P.length) errors.push(`${tipus}: no es veu res`);
  }
  return { errors, avisos, files };
}

const informe = (r: Revisio) => [
  `${r.files.length} màgies · ${r.errors.length} errors · ${r.avisos.length} avisos`, '',
  '| màgia | conjur | arriba (s) | acaba (s) | peces | radi (m) | alt (m) |', '|---|---|--:|--:|--:|--:|--:|',
  ...r.files.map(f => `| ${f.magia} | ${f.bg3} | ${f.arriba.toFixed(2)} | ${f.acaba.toFixed(1)} | ${f.peces} | ${f.radi.toFixed(1)} | ${f.alt.toFixed(1)} |`), '',
  ...r.errors.map(e => `- ERROR ${e}`), ...r.avisos.map(a => `- ! ${a}`), ''].join('\n');

// ─────────────────────────────────────────────────────────────────────────────────────────────────

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bg3fx-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** carpeta de mentida: una màgia sana i una altra amb un defecte de cada mena */
function mentida(): string {
  const fx = path.join(tmp, 'fx'), k = (x: number) => ({ k: [[0, x], [1, x]] });
  fs.mkdirSync(path.join(fx, 'effects'), { recursive: true }); fs.mkdirSync(path.join(fx, 'tex'));
  const ps = (nom: string, mat: string | undefined, props: object = {}, extra: object = {}) => ({ tipus: 'ParticleSystem', nom, t0: 0, t1: 1, pista: 0, mat, ...extra, props: {
    'Emitter.Type': 3, 'Coordinate Space': 1, 'Emitter.Behavior.Initial Particle Count': { r: [4, 4] }, 'Emitter.Behavior.Lifespan': k(0.5), 'Emitter.Behavior.Maximum Particle Count': 8, ...props } });
  const eff = (nom: string, comps: object[], extra: object = {}) =>
    fs.writeFileSync(path.join(fx, 'effects', nom + '.json'), JSON.stringify({ nom, lsfx: nom, durada: 1, bucle: false, fases: [], comps, ...extra }));
  const ones = 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Refraction_TwoSided_Procedural_Wave_01', anell = 'VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Refraction_Default_01';
  eff('bona', [ps('ones', 'M_bo')]);
  eff('trencada', [
    ps('perduda', 'M_no_hi_es'), ps('generic', 'M_sense_traduir'), ps('malla', 'M_bo', {}, { malla: 'fx/mesh/no.glb' }),
    ps('lluny', 'M_bo', { 'Emitter.Behavior.Emit Velocity Axis': [0, 0, -1], 'Emitter.Behavior.Initial Velocity': k(80) }), ps('nova', 'M_nou'),
  ]);
  eff('eterna', [ps('per_sempre', 'M_bo', { 'Emitter.Behavior.Infinite Lifespan': true }, { t1: 1e9 })], { durada: 1e9 });
  eff('invisible', [ps('zero', 'M_bo', { 'Emitter.Behavior.Initial Particle Count': { r: [0, 0] } })]);
  const mat = (font: string, m: object = {}) => ({ font, scalars: {}, vectors: {}, tex: {}, canal: 0, estat: {}, ...m });
  fs.writeFileSync(path.join(fx, 'materials.json'), JSON.stringify({
    M_bo: mat(ones), M_sense_traduir: mat('VFX_Familia_Que_No_Existeix_01'),
    M_nou: mat(anell, { scalars: { Opacity: 1, Parametre_Nou: 3 }, tex: { MaskTexture: { f: 'fx/tex/no_hi_es.png', srgb: false, actiu: true }, RefractionNormalMap: null }, canal: undefined }),
  }));
  fs.writeFileSync(path.join(fx, 'lights.json'), '{}');
  const e = (nom: string, x: object = {}) => ({ nom, actiu: true, ossos: [], ...x }), claus = { HUM_M: { llancar: { Cast: 0.5 } } };
  fs.writeFileSync(path.join(fx, 'spells.json'), JSON.stringify({
    vanish: { bg3: 'Target_Invisibility', claus, fases: { llancar: { camp: 'CastEffect', efectes: [e('bona')] } } },
    bless: { bg3: 'Target_Bless', claus, fases: {
      llancar: { camp: 'CastEffect', efectes: [e('trencada'), e('eterna'), e('invisible'), e('no_exportat')] },
      cop: { camp: 'HitEffect', efectes: [e('bona', { actiu: false, motiu: 'cap etiqueta' })] },
      estat: { camp: 'StatusEffect', efectes: [e('bona')] },
    } },
  }));
  return fx;
}

describe('revisió automàtica de les màgies', () => {
  it('troba cada mena de defecte i no es queixa de la màgia sana', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = await revisa(mentida()), tot = [...r.errors, ...r.avisos].join('\n');
    if (process.env.BG3FX_VEURE) console.log(informe(r));
    expect(r.files.map(f => f.magia)).toEqual(['bless', 'vanish']);
    for (const que of ['effects/no_exportat.json', 'material M_no_hi_es', 'fx/mesh/no.glb', 'fx/tex/no_hi_es.png', 'sense traduir: M_sense_traduir', 'eterna no s\'acaba'])
      expect(r.errors.join('\n'), que).toContain(que);
    for (const que of ['trencada · #3 ParticleSystem', 'invisible s\'engega però', 'Parametre_Nou=3', '1 materials sense «canal»', 'a «cop» no s\'hi toca cap efecte (cap etiqueta)', 'l\'estat no diu qui'])
      expect(r.avisos.join('\n'), que).toContain(que);
    expect(tot).not.toContain('vanish');
    const sana = r.files.find(f => f.magia === 'vanish')!;
    expect(sana.peces).toBe(4);
    expect(sana.acaba).toBeGreaterThan(1);
    expect(sana.acaba).toBeLessThan(4);
  }, 60_000);

  it.skipIf(!HI_ES)('les 36 màgies del joc', async () => {
    const una = process.env.BG3FX_MAGIA, r = await revisa(REAL, una);
    const text = informe(r) + (una ? r.files.flatMap(f => f.detall).join('\n') + '\n' : '');
    if (process.env.BG3FX_INFORME) fs.writeFileSync(process.env.BG3FX_INFORME, text);
    console.log(text);
    expect(r.errors).toEqual([]);
  }, 1_800_000);
});
