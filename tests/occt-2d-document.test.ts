import { describe, expect, it } from 'vitest';
import {
  commitOcct2DEntities,
  createOcct2DDocumentStore,
  redoOcct2DDocument,
  restoreOcct2DDocumentStore,
  undoOcct2DDocument,
  validateOcct2DEntities,
  type OcctDocumentEntity,
} from '../occt-2d-document';

const line = (id: string, x2 = 1): OcctDocumentEntity => ({
  id, type: 'line', points: [{ x: 0, y: 0 }, { x: x2, y: 0 }], layer: '0',
});

describe('OCCT 2D serializable document', () => {
  it('creates a metre-based document with stable entity records', () => {
    const store = createOcct2DDocumentStore([line('l1', 2)]);
    expect(store.document).toMatchObject({
      schemaVersion: 1, units: 'm', entities: [{ id: 'l1', type: 'line' }],
    });
  });

  it('commits an atomic edit and supports undo then redo', () => {
    const initial = createOcct2DDocumentStore([line('l1')]);
    const edited = commitOcct2DEntities(initial, [line('l1'), line('l2', 3)]);
    expect(edited.document.entities).toHaveLength(2);
    const undone = undoOcct2DDocument(edited);
    expect(undone.document.entities.map(entity => entity.id)).toEqual(['l1']);
    const redone = redoOcct2DDocument(undone);
    expect(redone.document.entities.map(entity => entity.id)).toEqual(['l1', 'l2']);
  });

  it('clears redo history after a new edit following undo', () => {
    const first = createOcct2DDocumentStore([line('l1')]);
    const second = commitOcct2DEntities(first, [line('l1'), line('l2')]);
    const undone = undoOcct2DDocument(second);
    const branched = commitOcct2DEntities(undone, [line('l1'), line('l3')]);
    expect(branched.redoStack).toHaveLength(0);
    expect(redoOcct2DDocument(branched)).toBe(branched);
  });

  it('validates DXF-compatible polyline segment bulges', () => {
    expect(() => createOcct2DDocumentStore([{ id: 'p1', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], bulges: [0.5], layer: '0' }])).toThrow(/one value per segment/);
    expect(() => createOcct2DDocumentStore([{ id: 'p2', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], bulges: [0.5], layer: '0' }])).not.toThrow();
  });

  it('persists annotation metadata in the serializable drawing document', () => {
    const annotated: OcctDocumentEntity = {
      id:'txt-1',type:'line',points:[{x:1,y:2},{x:1.0001,y:2}],layer:'TEXT',
      annotation:{kind:'text',text:'Pump room',height:0.25,rotation:0.2},
    };
    const store=createOcct2DDocumentStore([annotated]);
    expect(store.document.entities[0].annotation).toEqual(annotated.annotation);
    const next=commitOcct2DEntities(store,[annotated,{...annotated,id:'dim-1',annotation:{kind:'dimension',text:'12.500 m',height:0.16}}]);
    expect(undoOcct2DDocument(next).document.entities).toHaveLength(1);
    expect(redoOcct2DDocument(undoOcct2DDocument(next)).document.entities[1].annotation?.text).toBe('12.500 m');
    expect(()=>validateOcct2DEntities([{...annotated,id:'bad',annotation:{kind:'text',text:'',height:0}}])).toThrow(/Annotation/);
  });

  it('persists analytic ellipse parameters and rejects invalid ellipse radii',()=>{
    const ellipse:OcctDocumentEntity={id:'ellipse-1',type:'polyline',points:[{x:2,y:0},{x:-2,y:0}],closed:true,layer:'0',ellipse:{center:{x:0,y:0},majorRadius:2,minorRadius:1,rotationRad:0.4}};
    const store=createOcct2DDocumentStore([ellipse]);
    expect(store.document.entities[0].ellipse).toEqual(ellipse.ellipse);
    expect(()=>createOcct2DDocumentStore([{...ellipse,id:'bad-ellipse',ellipse:{...ellipse.ellipse!,minorRadius:3}}])).toThrow(/Ellipse metadata/);
  });

  it('rejects duplicate IDs, non-finite coordinates and invalid primitive geometry', () => {
    expect(() => validateOcct2DEntities([line('same'), line('same')])).toThrow(/Duplicate/);
    expect(() => validateOcct2DEntities([{ ...line('bad'), points: [{ x: Number.NaN, y: 0 }, { x: 1, y: 0 }] }])).toThrow(/finite/);
    expect(() => validateOcct2DEntities([{ ...line('zero'), points: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }])).toThrow(/zero length/);
    expect(() => validateOcct2DEntities([{ id: 'c1', type: 'circle', points: [{ x: 0, y: 0 }], radius: 0, layer: '0' }])).toThrow(/radius/);
  });
  it('preserves reusable block definitions through edits, undo, redo and restore',()=>{
    const initial=createOcct2DDocumentStore([line('l1')]);
    const withBlock={...initial,blocks:{PUMP_SYMBOL:[line('b1',2)]}};
    const edited=commitOcct2DEntities(withBlock,[line('l1'),line('l2')]);
    expect(edited.blocks?.PUMP_SYMBOL).toHaveLength(1);
    const restored=restoreOcct2DDocumentStore(undoOcct2DDocument(edited));
    expect(restored.blocks?.PUMP_SYMBOL?.[0].id).toBe('b1');
    expect(redoOcct2DDocument(restored).blocks?.PUMP_SYMBOL?.[0].points[1].x).toBe(2);
  });

  it('persists paper layouts, plot settings, constraints and xrefs through commit, undo, redo and restore', () => {
    const first=createOcct2DDocumentStore([line('l1')]);
    const services={layouts:[{id:'layout',name:'A3',sheet:'A3' as const,orientation:'landscape' as const,widthMm:420,heightMm:297,marginMm:10,viewports:[{id:'vp',name:'Main',xMm:20,yMm:20,widthMm:380,heightMm:257,center:{x:0,y:0},scale:100,rotationDeg:0,locked:true,visible:true}]}],plotSettings:[{layoutId:'layout',device:'PDF' as const,paperUnits:'mm' as const,scale:'1:1' as const,lineweights:true,monochrome:false,fitToPage:false}],constraints:[{id:'fixed',kind:'fixed' as const,a:'node-1',point:{x:0,y:0}}],xrefs:[{id:'xref',name:'base',source:'base.dxf',status:'resolved' as const,revision:'r1',visible:true,locked:true,insertion:{x:0,y:0},scale:{x:1,y:1},rotationDeg:0}]};
    const withServices={...first,services};
    const edited=commitOcct2DEntities(withServices,[line('l1'),line('l2')]);
    const restored=restoreOcct2DDocumentStore(undoOcct2DDocument(edited));
    expect(restored.services).toEqual(services);
    expect(redoOcct2DDocument(restored).services?.xrefs[0].revision).toBe('r1');
  });

  it('restores a persisted document with undo and redo snapshots intact', () => {
    const first = createOcct2DDocumentStore([line('l1')]);
    const edited = commitOcct2DEntities(first, [line('l1'), line('l2', 2)]);
    const undone = undoOcct2DDocument(edited);
    const restored = restoreOcct2DDocumentStore(undone);
    expect(restored.document.entities.map(entity => entity.id)).toEqual(['l1']);
    expect(restored.redoStack).toHaveLength(1);
    expect(redoOcct2DDocument(restored).document.entities.map(entity => entity.id)).toEqual(['l1','l2']);
    expect(() => restoreOcct2DDocumentStore({document:{schemaVersion:9,units:'m',entities:[]},undoStack:[],redoStack:[]})).toThrow(/unsupported schema/);
    expect(() => restoreOcct2DDocumentStore({...undone,undoStack:[[{...line('bad'),points:[{x:NaN,y:0},{x:1,y:0}]}]]})).toThrow(/finite/);
  });

});
