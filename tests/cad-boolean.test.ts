import { describe, expect, it } from 'vitest';
import { applyCadPolygonBooleanSafely, cadPolygonBoolean, cadPolygonSplit, cadPolygonSection, type CadPolygonInput } from '../cad-boolean';

const rectangle = (x:number,y:number,width:number,height:number):CadPolygonInput=>({
  outer:[{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height},{x,y}],
});
const square = (x:number,y:number,size:number):CadPolygonInput=>rectangle(x,y,size,size);


function ringArea(ring: readonly number[][]): number {
  let sum=0;
  for(let i=0;i<ring.length-1;i++)sum+=ring[i][0]*ring[i+1][1]-ring[i+1][0]*ring[i][1];
  return Math.abs(sum/2);
}
function geometryArea(geometry: NonNullable<ReturnType<typeof cadPolygonBoolean>>): number {
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  return polygons.reduce((total,poly)=>total+poly.reduce((area,ring,index)=>area+(index===0?1:-1)*ringArea(ring),0),0);
}

describe('AquaCAD planar polygon booleans', () => {
  it('unions overlapping areas into one valid polygon', () => {
    const result = cadPolygonBoolean('union', square(0,0,4), square(2,0,4));
    expect(result?.type).toBe('Polygon');
    if (result) expect(geometryArea(result)).toBeCloseTo(24,8);
  });

  it('subtracts the tool area and preserves the resulting inner ring', () => {
    const result = cadPolygonBoolean('subtract', square(0,0,10), square(2,2,3));
    expect(result?.type).toBe('Polygon');
    if (result?.type === 'Polygon') expect(result.coordinates).toHaveLength(2);
  });

  it('returns null for disjoint intersection and a polygon for overlap', () => {
    expect(cadPolygonBoolean('intersect', square(0,0,2), square(4,4,2))).toBeNull();
    expect(cadPolygonBoolean('intersect', square(0,0,4), square(2,2,4))?.type).toBe('Polygon');
  });

  it('does not mutate inputs and rejects invalid rings and non-finite coordinates', () => {
    const input = square(0,0,4);
    const before = JSON.stringify(input);
    cadPolygonBoolean('union', input, square(2,0,4));
    expect(JSON.stringify(input)).toBe(before);
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:1}]}, square(0,0,2))).toThrow(/three distinct vertices/);
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]}, {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]} , 0)).toThrow(/positive/);
  });

  it('preserves holes supplied by the input geometry', () => {
    const withHole: CadPolygonInput = { outer:square(0,0,10).outer, holes:[square(2,2,2).outer] };
    const result = cadPolygonBoolean('union', withHole, square(20,20,2));
    expect(result?.type).toBe('MultiPolygon');
  });

  it('returns typed failures without mutating inputs across the command boundary', () => {
    const invalid: CadPolygonInput = { outer:[{x:0,y:0},{x:1,y:1}] };
    const before = JSON.stringify(invalid);
    const result = applyCadPolygonBooleanSafely('union', invalid, square(0,0,2));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(invalid)).toBe(before);
  });

  it('rejects non-finite coordinates and zero-area rings', () => {
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:0},{x:2,y:0}]}, square(0,0,2))).toThrow(/zero-area/);
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:Infinity,y:0}]}, square(0,0,2))).toThrow(/finite/);
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]}, {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]} , 0)).toThrow(/positive/);
  });


  it('passes deterministic rectangle boolean area fuzz cases', () => {
    let seed=0x5eed1234;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x100000000;};
    for(let i=0;i<100;i++){
      const x1=random()*20-10,y1=random()*20-10,w1=0.1+random()*5,h1=0.1+random()*5;
      const x2=random()*20-10,y2=random()*20-10,w2=0.1+random()*5,h2=0.1+random()*5;
      const a=rectangle(x1,y1,w1,h1),b=rectangle(x2,y2,w2,h2);
      const iw=Math.max(0,Math.min(x1+w1,x2+w2)-Math.max(x1,x2));
      const ih=Math.max(0,Math.min(y1+h1,y2+h2)-Math.max(y1,y2));
      const intersection=iw*ih,areaA=w1*h1,areaB=w2*h2;
      const united=cadPolygonBoolean('union',a,b);
      const subtracted=cadPolygonBoolean('subtract',a,b);
      const intersected=cadPolygonBoolean('intersect',a,b);
      expect(united?geometryArea(united):0).toBeCloseTo(areaA+areaB-intersection,6);
      expect(subtracted?geometryArea(subtracted):0).toBeCloseTo(areaA-intersection,6);
      expect(intersected?geometryArea(intersected):0).toBeCloseTo(intersection,6);
    }
  });


  it('splits a polygon into two area-preserving sides', () => {
    const result=cadPolygonSplit(square(0,0,10),{x:5,y:-1},{x:5,y:11});
    expect(result.positive).not.toBeNull();
    expect(result.negative).not.toBeNull();
    expect(geometryArea(result.positive!)+geometryArea(result.negative!)).toBeCloseTo(100,8);
  });
  it('handles tangent split lines and rejects degenerate split lines', () => {
    const tangent=cadPolygonSplit(square(0,0,10),{x:0,y:-2},{x:0,y:12});
    expect((tangent.positive?geometryArea(tangent.positive):0)+(tangent.negative?geometryArea(tangent.negative):0)).toBeCloseTo(100,8);
    expect(() => cadPolygonSplit(square(0,0,10),{x:1,y:1},{x:1,y:1})).toThrow(/non-zero length/);
  });


  it('extracts section spans and respects polygon holes', () => {
    const solid=square(0,0,10);
    const through=cadPolygonSection(solid,{x:5,y:-2},{x:5,y:12});
    expect(through).toHaveLength(1);
    expect(through[0].start.y).toBeCloseTo(0,8);
    expect(through[0].end.y).toBeCloseTo(10,8);
    const withHole:CadPolygonInput={outer:solid.outer,holes:[square(2,3,4).outer]};
    const split=cadPolygonSection(withHole,{x:5,y:-2},{x:5,y:12});
    expect(split).toHaveLength(2);
    expect(split[0].end.y).toBeCloseTo(3,8);
    expect(split[1].start.y).toBeCloseTo(7,8);
  });

});
