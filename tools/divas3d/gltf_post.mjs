// node gltf_post.mjs in.glb out.glb --size 2048 [--cut Mat1,Mat2] [--anim]
// Post-procés comú: alphaMode MASK (0,5) i doble cara als materials --cut, neteja, meshopt i WebP.
// Amb --anim no es toquen les animacions (no es remostregen: els clips han de quedar exactes).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt, textureCompress, resample, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const [src, dst, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d; };
const size = Number(opt('--size', 2048));
const cut = new Set((opt('--cut', '') || '').split(',').filter(Boolean));
const isAnim = rest.includes('--anim');

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const doc = await io.read(src);
for (const m of doc.getRoot().listMaterials()) {
  if (cut.has(m.getName()) || m.getAlphaMode() === 'BLEND') {
    m.setAlphaMode('MASK'); m.setAlphaCutoff(0.5); m.setDoubleSided(true);
  }
}
const steps = [dedup(), prune({ keepLeaves: true, keepAttributes: true })];
if (!isAnim) steps.push(weld());
else steps.push(resample({ tolerance: 1e-5 }));
steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size] }));
steps.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await doc.transform(...steps);
await io.write(dst, doc);
const r = doc.getRoot();
console.log(JSON.stringify({ out: dst, meshes: r.listMeshes().length, materials: r.listMaterials().map(m => [m.getName(), m.getAlphaMode()]), anims: r.listAnimations().length }));
