export type ImportedGisFeature = {
  type: 'Feature';
  id?: string | number;
  geometry: { type: 'Point' | 'LineString' | 'Polygon'; coordinates: any };
  properties: Record<string, unknown>;
};

function feature(name: string, type: ImportedGisFeature['geometry']['type'], coordinates: any, properties: Record<string, unknown> = {}): ImportedGisFeature {
  return { type: 'Feature', geometry: { type, coordinates }, properties: { name, ...properties } };
}

/** Expand GeoJSON multi-geometries and geometry collections into simple editable features.
 * This keeps the workspace's canonical Point/LineString/Polygon model lossless at the
 * part level instead of silently dropping common GeoPackage/Shapefile geometries.
 */
export function expandGisGeometry(geometry: any): Array<{ type: 'Point' | 'LineString' | 'Polygon'; coordinates: any }> {
  if (!geometry || typeof geometry !== 'object') return [];
  if (geometry.type === 'Point' || geometry.type === 'LineString' || geometry.type === 'Polygon') {
    return [{ type: geometry.type, coordinates: geometry.coordinates }];
  }
  if (geometry.type === 'MultiPoint' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates.map((coordinates: any) => ({ type: 'Point' as const, coordinates }));
  }
  if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates.map((coordinates: any) => ({ type: 'LineString' as const, coordinates }));
  }
  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates.map((coordinates: any) => ({ type: 'Polygon' as const, coordinates }));
  }
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return geometry.geometries.flatMap(expandGisGeometry);
  }
  return [];
}

function csvRows(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const candidates = [',', ';', '\t'];
  const delimiter = candidates.sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === delimiter) { row.push(cell.trim()); cell = ''; }
    else if (!quoted && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(value => value !== '')) rows.push(row);
  return rows;
}

