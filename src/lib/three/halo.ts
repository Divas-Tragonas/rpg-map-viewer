/**
 * Mode 3D (v6.69): els halos del token a terra, sota el model. Són **els mateixos del disc 2D**
 * (`drawTokenHalos` de `render/tokens.ts`): l'anell segmentat dels estats, l'aro del color del token
 * (el del jugador o de l'enemic, que resplendeix quan té el torn o amb «Ressaltar enemics»;
 * discontinu si és invisible) i el blau discontinu de la selecció del DM. Es pinten en un llenç
 * quadrat que fa de textura d'un pla a terra, de manera que segueixen el model i el model els tapa.
 *
 * Abans el 3D tenia un anell propi d'un sol color per bàndol: ni estats, ni el color de cada
 * jugador del grup, ni el ressaltat d'enemics. Ara qualsevol canvi dels halos 2D surt també aquí.
 */
import * as THREE from 'three';
import { drawTokenHalos } from '@/lib/render/tokens';

/** Px de llenç. */
const N = 256;
/** Escala de vista 2D que s'imita (px de pantalla per px de mapa): les línies del 2D van en px de pantalla. */
const SC = 1.6;
/** El que surt el halo més ample per fora del disc (resplendor + selecció), en px de pantalla. */
const PAD = 24;
/** Mentre res no es mou, no es repinta; quan respira o parpelleja, com a molt a ~30 Hz. */
const ANIM_MS = 33;

const GEO = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

export interface HaloInput {
  R: number; color: string; conditions: readonly string[];
  showStates: boolean; invis: boolean; glow: number; phase: number; selected: boolean;
}

/** Fins on arriba el halo, en px de mapa, per a un token de radi `R`. */
export const haloExtent = (R: number) => R + PAD / SC;

export class TokenHalo {
  readonly mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private tex: THREE.CanvasTexture;
  private sig = '';
  private last = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = N;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(GEO, mat);
    this.mesh.renderOrder = 2;
  }

  /** `ppm`: px de mapa per metre. Repinta només si ha canviat o si el halo és animat. */
  update(h: HaloInput, ppm: number, alpha: number, now: number): void {
    const ext = haloExtent(h.R);
    this.mesh.scale.setScalar(ext / ppm);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, alpha);
    const animated = h.glow > 0.01 || h.selected;
    const sig = `${h.R}|${h.color}|${h.conditions.join(',')}|${h.showStates}|${h.invis}|${h.selected}|${animated}`;
    if (sig === this.sig && (!animated || now - this.last < ANIM_MS)) return;
    this.sig = sig; this.last = now;
    const c = this.ctx;
    if (!c) return;
    const k = N / (2 * ext);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, N, N);
    c.setTransform(k, 0, 0, k, N / 2, N / 2);
    c.globalAlpha = 1;
    drawTokenHalos(c, {
      cx: 0, cy: 0, R: h.R, sc: SC, color: h.color, conds: [...h.conditions],
      showStates: h.showStates, invis: h.invis, glow: h.glow, phase: h.phase, selected: h.selected,
    });
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.tex.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
