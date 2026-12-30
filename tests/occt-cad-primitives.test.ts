import {describe,expect,it} from 'vitest';
import {createRegularPolygon} from '../occt-cad-primitives';

describe('AquaCAD regular polygon geometry',()=>{
  it('creates an inscribed hexagon with six finite vertices',()=>{
    const result=createRegularPolygon({x:10,y:20},5,6);
    expect(result.closed).toBe(true);
    expect(result.points).toHaveLength(6);
    expect(Math.hypot(result.points[0].x-10,result.points[0].y-20)).toBeCloseTo(5);
  });
  it('creates a circumscribed polygon whose edges are the requested radius from the centre',()=>{
    const result=createRegularPolygon({x:0,y:0},4,4,'circumscribed');
    const edgeDistance=Math.abs(result.points[0].x+result.points[1].x)/2;
    expect(edgeDistance).toBeCloseTo(4);
  });
  it('rejects invalid side counts and radii',()=>{
    expect(()=>createRegularPolygon({x:0,y:0},2,2)).toThrow(/3 to 1000/);
    expect(()=>createRegularPolygon({x:0,y:0},0,5)).toThrow(/greater than zero/);
  });
});
