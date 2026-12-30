import { describe, expect, it } from 'vitest';
import { createWaterComponent } from './water-cad';
import { importEpanetInp, mergeEpanetRoundTrip } from './water-epanet-bridge';

describe('EPANET to AquaCAD bridge', () => {
  it('imports network objects, geometry and hydraulic properties from INP', () => {
    const inp = [
      '[JUNCTIONS]','J1 25 5',
      '[RESERVOIRS]','R1 100',
      '[PIPES]','P1 R1 J1 100 150 130 0 OPEN',
      '[COORDINATES]','R1 0 0','J1 100 0',
      '[END]','',
    ].join('\n');
    const result = importEpanetInp(inp);
    expect(result.document.components.map(item => item.kind).sort()).toEqual(['junction','pipe','reservoir']);
    const pipe = result.document.components.find(item => item.id === 'P1');
    expect(pipe?.properties.hydraulicLengthM).toBe(100);
    expect(pipe?.properties.internalDiameterMm).toBe(150);
    expect(pipe?.properties.roughness).toBe(130);
    expect(pipe?.geometry).toEqual([{x:0,y:0},{x:100,y:0}]);
    expect(result.warnings.some(warning => warning.includes('no guaranteed CRS'))).toBe(true);
  });

  it('preserves CAD component IDs and CAD-only fittings when merging a mapped EPANET model', () => {
    const nodeA = createWaterComponent('reservoir','CAD_SOURCE',0,0);
    const nodeB = createWaterComponent('junction','CAD_NODE',100,0);
    const pipe = createWaterComponent('pipe','CAD_PIPE',0,0);
    pipe.geometry = [{x:0,y:0},{x:100,y:0}];
    pipe.fromNodeId = 'CAD_SOURCE';
    pipe.toNodeId = 'CAD_NODE';
    const bend = createWaterComponent('bend','CAD_BEND',40,5);
    const base = {
      schemaVersion:1 as const, units:'m' as const, verticalDatum:'Project datum',
      horizontalCrs:'EPSG:21037', horizontalUnits:'m' as const,
      components:[nodeA,nodeB,pipe,bend],
    };
    const imported = importEpanetInp([
      '[JUNCTIONS]','J1 25 5',
      '[RESERVOIRS]','R1 100',
      '[PIPES]','P1 R1 J1 100 150 130 0 OPEN',
      '[COORDINATES]','R1 0 0','J1 100 0',
      '[END]','',
    ].join('\n')).document;
    const merged = mergeEpanetRoundTrip(base, imported, [
      {epanetId:'R1',cadId:'CAD_SOURCE',kind:'node'},
      {epanetId:'J1',cadId:'CAD_NODE',kind:'node'},
      {epanetId:'P1',cadId:'CAD_PIPE',kind:'link'},
    ]);
    expect(merged.components.map(item => item.id)).toEqual(expect.arrayContaining(['CAD_SOURCE','CAD_NODE','CAD_PIPE','CAD_BEND']));
    expect(merged.components.some(item => item.id === 'P1')).toBe(false);
    const mergedPipe = merged.components.find(item => item.id === 'CAD_PIPE');
    expect(mergedPipe?.fromNodeId).toBe('CAD_SOURCE');
    expect(mergedPipe?.toNodeId).toBe('CAD_NODE');
    expect(mergedPipe?.properties.internalDiameterMm).toBe(150);
    expect(mergedPipe?.properties.hydraulicLengthM).toBe(100);
    expect(merged.horizontalCrs).toBe('EPSG:21037');
    expect(merged.verticalDatum).toBe('Project datum');
  });
});
