import { describe, expect, it } from 'vitest';
import { surfaceClosestPoint, surfaceCurvatures, surfaceNormalAt, surfacePointAt } from '../cad-surfaces';

describe('AquaCAD analytic surface primitives', () => {
  it('evaluates planes and projects points to the plane', () => {
    const plane={kind:'plane' as const,origin:{x:0,y:0,z:2},uAxis:{x:1,y:0,z:0},vAxis:{x:0,y:1,z:0}};
    expect(surfacePointAt(plane,3,4)).toEqual({x:3,y:4,z:2});
    expect(surfaceNormalAt(plane,0,0)).toEqual({x:0,y:0,z:1});
    expect(surfaceClosestPoint(plane,{x:3,y:4,z:9})).toEqual({x:3,y:4,z:2});
    expect(surfaceCurvatures(plane,0,0)).toEqual({principal1:0,principal2:0});
  });
  it('evaluates sphere normals, curvature and closest points', () => {
    const sphere={kind:'sphere' as const,center:{x:0,y:0,z:0},radius:2};
    expect(surfacePointAt(sphere,0,0)).toEqual({x:2,y:0,z:0});
    expect(surfaceNormalAt(sphere,0,0)).toEqual({x:1,y:0,z:0});
    expect(surfaceCurvatures(sphere,0,0)).toEqual({principal1:0.5,principal2:0.5});
    expect(surfaceClosestPoint(sphere,{x:0,y:0,z:5})).toEqual({x:0,y:0,z:2});
  });
  it('evaluates cylinders and cones using orthonormal local frames', () => {
    const cylinder={kind:'cylinder' as const,origin:{x:0,y:0,z:0},axis:{x:0,y:0,z:1},reference:{x:1,y:0,z:0},radius:2};
    expect(surfacePointAt(cylinder,0,3)).toEqual({x:2,y:0,z:3});
    expect(surfaceNormalAt(cylinder,0,3)).toEqual({x:1,y:0,z:0});
    expect(surfaceCurvatures(cylinder,0,0)).toEqual({principal1:0.5,principal2:0});
    const cone={kind:'cone' as const,origin:{x:0,y:0,z:0},axis:{x:0,y:0,z:1},reference:{x:1,y:0,z:0},halfAngle:Math.PI/4};
    expect(surfacePointAt(cone,0,2)).toEqual({x:1.9999999999999998,y:0,z:2});
    expect(() => surfacePointAt(cone,0,-1)).toThrow(/non-negative/);
    expect(() => surfaceCurvatures(cone,0,0)).toThrow(/singular/);
  });
  it('evaluates ring tori and rejects self-intersecting spindle tori', () => {
    const torus={kind:'torus' as const,center:{x:0,y:0,z:0},axis:{x:0,y:0,z:1},reference:{x:1,y:0,z:0},majorRadius:3,minorRadius:1};
    expect(surfacePointAt(torus,0,0)).toEqual({x:4,y:0,z:0});
    expect(surfaceNormalAt(torus,0,0)).toEqual({x:1,y:0,z:0});
    expect(surfaceCurvatures(torus,0,0)).toEqual({principal1:1,principal2:0.25});
    expect(() => surfacePointAt({...torus,majorRadius:0.5},0,0)).toThrow(/major radius/);
  });
});
