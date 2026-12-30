import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Mesh, ShapeHandle } from 'occt-wasm';
import {
  combineOcctShapes, createOcctBox, createOcctCylinder, createOcctSphere, createOcctCone, createOcctTorus, createOcctEllipsoid, createOcctPyramid, createOcctWedge, exportOcctStep, exportOcctStl,
  importOcctStep, importOcctStl, inspectOcctShape, releaseOcctShape, repairOcctShape,

  tessellateOcctShape, createOcctWaterNetworkShape, renderOcctTechnicalDrawing, rebuildOcctFeatureGraph, type KernelShapeInfo,
} from './occt-kernel';
import { createOcctSheetMetalBaseFlange, createOcctSheetMetalEdgeFlange, createOcctSheetMetalFlatPattern, calculateSheetMetalBendAllowance } from './occt-sheet-metal';
import { resolveOcct3DCommand } from './occt-3d-command-routing';
import type { WaterCadDocument } from './water-cad';
import { addOcctAssemblyComponent, addOcctModelConstraint, appendOcctFeature, createOcctParametricDocument, resolveOcctAssemblyTransforms, solveOcctParameterConstraints, updateOcctFeature, type OcctFeature, type OcctFeatureOperation, type OcctParametricDocument } from './occt-parametric-model';

export type SavedOcctModels = Readonly<{a:string|null;b:string|null;active:'a'|'b';technicalDrawingSvg?:string;parametricDocument?:OcctParametricDocument;featureModelIds?:{a:string|null;b:string|null}}>;
type Props = { initialModels?:SavedOcctModels|null; onModelsChange?:(models:SavedOcctModels)=>void; commandRequest?:{name:string;token:number}|null; onCommandHandled?:(token:number)=>void; waterCad?:WaterCadDocument|null };

