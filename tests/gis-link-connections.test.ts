import { describe, expect, it } from 'vitest';
import { connectLineEndpoint, type HydraulicDrawingFeature } from '../gis-link-connections';

const features = (): HydraulicDrawingFeature[] => [
  { id: 'reservoir-a', type: 'Point', coordinates: [38.5, -3.2], properties: { hydraulicNodeType: 'R' } },
  { id: 'junction-b', type: 'Point', coordinates: [38.502, -3.2], properties: { hydraulicNodeType: 'J', epanetId: 'J-02' } },
  { id: 'pipe-01', type: 'LineString', coordinates: [[38.501, -3.2], [38.501, -3.199], [38.501, -3.198]], properties: { diameter_mm: 200 } },
];

describe('GIS hydraulic link endpoint connections', () => {
  it('snaps the upstream endpoint to the selected reservoir coordinates and records its reference', () => {
    const result = connectLineEndpoint(features(), 'pipe-01', 'reservoir-a', 'from');
    const pipe = result.find(feature => feature.id === 'pipe-01')!;
    expect(pipe.coordinates).toEqual([[38.5, -3.2], [38.501, -3.199], [38.501, -3.198]]);
    expect(pipe.properties?.from_node_id).toBe('reservoir-a');
  });

  it('snaps the downstream endpoint by EPANET node ID and preserves intermediate vertices', () => {
    const result = connectLineEndpoint(features(), 'pipe-01', 'J-02', 'to');
    const pipe = result.find(feature => feature.id === 'pipe-01')!;
    expect(pipe.coordinates).toEqual([[38.501, -3.2], [38.501, -3.199], [38.502, -3.2]]);
    expect(pipe.properties?.to_node_id).toBe('J-02');
  });

  it('does not alter geometry when a requested node reference cannot be resolved', () => {
    const original = features();
    const result = connectLineEndpoint(original, 'pipe-01', 'missing-node', 'from');
    expect(result).toBe(original);
  });

  it('clears an endpoint reference without silently moving the line', () => {
    const result = connectLineEndpoint(features(), 'pipe-01', '', 'from');
    const pipe = result.find(feature => feature.id === 'pipe-01')!;
    expect(pipe.coordinates).toEqual(features()[2].coordinates);
    expect(pipe.properties?.from_node_id).toBe('');
  });
});
