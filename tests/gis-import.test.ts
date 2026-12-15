import { describe, expect, it } from 'vitest';
import { parseGisImportFile } from '../gis-import';

describe('GIS file import parsing', () => {
  it('imports CSV longitude/latitude points and preserves attributes', async () => {
    const file = new File([
      'Name,Longitude,Latitude,Elevation_m,Material\n',
      'Intake,-38.456, -3.123,42.5,HDPE\n',
      '"Tank, North",-38.457,-3.124,43.1,Steel\n'
    ], 'survey.csv', { type: 'text/csv' });
    const rows = await parseGisImportFile(file);
    expect(rows).toHaveLength(2);
    expect(rows[0].geometry).toEqual({ type: 'Point', coordinates: [-38.456, -3.123] });
    expect(rows[0].properties).toMatchObject({ Name: 'Intake', Elevation_m: '42.5', Material: 'HDPE' });
    expect(rows[1].properties.name).toBe('Tank, North');
  });

  it('supports semicolon-delimited CSV files', async () => {
    const file = new File(['id;lon;lat\nP1;38.5;-3.2\n'], 'points.csv');
    const rows = await parseGisImportFile(file);
    expect(rows[0].geometry.coordinates).toEqual([38.5, -3.2]);
  });

  it('does not silently treat projected Easting/Northing as WGS84', async () => {
    const file = new File(['id,easting,northing\nP1,550000,9630000\n'], 'utm.csv');
    await expect(parseGisImportFile(file)).rejects.toThrow(/projected Easting\/Northing/);
  });

  it('rejects malformed coordinate rows rather than importing misplaced points', async () => {
    const file = new File(['name,lon,lat\nBad,550000,9630000\n'], 'bad.csv');
    await expect(parseGisImportFile(file)).rejects.toThrow(/invalid WGS84/);
  });

  it('reports unsupported formats clearly', async () => {
    const file = new File(['anything'], 'survey.xlsx');
    await expect(parseGisImportFile(file)).rejects.toThrow(/Supported formats: CSV, KML, KMZ and GeoJSON/);
  });
});