export default function OcctKernelWorkbench({initialModels,onModelsChange,commandRequest,onCommandHandled,waterCad}:Props) {
  const hostRef=useRef<HTMLDivElement>(null),sceneRef=useRef<THREE.Scene|null>(null),cameraRef=useRef<THREE.PerspectiveCamera|null>(null),controlsRef=useRef<OrbitControls|null>(null),stepFileRef=useRef<HTMLInputElement>(null),stlFileRef=useRef<HTMLInputElement>(null);
  const activeMeshRef=useRef<THREE.Mesh|null>(null),waterMeshRef=useRef<THREE.Mesh|null>(null),lastRestoredRef=useRef('');
  const [shapeA,setShapeA]=useState<ShapeHandle|null>(null),[shapeB,setShapeB]=useState<ShapeHandle|null>(null);
  const [active,setActive]=useState<'a'|'b'>('a'),[mesh,setMesh]=useState<Mesh|null>(null),[waterMesh,setWaterMesh]=useState<Mesh|null>(null);
  const [info,setInfo]=useState<KernelShapeInfo|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('OpenCascade B-rep kernel is ready to initialize on demand.');
  const [waterNetworkStatus,setWaterNetworkStatus]=useState('No water network loaded into the OCCT 3D viewport.');
  const [technicalDrawingSvg,setTechnicalDrawingSvg]=useState(initialModels?.technicalDrawingSvg??'');
  const [parametricDocument,setParametricDocument]=useState<OcctParametricDocument>(initialModels?.parametricDocument??createOcctParametricDocument());
  const featureModelIdsRef=useRef<{a:string|null;b:string|null}>(initialModels?.featureModelIds??{a:null,b:null});
  const [selectedFeatureId,setSelectedFeatureId]=useState<string|null>(initialModels?.parametricDocument?.activeFeatureId??null);
  const [featureEditDraft,setFeatureEditDraft]=useState<Record<string,number>>({});
  const [constraintParameter,setConstraintParameter]=useState('');
  const [constraintValue,setConstraintValue]=useState(1);
  const [assemblyParentId,setAssemblyParentId]=useState('');
  const [extrusionDistance,setExtrusionDistance]=useState(1);
  const [revolutionAngleDeg,setRevolutionAngleDeg]=useState(360);
  const [transformDistance,setTransformDistance]=useState(1);
  const [transformAngleDeg,setTransformAngleDeg]=useState(90);
  const [scaleFactor,setScaleFactor]=useState(1.5);
  const [edgeIndicesCsv,setEdgeIndicesCsv]=useState('0');
  const [faceIndicesCsv,setFaceIndicesCsv]=useState('0');
  const [filletRadiusM,setFilletRadiusM]=useState(0.1);
  const [chamferDistanceM,setChamferDistanceM]=useState(0.1);
  const [shellThicknessM,setShellThicknessM]=useState(0.1);
  const [offsetDistanceM,setOffsetDistanceM]=useState(0.1);
  const [thickenThicknessM,setThickenThicknessM]=useState(0.1);
  const [draftAngleDeg,setDraftAngleDeg]=useState(5);
  const [patternSpacingM,setPatternSpacingM]=useState(1);
  const [patternCount,setPatternCount]=useState(3);
  const [patternAngleDeg,setPatternAngleDeg]=useState(360);
  const [holeDiameterM,setHoleDiameterM]=useState(0.05);
  const [variableFilletStartM,setVariableFilletStartM]=useState(0.05);
  const [variableFilletEndM,setVariableFilletEndM]=useState(0.1);
  const [chamferAngleDeg,setChamferAngleDeg]=useState(45);
  const [helixPitchM,setHelixPitchM]=useState(0.2);
  const [helixHeightM,setHelixHeightM]=useState(2);
  const [helixRadiusM,setHelixRadiusM]=useState(0.5);
  const [threadDepthM,setThreadDepthM]=useState(0.05);
  const [threadLeftHanded,setThreadLeftHanded]=useState(false);
  const [meshCrease,setMeshCrease]=useState(false);
  const [sheetLengthM,setSheetLengthM]=useState(1.2);
  const [sheetWidthM,setSheetWidthM]=useState(0.6);
  const [sheetThicknessM,setSheetThicknessM]=useState(0.002);
  const [sheetInsideRadiusM,setSheetInsideRadiusM]=useState(0.002);
  const [sheetFlangeHeightM,setSheetFlangeHeightM]=useState(0.08);
  const [sheetKFactor,setSheetKFactor]=useState(0.42);
  const activeFeature=parametricDocument.features.find(feature=>feature.id===selectedFeatureId)??parametricDocument.features.find(feature=>feature.id===parametricDocument.activeFeatureId)??null;
  const signature=(initialModels?.a??'')+'\u0000'+(initialModels?.b??'')+'\u0000'+(initialModels?.active??'a');

  async function persistModels(a:ShapeHandle|null,b:ShapeHandle|null,nextActive:'a'|'b',nextDocument=parametricDocument,nextDrawingSvg='') {
    const [stepA,stepB]=await Promise.all([a?exportOcctStep(a):Promise.resolve(null),b?exportOcctStep(b):Promise.resolve(null)]);
    setTechnicalDrawingSvg(nextDrawingSvg);
    const next={a:stepA,b:stepB,active:nextActive,technicalDrawingSvg:nextDrawingSvg,parametricDocument:nextDocument,featureModelIds:{...featureModelIdsRef.current}} as const;
    lastRestoredRef.current=(stepA??'')+'\u0000'+(stepB??'')+'\u0000'+nextActive;
    onModelsChange?.(next);
  }
  async function showShape(shape:ShapeHandle,linearDeflection=0.002,angularDeflection=0.08):Promise<KernelShapeInfo> {
    const [nextInfo,nextMesh]=await Promise.all([inspectOcctShape(shape),tessellateOcctShape(shape,{linearDeflection,angularDeflection})]);
    setInfo(nextInfo);setMesh(nextMesh);
    setMessage(nextInfo.valid?'Valid OpenCascade '+nextInfo.type+' · '+nextInfo.solidCount+' solid(s) · '+nextInfo.faceCount+' face(s).':'OpenCascade reports an invalid shape; review before export.');
    return nextInfo;
  }
  async function run(action:()=>Promise<void>) {
    setBusy(true);
    try{await action();}
    catch(error){setMessage(error instanceof Error?error.message:'OpenCascade operation failed.');}
    finally{setBusy(false);}
  }
  function activeShape():ShapeHandle|null{return active==='a'?shapeA:shapeB;}

  function setStandardView(name:'top'|'bottom'|'front'|'back'|'left'|'right'|'isometric') {
    const camera=cameraRef.current,controls=controlsRef.current;
    if(!camera||!controls)throw new Error('The OCCT 3D viewport is not ready.');
    const positions=mesh?.positions;
    let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
    if(positions&&positions.length>=3){for(let i=0;i<positions.length;i+=3){minX=Math.min(minX,positions[i]);maxX=Math.max(maxX,positions[i]);minY=Math.min(minY,positions[i+1]);maxY=Math.max(maxY,positions[i+1]);minZ=Math.min(minZ,positions[i+2]);maxZ=Math.max(maxZ,positions[i+2]);}}
    const target=positions&&positions.length>=3?new THREE.Vector3((minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2):controls.target.clone();
    const extent=positions&&positions.length>=3?Math.max(maxX-minX,maxY-minY,maxZ-minZ,0.25):2;
    const distance=extent/Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*0.72;
    const directions:Record<typeof name,THREE.Vector3>={top:new THREE.Vector3(0,1,0),bottom:new THREE.Vector3(0,-1,0),front:new THREE.Vector3(0,0,1),back:new THREE.Vector3(0,0,-1),left:new THREE.Vector3(-1,0,0),right:new THREE.Vector3(1,0,0),isometric:new THREE.Vector3(1,1,1).normalize()};
    camera.position.copy(target).addScaledVector(directions[name],distance);
    camera.up.set(0,name==='top'||name==='bottom'?0:1,name==='top'?-1:name==='bottom'?1:0);
    camera.lookAt(target);camera.near=Math.max(0.001,extent/10000);camera.far=Math.max(10000,extent*20);camera.updateProjectionMatrix();
    controls.target.copy(target);controls.update();setMessage('OCCT standard '+name.toUpperCase()+' view applied to the active B-rep model.');
  }
  function zoomModelExtents() {
    const camera=cameraRef.current,controls=controlsRef.current,positions=mesh?.positions;
    if(!camera||!controls)throw new Error('The OCCT 3D viewport is not ready.');
    if(!positions||positions.length<3)throw new Error('ZOOM EXTENTS requires a valid tessellated OCCT model.');
    let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
    for(let i=0;i<positions.length;i+=3){minX=Math.min(minX,positions[i]);maxX=Math.max(maxX,positions[i]);minY=Math.min(minY,positions[i+1]);maxY=Math.max(maxY,positions[i+1]);minZ=Math.min(minZ,positions[i+2]);maxZ=Math.max(maxZ,positions[i+2]);}
    const target=new THREE.Vector3((minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2);
    const extent=Math.max(maxX-minX,maxY-minY,maxZ-minZ,0.01);
    const direction=camera.position.clone().sub(controls.target).normalize();
    if(direction.lengthSq()<1e-8)direction.set(1,1,1).normalize();
    const distance=extent/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)))*1.25;
    camera.position.copy(target).addScaledVector(direction,distance);
    camera.near=Math.max(0.0001,extent/10000);camera.far=Math.max(1000,extent*30);camera.updateProjectionMatrix();
    controls.target.copy(target);controls.update();setMessage('OCCT Zoom Extents fitted the complete active model without changing its current view direction.');
  }
  function makeFeature(operation:OcctFeatureOperation,parameters:Record<string,number|string|boolean>,inputs:string[]=[]):OcctFeature {
    const now=new Date().toISOString();
    const name=operation.split(/[-\\s]+/).filter(Boolean).map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(' ');
    return {id:'OCCT-FEATURE-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),name,operation,inputs,parameters,createdAt:now,updatedAt:now};
  }

  async function makeBox() {
    const shape=await createOcctBox(2,2,2);
    try{
      const inspected=await showShape(shape);
      if(!inspected.valid)throw new Error('OpenCascade rejected the new box; the previous operands were preserved.');
      const feature=makeFeature('box',{widthM:2,heightM:2,depthM:2});
      const nextDocument=appendOcctFeature(parametricDocument,feature);
      featureModelIdsRef.current={...featureModelIdsRef.current,a:feature.id};
      setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({widthM:2,heightM:2,depthM:2});
      await persistModels(shape,shapeB,'a',nextDocument);
    }catch(error){await releaseOcctShape(shape);const previous=active==='a'?(shapeA??shapeB):(shapeB??shapeA);if(previous)await showShape(previous);else{setInfo(null);setMesh(null);}throw error;}
    if(shapeA)await releaseOcctShape(shapeA);
    setShapeA(shape);setActive('a');
  }
  async function makePrimitive(name:string) {
    const shape = name==='sphere' ? await createOcctSphere(1)
      : name==='cone' ? await createOcctCone(1,0,2)
      : name==='torus' ? await createOcctTorus(1,0.3)
      : name==='ellipsoid' ? await createOcctEllipsoid(1.2,0.8,0.6)
      : name==='pyramid' ? await createOcctPyramid(2,2,2)
      : name==='wedge' ? await createOcctWedge(2,2,2)
      : name==='box' ? await createOcctBox(2,2,2)
      : name==='cylinder' ? await createOcctCylinder(0.65,2.5)
      : null;
    if(!shape)throw new Error('The requested 3D primitive is not implemented in the current OpenCascade workbench: '+name+'.');
    try {
      const inspected=await showShape(shape);
      if(!inspected.valid)throw new Error('OpenCascade rejected the '+name+' primitive; the previous model was preserved.');
      const featureParameters:Record<string,number>=name==='sphere'?{radiusM:1}:name==='cone'?{bottomRadiusM:1,topRadiusM:0,heightM:2}:name==='torus'?{majorRadiusM:1,minorRadiusM:0.3}:name==='ellipsoid'?{radiusXM:1.2,radiusYM:0.8,radiusZM:0.6}:name==='cylinder'?{radiusM:0.65,heightM:2.5}:{widthM:2,depthM:2,heightM:2};
      const feature=makeFeature(name as OcctFeatureOperation,featureParameters);
      const nextDocument=appendOcctFeature(parametricDocument,feature);
      featureModelIdsRef.current={...featureModelIdsRef.current,a:feature.id};
      setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft(featureParameters);
      await persistModels(shape,shapeB,'a',nextDocument);
    } catch(error) {
      await releaseOcctShape(shape);
      const previous=active==='a'?(shapeA??shapeB):(shapeB??shapeA);
      if(previous)await showShape(previous);else{setInfo(null);setMesh(null);}
      throw error;
    }
    if(shapeA)await releaseOcctShape(shapeA);
    setShapeA(shape);setActive('a');
    setMessage('OpenCascade '+name+' created as a valid B-rep solid and saved into the drawing state.');
  }
  function currentSheetMetalSpec() {
    return {lengthM:sheetLengthM,widthM:sheetWidthM,thicknessM:sheetThicknessM,insideRadiusM:sheetInsideRadiusM,flangeHeightM:sheetFlangeHeightM,kFactor:sheetKFactor};
  }
  async function persistGeneratedSheetMetal(shape:ShapeHandle,label:string,spec:ReturnType<typeof currentSheetMetalSpec>,drawingSvg=technicalDrawingSvg) {
    const inspected=await showShape(shape);
    if(!inspected.valid||inspected.solidCount<1)throw new Error('OpenCascade rejected the generated sheet-metal solid; the previous model was retained.');
    const feature=makeFeature('import-step',{stepData:await exportOcctStep(shape),sheetMetalOperation:label,...spec});
    const nextDocument=appendOcctFeature(parametricDocument,feature);
    featureModelIdsRef.current={a:feature.id,b:null};
    setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
    await persistModels(shape,null,'a',nextDocument,drawingSvg);
    if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
    setShapeA(shape);setShapeB(null);setActive('a');
  }
  async function createBaseFlange() {
    const spec=currentSheetMetalSpec();
    const shape=await createOcctSheetMetalBaseFlange(spec);
    try{await persistGeneratedSheetMetal(shape,'BASE FLANGE',spec);}
    catch(error){await releaseOcctShape(shape).catch(()=>undefined);throw error;}
    setMessage('OpenCascade sheet-metal base flange created as a valid B-rep. Bend allowance: '+calculateSheetMetalBendAllowance(spec.thicknessM,spec.insideRadiusM,90,spec.kFactor).toFixed(5)+' m.');
  }
  async function createEdgeFlange() {
    const source=activeShape();if(!source)throw new Error('Load or create a plate before adding an edge flange.');
    const spec=currentSheetMetalSpec(),shape=await createOcctSheetMetalEdgeFlange(source,spec);
    try{await persistGeneratedSheetMetal(shape,'EDGE FLANGE',spec);}
    catch(error){await releaseOcctShape(shape).catch(()=>undefined);throw error;}
    setMessage('OpenCascade edge flange and quarter-radius bend created and saved as a B-rep feature.');
  }
  async function unfoldSheetMetal() {
    const spec=currentSheetMetalSpec(),shape=await createOcctSheetMetalFlatPattern(spec);
    try{
      const drawing=await renderOcctTechnicalDrawing(shape);
      await persistGeneratedSheetMetal(shape,'FLAT PATTERN',spec,drawing);
      const allowance=calculateSheetMetalBendAllowance(spec.thicknessM,spec.insideRadiusM,90,spec.kFactor);
      setMessage('Flat pattern generated from the sheet-metal bend allowance. BA '+allowance.toFixed(5)+' m; flat length '+(spec.lengthM-(spec.insideRadiusM+spec.thicknessM)+spec.flangeHeightM+allowance).toFixed(5)+' m.');
    }catch(error){await releaseOcctShape(shape).catch(()=>undefined);throw error;}
  }
  async function convertMeshToBrep() {
    const source=activeShape();if(!source)throw new Error('Import or create a model before converting its mesh.');
    const bytes=await exportOcctStl(source),converted=await importOcctStl(bytes);
    try{
      const inspected=await showShape(converted);
      if(!inspected.valid||inspected.solidCount<1)throw new Error('STL mesh conversion did not produce a valid OCCT solid.');
      const feature=makeFeature('import-step',{stepData:await exportOcctStep(converted),convertedFromMesh:true});
      const nextDocument=appendOcctFeature(parametricDocument,feature);
      featureModelIdsRef.current={a:feature.id,b:null};setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);
      await persistModels(converted,null,'a',nextDocument,technicalDrawingSvg);
      if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
      setShapeA(converted);setShapeB(null);setActive('a');
      setMessage('Mesh tessellation converted through STL into a validated faceted OpenCascade B-rep solid.');
    }catch(error){await releaseOcctShape(converted).catch(()=>undefined);throw error;}
  }

  async function setAssemblyExploded(explode:boolean) {
    if(!parametricDocument.assembly.length)throw new Error('Insert at least one component into the OCCT assembly first.');
    if(explode&&parametricDocument.assembly.length<2)throw new Error('Exploded view requires at least two assembly components.');
    const original=explode
      ? Object.fromEntries(parametricDocument.assembly.map(component=>[component.id,{...component.transform}]))
      : (parametricDocument.assemblyRestTransforms??Object.fromEntries(parametricDocument.assembly.map(component=>[component.id,{...component.transform}])));
    const base=explode?parametricDocument.assembly:parametricDocument.assembly.map(component=>({...component,transform:original[component.id]??component.transform}));
    const world=resolveOcctAssemblyTransforms({...parametricDocument,assembly:base});
    const roots=base.filter(component=>!component.parentId);
    const center=roots.reduce((acc,component)=>{const t=world.get(component.id)??component.transform;acc.x+=t.tx;acc.y+=t.ty;acc.z+=t.tz;return acc;},{x:0,y:0,z:0});
    if(roots.length){center.x/=roots.length;center.y/=roots.length;center.z/=roots.length;}
    const moved=base.map((component,index)=>{
      if(!explode||component.parentId)return component;
      const t=world.get(component.id)??component.transform;
      let dx=t.tx-center.x,dy=t.ty-center.y,dz=t.tz-center.z;
      let magnitude=Math.hypot(dx,dy,dz);
      if(magnitude<1e-8){dx=index%3===0?1:0;dy=index%3===1?1:0;dz=index%3===2?1:0;magnitude=1;}
      const distance=explode?0.5:0;
      return {...component,transform:{...component.transform,tx:component.transform.tx+dx/magnitude*distance,ty:component.transform.ty+dy/magnitude*distance,tz:component.transform.tz+dz/magnitude*distance}};
    });
    let nextDocument:OcctParametricDocument={...parametricDocument,revision:parametricDocument.revision+1,assembly:moved,assemblyExploded:explode,assemblyRestTransforms:explode?original:undefined};
    const resolved=resolveOcctAssemblyTransforms(nextDocument);
    const placedComponents:typeof moved=[];
    for(const component of moved){
      const transform=resolved.get(component.id);
      if(!transform)throw new Error('Assembly transform could not be resolved for '+component.name+'.');
      const rotation=makeFeature('rotate',{rxRad:transform.rx,ryRad:transform.ry,rzRad:transform.rz},[component.featureId]);
      nextDocument=appendOcctFeature(nextDocument,rotation);
      const translation=makeFeature('translate',{txM:transform.tx,tyM:transform.ty,tzM:transform.tz},[rotation.id]);
      nextDocument=appendOcctFeature(nextDocument,translation);
      placedComponents.push({...component,instanceFeatureId:translation.id});
    }
    nextDocument={...nextDocument,revision:nextDocument.revision+1,assembly:placedComponents};
    const compound=makeFeature('compound',{},placedComponents.map(component=>component.instanceFeatureId!));
    nextDocument=appendOcctFeature(nextDocument,compound);
    const rebuilt=await rebuildOcctFeatureGraph(nextDocument),assemblyShape=rebuilt.get(compound.id);
    if(!assemblyShape){await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));throw new Error('OpenCascade did not rebuild the exploded assembly compound.');}
    let drawing=technicalDrawingSvg;
    try{
      const checked=await showShape(assemblyShape);
      if(!checked.valid||checked.solidCount<1)throw new Error('Exploded assembly failed OCCT solid validation.');
      if(drawing)drawing=await renderOcctTechnicalDrawing(assemblyShape,{width:340,height:250,padding:18,deflectionMm:0.8});
    }catch(error){await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));throw error;}
    await Promise.all([...rebuilt.values()].filter(shape=>shape!==assemblyShape).map(shape=>releaseOcctShape(shape)));
    if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
    featureModelIdsRef.current={a:compound.id,b:null};setShapeA(assemblyShape);setShapeB(null);setActive('a');
    setParametricDocument(nextDocument);setSelectedFeatureId(compound.id);
    await persistModels(assemblyShape,null,'a',nextDocument,drawing);
    setMessage(explode?'OCCT exploded assembly view generated with persistent component transforms.':'OCCT assembly components returned to their saved, un-exploded positions.');
  }
  function exportAssemblyMotionStudy() {
    if(!parametricDocument.assembly.length)throw new Error('Insert assembly components before generating a motion study.');
    const components=parametricDocument.assembly,transforms=resolveOcctAssemblyTransforms(parametricDocument);
    const movable=components.filter(component=>!component.fixed);
    if(!movable.length)throw new Error('Motion Study requires at least one non-fixed component; fixed mates remain stationary.');
    const roots=components.filter(component=>!component.parentId);
    const center=roots.reduce((acc,component)=>{const t=transforms.get(component.id)??component.transform;acc.x+=t.tx;acc.y+=t.ty;acc.z+=t.tz;return acc;},{x:0,y:0,z:0});
    if(roots.length){center.x/=roots.length;center.y/=roots.length;center.z/=roots.length;}
    const rows=[['time_s','component_id','component_name','x_m','y_m','z_m','rx_rad','ry_rad','rz_rad']];
    for(let frame=0;frame<=20;frame++){
      const time=frame*0.25,progress=time<=2.5?time/2.5:(5-time)/2.5,eased=Math.max(0,Math.min(1,progress));
      for(const component of components){
        const t=transforms.get(component.id)??component.transform;
        let dx=t.tx-center.x,dy=t.ty-center.y,dz=t.tz-center.z,length=Math.hypot(dx,dy,dz);
        if(length<1e-8){dx=component.id.charCodeAt(component.id.length-1)%3===0?1:0;dy=component.id.charCodeAt(component.id.length-1)%3===1?1:0;dz=component.id.charCodeAt(component.id.length-1)%3===2?1:0;length=1;}
        const distance=component.fixed?0:eased*0.5;
        rows.push([time.toFixed(2),component.id,component.name,(t.tx+dx/length*distance).toFixed(6),(t.ty+dy/length*distance).toFixed(6),(t.tz+dz/length*distance).toFixed(6),t.rx.toFixed(6),t.ry.toFixed(6),t.rz.toFixed(6)]);
      }
    }
    const csv=rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join(String.fromCharCode(10));
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='rayanaqua-occt-assembly-motion-study.csv';anchor.click();URL.revokeObjectURL(url);
    setMessage('Exported a 5-second OCCT assembly motion-study trajectory with 21 sampled frames and fixed components held stationary.');
  }

  async function executeCommand(name:string) {
    name=resolveOcct3DCommand(name)??name;
    if(name==='zoom-extents'){zoomModelExtents();return;}
    if(name==='smooth-mesh'){const source=activeShape();if(!source)throw new Error('Load a model before smoothing its tessellation.');await showShape(source,0.001,0.035);setMessage('OCCT mesh tessellation smoothed with a finer angular deflection.');return;}
    if(name==='refine-mesh'){const source=activeShape();if(!source)throw new Error('Load a model before refining its mesh.');await showShape(source,0.0005,0.02);setMessage('OCCT mesh refined at 0.5 mm project deflection and 0.02 rad angular deflection.');return;}
    if(name==='crease'){setMeshCrease(value=>!value);setMessage('Mesh crease display toggled; the B-rep geometry is unchanged.');return;}
    if(name==='convert-mesh'){await convertMeshToBrep();return;}
    if(name==='explode-view'){await setAssemblyExploded(!parametricDocument.assemblyExploded);return;}
    if(name==='motion-study'){exportAssemblyMotionStudy();return;}
    if(name==='base-flange'){await createBaseFlange();return;}
    if(name==='edge-flange'||name==='sheet-metal-bend'){await createEdgeFlange();return;}
    if(name==='unfold'||name==='flat-pattern'){await unfoldSheetMetal();return;}
    if(['view-top','view-bottom','view-front','view-back','view-left','view-right','view-isometric'].includes(name)){setStandardView(name.slice(5) as 'top'|'bottom'|'front'|'back'|'left'|'right'|'isometric');return;}
    if(name==='export-step') { await downloadStep(); return; }
    if(name==='import-step') { stepFileRef.current?.click(); setMessage('Select a STEP file to import and validate as an OpenCascade B-rep solid.'); return; }
    if(name==='export-stl') { await downloadStl(); return; }
    if(name==='import-stl') { stlFileRef.current?.click(); setMessage('Select an STL mesh to import, validate and store in the OCCT feature history. STL units are interpreted as millimetres.'); return; }
    if(name==='fuse'||name==='cut'||name==='common') { await booleanOperation(name); return; }
    if(name==='extrude') { await appendDerivedFeature('extrude',{faceIndicesCsv,vectorXM:0,vectorYM:0,vectorZM:extrusionDistance}); return; }
    if(name==='revolve') { await appendDerivedFeature('revolve',{faceIndicesCsv,pointXM:0,pointYM:0,pointZM:0,axisXM:0,axisYM:0,axisZM:1,angleRad:revolutionAngleDeg*Math.PI/180}); return; }
    if(name==='translate') { await appendDerivedFeature('translate',{txM:transformDistance,tyM:0,tzM:0}); return; }
    if(name==='rotate') { await appendDerivedFeature('rotate',{rxRad:0,ryRad:0,rzRad:transformAngleDeg*Math.PI/180}); return; }
    if(name==='scale') { await appendDerivedFeature('scale',{factor:scaleFactor,centerXM:0,centerYM:0,centerZM:0}); return; }
    if(name==='mirror') { await appendDerivedFeature('mirror',{pointXM:0,pointYM:0,pointZM:0,normalXM:1,normalYM:0,normalZM:0}); return; }
    if(name==='section') { await appendDerivedFeature('section',{planePointXM:0,planePointYM:0,planePointZM:0,normalXM:0,normalYM:0,normalZM:1}); return; }
    if(name==='interfere') { await checkInterference(); return; }
    if(name==='repair') { await repairActiveShape(); return; }
    if(name==='flatshot') { await generateTechnicalDrawing(); return; }
    if(name==='fillet') { await appendDerivedFeature('fillet',{edgeIndicesCsv,radiusM:filletRadiusM}); return; }
    if(name==='chamfer') { await appendDerivedFeature('chamfer',{edgeIndicesCsv,distanceM:chamferDistanceM}); return; }
    if(name==='shell') { await appendDerivedFeature('shell',{faceIndicesCsv,thicknessM:shellThicknessM}); return; }
    if(name==='offset') { await appendDerivedFeature('offset',{distanceM:offsetDistanceM}); return; }
    if(name==='thicken') { await appendDerivedFeature('thicken',{thicknessM:thickenThicknessM}); return; }
    if(name==='draft') { await appendDerivedFeature('draft',{faceIndicesCsv,angleRad:draftAngleDeg*Math.PI/180,directionX:0,directionY:0,directionZ:1}); return; }
    if(name==='linear-pattern') { await appendDerivedFeature('linear-pattern',{directionX:1,directionY:0,directionZ:0,spacingM:patternSpacingM,count:patternCount}); return; }
    if(name==='circular-pattern') { await appendDerivedFeature('circular-pattern',{centerXM:0,centerYM:0,centerZM:0,axisX:0,axisY:0,axisZ:1,angleRad:patternAngleDeg*Math.PI/180,count:patternCount}); return; }
    if(name==='loft'||name==='sweep'||name==='sew') { await appendTwoInputFeature(name,{}); return; }
    if(name==='planar-surface'||name==='convert-solid'||name==='align'||name==='copy') { await appendDerivedFeature(name,{}); return; }
    if(name==='patch') { await appendDerivedFeature('patch',{edgeIndicesCsv}); return; }
    if(name==='helix') { await appendRootFeature('helix',{pitchM:helixPitchM,heightM:helixHeightM,radiusM:helixRadiusM,leftHanded:threadLeftHanded}); return; }
    if(name==='thread') { await appendDerivedFeature('thread',{pitchM:helixPitchM,depthM:threadDepthM,leftHanded:threadLeftHanded}); return; }
    if(name==='mate') { await addSelectedFeatureToAssembly(true); return; }
    if(name==='hole') { await appendDerivedFeature('hole',{diameterM:holeDiameterM,depthM:0}); return; }
    if(name==='copy-faces') { await appendDerivedFeature('copy-faces',{faceIndicesCsv}); return; }
    if(name==='defeature') { await appendDerivedFeature('defeature',{faceIndicesCsv}); return; }
    if(name==='reverse'||name==='simplify'||name==='heal'||name==='remove-degenerate-edges') { await appendDerivedFeature(name,{}); return; }
    if(name==='variable-fillet') { await appendDerivedFeature('variable-fillet',{edgeIndicesCsv,startRadiusM:variableFilletStartM,endRadiusM:variableFilletEndM}); return; }
    if(name==='chamfer-angle') { await appendDerivedFeature('chamfer-angle',{edgeIndicesCsv,distanceM:chamferDistanceM,angleDeg:chamferAngleDeg}); return; }
    if(name==='insert-component') { await addSelectedFeatureToAssembly(); return; }
    if(name==='bom') { exportAssemblyBom(); return; }
    await makePrimitive(name);
  }
  async function appendRootFeature(operation:'helix',parameters:Record<string,number|string|boolean>) {
    const feature=makeFeature(operation,parameters),nextDocument=appendOcctFeature(parametricDocument,feature),rebuilt=await rebuildOcctFeatureGraph(nextDocument),shape=rebuilt.get(feature.id);
    if(!shape){await Promise.all([...rebuilt.values()].map(item=>releaseOcctShape(item)));throw new Error('OCCT did not create the '+operation+' feature.');}
    const previousModelIds={...featureModelIdsRef.current};
    featureModelIdsRef.current={a:feature.id,b:null};
    try{
      const inspected=await showShape(shape);
      if(!inspected.valid)throw new Error('OCCT rejected the '+operation+' feature.');
      await persistModels(shape,null,'a',nextDocument);
    }catch(error){featureModelIdsRef.current=previousModelIds;await Promise.all([...rebuilt.values()].map(item=>releaseOcctShape(item)));throw error;}
    await Promise.all([...rebuilt.values()].filter(item=>item!==shape).map(item=>releaseOcctShape(item)));
    if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
    setShapeA(shape);setShapeB(null);setActive('a');setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft(Object.fromEntries(Object.entries(parameters).filter(([,value])=>typeof value==='number')) as Record<string,number>);
    setMessage('OpenCascade helix wire created and saved as a persistent parametric feature.');
  }

  async function appendDerivedFeature(operation:'extrude'|'revolve'|'translate'|'rotate'|'scale'|'mirror'|'section'|'fillet'|'chamfer'|'shell'|'offset'|'thicken'|'draft'|'linear-pattern'|'circular-pattern'|'planar-surface'|'convert-solid'|'align'|'copy'|'hole'|'defeature'|'reverse'|'simplify'|'heal'|'remove-degenerate-edges'|'variable-fillet'|'chamfer-angle'|'copy-faces'|'patch'|'thread',parameters:Record<string,number|string|boolean>) {
    const source=activeShape();
    if(!source)throw new Error('Create or import a valid OCCT solid before running '+operation.toUpperCase()+'.');
    const modelIds={...featureModelIdsRef.current};
    let nextDocument=parametricDocument;
    let sourceId=modelIds[active];
    if(!sourceId||!nextDocument.features.some(feature=>feature.id===sourceId)){
      const imported=makeFeature('import-step',{stepData:await exportOcctStep(source)});
      nextDocument=appendOcctFeature(nextDocument,imported);
      sourceId=imported.id;
      modelIds[active]=sourceId;
    }
    const feature=makeFeature(operation,parameters,[sourceId]);
    nextDocument=appendOcctFeature(nextDocument,feature);
    modelIds[active]=feature.id;
    featureModelIdsRef.current=modelIds;
    setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
    await applyFeatureEdits(nextDocument);
    setMessage('OpenCascade '+operation.toUpperCase()+' completed as a persistent parametric feature.');
  }

  async function appendTwoInputFeature(operation:'loft'|'sweep'|'sew',parameters:Record<string,number|string|boolean>) {
    if(!shapeA||!shapeB)throw new Error(operation.toUpperCase()+' requires two loaded OCCT profiles: A and B.');
    const modelIds={...featureModelIdsRef.current};
    let nextDocument=parametricDocument;
    if(!modelIds.a||!nextDocument.features.some(feature=>feature.id===modelIds.a)){
      const imported=makeFeature('import-step',{stepData:await exportOcctStep(shapeA)});
      nextDocument=appendOcctFeature(nextDocument,imported);modelIds.a=imported.id;
    }
    if(!modelIds.b||!nextDocument.features.some(feature=>feature.id===modelIds.b)){
      const imported=makeFeature('import-step',{stepData:await exportOcctStep(shapeB)});
      nextDocument=appendOcctFeature(nextDocument,imported);modelIds.b=imported.id;
    }
    const feature=makeFeature(operation,parameters,[modelIds.a,modelIds.b]);
    nextDocument=appendOcctFeature(nextDocument,feature);
    featureModelIdsRef.current={a:feature.id,b:null};
    setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
    await applyFeatureEdits(nextDocument);
    setMessage('OpenCascade '+operation.toUpperCase()+' completed and saved as a two-input parametric feature.');
  }

  async function checkInterference() {
    if(!shapeA||!shapeB)throw new Error('Interference Check requires two loaded OCCT solids.');
    const common=await combineOcctShapes('common',shapeA,shapeB);
    try{
      const info=await inspectOcctShape(common);
      if(!info.valid)throw new Error('OCCT could not validate the common-volume result.');
      setMessage(info.volumeM3>1e-12?'Interference detected: common volume '+info.volumeM3.toFixed(6)+' m³.':'No solid-volume interference detected between the two operands.');
    }finally{await releaseOcctShape(common);}
  }
  async function repairActiveShape() {
    const source=activeShape();if(!source)throw new Error('Load a solid before running OCCT shape repair.');
    const repaired=await repairOcctShape(source);
    try{
      const info=await showShape(repaired);
      if(!info.valid)throw new Error('OpenCascade repair did not produce a valid B-rep; original model retained.');
      const feature=makeFeature('import-step',{stepData:await exportOcctStep(repaired)});
      const nextDocument=appendOcctFeature(parametricDocument,feature);
      featureModelIdsRef.current={...featureModelIdsRef.current,[active]:feature.id};
      setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
      await persistModels(active==='a'?repaired:shapeA,active==='b'?repaired:shapeB,active,nextDocument);
    }catch(error){
      await releaseOcctShape(repaired);
      const previous=activeShape();if(previous)await showShape(previous);
      throw error;
    }
    if(active==='a'){if(shapeA&&shapeA!==repaired)await releaseOcctShape(shapeA);setShapeA(repaired);}
    else{if(shapeB&&shapeB!==repaired)await releaseOcctShape(shapeB);setShapeB(repaired);}
    setMessage('OpenCascade shape repair completed and the repaired B-rep was saved to the feature history.');
  }

  async function makeCylinder() {
    const shape=await createOcctCylinder(0.65,2.5);
    try{
      const inspected=await showShape(shape);
      if(!inspected.valid)throw new Error('OpenCascade rejected the new cylinder; the previous operands were preserved.');
      const feature=makeFeature('cylinder',{radiusM:0.65,heightM:2.5});
      const nextDocument=appendOcctFeature(parametricDocument,feature);
      featureModelIdsRef.current={...featureModelIdsRef.current,b:feature.id};
      setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({radiusM:0.65,heightM:2.5});
      await persistModels(shapeA,shape,'b',nextDocument);
    }catch(error){await releaseOcctShape(shape);const previous=active==='a'?(shapeA??shapeB):(shapeB??shapeA);if(previous)await showShape(previous);else{setInfo(null);setMesh(null);}throw error;}
    if(shapeB)await releaseOcctShape(shapeB);
    setShapeB(shape);setActive('b');
  }
  async function booleanOperation(operation:'fuse'|'cut'|'common') {
    if(!shapeA||!shapeB)throw new Error('Create or import both operand solids before running a boolean operation.');
    const result=await combineOcctShapes(operation,shapeA,shapeB);
    try{
      const inspected=await showShape(result);
      if(!inspected.valid)throw new Error('OpenCascade boolean result failed validity checks; original operands were preserved.');
      let nextDocument=parametricDocument,modelIds={...featureModelIdsRef.current};
      if(!modelIds.a){const source=makeFeature('import-step',{stepData:await exportOcctStep(shapeA)});nextDocument=appendOcctFeature(nextDocument,source);modelIds.a=source.id;}
      if(!modelIds.b){const source=makeFeature('import-step',{stepData:await exportOcctStep(shapeB)});nextDocument=appendOcctFeature(nextDocument,source);modelIds.b=source.id;}
      const feature=makeFeature(operation,{},[modelIds.a,modelIds.b]);
      nextDocument=appendOcctFeature(nextDocument,feature);
      featureModelIdsRef.current={a:feature.id,b:null};
      setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
      await persistModels(result,null,'a',nextDocument);
      setMessage('OpenCascade '+operation+' completed. Valid OpenCascade '+inspected.type+' · '+inspected.solidCount+' solid(s) · '+inspected.faceCount+' face(s).');
    }catch(error){await releaseOcctShape(result);await showShape(active==='a'?shapeA:shapeB);throw error;}
    await releaseOcctShape(shapeA);await releaseOcctShape(shapeB);
    setShapeA(result);setShapeB(null);setActive('a');
  }
  async function importFile(file?:File) {
    if(!file)return;
    await run(async()=>{
      const shape=await importOcctStep(await file.arrayBuffer());
      try{
        const inspected=await showShape(shape);
        if(!inspected.valid)throw new Error('Imported STEP model failed B-rep validity checks and was not saved.');
        const sourceStep=await exportOcctStep(shape),feature=makeFeature('import-step',{stepData:sourceStep});
        const nextDocument=appendOcctFeature(parametricDocument,feature);
        featureModelIdsRef.current={a:feature.id,b:null};
        setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
        await persistModels(shape,null,'a',nextDocument);
      }catch(error){
        await releaseOcctShape(shape);
        const previous=active==='a'?(shapeA??shapeB):(shapeB??shapeA);
        if(previous)await showShape(previous);else{setInfo(null);setMesh(null);}
        throw error;
      }
      if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
      setShapeA(shape);setShapeB(null);setActive('a');
      setMessage('STEP model imported, checked and saved into the drawing state. Save the drawing to persist it to this project.');
    });
  }
  function encodeStlFeature(bytes:Uint8Array):string {
    let binary='';
    const chunkSize=0x8000;
    for(let offset=0;offset<bytes.length;offset+=chunkSize)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(bytes.length,offset+chunkSize)));
    return btoa(binary);
  }
  async function importStlFile(file?:File) {
    if(!file)return;
    await run(async()=>{
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(!bytes.length)throw new Error('The selected STL file is empty.');
      const shape=await importOcctStl(bytes);
      try{
        const inspected=await showShape(shape);
        if(!inspected.valid)throw new Error('Imported STL mesh failed OpenCascade B-rep validity checks and was not saved.');
        const feature=makeFeature('import-stl',{stlData:encodeStlFeature(bytes)});
        const nextDocument=appendOcctFeature(parametricDocument,feature);
        featureModelIdsRef.current={a:feature.id,b:null};
        setParametricDocument(nextDocument);setSelectedFeatureId(feature.id);setFeatureEditDraft({});
        await persistModels(shape,null,'a',nextDocument);
      }catch(error){
        await releaseOcctShape(shape);
        const previous=active==='a'?(shapeA??shapeB):(shapeB??shapeA);
        if(previous)await showShape(previous);else{setInfo(null);setMesh(null);}
        throw error;
      }
      if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
      setShapeA(shape);setShapeB(null);setActive('a');
      setMessage('STL imported, validated by OpenCascade and saved in the parametric feature history. STL input units were interpreted as millimetres.');
    });
  }
  async function downloadStl() {
    const shape=activeShape();if(!shape)throw new Error('Create or import a solid before exporting STL.');
    await run(async()=>{
      const stl=await exportOcctStl(shape,0.001);
      const url=URL.createObjectURL(new Blob([stl],{type:'model/stl'}));
      const anchor=document.createElement('a');anchor.href=url;anchor.download='rayanaqua-solid-model.stl';anchor.click();URL.revokeObjectURL(url);
      setMessage('OpenCascade exported an ASCII STL mesh in millimetres.');
    });
  }

  function exportAssemblyBom() {
    if(!parametricDocument.assembly.length)throw new Error('The OCCT assembly has no components; add components before exporting its BOM.');
    const rows=[['Item','Component ID','Component','Feature','Quantity','X (m)','Y (m)','Z (m)','Visible','Fixed']];
    parametricDocument.assembly.forEach((component,index)=>{
      const feature=parametricDocument.features.find(item=>item.id===component.featureId);
      rows.push([String(index+1),component.id,component.name,feature?.name??component.featureId,'1',String(component.transform.tx),String(component.transform.ty),String(component.transform.tz),String(component.visible),String(component.fixed)]);
    });
    const csv=rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='rayanaqua-occt-assembly-bom.csv';anchor.click();URL.revokeObjectURL(url);
    setMessage('Exported the OCCT assembly bill of materials with '+parametricDocument.assembly.length+' component row(s).');
  }

  async function addSelectedFeatureToAssembly(mate=false) {
    if(!selectedFeatureId||!parametricDocument.features.some(feature=>feature.id===selectedFeatureId))throw new Error('Select an existing feature to add to the assembly.');
    const sourceFeature=parametricDocument.features.find(feature=>feature.id===selectedFeatureId)!;
    const index=parametricDocument.assembly.length;
    if(assemblyParentId&&!parametricDocument.assembly.some(item=>item.id===assemblyParentId))throw new Error('Selected assembly parent no longer exists.');
    if(mate&&!assemblyParentId)throw new Error('Choose an existing assembly parent before creating a fixed mate.');
    const transform={tx:mate?0:assemblyParentId?2:index*2,ty:0,tz:0,rx:0,ry:0,rz:0};
    const componentDraft={id:'OCCT-ASSEMBLY-'+Date.now(),name:sourceFeature.name+' instance '+(index+1),featureId:selectedFeatureId,parentId:assemblyParentId||undefined,transform,visible:true,fixed:mate};
    let nextDocument=addOcctAssemblyComponent(parametricDocument,componentDraft);
    const worldTransform=resolveOcctAssemblyTransforms(nextDocument).get(componentDraft.id)!;
    // Do not send an identity placement through OCCT's general transform builder:
    // the root assembly component is already at the origin, so its source B-rep is
    // the authoritative instance. Keeping that handle avoids changing a single
    // solid into a transformed wrapper before assembly solid-count inspection.
    const identityPlacement=[worldTransform.tx,worldTransform.ty,worldTransform.tz,worldTransform.rx,worldTransform.ry,worldTransform.rz].every(value=>Math.abs(value)<1e-12);
    let instanceFeatureId=selectedFeatureId;
    if(!identityPlacement){
      const rotate=makeFeature('rotate',{rxRad:worldTransform.rx,ryRad:worldTransform.ry,rzRad:worldTransform.rz},[selectedFeatureId]);
      nextDocument=appendOcctFeature(nextDocument,rotate);
      const translate=makeFeature('translate',{txM:worldTransform.tx,tyM:worldTransform.ty,tzM:worldTransform.tz},[rotate.id]);
      nextDocument=appendOcctFeature(nextDocument,translate);
      instanceFeatureId=translate.id;
    }
    const component={...componentDraft,instanceFeatureId};
    nextDocument={...nextDocument,revision:nextDocument.revision+1,assembly:nextDocument.assembly.map(item=>item.id===component.id?component:item)};
    // A one-component assembly is already a valid solid. Keep it as a solid
    // rather than wrapping it in a one-child COMPOUND (whose direct-solid
    // count is reported as zero by some OCCT builds). Once a second component
    // is added, materialize the actual compound from all placed instances.
    const assemblyOutput=nextDocument.assembly.length===1
      ? nextDocument.features.find(feature=>feature.id===instanceFeatureId)!
      : makeFeature('compound',{},nextDocument.assembly.map(item=>item.instanceFeatureId||item.featureId));
    if(assemblyOutput.operation==='compound')nextDocument=appendOcctFeature(nextDocument,assemblyOutput);
    const rebuilt=await rebuildOcctFeatureGraph(nextDocument),assemblyShape=rebuilt.get(assemblyOutput.id);
    if(!assemblyShape){await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));throw new Error('OCCT did not create the assembly output.');}
    let updatedDrawingSvg=technicalDrawingSvg;
    let assemblyInfo:KernelShapeInfo;
    try{
      assemblyInfo=await showShape(assemblyShape);
      if(!assemblyInfo.valid)throw new Error('The assembly compound failed OCCT B-rep validity checks.');
      if(technicalDrawingSvg)updatedDrawingSvg=await renderOcctTechnicalDrawing(assemblyShape,{width:340,height:250,padding:18,deflectionMm:0.8});
    }catch(error){
      await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));
      throw error;
    }
    await Promise.all([...rebuilt.values()].filter(shape=>shape!==assemblyShape).map(shape=>releaseOcctShape(shape)));
    if(shapeA)await releaseOcctShape(shapeA);if(shapeB)await releaseOcctShape(shapeB);
    setShapeA(assemblyShape);setShapeB(null);setActive('a');
    setParametricDocument(nextDocument);setSelectedFeatureId(assemblyOutput.id);setFeatureEditDraft({});
    featureModelIdsRef.current={a:assemblyOutput.id,b:null};
    await persistModels(assemblyShape,null,'a',nextDocument,updatedDrawingSvg);
    setMessage((mate?'Created a fixed OCCT assembly mate for ':'Added ')+component.name+(mate?' to ':' to the')+' OCCT assembly. Component identity and placement are stored in the project feature document. Valid OpenCascade '+assemblyInfo.type+' · '+assemblyInfo.solidCount+' solid(s) · '+assemblyInfo.faceCount+' face(s).'+(updatedDrawingSvg?' The associative four-view drawing was regenerated.':''));
  }
  async function applyFeatureEdits(documentOverride?:OcctParametricDocument) {
    const targetFeatureId=documentOverride?.activeFeatureId??selectedFeatureId??activeFeature?.id;
    if(!documentOverride&&!targetFeatureId)throw new Error('Select a feature from the model history first.');
    const nextDocument=documentOverride??solveOcctParameterConstraints(updateOcctFeature(parametricDocument,targetFeatureId!,{parameters:featureEditDraft}));
    const rebuilt=await rebuildOcctFeatureGraph(nextDocument);
    const nextA=featureModelIdsRef.current.a?rebuilt.get(featureModelIdsRef.current.a)??null:null;
    const nextB=featureModelIdsRef.current.b?rebuilt.get(featureModelIdsRef.current.b)??null:null;
    if(!nextA&&!nextB){await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));throw new Error('The edited feature graph did not produce a saved model operand.');}
    const nextActive: 'a'|'b'=active==='a'?(nextA?'a':'b'):(nextB?'b':'a');
    const selected=nextActive==='a'?(nextA??nextB):(nextB??nextA);
    let updatedDrawingSvg=technicalDrawingSvg;
    try{
      if(selected){
        await showShape(selected);
        if(technicalDrawingSvg)updatedDrawingSvg=await renderOcctTechnicalDrawing(selected,{width:340,height:250,padding:18,deflectionMm:0.8});
      }
    }catch(error){
      await Promise.all([...rebuilt.values()].map(shape=>releaseOcctShape(shape)));
      throw error;
    }
    const retained=new Set([nextA,nextB].filter((shape):shape is ShapeHandle=>!!shape));
    await Promise.all([...rebuilt.values()].filter(shape=>!retained.has(shape)).map(shape=>releaseOcctShape(shape)));
    if(shapeA&&shapeA!==nextA&&shapeA!==nextB)await releaseOcctShape(shapeA);
    if(shapeB&&shapeB!==nextA&&shapeB!==nextB)await releaseOcctShape(shapeB);
    setShapeA(nextA);setShapeB(nextB);setActive(nextActive);
    setParametricDocument(nextDocument);
    // Keep the user's chosen source feature active after replaying downstream
    // geometry. The model output can be a translated/compound feature, but
    // subsequent assembly insertion must still use the selected source node.
    setSelectedFeatureId(targetFeatureId??nextDocument.activeFeatureId);
    await persistModels(nextA,nextB,nextActive,nextDocument,updatedDrawingSvg);
    setMessage('Parametric feature rebuilt successfully. Downstream operations were replayed from the edited feature history.'+(updatedDrawingSvg?' The associative four-view drawing was regenerated.':''));
  }
  async function addDrivingDimensionConstraint() {
    const targetFeatureId=selectedFeatureId??activeFeature?.id;
    if(!targetFeatureId||!constraintParameter)throw new Error('Select a feature and numeric parameter before adding a driving dimension.');
    const constraint={id:'OCCT-CONSTRAINT-'+Date.now(),kind:'distance' as const,references:[targetFeatureId],parameter:constraintParameter,value:constraintValue,driving:true};
    const nextDocument=addOcctModelConstraint(parametricDocument,constraint);
    await applyFeatureEdits(nextDocument);
    setFeatureEditDraft(current=>({...current,[constraintParameter]:constraintValue}));
    setMessage('Driving '+constraintParameter+' dimension solved and the dependent OCCT feature graph rebuilt.');
  }
  async function generateTechnicalDrawing() {
    const shape=activeShape();if(!shape)throw new Error('Create or import a solid before generating a technical drawing.');
    const svg=await renderOcctTechnicalDrawing(shape,{width:340,height:250,padding:18,deflectionMm:0.8});
    setTechnicalDrawingSvg(svg);
    const [stepA,stepB]=await Promise.all([shapeA?exportOcctStep(shapeA):Promise.resolve(null),shapeB?exportOcctStep(shapeB):Promise.resolve(null)]);
    const next={a:stepA,b:stepB,active,technicalDrawingSvg:svg,parametricDocument,featureModelIds:{...featureModelIdsRef.current}} as const;
    lastRestoredRef.current=(stepA??'')+'\u0000'+(stepB??'')+'\u0000'+active;
    onModelsChange?.(next);
    setMessage('Generated Front, Top, Right and Isometric views using OCCT hidden-line projection. The SVG is saved with this 3D model.');
  }
  function downloadTechnicalDrawing() {
    if(!technicalDrawingSvg)return;
    const url=URL.createObjectURL(new Blob([technicalDrawingSvg],{type:'image/svg+xml'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='rayanaqua-technical-drawing.svg';anchor.click();URL.revokeObjectURL(url);
  }
  async function downloadStep() {
    const shape=activeShape();if(!shape){setMessage('Create or import a solid first.');return;}
    await run(async()=>{
      const step=await exportOcctStep(shape),url=URL.createObjectURL(new Blob([step],{type:'application/step'}));
      const anchor=document.createElement('a');anchor.href=url;anchor.download='rayanaqua-solid-model.step';anchor.click();URL.revokeObjectURL(url);
      setMessage('STEP AP214 exported in metres.');
    });
  }

  const handledCommandRef=useRef(0);
  useEffect(()=>{
    if(!commandRequest||commandRequest.token===handledCommandRef.current)return;
    handledCommandRef.current=commandRequest.token;
    void run(()=>executeCommand(commandRequest.name)).then(()=>onCommandHandled?.(commandRequest.token));
  // command token is the request identity; the workbench handles each request once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[commandRequest?.token]);

  useEffect(()=>{setTechnicalDrawingSvg(initialModels?.technicalDrawingSvg??'');},[initialModels?.technicalDrawingSvg]);
  useEffect(()=>{
    if(initialModels?.parametricDocument){
      const document=initialModels.parametricDocument;
      const activeFeature=document.features.find(feature=>feature.id===document.activeFeatureId)??null;
      setParametricDocument(document);
      setSelectedFeatureId(activeFeature?.id??null);
      setFeatureEditDraft(activeFeature?Object.fromEntries(Object.entries(activeFeature.parameters).filter((entry):entry is [string,number]=>typeof entry[1]==='number')):{});
    }
    featureModelIdsRef.current=initialModels?.featureModelIds??{a:null,b:null};
  },[initialModels?.parametricDocument,initialModels?.featureModelIds]);
  useEffect(()=>{
    const host=hostRef.current;if(!host)return;
    const scene=new THREE.Scene();scene.background=new THREE.Color('#f2f6f5');sceneRef.current=scene;
    const camera=new THREE.PerspectiveCamera(42,host.clientWidth/Math.max(host.clientHeight,1),0.01,10000);
    cameraRef.current=camera;
    camera.position.set(4,4,6);
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setSize(host.clientWidth,host.clientHeight);
    host.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff,0x66736f,2));
    const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(4,7,5);scene.add(light);
    scene.add(new THREE.GridHelper(10,20,0x8b9c98,0xd6dfdc));
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(1,1,1);controlsRef.current=controls;
    let frame=0;
    const animate=()=>{frame=requestAnimationFrame(animate);controls.update();renderer.render(scene,camera);};animate();
    const resize=()=>{if(!host.clientWidth||!host.clientHeight)return;camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
    const observer=new ResizeObserver(resize);observer.observe(host);
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();controls.dispose();renderer.dispose();
      for(const rendered of [activeMeshRef.current,waterMeshRef.current]){
        if(rendered){scene.remove(rendered);rendered.geometry.dispose();if(Array.isArray(rendered.material))rendered.material.forEach(material=>material.dispose());else rendered.material.dispose();}
      }
      activeMeshRef.current=null;waterMeshRef.current=null;
      if(renderer.domElement.parentNode===host)host.removeChild(renderer.domElement);
      sceneRef.current=null;cameraRef.current=null;controlsRef.current=null;
    };
  },[]);
  useEffect(()=>{
    const scene=sceneRef.current;if(!scene)return;
    if(activeMeshRef.current){scene.remove(activeMeshRef.current);activeMeshRef.current.geometry.dispose();(activeMeshRef.current.material as THREE.Material).dispose();activeMeshRef.current=null;}
    if(!mesh)return;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(mesh.positions,3));
    geometry.setAttribute('normal',new THREE.BufferAttribute(mesh.normals,3));
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices,1));geometry.computeBoundingSphere();
    const material=new THREE.MeshStandardMaterial({color:'#238b82',metalness:0.12,roughness:0.55,side:THREE.DoubleSide,flatShading:meshCrease});
    const rendered=new THREE.Mesh(geometry,material);scene.add(rendered);activeMeshRef.current=rendered;
  },[mesh,meshCrease]);
  useEffect(()=>{
    let cancelled=false;
    setWaterMesh(null);
    if(!waterCad?.components?.length){setWaterNetworkStatus('No water network loaded into the OCCT 3D viewport.');return;}
    setWaterNetworkStatus('Building the water network as OCCT B-rep geometry…');
    void (async()=>{
      let shape:ShapeHandle|null=null;
      try{
        shape=await createOcctWaterNetworkShape(waterCad);
        if(cancelled)return;
        if(!shape){setWaterNetworkStatus('The saved water network has no 3D geometry to display.');return;}
        const rendered=await tessellateOcctShape(shape,{linearDeflection:0.02,angularDeflection:0.15});
        if(!cancelled){setWaterMesh(rendered);setWaterNetworkStatus('OCCT water network loaded: '+waterCad.components.length+' engineering component(s).');}
      }catch(error){
        if(!cancelled)setWaterNetworkStatus(error instanceof Error?'OCCT water-network B-rep failed: '+error.message:'OCCT water-network B-rep failed.');
      }finally{
        if(shape)await releaseOcctShape(shape).catch(()=>undefined);
      }
    })();
    return ()=>{cancelled=true;};
  },[waterCad]);
  useEffect(()=>{
    const scene=sceneRef.current;if(!scene)return;
    if(waterMeshRef.current){scene.remove(waterMeshRef.current);waterMeshRef.current.geometry.dispose();(waterMeshRef.current.material as THREE.Material).dispose();waterMeshRef.current=null;}
    if(!waterMesh)return;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(waterMesh.positions,3));
    geometry.setAttribute('normal',new THREE.BufferAttribute(waterMesh.normals,3));
    geometry.setIndex(new THREE.BufferAttribute(waterMesh.indices,1));geometry.computeBoundingSphere();
    const material=new THREE.MeshStandardMaterial({color:'#287b9a',metalness:0.08,roughness:0.62,side:THREE.DoubleSide});
    const rendered=new THREE.Mesh(geometry,material);scene.add(rendered);waterMeshRef.current=rendered;
    if(waterMesh.positions.length>=3&&cameraRef.current&&controlsRef.current){
      const positions=waterMesh.positions;
      let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
      for(let index=0;index<positions.length;index+=3){minX=Math.min(minX,positions[index]);maxX=Math.max(maxX,positions[index]);minY=Math.min(minY,positions[index+1]);maxY=Math.max(maxY,positions[index+1]);minZ=Math.min(minZ,positions[index+2]);maxZ=Math.max(maxZ,positions[index+2]);}
      const center=new THREE.Vector3((minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2),extent=Math.max(maxX-minX,maxY-minY,maxZ-minZ,1);
      controlsRef.current.target.copy(center);
      cameraRef.current.position.set(center.x+extent*1.7,center.y+extent*1.5,center.z+extent*1.9);
      cameraRef.current.near=Math.max(0.001,extent/10000);cameraRef.current.far=Math.max(10000,extent*12);cameraRef.current.updateProjectionMatrix();controlsRef.current.update();
    }
  },[waterMesh]);
  useEffect(()=>{
    if(signature===lastRestoredRef.current)return;
    let cancelled=false;
    if(!initialModels?.a&&!initialModels?.b){
      const previousA=shapeA,previousB=shapeB;
      setShapeA(null);setShapeB(null);setMesh(null);setInfo(null);
      lastRestoredRef.current=signature;
      void (async()=>{if(previousA)await releaseOcctShape(previousA);if(previousB)await releaseOcctShape(previousB);})();
      return;
    }
    void run(async()=>{
      let a:ShapeHandle|null=null,b:ShapeHandle|null=null;
      try{
        a=initialModels?.a?await importOcctStep(initialModels.a):null;
        b=initialModels?.b?await importOcctStep(initialModels.b):null;
        if(cancelled){if(a)await releaseOcctShape(a);if(b)await releaseOcctShape(b);return;}
        const previousA=shapeA,previousB=shapeB;
        const nextActive: 'a'|'b' = initialModels?.active==='b'&&b?'b':a?'a':b?'b':'a';
        const selected=nextActive==='b'?(b??a):(a??b);
        if(selected)await showShape(selected);else{setMesh(null);setInfo(null);}
        setShapeA(a);setShapeB(b);setActive(nextActive);
        if(previousA)await releaseOcctShape(previousA);if(previousB)await releaseOcctShape(previousB);
        lastRestoredRef.current=signature;
        setMessage('Saved STEP solids restored into the OpenCascade kernel.');
      }catch(error){if(a)await releaseOcctShape(a);if(b)await releaseOcctShape(b);throw error;}
    });
    return ()=>{cancelled=true;};
  // The signature represents persisted model content; local changes update the ref before notifying the parent.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[signature]);

  return <section className="panel" style={{marginTop:14,padding:14,border:'1px solid #cbd9d5',borderRadius:12}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap'}}>
      <div><strong>OpenCascade solid kernel</strong><div className="muted" style={{fontSize:11}}>B-rep · WebAssembly worker · project metres · STEP AP214 (mm exchange)</div></div>
      <span style={{fontSize:11,padding:'4px 8px',borderRadius:20,background:info?.valid?'#e3f4ec':'#edf2f0',color:info?.valid?'#176b4d':'#53635f'}}>{info?(info.valid?'Shape valid':'Shape invalid'):'Kernel on demand'}</span>
    </div>
    <div data-testid="occt-water-network-status" className="muted" style={{fontSize:11,marginTop:6}}>{waterNetworkStatus}</div>
    <div ref={hostRef} style={{height:300,minHeight:240,width:'100%',overflow:'hidden',borderRadius:8,border:'1px solid #d6e0dc'}}/>
    <div style={{display:'flex',gap:7,flexWrap:'wrap',margin:'12px 0'}}>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(makeBox)}>Create 2 m box</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(makeCylinder)}>Create cylinder</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>makePrimitive('sphere'))}>Create sphere</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>makePrimitive('cone'))}>Create cone</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>makePrimitive('torus'))}>Create torus</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>makePrimitive('ellipsoid'))}>Create ellipsoid</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>booleanOperation('fuse'))}>Fuse</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>booleanOperation('cut'))}>Cut</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>booleanOperation('common'))}>Common</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Extrude distance (m)<input aria-label="Extrude distance" type="number" min="0.000001" step="any" value={extrusionDistance} onChange={event=>setExtrusionDistance(Number(event.target.value))} style={{width:112}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(extrusionDistance)||extrusionDistance<=0} onClick={()=>void run(()=>executeCommand('extrude'))}>Extrude</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Revolve angle (°)<input aria-label="Revolve angle" type="number" min="0.001" max="360" step="any" value={revolutionAngleDeg} onChange={event=>setRevolutionAngleDeg(Number(event.target.value))} style={{width:112}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(revolutionAngleDeg)||revolutionAngleDeg<=0||revolutionAngleDeg>360} onClick={()=>void run(()=>executeCommand('revolve'))}>Revolve</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Transform distance (m)<input aria-label="Transform distance" type="number" step="any" value={transformDistance} onChange={event=>setTransformDistance(Number(event.target.value))} style={{width:112}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(transformDistance)} onClick={()=>void run(()=>executeCommand('translate'))}>3D Move X</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Rotation (°)<input aria-label="3D rotation angle" type="number" step="any" value={transformAngleDeg} onChange={event=>setTransformAngleDeg(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(transformAngleDeg)} onClick={()=>void run(()=>executeCommand('rotate'))}>3D Rotate Z</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Scale factor<input aria-label="3D scale factor" type="number" min="0.000001" step="any" value={scaleFactor} onChange={event=>setScaleFactor(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(scaleFactor)||scaleFactor<=0} onClick={()=>void run(()=>executeCommand('scale'))}>3D Scale</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('mirror'))}>3D Mirror X</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('section'))}>Section at Z=0</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(checkInterference)}>Interference Check</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(repairActiveShape)}>Repair B-rep</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Edge indices<input aria-label="OCCT edge indices" value={edgeIndicesCsv} onChange={event=>setEdgeIndicesCsv(event.target.value)} style={{width:90}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Face indices<input aria-label="OCCT face indices" value={faceIndicesCsv} onChange={event=>setFaceIndicesCsv(event.target.value)} style={{width:90}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Fillet radius (m)<input aria-label="OCCT fillet radius" type="number" min="0.000001" step="any" value={filletRadiusM} onChange={event=>setFilletRadiusM(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(filletRadiusM)||filletRadiusM<=0} onClick={()=>void run(()=>executeCommand('fillet'))}>Fillet edges</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Chamfer (m)<input aria-label="OCCT chamfer distance" type="number" min="0.000001" step="any" value={chamferDistanceM} onChange={event=>setChamferDistanceM(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(chamferDistanceM)||chamferDistanceM<=0} onClick={()=>void run(()=>executeCommand('chamfer'))}>Chamfer edges</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Shell (m)<input aria-label="OCCT shell thickness" type="number" min="0.000001" step="any" value={shellThicknessM} onChange={event=>setShellThicknessM(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(shellThicknessM)||shellThicknessM<=0} onClick={()=>void run(()=>executeCommand('shell'))}>Shell faces</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Offset (m)<input aria-label="OCCT offset distance" type="number" step="any" value={offsetDistanceM} onChange={event=>setOffsetDistanceM(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(offsetDistanceM)||Math.abs(offsetDistanceM)<=1e-9} onClick={()=>void run(()=>executeCommand('offset'))}>Offset solid</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Thicken (m)<input aria-label="OCCT thicken distance" type="number" min="0.000001" step="any" value={thickenThicknessM} onChange={event=>setThickenThicknessM(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(thickenThicknessM)||thickenThicknessM<=0} onClick={()=>void run(()=>executeCommand('thicken'))}>Thicken</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Draft angle (°)<input aria-label="OCCT draft angle" type="number" step="any" value={draftAngleDeg} onChange={event=>setDraftAngleDeg(Number(event.target.value))} style={{width:90}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(draftAngleDeg)||Math.abs(draftAngleDeg)<=0.001||Math.abs(draftAngleDeg)>=89} onClick={()=>void run(()=>executeCommand('draft'))}>Draft faces</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Pattern spacing (m)<input aria-label="OCCT pattern spacing" type="number" min="0.000001" step="any" value={patternSpacingM} onChange={event=>setPatternSpacingM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Pattern count<input aria-label="OCCT pattern count" type="number" min="2" max="1000" step="1" value={patternCount} onChange={event=>setPatternCount(Number(event.target.value))} style={{width:80}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(patternSpacingM)||patternSpacingM<=0||!Number.isInteger(patternCount)||patternCount<2} onClick={()=>void run(()=>executeCommand('linear-pattern'))}>Linear pattern</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Pattern angle (°)<input aria-label="OCCT circular pattern angle" type="number" min="0.001" max="360" step="any" value={patternAngleDeg} onChange={event=>setPatternAngleDeg(Number(event.target.value))} style={{width:90}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(patternAngleDeg)||patternAngleDeg<=0||patternAngleDeg>360||!Number.isInteger(patternCount)||patternCount<2} onClick={()=>void run(()=>executeCommand('circular-pattern'))}>Circular pattern</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>executeCommand('loft'))}>Loft A → B</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>executeCommand('sweep'))}>Sweep A along B</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('planar-surface'))}>Planar Surface</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('patch'))}>Patch Surface</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Helix pitch (m)<input aria-label="OCCT helix pitch" type="number" min="0.000001" step="any" value={helixPitchM} onChange={event=>setHelixPitchM(Number(event.target.value))} style={{width:110}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Helix height (m)<input aria-label="OCCT helix height" type="number" min="0.000001" step="any" value={helixHeightM} onChange={event=>setHelixHeightM(Number(event.target.value))} style={{width:110}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Helix radius (m)<input aria-label="OCCT helix radius" type="number" min="0.000001" step="any" value={helixRadiusM} onChange={event=>setHelixRadiusM(Number(event.target.value))} style={{width:110}}/></label>
      <button className="secondary-button" disabled={busy||helixPitchM<=0||helixHeightM<=helixPitchM||helixRadiusM<=0} onClick={()=>void run(()=>executeCommand('helix'))}>Create Helix</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Thread depth (m)<input aria-label="OCCT thread depth" type="number" min="0.000001" step="any" value={threadDepthM} onChange={event=>setThreadDepthM(Number(event.target.value))} style={{width:110}}/></label>
      <label style={{display:'flex',gap:5,alignItems:'center',fontSize:10}}><input aria-label="Left handed thread" type="checkbox" checked={threadLeftHanded} onChange={event=>setThreadLeftHanded(event.target.checked)}/>Left-handed</label>
      <button className="secondary-button" disabled={busy||!activeShape()||helixPitchM<=0||threadDepthM<=0} onClick={()=>void run(()=>executeCommand('thread'))}>Cut External Thread</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('convert-solid'))}>Convert to Solid</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('align'))}>3D Align to Origin</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('copy'))}>Copy Solid</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('copy-faces'))}>Copy Selected Faces</button>
      <button className="secondary-button" disabled={busy||!shapeA||!shapeB} onClick={()=>void run(()=>executeCommand('sew'))}>Knit / Stitch A + B</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Hole diameter (m)<input aria-label="OCCT hole diameter" type="number" min="0.000001" step="any" value={holeDiameterM} onChange={event=>setHoleDiameterM(Number(event.target.value))} style={{width:110}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(holeDiameterM)||holeDiameterM<=0} onClick={()=>void run(()=>executeCommand('hole'))}>Hole Wizard · Through Z</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('defeature'))}>Delete / Defeature Faces</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('reverse'))}>Reverse Solid</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('simplify'))}>Simplify / Clean</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('heal'))}>Heal Solid</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('remove-degenerate-edges'))}>Remove Degenerate Edges</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Variable fillet start (m)<input aria-label="Variable fillet start radius" type="number" min="0.000001" step="any" value={variableFilletStartM} onChange={event=>setVariableFilletStartM(Number(event.target.value))} style={{width:110}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Variable fillet end (m)<input aria-label="Variable fillet end radius" type="number" min="0.000001" step="any" value={variableFilletEndM} onChange={event=>setVariableFilletEndM(Number(event.target.value))} style={{width:110}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(variableFilletStartM)||variableFilletStartM<=0||!Number.isFinite(variableFilletEndM)||variableFilletEndM<=0} onClick={()=>void run(()=>executeCommand('variable-fillet'))}>Variable Fillet</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Chamfer angle (°)<input aria-label="Chamfer angle" type="number" min="0.001" max="89.999" step="any" value={chamferAngleDeg} onChange={event=>setChamferAngleDeg(Number(event.target.value))} style={{width:100}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!Number.isFinite(chamferAngleDeg)||chamferAngleDeg<=0||chamferAngleDeg>=90} onClick={()=>void run(()=>executeCommand('chamfer-angle'))}>Chamfer by Angle</button>
      <label style={{display:'grid',gap:3,fontSize:10}}>Sheet length (m)<input aria-label="Sheet length" type="number" min="0.001" step="any" value={sheetLengthM} onChange={event=>setSheetLengthM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Sheet width (m)<input aria-label="Sheet width" type="number" min="0.001" step="any" value={sheetWidthM} onChange={event=>setSheetWidthM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Thickness (m)<input aria-label="Sheet thickness" type="number" min="0.0001" step="any" value={sheetThicknessM} onChange={event=>setSheetThicknessM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Inside radius (m)<input aria-label="Sheet inside radius" type="number" min="0.0001" step="any" value={sheetInsideRadiusM} onChange={event=>setSheetInsideRadiusM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>Flange height (m)<input aria-label="Sheet flange height" type="number" min="0.001" step="any" value={sheetFlangeHeightM} onChange={event=>setSheetFlangeHeightM(Number(event.target.value))} style={{width:100}}/></label>
      <label style={{display:'grid',gap:3,fontSize:10}}>K-factor<input aria-label="Sheet K factor" type="number" min="0" max="1" step="0.01" value={sheetKFactor} onChange={event=>setSheetKFactor(Number(event.target.value))} style={{width:90}}/></label>
      <button className="secondary-button" disabled={busy||![sheetLengthM,sheetWidthM,sheetThicknessM,sheetInsideRadiusM,sheetFlangeHeightM,sheetKFactor].every(Number.isFinite)} onClick={()=>void run(createBaseFlange)}>Base Flange · OCCT</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(createEdgeFlange)}>Edge Flange / Bend · OCCT</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void run(unfoldSheetMetal)}>Unfold / Flat Pattern</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('smooth-mesh'))}>Smooth Mesh</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('refine-mesh'))}>Refine Mesh</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('crease'))}>{meshCrease?'Disable Crease':'Crease'}</button>
      <button className="secondary-button" disabled={busy||!activeShape()} onClick={()=>void run(()=>executeCommand('convert-mesh'))}>Convert Mesh to B-rep</button>
      <button className="secondary-button" disabled={busy||!activeShape()||!info?.valid} onClick={()=>void downloadStep()}>Export STEP</button>
      <button className="secondary-button" disabled={busy||!activeShape()||!info?.valid} onClick={()=>void downloadStl()}>Export STL</button>
      <label className="secondary-button" style={{cursor:'pointer'}}>Import STL<input ref={stlFileRef} type="file" accept=".stl,model/stl,application/sla" hidden disabled={busy} onChange={event=>{void importStlFile(event.target.files?.[0]);event.currentTarget.value='';}}/></label>
      <button className="secondary-button" disabled={busy||!activeShape()||!info?.valid} onClick={()=>void run(generateTechnicalDrawing)}>Generate 4-view drawing</button>
      <button className="secondary-button" disabled={!technicalDrawingSvg} onClick={downloadTechnicalDrawing}>Download SVG drawing</button>
      <label className="secondary-button" style={{cursor:'pointer'}}>Import STEP<input ref={stepFileRef} type="file" accept=".step,.stp,application/step" hidden disabled={busy} onChange={event=>{void importFile(event.target.files?.[0]);event.currentTarget.value='';}}/></label>
    </div>

    <div style={{marginTop:10,padding:10,border:'1px solid #cbd9d5',borderRadius:8}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center',flexWrap:'wrap'}}>
        <strong>Parametric feature history</strong><span className="muted" style={{fontSize:10}}>Revision {parametricDocument.revision} · {parametricDocument.features.length} feature(s)</span>
      </div>
      {parametricDocument.features.length===0
        ? <p className="muted" style={{fontSize:11}}>Create or import a solid to begin a persistent, replayable feature history.</p>
        : <div style={{display:'flex',gap:5,flexWrap:'wrap',marginTop:8}}>{parametricDocument.features.map(feature=><button key={feature.id} className={selectedFeatureId===feature.id?'primary-button':'secondary-button'} style={{fontSize:10,padding:'5px 8px'}} onClick={()=>{setSelectedFeatureId(feature.id);setFeatureEditDraft(Object.fromEntries(Object.entries(feature.parameters).filter((entry):entry is [string,number]=>typeof entry[1]==='number')));}}>{feature.name}</button>)}</div>}
      {parametricDocument.assembly.length>0&&<div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}>{parametricDocument.assembly.map(component=><span key={component.id} className="muted" style={{fontSize:10,border:'1px solid #d6e0dc',borderRadius:6,padding:'4px 7px'}}>{component.name} · X {component.transform.tx.toFixed(2)} m{component.parentId?' · child':''}</span>)}</div>}
      {parametricDocument.constraints.length>0&&<div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}} aria-label="Driving parametric constraints">{parametricDocument.constraints.map(constraint=><span key={constraint.id} className="muted" style={{fontSize:10,border:'1px solid #c8d8d2',borderRadius:6,padding:'4px 7px'}}>{constraint.kind} · {constraint.parameter??'geometry'} · {constraint.value??'linked'}</span>)}</div>}
      {activeFeature&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end',marginTop:10}}>
        {Object.entries(featureEditDraft).map(([key,value])=><label key={key} style={{display:'grid',gap:3,fontSize:10}}>{key}<input aria-label={key} name={`feature-${activeFeature.id}-${key}`} type="number" step="any" value={value} onChange={event=>setFeatureEditDraft(current=>({...current,[key]:Number(event.target.value)}))} style={{width:112}}/></label>)}
        <button className="secondary-button" disabled={busy||Object.keys(featureEditDraft).length===0} onClick={()=>void run(applyFeatureEdits)}>Apply parameters & rebuild</button>
        <label style={{display:'grid',gap:3,fontSize:10}}>Driving dimension<select value={constraintParameter} onChange={event=>setConstraintParameter(event.target.value)} style={{minWidth:130}}><option value="">Choose parameter</option>{Object.keys(featureEditDraft).map(key=><option key={key} value={key}>{key}</option>)}</select></label>
        <label style={{display:'grid',gap:3,fontSize:10}}>Target value (m)<input type="number" min="0" step="any" value={constraintValue} onChange={event=>setConstraintValue(Number(event.target.value))} style={{width:100}}/></label>
        <button className="secondary-button" disabled={busy||!(selectedFeatureId??activeFeature?.id)||!constraintParameter||!Number.isFinite(constraintValue)||constraintValue<0} onClick={()=>void run(addDrivingDimensionConstraint)}>Add driving dimension</button>
        <label style={{display:'grid',gap:3,fontSize:10}}>Assembly parent<select aria-label="Assembly parent" value={assemblyParentId} onChange={event=>setAssemblyParentId(event.target.value)} style={{minWidth:140}}><option value="">Root component</option>{parametricDocument.assembly.map(component=><option key={component.id} value={component.id}>{component.name}</option>)}</select></label>
        <button className="secondary-button" disabled={busy||!selectedFeatureId} onClick={()=>void run(addSelectedFeatureToAssembly)}>Add selected feature to assembly ({parametricDocument.assembly.length})</button>
        <button className="secondary-button" disabled={busy||!selectedFeatureId||!assemblyParentId} onClick={()=>void run(()=>addSelectedFeatureToAssembly(true))}>Mate selected feature to parent</button>
      <button className="secondary-button" disabled={busy||parametricDocument.assembly.length<2} onClick={()=>void run(()=>setAssemblyExploded(!parametricDocument.assemblyExploded))}>{parametricDocument.assemblyExploded?'Reassemble':'Explode View'}</button>
      <button className="secondary-button" disabled={busy||!parametricDocument.assembly.some(component=>!component.fixed)} onClick={exportAssemblyMotionStudy}>Motion Study CSV</button>
        <button className="secondary-button" disabled={busy||!parametricDocument.assembly.length} onClick={()=>exportAssemblyBom()}>Export assembly BOM</button>
      </div>}
    </div>
    {technicalDrawingSvg&&<div style={{marginTop:10,border:'1px solid #cbd9d5',borderRadius:8,background:'#f5f7f6',overflow:'auto'}}><div style={{padding:'7px 10px',fontSize:11,fontWeight:600}}>OCCT-generated technical drawing · hidden edges dashed</div><div style={{padding:8}} dangerouslySetInnerHTML={{__html:technicalDrawingSvg}}/></div>}
    {info&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(115px,1fr))',gap:7,marginTop:10}}>
      {[['Volume',info.volumeM3.toFixed(4)+' m³'],['Surface',info.surfaceAreaM2.toFixed(4)+' m²'],['Solids',String(info.solidCount)],['Faces',String(info.faceCount)],['Edges',String(info.edgeCount)],['Vertices',String(info.vertexCount)]].map(([label,value])=><div key={label} style={{background:'#f4f7f6',padding:8,borderRadius:7}}><div className="muted" style={{fontSize:10}}>{label}</div><strong style={{fontSize:12}}>{value}</strong></div>)}
    </div>}
    <p className="muted" style={{fontSize:11,margin:'8px 0 0'}}>{message} {shapeA?'Operand A loaded. ':''}{shapeB?'Operand B loaded. ':''}Save the CAD drawing after modeling to persist its STEP solids.</p>
  </section>;
}
