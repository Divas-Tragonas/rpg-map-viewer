// Tipus de loopSeam.mjs (JS pla perquè el pugui importar també el pipeline, tools/divas3d, amb node).
export interface Track {
  name: string;
  kind: 'quat' | 'vec';
  times: ArrayLike<number>;
  values: ArrayLike<number>;
}
export interface SeamWorst { name: string; seamRate: number; typRate: number; ratio: number; jump: number; limit: number }
export const LOOP_SLOTS: string[];
export function isLoopClip(name: string): boolean;
export function sampleTrack(tr: Track, t: number): number[];
export function loopPeriod(tracks: Track[], known?: number | null): { period: number; inferred: boolean };
export function closeLoop<T extends Track>(tracks: T[], opts?: { period?: number | null }): {
  tracks: T[]; period: number; inferred: boolean; mode: 'tancat' | 'clau' | 'deriva'; fixed: string[];
};
export function seamReport(tracks: Track[]): { ok: boolean; duration: number; worst: SeamWorst | null; bad: string[] };
