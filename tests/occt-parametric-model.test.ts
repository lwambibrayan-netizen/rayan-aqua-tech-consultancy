import {describe,expect,it} from 'vitest';
import {
  addOcctAssemblyComponent,appendOcctFeature,createOcctParametricDocument,
  updateOcctFeature,validateOcctParametricDocument,solveOcctParameterConstraints,addOcctModelConstraint,resolveOcctAssemblyTransforms,
  type OcctFeature,type OcctAssemblyComponent,
} from '../occt-parametric-model';
const feature=(id:string,operation:OcctFeature['operation'],inputs:string[]=[]):OcctFeature=>({
  id,name:id,operation,inputs,parameters:{widthM:2},createdAt:'2026-12-06T00:00:00.000Z',updatedAt:'2026-12-06T00:00:00.000Z',
});
describe('OCCT parametric model document',()=>{
  it('validates an ordered feature dependency graph and active feature',()=>{
    const document=createOcctParametricDocument();
    const base=feature('BASE','box'),extrusion=feature('EXTRUSION','extrude',['BASE']);
    const next=appendOcctFeature(appendOcctFeature(document,base),extrusion);
    expect(validateOcctParametricDocument(next)).toEqual([]);
    expect(next.revision).toBe(2);
    expect(next.activeFeatureId).toBe('EXTRUSION');
  });
  it('accepts native pyramid and wedge primitives as OCCT feature roots',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,{...feature('PYRAMID','pyramid'),parameters:{widthM:2,depthM:2,heightM:3}});
    document=appendOcctFeature(document,{...feature('WEDGE','wedge'),parameters:{widthM:2,depthM:2,heightM:1}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
    expect(document.activeFeatureId).toBe('WEDGE');
  });
  it('accepts STL import as a persistent OCCT feature with no upstream dependency',()=>{
    const imported=appendOcctFeature(createOcctParametricDocument(),{
      id:'STL-IMPORT',name:'Imported STL',operation:'import-stl',inputs:[],
      parameters:{stlData:'c29saWQ='},createdAt:'2026-12-21T00:00:00.000Z',updatedAt:'2026-12-21T00:00:00.000Z',
    });
    expect(validateOcctParametricDocument(imported)).toEqual([]);
    expect(imported.features[0]).toMatchObject({operation:'import-stl',inputs:[],parameters:{stlData:'c29saWQ='}});
  });
  it('validates OCCT modifier, pattern and two-profile feature dependencies',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('A','box'));
    document=appendOcctFeature(document,feature('B','box'));
    document=appendOcctFeature(document,{...feature('LOFT','loft',['A','B']),parameters:{ruled:false}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
    const missing={...document,features:[...document.features.slice(0,2),feature('SWEEP','sweep',['A'])],activeFeatureId:'SWEEP'};
    expect(validateOcctParametricDocument(missing).map(issue=>issue.code)).toContain('FEATURE_INPUTS');
  });
  it('validates OCCT surface, solid conversion, sewing, align and copy features',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('A','box'));
    document=appendOcctFeature(document,feature('B','box'));
    document=appendOcctFeature(document,feature('PLANAR','planar-surface',['A']));
    document=appendOcctFeature(document,feature('SEW','sew',['A','B']));
    document=appendOcctFeature(document,feature('ALIGN','align',['SEW']));
    document=appendOcctFeature(document,feature('COPY','copy',['ALIGN']));
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('validates the OCCT through-hole feature as a one-input solid operation',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('BASE','box'));
    document=appendOcctFeature(document,{...feature('HOLE','hole',['BASE']),parameters:{diameterM:0.05,depthM:0}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('validates root helix wires and dependent cylindrical thread features',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,{...feature('HELIX','helix'),parameters:{pitchM:0.2,heightM:2,radiusM:0.5,leftHanded:false}});
    document=appendOcctFeature(document,feature('CYLINDER','cylinder'));
    document=appendOcctFeature(document,{...feature('THREAD','thread',['CYLINDER']),parameters:{pitchM:0.2,depthM:0.05,leftHanded:false}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('validates an N-sided patch feature with selected boundary edges',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('BOUNDARY','box'));
    document=appendOcctFeature(document,{...feature('PATCH','patch',['BOUNDARY']),parameters:{edgeIndicesCsv:'0,1,2,3'}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('validates face-copy as a persistent one-input OCCT feature',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('BASE','box'));
    document=appendOcctFeature(document,{...feature('FACES','copy-faces',['BASE']),parameters:{faceIndicesCsv:'0,1'}});
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('validates OCCT defeature, healing, reverse and edge-modifier nodes',()=>{
    let document=createOcctParametricDocument();
    document=appendOcctFeature(document,feature('BASE','box'));
    document=appendOcctFeature(document,{...feature('DEFEATURE','defeature',['BASE']),parameters:{faceIndicesCsv:'0'}});
    document=appendOcctFeature(document,{...feature('VARIABLE','variable-fillet',['DEFEATURE']),parameters:{edgeIndicesCsv:'0',startRadiusM:0.05,endRadiusM:0.1}});
    document=appendOcctFeature(document,{...feature('CHAMFER','chamfer-angle',['VARIABLE']),parameters:{edgeIndicesCsv:'0',distanceM:0.05,angleDeg:45}});
    document=appendOcctFeature(document,feature('HEAL','heal',['CHAMFER']));
    expect(validateOcctParametricDocument(document)).toEqual([]);
  });
  it('accepts section as a persistent OCCT feature operation',()=>{
    const base=appendOcctFeature(createOcctParametricDocument(),feature('BASE','box'));
    const section=appendOcctFeature(base,{
      id:'SECTION',name:'Section plane',operation:'section',inputs:['BASE'],
      parameters:{planePointXM:0,planePointYM:0,planePointZM:0,normalXM:0,normalYM:0,normalZM:1},
      createdAt:'2026-12-21T00:00:00.000Z',updatedAt:'2026-12-21T00:00:00.000Z',
    });
    expect(validateOcctParametricDocument(section)).toEqual([]);
    expect(section.activeFeatureId).toBe('SECTION');
  });
  it('rejects missing feature references and dependency cycles',()=>{
    const document={...createOcctParametricDocument(),features:[
      feature('A','extrude',['B']),feature('B','revolve',['A']),
    ],activeFeatureId:'A'};
    expect(validateOcctParametricDocument(document).map(issue=>issue.code)).toContain('FEATURE_CYCLE');
    const missing={...document,features:[feature('A','extrude',['NO-SUCH-FEATURE'])]};
    expect(validateOcctParametricDocument(missing).map(issue=>issue.code)).toContain('MISSING_FEATURE_INPUT');
  });
  it('rejects malformed driving constraints and assembly placements',()=>{
    const base=feature('BASE','box');
    const document={...createOcctParametricDocument(),features:[base],constraints:[
      {id:'DIST-1',kind:'distance' as const,references:['BASE'],value:-2,driving:true},
    ],assembly:[{
      id:'PART-1',name:'Part 1',featureId:'BASE',transform:{tx:0,ty:0,tz:0,rx:0,ry:0,rz:Number.NaN},visible:true,fixed:false,
    } as OcctAssemblyComponent]};
    const codes=validateOcctParametricDocument(document).map(issue=>issue.code);
    expect(codes).toContain('CONSTRAINT_DISTANCE');
    expect(codes).toContain('ASSEMBLY_TRANSFORM');
  });
  it('supports feature parameter edits and assembly components as revisioned document changes',()=>{
    const base=feature('BASE','box');
    const withBase=appendOcctFeature(createOcctParametricDocument(),base);
    const edited=updateOcctFeature(withBase,'BASE',{parameters:{widthM:4}});
    expect(edited.revision).toBe(2);
    expect(edited.features[0].parameters.widthM).toBe(4);
    const component:OcctAssemblyComponent={id:'INSTANCE-1',name:'Pump housing',featureId:'BASE',transform:{tx:1,ty:0,tz:0,rx:0,ry:0,rz:0},visible:true,fixed:true};
    const assembly=addOcctAssemblyComponent(edited,component);
    expect(assembly.revision).toBe(3);
    expect(assembly.assembly).toEqual([component]);
    expect(validateOcctParametricDocument(assembly)).toEqual([]);
  });
  it('solves driving distance, fixed and equal constraints into feature parameters',()=>{
    const base=feature('BASE','box'),target={...feature('TARGET','cylinder'),parameters:{widthM:2,heightM:3}};
    let document=appendOcctFeature(appendOcctFeature(createOcctParametricDocument(),base),target);
    document={...document,constraints:[
      {id:'WIDTH',kind:'distance',references:['BASE'],parameter:'widthM',value:4,driving:true},
      {id:'RADIUS',kind:'equal',references:['BASE','TARGET'],parameter:'widthM',driving:true},
      {id:'HEIGHT',kind:'fixed',references:['TARGET'],parameter:'heightM',value:6,driving:true},
    ]};
    const solved=solveOcctParameterConstraints(document);
    expect(solved.features[0].parameters.widthM).toBe(4);
    expect(solved.features[1].parameters.widthM).toBe(4);
    expect(solved.features[1].parameters.heightM).toBe(6);
    expect(solved.revision).toBe(document.revision+1);
  });
  it('refuses to fake geometric driving constraints without geometric references',()=>{
    const base=feature('BASE','box');
    const document={...appendOcctFeature(createOcctParametricDocument(),base),constraints:[
      {id:'PARALLEL',kind:'parallel' as const,references:['BASE'],driving:true,parameter:'widthM'},
    ]};
    expect(()=>solveOcctParameterConstraints(document)).toThrow(/geometric reference solving/);
  });
  it('adds a driving dimension and resolves it into the model document',()=>{
    const base=appendOcctFeature(createOcctParametricDocument(),feature('BASE','box'));
    const constrained=addOcctModelConstraint(base,{id:'WIDTH',kind:'distance',references:['BASE'],parameter:'widthM',value:5,driving:true});
    expect(constrained.constraints).toHaveLength(1);
    expect(constrained.features[0].parameters.widthM).toBe(5);
  });
  it('resolves nested assembly placements in world coordinates and rejects parent cycles',()=>{
    const base=appendOcctFeature(createOcctParametricDocument(),feature('BASE','box'));
    const parent:OcctAssemblyComponent={id:'PARENT',name:'Parent',featureId:'BASE',transform:{tx:2,ty:0,tz:0,rx:0,ry:Math.PI/2,rz:0},visible:true,fixed:true};
    const child:OcctAssemblyComponent={id:'CHILD',name:'Child',featureId:'BASE',parentId:'PARENT',transform:{tx:1,ty:0,tz:0,rx:0,ry:0,rz:0},visible:true,fixed:false};
    const document=addOcctAssemblyComponent(addOcctAssemblyComponent(base,parent),child);
    const world=resolveOcctAssemblyTransforms(document).get('CHILD')!;
    expect(world.tx).toBeCloseTo(2);
    expect(world.tz).toBeCloseTo(-1);
    const matedChild:OcctAssemblyComponent={...child,transform:{tx:0,ty:0,tz:0,rx:0,ry:0,rz:0},fixed:true};
    const matedDocument={...document,assembly:[parent,matedChild]};
    const matedWorld=resolveOcctAssemblyTransforms(matedDocument).get('CHILD')!;
    expect(matedChild.fixed).toBe(true);
    expect(matedWorld).toEqual(resolveOcctAssemblyTransforms(matedDocument).get('PARENT'));
    const cyclic={...document,assembly:[{...parent,parentId:'CHILD'},child]};
    expect(validateOcctParametricDocument(cyclic).map(issue=>issue.code)).toContain('ASSEMBLY_CYCLE');
  });
});
