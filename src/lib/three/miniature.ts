/**
 * Mode 3D sense models (v7.13): el token és una **miniatura de taula**. Quan no hi ha model per al token
 * (no s'ha trobat la carpeta d'assets 3D, el catàleg no en té cap per a ell, o el GLB encara carrega o no
 * s'ha pogut llegir), en lloc d'un cartell rodó surt:
 *
 *   - una **base** de figureta (un disc de pedra fosca, com la base d'una miniatura de D&D), i
 *   - a sobre, la **figureta de l'app Píxel** dreta (la mateixa criatura i el mateix cicle d'espera de 3
 *     fotogrames), sempre de cara a la càmera com un cartell que només gira sobre l'eix vertical i en mirall
 *     quan camina cap a l'esquerra de la pantalla.
 *
 * Si el token no té figureta de Píxel, la imatge del token (o el seu color) va pintada a la cara de dalt
 * de la base, com un token rodó de cartró. Els halos (estats, color, torn, selecció) es posen a la cara de
 * dalt de la base (`Scene3D`). Derrotat o inconscient, la figureta s'estira sobre la base i es torna grisa.
 */
import * as THREE from 'three';
import { creatureFrame, drawCreature, TILE } from '@/lib/sprites/draw';
import { creatureBounds, FIG_SCALE } from '@/lib/render/token-geom';

/** Gruix de la base respecte al radi del token (una base de 25 mm fa uns 3,5 mm). */
export const MINI_BASE_H = 0.16;
/** Radi de la base respecte al radi del token (els halos de color i d'estats en marquen la vora). */
const BASE_R = 0.9;
/** Mida del quadrat de la figureta respecte al radi del token: la mateixa proporció que a l'app Píxel. */
const FIG_K = FIG_SCALE;

const _topCache = new Map<string, THREE.Texture>();
/** Cara de dalt de la base: pedra fosca, o la imatge del token retallada en rodó. */
function topTexture(image: string | null, color: string, withFigure: boolean): THREE.Texture {
  const key = withFigure ? 'stone' : image ?? `c:${color}`;
  const hit = _topCache.get(key);
  if (hit) return hit;
  const n = 128;
  const cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d')!;
  const paint = (img?: HTMLImageElement) => {
    c.clearRect(0, 0, n, n);
    c.save(); c.beginPath(); c.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); c.clip();
    if (withFigure) {
      // Pedra pintada, com una base de miniatura: fosca, amb una mica de textura perquè no sembli plàstic.
      const g = c.createRadialGradient(n / 2, n / 2, n * 0.05, n / 2, n / 2, n / 2);
      g.addColorStop(0, '#4a443d'); g.addColorStop(1, '#2c2824');
      c.fillStyle = g; c.fillRect(0, 0, n, n);
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 260; i++) {
        c.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.12)';
        c.fillRect(Math.floor(rnd() * n), Math.floor(rnd() * n), 2, 2);
      }
    } else {
      c.fillStyle = color; c.fillRect(0, 0, n, n);
      if (img) c.drawImage(img, 0, 0, n, n);
    }
    c.restore();
  };
  paint();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (!withFigure && image) {
    const img = new Image();
    img.onload = () => { paint(img); t.needsUpdate = true; };
    img.src = image;
  }
  _topCache.set(key, t);
  return t;
}

/** Color del cantell de la base: el del token, enfosquit (com una base pintada del color de l'equip). */
function edgeColor(color: string): THREE.Color {
  const c = new THREE.Color();
  try { c.setStyle(color); } catch { c.set('#555'); }
  return c.lerp(new THREE.Color('#1d1a17'), 0.55);
}

const _baseGeo = new THREE.CylinderGeometry(BASE_R, BASE_R * 1.06, MINI_BASE_H, 48, 1, false);
_baseGeo.translate(0, MINI_BASE_H / 2, 0);
const _figGeo = new THREE.PlaneGeometry(1, 1);

export class Miniature {
  readonly group = new THREE.Group();
  /** Alçada de la figureta (m) amb el radi 1: el que fa servir l'escena per al nom, els estats i el clic. */
  readonly sprite: string | null;
  private base: THREE.Mesh;
  private fig: THREE.Mesh | null = null;
  private figCanvas: HTMLCanvasElement | null = null;
  private figTex: THREE.CanvasTexture | null = null;
  private figMat: THREE.MeshBasicMaterial | null = null;
  private frame = -1;
  private seed: number;
  private bounds: { cx: number; top: number; bottom: number } | null = null;
  private lie = 0;
  private hop = 0;

