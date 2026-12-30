/**
 * Mode 3D: roba simulada (v6.78) d'un model, a three.js. Les dades són al catàleg (`CatalogModel.roba`, fetes per
 * `tools/divas3d/build_cloth.mjs`) i el solver és `cloth.mjs` (pur, el mateix que verifica el pipeline).
 *
 * Per a cada peça (p. ex. la falda del hobgoblin): la malla visible fa la pell normal al shader i després s'hi
 * barreja la part de la roba, `pell · α + clothPos` (α estàtic, clothPos cada fotograma a l'espai local de la
 * malla). Apagada (qualitat baixa, lluny de la càmera, `?cloth=0`), el shader torna a la pell sola: els pesos de
 * la v6.71.
 */
import * as THREE from 'three';
import { assetUrl } from './catalog';
import { createCloth, stepCloth, renderCloth, clothBlend, prepareCloth, type ClothData, type ClothState } from './cloth.mjs';

const cache = new Map<string, Promise<ClothData | null>>();

/** Dades de roba d'un model (una sola descàrrega per fitxer); null si no n'hi ha o falla. */
export function loadClothData(rel: string): Promise<ClothData | null> {
  let p = cache.get(rel);
  if (!p) {
    p = fetch(assetUrl(rel)).then(r => (r.ok ? r.json() : null)).then(d => (d ? prepareCloth(d as ClothData) : null))
      .catch(err => { console.warn('[3D] roba: no s\'ha pogut carregar', rel, err); return null; });
    cache.set(rel, p);
  }
  return p;
}

interface Piece {
  mesh: THREE.SkinnedMesh;
  st: ClothState;
  pos: THREE.BufferAttribute;
  on: { value: number };
}

/**
 * Afegeix al shader (pell i ombra) la barreja amb la roba. Un material que ja la porta (compartit entre peces o entre models
 * del mateix GLB) no es torna a tocar: dues vegades, el shader declarava els atributs dos cops i no compilava (la peça
 * desapareixia). Torna l'interruptor que fa servir el shader. Les capes dels efectes (bg3fx OverlayMaterial) també el
 * necessiten: pinten la mateixa malla un altre cop i, sense, anaven a la pell sola mentre la roba visible era a un altre lloc.
 */
export function patch(mat: THREE.Material, on: { value: number }): { value: number } {
  const had = mat.userData.clothOn as { value: number } | undefined;
  if (had) return had;
  mat.userData.clothOn = on;
  const prev = mat.onBeforeCompile?.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.clothOn = on;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float clothAlpha;\nattribute vec3 clothPos;\nuniform float clothOn;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n\ttransformed = mix(transformed, transformed * clothAlpha + clothPos, clothOn);');
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (key ? key() : '') + '|roba';
  mat.needsUpdate = true;
  return on;
}

export class ClothRig {
  private pieces: Piece[] = [];
  private bones: THREE.Object3D[] = [];
  private bw: Float64Array;
  private inv = new THREE.Matrix4();
  private skin0 = new THREE.Matrix4();
  private rest0 = new THREE.Matrix4();
  private active = true;
  /** Passos de solver del darrer `update` (banc de proves). */
  steps = 0;

  constructor(readonly data: ClothData, inner: THREE.Object3D) {
    const byName = new Map<string, THREE.Object3D>();
    inner.traverse(o => { if (!byName.has(o.name)) byName.set(o.name, o); });
    this.bones = data.bones.map(b => byName.get(b.name)!);
    if (this.bones.some(b => !b)) throw new Error(`roba ${data.model}: falten ossos (${data.bones.filter((_, k) => !this.bones[k]).map(b => b.name).join(', ')})`);
    this.bw = new Float64Array(data.bones.length * 16);
    this.rest0.fromArray(Array.from(data.bones[0].restInv));
    for (const piece of data.peces) {
      let mesh: THREE.SkinnedMesh | null = null;
      inner.traverse(o => { if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh && (o.name === piece.malla || (o as THREE.Mesh).geometry?.name === piece.malla || o.parent?.name === piece.malla)) mesh = o as THREE.SkinnedMesh; });
      const m = mesh as THREE.SkinnedMesh | null;
      if (!m) { console.warn(`[3D] roba ${data.model}: no trobo la malla ${piece.malla}`); continue; }
      if (m.geometry.attributes.position.count !== piece.n) {
        console.warn(`[3D] roba ${data.model}: ${piece.malla} té ${m.geometry.attributes.position.count} vèrtexs i les dades ${piece.n} (cal refer build_cloth)`);
        continue;
      }
      // geometria pròpia (la del GLB es comparteix entre clons): atributs de la roba per instància
      m.geometry = m.geometry.clone();
      m.geometry.setAttribute('clothAlpha', new THREE.BufferAttribute(clothBlend(data, piece), 1));
      const pos = new THREE.BufferAttribute(new Float32Array(piece.n * 3), 3);
      pos.setUsage(THREE.DynamicDrawUsage);
      m.geometry.setAttribute('clothPos', pos);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const on = (mats.find(x => x.userData.clothOn)?.userData.clothOn as { value: number } | undefined) ?? { value: 0 };
      for (const mat of mats) patch(mat, on);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      patch(depth, on);
      m.customDepthMaterial = depth;
      this.pieces.push({ mesh: m, st: createCloth(data, piece), pos, on });
    }
  }

  get ok(): boolean { return this.pieces.length > 0; }

  /**
   * Un fotograma: després del mixer. `on` = es veu prou a prop i amb qualitat alta; apagada, la pell sola i, en
   * tornar, es reinicia a la posa (no arrossega l'estat d'abans). `root` = l'arrel del token (per refrescar les
   * matrius de món dels ossos abans de llegir-les).
   */
  update(dt: number, on: boolean, root: THREE.Object3D): void {
    this.steps = 0;
    if (!on) {
      if (this.active) { for (const p of this.pieces) { p.on.value = 0; p.st.ready = false; } this.active = false; }
      return;
    }
    this.active = true;
    root.updateMatrixWorld(true);
    for (let k = 0; k < this.bones.length; k++) this.bw.set(this.bones[k].matrixWorld.elements, k * 16);
    // escala del token: la de la pell d'un os (món · repòs⁻¹). La de la malla no serveix: el GLB optimitzat hi
    // posa la de la quantització de les posicions.
    this.skin0.fromArray(this.bones[0].matrixWorld.elements).multiply(this.rest0);
    const scale = Math.cbrt(Math.abs(this.skin0.determinant())) || 1;
    for (const p of this.pieces) {
      this.steps += stepCloth(p.st, this.bw, dt, { scale });
      this.inv.copy(p.mesh.matrixWorld).invert();
      renderCloth(p.st, p.pos.array as Float32Array, this.inv.elements);
      p.pos.needsUpdate = true;
      p.on.value = 1;
    }
  }

  dispose(): void {
    for (const p of this.pieces) { p.mesh.geometry.dispose(); (p.mesh.customDepthMaterial as THREE.Material | undefined)?.dispose(); }
  }
}
