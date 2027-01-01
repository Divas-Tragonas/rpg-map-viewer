/**
 * Parets i portes amb relleu dels mapes de caselles (v7.11).
 *
 * - **Paret**: un cub de mitja casella d'alt per casella. A dalt, la peça llisa del seu joc; la cara
 *   que mira al sud és la meitat de baix de la casella al mapa 2D (la «cara» de l'art, amb els
 *   estendards i les torxes que hi hagi pintats); les altres, la cara llisa del joc.
 * - **Porta**: cubets d'un píxel (`doorVoxels`), dues fulles que giren.
 * - **Foscor**: surt de la capa 2D (`ovTex`), com el terra. Una paret que el jugador no ha vist no té
 *   relleu (altura 0): es veu negra i plana, com sempre, i no delata res.
 * - **Tramat**: quan una paret o una porta tapa un terç del cos d'algú (`coverOf`), es foraden els
 *   punts que hi ha just al davant del cos i prou.
 *
 * Sense llums de l'escena, com el terra (`MeshBasicMaterial`): cada cara té una ombra fixa.
 */
import * as THREE from 'three';
import { TILE } from '@/lib/tilemap/model';
import { drawTile, type TileLive } from '@/lib/tilemap/render';
import { sheet, tilesReady } from '@/lib/sprites/pack';
import { CELL_M } from './coords';
import { COVER_OFF, COVER_ON, DOOR_H, WALL_H, coverOf, doorVoxels, reliefMap, type CoverBox, type ReliefMap, type Voxels } from './relief';

/** Com es veu cada porta a la pantalla de jugador (`doorsShown`, `doorsLight`, `doorsGrey`). */
export interface DoorView { open: (id: string) => boolean; shown: (id: string) => boolean; light: (id: string) => number; grey: (id: string) => number }
/** Un token que les parets no han de tapar: peus (m), alçada del cos (m). */
export interface Body { key: string; x: number; z: number; h: number }

/** Cossos amb tramat alhora, com a molt. */
export const MAX_BODIES = 8;

export const DITHER = `
uniform vec4 uBody[${MAX_BODIES}];
uniform float uOn[${MAX_BODIES}];
uniform float uPx;
varying vec3 vW;
float bayer4(vec2 p) {
  vec2 a = mod(p, 2.0), b = mod(floor(p / 2.0), 2.0);
  float x = a.x * 2.0 + a.y * 3.0 - 4.0 * a.x * a.y, y = b.x * 2.0 + b.y * 3.0 - 4.0 * b.x * b.y;
  return (x * 4.0 + y + 0.5) / 16.0;
}
void seeThrough() {
  float h = 0.0;
  vec3 d = vW - cameraPosition;
  for (int i = 0; i < ${MAX_BODIES}; i++) {
    if (uOn[i] < 0.01) continue;
    float m = 9.0;
    for (int j = 0; j < 4; j++) {
      vec3 k = uBody[i].xyz + vec3(0.0, uBody[i].w * (0.08 + 0.28 * float(j)), 0.0) - cameraPosition;
      float t = dot(d, k) / dot(k, k);
      if (t < 0.985) m = min(m, length(d - k * t));
    }
    h = max(h, uOn[i] * (1.0 - smoothstep(0.45, 0.78, m)));
  }
  if (bayer4(floor(gl_FragCoord.xy / uPx)) < h * 0.94) discard;
}`;

/** Paret no vista pel jugador: la capa 2D hi és negra del tot (es mira a la meitat de dalt de la casella). */
const HIDDEN = `
attribute vec2 aCell;
attribute vec2 aNb;
uniform sampler2D uOv;
uniform vec2 uSize;
uniform float uHide;
bool unseen(vec2 c) {
  vec4 o = texture2D(uOv, vec2((c.x + 0.5) / uSize.x, 1.0 - (c.y + 0.25) / uSize.y));
  return uHide > 0.5 && o.a > 0.97 && max(o.r, max(o.g, o.b)) < 0.045;
}
bool noFace() { return unseen(aCell) || (aNb.x >= 0.0 && !unseen(aNb)); }`;

const WALL_VS = `${HIDDEN}
attribute vec4 aFace;  // tipus (0 dalt, 1 sud del mapa, 2 llisa), capa, ombra, foscor (0 la pròpia, 1 la de fora)
attribute vec2 aOv;
varying vec3 vW;
varying vec2 vUv2;
varying vec2 vOv;
varying vec4 vF;
void main() {
  vUv2 = uv; vOv = aOv; vF = aFace;
  vec3 p = noFace() ? vec3(0.0) : position;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const WALL_FS = `
precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform sampler2D uOv, uBg;
uniform vec2 uSize;
uniform float uHasBg;
varying vec2 vUv2;
varying vec2 vOv;
varying vec4 vF;
${DITHER}
void main() {
  seeThrough();
  vec2 at = vec2(vOv.x / uSize.x, 1.0 - vOv.y / uSize.y);
  vec3 c = vF.x > 0.5 && vF.x < 1.5 && uHasBg > 0.5 ? texture2D(uBg, at).rgb : texture(uTiles, vec3(vUv2, floor(vF.y + 0.5))).rgb;
  c *= vF.z;
  vec4 o = texture2D(uOv, at);
  vec3 ol = pow(o.rgb, vec3(2.2));
  float mx = max(o.r, max(o.g, o.b)), mn = min(o.r, min(o.g, o.b));
  // Visió a les fosques: la capa hi porta el mapa en gris. Aquí, el gris de la mateixa peça.
  float grey = smoothstep(0.85, 1.0, o.a) * (1.0 - smoothstep(0.05, 0.1, mx - mn)) * smoothstep(0.05, 0.1, mx) * uHide2;
  if (vF.x > 0.5 && vF.x < 1.5) c = mix(c, ol, o.a);
  else {
    float dark = 1.0 - smoothstep(0.03, 0.2, dot(ol, vec3(0.2126, 0.7152, 0.0722)));
    vec3 g = vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * smoothstep(0.0, 0.35, mx);
    vec3 lit = vF.x < 0.5 ? mix(c, ol, o.a) : c * (1.0 - o.a * dark);
    c = mix(lit, g, grey);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`.replace('uniform float uHasBg;', 'uniform float uHasBg, uHide2;');

const DOOR_VS = `
varying vec3 vW;
varying vec3 vC;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vC = color * (n.y > 0.5 ? 1.0 : 0.72 + 0.2 * n.z + 0.06 * n.x);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const DOOR_FS = `
uniform float uLight, uGrey;
varying vec3 vC;
${DITHER}
void main() {
  seeThrough();
  vec3 c = mix(vC, vec3(dot(vC, vec3(0.2126, 0.7152, 0.0722))), uGrey) * pow(uLight, 2.2);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Door { id: string; group: THREE.Group; left: THREE.Mesh; right: THREE.Mesh; mat: THREE.ShaderMaterial; a: number; x: number; z: number; ax: 'h' | 'v' }

export class Walls3D {
  readonly group = new THREE.Group();
  private map: ReliefMap;
  private doors: Door[] = [];
  private closed = new Set<string>();
  private on = new Map<string, number>();
  private held = new Set<string>();
  private moving = false;
  private trash: { dispose(): void }[] = [];
  /** Uniforms del tramat: també els fan servir els objectes (`props3d.ts`). */
  readonly shared = {
    uBody: { value: Array.from({ length: MAX_BODIES }, () => new THREE.Vector4()) },
    uOn: { value: new Array<number>(MAX_BODIES).fill(0) },
    uPx: { value: 2 },
  };
  private u: Record<string, THREE.IUniform>;

  /** Null si el mapa no té dades de relleu o encara no hi ha els fulls de peces. */
  static build(live: TileLive): Walls3D | null {
    const map = live.relief && tilesReady() ? reliefMap(live) : null;
    return map ? new Walls3D(live, map) : null;
  }

  private constructor(readonly live: TileLive, map: ReliefMap) {
    this.map = map;
    this.group.name = 'walls';
    const rel = live.relief!;
    const layerOf = new Map<number, number>();
    const layer = (tile: number) => { let l = layerOf.get(tile); if (l === undefined) { l = layerOf.size; layerOf.set(tile, l); } return l; };
    const geo = wallGeometry(map, rel.cells, layer);
    this.u = {
      ...this.shared,
      uTiles: { value: tileArray([...layerOf.keys()]) }, uOv: { value: null }, uBg: { value: null }, uHasBg: { value: 0 },
      uHide: { value: 0 }, uHide2: { value: 0 }, uSize: { value: new THREE.Vector2(map.cols, map.rows) },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: WALL_VS, fragmentShader: WALL_FS });
    // L'ombra també: una paret no vista no en fa.
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uOv: this.u.uOv, uSize: this.u.uSize, uHide: this.u.uHide });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${HIDDEN}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (noFace()) transformed = vec3(0.0);');
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.trash.push(geo, mat, depth, this.u.uTiles.value as THREE.Texture);

    const models = new Map<string, { left: THREE.BufferGeometry; right: THREE.BufferGeometry; post: THREE.BufferGeometry }>();
    for (const d of rel.doors) {
      const key = `${d.tile}`;
      let g = models.get(key);
      if (!g) {
        const v = doorVoxels(tilePixels(d.tile), !!d.bars);
        g = { left: voxelGeometry(v.left), right: voxelGeometry(v.right), post: voxelGeometry(v.post) };
        models.set(key, g);
        this.trash.push(g.left, g.right, g.post);
      }
      const dm = new THREE.ShaderMaterial({ uniforms: { ...this.shared, uLight: { value: 1 }, uGrey: { value: 0 } }, vertexShader: DOOR_VS, fragmentShader: DOOR_FS, vertexColors: true });
      this.trash.push(dm);
      const group = new THREE.Group();
      const c = d.i % map.cols, r = Math.floor(d.i / map.cols);
      group.position.set((c + 0.5) * CELL_M, 0, (r + 0.5) * CELL_M);
      if (d.ax === 'v') group.rotation.y = Math.PI / 2;
      const add = (geom: THREE.BufferGeometry, x: number) => {
        const m = new THREE.Mesh(geom, dm);
        m.position.x = x * CELL_M; m.castShadow = true;
        group.add(m);
        return m;
      };
      add(g.post, -0.5); add(g.post, 0.5 - 4 / 48);
      const left = add(g.left, -0.5 + 3 / 48), right = add(g.right, 0.5 - 3 / 48);
      this.group.add(group);
      this.doors.push({ id: d.id, group, left, right, mat: dm, a: -1, x: c + 0.5, z: r + 0.5, ax: d.ax });
    }
  }

  /** Portes que giren o tramat que es fon: cal pintar a ritme ple. */
  busy(): boolean { return this.moving; }

  update(o: {
    dt: number; camera: THREE.Vector3; ov: THREE.Texture; bg: THREE.Texture | null; size: { cols: number; rows: number };
    /** Pantalla de jugador: les parets no vistes no tenen relleu. */
    player: boolean; doors: DoorView; bodies: readonly Body[]; pixelRatio: number;
    /** Objectes amb volum que poden tapar algú (caselles). */
    boxes?: readonly CoverBox[];
  }): void {
    const u = this.u;
    u.uOv.value = o.ov;
    u.uBg.value = o.bg; u.uHasBg.value = o.bg ? 1 : 0;
    u.uHide.value = u.uHide2.value = o.player ? 1 : 0;
    (u.uSize.value as THREE.Vector2).set(o.size.cols, o.size.rows);
    this.shared.uPx.value = Math.max(1, Math.round(1.5 * o.pixelRatio));
    this.moving = false;
    const k = 1 - Math.exp(-o.dt * 9);
    this.closed.clear();
    for (const d of this.doors) {
      const open = o.doors.open(d.id), goal = open ? 1 : 0;
      if (!open) this.closed.add(d.id);
      if (d.a < 0 || !o.doors.shown(d.id)) d.a = goal;
      else if (Math.abs(goal - d.a) > 0.002) { d.a += (goal - d.a) * k; this.moving = true; } else d.a = goal;
      d.left.rotation.y = -d.a * 1.5; d.right.rotation.y = d.a * 1.5;
      d.group.visible = o.doors.shown(d.id);
      d.mat.uniforms.uLight.value = o.doors.light(d.id);
      d.mat.uniforms.uGrey.value = o.doors.grey(d.id);
    }
    // Tramat: només davant de qui té un terç del cos tapat.
    const cam = { x: o.camera.x / CELL_M, y: o.camera.y / CELL_M, z: o.camera.z / CELL_M };
    const isClosed = (id: string) => this.closed.has(id);
    const list: { b: Body; v: number }[] = [];
    const seen = new Set<string>();
    for (const b of o.bodies) {
      seen.add(b.key);
      const cov = coverOf(this.map, isClosed, { x: b.x / CELL_M, z: b.z / CELL_M }, b.h / CELL_M, cam, o.boxes);
      const want = cov >= (this.held.has(b.key) ? COVER_OFF : COVER_ON) ? 1 : 0;
      if (want) this.held.add(b.key); else this.held.delete(b.key);
      let v = this.on.get(b.key) ?? 0;
      if (Math.abs(want - v) > 0.01) { v += (want - v) * k; this.moving = true; } else v = want;
      this.on.set(b.key, v);
      if (v > 0.01) list.push({ b, v });
    }
    for (const key of this.on.keys()) if (!seen.has(key)) { this.on.delete(key); this.held.delete(key); }
    list.sort((a, b) => b.v - a.v);
    for (let i = 0; i < MAX_BODIES; i++) {
      const e = list[i];
      this.shared.uOn.value[i] = e ? e.v : 0;
      if (e) this.shared.uBody.value[i].set(e.b.x, 0, e.b.z, e.b.h);
    }
  }

  /**
   * Porta que toca el raig (centre de la casella, en metres), o null. Tancada, tota ella; oberta, els
   * muntants i les fulles: pel mig del pas es clica a terra, com sempre.
   */
  pickDoor(ray: THREE.Ray): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null, near = Infinity;
    const box = new THREE.Box3(), hit = new THREE.Vector3();
    for (const d of this.doors) {
      if (!d.group.visible) continue;
      // [de, a] al llarg de la porta i mig gruix, en caselles.
      const parts = this.closed.has(d.id) ? [[-0.5, 0.5, 0.1]] : [[-0.5, -0.36, 0.46], [0.36, 0.5, 0.46]];
      for (const [a, b, t] of parts) {
        const [x0, x1, z0, z1] = d.ax === 'h' ? [a, b, -t, t] : [-t, t, a, b];
        box.min.set((d.x + x0) * CELL_M, 0, (d.z + z0) * CELL_M);
        box.max.set((d.x + x1) * CELL_M, DOOR_H * CELL_M, (d.z + z1) * CELL_M);
        const dist = ray.intersectBox(box, hit) ? hit.distanceTo(ray.origin) : Infinity;
        if (dist < near) { near = dist; best = { x: d.x * CELL_M, z: d.z * CELL_M }; }
      }
    }
    return best;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const t of this.trash) t.dispose();
  }
}

/** Una casella = un cub; les cares entre dues parets només es pinten si la del costat no s'ha vist (`aNb`). */
function wallGeometry(m: ReliefMap, cells: readonly number[], layer: (tile: number) => number): THREE.BufferGeometry {
  const P: number[] = [], UV: number[] = [], OV: number[] = [], F: number[] = [], C: number[] = [], N: number[] = [], I: number[] = [];
  const H = WALL_H * CELL_M;
  type V = [number, number, number, number, number, number, number];   // x, y, z (0–1), u, v, capa 2D (x, z)
  for (let k = 0; k < cells.length; k += 3) {
    const i = cells[k], c = i % m.cols, r = Math.floor(i / m.cols), top = layer(cells[k + 1]), side = layer(cells[k + 2]);
    const wall = (dc: number, dr: number) => {
      const cc = c + dc, rr = r + dr;
      return cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows && m.wall[rr * m.cols + cc] === 1;
    };
    const quad = (type: number, l: number, shade: number, nb: [number, number] | null, vs: V[]) => {
      const b = P.length / 3;
      for (const [x, y, z, u, v, ox, oz] of vs) {
        P.push((c + x) * CELL_M, y * H, (r + z) * CELL_M);
        UV.push(u, v); OV.push(c + ox, r + oz); F.push(type, l, shade, 0); C.push(c, r);
        N.push(nb ? c + nb[0] : -1, nb ? r + nb[1] : -1);
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const south = !wall(0, 1);
    // Dalt. Amb la cara a sota, la foscor de dalt és la de la meitat de dalt de la casella (l'altra és de la sala).
    const oz = south ? 0.5 : 1;
    quad(0, top, 1, null, [[0, 1, 1, 0, 0, 0, oz], [1, 1, 1, 1, 0, 1, oz], [1, 1, 0, 1, 1, 1, 0], [0, 1, 0, 0, 1, 0, 0]]);
    // Contra una paret que no s'ha vist, la foscor d'aquella paret: no ha de delatar que s'acaba.
    const [sa, sb, s0, s1] = south ? [0.02, 0.98, 0.98, 0.5] : [0.5, 0.5, 1.25, 1.25];
    quad(south ? 1 : 2, side, 1, south ? null : [0, 1], [[0, 0, 1, 0, 0, sa, s0], [1, 0, 1, 1, 0, sb, s0], [1, 1, 1, 1, 0.5, sb, s1], [0, 1, 1, 0, 0.5, sa, s1]]);
    // La foscor d'aquestes cares és la del terra que tenen al davant; contra el buit, la de la mateixa paret.
    const out = (dc: number, dr: number): [number, number] => {
      const cc = c + dc, rr = r + dr;
      const floor = cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows && !m.empty[rr * m.cols + cc];
      return floor ? [0.5 + dc * 0.75, 0.5 + dr * 0.75] : [0.5, 0.25];
    };
    const flat = (dc: number, dr: number, shade: number, a: [number, number], b: [number, number]) => {
      const nb = wall(dc, dr), o = out(dc, dr), own = o[1] === 0.25;
      // Una mica cap endins: just a la junta s'hi colava la llum de la casella del costat (una ratlla fina).
      const inn = (q: number) => 0.06 + q * 0.88;
      const ov = (p: [number, number]): [number, number] => nb ? [0.5 + dc, 0.25 + dr] : own ? o : dc ? [o[0], inn(p[1])] : [inn(p[0]), o[1]];
      const oa = ov(a), ob = ov(b);
      quad(2, side, shade, nb ? [dc, dr] : null, [[a[0], 0, a[1], 0, 0, ...oa], [b[0], 0, b[1], 1, 0, ...ob], [b[0], 1, b[1], 1, 0.5, ...ob], [a[0], 1, a[1], 0, 0.5, ...oa]]);
    };
    flat(0, -1, 0.7, [1, 0], [0, 0]);
    flat(1, 0, 0.84, [1, 1], [1, 0]);
    flat(-1, 0, 0.84, [0, 0], [0, 1]);
  }
  const g = new THREE.BufferGeometry();
  for (const [n, a, s] of [['position', P, 3], ['uv', UV, 2], ['aOv', OV, 2], ['aFace', F, 4], ['aCell', C, 2], ['aNb', N, 2]] as const) {
    g.setAttribute(n, new THREE.Float32BufferAttribute(a as number[], s));
  }
  g.setIndex(I);
  return g;
}

function tilePixels(tile: number): Uint8ClampedArray {
  const cv = document.createElement('canvas'); cv.width = cv.height = TILE;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  drawTile(g, tile, 0, 0);
  return g.getImageData(0, 0, TILE, TILE).data;
}

/** Una capa per peça (no es barregen amb les veïnes en allunyar-se), de prop sense interpolar. */
function tileArray(tiles: number[]): THREE.DataArrayTexture {
  const row = TILE * 4, buf = new Uint8Array(row * TILE * Math.max(1, tiles.length));
  tiles.forEach((tile, l) => {
    const d = tilePixels(tile);
    // Els punts transparents de la peça (vores de bardissa, pilars…), amb el color mitjà enfosquit.
    const m = [0, 0, 0]; let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 128) { m[0] += d[k]; m[1] += d[k + 1]; m[2] += d[k + 2]; n++; }
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] <= 128) { for (let q = 0; q < 3; q++) d[k + q] = n ? m[q] / n * 0.6 : 40; d[k + 3] = 255; }
    for (let y = 0; y < TILE; y++) buf.set(d.subarray(y * row, y * row + row), l * row * TILE + (TILE - 1 - y) * row);
  });
  const t = new THREE.DataArrayTexture(buf, TILE, TILE, Math.max(1, tiles.length));
  t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Cares visibles d'un conjunt de cubets, en metres (1 cubet = 1 píxel de l'art = 1/48 de casella). */
function voxelGeometry(v: Voxels): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], C: number[] = [], I: number[] = [];
  const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const col = new THREE.Color(), S = CELL_M / TILE;
  const done = F.map(() => new Set<string>());
  for (const [key, c] of v) {
    const p = key.split(',').map(Number);
    col.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    F.forEach((f, n) => {
      const a = f.findIndex(q => q !== 0), u = (a + 1) % 3, w = (a + 2) % 3, s = f[a] > 0;
      // Cares del mateix color seguides (cap a `u`): un sol rectangle, molts menys triangles.
      const at = (k: number) => { const q = [...p]; q[u] += k; return q; };
      const bare = (q: number[]) => {
        const e = v.get(q.join());
        return !!e && e[0] === c[0] && e[1] === c[1] && e[2] === c[2] && !done[n].has(q.join()) && !v.has(`${q[0] + f[0]},${q[1] + f[1]},${q[2] + f[2]}`);
      };
      if (!bare(p)) return;
      let from = 0, to = 1;
      while (bare(at(from - 1))) from--;
      while (bare(at(to))) to++;
      for (let k = from; k < to; k++) done[n].add(at(k).join());
      const b = P.length / 3;
      for (const [i, j] of s ? [[from, 0], [to, 0], [to, 1], [from, 1]] : [[from, 0], [from, 1], [to, 1], [to, 0]]) {
        const q = [...p]; if (s) q[a] += 1; q[u] += i; q[w] += j;
        P.push(q[0] * S, q[1] * S, (q[2] - 0.5) * S); N.push(...f); C.push(col.r, col.g, col.b);
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  return g;
}
