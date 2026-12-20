import { describe, expect, it } from 'vitest';
import { commitOcct2DEntities, createOcct2DDocumentStore, redoOcct2DDocument, restoreOcct2DDocumentStore, undoOcct2DDocument } from '../occt-2d-document';
import { validateOcctCadParityData, type OcctCadParityData } from '../occt-cad-parity-model';

const parity: OcctCadParityData = {
  version: 1,
  splines: { route: { degree: 2, controlPoints: [{x:0,y:0,z:0},{x:1,y:2,z:0},{x:3,y:0,z:0}], knots: [0,0,0,1,1,1], weights: [1,1,1] } },
  ellipses: { e1: { center:{x:0,y:0,z:0}, majorAxis:{x:3,y:0,z:0}, minorToMajorRatio:0.5, startParameter:0, endParameter:Math.PI*2 } },
  hatches: { h1: { pattern:'ANSI31', scale:1, angle:0, solidFill:false, associative:true, loops:[{type:'edges',edges:[{type:'line',start:{x:0,y:0},end:{x:2,y:0}},{type:'line',start:{x:2,y:0},end:{x:2,y:2}},{type:'line',start:{x:2,y:2},end:{x:0,y:0}}]}] } },
  blockDefinitions: { pump: { id:'pump', name:'PUMP', basePoint:{x:0,y:0,z:0}, entityIds:['symbol-body'], attributeDefinitions:[{tag:'TAG',required:true}] } },
  blockInstances: { pump1: { id:'pump1', definitionId:'pump', insertion:{x:10,y:5,z:0}, scale:{x:1,y:1,z:1}, rotation:0, attributes:{TAG:'P-101'}, engineeringObjectId:'asset-p101' } },
  dimensions: { d1: { id:'d1', kind:'aligned', references:[{entityId:'pipe-1',subEntity:'edge-1',parameter:0.5}], definitionPoints:[{x:0,y:0,z:0},{x:10,y:0,z:0}], styleId:'ISO-25' } },
  xrefs: { site: { id:'site', path:'./site-base.dxf', status:'unresolved', visible:true, locked:true, overlay:true, insertion:{x:0,y:0,z:0}, scale:{x:1,y:1,z:1}, rotation:0 } },
  ucs: { SITE: { name:'SITE', origin:{x:10,y:20,z:0}, xAxis:{x:1,y:0,z:0}, yAxis:{x:0,y:1,z:0}, saved:true } },
  activeUcs:'SITE',
  layerStates:{ design:{name:'design',layers:{WATER:{visible:true,frozen:false,locked:false,plot:true},'EXISTING':{visible:false,frozen:true,locked:true,plot:false}}} },
  layouts:[{id:'sheet-a3',name:'A3',paperUnits:'mm',pageSize:'A3',orientation:'landscape',plotArea:'layout',plotStyleTable:'monochrome.ctb',monochrome:true,lineWeights:true,viewports:[{id:'vp1',center:{x:148.5,y:105},paperSize:{x:277,y:190},scale:100,viewCenter:{x:0,y:0},viewHeight:190,twist:0,locked:true,visible:true}]}],
  recovery:[{savedAt:'2026-12-20T00:00:00.000Z',revision:3,reason:'autosave',checksum:'sha256:abc'}],
};

describe('OCCT AutoCAD-reference semantic document data', () => {
  it('validates and preserves native CAD semantics through edit, undo, redo and restore', () => {
    validateOcctCadParityData(parity);
    const initial = createOcct2DDocumentStore();
    const seeded = { ...initial, parity };
    const edited = commitOcct2DEntities(seeded, []);
    expect(edited.parity?.blockInstances.pump1.attributes.TAG).toBe('P-101');
    const restored = restoreOcct2DDocumentStore(undoOcct2DDocument(edited));
    expect(restored.parity?.splines.route.knots).toEqual([0,0,0,1,1,1]);
    expect(redoOcct2DDocument(restored).parity?.hatches.h1.loops[0].type).toBe('edges');
    expect(restoreOcct2DDocumentStore(restored).parity?.dimensions.d1.references[0].parameter).toBe(0.5);
    expect(restored.parity?.layouts[0].viewports[0].locked).toBe(true);
    expect(restored.parity?.recovery[0].checksum).toBe('sha256:abc');
  });
  it('rejects duplicate block attribute tags and malformed saved layer states', () => {
    expect(()=>validateOcctCadParityData({...parity,blockDefinitions:{pump:{...parity.blockDefinitions.pump,attributeDefinitions:[{tag:'TAG'},{tag:'tag'}]}}})).toThrow(/block definition/);
    expect(()=>validateOcctCadParityData({...parity,layerStates:{bad:{name:'bad',layers:{WATER:{visible:'yes' as unknown as boolean,frozen:false,locked:false}}}}})).toThrow(/layer state/);
  });
  it('validates persistent recovery snapshots and rejects corrupted drawing payloads', () => {
    const valid={...parity,recoverySnapshots:[{savedAt:'2026-12-20T00:00:00.000Z',revision:4,documentJson:JSON.stringify({document:{schemaVersion:1,entities:[]}}),checksum:'fnv1a:12345678'}]};
    expect(()=>validateOcctCadParityData(valid)).not.toThrow();
    expect(()=>validateOcctCadParityData({...parity,recoverySnapshots:[{savedAt:'now',revision:1,documentJson:'not-json',checksum:'x'}]})).toThrow(/recovery snapshot/);
  });
  it('rejects invalid spline weights, dangling block definitions and invalid viewport scales', () => {
    expect(() => validateOcctCadParityData({ ...parity, splines:{bad:{...parity.splines.route,weights:[1,0,1]}} })).toThrow(/NURBS/);
    expect(() => validateOcctCadParityData({ ...parity, blockInstances:{bad:{...parity.blockInstances.pump1,id:'bad',definitionId:'missing'}} })).toThrow(/block instance/);
    expect(() => validateOcctCadParityData({ ...parity, layouts:[{...parity.layouts[0],viewports:[{...parity.layouts[0].viewports[0],scale:0}]}] })).toThrow(/viewport/);
  });
});
