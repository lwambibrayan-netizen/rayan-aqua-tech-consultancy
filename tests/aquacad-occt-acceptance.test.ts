import { describe, expect, it } from 'vitest';
import { resolveOcctCadCommand } from '../cad-occt-action-routing';
import { resolveAquaCadCommand } from '../occt-cad-command-system';
import { createTopologyCopies, editPolylineTopology, isClosedTopologyEntity, topologyArea, type TopologyEntity } from '../occt-cad-topology';
import { buildNativeCadTable } from '../occt-cad-table';
import { evaluateCadExpression } from '../occt-cad-calculator';
import { auditCadDrawing, detectCadClashes } from '../occt-cad-validation';

const rectangle:TopologyEntity={id:'R1',type:'rect',points:[{x:0,y:0},{x:4,y:3}],layer:'0'};
const polyline:TopologyEntity={id:'P1',type:'polyline',points:[{x:0,y:0},{x:4,y:0},{x:4,y:3},{x:0,y:3}],closed:true,layer:'0'};

describe('AquaCAD unified OCCT 13-point acceptance',()=>{
  it('routes line drawing directly to the registered OCCT command',()=>{
    const id=resolveOcctCadCommand('draw-line','Line');expect(id).toBeTruthy();expect(resolveAquaCadCommand(id!)).toBeTruthy();
  });
  it('routes polyline editing to the native PEDIT command',()=>{
    expect(resolveOcctCadCommand('open-modify','Polyline Edit')).toBe('PEDIT');
  });
  it('routes table creation and drawing recovery to native OCCT commands',()=>{
    expect(resolveOcctCadCommand('open-annotate','Table')).toBe('TABLE');
    expect(resolveOcctCadCommand('open-manage','Drawing Recovery')).toBe('RECOVERY');
  });
  it('routes block writing to the native block command',()=>{
    expect(resolveOcctCadCommand('open-insert','Write Block')).toBe('BLOCK');
  });
  it('does not fuzzy-route an unknown shell label to an unrelated command',()=>{
    expect(resolveOcctCadCommand('open-modify','Unrelated imaginary tool')).toBeNull();
  });
  it('recognizes a valid rectangular closed boundary',()=>{
    expect(isClosedTopologyEntity(rectangle)).toBe(true);
  });
  it('calculates closed rectangular area in drawing units',()=>{
    expect(topologyArea(rectangle)).toBe(12);
  });
  it('opens and reverses a polyline without mutating the source',()=>{
    const opened=editPolylineTopology(polyline,'open');
    const reversed=editPolylineTopology(polyline,'reverse');
    expect(opened.closed).toBe(false);
    expect(reversed.points[0]).toEqual(polyline.points.at(-1));
    expect(polyline.closed).toBe(true);
  });
  it('creates native region and wipeout document entities',()=>{
    expect(createTopologyCopies([rectangle],'region',()=> 'region-1','REGIONS')[0]).toMatchObject({region:true});
    expect(createTopologyCopies([rectangle],'wipeout',()=> 'wipeout-1','WIPEOUT')[0]).toMatchObject({wipeout:true});
  });
  it('creates an editable schedule table with entity properties',()=>{
    let id=0;const table=buildNativeCadTable([{id:'P-1',type:'line',points:[{x:0,y:0},{x:3,y:4}],layer:'PIPES'}],{x:0,y:0},()=>'t-'+(++id));
    expect(table.some(entity=>entity.annotation?.text==='P-1')).toBe(true);
    expect(table.some(entity=>entity.annotation?.text==='5.000 m')).toBe(true);
  });
  it('evaluates CAD calculator expressions with precedence',()=>{
    expect(evaluateCadExpression('(2+3)*4^2')).toBe(80);
  });
  it('audits invalid circles and missing drawing layers',()=>{
    const issues=auditCadDrawing([{id:'C1',type:'circle',points:[{x:0,y:0}],radius:0,layer:'MISSING'}],['0']);
    expect(issues.map(issue=>issue.code)).toEqual(expect.arrayContaining(['INVALID_RADIUS','MISSING_LAYER']));
  });
  it('detects crossing linework while excluding endpoint connections',()=>{
    const clashes=detectCadClashes([
      {id:'A',type:'line',points:[{x:0,y:0},{x:2,y:2}],layer:'PIPES'},
      {id:'B',type:'line',points:[{x:0,y:2},{x:2,y:0}],layer:'PIPES'},
      {id:'C',type:'line',points:[{x:2,y:2},{x:3,y:2}],layer:'PIPES'},
    ]);
    expect(clashes).toHaveLength(1);
  });
});
