import { describe, expect, it } from 'vitest';
import {
  CAD_PRECISION,
  CAD_ANGULAR_TOLERANCE_RAD,
  CAD_PARAMETRIC_TOLERANCE,
  classifySegmentIntersection,
  findSelfIntersections,
  exactOrientationSign,
  exactInCircleSign,
  toleranceAtScale,
  type Segment2D,
} from '../cad-precision';

const segment = (ax: number, ay: number, bx: number, by: number): Segment2D => ({
  a: { x: ax, y: ay }, b: { x: bx, y: by },
});

describe('AquaCAD precision policy', () => {
  it('defines independent angular and parametric tolerances', () => {
    expect(CAD_ANGULAR_TOLERANCE_RAD).toBe(1e-9);
    expect(CAD_PARAMETRIC_TOLERANCE).toBe(1e-12);
  });

  it('uses exact orientation for near-collinear large-coordinate points', () => {
    expect(exactOrientationSign({x:0,y:0},{x:1e16,y:1e16},{x:2e16,y:2e16+4})).toBe(1);
    expect(exactOrientationSign({x:0,y:0},{x:2,y:2},{x:4,y:4})).toBe(0);
    expect(exactOrientationSign({x:0,y:0},{x:0,y:1},{x:1,y:0})).toBe(-1);
  });
  it('uses a documented absolute plus relative tolerance in model metres', () => {
    expect(toleranceAtScale(0)).toBe(CAD_PRECISION.engineering.absolute);
    expect(toleranceAtScale(1e6)).toBeCloseTo(1e-6 + 1e-6, 14);
  });

  it('rejects invalid precision and non-finite coordinates', () => {
    expect(() => toleranceAtScale(1, { absolute: -1, relative: 0 })).toThrow(/non-negative/);
    expect(() => toleranceAtScale(Number.NaN)).toThrow(/scale/);
    expect(() => classifySegmentIntersection(segment(0, 0, Infinity, 1), segment(0, 0, 1, 1))).toThrow(/finite/);
  });

  it('finds a proper crossing and endpoint contact', () => {
    expect(classifySegmentIntersection(segment(0, 0, 2, 2), segment(0, 2, 2, 0))).toEqual({
      kind: 'point', point: { x: 1, y: 1 },
    });
    expect(classifySegmentIntersection(segment(0, 0, 1, 0), segment(1, 0, 1, 1))).toEqual({
      kind: 'point', point: { x: 1, y: 0 },
    });
  });

  it('distinguishes parallel disjoint segments from collinear overlap', () => {
    expect(classifySegmentIntersection(segment(0, 0, 2, 0), segment(0, 1, 2, 1))).toEqual({ kind: 'none' });
    expect(classifySegmentIntersection(segment(0, 0, 3, 0), segment(1, 0, 4, 0))).toEqual({
      kind: 'overlap', from: { x: 1, y: 0 }, to: { x: 3, y: 0 },
    });
  });

  it('handles reversed direction, tiny segments and near-parallel lines deterministically', () => {
    expect(classifySegmentIntersection(segment(3, 0, 0, 0), segment(2, 0, 1, 0))).toEqual({
      kind: 'overlap', from: { x: 2, y: 0 }, to: { x: 1, y: 0 },
    });
    expect(classifySegmentIntersection(segment(0, 0, 0, 0), segment(-1, 0, 1, 0))).toEqual({
      kind: 'point', point: { x: 0, y: 0 },
    });
    expect(classifySegmentIntersection(segment(0, 0, 1000, 0), segment(0, 1e-4, 1000, 1.0001))).toEqual({ kind: 'none' });
  });
});


  it('classifies inside, outside and cocircular points exactly', () => {
    const a={x:0,y:0},b={x:2,y:0},c={x:0,y:2};
    expect(exactInCircleSign(a,b,c,{x:0.5,y:0.5})).toBe(1);
    expect(exactInCircleSign(a,b,c,{x:3,y:3})).toBe(-1);
    expect(exactInCircleSign(a,b,c,{x:2,y:2})).toBe(0);
    expect(exactInCircleSign(a,c,b,{x:0.5,y:0.5})).toBe(-1);
  });

describe('CAD polyline validity predicates', () => {
  it('detects non-adjacent crossings but ignores adjacent and closing edges', () => {
    expect(findSelfIntersections([
      {x:0,y:0},{x:2,y:2},{x:0,y:2},{x:2,y:0},{x:0,y:0},
    ], true)).toEqual([{firstSegment:0,secondSegment:2,kind:'point'}]);
    expect(findSelfIntersections([
      {x:0,y:0},{x:2,y:0},{x:2,y:2},{x:0,y:2},{x:0,y:0},
    ], true)).toEqual([]);
  });

  it('reports overlapping non-adjacent segments as invalid geometry', () => {
    expect(findSelfIntersections([
      {x:0,y:0},{x:4,y:0},{x:4,y:2},{x:2,y:0},{x:3,y:0},{x:0,y:0},
    ], true).some(hit => hit.kind === 'overlap')).toBe(true);
  });
});
