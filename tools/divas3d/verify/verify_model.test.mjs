// node --test verify/   — proves de verify_model.mjs amb models sintètics (no cal el joc).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { verifyModel } from './verify_model.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify3d-'));

/** Una tira vertical de 1,8 m (2 ossos: Pelvis i Skirt) i una llibreria amb clips. */
async function build({ skirtAnimated = true, deathDrop = 0, weightSum = 1, color, clothRoot = false } = {}) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const pelvis = doc.createNode('Pelvis');
  const skirt = doc.createNode('Skirt').setTranslation([0, 0.9, 0]);
  // clothRoot: l'os de la roba no penja de la pelvis (com els ossos de simulació que BG3 mou amb física)
  if (!clothRoot) pelvis.addChild(skirt);
  const pos = [], J = [], W = [], idx = [];
  for (let i = 0; i <= 6; i++) for (const x of [-0.2, 0.2]) {
    const y = i * 0.3;
    pos.push(x, y, 0);
    const toSkirt = y >= 0.9;
    J.push(toSkirt ? 1 : 0, 0, 0, 0); W.push(weightSum, 0, 0, 0);
  }
  for (let i = 0; i < 6; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint16Array(J)).setBuffer(buf))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(W)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buf));
  if (color) prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(color(pos.length / 3))).setBuffer(buf));
  prim.setMaterial(doc.createMaterial('HUM_M_NKD_Body'));
  const ibm = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.9, 0, 1]);
  const skin = doc.createSkin().addJoint(pelvis).addJoint(skirt).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
  const body = doc.createNode('Body_Mesh').setMesh(doc.createMesh('Body_Mesh').addPrimitive(prim)).setSkin(skin);
  const scene = doc.createScene().addChild(pelvis).addChild(body);
  if (clothRoot) scene.addChild(skirt);
  const file = path.join(tmp, `m${Math.random().toString(36).slice(2)}.glb`);
  await new NodeIO().write(file, doc);

  // llibreria d'animacions: idle mou la pelvis; death la baixa deathDrop m
  const adoc = new Document();
  const abuf = adoc.createBuffer();
  const ap = adoc.createNode('Pelvis'), as = adoc.createNode('Skirt').setTranslation([0, 0.9, 0]);
  if (clothRoot) adoc.createScene().addChild(ap).addChild(as); else { ap.addChild(as); adoc.createScene().addChild(ap); }
  const clip = (name, node, path_, vals) => {
    const s = adoc.createAnimationSampler()
      .setInput(adoc.createAccessor().setType('SCALAR').setArray(new Float32Array([0, 1])).setBuffer(abuf))
      .setOutput(adoc.createAccessor().setType(path_ === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(vals)).setBuffer(abuf));
    return adoc.createAnimation(name).addSampler(s).addChannel(adoc.createAnimationChannel().setTargetNode(node).setTargetPath(path_).setSampler(s));
  };
  clip('idle', ap, 'translation', [0, 0, 0, 1.2, 0, 0]);
  if (skirtAnimated) clip('walk', as, 'translation', [0, 0.9, 0, 0, 0.9, 0.01]);
  clip('death', ap, 'translation', [0, 0, 0, 0, -deathDrop, 0]);
  const afile = file.replace('.glb', '.anims.glb');
  await new NodeIO().write(afile, adoc);
  return { file, afile };
}

const plan = (objects) => ({ parts: [{ slot: 'Body', bounds: ['-0.2 0 0', '0.2 1.8 0'], objects }], materials: {} });
const level = (r, c) => r.checks.filter(x => x.check === c).map(x => x.level);

test('un model correcte passa', async () => {
  const { file, afile } = await build();
  const r = await verifyModel(file, { plan: plan([{ object: 'HUM.Body_Mesh.0', lod: 0, material: 'm' }]), anims: afile });
  assert.deepEqual(level(r, 'peces'), ['OK']);
  assert.ok(level(r, 'caixa').every(l => l === 'OK'));
  assert.equal(r.checks.find(c => c.check === 'estirament').level, 'OK');
  assert.equal(r.checks.find(c => c.check === 'terra').level, 'OK');
});

