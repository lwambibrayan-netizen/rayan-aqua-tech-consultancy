import { describe, expect, it } from 'vitest';
import {
  add3, bisectRoot, bounds3, bounds3Intersect, identityMatrix4, invertMatrix4,
  multiplyMatrix4, normalize3, orientedBounds3Intersect, quaternionFromAxisAngle, quaternionRotateVector,
  transformPoint3, solveLeastSquares, type Matrix4,
} from '../cad-math';

describe('AquaCAD 3D math foundation', () => {
  it('performs guarded vector arithmetic and normalization', () => {
    expect(add3({x:1,y:2,z:3},{x:2,y:3,z:4})).toEqual({x:3,y:5,z:7});
    const normalized=normalize3({x:0,y:3,z:4});
    expect(normalized.x).toBeCloseTo(0,12);
    expect(normalized.y).toBeCloseTo(0.6,12);
    expect(normalized.z).toBeCloseTo(0.8,12);
    expect(() => normalize3({x:0,y:0,z:0})).toThrow(/zero-length/);
  });
  it('rotates vectors using normalized axis-angle quaternions', () => {
    const q=quaternionFromAxisAngle({x:0,y:0,z:2},Math.PI/2);
    const rotated=quaternionRotateVector(q,{x:1,y:0,z:0});
    expect(rotated.x).toBeCloseTo(0,12);
    expect(rotated.y).toBeCloseTo(1,12);
    expect(rotated.z).toBeCloseTo(0,12);
  });
  it('multiplies, inverts and applies column-major matrices', () => {
    const translate=[...identityMatrix4()];translate[12]=10;translate[13]=-2;translate[14]=3;
    const point=transformPoint3(translate,{x:1,y:2,z:3});
    expect(point).toEqual({x:11,y:0,z:6});
    const inverse=invertMatrix4(translate);
    expect(transformPoint3(inverse,point)).toEqual({x:1,y:2,z:3});
    expect(multiplyMatrix4(translate,inverse)).toEqual(identityMatrix4());
    expect(() => invertMatrix4(Array(16).fill(0) as Matrix4)).toThrow(/singular/);
  });
  it('computes and intersects axis-aligned 3D bounds', () => {
    const a=bounds3([{x:0,y:0,z:0},{x:2,y:3,z:4}])!;
    const b=bounds3([{x:1,y:2,z:3},{x:5,y:5,z:5}])!;
    const c=bounds3([{x:6,y:6,z:6}])!;
    expect(bounds3Intersect(a,b)).toBe(true);
    expect(bounds3Intersect(a,c)).toBe(false);
    expect(bounds3([])).toBeNull();
  });

  it('intersects oriented boxes using the separating-axis theorem', () => {
    const unit={center:{x:0,y:0,z:0},axes:[{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}] as const,halfExtents:{x:1,y:1,z:1}};
    const touching={...unit,center:{x:2,y:0,z:0}};
    const separated={...unit,center:{x:2.1,y:0,z:0}};
    const rotated={...unit,center:{x:1.5,y:1.5,z:0},axes:[{x:Math.SQRT1_2,y:Math.SQRT1_2,z:0},{x:-Math.SQRT1_2,y:Math.SQRT1_2,z:0},{x:0,y:0,z:1}] as const};
    expect(orientedBounds3Intersect(unit,touching)).toBe(true);
    expect(orientedBounds3Intersect(unit,separated)).toBe(false);
    expect(orientedBounds3Intersect(unit,rotated)).toBe(true);
    expect(() => orientedBounds3Intersect({...unit,axes:[{x:2,y:0,z:0},unit.axes[1],unit.axes[2]] as const},unit)).toThrow(/unit length/);
  });


  it('solves bracketed scalar roots and rejects unbracketed intervals', () => {
    const result=bisectRoot(value=>value*value-2,0,2,1e-12,100);
    expect(result.converged).toBe(true);
    expect(result.root).toBeCloseTo(Math.SQRT2,10);
    expect(() => bisectRoot(value=>value*value+1,-1,1)).toThrow(/not bracketed/);
  });
  it('solves overdetermined least-squares systems with QR and detects rank deficiency', () => {
    const result=solveLeastSquares([[1,0],[1,1],[1,2]],[1,3,5]);
    expect(result[0]).toBeCloseTo(1,10);
    expect(result[1]).toBeCloseTo(2,10);
    expect(() => solveLeastSquares([[1,1],[2,2]],[1,2])).toThrow(/rank deficient/);
  });

});
