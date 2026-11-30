import { describe, expect, it } from 'vitest';
import { deriveWaterBoqItems } from '../BoqEnginePanel';

const network = {
  nodes: [
    { id: 'N1', kind: 'R', x: 0, y: 0 },
    { id: 'N2', kind: 'J', x: 100, y: 0 },
    { id: 'N3', kind: 'J', x: 200, y: 0 },
    { id: 'N4', kind: 'J', x: 100, y: 100 },
  ],
  links: [
    { id: 'P1', kind: 'pipe', from: 'N1', to: 'N2', length: 100, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
    { id: 'P2', kind: 'pipe', from: 'N2', to: 'N3', length: 50, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
    { id: 'P3', kind: 'pipe', from: 'N2', to: 'N4', length: 25, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
    { id: 'V1', kind: 'valve', valveType: 'PRV' },
    { id: 'PU1', kind: 'pump' },
  ],
};

describe('water BOQ reconciliation against saved hydraulic network', () => {
  it('sums every saved pipe length by nominal specification without losing link counts', () => {
    const result = deriveWaterBoqItems(network);
    const pipeline = result.items.filter(item => item.section === 'Pipelines');
    expect(result.origin).toBe('EPANET hydraulic network');
    expect(pipeline).toHaveLength(1);
    expect(pipeline[0]).toMatchObject({
      description: '110 mm pipeline · HDPE · PN16',
      unit: 'm',
      quantity: 175,
      source: expect.stringContaining('3 link(s)'),
      review: false,
    });
  });

  it('derives tee, valve and pump quantities from the saved component/link register', () => {
    const result = deriveWaterBoqItems(network);
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'TEE', quantity: 1, unit: 'No.' }),
      expect.objectContaining({ code: 'PRV-V1', quantity: 1, unit: 'No.' }),
      expect.objectContaining({ code: 'PUMP-PU1', quantity: 1, unit: 'No.', review: true }),
    ]));
  });

  it('flags missing lengths and incomplete pipe specifications instead of treating them as procurement-ready', () => {
    const incomplete = {
      nodes: network.nodes,
      links: [
        { id: 'P0', kind: 'pipe', from: 'N1', to: 'N2', length: 0, diameter: 0 },
      ],
    };
    const result = deriveWaterBoqItems(incomplete);
    expect(result.items[0]).toMatchObject({ quantity: 0, review: true });
    expect(result.notes.join(' ')).toMatch(/zero or missing length/);
  });

  it('does not treat projected GIS coordinates as longitude/latitude metres', () => {
    const feature = {
      type: 'Feature',
      crs: { type: 'name', properties: { name: 'EPSG:32737' } },
      properties: { category: 'pipeline', diameter_mm: 110, material: 'HDPE' },
      geometry: { type: 'LineString', coordinates: [[500000, 9000000], [500100, 9000000]] },
    };
    const result = deriveWaterBoqItems(null, [feature]);
    expect(result.items[0]).toMatchObject({ quantity: 0, review: true, unit: 'm' });
    expect(result.notes.join(' ')).toMatch(/validated metre length or explicitly geographic CRS/);
  });

  it('accepts explicitly geographic GeoJSON or a declared metre length for GIS quantities', () => {
    const geographic = {
      type: 'Feature',
      crs: { type: 'name', properties: { name: 'EPSG:4326' } },
      properties: { category: 'pipeline', diameter_mm: 110, material: 'HDPE' },
      geometry: { type: 'LineString', coordinates: [[39, -3], [39.001, -3]] },
    };
    const measured = {
      type: 'Feature',
      crs: { type: 'name', properties: { name: 'EPSG:32737' } },
      properties: { category: 'pipeline', diameter_mm: 110, material: 'HDPE', length: 42, length_unit: 'm' },
      geometry: { type: 'LineString', coordinates: [[500000, 9000000], [500042, 9000000]] },
    };
    const geographicResult = deriveWaterBoqItems(null, [geographic]);
    const measuredResult = deriveWaterBoqItems(null, [measured]);
    expect(geographicResult.items[0].quantity).toBeGreaterThan(100);
    expect(geographicResult.items[0].quantity).toBeLessThan(120);
    expect(measuredResult.items[0]).toMatchObject({ quantity: 42, review: false });
  });

  it('derives a reducer review item where a two-pipe node changes nominal diameter', () => {
    const reducerNetwork = {
      nodes: [{ id: 'A', kind: 'R', x: 0, y: 0 }, { id: 'B', kind: 'J', x: 10, y: 0 }, { id: 'C', kind: 'J', x: 20, y: 0 }],
      links: [
        { id: 'P1', kind: 'pipe', from: 'A', to: 'B', length: 10, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
        { id: 'P2', kind: 'pipe', from: 'B', to: 'C', length: 10, diameter: 90, material: 'HDPE', pressureClass: 'PN16' },
      ],
    };
    const result = deriveWaterBoqItems(reducerNetwork);
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'REDUCER-B', quantity: 1, review: true }),
    ]));
    expect(result.notes.join(' ')).toMatch(/different nominal diameters/);
  });
});