function parseCsv(text: string, sourceCrs: string): ImportedGisFeature[] {
  const rows = csvRows(text);
  if (rows.length < 2) throw new Error('CSV must contain a header row and at least one data row.');
  const headers = rows[0].map(value => value.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const find = (names: string[]) => headers.findIndex(header => names.includes(header));
  const geographicLonIndex = find(['longitude', 'longitudedegrees', 'lon', 'long', 'lng']);
  const geographicLatIndex = find(['latitude', 'latitudedegrees', 'lat']);
  const eastIndex = find(['easting', 'east', 'eastings', 'eastingm', 'utmeasting', 'utmeastingm']);
  const northIndex = find(['northing', 'north', 'northings', 'northingm', 'utmnorthing', 'utmnorthingm']);
  const xIndex = find(['x', 'xcoord']), yIndex = find(['y', 'ycoord']);
  let lonIndex = -1, latIndex = -1, coordinateCrs = sourceCrs;
  if (geographicLonIndex >= 0 && geographicLatIndex >= 0) {
    lonIndex = geographicLonIndex; latIndex = geographicLatIndex;
    coordinateCrs = sourceCrs === 'EPSG:4210' ? 'EPSG:4210' : 'EPSG:4326';
  } else if (eastIndex >= 0 && northIndex >= 0) {
    if (sourceCrs === 'EPSG:4326') throw new Error('This CSV contains projected Easting/Northing coordinates. Select the correct Arc 1960 or WGS 84 UTM zone before importing.');
    lonIndex = eastIndex; latIndex = northIndex;
  } else if (xIndex >= 0 && yIndex >= 0) {
    lonIndex = xIndex; latIndex = yIndex;
  } else {
    throw new Error('CSV coordinate columns were not detected. Include longitude/latitude, X/Y or Easting/Northing columns.');
  }
  const isGeographicCrs = coordinateCrs === 'EPSG:4326' || coordinateCrs === 'EPSG:4210';
  const nameIndex = find(['name', 'id', 'label', 'pointname', 'assetid', 'featureid', 'plotid']);
  const groupIndex = find(['featureid', 'plotid', 'assetid', 'lineid', 'routeid', 'objectid', 'id', 'name']);
  const geometryIndex = find(['geometrytype', 'geomtype', 'shapetype', 'featuretype']);
  const vertexIndex = find(['vertexindex', 'vertexno', 'vertex', 'sequence', 'seq', 'pointno', 'order', 'sortorder']);
  const records = rows.slice(1).map((row, index) => {
    const x = Number(row[lonIndex]), y = Number(row[latIndex]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (isGeographicCrs && (Math.abs(x) > 180 || Math.abs(y) > 90))) {
      throw new Error('CSV row ' + (index + 2) + ' has invalid coordinates for ' + coordinateCrs + '.');
    }
    const properties: Record<string, unknown> = {};
    headers.forEach((header, column) => { if (header && column !== lonIndex && column !== latIndex) properties[rows[0][column] || header] = row[column] ?? ''; });
    properties.__sourceCrs = coordinateCrs;
    return { row, index, coordinates: [x, y], properties };
  });
  const output: ImportedGisFeature[] = [];
  const makePoint = (record: typeof records[number]) => output.push(feature(
    String((nameIndex >= 0 && record.row[nameIndex]) || (groupIndex >= 0 && record.row[groupIndex]) || 'CSV point ' + (record.index + 1)),
    'Point', record.coordinates, record.properties
  ));
  const hasGroupedGeometry = geometryIndex >= 0 || (groupIndex >= 0 && vertexIndex >= 0);
  if (!hasGroupedGeometry) {
    records.forEach(makePoint);
    return output;
  }
  const groups = new Map<string, typeof records>();
  records.forEach(record => {
    const groupKey = String((groupIndex >= 0 && record.row[groupIndex]) || 'CSV feature ' + (record.index + 1));
    const typeKey = geometryIndex >= 0 ? String(record.row[geometryIndex] || '').toLowerCase() : '';
    const key = groupKey + '::' + typeKey;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(record);
  });
  groups.forEach(group => {
    const declared = geometryIndex >= 0 ? String(group[0].row[geometryIndex] || '').toLowerCase() : '';
    const compact = declared.replace(/[^a-z]/g, '');
    if (compact.includes('point')) { group.forEach(makePoint); return; }
    const ordered = vertexIndex >= 0 ? [...group].sort((a,b) => Number(a.row[vertexIndex]) - Number(b.row[vertexIndex])) : group;
    if (ordered.length === 1 && !compact) { makePoint(ordered[0]); return; }
    const coordinates = ordered.map(record => record.coordinates);
    const closed = coordinates.length > 2 && coordinates[0][0] === coordinates[coordinates.length-1][0] && coordinates[0][1] === coordinates[coordinates.length-1][1];
    const polygon = compact.includes('polygon') || compact.includes('area') || compact.includes('boundary') || compact.includes('plot') || (!compact && closed);
    const line = compact.includes('line') || compact.includes('road') || compact.includes('river') || compact.includes('pipe') || compact.includes('route') || compact.includes('path');
    const type: ImportedGisFeature['geometry']['type'] = polygon ? 'Polygon' : line || coordinates.length > 1 ? 'LineString' : 'Point';
    if (type === 'Polygon' && coordinates.length < 3) throw new Error('CSV polygon "' + group[0].row[groupIndex] + '" requires at least three vertices.');
    if (type === 'LineString' && coordinates.length < 2) throw new Error('CSV line "' + group[0].row[groupIndex] + '" requires at least two vertices.');
    if (type === 'Polygon' && !closed) coordinates.push(coordinates[0]);
    const label = String((nameIndex >= 0 && group[0].row[nameIndex]) || (groupIndex >= 0 && group[0].row[groupIndex]) || 'CSV feature ' + (group[0].index + 1));
    output.push(feature(label, type, type === 'Polygon' ? [coordinates] : coordinates, group[0].properties));
  });
  return output;
}

function parseKml(text: string): ImportedGisFeature[] {
  if (typeof DOMParser === 'undefined') throw new Error('KML parsing requires a modern browser.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The KML document is malformed.');
  const output: ImportedGisFeature[] = [];
  const descendants = (root: Element, tag: string) => Array.from(root.getElementsByTagNameNS('*', tag));
  const coordinatePairs = (node: Element) => (node.textContent || '').trim().split(/\s+/).filter(Boolean).map(token => {
    const values = token.split(',').map(Number);
    if (values.length < 2 || !Number.isFinite(values[0]) || !Number.isFinite(values[1]) || Math.abs(values[0]) > 180 || Math.abs(values[1]) > 90) throw new Error('KML contains invalid longitude/latitude coordinates.');
    return values.slice(0, 3);
  });
  const add = (name: string, type: ImportedGisFeature['geometry']['type'], coords: any, properties: Record<string, unknown>) => {
    if (coords?.length) output.push(feature(name || type, type, coords, properties));
  };
  Array.from(doc.getElementsByTagNameNS('*', 'Placemark')).forEach((placemark, index) => {
    const name = descendants(placemark, 'name')[0]?.textContent?.trim() || 'KML feature ' + (index + 1);
    const properties: Record<string, unknown> = {};
    descendants(placemark, 'Data').forEach(item => { const key = item.getAttribute('name'); const value = descendants(item, 'value')[0]?.textContent || ''; if (key) properties[key] = value; });
    descendants(placemark, 'SimpleData').forEach(item => { const key = item.getAttribute('name'); if (key) properties[key] = item.textContent || ''; });
    descendants(placemark, 'Point').forEach(node => add(name, 'Point', coordinatePairs(descendants(node, 'coordinates')[0] || node)[0], properties));
    descendants(placemark, 'LineString').forEach(node => add(name, 'LineString', coordinatePairs(descendants(node, 'coordinates')[0] || node), properties));
    descendants(placemark, 'Polygon').forEach(node => {
      const boundaryNodes = [descendants(node, 'outerBoundaryIs')[0] || node, ...descendants(node, 'innerBoundaryIs')];
      const rings = boundaryNodes.map(boundary => {
        const coordinates = descendants(boundary, 'coordinates')[0];
        if (!coordinates) return [];
        const ring = coordinatePairs(coordinates);
        if (ring.length >= 3 && JSON.stringify(ring[0]) !== JSON.stringify(ring[ring.length - 1])) ring.push(ring[0]);
        return ring;
      }).filter(ring => ring.length >= 4);
      if (rings.length) add(name, 'Polygon', rings, properties);
    });
  });
  if (!output.length) throw new Error('No supported KML Point, LineString or Polygon placemarks were found.');
  return output;
}

async function unzipKml(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  let end = -1;
  for (let i = Math.max(0, bytes.length - 65557); i <= bytes.length - 22; i++) if (view.getUint32(i, true) === 0x06054b50) end = i;
  if (end < 0) throw new Error('KMZ archive directory is missing or invalid.');
  const count = view.getUint16(end + 10, true), offset = view.getUint32(end + 16, true);
  let cursor = offset, fallback = '';
  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('KMZ archive entry is invalid.');
    const method = view.getUint16(cursor + 10, true), compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const filename = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true), localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(dataStart, dataStart + compressedSize);
    if (filename.toLowerCase().endsWith('.kml')) {
      let data: Uint8Array;
      if (method === 0) data = compressed;
      else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        data = new Uint8Array(await new Response(stream).arrayBuffer());
      } else throw new Error('This KMZ uses an unsupported ZIP compression method.');
      const decoded = new TextDecoder().decode(data);
      if (filename.toLowerCase().split('/').pop() === 'doc.kml') return decoded;
      if (!fallback) fallback = decoded;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (!fallback) throw new Error('No KML document was found inside this KMZ archive.');
  return fallback;
}

