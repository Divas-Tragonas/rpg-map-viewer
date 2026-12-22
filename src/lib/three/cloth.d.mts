// Tipus de cloth.mjs (JS pla perquè el pugui importar també la verificació del pipeline, tools/divas3d, amb node).
export interface ClothParams {
  animSpring: number; animDamping: number; stretch: number; compression: number; linear: number; bending: number;
  damping: number; inertia: number; tetherScale: number; tetherStiffness: number; solverHz: number; friction: number; drag: number;
}
export interface ClothPiece {
  /** Nom de la malla visible al GLB hi (p. ex. HOB_M_ARM_Leather_A_Skirt_Mesh). */
  malla: string; proxy: string;
  /** Vèrtexs de la malla visible (han de coincidir amb la geometria carregada). */
  n: number;
  params: ClothParams;
  particles: { rest: ArrayLike<number>; R: ArrayLike<number>; j: ArrayLike<number>; w: ArrayLike<number> };
  tris: ArrayLike<number>; edges: ArrayLike<number>; bend: ArrayLike<number>; tethers: ArrayLike<number>;
  render: { rest: ArrayLike<number>; j: ArrayLike<number>; w: ArrayLike<number>; R: ArrayLike<number>; tri: ArrayLike<number>; b: ArrayLike<number> };
  comprovacio?: Record<string, unknown>;
}
export interface ClothData {
  versio: number; model: string; hi: string;
  bones: { name: string; restInv: ArrayLike<number> }[];
  capsules: { a: number; b: number; r: number }[];
  peces: ClothPiece[];
}
export interface ClothState {
  data: ClothData; piece: ClothPiece; n: number;
  x: Float64Array; prev: Float64Array; s: Float64Array; sPrev: Float64Array; inv: Float64Array; M: Float64Array;
  acc: number; ready: boolean; resets: number; scale?: number;
}
export const CLOTH_HZ: number;
export const GRAVITY: number;
export function prepareCloth(data: ClothData): ClothData;
export function skinMatrices(data: ClothData, boneWorld: ArrayLike<number>, out: Float64Array): Float64Array;
export function skinPoints(rest: ArrayLike<number>, j: ArrayLike<number>, w: ArrayLike<number>, M: ArrayLike<number>, n: number, out: Float64Array): Float64Array;
export function createCloth(data: ClothData, piece: ClothPiece): ClothState;
export function resetCloth(st: ClothState, boneWorld: ArrayLike<number>, scale?: number): void;
export function stepCloth(st: ClothState, boneWorld: ArrayLike<number>, dt: number, opts?: { scale?: number; teleport?: number }): number;
export function particleNormals(T: ArrayLike<number>, X: ArrayLike<number>, N: Float64Array): Float64Array;
export function clothBlend(data: ClothData, piece: ClothPiece): Float32Array;
export function renderCloth(st: ClothState, out: Float32Array | Float64Array, m?: ArrayLike<number> | null): Float32Array | Float64Array;