  constructor(opts: { sprite: string | null; image: string | null; color: string; seed: number }) {
    this.sprite = opts.sprite;
    this.seed = opts.seed;
    this.group.name = 'miniatura';
    const side = new THREE.MeshStandardMaterial({ color: edgeColor(opts.color), roughness: 0.75, metalness: 0.05 });
    const top = new THREE.MeshStandardMaterial({ map: topTexture(opts.image, opts.color, !!opts.sprite), roughness: 0.9, metalness: 0 });
    const bottom = new THREE.MeshStandardMaterial({ color: '#151311', roughness: 1 });
    this.base = new THREE.Mesh(_baseGeo, [side, top, bottom]);
    this.base.castShadow = true;
    this.base.receiveShadow = true;
    this.group.add(this.base);
    if (opts.sprite) {
      const cv = document.createElement('canvas'); cv.width = cv.height = TILE;
      this.figCanvas = cv;
      this.figTex = new THREE.CanvasTexture(cv);
      this.figTex.colorSpace = THREE.SRGBColorSpace;
      this.figTex.magFilter = THREE.NearestFilter;
      this.figTex.minFilter = THREE.NearestFilter;
      this.figTex.generateMipmaps = false;
      this.figMat = new THREE.MeshBasicMaterial({ map: this.figTex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      this.fig = new THREE.Mesh(_figGeo, this.figMat);
      this.fig.castShadow = true;
      // L'ombra del pla segueix la silueta de la figura, no el quadrat sencer.
      this.fig.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.figTex, alphaTest: 0.5 });
      this.fig.visible = false;   // fins que el full de sprites estigui carregat
      this.group.add(this.fig);
    }
  }

  /** Alçada del cap de la figureta (o de la base sense figureta), en radis de token. */
  height(): number {
    if (!this.sprite) return MINI_BASE_H;
    const b = this.bounds ?? { bottom: 0.875, top: 0.2 };
    return MINI_BASE_H + (b.bottom - b.top) * FIG_K * (1 - this.lie * 0.85);
  }

  /**
   * Un fotograma. `r`: radi del token (m). `camAngle`: angle (al pla de terra) cap a la càmera des del
   * token, en coordenades del món; `heading`: cap a on mira el token (la figura en mirall si camina cap a
   * l'esquerra de la pantalla). `down`: derrotat, inconscient o tombat (s'estira). `moving`: velocitat (m/s).
   */
  update(dt: number, r: number, rootYaw: number, camAngle: number, heading: number, down: boolean, moving: number, now: number): void {
    this.group.scale.setScalar(r);
    if (!this.fig || !this.figCanvas || !this.figTex || !this.figMat || !this.sprite) return;
    // Fotograma de l'animació d'espera (com a l'app Píxel); quiet si està estirat.
    const fr = down ? 0 : creatureFrame(now, this.seed);
    if (fr !== this.frame || !this.fig.visible) {
      const c = this.figCanvas.getContext('2d')!;
      c.clearRect(0, 0, TILE, TILE);
      if (drawCreature(c, this.sprite, fr, 0, 0, TILE)) {
        this.frame = fr;
        this.figTex.needsUpdate = true;
        if (!this.fig.visible) { this.fig.visible = true; this.bounds = creatureBounds(this.sprite); }
      }
    }
    if (!this.fig.visible) return;
    const b = this.bounds!;
    // Estirar-se (o aixecar-se) de mica en mica.
    this.lie += ((down ? 1 : 0) - this.lie) * Math.min(1, dt * 6);
    // Saltironeja una mica quan es mou, com una miniatura que algú arrossega per la taula.
    this.hop = moving > 0.15 && !down ? this.hop + dt * 9 : 0;
    const lift = moving > 0.15 && !down ? Math.abs(Math.sin(this.hop)) * 0.12 : 0;
    // Girada cap a la càmera, només sobre l'eix vertical (dins del grup, que gira amb el token).
    const side = Math.sin(heading - camAngle);
    const flip = side < -0.2 ? -1 : 1;
    const S = FIG_K;
    this.fig.rotation.set(0, camAngle - rootYaw, 0);
    this.fig.scale.set(S * flip, S, 1);
    // Peus de la figura a la cara de dalt de la base, contingut centrat a l'eix.
    const footUp = MINI_BASE_H + 0.01 + lift;
    const cy = footUp + (b.bottom - 0.5) * S;
    const dx = (0.5 - b.cx) * S * flip;
    const ca = Math.cos(camAngle - rootYaw), sa = Math.sin(camAngle - rootYaw);
    // El pla mira a +Z local; la seva X local, girada, és (cos, 0, −sin).
    this.fig.position.set(dx * ca, cy, -dx * sa);
    if (this.lie > 0.01) {
      // S'estira cap enrere sobre la base: gira al voltant dels peus.
      const a = this.lie * (Math.PI / 2 - 0.08);
      this.fig.rotateX(-a);
      const h = (b.bottom - 0.5) * S;
      this.fig.position.y = footUp + Math.cos(a) * h + 0.005;
      // Centrada a la base: els peus avancen cap a la càmera mig cos (si no, el cap penjava per darrere).
      const back = Math.sin(a) * h - this.lie * (b.bottom - b.top) * S / 2;
      this.fig.position.x -= back * sa;
      this.fig.position.z -= back * ca;
    }
  }

  /** Tint dels estats (enverinat, petrificat…) a la figureta; null = cap. */
  setTint(rgb: readonly [number, number, number] | null, grey: boolean): void {
    if (!this.figMat) return;
    const g = grey ? 0.55 : 1;
    if (rgb) this.figMat.color.setRGB(rgb[0] * g, rgb[1] * g, rgb[2] * g);
    else this.figMat.color.setScalar(g);
  }

  dispose(): void {
    this.group.removeFromParent();
    const mats = this.base.material as THREE.Material[];
    for (const m of mats) m.dispose();
    this.figMat?.dispose();
    this.figTex?.dispose();
    (this.fig?.customDepthMaterial as THREE.Material | undefined)?.dispose();
  }
}
