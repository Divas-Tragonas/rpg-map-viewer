/**
 * Mode 3D (v6.45): l'arma a la mà dels models.
 *
 * Dues peces:
 *  1. **On és el puny** (`findGrip`): es busca a l'esquelet, sense dependre dels noms de BG3, la base
 *     de l'índex i la del dit petit (o l'anular) de cada mà. L'os de la mà és el seu antecessor comú;
 *     el puny és entre les dues bases i l'eix de l'arma va del dit petit a l'índex (la fulla surt pel
 *     costat del polze, com quan s'agafa una espasa). Sense dits (models simples), l'os «hand»/«wrist».
 *     Es calcula a la posa de repòs (abans que el mixer mogui res) i es desa relatiu a l'os de la mà:
 *     a partir d'aquí l'arma segueix l'animació sola.
 *  2. **L'arma** (`makeWeapon`): una arma del catàleg (GLB tret del joc, si n'hi ha) o, si no, una
 *     de feta aquí amb geometria senzilla i materials PBR (acer, fusta, cuir). Totes es modelen igual:
 *     el puny a l'origen, la fulla cap a +Y, el tall cap a +X; 1 unitat = 1 m per a un humà d'1,8 m.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponKind } from './attackFx';

export type Hand = 'dreta' | 'esquerra';

// ── 1. El puny ────────────────────────────────────────────────────────────────────────────────

const RIGHT = /(right|(^|[^a-z])r([^a-z]|$))/i;
const LEFT = /(left|(^|[^a-z])l([^a-z]|$))/i;

function sideOf(name: string): Hand | null {
  const n = name.replace(/^mixamorig:?/i, '');
  if (/right/i.test(n)) return 'dreta';
  if (/left/i.test(n)) return 'esquerra';
  if (RIGHT.test(n)) return 'dreta';
  if (LEFT.test(n)) return 'esquerra';
  return null;
}

function depth(o: THREE.Object3D): number {
  let d = 0;
  for (let p = o.parent; p; p = p.parent) d++;
  return d;
}

function isBone(o: THREE.Object3D): boolean {
  return (o as THREE.Bone).isBone === true;
}

/** Os més amunt de l'arbre (menys profund) que compleix la condició, d'un costat. */
function topBone(root: THREE.Object3D, side: Hand, re: RegExp, not?: RegExp): THREE.Object3D | null {
  let best: THREE.Object3D | null = null, bd = Infinity;
  root.traverse(o => {
    if (!isBone(o) || !re.test(o.name) || (not && not.test(o.name)) || /fx|dummy|ik|pole|target/i.test(o.name)) return;
    if (sideOf(o.name) !== side) return;
    const d = depth(o);
    if (d < bd) { best = o; bd = d; }
  });
  return best;
}

function commonAncestor(a: THREE.Object3D, b: THREE.Object3D): THREE.Object3D | null {
  const up = new Set<THREE.Object3D>();
  for (let p = a.parent; p; p = p.parent) up.add(p);
  for (let p = b.parent; p; p = p.parent) if (up.has(p)) return p;
  return null;
}

export interface Grip {
  /** Os on va l'arma. */
  bone: THREE.Object3D;
  /** Transformació del puny (marc de l'arma) relativa a l'os, amb l'escala del model. */
  local: THREE.Matrix4;
  /** Com s'ha trobat (per al diagnòstic de /dev). */
  how: 'dits' | 'os de la mà';
}

const FINGER = /finger|index|middle|ring|pinky|little|thumb|dit/i;

/**
 * El puny d'una mà, a la posa actual (cal cridar-ho abans d'animar: posa de repòs). `root` és el
 * contenidor del model (el de `ModelInstance.root`); `height` l'alçada del model en aquest espai, per
 * fer l'arma a la seva mida.
 */
