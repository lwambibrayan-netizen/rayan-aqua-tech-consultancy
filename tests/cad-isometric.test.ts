import { describe, expect, it } from 'vitest';
import { nextIsoPlane, snapToIsometricGrid, type IsoPlane } from '../cad-isometric';

describe('isometric drafting grid', () => {
  it('snaps to the selected isometric lattice and preserves the origin', () => {
    const origin = { x: 10, y: -5 };
    const point = { x: 16.1, y: 0.1 };
    const snapped = snapToIsometricGrid(point, origin, 5, 'TOP');
    expect(snapped.x).toBeCloseTo(10 + 5 * (Math.cos(Math.PI / 6) + Math.cos(5 * Math.PI / 6)), 8);
    expect(snapped.y).toBeCloseTo(-5 + 5 * (Math.sin(Math.PI / 6) + Math.sin(5 * Math.PI / 6)), 8);
    expect(snapToIsometricGrid(origin, origin, 2, 'LEFT')).toEqual(origin);
  });

  it('uses different lattices for left, top and right isoplanes', () => {
    const point = { x: 7.4, y: 4.1 }, origin = { x: 0, y: 0 };
    const planes: IsoPlane[] = ['LEFT', 'TOP', 'RIGHT'];
    const values = planes.map(plane => snapToIsometricGrid(point, origin, 2, plane));
    expect(values[0]).not.toEqual(values[1]);
    expect(values[1]).not.toEqual(values[2]);
  });

  it('cycles left, top, right and back to left', () => {
    expect(nextIsoPlane('LEFT')).toBe('TOP');
    expect(nextIsoPlane('TOP')).toBe('RIGHT');
    expect(nextIsoPlane('RIGHT')).toBe('LEFT');
  });

  it('rejects invalid coordinates and grid spacing', () => {
    expect(() => snapToIsometricGrid({ x: NaN, y: 0 }, { x: 0, y: 0 }, 1, 'TOP')).toThrow(/finite/);
    expect(() => snapToIsometricGrid({ x: 0, y: 0 }, { x: 0, y: 0 }, 0, 'TOP')).toThrow(/spacing/);
  });
});
