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

  it('keeps explicit longitude/latitude CSV coordinates in WGS 84 even when a projected CRS is selected', async () => {
    const file = new File(['Name,Longitude,Latitude\nIntake,38.5,-3.2\n'], 'geographic.csv');
    const rows = await parseGisImportFile(file, 'EPSG:21037');
    expect(rows[0].geometry.coordinates).toEqual([38.5, -3.2]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:4326');
  });

  it('allows explicit Arc 1960 geographic CSV coordinates', async () => {
    const file = new File(['Name,Longitude,Latitude\nIntake,38.5,-3.2\n'], 'arc1960.csv');
    const rows = await parseGisImportFile(file, 'EPSG:4210');
    expect(rows[0].geometry.coordinates).toEqual([38.5, -3.2]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:4210');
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

  it('accepts Arc 1960 / UTM 37S Easting and Northing when the CRS is explicitly selected', async () => {
    const file = new File(['Asset,Easting (m),Northing (m),Diameter_mm\nMain,550000,9630000,200\n'], 'survey.csv');
    const rows = await parseGisImportFile(file, 'EPSG:21037');
    expect(rows[0].geometry.coordinates).toEqual([550000, 9630000]);
    expect(rows[0].properties).toMatchObject({ Diameter_mm: '200', __sourceCrs: 'EPSG:21037' });
  });

  it('accepts projected X/Y CSV coordinates only with an explicit projected CRS', async () => {
    const file = new File(['Name,X,Y\nJ1,550000,9630000\n'], 'xy.csv');
    const rows = await parseGisImportFile(file, 'EPSG:32737');
    expect(rows[0].geometry.coordinates).toEqual([550000, 9630000]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:32737');
  });

  it('reads the CRS declaration from legacy GeoJSON before map reprojection', async () => {
    const file = new File([JSON.stringify({
      type: 'FeatureCollection',
      crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::21037' } },
      features: [{ type: 'Feature', properties: { name: 'Plot 1' }, geometry: { type: 'Point', coordinates: [550000, 9630000] } }]
    })], 'survey.geojson', { type: 'application/geo+json' });
    const rows = await parseGisImportFile(file);
    expect(rows[0].geometry.coordinates).toEqual([550000, 9630000]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:21037');
  });

  it('rejects malformed coordinate rows rather than importing misplaced points', async () => {
    const file = new File(['name,lon,lat\nBad,550000,9630000\n'], 'bad.csv');
    await expect(parseGisImportFile(file)).rejects.toThrow(/invalid coordinates for EPSG:4326/);
  });

  it('reports unsupported formats clearly', async () => {
    const file = new File(['anything'], 'survey.xlsx');
    await expect(parseGisImportFile(file)).rejects.toThrow(/Supported formats: CSV, KML, KMZ and GeoJSON/);
  });
});
