// Tipus de grannyCurve.mjs (JS pla perquè el pugui importar també el pipeline, tools/divas3d, amb node).
export interface GrannyCurve { knots: ArrayLike<number>; controls: ArrayLike<number>; degree: number }
export function alignQuats(controls: ArrayLike<number>): Float64Array;
export function evalCurve(c: GrannyCurve & { dim: number }, t: number): number[];
export function sampleCurve(c: GrannyCurve & { kind: 'quat' | 'vec' }, duration: number, hz?: number): { times: Float32Array; values: Float32Array };
export function controlsFromKeys(
  times: ArrayLike<number>, values: ArrayLike<number>, kind: 'quat' | 'vec',
  gr2: { knots: ArrayLike<number>; controls: ArrayLike<number> } | null | undefined, tol?: number,
): { knots: number[]; controls: number[]; restored: number; matched: boolean };
