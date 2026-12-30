import { describe, expect, it } from 'vitest';
import { exportDxf, importDxf } from '../Cad3DEnginePanel';
import { exportDraftingDxf, importDraftingDxf } from '../cad-dxf';
import { createDraftingDocument } from '../cad-drafting';
import { filletPolylineCorner, type CadEditableEntity } from '../cad-editing';

describe('DXF circular polyline arc exchange', () => {
  it('preserves closed polyline boundaries for region and hatch workflows', () => {
    const source:any={id:'boundary',type:'polyline',points:[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:0,y:10}],layer:'BOUNDARY',closed:true};
    const dxf=exportDxf([source]);
    expect(dxf).toContain('\n70\n1');
    expect(importDxf(dxf)[0].closed).toBe(true);
  });

  it('round-trips exact circular fillet bulges through LWPOLYLINE group code 42', () => {
    const source:CadEditableEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],layer:'WATER'};
    const fillet=filletPolylineCorner(source,1,2);
    const dxf=exportDxf([fillet as any]);
    expect(dxf).toContain('\n42\n');
    const imported=importDxf(dxf)[0];
    expect(imported.type).toBe('polyline');
    expect(imported.points).toEqual(fillet.points);
    expect(imported.bulges?.[1]).toBeCloseTo(fillet.bulges?.[1]||0,10);
  });
});


describe('AquaCAD project DXF interoperability',()=>{
  it('round-trips analytic ellipse metadata through ASCII DXF ELLIPSE entities',()=>{
    const drafting=createDraftingDocument();
    const ellipse={id:'ellipse',type:'polyline' as const,points:[{x:4,y:0},{x:-4,y:0}],layer:'0',closed:true,ellipse:{center:{x:0,y:0},majorRadius:4,minorRadius:2,rotationRad:0.35}};
    const text=exportDraftingDxf([ellipse],drafting,1);
    expect(text).toContain('ELLIPSE');
    const imported=importDraftingDxf(text,1,100);
    expect(imported.shapes[0].ellipse?.center.x).toBeCloseTo(0);
    expect(imported.shapes[0].ellipse?.center.y).toBeCloseTo(0);
    expect(imported.shapes[0].ellipse?.majorRadius).toBeCloseTo(4);
    expect(imported.shapes[0].ellipse?.minorRadius).toBeCloseTo(2);
    expect(imported.shapes[0].ellipse?.rotationRad).toBeCloseTo(0.35);
  });
});
