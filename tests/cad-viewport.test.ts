import { describe, expect, it } from 'vitest';
import { fitCadViewport } from '../cad-viewport';

describe('CAD zoom extents', () => {
  const current = { x: 0, y: 0, width: 1000, height: 650 };

  it('fits line and rectangle extents with a readable margin while preserving viewport aspect', () => {
    const fitted = fitCadViewport([
      { type: 'line', points: [{ x: 100, y: 200 }, { x: 300, y: 400 }] },
      { type: 'rect', points: [{ x: 500, y: 600 }, { x: 700, y: 800 }] },
    ], current);
    expect(fitted.x).toBeLessThan(100);
    expect(fitted.y).toBeLessThan(200);
    expect(fitted.x + fitted.width).toBeGreaterThan(700);
    expect(fitted.y + fitted.height).toBeGreaterThan(800);
    expect(fitted.width / fitted.height).toBeCloseTo(1000 / 650, 10);
  });

  it('includes full circle radius and cardinal extrema of bulged polyline arcs', () => {
    const fitted = fitCadViewport([
      { type: 'circle', points: [{ x: 100, y: 100 }], radius: 25 },
      { type: 'polyline', points: [{ x: 200, y: 100 }, { x: 300, y: 100 }], bulges: [1] },
    ], current);
    expect(fitted.x).toBeLessThanOrEqual(75);
    expect(fitted.y).toBeLessThan(50);
    expect(fitted.x + fitted.width).toBeGreaterThanOrEqual(300);
  });

  it('returns the current view for an empty drawing and rejects invalid viewports', () => {
    expect(fitCadViewport([], current)).toEqual(current);
    expect(() => fitCadViewport([], { ...current, width: 0 })).toThrow(/positive/);
  });
});
