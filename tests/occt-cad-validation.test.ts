import { describe, expect, it } from 'vitest';
import { auditCadDrawing, detectCadClashes } from '../occt-cad-validation';

describe('OCCT drawing audit and clash detection',()=>{
  it('reports invalid geometry, missing layers, open hatches and orphan constraints',()=>{
    const issues=auditCadDrawing([
      {id:'bad',type:'circle',points:[{x:0,y:0}],radius:0,layer:'MISSING'},
      {id:'open',type:'polyline',points:[{x:0,y:0},{x:1,y:1}],closed:false,layer:'0',hatch:{pattern:'SOLID'}},
      {id:'bad',type:'line',points:[{x:NaN,y:0},{x:1,y:1}],layer:'0'},
    ],['0'],['deleted-entity']);
    expect(issues.map(issue=>issue.code)).toEqual(expect.arrayContaining(['INVALID_RADIUS','MISSING_LAYER','OPEN_HATCH_BOUNDARY','DUPLICATE_ID','NON_FINITE_COORDINATE','ORPHAN_CONSTRAINT']));
  });
  it('detects interior line crossings but ignores endpoint connections',()=>{
    const crossings=detectCadClashes([
      {id:'a',type:'line',points:[{x:0,y:0},{x:2,y:2}],layer:'PIPES'},
      {id:'b',type:'line',points:[{x:0,y:2},{x:2,y:0}],layer:'PIPES'},
      {id:'c',type:'line',points:[{x:2,y:2},{x:3,y:2}],layer:'PIPES'},
    ]);
    expect(crossings).toHaveLength(1);
    expect(crossings[0].point.x).toBeCloseTo(1);
    expect(crossings[0].point.y).toBeCloseTo(1);
  });
});
