import { describe, expect, it } from 'vitest';
import { pathAt, pathLen, pointInPolygon, segmentIntersection, segmentsIntersect } from '@/lib/geometry';

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

describe('geometria', () => {
  it('punt dins i fora d’un polígon', () => {
    expect(pointInPolygon(5, 5, square)).toBe(true);
    expect(pointInPolygon(15, 5, square)).toBe(false);
  });
  it('llargada i punt d’un camí', () => {
    const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(pathLen(path)).toBe(20);
    expect(pathAt(path, 0)).toEqual({ x: 0, y: 0 });
    expect(pathAt(path, 0.25)).toEqual({ x: 5, y: 0 });
    expect(pathAt(path, 0.75)).toEqual({ x: 10, y: 5 });
    expect(pathAt(path, 2)).toEqual({ x: 10, y: 10 });
  });
  it('segments que es creuen i que no', () => {
    const a = { x: 0, y: 0 }, b = { x: 10, y: 10 }, c = { x: 0, y: 10 }, d = { x: 10, y: 0 };
    expect(segmentsIntersect(a, b, c, d)).toBe(true);
    expect(segmentIntersection(a, b, c, d)).toEqual({ x: 5, y: 5 });
    expect(segmentsIntersect(a, { x: 1, y: 1 }, c, d)).toBe(false);
  });
});
