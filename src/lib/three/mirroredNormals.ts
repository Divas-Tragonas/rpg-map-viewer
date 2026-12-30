/**
 * Mode 3D: normals de les capes interiors de la roba (v7.29).
 *
 * BG3 guarda la base tangent de cada vèrtex com un quaternió (`NORMAL` xyzw del GR2) i el shader en treu la normal
 * multiplicada pel signe de w [V asm VFX_Model_..._CustomMask_3Layers_PolarUV_UVDistortion_01 FOR_0_vs l.92-118: o1 =
 * producte creuat × signe]. Les peces amb una capa interior (la faldilla de la túnica del mag: cada triangle repetit amb
 * l'ordre girat, vèrtexs propis) tenen aquests vèrtexs amb w negatiu: la normal hi mira cap endins. L'export de LSLib
 * (Divine → DAE → GLB) en perd el signe i la capa interior surt amb la normal de la de fora [V: 668 dels 4.259 triangles
 * de HUM_M_ARM_Robe_B_Wizard_Body_Mesh tenen les tres normals contra l'ordre del triangle, i cap vèrtex compartit amb la
 * resta]. Amb la normal girada, la capa de la invisibilitat (Fresnel) hi pintava un llençol blanc opac.
 *
 * Es refà el signe: els vèrtexs que només fan servir triangles amb les tres normals clarament en contra (< −0,3) es giren.
 * Les normals suavitzades d'una superfície normal no arriben mai a −0,3 als tres vèrtexs alhora; on un vèrtex és compartit
 * amb triangles que hi estan d'acord, no es toca [I].
 */
import * as THREE from 'three';

/** Gira les normals de les capes interiors d'una geometria. `m` = matriu de món de la malla (posicions quantitzades). Torna
 *  quants vèrtexs s'han girat. */
export function fixMirroredNormals(geo: THREE.BufferGeometry, m?: THREE.Matrix4): number {
  const P = geo.attributes.position, N = geo.attributes.normal;
  if (!P || !N) return 0;
  const idx = geo.index;
  const tri = idx ? idx.count : P.count;
  const at = (t: number) => (idx ? idx.getX(t) : t);
  const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3();
  const bad = new Uint8Array(P.count), good = new Uint8Array(P.count);
  let any = false;
  for (let t = 0; t + 2 < tri; t += 3) {
    const i0 = at(t), i1 = at(t + 1), i2 = at(t + 2);
    a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2);
    if (m) { a.applyMatrix4(m); b.applyMatrix4(m); c.applyMatrix4(m); }
    f.subVectors(b, a).cross(c.sub(a));
    const fl = f.length();
    if (!(fl > 0)) continue;
    let neg = 0, pos = 0;
    for (const i of [i0, i1, i2]) {
      n.fromBufferAttribute(N, i);
      if (nm) n.applyMatrix3(nm);
      const d = f.dot(n) / (fl * (n.length() || 1));
      if (d < -0.3) neg++; else if (d > 0) pos++;
    }
    const mark = neg === 3 ? bad : pos > 0 ? good : null;
    if (mark) { mark[i0] = mark[i1] = mark[i2] = 1; if (neg === 3) any = true; }
  }
  if (!any) return 0;
  let k = 0;
  for (let i = 0; i < P.count; i++) {
    if (!bad[i] || good[i]) continue;
    N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    k++;
  }
  if (k) N.needsUpdate = true;
  return k;
}
