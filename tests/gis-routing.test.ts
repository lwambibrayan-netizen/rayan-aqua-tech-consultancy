import { describe, expect, it } from 'vitest';
import { gisSegmentIntersectsObstacle } from '../gis-routing';

const obstacle = { type: 'Polygon' as const, coordinates: [[[38.5,-3.2],[38.501,-3.2],[38.501,-3.199],[38.5,-3.199],[38.5,-3.2]]] };

describe('GIS route obstacle intersection', () => {
  it('blocks a route segment that crosses an obstacle polygon', () => {
    expect(gisSegmentIntersectsObstacle([38.4995,-3.1995],[38.5015,-3.1995],[obstacle])).toBe(true);
  });
  it('allows a route segment that remains outside obstacle polygons', () => {
    expect(gisSegmentIntersectsObstacle([38.4995,-3.201],[38.5015,-3.201],[obstacle])).toBe(false);
  });
  it('rejects malformed route segment coordinates', () => {
    expect(() => gisSegmentIntersectsObstacle([38.5],[38.6,-3.2],[obstacle])).toThrow(/finite longitude/);
  });
});