export async function parseGisImportFile(file: File, csvSourceCrs = 'EPSG:4326'): Promise<ImportedGisFeature[]> {
  const extension = file.name.toLowerCase().split('.').pop();
  if (extension === 'csv') return parseCsv(await file.text(), csvSourceCrs);
  if (extension === 'kml') return parseKml(await file.text());
  if (extension === 'kmz') return parseKml(await unzipKml(await file.arrayBuffer()));
  if (extension === 'json' || extension === 'geojson') {
    const parsed = JSON.parse(await file.text());
    const source = parsed?.featureCollection ?? parsed;
    const rows = source?.type === 'FeatureCollection' ? source.features : source?.type === 'Feature' ? [source] : [];
    const declaredCrs = String(parsed?.crs?.properties?.name || source?.crs?.properties?.name || '').trim();
    const epsgMatch = /EPSG/i.test(declaredCrs) ? declaredCrs.match(/(\d{4,6})$/) : null;
    const geoJsonCrs = epsgMatch ? 'EPSG:' + epsgMatch[1] : 'EPSG:4326';
    return rows.flatMap((item: any, rowIndex: number) => {
      const geometries = expandGisGeometry(item?.geometry);
      const sourceId = item.id ?? 'feature-' + (rowIndex + 1);
      return geometries.map((geometry, partIndex) => ({
        type: 'Feature' as const,
        id: geometries.length > 1 ? String(sourceId) + ':part:' + (partIndex + 1) : item.id,
        geometry,
        properties: { ...(item.properties || {}), ...(geometries.length > 1 ? { __sourceFeatureId: item.id ?? null, __geometryPart: partIndex + 1 } : {}), ...(geoJsonCrs !== 'EPSG:4326' ? { __sourceCrs: geoJsonCrs } : {}) }
      }));
    });
  }
  throw new Error('Unsupported GIS file. Supported formats: CSV, KML, KMZ and GeoJSON.');
}
