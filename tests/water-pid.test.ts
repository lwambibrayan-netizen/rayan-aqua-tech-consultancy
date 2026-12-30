import { describe, expect, it } from 'vitest';
import { createWaterComponent, type WaterCadDocument } from '../water-cad';
import { auditWaterPid, exportWaterPidSvg } from '../water-pid';
import { connectWaterPorts } from '../water-network-engineering';

describe('water P&ID export', () => {
  it('exports a traceable schematic with model IDs, symbols, units and open-end warnings', () => {
    const source = createWaterComponent('source', 'SRC-1', 0, 0);
    const junction = createWaterComponent('junction', 'J-1', 10, 0);
    const pipe = createWaterComponent('pipe', 'P-1', 0, 0);
    pipe.geometry = [{x:0,y:0},{x:10,y:0}];
    pipe.fromNodeId = source.id;
    pipe.toNodeId = junction.id;
    const pump = createWaterComponent('pump', 'PU-1', 5, 4);
    const valve = createWaterComponent('valve', 'V-1', 8, 4);
    const doc: WaterCadDocument = {schemaVersion:1,units:'m',verticalDatum:'Project datum',horizontalCrs:'EPSG:32737',components:[source,junction,pipe,pump,valve]};
    const svg = exportWaterPidSvg(doc, 'Test P&ID');
    expect(svg).toContain('Test P&amp;ID');
    expect(svg).toContain('SRC-1');
    expect(svg).toContain('DN110');
    expect(svg).toContain('PU-1');
    expect(svg).toContain('V-1');
    expect(svg).toContain('EPSG:32737');
    expect(svg).toContain('MODEL REGISTER');
  });
  it('rejects empty documents, duplicate IDs and invalid coordinates', () => {
    expect(() => exportWaterPidSvg({schemaVersion:1,units:'m',verticalDatum:'test',components:[]})).toThrow(/Add water-network/);
    const pipe = createWaterComponent('pipe','P-1',0,0);
    expect(() => exportWaterPidSvg({schemaVersion:1,units:'m',verticalDatum:'test',components:[pipe,{...pipe}]})).toThrow(/unique/);
    pipe.geometry[0].x = Number.NaN;
    expect(() => exportWaterPidSvg({schemaVersion:1,units:'m',verticalDatum:'test',components:[pipe]})).toThrow(/invalid geometry/);
  });
  it('audits missing line-class data, open ends and invalid node references', () => {
    const pipe = createWaterComponent('pipe', 'P-OPEN', 0, 0);
    pipe.properties.material = undefined;
    pipe.properties.pressureClass = undefined;
    pipe.fromNodeId = 'MISSING';
    const issues = auditWaterPid({schemaVersion:1,units:'m',verticalDatum:'test',components:[pipe]});
    expect(issues.some(issue=>issue.code==='OPEN_END')).toBe(true);
    expect(issues.some(issue=>issue.code==='INCOMPLETE_PIPE_CLASS')).toBe(true);
    expect(issues.some(issue=>issue.code==='INVALID_NODE_REFERENCE')).toBe(true);
  });

  it('does not mark a pipe end open when it is connected to a fitting port',()=>{
    const source=createWaterComponent('source','SRC-1',0,0);
    const pipe=createWaterComponent('pipe','P-1',0,0);
    pipe.geometry=[{x:0,y:0},{x:10,y:0}];
    const valve=createWaterComponent('valve','V-1',10.25,0);
    let doc:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'test',components:[source,pipe,valve]};
    doc=connectWaterPorts(doc,'SRC-1:P1','P-1:P1',0);
    doc=connectWaterPorts(doc,'P-1:P2','V-1:P1',0);
    const issues=auditWaterPid(doc);
    expect(issues.some(issue=>issue.componentId==='P-1'&&(issue.code==='OPEN_START'||issue.code==='OPEN_END'))).toBe(false);
    expect(issues.some(issue=>issue.componentId==='V-1'&&issue.code==='OPEN_FITTING_PORT')).toBe(true);
  });
});
