import { describe, expect, it } from 'vitest';
import { collectGisCoordinatePairs, inferWgs84UtmEpsg, toCadLocalPoint, type CadGisReference } from '../cad-gis-reference';

describe('AquaCAD GIS coordinate reference', () => {
  it('selects WGS 84 / UTM zone 37S for the Kenyan coast', () => {
    expect(inferWgs84UtmEpsg([[38.5, -3.2], [39.0, -4.0]])).toBe('EPSG:32737');
  });
  it('selects the correct zone and hemisphere outside the Kenyan coast', () => {
    expect(inferWgs84UtmEpsg([[-1, 5]])).toBe('EPSG:32630');
    expect(inferWgs84UtmEpsg([[34, -1]])).toBe('EPSG:32736');
  });
  it('rejects empty or invalid geographic datasets', () => {
    expect(() => inferWgs84UtmEpsg([])).toThrow(/valid WGS 84/);
    expect(() => inferWgs84UtmEpsg([[550000, 9630000]])).toThrow(/valid WGS 84/);
  });
  it('collects coordinate pairs from nested polygon and multi-geometry coordinates', () => {
    expect(collectGisCoordinatePairs([[[38.5,-3.2],[38.6,-3.2]],[[38.6,-3.3],[38.5,-3.3]]])).toEqual([[38.5,-3.2],[38.6,-3.2],[38.6,-3.3],[38.5,-3.3]]);
  });
  it('translates projected coordinates into a metre-based project-local frame', () => {
    const reference: CadGisReference = { schemaVersion: 1, sourceCrs: 'EPSG:4326', targetCrs: 'EPSG:32737', originEastingM: 500000, originNorthingM: 9600000, originLongitude: 38.5, originLatitude: -3.2, units: 'm' };
    expect(toCadLocalPoint([500125.5, 9600040], reference)).toEqual({ x: 125.5, y: 40 });
  });
});
