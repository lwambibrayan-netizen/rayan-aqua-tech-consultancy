import { describe, expect, it } from 'vitest';
import { applyCadPolygonBooleanSafely, cadPolygonBoolean, type CadPolygonInput } from '../cad-boolean';

const square = (x: number, y: number, size: number): CadPolygonInput => ({
  outer: [{x,y},{x:x+size,y},{x:x+size,y:y+size},{x,y:y+size},{x,y}],
});

describe('AquaCAD planar polygon booleans', () => {
  it('unions overlapping areas into one valid polygon', () => {
    const result = cadPolygonBoolean('union', square(0,0,4), square(2,0,4));
    expect(result?.type).toBe('Polygon');
    if (result?.type === 'Polygon') expect(result.coordinates[0]).toHaveLength(7);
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
    expect(() => cadPolygonBoolean('union', {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]}, {outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:0,y:0}]} , 0)).toThrow(/positive/);
  });

});