export function findGrip(root: THREE.Object3D, side: Hand, height: number): Grip | null {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const pos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv);
  const s = Math.max(0.3, height) / 1.8;
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  let bone: THREE.Object3D | null = null;
  let grip: THREE.Vector3;
  let how: Grip['how'];
  const index = topBone(root, side, /index|pointer/i);
  const pinky = topBone(root, side, /pinky|little/i) ?? topBone(root, side, /ring/i) ?? topBone(root, side, /middle/i);
  if (index && pinky && index !== pinky) {
    bone = commonAncestor(index, pinky);
    if (!bone || !isBone(bone)) bone = index.parent;
    if (!bone) return null;
    const pi = pos(index), pp = pos(pinky), pw = pos(bone);
    const mid = pi.clone().add(pp).multiplyScalar(0.5);
    Y.subVectors(pi, pp);
    // Cap als dits: de l'os de la mà als artells; si l'os de la mà és l'avantbraç (models senzills), igual.
    X.subVectors(mid, pw);
    // Si l'índex continua, la direcció del dit és més fiable que la del canell.
    const next = index.children.find(isBone);
    if (next) {
      const dirF = pos(next).sub(pi);
      if (dirF.lengthSq() > 1e-8) X.copy(dirF);
    }
    how = 'dits';
    grip = mid.addScaledVector(X.clone().normalize(), 0.035 * s);
  } else {
    bone = topBone(root, side, /hand|wrist|palm/i, FINGER);
    if (!bone) return null;
    const pw = pos(bone);
    const parent = bone.parent && isBone(bone.parent) ? pos(bone.parent) : pw.clone().add(new THREE.Vector3(side === 'dreta' ? -1 : 1, 0, 0));
    X.subVectors(pw, parent);
    Y.set(0, 1, 0);
    how = 'os de la mà';
    grip = pw.addScaledVector(X.clone().normalize(), 0.08 * s);
  }
  if (X.lengthSq() < 1e-10 || Y.lengthSq() < 1e-10) return null;
  // Base ortonormal: Y (eix de l'arma) mana; X (tall) perpendicular; Z = X × Y.
  Y.normalize();
  X.addScaledVector(Y, -X.dot(Y));
  if (X.lengthSq() < 1e-8) X.set(1, 0, 0).addScaledVector(Y, -Y.x);
  X.normalize();
  Z.crossVectors(X, Y).normalize();
  const w = new THREE.Matrix4().makeBasis(X, Y, Z).scale(new THREE.Vector3(s, s, s)).setPosition(grip);
  const boneRel = rootInv.clone().multiply(bone.matrixWorld);
  const local = boneRel.invert().multiply(w);
  return { bone, local, how };
}

// ── 2. L'arma ─────────────────────────────────────────────────────────────────────────────────

type Part = 'metall' | 'fosc' | 'fusta' | 'cuir' | 'or' | 'corda';

let mats: Record<Part, THREE.MeshStandardMaterial> | null = null;
function materials(): Record<Part, THREE.MeshStandardMaterial> {
  if (!mats) {
    mats = {
      metall: new THREE.MeshStandardMaterial({ name: 'arma:metall', color: 0xc6c9cf, metalness: 0.85, roughness: 0.32 }),
      fosc: new THREE.MeshStandardMaterial({ name: 'arma:ferro', color: 0x5d6168, metalness: 0.8, roughness: 0.5 }),
      fusta: new THREE.MeshStandardMaterial({ name: 'arma:fusta', color: 0x6e4a2c, metalness: 0, roughness: 0.78 }),
      cuir: new THREE.MeshStandardMaterial({ name: 'arma:cuir', color: 0x3a2618, metalness: 0, roughness: 0.85 }),
      or: new THREE.MeshStandardMaterial({ name: 'arma:llautó', color: 0xb08a3e, metalness: 0.9, roughness: 0.38 }),
      corda: new THREE.MeshStandardMaterial({ name: 'arma:corda', color: 0xd9cfb4, metalness: 0, roughness: 0.9 }),
    };
  }
  return mats;
}

type Geo = THREE.BufferGeometry;
const at = (g: Geo, x: number, y: number, z = 0): Geo => g.translate(x, y, z);

/** Fulla: prisma de secció rombal (tall a ±X), de `y0` a `y0 + len`, que s'aprima fins a la punta. */
function blade(len: number, width: number, thick: number, y0: number, tip = 0.18, curve = 0): Geo {
  const shape = new THREE.Shape();
  const tipLen = len * tip;
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2 + curve, len - tipLen);
  shape.lineTo(curve * 1.3, len);
  shape.lineTo(-width / 2 + curve, len - tipLen * 0.6);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.45, bevelSize: Math.min(width * 0.35, 0.012), bevelSegments: 1, steps: 1 });
  g.translate(0, y0, -thick / 2);
  return g;
}

function cyl(r0: number, r1: number, len: number, y0: number, seg = 10): Geo {
  return at(new THREE.CylinderGeometry(r1, r0, len, seg), 0, y0 + len / 2);
}
function box(w: number, h: number, d: number, x: number, y: number, z = 0): Geo {
  return at(new THREE.BoxGeometry(w, h, d), x, y, z);
}
function ball(r: number, y: number, seg = 10): Geo {
  return at(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), 0, y);
}

