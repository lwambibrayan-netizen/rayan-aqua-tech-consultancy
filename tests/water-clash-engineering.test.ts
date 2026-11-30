import { describe, expect, it } from 'vitest';
import { createWaterComponent, type WaterCadDocument } from '../water-cad';
import { checkWaterPipeClashes, segmentSeparation3d } from '../water-clash-engineering';

function fixture(zA?:number,zB?:number):WaterCadDocument {
  const a=createWaterComponent('pipe','PIPE-A',0,0);
  a.geometry=[{x:0,y:0,...(zA===undefined?{}:{z:zA})},{x:10,y:10,...(zA===undefined?{}:{z:zA})}];
  const b=createWaterComponent('pipe','PIPE-B',0,10);
  b.geometry=[{x:0,y:10,...(zB===undefined?{}:{z:zB})},{x:10,y:0,...(zB===undefined?{}:{z:zB})}];
  return {schemaVersion:1,units:'m',verticalDatum:'Project datum',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[a,b]};
}

describe('3D water pipe clash checking',()=>{
  it('measures the true minimum separation of skew 3D segments',()=>{
    expect(segmentSeparation3d(
      {x:0,y:0,z:0},{x:10,y:0,z:0},
      {x:5,y:-2,z:3},{x:5,y:2,z:3},
    )).toBeCloseTo(3,8);
  });

  it('detects intersecting pipe envelopes as a confirmed clash',()=>{
    const results=checkWaterPipeClashes(fixture(100,100),0.3);
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('clash');
    expect(results[0].measuredSeparationM).toBeCloseTo(0,8);
    expect(results[0].requiredSeparationM).toBeCloseTo(0.41,8);
  });

  it('does not report a plan crossing as a clash when vertical separation is sufficient',()=>{
    expect(checkWaterPipeClashes(fixture(100,95),0.3)).toEqual([]);
  });

  it('reports missing elevations or outside diameters as indeterminate, never as clear',()=>{
    const missingZ=checkWaterPipeClashes(fixture(),0.3);
    expect(missingZ).toHaveLength(1);
    expect(missingZ[0].status).toBe('indeterminate');
    const doc=fixture(100,100);
    delete doc.components[1].properties.externalDiameterMm;
    expect(checkWaterPipeClashes(doc,0.3)[0].status).toBe('indeterminate');
  });

  it('refuses a definitive result when the project CRS or vertical datum is undeclared',()=>{
    const doc=fixture(100,100);
    doc.horizontalCrs='';
    expect(checkWaterPipeClashes(doc,0.3)[0].status).toBe('indeterminate');
    doc.horizontalCrs='EPSG:32737';
    doc.verticalDatum='';
    expect(checkWaterPipeClashes(doc,0.3)[0].status).toBe('indeterminate');
    doc.verticalDatum='Project datum';
    doc.horizontalUnits='ft';
    expect(checkWaterPipeClashes(doc,0.3)[0].status).toBe('indeterminate');
  });

  it('rejects invalid clearance and tolerance inputs',()=>{
    const doc=fixture(100,100);
    expect(()=>checkWaterPipeClashes(doc,-0.1)).toThrow(/non-negative/);
    expect(()=>checkWaterPipeClashes(doc,0.3,-0.001)).toThrow(/non-negative/);
  });
});
