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

  it('accepts Arc 1960 / UTM 36S Easting and Northing when the CRS is explicitly selected', async () => {
    const file = new File(['Asset,Easting (m),Northing (m)\nMain,550000,9630000\n'], 'survey-36s.csv');
    const rows = await parseGisImportFile(file, 'EPSG:21036');
    expect(rows[0].geometry.coordinates).toEqual([550000, 9630000]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:21036');
  });

  it('accepts WGS 84 / UTM 36S X/Y coordinates when the CRS is explicitly selected', async () => {
    const file = new File(['Name,X,Y\nJ1,550000,9630000\n'], 'xy-36s.csv');
    const rows = await parseGisImportFile(file, 'EPSG:32736');
    expect(rows[0].geometry.coordinates).toEqual([550000, 9630000]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:32736');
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

  it('groups ordered survey CSV vertices into pipeline lines and plot polygons', async () => {
    const file = new File([
      'Name,Feature_ID,Geometry_Type,Vertex_Index,Easting (m),Northing (m),Diameter_mm\n',
      'Main A,main-a,LineString,1,550000,9630000,200\n',
      'Main A,main-a,LineString,2,550100,9630100,200\n',
      'Plot 1,plot-1,Polygon,1,550200,9630200,\n',
      'Plot 1,plot-1,Polygon,2,550220,9630200,\n',
      'Plot 1,plot-1,Polygon,3,550220,9630220,\n'
    ], 'survey-vertices.csv');
    const rows = await parseGisImportFile(file, 'EPSG:21037');
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.geometry.type === 'LineString')?.geometry.coordinates).toEqual([[550000,9630000],[550100,9630100]]);
    expect(rows.find(row => row.geometry.type === 'Polygon')?.geometry.coordinates).toEqual([[[550200,9630200],[550220,9630200],[550220,9630220],[550200,9630200]]]);
    expect(rows[0].properties.__sourceCrs).toBe('EPSG:21037');
  });

  it('infers a closed polygon from repeated feature IDs and vertex order', async () => {
    const file = new File(['Plot_ID,Vertex,Longitude,Latitude\nP1,1,38.5,-3.2\nP1,2,38.51,-3.2\nP1,3,38.51,-3.21\nP1,4,38.5,-3.2\n'], 'plot.csv');
    const rows = await parseGisImportFile(file);
    expect(rows).toHaveLength(1);
    expect(rows[0].geometry.type).toBe('Polygon');
    expect(rows[0].geometry.coordinates[0]).toHaveLength(4);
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

  it('expands GeoJSON multi-geometries and geometry collections into editable features', async () => {
    const file = new File([JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', id: 'multi-line', properties: { name: 'Twin mains', category: 'Pipeline' }, geometry: { type: 'MultiLineString', coordinates: [[[38.5,-3.2],[38.51,-3.2]],[[38.52,-3.2],[38.53,-3.2]]] } },
        { type: 'Feature', id: 'collection', properties: { name: 'Survey assets' }, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [38.6,-3.3] }, { type: 'MultiPoint', coordinates: [[38.61,-3.3],[38.62,-3.3]] }] } }
      ]
    })], 'multi.geojson', { type: 'application/geo+json' });
    const rows = await parseGisImportFile(file);
    expect(rows).toHaveLength(5);
    expect(rows.map(row => row.geometry.type)).toEqual(['LineString','LineString','Point','Point','Point']);
    expect(rows[0].id).toBe('multi-line:part:1');
    expect(rows[1].properties).toMatchObject({ __sourceFeatureId: 'multi-line', __geometryPart: 2 });
    expect(rows[4].geometry.coordinates).toEqual([38.62,-3.3]);
  });

  it('reports unsupported formats clearly', async () => {
    const file = new File(['anything'], 'survey.xlsx');
    await expect(parseGisImportFile(file)).rejects.toThrow(/Supported formats: CSV, KML, KMZ and GeoJSON/);
  });
});