/** Geometria d'una arma per parts (materials). Puny a l'origen, fulla cap a +Y, tall cap a ±X. */
function parts(kind: WeaponKind): Partial<Record<Part, Geo[]>> {
  switch (kind) {
    case 'espasa': return {
      metall: [blade(0.78, 0.05, 0.008, 0.1)],
      or: [box(0.2, 0.025, 0.03, 0, 0.09), ball(0.028, -0.11)],
      cuir: [cyl(0.016, 0.016, 0.18, -0.09)],
    };
    case 'espasa_gran': return {
      metall: [blade(1.12, 0.065, 0.01, 0.16)],
      or: [box(0.3, 0.03, 0.035, 0, 0.15), ball(0.034, -0.2)],
      cuir: [cyl(0.018, 0.018, 0.34, -0.18)],
    };
    case 'cimitarra': return {
      metall: [blade(0.72, 0.055, 0.008, 0.1, 0.25, 0.09)],
      or: [box(0.13, 0.02, 0.03, 0, 0.09), ball(0.024, -0.1)],
      cuir: [cyl(0.016, 0.016, 0.17, -0.08)],
    };
    case 'daga': return {
      metall: [blade(0.24, 0.035, 0.006, 0.07, 0.3)],
      fosc: [box(0.09, 0.016, 0.025, 0, 0.065), ball(0.018, -0.07)],
      cuir: [cyl(0.014, 0.014, 0.12, -0.06)],
    };
    case 'destral': {
      const head = new THREE.Shape();
      head.moveTo(0, -0.03); head.lineTo(0.06, -0.05); head.quadraticCurveTo(0.17, -0.09, 0.18, -0.02);
      head.lineTo(0.18, 0.1); head.quadraticCurveTo(0.17, 0.15, 0.06, 0.1); head.lineTo(0, 0.07); head.closePath();
      const hg = new THREE.ExtrudeGeometry(head, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 1 });
      hg.translate(0, 0.42, -0.01);
      return { fusta: [cyl(0.017, 0.015, 0.62, -0.12)], metall: [hg], fosc: [box(0.05, 0.1, 0.045, -0.005, 0.47)] };
    }
    case 'destral_gran': {
      const head = new THREE.Shape();
      head.moveTo(0, -0.05); head.lineTo(0.08, -0.1); head.quadraticCurveTo(0.26, -0.18, 0.27, -0.03);
      head.lineTo(0.27, 0.15); head.quadraticCurveTo(0.26, 0.28, 0.08, 0.17); head.lineTo(0, 0.12); head.closePath();
      const a = new THREE.ExtrudeGeometry(head, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.006, bevelSegments: 1 });
      a.translate(0, 0.82, -0.012);
      const b = a.clone().scale(-1, 1, 1);
      return { fusta: [cyl(0.022, 0.019, 1.15, -0.25)], metall: [a, b], fosc: [box(0.06, 0.18, 0.06, 0, 0.86)] };
    }
    case 'maça': return {
      fusta: [cyl(0.017, 0.016, 0.5, -0.1)],
      fosc: [ball(0.06, 0.45, 12), ...[0, 1, 2, 3, 4, 5].map(i => {
        const f = box(0.03, 0.1, 0.012, 0.065, 0.45);
        return f.rotateY((i / 6) * Math.PI * 2 + 0.3).translate(0, 0, 0);
      })],
      cuir: [cyl(0.019, 0.019, 0.14, -0.06)],
    };
    case 'martell': return {
      fusta: [cyl(0.02, 0.018, 0.8, -0.2)],
      fosc: [at(new THREE.BoxGeometry(0.22, 0.11, 0.11), 0.02, 0.62)],
      cuir: [cyl(0.022, 0.022, 0.2, -0.12)],
    };
    case 'llança': case 'javelina': {
      const len = kind === 'llança' ? 1.75 : 1.15;
      return {
        fusta: [cyl(0.016, 0.014, len, -len * 0.42)],
        metall: [blade(0.2, 0.05, 0.01, len * 0.58 - 0.02, 0.55)],
        cuir: [cyl(0.019, 0.019, 0.16, -0.08)],
      };
    }
    case 'alabarda': return {
      fusta: [cyl(0.018, 0.016, 1.85, -0.7)],
      metall: [blade(0.32, 0.05, 0.01, 1.1, 0.4), at(blade(0.22, 0.05, 0.01, 0, 0.3, 0.06).rotateZ(-Math.PI / 2), 0.02, 1.05)],
      fosc: [box(0.04, 0.12, 0.04, 0, 1.06)],
    };
    case 'basto': return {
      fusta: [cyl(0.022, 0.017, 1.65, -0.7), ball(0.035, 0.97, 10)],
      cuir: [cyl(0.024, 0.024, 0.14, -0.06)],
    };
    case 'garrot': return {
      fusta: [cyl(0.02, 0.05, 0.62, -0.1), ball(0.05, 0.52, 8)],
    };
    case 'arc': {
      // Dues pales corbes (fusta) amb la corda darrere (−X, cap a l'arquer).
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.11, 0.62, 0), new THREE.Vector3(0.1, 0.3, 0), new THREE.Vector3(0.015, 0, 0));
      const up = new THREE.TubeGeometry(curve, 16, 0.013, 6, false);
      const dn = up.clone().scale(1, -1, 1);
      const str = new THREE.CylinderGeometry(0.0025, 0.0025, 1.24, 4).translate(-0.11, 0, 0);
      return { fusta: [up, dn], cuir: [cyl(0.02, 0.02, 0.12, -0.06)], corda: [str] };
    }
    case 'ballesta': return {
      // El canó va cap als dits (+X), dalt del puny.
      fusta: [at(new THREE.BoxGeometry(0.5, 0.045, 0.04), 0.12, 0.07), box(0.05, 0.13, 0.04, -0.01, 0)],
      fosc: [at(new THREE.BoxGeometry(0.03, 0.03, 0.42), 0.34, 0.1)],
      corda: [at(new THREE.CylinderGeometry(0.002, 0.002, 0.4, 4).rotateX(Math.PI / 2), 0.22, 0.1)],
    };
    case 'fona': return {
      cuir: [at(new THREE.SphereGeometry(0.03, 8, 6).scale(1, 0.6, 1), 0, -0.32)],
      corda: [cyl(0.003, 0.003, 0.32, -0.32, 4)],
    };
    case 'escut': return {
      fusta: [at(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 20).rotateZ(Math.PI / 2), -0.05, 0)],
      fosc: [at(new THREE.SphereGeometry(0.06, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2), 0.07, 0),
        at(new THREE.TorusGeometry(0.28, 0.012, 6, 24).rotateY(Math.PI / 2), -0.05, 0)],
    };
  }
}

