import {describe,it,expect} from 'vitest';
import {EMPTY_CAD_DOCUMENT_SERVICES,validateCadDocumentServices,validatePaperLayout,upsertPaperLayout,createPlotSettings,validatePlotRequest,solveCadConstraints,attachExternalReference,markExternalReferenceReloaded,resolveExternalReferencePath,setExternalReferenceState,detachExternalReference,removePaperLayout} from '../occt-cad-document-services';
const layout={id:'layout-1',name:'Sheet 1',sheet:'A3' as const,orientation:'landscape' as const,widthMm:420,heightMm:297,marginMm:10,viewports:[{id:'vp-1',name:'Main',xMm:20,yMm:20,widthMm:380,heightMm:257,center:{x:0,y:0},scale:100,rotationDeg:0,locked:true,visible:true}]};
describe('OCCT document services',()=>{
 it('provides validated persistent drafting preferences for the active drawing',()=>{
  expect(EMPTY_CAD_DOCUMENT_SERVICES.drafting).toMatchObject({gridVisible:true,objectSnapEnabled:true,gridSnapEnabled:true,orthoEnabled:false,polarEnabled:false,dynamicInputEnabled:true});
  expect(()=>validateCadDocumentServices({...EMPTY_CAD_DOCUMENT_SERVICES,drafting:{...EMPTY_CAD_DOCUMENT_SERVICES.drafting!,orthoEnabled:'yes' as unknown as boolean}})).toThrow(/Drafting mode settings/);
 });
 it('validates and stores paper layouts and plot configuration',()=>{expect(validatePaperLayout(layout)).toEqual([]);const s=upsertPaperLayout(EMPTY_CAD_DOCUMENT_SERVICES,layout);const p=createPlotSettings(layout,'PDF');expect(validatePlotRequest(layout,p)).toEqual([]);expect(s.layouts).toHaveLength(1);expect(s.activeLayoutId).toBe(layout.id);});
 it('rejects viewports outside the printable sheet',()=>{expect(validatePaperLayout({...layout,viewports:[{...layout.viewports[0],xMm:0}]}).length).toBeGreaterThan(0);});
 it('solves horizontal, fixed and distance constraints',()=>{const result=solveCadConstraints([{id:'a',point:{x:0,y:2}},{id:'b',point:{x:4,y:5}}],[{id:'h',kind:'horizontal',a:'a',b:'b'},{id:'d',kind:'distance',a:'a',b:'b',value:4}]);expect(result[0].point.y).toBeCloseTo(result[1].point.y);expect(Math.hypot(result[1].point.x-result[0].point.x,result[1].point.y-result[0].point.y)).toBeCloseTo(4);});
 it('enforces coincident and fixed point constraints',()=>{const result=solveCadConstraints([{id:'a',point:{x:3,y:4}},{id:'b',point:{x:8,y:9}}],[{id:'fix',kind:'fixed',a:'a',point:{x:1,y:1}},{id:'co',kind:'coincident',a:'a',b:'b'}],64);expect(result[0].point.x).toBeCloseTo(result[1].point.x);});
 it('attaches and reloads external references without losing transform',()=>{const x={id:'xref-1',name:'Base plan',source:'base.dxf',status:'unresolved' as const,revision:null,visible:true,locked:true,insertion:{x:1,y:2},scale:{x:1,y:1},rotationDeg:0};const s=attachExternalReference(EMPTY_CAD_DOCUMENT_SERVICES,x);const r=markExternalReferenceReloaded(s,x.id,'rev-2');expect(r.xrefs[0].status).toBe('resolved');expect(r.xrefs[0].revision).toBe('rev-2');expect(r.xrefs[0].locked).toBe(true);});
 it('normalizes relative reference paths',()=>{expect(resolveExternalReferencePath('../refs/base.dxf','/project/drawings')).toBe('project/refs/base.dxf');});

 it('keeps fixed anchors fixed and solves parallel, perpendicular and equal segment constraints',()=>{
  const points=[{id:'a',point:{x:0,y:0}},{id:'b',point:{x:5,y:1}},{id:'c',point:{x:2,y:2}},{id:'d',point:{x:4,y:6}}];
  const result=solveCadConstraints(points,[{id:'anchor',kind:'fixed',a:'a',point:{x:1,y:1}},{id:'h',kind:'horizontal',a:'a',b:'b'}]);
  expect(result.find(p=>p.id==='a')?.point).toEqual({x:1,y:1});
  expect(result.find(p=>p.id==='b')?.point.y).toBeCloseTo(1);
  const parallel=solveCadConstraints(points,[{id:'p',kind:'parallel',a:'a',b:'b',c:'c',d:'d'}]);
  const p=parallel.find(v=>v.id==='b')!.point,q=parallel.find(v=>v.id==='a')!.point,r=parallel.find(v=>v.id==='d')!.point,s=parallel.find(v=>v.id==='c')!.point;
  expect((p.x-q.x)*(r.y-s.y)-(p.y-q.y)*(r.x-s.x)).toBeCloseTo(0);
  const perpendicular=solveCadConstraints(points,[{id:'p',kind:'perpendicular',a:'a',b:'b',c:'c',d:'d'}]);
  const equal=solveCadConstraints(points,[{id:'e',kind:'equal',a:'a',b:'b',c:'c',d:'d'}]);
  const eb=equal.find(v=>v.id==='b')!.point,ea=equal.find(v=>v.id==='a')!.point,ed=equal.find(v=>v.id==='d')!.point,ec=equal.find(v=>v.id==='c')!.point;
  expect(Math.hypot(eb.x-ea.x,eb.y-ea.y)).toBeCloseTo(Math.hypot(ed.x-ec.x,ed.y-ec.y));
  const pb=perpendicular.find(v=>v.id==='b')!.point,pa=perpendicular.find(v=>v.id==='a')!.point,pd=perpendicular.find(v=>v.id==='d')!.point,pc=perpendicular.find(v=>v.id==='c')!.point;
  expect((pb.x-pa.x)*(pd.x-pc.x)+(pb.y-pa.y)*(pd.y-pc.y)).toBeCloseTo(0);
 });
 it('supports XREF visibility, locking, detach and layout removal lifecycle',()=>{
  const x={id:'x',name:'Base',source:'base.dxf',status:'unresolved' as const,revision:null,visible:true,locked:false,insertion:{x:0,y:0},scale:{x:1,y:1},rotationDeg:0};
  const s=attachExternalReference(upsertPaperLayout(EMPTY_CAD_DOCUMENT_SERVICES,layout),x);
  const hidden=setExternalReferenceState(s,'x',{visible:false,locked:true});
  expect(hidden.xrefs[0]).toMatchObject({visible:false,locked:true});
  expect(detachExternalReference(hidden,'x').xrefs).toHaveLength(0);
  expect(removePaperLayout(s,'layout-1')).toMatchObject({layouts:[],plotSettings:[]});
 });


 it('solves persistent circle radius constraints',()=>{
  const result=solveCadConstraints([{id:'circle:0',point:{x:2,y:3},radius:1}],[{id:'r',kind:'radius',a:'circle:0',value:4}]);
  expect(result[0].radius).toBe(4);
 });


 it('solves tangent circle-to-line constraints and concentric centres',()=>{
  const tangent=solveCadConstraints([{id:'circle:0',point:{x:4,y:2},radius:2},{id:'line:0',point:{x:0,y:0}},{id:'line:1',point:{x:10,y:0}}],[{id:'t',kind:'tangent',a:'circle:0',b:'line:0',c:'line:1'}]);
  expect(Math.abs(tangent[0].point.y)).toBeCloseTo(2);
  const concentric=solveCadConstraints([{id:'a:0',point:{x:0,y:0}},{id:'b:0',point:{x:4,y:5}}],[{id:'c',kind:'coincident',a:'a:0',b:'b:0'}]);
  expect(concentric[0].point).toEqual(concentric[1].point);
 });

});
