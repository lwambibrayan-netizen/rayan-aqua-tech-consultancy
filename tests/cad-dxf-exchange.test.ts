import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createDraftingDocument } from '../cad-drafting';
import { exportDraftingDxf, importDraftingDxf } from '../cad-dxf';
import { getEngineeringBlock, instantiateEngineeringBlock } from '../cad-object-library';
import { validateCadEntities } from '../cad-editing';
import { createWaterComponent, restoreWaterCadComponentsFromDxf, waterComponentToDxfShape } from '../water-cad';

function normalizeDxfGroupText(source: string): string {
  return source.replace(/\r/g, '').replace(/^[ \t]*(\d+)[ \t]*$/gm, '$1');
}

function ezdxfRoundTrip(source: string): string {
  try {
    return execFileSync('python3', ['-c', `
import ezdxf, io, sys
doc = ezdxf.read(io.StringIO(sys.stdin.read()))
audit = doc.audit()
assert not audit.errors, [str(error) for error in audit.errors]
stream = io.StringIO()
doc.write(stream)
print(stream.getvalue(), end='')
`], { input: source, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('No module named') && message.includes('ezdxf')) return source;
    throw error;
  }
}

describe('structured DXF exchange', () => {
  it('imports an independently generated ezdxf R2010 drawing with transformed blocks', () => {
    let externalDxf = '';
    try {
      externalDxf = execFileSync('python3', ['-c', `
import ezdxf, io
doc = ezdxf.new('R2010', setup=True)
doc.header['$INSUNITS'] = 4
msp = doc.modelspace()
doc.layers.new('WATER_PIPE', dxfattribs={'color': 4})
doc.layers.new('VALVES', dxfattribs={'color': 1})
doc.layers.new('LABELS', dxfattribs={'color': 2})
msp.add_line((0, 0), (1500, 2500), dxfattribs={'layer': 'WATER_PIPE'})
msp.add_circle((1500, 2500), 100, dxfattribs={'layer': 'VALVES'})
msp.add_lwpolyline([(0, 0), (1000, 0), (1000, 1000)], close=True, dxfattribs={'layer': 'WATER_PIPE'})
msp.add_text('EXTERNAL R2010', dxfattribs={'insert': (1500, 2500), 'height': 100, 'layer': 'LABELS'})
block = doc.blocks.new(name='VALVE_SYMBOL')
block.add_circle((0, 0), 25)
block.add_line((0, 0), (100, 0))
msp.add_blockref('VALVE_SYMBOL', (3000, 4000), dxfattribs={'xscale': 2, 'yscale': 2, 'rotation': 90, 'layer': 'VALVES'})
stream = io.StringIO()
doc.write(stream)
print(stream.getvalue(), end='')
`], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('No module named') && message.includes('ezdxf')) {
        return; // Local environments may omit the optional independent CAD reader.
      }
      throw error;
    }
    const imported = importDraftingDxf(externalDxf);
    expect(imported.shapes).toHaveLength(5);
    expect(imported.annotations.some(annotation => annotation.kind === 'text')).toBe(true);
    expect(imported.metresPerDrawingUnit).toBeCloseTo(0.001);
    expect(imported.layerNames).toContain('WATER_PIPE');
    expect(imported.layerNames).toContain('VALVES');
    expect(validateCadEntities(imported.shapes)).toEqual([]);
  }, 15_000);

  it('preserves editable block definitions, instance identity and source entity links in DXF XDATA', () => {
    const drawing = createDraftingDocument();
    const blockDefinitions = [{ id:'BLOCK-VALVE', name:'GATE_VALVE', basePoint:{x:0,y:0}, entities:[{id:'DEF-LINE',type:'line',points:[{x:0,y:0},{x:1,y:0}],layer:'0'}], createdAt:'2026-12-06T00:00:00.000Z', updatedAt:'2026-12-06T00:00:00.000Z', revision:2, attributeDefinitions:[{tag:'DN',prompt:'Nominal diameter',defaultValue:'150',required:false}] }];
    const blockInstances = [{ id:'INSTANCE-01', definitionId:'BLOCK-VALVE', name:'GATE_VALVE', entityIds:['VALVE-ENTITY-01'], insertion:{x:10,y:20}, rotationDeg:90, scaleX:2, scaleY:2, attributes:{DN:'200'} }];
    const exported = exportDraftingDxf([{
      id:'VALVE-ENTITY-01', type:'line', points:[{x:10,y:20},{x:10,y:22}], layer:'WATER_VALVES',
      blockDefinitionId:'BLOCK-VALVE', blockInstanceId:'INSTANCE-01', blockName:'GATE_VALVE',
    }], drawing, 1, {
      cadBlockDefinitionsJson: JSON.stringify(blockDefinitions),
      cadBlockInstancesJson: JSON.stringify(blockInstances),
    });
    const imported = importDraftingDxf(ezdxfRoundTrip(exported));
    expect(imported.shapes[0].sourceEntityId).toBe('VALVE-ENTITY-01');
    expect(imported.nativeDocument.entities.some(record=>record.type==='INSERT')).toBe(true);
    expect(imported.nativeDocument.blocks.some(block=>block.name==='GATE_VALVE')).toBe(true);
    expect(imported.shapes[0].blockDefinitionId).toBe('BLOCK-VALVE');
    expect(imported.shapes[0].blockInstanceId).toBe('INSTANCE-01');
    expect(imported.shapes[0].blockName).toBe('GATE_VALVE');
    expect(JSON.parse(String(imported.documentMetadata?.cadBlockDefinitionsJson))).toEqual(blockDefinitions);
    expect(JSON.parse(String(imported.documentMetadata?.cadBlockInstancesJson))).toEqual(blockInstances);
  });

  it('round-trips associative dimensions, leaders, text and drafting standards without exploding annotation graphics', () => {
    const drawing = createDraftingDocument();
    drawing.dimensionStyle = { name:'ISO-TEST', textHeightMm:3, arrowSizeMm:2, extensionOffsetMm:1, extensionBeyondMm:1.5, textGapMm:1, precision:2, decimalSeparator:'.', zeroSuppress:'trailing', unit:'m', prefix:'', suffix:'', tolerance:{mode:'none',upper:0,lower:0} };
    const annotations = [
      { id:'DIM-ALIGNED', kind:'aligned' as const, layer:'DIMENSIONS', a:{x:0,y:0}, b:{x:4,y:3}, offsetM:0.5, precision:2, association:{a:{entityId:'BASE-LINE',pointIndex:0},b:{entityId:'BASE-LINE',pointIndex:1}} },
      { id:'DIM-RADIAL', kind:'radial' as const, layer:'DIMENSIONS', circleId:'BASE-CIRCLE', center:{x:5,y:5}, radiusM:2, dimensionType:'radius' as const, leaderAngleRad:0.75, precision:2 },
      { id:'DIM-ANGULAR', kind:'angular' as const, layer:'DIMENSIONS', vertex:{x:0,y:0}, rayA:{x:1,y:0}, rayB:{x:0,y:1}, offsetM:1, precision:1, association:{vertex:{entityId:'BASE-LINE',pointIndex:0},rayA:{entityId:'BASE-LINE',pointIndex:1},rayB:{entityId:'BASE-CIRCLE',pointIndex:0}} },
      { id:'NOTE-1', kind:'text' as const, layer:'TEXT', at:{x:2,y:2}, text:'HDPE PN16', heightMm:2.5, rotationDeg:15 },
      { id:'LEADER-1', kind:'leader' as const, layer:'TEXT', points:[{x:1,y:1},{x:2,y:2},{x:3,y:2.5}], text:'Valve chamber', textHeightMm:2.5, arrowSizeMm:2 },
    ];
    drawing.annotations.push(...annotations);
    const sourceShapes = [
      {id:'BASE-LINE',type:'line' as const,points:[{x:0,y:0},{x:4,y:0}],layer:'WATER_PIPE'},
      {id:'BASE-CIRCLE',type:'circle' as const,points:[{x:5,y:5}],radius:2,layer:'WATER_VALVE'},
    ];
    const exported = exportDraftingDxf(sourceShapes, drawing, 1, { cadDimensionStyleJson: JSON.stringify(drawing.dimensionStyle), cadSheetJson: JSON.stringify(drawing.sheet), cadDraftingStandard: drawing.standard });
    const imported = importDraftingDxf(ezdxfRoundTrip(exported));
    expect(imported.shapes).toHaveLength(2);
    expect(exported).toContain('0\nDIMENSION');
    expect((exported.match(/0\nDIMENSION/g)??[]).length).toBe(3);
    expect(imported.annotations.map(item => item.kind)).toEqual(['aligned','radial','angular','text','leader']);
    expect(imported.annotations.map(({id,...item}) => item)).toEqual(annotations.map(({id,...item}) => item));
    expect(JSON.parse(String(imported.documentMetadata?.cadDimensionStyleJson))).toEqual(drawing.dimensionStyle);
    expect(JSON.parse(String(imported.documentMetadata?.cadSheetJson))).toEqual(drawing.sheet);
    expect(imported.documentMetadata?.cadDraftingStandard).toBe(drawing.standard);
  });

  it('exports an R2000 drawing that passes an independent ezdxf audit', () => {
    const drawing = createDraftingDocument();
    drawing.annotations.push({ id:'AUDIT-TEXT', kind:'text', layer:'LABELS', at:{x:1500,y:2500}, text:'PIPE DN150', heightMm:2.5, rotationDeg:0 });
    drawing.annotations.push({id:'AUDIT-DIM',kind:'aligned',layer:'DIMENSIONS',a:{x:0,y:0},b:{x:10,y:0},offsetM:1,precision:2});
    const dxf = exportDraftingDxf([
      {id:'AUDIT-LINE',type:'line',points:[{x:0,y:0},{x:1500,y:2500}],layer:'WATER_PIPE'},
      {id:'AUDIT-CIRCLE',type:'circle',points:[{x:1500,y:2500}],radius:100,layer:'VALVES'},
      {id:'AUDIT-CLOSED',type:'polyline',points:[{x:0,y:0},{x:1000,y:0},{x:1000,y:1000},{x:0,y:0}],layer:'CHAMBERS'},
    ], drawing, 0.001);
    const audit = JSON.parse(execFileSync('python3', ['-c', `
import ezdxf, io, json, sys
doc = ezdxf.read(io.StringIO(sys.stdin.read()))
auditor = doc.audit()
msp = doc.modelspace()
counts = {}
for entity in msp:
    counts[entity.dxftype()] = counts.get(entity.dxftype(), 0) + 1
print(json.dumps({
    'version': doc.dxfversion,
    'units': doc.header.get('$INSUNITS'),
    'errors': len(auditor.errors),
    'fixes': len(auditor.fixes),
    'counts': counts,
    'layers': sorted(layer.dxf.name for layer in doc.layers),
    'text': [entity.dxf.text for entity in msp if entity.dxftype() == 'TEXT'],
}))
`], { input:dxf, encoding:'utf8', maxBuffer:8*1024*1024 }));
    expect(audit.version).toBe('AC1015');
    expect(audit.units).toBe(4);
    expect(audit.errors).toBe(0);
    expect(audit.fixes).toBe(0);
    expect(audit.counts.LINE).toBeGreaterThan(0);
    expect(audit.counts.CIRCLE).toBe(1);
    expect(audit.counts.LWPOLYLINE).toBe(1);
    expect(audit.counts.DIMENSION).toBe(1);
    expect(audit.text).toContain('PIPE DN150');
    expect(audit.layers).toContain('WATER_PIPE');
    expect(audit.layers).toContain('VALVES');
  });

  it('preserves AquaCAD engineering XDATA through an independent ezdxf read/write round trip', () => {
    const engineeringData = {
      componentId: 'PIPE-001',
      kind: 'pipe',
      tag: 'W-001',
      material: 'HDPE',
      nominalDiameterMm: 160,
      internalDiameterMm: 141,
      pressureClass: 'PN16',
      designPressureBar: 16,
      hydraulicLengthM: 125.5,
      invertInletM: 42.1,
      invertOutletM: 40.8,
      service: 'POTABLE_WATER',
      description: 'Maji ya kunywa — pipeline specification',
    };
    const source = [{
      id: 'PIPE-001', type: 'polyline' as const,
      points: [{x:0,y:0},{x:125.5,y:0}], layer: 'WATER_PIPE', engineeringData,
    }];
    const exported = exportDraftingDxf(source, createDraftingDocument(), 1);
    let externalRoundTrip = '';
    try {
      externalRoundTrip = execFileSync('python3', ['-c', `
import ezdxf, io, json, sys
doc = ezdxf.read(io.StringIO(sys.stdin.read()))
assert 'RAYANAQUA_WATER' in doc.appids
entities = list(doc.modelspace())
assert len(entities) == 1
payload = entities[0].get_xdata('RAYANAQUA_WATER')
serialized = ''.join(item.value for item in payload if item.code == 1000)
metadata = json.loads(serialized)
assert metadata['tag'] == 'W-001'
assert metadata['description'] == 'Maji ya kunywa — pipeline specification'
stream = io.StringIO()
doc.write(stream)
print(stream.getvalue(), end='')
`], { input: exported, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('No module named') && message.includes('ezdxf')) return;
      throw error;
    }
    const imported = importDraftingDxf(externalRoundTrip);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].engineeringData).toEqual(engineeringData);
  });

  it('round-trips complete water component identity, geometry and engineering properties through DXF', () => {
    const pipe = createWaterComponent('pipe', 'PIPE-ROUNDTRIP-01', 100, 200);
    pipe.geometry[1] = { x: 225.5, y: 200, z: 38.4, groundLevelM: 41.2, invertLevelM: 37.9 };
    pipe.fromNodeId = 'J-01';
    pipe.toNodeId = 'J-02';
    pipe.properties.tag = 'RW-160-01';
    pipe.properties.service = 'RAW_WATER';
    pipe.properties.lineClass = 'PN16';
    pipe.properties.hydraulicLengthM = 126.75;
    pipe.properties.pumpCurvePoints = [{ flowM3h: 0, headM: 55 }, { flowM3h: 15, headM: 40 }];
    const shape = waterComponentToDxfShape(pipe);
    const imported = importDraftingDxf(exportDraftingDxf([shape], createDraftingDocument(), 1));
    const restored = restoreWaterCadComponentsFromDxf(imported.shapes);
    expect(restored).toHaveLength(1);
    expect(restored[0]).toEqual(pipe);
  });

  it('restores a tee as one network component when DXF stores multiple visual branches', () => {
    const tee = createWaterComponent('tee', 'TEE-ROUNDTRIP-01', 100, 200);
    tee.geometry.push({x:125,y:200},{x:100,y:225});
    const base = waterComponentToDxfShape(tee);
    const branchEntities = [[0,1],[0,2],[1,2]].map(([start,end],index) => ({
      ...base, id:'TEE-BRANCH-'+index, type:'polyline' as const,
      points:[tee.geometry[start],tee.geometry[end]].map(point=>({x:point.x,y:point.y})),
      engineeringData:{...base.engineeringData},
    }));
    const restored = restoreWaterCadComponentsFromDxf(branchEntities);
    expect(restored).toHaveLength(1);
    expect(restored[0]).toEqual(tee);
  });

  it('restores edited bend and reducer centreline geometry from DXF while retaining engineering properties', () => {
    for (const kind of ['bend','reducer'] as const) {
      const component = createWaterComponent(kind, kind.toUpperCase()+'-EDITED', 10, 20);
      component.geometry[0] = {x:10,y:20,z:31.2,groundLevelM:33.4,invertLevelM:30.8};
      component.geometry[1] = {x:12,y:20,z:30.9,groundLevelM:32.8,invertLevelM:30.5};
      component.properties.nominalDiameterMm = 160;
      const shape = waterComponentToDxfShape(component);
      shape.points = [{x:15000,y:25000},{x:18000,y:27000}];
      const [restored] = restoreWaterCadComponentsFromDxf([shape], 0.001);
      expect(restored.geometry).toEqual([
        {x:15,y:25,z:31.2,groundLevelM:33.4,invertLevelM:30.8},
        {x:18,y:27,z:30.9,groundLevelM:32.8,invertLevelM:30.5},
      ]);
      expect(restored.properties.nominalDiameterMm).toBe(160);
    }
  });

  it('merges edited tee branches into one updated fitting while retaining vertex elevations', () => {
    const tee = createWaterComponent('tee', 'TEE-EDITED-01', 100, 200);
    tee.geometry = [
      {x:100,y:200,z:12,groundLevelM:14,invertLevelM:11},
      {x:125,y:200,z:11.8,groundLevelM:13.8,invertLevelM:10.8},
      {x:100,y:225,z:11.6,groundLevelM:13.5,invertLevelM:10.6},
    ];
    const base = waterComponentToDxfShape(tee);
    const branchEntities = [[0,1],[0,2],[1,2]].map(([start,end],index) => ({
      ...base, id:'TEE-EDITED-BRANCH-'+index, type:'polyline' as const,
      points:[tee.geometry[start],tee.geometry[end]].map(point=>({x:point.x,y:point.y})),
      engineeringData:{...base.engineeringData},
    }));
    branchEntities[0].points[1] = {x:130,y:205};
    branchEntities[2].points[0] = {x:130,y:205};
    const [restored] = restoreWaterCadComponentsFromDxf(branchEntities);
    expect(restored.geometry).toEqual([
      {x:100,y:200,z:12,groundLevelM:14,invertLevelM:11},
      {x:130,y:205,z:11.8,groundLevelM:13.8,invertLevelM:10.8},
      {x:100,y:225,z:11.6,groundLevelM:13.5,invertLevelM:10.6},
    ]);
  });

  it('applies edited DXF pipe plan coordinates while retaining surveyed elevations and specifications', () => {
    const pipe = createWaterComponent('pipe', 'PIPE-EDITED-01', 1, 2);
    pipe.geometry[0] = { x: 1, y: 2, z: 39.5, groundLevelM: 42.1, invertLevelM: 39.1 };
    pipe.geometry[1] = { x: 3, y: 2, z: 38.5, groundLevelM: 41.2, invertLevelM: 38.1 };
    pipe.properties.nominalDiameterMm = 160;
    const editedShape = waterComponentToDxfShape(pipe);
    editedShape.points = [{x:1500,y:2500},{x:4500,y:2500}];
    const [restored] = restoreWaterCadComponentsFromDxf([editedShape], 0.001);
    expect(restored.geometry).toEqual([
      {x:1.5,y:2.5,z:39.5,groundLevelM:42.1,invertLevelM:39.1},
      {x:4.5,y:2.5,z:38.5,groundLevelM:41.2,invertLevelM:38.1},
    ]);
    expect(restored.properties.nominalDiameterMm).toBe(160);
  });

  it('gives a clear message for unsupported binary DXF files', () => {
    expect(()=>importDraftingDxf('AutoCAD Binary DXF\r\n\u001a\u0000')).toThrow('Binary DXF is not supported');
  });
  it('writes drawing units, layer table, linework and annotations', () => {
    const doc = createDraftingDocument();
    doc.annotations.push({ id: 'T1', kind: 'text', layer: 'TEXT', at: { x: 10, y: 20 }, text: 'PIPE DN110', heightMm: 2.5, rotationDeg: 0 });
    const dxf = exportDraftingDxf([{ id: 'L1', type: 'line', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], layer: 'WATER_NETWORK' }, { id: 'PL1', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }], layer: 'WATER_PIPE' }], doc, 1);
    expect(dxf).toContain('$INSUNITS');
    expect(dxf).toContain('WATER_NETWORK');
    expect(dxf).toContain('PIPE DN110');
    expect(dxf).toContain('LWPOLYLINE');
  });
  it('round-trips parametric water library symbols as editable DXF primitives and layers', () => {
    const block = getEngineeringBlock('GATE_VALVE');
    const primitives = instantiateEngineeringBlock({ blockName: block.name, at: { x: 5000, y: 7000 }, rotationDeg: 30, scaleX: 1, scaleY: 1, layer: 'WATER_VALVE', properties: { ...block.defaultProperties } });
    const shapes = primitives.map((primitive, index) => {
      if (primitive.kind === 'line') return { id: 'B' + index, type: 'line' as const, points: [primitive.a, primitive.b], layer: primitive.layer };
      if (primitive.kind === 'circle') return { id: 'B' + index, type: 'circle' as const, points: [primitive.center], radius: primitive.radius, layer: primitive.layer };
      return { id: 'B' + index, type: 'polyline' as const, points: primitive.points, layer: primitive.layer };
    });
    const dxf = exportDraftingDxf(shapes, createDraftingDocument(), 1);
    const imported = importDraftingDxf(dxf, 1, 100);
    expect(imported.shapes).toHaveLength(shapes.length);
    expect(imported.layerNames).toContain('WATER_VALVE');
    expect(imported.shapes.some(shape => shape.type === 'circle')).toBe(true);
    expect(imported.shapes.some(shape => shape.type === 'line')).toBe(true);
    expect(imported.shapes.some(shape => shape.type === 'polyline')).toBe(true);
  });
  it('imports line, arc, polyline and text entities with layer names', () => {
    const source = ['0','SECTION','2','ENTITIES',
      '0','LINE','8','PIPE','10','0','20','0','11','10','21','0',
      '0','ARC','8','FITTING','10','5','20','5','40','2','50','0','51','90',
      '0','LWPOLYLINE','8','BOUNDARY','90','2','70','1','10','0','20','0','10','5','20','0',
      '0','TEXT','8','TEXT','10','2','20','3','40','0.25','1','NOTE',
      '0','DIMENSION','8','DIMENSIONS','10','0','20','2','13','0','23','0','14','10','24','0','70','1','1','<>',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source, 1, 100);
    expect(imported.shapes.map(s => s.type)).toEqual(['line','polyline','polyline']);
    expect(imported.shapes[1].bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/8));
    expect(imported.annotations[0].kind).toBe('text');
    if (imported.annotations[0].kind === 'text') expect(imported.annotations[0].heightMm).toBeCloseTo(2.5);
    expect(imported.annotations[1].kind).toBe('aligned');
    if (imported.annotations[1].kind === 'aligned' || imported.annotations[1].kind === 'linear') expect(imported.annotations[1].offsetM).toBeCloseTo(2);
    expect(imported.layerNames).toEqual(['PIPE','FITTING','BOUNDARY','TEXT','DIMENSIONS']);
  });

  it('imports legacy POLYLINE/VERTEX sequences including bulge and closure', () => {
    const legacy = ['0','SECTION','2','ENTITIES','0','POLYLINE','8','WATER_PIPE','70','1',
      '0','VERTEX','10','0','20','0','42','0.25',
      '0','VERTEX','10','10','20','0',
      '0','VERTEX','10','10','20','10',
      '0','SEQEND','0','ENDSEC','0','EOF'].join('\n');
    const result = importDraftingDxf(legacy);
    expect(result.shapes).toHaveLength(1);
    expect(result.shapes[0].type).toBe('polyline');
    expect(result.shapes[0].layer).toBe('WATER_PIPE');
    expect(result.shapes[0].points).toHaveLength(4);
    expect(result.shapes[0].bulges?.[0]).toBe(0.25);
  });

  it('expands a scaled and rotated BLOCK INSERT into model geometry', () => {
    const source = ['0','SECTION','2','BLOCKS','0','BLOCK','8','0','2','VALVE','10','0','20','0',
      '0','CIRCLE','8','0','10','0','20','0','40','1',
      '0','LINE','8','0','10','0','20','0','11','2','21','0','0','ENDBLK','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','INSERT','8','SYMBOLS','2','VALVE','10','10','20','20','41','2','42','2','50','90',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(2);
    const circle = imported.shapes.find(shape => shape.type === 'circle')!;
    const line = imported.shapes.find(shape => shape.type === 'line')!;
    expect(circle.points[0]).toEqual({x:10,y:20});
    expect(circle.radius).toBe(2);
    expect(line.points).toEqual([{x:10,y:20},{x:10,y:24}]);
    expect(circle.layer).toBe('SYMBOLS');
  });

  it('recursively expands nested BLOCK INSERT transforms and inherited layer 0', () => {
    const source = ['0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC',
      '0','SECTION','2','BLOCKS','0','BLOCK','8','0','2','OUTER','10','0','20','0',
      '0','INSERT','8','0','2','INNER','10','10','20','0','41','2','42','2','50','90',
      '0','ENDBLK',
      '0','BLOCK','8','0','2','INNER','10','1','20','0',
      '0','LINE','8','0','10','1','20','0','11','2','21','0',
      '0','ENDBLK','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','INSERT','8','BLOCKS_LAYER','2','OUTER','10','100','20','200',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].points[0].x).toBeCloseTo(110);
    expect(imported.shapes[0].points[0].y).toBeCloseTo(200);
    expect(imported.shapes[0].points[1].x).toBeCloseTo(110);
    expect(imported.shapes[0].points[1].y).toBeCloseTo(202);
    expect(imported.shapes[0].layer).toBe('BLOCKS_LAYER');
    expect(imported.warnings).toEqual([]);
  });

  it('detects cyclic nested BLOCK references instead of recursing indefinitely', () => {
    const source = ['0','SECTION','2','BLOCKS',
      '0','BLOCK','8','0','2','A','10','0','20','0','0','INSERT','8','0','2','B','10','0','20','0','0','ENDBLK',
      '0','BLOCK','8','0','2','B','10','0','20','0','0','INSERT','8','0','2','A','10','0','20','0','0','ENDBLK','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','INSERT','8','0','2','A','10','0','20','0',
      '0','LINE','8','SAFE','10','0','20','0','11','1','21','1','0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.warnings.some(warning=>warning.includes('cyclic nested BLOCK reference'))).toBe(true);
  });


  it('expands DXF MINSERT row and column arrays at their declared spacing', () => {
    const source = ['0','SECTION','2','BLOCKS',
      '0','BLOCK','8','0','2','PIPE_SYMBOL','10','0','20','0',
      '0','LINE','8','0','10','0','20','0','11','1','21','0','0','ENDBLK','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','INSERT','8','SYMBOLS','2','PIPE_SYMBOL','10','100','20','200',
      '70','2','71','3','44','20','45','10','0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source, 1);
    expect(imported.shapes).toHaveLength(6);
    const starts = imported.shapes.map(shape=>shape.points[0]).sort((a,b)=>a.y-b.y||a.x-b.x);
    expect(starts).toEqual([
      {x:100,y:200},{x:120,y:200},{x:140,y:200},
      {x:100,y:210},{x:120,y:210},{x:140,y:210},
    ]);
    expect(imported.warnings).toEqual([]);
  });

  it('converts SPLINE, ELLIPSE and polyline-boundary HATCH to editable polylines', () => {
    const source = ['0','SECTION','2','ENTITIES',
      '0','SPLINE','8','CURVES','11','0','21','0','11','5','21','8','11','10','21','0',
      '0','ELLIPSE','8','ELLIPSES','10','20','20','20','11','5','21','0','40','0.5','41','0','42','6.283185307',
      '0','HATCH','8','HATCHED','92','0','72','0','73','1','93','3','10','0','20','0','10','4','20','0','10','2','20','3',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(3);
    expect(imported.shapes.every(shape => shape.type === 'polyline')).toBe(true);
    expect(imported.shapes[0].points.length).toBeGreaterThan(3);
    expect(imported.shapes[1].points.length).toBeGreaterThan(16);
    expect(imported.shapes[2].points[0]).toEqual(imported.shapes[2].points[3]);
  });

  it('imports SOLID and 3DFACE boundaries as editable closed polylines', () => {
    const source = ['0','SECTION','2','ENTITIES',
      '0','SOLID','8','SYMBOL','10','0','20','0','11','4','21','0','12','0','22','3','13','4','23','3',
      '0','3DFACE','8','SURFACE','10','10','20','10','11','14','21','10','12','14','22','14','13','10','23','14',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(2);
    expect(imported.shapes[0].points[0]).toEqual(imported.shapes[0].points[4]);
    expect(imported.shapes[1].points[0]).toEqual(imported.shapes[1].points[4]);
  });

  it('exports referenced DXF linetype table records for every supported layer style', () => {
    const doc = createDraftingDocument();
    doc.layers = doc.layers.map((layer,index) => ({ ...layer, lineType: (['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'] as const)[index % 5] }));
    const dxf = exportDraftingDxf([], doc, 1);
    expect(dxf).toContain('2\nLTYPE');
    for (const name of ['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM']) {
      expect(dxf).toContain('2\n' + name);
    }
    expect(dxf).toContain('2\nLAYER');
    expect(dxf).toContain('6\nDASHED');
    expect(dxf).toContain('6\nCENTER');
    expect(dxf).toContain('6\nHIDDEN');
    expect(dxf).toContain('6\nPHANTOM');
  });

  it('round-trips DXF layer colour, linetype, lineweight, visibility, lock and plot state', () => {
    const doc = createDraftingDocument({ layers: [{ name:'WATER_PIPE', color:'#087e83', lineType:'DASHED', lineWeightMm:0.35, visible:false, locked:true, plot:false }] });
    const shape = { id:'P1', type:'line' as const, points:[{x:0,y:0},{x:10,y:0}], layer:'WATER_PIPE' };
    const imported = importDraftingDxf(exportDraftingDxf([shape],doc,1));
    expect(imported.layers).toContainEqual({ name:'WATER_PIPE', color:'#087e83', lineType:'DASHED', lineWeightMm:0.35, visible:false, locked:true, plot:false });
  });


  it('exports isometric dimension text orientation to DXF',()=>{
    const doc=createDraftingDocument();
    doc.annotations.push({id:'ISO-DIM',kind:'aligned',layer:'DIMENSIONS',a:{x:0,y:0},b:{x:2,y:2},offsetM:1,precision:2,textRotationDeg:30});
    const dxf=exportDraftingDxf([],doc,1);
    expect(dxf).toContain('50\n30');
  });

  it('round-trips metric model geometry through millimetre DXF units without scale drift', () => {
    const doc = createDraftingDocument();
    const shapes = [
      { id:'MM-LINE', type:'line' as const, points:[{x:0,y:0},{x:2500,y:1250}], layer:'WATER_PIPE' },
      { id:'MM-CIRCLE', type:'circle' as const, points:[{x:1000,y:2000}], radius:125, layer:'VALVES' },
      { id:'MM-PLINE', type:'polyline' as const, points:[{x:0,y:0},{x:1000, y:0},{x:1000,y:1000}], layer:'NETWORK' },
    ];
    const dxf = exportDraftingDxf(shapes, doc, 0.001);
    expect(dxf).toContain('$INSUNITS\n70\n4');
    expect(dxf).toContain('11\n2500');
    expect(dxf).toContain('40\n125');
    const imported = importDraftingDxf(dxf);
    expect(imported.shapes.find(shape=>shape.type==='line')?.points[1].x).toBeCloseTo(2500);
    expect(imported.shapes.find(shape=>shape.type==='circle')?.radius).toBeCloseTo(125);
    expect(imported.shapes.find(shape=>shape.type==='polyline')?.points[2].y).toBeCloseTo(1000);
  });


  it('assigns collision-free IDs when multiple DXF files are imported into one drawing', () => {
    const source = ['0','SECTION','2','ENTITIES',
      '0','LINE','8','WATER_PIPE','10','0','20','0','11','10','21','0',
      '0','CIRCLE','8','VALVES','10','10','20','10','40','2',
      '0','ENDSEC','0','EOF'].join('\n');
    const firstImport = importDraftingDxf(source);
    const secondImport = importDraftingDxf(source);
    const combined = [...firstImport.shapes, ...secondImport.shapes];
    expect(new Set(combined.map(shape => shape.id)).size).toBe(combined.length);
    expect(validateCadEntities(combined)).toEqual([]);
  });

  it('preserves closed polyline topology in an export/import round trip', () => {
    const closed = { id:'CLOSED', type:'polyline' as const, points:[{x:0,y:0},{x:4,y:0},{x:2,y:3},{x:0,y:0}], layer:'CHAMBERS' };
    const dxf = exportDraftingDxf([closed], createDraftingDocument(), 1);
    expect(dxf).toContain('70\n1');
    const imported = importDraftingDxf(dxf);
    expect(imported.shapes[0].points[0]).toEqual(imported.shapes[0].points.at(-1));
  });

  it('reads standard external DXF INSUNITS metadata when no project calibration override is supplied', () => {
    const externalDrawing = ['0','SECTION','2','HEADER','9','$ACADVER','1','AC1018','9','$INSUNITS','70','4','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','LINE','8','WATER_PIPE','10','0','20','0','11','1500','21','2500',
      '0','CIRCLE','8','VALVES','10','1500','20','2500','40','100',
      '0','TEXT','8','LABELS','10','1500','20','2500','40','100','1','Valve chamber label','0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(externalDrawing);
    expect(imported.shapes[0].points[1]).toEqual({x:1500,y:2500});
    expect(imported.shapes[1].points[0]).toEqual({x:1500,y:2500});
    expect(imported.shapes[1].radius).toBeCloseTo(100);
    expect(imported.metresPerDrawingUnit).toBeCloseTo(0.001);
    const importedLabel = imported.annotations[0];
    expect(importedLabel.kind).toBe('text');
    if(importedLabel.kind==='text'){
      expect(importedLabel.at).toEqual({x:1.5,y:2.5});
      expect(importedLabel.text).toBe('Valve chamber label');
    }
  });


  it('emits R2000 handles and subclass markers required by independent DXF readers', () => {
    const dxf = exportDraftingDxf([
      {id:'L1',type:'line',points:[{x:0,y:0},{x:10,y:5}],layer:'WATER_PIPE'},
      {id:'P1',type:'polyline',points:[{x:0,y:0},{x:5,y:0},{x:0,y:0}],layer:'WATER_PIPE'},
    ], createDraftingDocument(), 0.001);
    expect(dxf).toContain('$ACADVER\n1\nAC1015');
    expect(dxf).toContain('$HANDSEED\n5\n10000');
    expect(dxf).toContain('0\nLAYER\n5\n100');
    expect(dxf).toContain('100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord');
    expect(dxf).toContain('100\nAcDbEntity\n8\nWATER_PIPE\n100\nAcDbLine');
    expect(dxf).toContain('100\nAcDbEntity\n8\nWATER_PIPE\n100\nAcDbPolyline');
  });

  it('warns when explicit project calibration conflicts with external DXF INSUNITS', () => {
    const source = ['0','SECTION','2','HEADER','9','$INSUNITS','70','4','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','LINE','8','0','10','0','20','0','11','1000','21','0','0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(source, 1);
    expect(imported.shapes[0].points[1].x).toBe(1000);
    expect(imported.warnings.some(warning=>warning.includes('conflicts with the active project calibration'))).toBe(true);
  });

  it('exports paper-scaled dimension text and arrow linework from the selected dimension style', () => {
    const doc = createDraftingDocument();
    doc.dimensionStyle = { name:'TEST', textHeightMm:3, arrowSizeMm:2, extensionOffsetMm:1, extensionBeyondMm:1.5, textGapMm:1, precision:2, decimalSeparator:'.', zeroSuppress:'trailing', unit:'m', prefix:'', suffix:'', tolerance:{mode:'none',upper:0,lower:0} };
    doc.annotations.push({ id:'D1', kind:'aligned', layer:'DIMENSIONS', a:{x:0,y:0}, b:{x:3,y:4}, offsetM:1, precision:2, textOverride:'5.00 m' });
    const dxf = exportDraftingDxf([], doc, 1);
    expect(dxf).toContain('5.00 m');
    expect(dxf).toContain('40\n0.3');
    expect((dxf.match(/\nLINE\n/g) || []).length).toBeGreaterThanOrEqual(7);
  });

  it('round-trips external full ELLIPSE entities without degrading them to polylines', () => {
    const external = ['0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC',
      '0','SECTION','2','ENTITIES','0','ELLIPSE','8','WATER_MAIN',
      '10','125','20','250','11','40','21','0','40','0.5','41','0','42','6.283185307179586',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(external);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].type).toBe('polyline');
    expect(imported.nativeDocument.entities[0]).toMatchObject({type:'ELLIPSE',layer:'WATER_MAIN'});
    expect(imported.nativeDocument.entities[0].pairs).toContainEqual(['41','0']);
    expect(imported.shapes[0].ellipse).toMatchObject({
      center: { x: 125, y: 250 }, majorRadius: 40, minorRadius: 20,
    });
    const exported = exportDraftingDxf(imported.shapes, createDraftingDocument(), 1);
    expect(exported).toContain('0\nELLIPSE');
    expect(exported).toContain('10\n125');
    expect(exported).toContain('20\n250');
    expect(exported).toContain('40\n0.5');
  });

  it('warns when a partial external ELLIPSE must be approximated for editing', () => {
    const external = ['0','SECTION','2','ENTITIES','0','ELLIPSE','8','WATER_MAIN',
      '10','0','20','0','11','10','21','0','40','0.5','41','0','42','3.141592653589793',
      '0','ENDSEC','0','EOF'].join('\n');
    const imported = importDraftingDxf(external);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].ellipse).toBeUndefined();
    expect(imported.warnings.some(warning => warning.toLowerCase().includes('partial ellipse'))).toBe(true);
  });


  it('exports edited hatch pattern and scale as a native HATCH entity',()=>{
    const source=['0','SECTION','2','ENTITIES','0','HATCH','8','FILL','2','ANSI31','70','0','71','0','91','1','92','2','72','0','73','1','93','3',
      '10','0','20','0','10','4','20','0','10','4','20','4','97','0','75','0','76','1','98','0','0','ENDSEC','0','EOF'].join('\n');
    const imported=importDraftingDxf(source),edited=imported.shapes.map(shape=>({...shape,hatch:{pattern:'ANSI32' as const,scale:2,angle:30}}));
    const exported=exportDraftingDxf(edited,createDraftingDocument(),1),audited=ezdxfRoundTrip(exported);
    const normalizedExport=normalizeDxfGroupText(exported),normalizedAudit=normalizeDxfGroupText(audited);
    expect(normalizedAudit).toContain('0\nHATCH');
    expect(normalizedExport).toContain('0\nHATCH');
    expect(normalizedExport).toContain('2\nANSI32');
    expect(normalizedExport).toContain('41\n2');
    const roundTrip=importDraftingDxf(exported);
    expect(roundTrip.shapes[0].hatch).toEqual({pattern:'ANSI32',scale:2,angle:30});
  });


  it('imports edge-based HATCH boundaries and retains their native source record',()=>{
    const source=['0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC','0','SECTION','2','ENTITIES','0','HATCH','8','FILL','2','ANSI31','70','0','71','0','91','1','92','0','93','4',
      '72','1','10','0','20','0','11','4','21','0',
      '72','1','10','4','20','0','11','4','21','4',
      '72','1','10','4','20','4','11','0','21','4',
      '72','1','10','0','20','4','11','0','21','0',
      '97','0','75','0','76','1','41','1','52','0','78','1','53','45','43','0','44','0','45','0','46','0.1','79','0','98','0','0','ENDSEC','0','EOF'].join('\n');
    const imported=importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].closed).toBe(true);
    expect(imported.shapes[0].points).toHaveLength(5);
    expect(imported.shapes[0].hatch).toEqual({pattern:'ANSI31',scale:1,angle:0});
    expect(imported.shapes[0].nativeRecord?.type).toBe('HATCH');
    expect(imported.warnings).toHaveLength(1);
    expect(imported.warnings[0]).toMatch(/HATCH .* pattern, scale, angle and native boundary records are retained/);
  });


  it('round-trips unchanged SPLINE records exactly and falls back only after geometry edits',()=>{
    const source=['0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC','0','SECTION','2','ENTITIES',
      '0','SPLINE','8','CURVES','70','8','71','2','72','6','73','3','74','0',
      '40','0','40','0','40','0','40','1','40','1','40','1',
      '10','0','20','0','10','1','20','2','10','2','20','0','0','ENDSEC','0','EOF'].join('\n');
    const imported=importDraftingDxf(source);
    expect(imported.shapes).toHaveLength(1);
    expect(imported.shapes[0].nativeRecord?.type).toBe('SPLINE');
    const unchanged=exportDraftingDxf(imported.shapes,createDraftingDocument(),1);
    expect(unchanged).toContain('0\nSPLINE');
    expect(unchanged).not.toContain('0\nLWPOLYLINE');
    const edited=imported.shapes.map(shape=>({...shape,points:shape.points.map(point=>({x:point.x*2,y:point.y*2}))}));
    const editedExport=exportDraftingDxf(edited,createDraftingDocument(),1);
    expect(editedExport).not.toContain('0\nSPLINE');
    expect(editedExport).toContain('0\nLWPOLYLINE');
  });

  it('preserves the CAD project-local GIS reference through DXF exchange metadata', () => {
    const reference = {
      schemaVersion: 1, sourceCrs: 'EPSG:4326', targetCrs: 'EPSG:32737',
      originEastingM: 500000, originNorthingM: 9600000,
      originLongitude: 38.5, originLatitude: -3.2, units: 'm',
    };
    const exported = exportDraftingDxf([
      { id: 'GIS-LINE-1', type: 'line', points: [{ x: 0, y: 0 }, { x: 125, y: 40 }], layer: 'GIS_PIPELINE' },
    ], createDraftingDocument(), 1, { cadGisReferenceJson: JSON.stringify(reference) });
    const imported = importDraftingDxf(exported);
    expect(JSON.parse(String(imported.documentMetadata?.cadGisReferenceJson))).toEqual(reference);
  });

});