test('una malla del joc que falta al GLB és un error', async () => {
  const { file } = await build();
  const r = await verifyModel(file, { plan: plan([{ object: 'HUM.Body_Mesh.0', lod: 0, material: 'm' }, { object: 'HUM.Hands_Mesh.1', lod: 0, material: 'm' }]) });
  assert.deepEqual(level(r, 'peces'), ['ERROR']);
  assert.match(r.checks.find(c => c.check === 'peces').data[0], /Hands_Mesh/);
});

test('la roba que es queda enrere (estirada) i la mort que travessa el terra es detecten', async () => {
  const { file, afile } = await build({ deathDrop: 0.5, clothRoot: true, skirtAnimated: false });
  const r = await verifyModel(file, { anims: afile });
  assert.equal(r.checks.find(c => c.check === 'estirament').level, 'ERROR');   // idle mou la pelvis 1,2 m; la faldilla no
  assert.ok(r.checks.some(c => c.check === 'pesos' && c.level === 'AVÍS'));   // ossos que cap clip mou
  assert.ok(r.checks.some(c => c.check === 'terra' && c.level === 'ERROR' && /death/.test(c.msg)));
});

test('pesos que no sumen 1', async () => {
  const { file } = await build({ weightSum: 0.7 });
  const r = await verifyModel(file, {});
  assert.deepEqual(level(r, 'pesos'), ['ERROR']);
});

test('cos visible sota l\'equip (canal G de la màscara)', async () => {
  // tots els vèrtexs marcats com a peus (0x96) i una bota que declara «feet»
  const { file } = await build({ color: n => Array.from({ length: n }, () => [0, 0x96 / 255, 0, 1]).flat() });
  const p = plan([]);
  p.parts.push({ slot: 'Boots', objects: [], vertex_color_mask_slots: ['feet'] });
  const r = await verifyModel(file, { plan: p });
  assert.deepEqual(level(r, 'mascara'), ['ERROR']);
});

test('un GLB optimitzat (meshopt + quantitzat, com els de assets3d) dona les mateixes xifres', async () => {
  const { quantize } = await import('@gltf-transform/functions');
  const { file, afile } = await build();
  const io = new NodeIO();
  const doc = await io.read(file);
  await doc.transform(quantize({ quantizePosition: 14, quantizeWeight: 8 }));
  const q = file.replace('.glb', '.q.glb');
  await io.write(q, doc);
  const acc = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('WEIGHTS_0');
  assert.ok(!(acc.getArray() instanceof Float32Array));   // de debò quantitzat
  const r = await verifyModel(q, { anims: afile });
  assert.ok(Math.abs(r.height - 1.8) < 0.01, `alçada ${r.height}`);
  assert.deepEqual(level(r, 'pesos'), ['OK']);
  assert.deepEqual(level(r, 'bind'), ['OK']);   // la desquantització va plegada a les IBM: no és un error
});

test('un os amb un altre eix de repòs que a les animacions (com si Blender l\'hagués girat) és un error', async () => {
  const { file, afile } = await build();
  const io = new NodeIO();
  const doc = await io.read(file);
  const skirt = doc.getRoot().listNodes().find(n => n.getName() === 'Skirt');
  skirt.setRotation([0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)]);   // 45° al voltant de Y
  const f2 = file.replace('.glb', '.rot.glb');
  await io.write(f2, doc);
  const ok = await verifyModel(file, { anims: afile });
  assert.deepEqual(level(ok, 'esquelet'), ['OK']);
  assert.deepEqual(level(ok, 'bind'), ['OK']);
  const r = await verifyModel(f2, { anims: afile });
  assert.deepEqual(level(r, 'esquelet'), ['ERROR']);
  assert.equal(r.checks.find(c => c.check === 'esquelet').data[0].os, 'Skirt');
});
