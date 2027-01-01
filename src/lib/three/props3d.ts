/**
 * Decoracions i objectes amb volum dels mapes de caselles (v7.26), al costat de `walls3d.ts`.
 *
 * - **Forma**: `propShapes.ts` fa els cubets de cada peça a partir del seu dibuix. Es calcula un cop per
 *   peça i es comparteix entre mapes; tots els objectes iguals es pinten d'una tacada (`InstancedMesh`).
 * - **Terra**: el fons que rep la pantalla ja els porta pintats; `patchedGround` els n'esborra.
 * - **Foscor**: la de la capa 2D (`ovTex`) al terra que tenen a sota, com les parets. A la pantalla de jugador,
 *   un objecte que no s'ha vist no té volum ni fa ombra: no delata res.
 * - **Tramat**: si tapa un terç del cos d'algú, es forada al davant (mateixa regla que les parets).
 */
import * as THREE from 'three';
import { TILE } from '@/lib/tilemap/model';
import { drawObject, drawWithoutProps, type LiveProps, type TileLive } from '@/lib/tilemap/render';
import { anchorCenter, objectBox, quarter } from '@/lib/tilemap/objects';
import { propOf } from '@/lib/tilemap/props';
import { sheet, tilesReady } from '@/lib/sprites/pack';
import { CELL_M } from './coords';
import { artOf, meshGrid, propModel, trim, type Art } from './propShapes';
import { placeProps, type PlaceIn } from './propPlace';
import { DITHER, type Walls3D } from './walls3d';
import type { CoverBox } from './relief';

interface Piece {
  geo: THREE.BufferGeometry; quads: number;
  /** Mides en caselles; `art`: el dibuix respecte del centre de l'àncora. */
  w: number; d: number; h: number; bw: number; bd: number; scale: number; low: boolean; top?: number;
  art: PlaceIn['art'];
}
/** Peces ja fetes (per clau): no es tornen a calcular en editar el mapa ni en canviar-lo. */
const pieces = new Map<string, Piece | null>();

/** El dibuix d'un objecte sense girar, retallat, i on cau respecte del centre de l'àncora (px). */
function artFor(k: string): { art: Art; x: number; y: number } | null {
  const o = { c: 0, r: 0, k }, b = objectBox(o);
  if (!b) return null;
  const cv = document.createElement('canvas'); cv.width = b.x1 - b.x0; cv.height = b.y1 - b.y0;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  g.translate(-b.x0, -b.y0);
  drawObject(g, o, 'static');
  const px = g.getImageData(0, 0, cv.width, cv.height).data, d = new Uint32Array(cv.width * cv.height);
  // L'ombra pintada (translúcida) no és de la peça: l'escena ja en fa.
  for (let i = 0; i < d.length; i++) if (px[i * 4 + 3] > 200) d[i] = (0x1000000 | px[i * 4] << 16 | px[i * 4 + 1] << 8 | px[i * 4 + 2]) >>> 0;
  const t = trim(artOf(cv.width, cv.height, d));
  return t && { art: t.art, x: t.x + b.x0 - TILE / 2, y: t.y + b.y0 - TILE / 2 };
}

function pieceOf(k: string): Piece | null {
  const had = pieces.get(k);
  if (had !== undefined) return had;
  const spec = propOf(k), a = spec && artFor(k);
  let p: Piece | null = null;
  if (spec && a) {
    const m = propModel(spec, a.art, spec.s === 'sacks' ? artFor('p:ox_sack')?.art : null), q = meshGrid(m.grid), px = m.unit / TILE;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(q.pos, 3));
    geo.setAttribute('aCol', new THREE.BufferAttribute(q.col, 4));
    geo.setIndex(new THREE.BufferAttribute(q.index, 1));
    p = {
      geo, quads: q.quads, scale: CELL_M * px, w: m.grid.w * px, d: m.grid.d * px, h: m.grid.h * px, bw: m.base[0] / TILE, bd: m.base[1] / TILE,
      low: spec.s === 'lie', ...(m.top ? { top: m.top / TILE } : {}),
      art: { x0: a.x / TILE, y0: a.y / TILE, x1: (a.x + a.art.w) / TILE, y1: (a.y + a.art.h) / TILE },
    };
  }
  pieces.set(k, p);
  return p;
}

