import { describe, expect, it } from 'vitest';
import { buildHydraulicGisTopology, normalizeHydraulicGisCategory } from '../gis-epanet-topology';

const point = (id: string, coordinate: number[], kind: 'J' | 'R' = 'J') => ({
  id, type: 'Point', category: kind === 'R' ? 'Water source' : 'Junction',
  geometry: { type: 'Point', coordinates: coordinate },
  coordinates: coordinate,
  properties: { hydraulicNodeType: kind, demand_lps: kind === 'J' ? 2.5 : undefined },
});
const pipe = (id: string, coordinates: number[][], properties: Record<string, unknown> = {}) => ({
  id, type: 'LineString', category: 'Pipeline',
  geometry: { type: 'LineString', coordinates }, coordinates,
  properties: { hydraulicLinkType: 'pipe', diameter_mm: 150, roughness_c: 130, ...properties },
});

describe('GIS to EPANET hydraulic topology', () => {
  it('normalizes spaced and underscored hydraulic categories consistently', () => {
    expect(normalizeHydraulicGisCategory('Water source')).toBe('watersource');
    expect(normalizeHydraulicGisCategory('Water_Source')).toBe('watersource');
    expect(normalizeHydraulicGisCategory('Pipeline')).toBe('pipeline');
  });

  it('creates a shared junction and splits both pipes at a true crossing', () => {
    const result = buildHydraulicGisTopology(
      [point('source', [38.5, -3.2], 'R')],
      [
        pipe('east-west', [[38.5, -3.2], [38.502, -3.2]]),
        pipe('north-south', [[38.501, -3.201], [38.501, -3.199]]),
      ],
    );
    expect(result.generatedJunctions).toBe(4);
    expect(result.lines).toHaveLength(4);
    const crossingIds = result.lines.flatMap(line => [
      line.properties?.from_node_id, line.properties?.to_node_id,
    ]).filter(id => String(id).startsWith('auto-junction-'));
    expect(new Set(crossingIds).size).toBe(4);
    const shared = crossingIds.find(id => crossingIds.filter(value => value === id).length === 4);
    expect(shared).toBeTruthy();
    expect(result.lines.every(line => (line.geometry?.coordinates || []).length >= 2)).toBe(true);
  });

  it('does not split grade-separated or explicitly unconnected crossings', () => {
    const result = buildHydraulicGisTopology(
      [point('source', [38.5, -3.2], 'R')],
      [
        pipe('main', [[38.5, -3.2], [38.502, -3.2]]),
        pipe('crossing', [[38.501, -3.201], [38.501, -3.199]], { hydraulic_connection: false }),
      ],
    );
    expect(result.lines).toHaveLength(2);
    expect(result.generatedJunctions).toBe(3);
  });

  it('reuses mapped hydraulic nodes near pipe endpoints', () => {
    const result = buildHydraulicGisTopology(
      [point('source', [38.5, -3.2], 'R'), point('junction', [38.502, -3.2])],
      [pipe('main', [[38.5, -3.2], [38.502, -3.2]])],
    );
    expect(result.generatedJunctions).toBe(0);
    expect(result.lines[0].properties).toMatchObject({ from_node_id: 'source', to_node_id: 'junction' });
  });

  it('connects a mapped reservoir to a pipe interior by splitting the pipe at a shared node', () => {
    const result = buildHydraulicGisTopology(
      [point('reservoir', [38.501, -3.2], 'R')],
      [pipe('main', [[38.5, -3.2], [38.502, -3.2]], { diameter_mm: 160, material: 'HDPE' })],
    );
    expect(result.lines).toHaveLength(2);
    expect(result.lines.some(line => line.properties?.from_node_id === 'reservoir' || line.properties?.to_node_id === 'reservoir')).toBe(true);
    expect(result.lines.filter(line => line.properties?.__sourceGisFeatureId === 'main'))
      .toHaveLength(2);
    expect(result.lines.every(line => line.properties?.diameter_mm === 160 && line.properties?.material === 'HDPE')).toBe(true);
  });

  it('snaps a source point slightly offset from a pipe within the topology tolerance', () => {
    const result = buildHydraulicGisTopology(
      [point('source-offset', [38.501, -3.19999], 'R')],
      [pipe('main', [[38.5, -3.2], [38.502, -3.2]])],
    );
    expect(result.lines).toHaveLength(2);
    expect(result.lines.some(line => line.properties?.from_node_id === 'source-offset' || line.properties?.to_node_id === 'source-offset')).toBe(true);
  });

  it('does not snap a mapped source across a broad non-survey distance', () => {
    const result = buildHydraulicGisTopology(
      [point('source-offset', [38.501, -3.199], 'R')],
      [pipe('main', [[38.5, -3.2], [38.502, -3.2]])],
      5,
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].properties?.from_node_id).not.toBe('source-offset');
    expect(result.lines[0].properties?.to_node_id).not.toBe('source-offset');
  });

  it('preserves original pipe attributes on every generated segment', () => {
    const result = buildHydraulicGisTopology(
      [point('source', [38.5, -3.2], 'R')],
      [
        pipe('main-a', [[38.5, -3.2], [38.502, -3.2]], { diameter_mm: 250, roughness_c: 140, material: 'HDPE' }),
        pipe('main-b', [[38.501, -3.201], [38.501, -3.199]], { diameter_mm: 160, roughness_c: 130 }),
      ],
    );
    expect(result.lines.filter(line => line.properties?.__sourceGisFeatureId === 'main-a'))
      .toHaveLength(2);
    expect(result.lines.filter(line => line.properties?.__sourceGisFeatureId === 'main-a')
      .every(line => line.properties?.diameter_mm === 250 && line.properties?.material === 'HDPE')).toBe(true);
  });
});
