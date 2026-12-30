import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fixMirroredNormals } from '../three/mirroredNormals';

/** dos quads al pla z = 0: el de fora (ordre cap a +z, normal +z) i la capa interior repetida amb l'ordre girat i la normal
 *  que l'export hi deixa (+z, la de fora) */
function layered(shareVertex = false): THREE.BufferGeometry {
  const p = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, /* capa interior */ 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
  const n = Array.from({ length: 8 }, () => [0, 0, 1]).flat();
  const idx = [0, 1, 2, 0, 2, 3, /* girat */ 4, 6, 5, 4, 7, 6];
  if (shareVertex) idx[8] = 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  return g;
}

describe('fixMirroredNormals', () => {
  it('gira la normal de la capa interior i deixa la de fora', () => {
    const g = layered();
    expect(fixMirroredNormals(g)).toBe(4);
    const z = (i: number) => g.attributes.normal.getZ(i);
    expect([0, 1, 2, 3].map(z)).toEqual([1, 1, 1, 1]);
    expect([4, 5, 6, 7].map(z)).toEqual([-1, -1, -1, -1]);
  });
  it('no toca un vèrtex compartit amb un triangle que hi està d’acord', () => {
    const g = layered(true);
    fixMirroredNormals(g);
    expect(g.attributes.normal.getZ(1)).toBe(1);
  });
  it('una malla normal no canvia', () => {
    const g = new THREE.SphereGeometry(1, 16, 8);
    expect(fixMirroredNormals(g)).toBe(0);
  });
  it('fa servir la matriu de la malla (posicions quantitzades amb escala no uniforme)', () => {
    const g = layered();
    expect(fixMirroredNormals(g, new THREE.Matrix4().makeScale(0.001, 3, 2))).toBe(4);
  });
});