const geoCache = new Map<string, Partial<Record<Part, Geo>>>();

/** Arma feta aquí (geometria compartida; els materials, compartits entre totes les armes). */
export function makeWeapon(kind: WeaponKind): THREE.Object3D {
  let g = geoCache.get(kind);
  if (!g) {
    g = {};
    for (const [k, list] of Object.entries(parts(kind)) as [Part, Geo[]][]) {
      const norm = list.map(x => (x.index ? x.toNonIndexed() : x));
      for (const x of norm) x.deleteAttribute('uv');
      g[k] = mergeGeometries(norm, false) ?? undefined;
    }
    geoCache.set(kind, g);
  }
  const m = materials();
  const grp = new THREE.Group();
  grp.name = `arma:${kind}`;
  for (const [k, geo] of Object.entries(g) as [Part, Geo][]) {
    const mesh = new THREE.Mesh(geo, m[k]);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    grp.add(mesh);
  }
  return grp;
}

/** On va cada arma: l'arc a l'esquerra (la dreta tiba la corda); la resta a la dreta. */
export function handFor(kind: WeaponKind): Hand {
  return kind === 'arc' || kind === 'escut' ? 'esquerra' : 'dreta';
}

/** Projectil d'una arma a distància (fletxa, virot, pedra) o la mateixa arma si es llança. */
export function makeProjectile(kind: WeaponKind): THREE.Object3D {
  if (kind === 'arc' || kind === 'ballesta') {
    const len = kind === 'arc' ? 0.72 : 0.38;
    const m = materials();
    const grp = new THREE.Group();
    // Fletxa al llarg de +Z (cap on vola).
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, len, 5).rotateX(Math.PI / 2), m.fusta);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.05, 6).rotateX(Math.PI / 2).translate(0, 0, len / 2 + 0.02), m.fosc);
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.03, 0.08).translate(0, 0, -len / 2 + 0.05), m.corda);
    const fl2 = fl.clone(); fl2.rotation.z = Math.PI / 2;
    grp.add(shaft, tip, fl, fl2);
    grp.userData.ownGeometry = true;   // geometria pròpia: s'allibera en acabar el vol
    return grp;
  }
  if (kind === 'fona') return new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), materials().fosc);
  // Llançada: l'arma mateixa, amb la punta cap a +Z.
  const w = makeWeapon(kind);
  w.rotation.x = Math.PI / 2;
  const g = new THREE.Group();
  g.add(w);
  return g;
}
