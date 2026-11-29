import { describe, expect, it } from 'vitest';
import {
  curveBounds, curveClosestPoint, curveCurvatureAt, curveIsClosed, curveLength,
  curvePointAt, curveReverse, curveSplit, curveTangentAt, curveTrim,
} from '../cad-curves';

describe('AquaCAD analytic curve primitives', () => {
  it('evaluates line position, tangent, length, closest point and bounds', () => {
    const line={kind:'line' as const,start:{x:0,y:0},end:{x:4,y:0}};
    expect(curvePointAt(line,0.25)).toEqual({x:1,y:0});
    expect(curveTangentAt(line,0.5)).toEqual({x:1,y:0});
    expect(curveLength(line)).toBe(4);
    expect(curveClosestPoint(line,{x:2,y:3})).toEqual({x:2,y:0});
    expect(curveBounds(line)).toEqual({minX:0,minY:0,maxX:4,maxY:0});
  });
  it('evaluates circular arcs and supports curvature and tangent direction', () => {
    const arc={kind:'arc' as const,center:{x:0,y:0},radius:2,startAngle:0,sweep:Math.PI/2};
    expect(curvePointAt(arc,1).x).toBeCloseTo(0,12);
    expect(curvePointAt(arc,1).y).toBeCloseTo(2,12);
    expect(curveTangentAt(arc,0).x).toBeCloseTo(0,12);
    expect(curveTangentAt(arc,0).y).toBeCloseTo(1,12);
    expect(curveCurvatureAt(arc,0)).toBe(0.5);
    expect(curveLength(arc)).toBeCloseTo(Math.PI,12);
    expect(curveBounds(arc)).toEqual({minX:0,minY:0,maxX:2,maxY:2});
  });
  it('splits, trims and reverses curves without changing their locus', () => {
    const arc={kind:'arc' as const,center:{x:0,y:0},radius:3,startAngle:0,sweep:Math.PI};
    const [first,second]=curveSplit(arc,0.4);
    expect(curveLength(first)+curveLength(second)).toBeCloseTo(curveLength(arc),12);
    const trimmed=curveTrim(arc,0.25,0.75);
    expect(curveLength(trimmed)).toBeCloseTo(curveLength(arc)*0.5,12);
    expect(curvePointAt(curveReverse(arc),0)).toEqual(curvePointAt(arc,1));
    expect(curveIsClosed({kind:'circle',center:{x:0,y:0},radius:1})).toBe(true);
  });
  it('handles full circles and rejects invalid curve parameters', () => {
    const circle={kind:'circle' as const,center:{x:1,y:2},radius:2};
    expect(curveLength(circle)).toBeCloseTo(4*Math.PI,12);
    expect(curveBounds(circle)).toEqual({minX:-1,minY:0,maxX:3,maxY:4});
    expect(() => curvePointAt(circle,1.1)).toThrow(/parameter/);
    expect(() => curveSplit(circle,0)).toThrow(/split parameter/);
    expect(() => curveLength({...circle,radius:0})).toThrow(/positive/);
  });
});
