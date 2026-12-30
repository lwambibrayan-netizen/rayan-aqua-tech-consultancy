export type CadGisReference = Readonly<{
  schemaVersion: 1;
  sourceCrs: 'EPSG:4326';
  targetCrs: string;
  originEastingM: number;
  originNorthingM: number;
  originLongitude: number;
  originLatitude: number;
  units: 'm';
}>;

/** Select the WGS 84 UTM zone containing the centre of a geographic dataset. */
export function inferWgs84UtmEpsg(coordinates: readonly (readonly number[])[]): string {
  const valid = coordinates.filter(point => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90);
  if (!valid.length) throw new Error('GIS import needs valid WGS 84 longitude/latitude coordinates before a CAD projection can be selected.');
  const longitude = valid.reduce((sum, point) => sum + point[0], 0) / valid.length;
  const latitude = valid.reduce((sum, point) => sum + point[1], 0) / valid.length;
  const zone = Math.max(1, Math.min(60, Math.floor((longitude + 180) / 6) + 1));
  return 'EPSG:' + ((latitude < 0 ? 32700 : 32600) + zone);
}

/** Collect coordinate pairs from arbitrarily nested GeoJSON geometry coordinates. */
export function collectGisCoordinatePairs(value: unknown): number[][] {
  const points: number[][] = [];
  const visit = (item: unknown): void => {
    if (!Array.isArray(item)) return;
    if (item.length >= 2 && typeof item[0] === 'number' && typeof item[1] === 'number') {
      if (Number.isFinite(item[0]) && Number.isFinite(item[1])) points.push([item[0], item[1]]);
      return;
    }
    item.forEach(visit);
  };
  visit(value);
  return points;
}

export function toCadLocalPoint(coordinate: readonly number[], reference: Pick<CadGisReference, 'originEastingM' | 'originNorthingM'>): { x: number; y: number } {
  if (coordinate.length < 2 || !Number.isFinite(coordinate[0]) || !Number.isFinite(coordinate[1])) throw new Error('Projected GIS coordinate is invalid.');
  return { x: coordinate[0] - reference.originEastingM, y: coordinate[1] - reference.originNorthingM };
}
