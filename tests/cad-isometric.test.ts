import { describe, expect, it } from 'vitest';
import { constrainToIsoplaneAxis, isoplaneTextRotationDeg, nextIsoPlane, snapToIsometricGrid, type IsoPlane } from '../cad-isometric';

describe('isometric drafting grid', () => {
  it('snaps to the selected isometric lattice and preserves the origin', () => {
    const origin = { x: 10, y: -5 };
    const point = { x: 16.1, y: 0.1 };
    const snapped = snapToIsometricGrid(point, origin, 5, 'TOP');
    expect(snapped.x).toBeCloseTo(10 + 10 * Math.cos(Math.PI / 6), 8);
    expect(snapped.y).toBeCloseTo(-5 + 10 * Math.sin(Math.PI / 6), 8);
    expect(snapToIsometricGrid(origin, origin, 2, 'LEFT')).toEqual(origin);
  });

  it('keeps the same isometric grid lattice across selectable isoplanes', () => {
    const point = { x: 2.1, y: 4.2 }, origin = { x: 0, y: 0 };
    const planes: IsoPlane[] = ['LEFT', 'TOP', 'RIGHT'];
    const values = planes.map(plane => snapToIsometricGrid(point, origin, 2, plane));
    expect(values[0].x).toBeCloseTo(values[1].x, 8);
    expect(values[0].y).toBeCloseTo(values[1].y, 8);
    expect(values[1].x).toBeCloseTo(values[2].x, 8);
    expect(values[1].y).toBeCloseTo(values[2].y, 8);
  });

  it('constrains construction to the active plane axes', () => {
    const origin = { x: 0, y: 0 };
    const cursor = { x: 6, y: 3 };
    const left = constrainToIsoplaneAxis(cursor, origin, 1, 'LEFT');
    const top = constrainToIsoplaneAxis(cursor, origin, 1, 'TOP');
    const right = constrainToIsoplaneAxis(cursor, origin, 1, 'RIGHT');
    expect(left).not.toEqual(top);
    expect(top).toEqual(right);
    expect(() => constrainToIsoplaneAxis(cursor, origin, 0, 'TOP')).toThrow(/spacing/);
  });

  it('provides distinct text baselines for each isoplane',()=>{
    expect(isoplaneTextRotationDeg('LEFT')).toBe(150);
    expect(isoplaneTextRotationDeg('TOP')).toBe(30);
    expect(isoplaneTextRotationDeg('RIGHT')).toBe(90);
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