const UNSEEN = `
uniform sampler2D uOv;
uniform vec2 uSize;
uniform float uHide;
bool unseen(vec2 c) {
  vec4 o = texture2D(uOv, vec2(c.x / uSize.x, 1.0 - c.y / uSize.y));
  return uHide > 0.5 && o.a > 0.97 && max(o.r, max(o.g, o.b)) < 0.045;
}
vec2 baseOf() { return (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz / ${CELL_M.toFixed(4)}; }`;

const VS = `${UNSEEN}
attribute vec4 aCol;   // color sRGB (0–255) i cara
varying vec3 vW;
varying vec3 vC;
varying vec2 vAt;
void main() {
  vec2 b = baseOf();
  vec4 w = modelMatrix * instanceMatrix * vec4(unseen(b) ? vec3(0.0) : position, 1.0);
  float f = aCol.w;
  vec3 n = f < 0.5 ? vec3(1, 0, 0) : f < 1.5 ? vec3(-1, 0, 0) : f < 2.5 ? vec3(0, 1, 0) : f < 3.5 ? vec3(0, -1, 0) : f < 4.5 ? vec3(0, 0, -1) : vec3(0, 0, 1);
  n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  // Una ombra fixa per cara, com les parets, i una mica de foscor arran de terra.
  float s = n.y > 0.5 ? 1.0 : n.y < -0.5 ? 0.5 : 0.76 + 0.12 * n.z + 0.05 * n.x;
  vC = pow(aCol.rgb / 255.0, vec3(2.2)) * s * (n.y > 0.5 ? 1.0 : 0.72 + 0.28 * smoothstep(0.0, 0.16, w.y));
  vW = w.xyz;
  // La foscor és la del terra de sota, tirant cap al mig de la peça: la que toca una paret no agafa la seva.
  vAt = mix(b, w.xz / ${CELL_M.toFixed(4)}, 0.55);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
uniform sampler2D uOv;
uniform vec2 uSize;
uniform float uHide;
varying vec3 vC;
varying vec2 vAt;
${DITHER}
void main() {
  seeThrough();
  vec4 o = texture2D(uOv, vec2(vAt.x / uSize.x, 1.0 - vAt.y / uSize.y));
  vec3 ol = pow(o.rgb, vec3(2.2)), Y = vec3(0.2126, 0.7152, 0.0722);
  float mx = max(o.r, max(o.g, o.b)), mn = min(o.r, min(o.g, o.b));
  // Mateixa lectura de la capa 2D que els costats de les parets: foscor, o el gris de la visió a les fosques.
  float grey = smoothstep(0.85, 1.0, o.a) * (1.0 - smoothstep(0.05, 0.1, mx - mn)) * smoothstep(0.05, 0.1, mx) * uHide;
  float dark = 1.0 - smoothstep(0.03, 0.2, dot(ol, Y));
  vec3 c = mix(vC * (1.0 - o.a * dark), vec3(dot(vC, Y)) * smoothstep(0.0, 0.35, mx), grey);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Props3D {
  readonly group = new THREE.Group();
  readonly boxes: CoverBox[] = [];
  /** Triangles per fotograma i objectes: per mirar el cost. */
  readonly stats = { objects: 0, pieces: 0, tris: 0 };
  private u: Record<string, THREE.IUniform>;
  private trash: { dispose(): void }[] = [];

  /** Null si el mapa no té objectes amb volum (partides obertes amb una versió anterior) o no hi ha els fulls. */
  static build(live: TileLive, walls: Walls3D): Props3D | null {
    return live.relief?.props && live.solid && tilesReady() ? new Props3D(live, live.relief.props, walls) : null;
  }

  private constructor(readonly live: TileLive, props: LiveProps, walls: Walls3D) {
    this.group.name = 'props';
    const solid = live.solid!, wall = new Set<number>();
    for (let i = 0; i < live.relief!.cells.length; i += 3) wall.add(live.relief!.cells[i]);
    const list = props.objs.filter(o => o.up).flatMap(o => { const p = pieceOf(o.k); return p ? [{ o, p, q: quarter(o.rot) }] : []; });
    const at = placeProps(list.map(({ o, p, q }) => {
      const a = anchorCenter(o);
      return { x: a.x / TILE, z: a.y / TILE, q, art: p.art, bw: p.bw, bd: p.bd, h: p.h, top: p.top, low: p.low };
    }), (c, r) => c >= 0 && r >= 0 && c < solid.cols && r < solid.rows && wall.has(r * solid.cols + c));

    this.u = { ...walls.shared, uOv: { value: null }, uSize: { value: new THREE.Vector2(solid.cols, solid.rows) }, uHide: { value: 0 } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, fragmentShader: FS });
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uOv: this.u.uOv, uSize: this.u.uSize, uHide: this.u.uHide });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${UNSEEN}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (unseen(baseOf())) transformed = vec3(0.0);');
    };
    this.trash.push(mat, depth);
    const by = new Map<Piece, number[]>();
    list.forEach(({ p }, i) => { const l = by.get(p); if (l) l.push(i); else by.set(p, [i]); });
    const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), rot = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3();
    for (const [p, l] of by) {
      const mesh = new THREE.InstancedMesh(p.geo, mat, l.length);
      l.forEach((i, n) => {
        const a = at[i], q = list[i].q;
        // Dos objectes igual d'alts que es toquen no han de fer pampallugues: mig mil·límetre de diferència.
        pos.set(a.x * CELL_M, a.y * CELL_M + (i % 7) * 0.0005, a.z * CELL_M);
        mesh.setMatrixAt(n, m4.compose(pos, rot.setFromAxisAngle(up, -q * Math.PI / 2), s.setScalar(p.scale)));
        if (p.h + a.y > 0.3) this.boxes.push({ x: a.x, z: a.z, hw: (q % 2 ? p.d : p.w) * 0.45, hd: (q % 2 ? p.w : p.d) * 0.45, y0: a.y, y1: a.y + p.h * 0.95 });
      });
      mesh.castShadow = true;
      mesh.customDepthMaterial = depth;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.trash.push({ dispose: () => mesh.dispose() });
      this.stats.tris += p.quads * 2 * l.length;
    }
    this.stats.objects = list.length; this.stats.pieces = by.size;
  }

  update(o: { ov: THREE.Texture; size: { cols: number; rows: number }; player: boolean }): void {
    this.u.uOv.value = o.ov;
    this.u.uHide.value = o.player ? 1 : 0;
    (this.u.uSize.value as THREE.Vector2).set(o.size.cols, o.size.rows);
  }

  /** Els models es guarden per al pròxim mapa (`pieces`): aquí només es treu el que és d'aquest. */
  dispose(): void {
    this.group.removeFromParent();
    for (const t of this.trash) t.dispose();
  }
}

/** L'iPhone no fa llenços de més de 16 milions de píxels: un mapa més gran s'hi encongeix. */
const MAX_PIXELS = 16.7e6;
/**
 * El fons del mapa sense els objectes amb volum. El bitmap ve de cap per avall (com el demana la
 * textura del terra), i el resultat també en surt.
 */
export function patchedGround(bmp: ImageBitmap, live: TileLive): HTMLCanvasElement | null {
  const p = live.relief?.props, s = live.solid;
  if (!p || !s || !tilesReady()) return null;
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height)));
  const cv = document.createElement('canvas'); cv.width = Math.floor(bmp.width * k); cv.height = Math.floor(bmp.height * k);
  const g = cv.getContext('2d');
  if (!g) return null;
  g.drawImage(bmp, 0, 0, cv.width, cv.height);
  g.setTransform(cv.width / (s.cols * TILE), 0, 0, -cv.height / (s.rows * TILE), 0, cv.height);
  drawWithoutProps(g, p);
  return cv;
}
