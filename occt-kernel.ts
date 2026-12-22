/**
 * Lazy, off-main-thread OpenCascade B-rep kernel adapter.
 * Project geometry uses metres; STEP import/export is normalized to metres.
 */
import wasmAssetUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import type { BoundingBox, Mesh, ShapeHandle, ShapeType, TessellateOptions } from 'occt-wasm';
import type { OcctWorker as OcctWorkerInstance } from 'occt-wasm/worker';
import { validateOcctParametricDocument, type OcctFeature, type OcctParametricDocument } from './occt-parametric-model';
import type { WaterCadDocument, WaterCadComponent, WaterPoint } from './water-cad';

/** OCCT uses millimetres internally; the AquaCAD project model uses metres. */
export const OCCT_INTERNAL_UNITS_PER_METRE = 1000;
export const toKernelLength=(metres:number)=>metres*OCCT_INTERNAL_UNITS_PER_METRE;
const toProjectLength=(millimetres:number)=>millimetres/OCCT_INTERNAL_UNITS_PER_METRE;

export type KernelShapeInfo = Readonly<{
  shape:ShapeHandle; valid:boolean; type:ShapeType; bounds:BoundingBox;
  volumeM3:number; surfaceAreaM2:number; vertexCount:number; edgeCount:number;
  wireCount:number; faceCount:number; shellCount:number; solidCount:number;
}>;
export type KernelOperationResult<T> =
  | {ok:true;value:T}
  | {ok:false;error:string};

let worker:OcctWorkerInstance|null=null;
let workerPromise:Promise<OcctWorkerInstance>|null=null;

function positiveFinite(value:number,label:string):void {
  if(!Number.isFinite(value)||value<=0)throw new Error(`${label} must be finite and greater than zero.`);
}

/** Starts one shared worker only when the user enters the solid-modeling workspace. */
/** Raw worker calls use OCCT millimetres. Prefer the metre-based wrappers below. */
export async function getOcctWorker():Promise<OcctWorkerInstance> {
  if(worker)return worker;
  if(!workerPromise){
    workerPromise=import('occt-wasm/worker').then(async({OcctWorker})=>{
      const override=import.meta.env.VITE_OCCT_WASM_URL?.trim();
      // Use the package's supported worker entry. The previous custom Comlink
      // worker re-imported the Emscripten glue through a Vite ?url module URL,
      // leaving the kernel spawn pending in the browser instead of resolving.
      const instance=await OcctWorker.spawn({wasm:override||wasmAssetUrl});
      worker=instance;return instance;
    }).catch(error=>{workerPromise=null;throw error;});
  }
  return workerPromise;
}
export function terminateOcctWorker():void {
  worker?.terminate();worker=null;workerPromise=null;
}
export async function createOcctBox(widthM:number,heightM:number,depthM:number):Promise<ShapeHandle> {
  positiveFinite(widthM,'Box width');positiveFinite(heightM,'Box height');positiveFinite(depthM,'Box depth');
  return (await getOcctWorker()).makeBox(toKernelLength(widthM),toKernelLength(heightM),toKernelLength(depthM));
}
export async function createOcctCylinder(radiusM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(radiusM,'Cylinder radius');positiveFinite(heightM,'Cylinder height');
  return (await getOcctWorker()).makeCylinder(toKernelLength(radiusM),toKernelLength(heightM));
}
/** Cut a cylindrical through-hole along the Z axis through the active solid's bounding-box centre. */
export async function holeOcctShape(shape:ShapeHandle,diameterM:number,depthM=0):Promise<ShapeHandle> {
  positiveFinite(diameterM,'Hole diameter');
  if(!Number.isFinite(depthM)||depthM<0)throw new Error('Hole depth must be zero (through-all) or a positive finite value.');
  const worker=await getOcctWorker(),bounds=await worker.kernel.getBoundingBox(shape);
  const centerX=(bounds.xmin+bounds.xmax)/2,centerY=(bounds.ymin+bounds.ymax)/2;
  const margin=Math.max(toKernelLength(diameterM),1);
  const height=depthM>0?toKernelLength(depthM):(bounds.zmax-bounds.zmin)+2*margin;
  const startZ=depthM>0?(bounds.zmin+bounds.zmax-height)/2:bounds.zmin-margin;
  const cutter=await worker.kernel.makeCylinder(toKernelLength(diameterM/2),height);
  let placed:ShapeHandle|null=null;
  try{
    placed=await worker.kernel.translate(cutter,centerX,centerY,startZ);
    return await worker.kernel.cut(shape,placed);
  }finally{
    if(placed)await releaseOcctShape(placed).catch(()=>undefined);
    await releaseOcctShape(cutter).catch(()=>undefined);
  }
}

export async function combineOcctShapes(operation:'fuse'|'cut'|'common',a:ShapeHandle,b:ShapeHandle):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),kernel=worker.kernel;
  if(operation==='cut'&&(await inspectOcctShape(a)).type.toLowerCase()==='compound') {
    // Apply the cutter to each constituent solid: the WASM boolean bridge can
    // stall when a compound is passed as the left operand. Rebuild the result
    // compound so disconnected assembly members are retained.
    const sourceSolids=await kernel.getSubShapes(a,'solid');
    const cutResults:ShapeHandle[]=[];
    let returned:ShapeHandle|null=null;
    try {
      if(!sourceSolids.length)throw new Error('The compound contains no solids to cut.');
      for(const solid of sourceSolids) {
        const cutResult=await kernel.cut(solid,b);
        const info=await inspectOcctShape(cutResult);
        if(!info.valid) {
          await releaseOcctShape(cutResult);
          throw new Error('OpenCascade produced an invalid solid while cutting a compound.');
        }
        if(info.solidCount>0&&info.volumeM3>1e-12)cutResults.push(cutResult);
        else await releaseOcctShape(cutResult);
      }
      if(!cutResults.length)throw new Error('The cut removed every solid from the compound.');
      returned=cutResults.length===1?cutResults[0]:await kernel.makeCompound(cutResults);
      return returned;
    } finally {
      await Promise.all(sourceSolids.map(shape=>releaseOcctShape(shape).catch(()=>undefined)));
      await Promise.all(cutResults.filter(shape=>shape!==returned).map(shape=>releaseOcctShape(shape).catch(()=>undefined)));
    }
  }
  if(operation==='fuse')return worker.fuse(a,b);
  if(operation==='cut')return worker.cut(a,b);
  return worker.common(a,b);
}
export async function inspectOcctShape(shape:ShapeHandle):Promise<KernelShapeInfo> {
  const kernel=await getOcctWorker(),proxy=kernel.kernel;
  const [valid,type,rawBounds,rawVolume,rawArea,vertexCount,edgeCount,wireCount,faceCount,shellCount,solidCount]=await Promise.all([
    proxy.isValid(shape),proxy.getShapeType(shape),proxy.getBoundingBox(shape,{precise:true}),
    proxy.getVolume(shape),proxy.getSurfaceArea(shape),
    proxy.subShapeCount(shape,'vertex'),proxy.subShapeCount(shape,'edge'),
    proxy.subShapeCount(shape,'wire'),proxy.subShapeCount(shape,'face'),
    proxy.subShapeCount(shape,'shell'),proxy.subShapeCount(shape,'solid'),
  ]);
  const bounds:BoundingBox={xmin:toProjectLength(rawBounds.xmin),ymin:toProjectLength(rawBounds.ymin),zmin:toProjectLength(rawBounds.zmin),xmax:toProjectLength(rawBounds.xmax),ymax:toProjectLength(rawBounds.ymax),zmax:toProjectLength(rawBounds.zmax)};
  return {shape,valid,type,bounds,volumeM3:rawVolume/1e9,surfaceAreaM2:rawArea/1e6,vertexCount,edgeCount,wireCount,faceCount,shellCount,solidCount};
}
/** Build the saved water-engineering network as one native OCCT B-rep compound for the 3D model viewport. */
export async function copyOcctShape(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.copy(shape);
}
export async function copyOcctFaces(shape:ShapeHandle,faceIndices:number[]):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'face',faceIndices),copies:ShapeHandle[]=[];
  try{
    for(const face of selected)copies.push(await worker.kernel.copy(face));
    if(!copies.length)throw new Error('Copy Faces requires at least one selected face.');
    return await worker.kernel.makeCompound(copies);
  }finally{
    await Promise.all([...all,...copies].map(item=>releaseOcctShape(item).catch(()=>undefined)));
  }
}
export async function alignOcctShapeToOrigin(shape:ShapeHandle):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),bounds=await worker.kernel.getBoundingBox(shape);
  const center={x:(bounds.xmin+bounds.xmax)/2,y:(bounds.ymin+bounds.ymax)/2,z:(bounds.zmin+bounds.zmax)/2};
  return worker.kernel.translate(shape,-center.x,-center.y,-center.z);
}
async function firstOcctWireForFace(shape:ShapeHandle):Promise<{all:ShapeHandle[];wire:ShapeHandle}> {
  const worker=await getOcctWorker();
  if(await worker.kernel.isWire(shape))return {all:[],wire:shape};
  const all=await worker.kernel.getSubShapes(shape,'wire');
  if(!all.length)throw new Error('Planar Surface requires a closed OCCT wire boundary.');
  return {all,wire:all[0]};
}
export async function patchOcctSurface(shape:ShapeHandle,edgeIndices:number[]):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'edge',edgeIndices);
  if(selected.length<3){await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));throw new Error('Patch requires at least three selected boundary edges.');}
  try{return await worker.kernel.fillSurface(selected,{degree:3,pointsOnCurve:20,iterations:3,tolerance3d:1e-5,maxDegree:8,maxSegments:12});}
  finally{await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));}
}
export async function createOcctHelixWire(pitchM:number,heightM:number,radiusM:number,leftHanded=false):Promise<ShapeHandle> {
  positiveFinite(pitchM,'Helix pitch');positiveFinite(heightM,'Helix height');positiveFinite(radiusM,'Helix radius');
  if(pitchM>=heightM)throw new Error('Helix pitch must be smaller than its height.');
  return (await getOcctWorker()).kernel.makeHelixWireHanded({x:0,y:0,z:0},{x:0,y:0,z:1},toKernelLength(pitchM),toKernelLength(heightM),toKernelLength(radiusM),leftHanded);
}
export async function threadOcctCylinder(shape:ShapeHandle,pitchM:number,depthM:number,leftHanded=false):Promise<ShapeHandle> {
  positiveFinite(pitchM,'Thread pitch');positiveFinite(depthM,'Thread depth');
  const worker=await getOcctWorker(),bounds=await worker.kernel.getBoundingBox(shape),spanX=bounds.xmax-bounds.xmin,spanY=bounds.ymax-bounds.ymin,spanZ=bounds.zmax-bounds.zmin;
  if(spanZ<=0||Math.abs(spanX-spanY)>Math.max(spanX,spanY)*0.08)throw new Error('Thread requires a cylindrical OCCT solid with a circular cross-section and a non-zero axial length.');
  const coverRadius=Math.min(spanX,spanY)/2,pitch=toKernelLength(pitchM),depth=toKernelLength(depthM),rootRadius=coverRadius-depth;
  if(rootRadius<=0)throw new Error('Thread depth must be smaller than the cylinder radius.');
  if(pitch>=spanZ)throw new Error('Thread pitch must be smaller than the cylinder length.');
  const origin={x:(bounds.xmin+bounds.xmax)/2,y:(bounds.ymin+bounds.ymax)/2,z:leftHanded?bounds.zmax:bounds.zmin},axis={x:0,y:0,z:leftHanded?-1:1};
  const groove=await worker.kernel.threadGroove(origin,axis,{pitch,length:spanZ,coverRadius,rootRadius,coverHalfWidth:pitch*5/16,rootHalfWidth:pitch/16});
  try{return await worker.kernel.cut(shape,groove);}
  finally{await releaseOcctShape(groove).catch(()=>undefined);}
}
export async function createOcctPlanarSurface(shape:ShapeHandle):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),{all,wire}=await firstOcctWireForFace(shape);
  try{return await worker.kernel.makeFace(wire);}
  finally{await Promise.all(all.map(item=>releaseOcctShape(item).catch(()=>undefined)));}
}
export async function convertOcctShellToSolid(shape:ShapeHandle):Promise<ShapeHandle> {
  const worker=await getOcctWorker();
  if(await worker.kernel.isShell(shape))return worker.kernel.makeSolid(shape);
  const shells=await worker.kernel.getSubShapes(shape,'shell');
  if(!shells.length)throw new Error('Convert to Solid requires a closed OCCT shell.');
  try{return await worker.kernel.makeSolid(shells[0]);}
  finally{await Promise.all(shells.map(shell=>releaseOcctShape(shell).catch(()=>undefined)));}
}
export async function sewOcctShapes(shapes:ShapeHandle[],toleranceM=0.000001):Promise<ShapeHandle> {
  if(shapes.length<2)throw new Error('Knit / Stitch requires at least two OCCT faces or shells.');
  return (await getOcctWorker()).kernel.sewAndSolidify(shapes,toKernelLength(toleranceM));
}

export async function createOcctWaterNetworkShape(document:WaterCadDocument):Promise<ShapeHandle|null> {
  const components=document.components??[];
  if(!components.length)return null;
  const api=(await getOcctWorker()).kernel,parts:ShapeHandle[]=[];
  const zOf=(point:WaterPoint,component:WaterCadComponent)=>point.z??point.invertLevelM??point.groundLevelM??component.properties.hydraulicElevationM??0;
  const radiusOf=(component:WaterCadComponent)=>Math.max(0.005,(component.properties.externalDiameterMm??component.properties.nominalDiameterMm??100)/2000);
  const addPipeSegment=async(component:WaterCadComponent,start:WaterPoint,end:WaterPoint)=>{
    const a={x:toKernelLength(start.x),y:toKernelLength(start.y),z:toKernelLength(zOf(start,component))};
    const b={x:toKernelLength(end.x),y:toKernelLength(end.y),z:toKernelLength(zOf(end,component))};
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,length=Math.hypot(dx,dy,dz);
    if(length<=1e-6)return;
    let shape=await api.makeCylinder(toKernelLength(radiusOf(component)),length);
    try{
      const direction={x:dx/length,y:dy/length,z:dz/length};
      const axis={x:-direction.y,y:direction.x,z:0},axisLength=Math.hypot(axis.x,axis.y,axis.z);
      const dot=Math.max(-1,Math.min(1,direction.z)),angle=Math.acos(dot);
      if(axisLength>1e-9){
        const rotated=await api.rotate(shape,{point:{x:0,y:0,z:0},direction:{x:axis.x/axisLength,y:axis.y/axisLength,z:axis.z/axisLength}},angle);
        await releaseOcctShape(shape);shape=rotated;
      }else if(dot<0){
        const rotated=await api.rotate(shape,{point:{x:0,y:0,z:0},direction:{x:1,y:0,z:0}},Math.PI);
        await releaseOcctShape(shape);shape=rotated;
      }
      const placed=await api.translate(shape,a.x,a.y,a.z);
      await releaseOcctShape(shape);parts.push(placed);
    }catch(error){await releaseOcctShape(shape).catch(()=>undefined);throw error;}
  };
  try{
    for(const component of components){
      const points=component.geometry??[];
      if(points.length>1){
        for(let index=0;index<points.length-1;index++)await addPipeSegment(component,points[index],points[index+1]);
      }else if(points.length===1){
        const point=points[0],x=toKernelLength(point.x),y=toKernelLength(point.y),z=toKernelLength(zOf(point,component));
        if(component.kind==='chamber'){
          const length=Math.max(0.1,component.properties.chamberLengthM??1),width=Math.max(0.1,component.properties.chamberWidthM??1),depth=Math.max(0.1,component.properties.chamberDepthM??1);
          const shape=await api.makeBox(toKernelLength(length),toKernelLength(width),toKernelLength(depth));
          try{parts.push(await api.translate(shape,x-toKernelLength(length)/2,y-toKernelLength(width)/2,z-toKernelLength(depth)/2));}
          finally{await releaseOcctShape(shape).catch(()=>undefined);}
        }else if(component.kind==='tank'||component.kind==='reservoir'){
          const radius=Math.max(0.1,(component.properties.tankDiameterM??1)/2);
          const height=Math.max(0.2,(component.properties.tankMaxLevelM??2)-(component.properties.tankMinLevelM??0));
          const shape=await api.makeCylinder(toKernelLength(radius),toKernelLength(height));
          try{parts.push(await api.translate(shape,x,y,z));}
          finally{await releaseOcctShape(shape).catch(()=>undefined);}
        }else{
          const shape=await api.makeSphere(toKernelLength(Math.max(0.05,radiusOf(component)*1.4)));
          try{parts.push(await api.translate(shape,x,y,z));}
          finally{await releaseOcctShape(shape).catch(()=>undefined);}
        }
      }
    }
    if(!parts.length)return null;
    const compound=await api.makeCompound(parts);
    const info=await inspectOcctShape(compound);
    if(!info.valid){await releaseOcctShape(compound);throw new Error('The saved water network could not be assembled into a valid OCCT 3D compound.');}
    return compound;
  }catch(error){
    throw error;
  }finally{
    // makeCompound owns independent TopoDS references; child handles can be released.
    // When a one-part compound is returned, release of its source handle is still safe.
    await Promise.all(parts.map(part=>releaseOcctShape(part).catch(()=>undefined)));
  }
}

export async function tessellateOcctShape(shape:ShapeHandle,options:TessellateOptions={linearDeflection:0.001,angularDeflection:0.1}):Promise<Mesh> {
  const kernelOptions={...options,linearDeflection:toKernelLength(options.linearDeflection??0.001),angularDeflection:options.angularDeflection??0.1};
  const mesh=await (await getOcctWorker()).tessellate(shape,kernelOptions);
  return {...mesh,positions:new Float32Array(mesh.positions.map(toProjectLength))};
}
export async function getOcctSubShapes(shape:ShapeHandle,type:'vertex'|'edge'|'wire'|'face'|'shell'|'solid'):Promise<ShapeHandle[]> {
  return (await getOcctWorker()).kernel.getSubShapes(shape,type);
}
export async function exportOcctStep(shape:ShapeHandle):Promise<string> {
  return (await getOcctWorker()).exportStep(shape,{unit:'mm',schema:'AP214'});
}
/** STEP import is normalized by OpenCascade into its millimetre model space. */
export async function importOcctStep(data:string|ArrayBuffer):Promise<ShapeHandle> {
  return (await getOcctWorker()).importStep(data);
}
export async function releaseOcctShape(shape:ShapeHandle):Promise<void> {
  await (await getOcctWorker()).release(shape);
}
export async function runOcctSafely<T>(operation:()=>Promise<T>):Promise<KernelOperationResult<T>> {
  try{return {ok:true,value:await operation()};}
  catch(error){return {ok:false,error:error instanceof Error?error.message:'OpenCascade operation failed.'};}
}

export async function createOcctSphere(radiusM:number):Promise<ShapeHandle> {
  positiveFinite(radiusM,'Sphere radius');return (await getOcctWorker()).kernel.makeSphere(toKernelLength(radiusM));
}
export async function createOcctCone(bottomRadiusM:number,topRadiusM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(bottomRadiusM,'Cone bottom radius');if(!Number.isFinite(topRadiusM)||topRadiusM<0)throw new Error('Cone top radius must be finite and non-negative.');
  positiveFinite(heightM,'Cone height');return (await getOcctWorker()).kernel.makeCone(toKernelLength(bottomRadiusM),toKernelLength(topRadiusM),toKernelLength(heightM));
}
export async function createOcctTorus(majorRadiusM:number,minorRadiusM:number):Promise<ShapeHandle> {
  positiveFinite(majorRadiusM,'Torus major radius');positiveFinite(minorRadiusM,'Torus minor radius');
  if(majorRadiusM<=minorRadiusM)throw new Error('Ring torus major radius must exceed its minor radius.');
  return (await getOcctWorker()).kernel.makeTorus(toKernelLength(majorRadiusM),toKernelLength(minorRadiusM));
}
export async function createOcctEllipsoid(rxM:number,ryM:number,rzM:number):Promise<ShapeHandle> {
  positiveFinite(rxM,'Ellipsoid X radius');positiveFinite(ryM,'Ellipsoid Y radius');positiveFinite(rzM,'Ellipsoid Z radius');
  return (await getOcctWorker()).kernel.makeEllipsoid(toKernelLength(rxM),toKernelLength(ryM),toKernelLength(rzM));
}
/** Build a square pyramid from native OCCT faces, then sew and orient it as one solid. */
export async function createOcctPyramid(widthM:number,depthM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(widthM,'Pyramid width');positiveFinite(depthM,'Pyramid depth');positiveFinite(heightM,'Pyramid height');
  const kernel=await getOcctWorker(),api=kernel.kernel;
  const x=toKernelLength(widthM),y=toKernelLength(depthM),z=toKernelLength(heightM);
  const a={x:0,y:0,z:0},b={x,y:0,z:0},c={x,y,z:0},d={x:0,y,z:0},apex={x:x/2,y:y/2,z};
  const edges:ShapeHandle[]=[],faces:ShapeHandle[]=[];
  let baseWire:ShapeHandle|null=null,baseFace:ShapeHandle|null=null,solid:ShapeHandle|null=null;
  try{
    for(const [start,end] of [[a,d],[d,c],[c,b],[b,a]] as const)edges.push(await api.makeLineEdge(start,end));
    baseWire=await api.makeWire(edges);
    baseFace=await api.makeFace(baseWire);
    faces.push(baseFace);
    faces.push(await api.buildTriFace(a,b,apex));
    faces.push(await api.buildTriFace(b,c,apex));
    faces.push(await api.buildTriFace(c,d,apex));
    faces.push(await api.buildTriFace(d,a,apex));
    const createdSolid=await api.buildSolidFromFaces(faces,1e-6);
    solid=createdSolid;
    const info=await inspectOcctShape(createdSolid);
    if(!info.valid||info.solidCount!==1)throw new Error('OCCT could not sew the pyramid faces into one valid solid.');
    return createdSolid;
  }catch(error){
    if(solid)await releaseOcctShape(solid).catch(()=>undefined);
    throw error;
  }finally{
    await Promise.all(faces.map(face=>releaseOcctShape(face).catch(()=>undefined)));
    if(baseWire)await releaseOcctShape(baseWire).catch(()=>undefined);
    await Promise.all(edges.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));
  }
}
/** Build a triangular-prism wedge with an exact planar profile and OCCT extrusion. */
export async function createOcctWedge(widthM:number,depthM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(widthM,'Wedge width');positiveFinite(depthM,'Wedge depth');positiveFinite(heightM,'Wedge height');
  const kernel=await getOcctWorker(),api=kernel.kernel;
  const face=await api.buildTriFace({x:0,y:0,z:0},{x:toKernelLength(widthM),y:0,z:0},{x:0,y:0,z:toKernelLength(heightM)});
  try{
    const solid=await api.extrude(face,0,toKernelLength(depthM),0);
    const info=await inspectOcctShape(solid);
    if(!info.valid||info.solidCount!==1){await releaseOcctShape(solid);throw new Error('OCCT could not create a valid wedge solid.');}
    return solid;
  }finally{await releaseOcctShape(face).catch(()=>undefined);}
}
export async function splitOcctShape(shape:ShapeHandle,tools:ShapeHandle[]):Promise<ShapeHandle> {
  if(!tools.length)throw new Error('At least one splitting tool is required.');
  return (await getOcctWorker()).kernel.split(shape,tools);
}
export async function sectionOcctShape(a:ShapeHandle,b:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.section(a,b);
}
export async function sectionOcctPlane(shape:ShapeHandle,origin:{x:number;y:number;z:number},normal:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(![origin.x,origin.y,origin.z,normal.x,normal.y,normal.z].every(Number.isFinite))throw new Error('Section plane vectors must be finite.');
  if(Math.hypot(normal.x,normal.y,normal.z)<=1e-12)throw new Error('Section plane normal must be non-zero.');
  return (await getOcctWorker()).kernel.sectionPlane(shape,{x:toKernelLength(origin.x),y:toKernelLength(origin.y),z:toKernelLength(origin.z)},normal);
}
export async function extrudeOcctShape(shape:ShapeHandle,vector:{x:number;y:number;z:number},faceIndices:number[]=[0]):Promise<ShapeHandle> {
  if(![vector.x,vector.y,vector.z].every(Number.isFinite)||Math.hypot(vector.x,vector.y,vector.z)<=1e-12)throw new Error('Extrusion vector must be finite and non-zero.');
  const worker=await getOcctWorker(),dx=toKernelLength(vector.x),dy=toKernelLength(vector.y),dz=toKernelLength(vector.z);
  if(await worker.kernel.isFace(shape))return worker.kernel.extrude(shape,dx,dy,dz);
  if(await worker.kernel.isWire(shape)){
    const face=await worker.kernel.makeFace(shape);
    try{return await worker.kernel.extrude(face,dx,dy,dz);}
    finally{await releaseOcctShape(face).catch(()=>undefined);}
  }
  const {all,selected}=await selectOcctSubShapes(shape,'face',faceIndices);
  try{return await worker.kernel.extrude(selected[0],dx,dy,dz);}
  finally{await Promise.all(all.map(face=>releaseOcctShape(face).catch(()=>undefined)));}
}
export async function revolveOcctShape(shape:ShapeHandle,point:{x:number;y:number;z:number},direction:{x:number;y:number;z:number},angleRadians:number,faceIndices:number[]=[0]):Promise<ShapeHandle> {
  if(![point.x,point.y,point.z,direction.x,direction.y,direction.z,angleRadians].every(Number.isFinite))throw new Error('Revolution parameters must be finite.');
  if(Math.hypot(direction.x,direction.y,direction.z)<=1e-12||angleRadians===0||Math.abs(angleRadians)>Math.PI*2)throw new Error('Revolution requires a non-zero axis and an angle no greater than one full turn.');
  const worker=await getOcctWorker(),axis={point:{x:toKernelLength(point.x),y:toKernelLength(point.y),z:toKernelLength(point.z)},direction};
  if(await worker.kernel.isFace(shape))return worker.kernel.revolve(shape,axis,angleRadians);
  if(await worker.kernel.isWire(shape)){
    const face=await worker.kernel.makeFace(shape);
    try{return await worker.kernel.revolve(face,axis,angleRadians);}
    finally{await releaseOcctShape(face).catch(()=>undefined);}
  }
  const {all,selected}=await selectOcctSubShapes(shape,'face',faceIndices);
  try{return await worker.kernel.revolve(selected[0],axis,angleRadians);}
  finally{await Promise.all(all.map(face=>releaseOcctShape(face).catch(()=>undefined)));}
}
async function selectOcctSubShapes(shape:ShapeHandle,type:'edge'|'face',indices:number[]):Promise<{all:ShapeHandle[];selected:ShapeHandle[]}> {
  const all=await getOcctSubShapes(shape,type);
  const requested=indices.length?indices:[0];
  if(!requested.every(index=>Number.isInteger(index)&&index>=0&&index<all.length)){
    await Promise.all(all.map(item=>releaseOcctShape(item).catch(()=>undefined)));
    throw new Error('Selected OCCT '+type+' indices are outside the current model topology.');
  }
  return {all,selected:requested.map(index=>all[index])};
}
export async function filletOcctShape(shape:ShapeHandle,edgeIndices:number[],radiusM:number):Promise<ShapeHandle> {
  positiveFinite(radiusM,'Fillet radius');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'edge',edgeIndices);
  try{return await worker.kernel.fillet(shape,selected,toKernelLength(radiusM));}
  finally{await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));}
}
export async function chamferOcctShape(shape:ShapeHandle,edgeIndices:number[],distanceM:number):Promise<ShapeHandle> {
  positiveFinite(distanceM,'Chamfer distance');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'edge',edgeIndices);
  try{return await worker.kernel.chamfer(shape,selected,toKernelLength(distanceM));}
  finally{await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));}
}
export async function defeatureOcctShape(shape:ShapeHandle,faceIndices:number[]):Promise<ShapeHandle> {
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'face',faceIndices);
  try{return await worker.kernel.defeature(shape,selected,0);}
  finally{await Promise.all(all.map(face=>releaseOcctShape(face).catch(()=>undefined)));}
}
export async function reverseOcctShape(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.reverseShape(shape);
}
export async function simplifyOcctShape(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.simplify(shape);
}
export async function healOcctSolid(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.healSolid(shape,1e-6);
}
export async function removeOcctDegenerateEdges(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.removeDegenerateEdges(shape);
}
export async function variableFilletOcctShape(shape:ShapeHandle,edgeIndices:number[],startRadiusM:number,endRadiusM:number):Promise<ShapeHandle> {
  positiveFinite(startRadiusM,'Variable fillet start radius');positiveFinite(endRadiusM,'Variable fillet end radius');
  if(edgeIndices.length!==1)throw new Error('Variable Fillet requires exactly one selected edge.');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'edge',edgeIndices);
  try{return await worker.kernel.filletVariable(shape,selected[0],toKernelLength(startRadiusM),toKernelLength(endRadiusM));}
  finally{await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));}
}
export async function chamferAngleOcctShape(shape:ShapeHandle,edgeIndices:number[],distanceM:number,angleDeg:number):Promise<ShapeHandle> {
  positiveFinite(distanceM,'Chamfer distance');
  if(!Number.isFinite(angleDeg)||angleDeg<=0||angleDeg>=90)throw new Error('Chamfer angle must be greater than 0 and less than 90 degrees.');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'edge',edgeIndices);
  try{return await worker.kernel.chamferDistAngle(shape,selected,toKernelLength(distanceM),angleDeg);}
  finally{await Promise.all(all.map(edge=>releaseOcctShape(edge).catch(()=>undefined)));}
}
export async function shellOcctShape(shape:ShapeHandle,faceIndices:number[],thicknessM:number):Promise<ShapeHandle> {
  positiveFinite(thicknessM,'Shell thickness');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'face',faceIndices);
  try{return await worker.kernel.shell(shape,selected,toKernelLength(thicknessM),1e-6);}
  finally{await Promise.all(all.map(face=>releaseOcctShape(face).catch(()=>undefined)));}
}
export async function offsetOcctShape(shape:ShapeHandle,distanceM:number):Promise<ShapeHandle> {
  if(!Number.isFinite(distanceM)||Math.abs(distanceM)<=1e-9)throw new Error('Offset distance must be finite and non-zero.');
  return (await getOcctWorker()).kernel.offset(shape,toKernelLength(distanceM),1e-6);
}
export async function thickenOcctShape(shape:ShapeHandle,thicknessM:number):Promise<ShapeHandle> {
  positiveFinite(thicknessM,'Thicken distance');
  return (await getOcctWorker()).kernel.thicken(shape,toKernelLength(thicknessM),1e-6);
}
export async function draftOcctShape(shape:ShapeHandle,faceIndices:number[],angleRad:number,direction:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(!Number.isFinite(angleRad)||Math.abs(angleRad)<=1e-9||![direction.x,direction.y,direction.z].every(Number.isFinite)||Math.hypot(direction.x,direction.y,direction.z)<=1e-9)throw new Error('Draft requires a finite non-zero angle and pull direction.');
  const worker=await getOcctWorker(),{all,selected}=await selectOcctSubShapes(shape,'face',faceIndices);
  try{return await worker.kernel.draft(shape,selected,angleRad,direction);}
  finally{await Promise.all(all.map(face=>releaseOcctShape(face).catch(()=>undefined)));}
}
export async function linearPatternOcctShape(shape:ShapeHandle,direction:{x:number;y:number;z:number},spacingM:number,count:number):Promise<ShapeHandle> {
  if(![direction.x,direction.y,direction.z,spacingM].every(Number.isFinite)||Math.hypot(direction.x,direction.y,direction.z)<=1e-9||spacingM<=0||!Number.isInteger(count)||count<2||count>1000)throw new Error('Linear pattern requires a direction, positive spacing and an integer count from 2 to 1000.');
  return (await getOcctWorker()).kernel.linearPattern(shape,direction,toKernelLength(spacingM),count);
}
export async function circularPatternOcctShape(shape:ShapeHandle,center:{x:number;y:number;z:number},axis:{x:number;y:number;z:number},angleRad:number,count:number):Promise<ShapeHandle> {
  if(![center.x,center.y,center.z,axis.x,axis.y,axis.z,angleRad].every(Number.isFinite)||Math.hypot(axis.x,axis.y,axis.z)<=1e-9||Math.abs(angleRad)<=1e-9||!Number.isInteger(count)||count<2||count>1000)throw new Error('Circular pattern requires a finite centre, axis, non-zero angle and an integer count from 2 to 1000.');
  const scale=toKernelLength;
  return (await getOcctWorker()).kernel.circularPattern(shape,{x:scale(center.x),y:scale(center.y),z:scale(center.z)},axis,angleRad,count);
}
async function firstOcctWire(shape:ShapeHandle,label:string):Promise<{all:ShapeHandle[];wire:ShapeHandle}> {
  const worker=await getOcctWorker();
  if(await worker.kernel.isWire(shape))return {all:[],wire:shape};
  const all=await getOcctSubShapes(shape,'wire');
  if(!all.length)throw new Error(label+' must contain at least one OCCT wire profile.');
  return {all,wire:all[0]};
}
export async function loftOcctShapes(first:ShapeHandle,second:ShapeHandle,ruled=false):Promise<ShapeHandle> {
  const [a,b]=await Promise.all([firstOcctWire(first,'Loft first profile'),firstOcctWire(second,'Loft second profile')]);
  try{return await (await getOcctWorker()).kernel.loft([a.wire,b.wire],true,ruled);}
  finally{await Promise.all([...a.all,...b.all].map(wire=>releaseOcctShape(wire).catch(()=>undefined)));}
}
export async function sweepOcctShapes(profile:ShapeHandle,spine:ShapeHandle):Promise<ShapeHandle> {
  const [a,b]=await Promise.all([firstOcctWire(profile,'Sweep profile'),firstOcctWire(spine,'Sweep path')]);
  try{return await (await getOcctWorker()).kernel.sweep(a.wire,b.wire);}
  finally{await Promise.all([...a.all,...b.all].map(wire=>releaseOcctShape(wire).catch(()=>undefined)));}
}
export async function repairOcctShape(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.fixShape(shape);
}
/** STL has no unit metadata; this adapter assumes millimetres on import. */
export async function importOcctStl(data:string|ArrayBuffer|Uint8Array):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.importStl(data);
}
/** ASCII STL is exported in millimetres because STL does not carry unit metadata. */
export async function exportOcctStl(shape:ShapeHandle,linearDeflection=0.001):Promise<string> {
  positiveFinite(linearDeflection,'STL linear deflection');
  return (await getOcctWorker()).kernel.exportStl(shape,toKernelLength(linearDeflection),true);
}
/** Native B-rep serialization retains OCCT millimetre coordinates. */
export async function serializeOcctBrep(shape:ShapeHandle):Promise<string> {
  return (await getOcctWorker()).kernel.toBREP(shape);
}
export async function deserializeOcctBrep(data:string):Promise<ShapeHandle> {
  if(!data.trim())throw new Error('B-rep serialization data cannot be empty.');
  return (await getOcctWorker()).kernel.fromBREP(data);
}

export type OcctAssemblyPlacement = Readonly<{ tx:number;ty:number;tz:number;rx:number;ry:number;rz:number }>;
/** Apply a metre/radian placement to a B-rep without mutating its source handle. */
export async function placeOcctShape(shape:ShapeHandle,placement:OcctAssemblyPlacement):Promise<ShapeHandle> {
  const values=[placement.tx,placement.ty,placement.tz,placement.rx,placement.ry,placement.rz];
  if(!values.every(Number.isFinite))throw new Error('Assembly placement must use finite metre and radian values.');
  const cx=Math.cos(placement.rx),sx=Math.sin(placement.rx),cy=Math.cos(placement.ry),sy=Math.sin(placement.ry),cz=Math.cos(placement.rz),sz=Math.sin(placement.rz);
  // Rz * Ry * Rx, followed by project-metre translation converted to OCCT mm.
  const matrix=[
    cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx,toKernelLength(placement.tx),
    sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx,toKernelLength(placement.ty),
    -sy,cy*sx,cy*cx,toKernelLength(placement.tz),
  ];
  return (await getOcctWorker()).kernel.transform(shape,matrix);
}
/** Rebuild every unsuppressed node in a parametric feature graph using the OCCT B-rep kernel.
 * Returned handles are owned by the caller and must be released when no longer needed.
 */
export async function rebuildOcctFeatureGraph(document:OcctParametricDocument):Promise<Map<string,ShapeHandle>> {
  const issues=validateOcctParametricDocument(document);
  if(issues.length)throw new Error('Cannot rebuild parametric model: '+issues[0].message);
  const handles=new Map<string,ShapeHandle>();
  const number=(feature:OcctFeature,key:string,defaultValue?:number):number=>{
    const value=feature.parameters[key];
    if(value===undefined&&defaultValue!==undefined)return defaultValue;
    if(typeof value!=='number'||!Number.isFinite(value))throw new Error('Feature '+feature.name+' needs a finite '+key+' parameter.');
    return value;
  };
  const text=(feature:OcctFeature,key:string):string=>{
    const value=feature.parameters[key];
    if(typeof value!=='string'||!value.trim())throw new Error('Feature '+feature.name+' needs a '+key+' value.');
    return value;
  };
  const indices=(feature:OcctFeature,key:string):number[]=>{
    const value=feature.parameters[key];
    if(value===undefined)return [0];
    const parsed=String(value).split(',').map(part=>Number(part.trim()));
    if(!parsed.length||!parsed.every(index=>Number.isInteger(index)&&index>=0))throw new Error('Feature '+feature.name+' needs comma-separated non-negative '+key+' indices.');
    return parsed;
  };
  try{
    for(const feature of document.features){
      if(feature.suppressed)continue;
      const inputs=feature.inputs.map(id=>{
        const shape=handles.get(id);
        if(!shape)throw new Error('Feature '+feature.name+' depends on suppressed or unavailable feature '+id+'.');
        return shape;
      });
      let result:ShapeHandle;
      switch(feature.operation){
        case 'box': result=await createOcctBox(number(feature,'widthM'),number(feature,'heightM'),number(feature,'depthM'));break;
        case 'cylinder': result=await createOcctCylinder(number(feature,'radiusM'),number(feature,'heightM'));break;
        case 'sphere': result=await createOcctSphere(number(feature,'radiusM'));break;
        case 'cone': result=await createOcctCone(number(feature,'bottomRadiusM'),number(feature,'topRadiusM',0),number(feature,'heightM'));break;
        case 'torus': result=await createOcctTorus(number(feature,'majorRadiusM'),number(feature,'minorRadiusM'));break;
        case 'ellipsoid': result=await createOcctEllipsoid(number(feature,'radiusXM'),number(feature,'radiusYM'),number(feature,'radiusZM'));break;
        case 'pyramid': result=await createOcctPyramid(number(feature,'widthM'),number(feature,'depthM'),number(feature,'heightM'));break;
        case 'wedge': result=await createOcctWedge(number(feature,'widthM'),number(feature,'depthM'),number(feature,'heightM'));break;
        case 'import-step': result=await importOcctStep(text(feature,'stepData'));break;
        case 'import-stl': {
          const encoded=text(feature,'stlData');
          const binary=typeof atob==='function'?atob(encoded):'';
          if(!binary)throw new Error('STL feature data is empty or cannot be decoded.');
          const bytes=new Uint8Array(binary.length);
          for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
          result=await importOcctStl(bytes);break;
        }
        case 'fuse': case 'cut': case 'common':
          result=await combineOcctShapes(feature.operation,inputs[0],inputs[1]);break;
        case 'compound': result=await makeOcctCompound(inputs);break;
        case 'extrude': result=await extrudeOcctShape(inputs[0],{x:number(feature,'vectorXM'),y:number(feature,'vectorYM'),z:number(feature,'vectorZM')},indices(feature,'faceIndicesCsv'));break;
        case 'revolve': result=await revolveOcctShape(inputs[0],{x:number(feature,'pointXM',0),y:number(feature,'pointYM',0),z:number(feature,'pointZM',0)},{x:number(feature,'axisXM',0),y:number(feature,'axisYM',0),z:number(feature,'axisZM',1)},number(feature,'angleRad'),indices(feature,'faceIndicesCsv'));break;
        case 'translate': result=await placeOcctShape(inputs[0],{tx:number(feature,'txM'),ty:number(feature,'tyM'),tz:number(feature,'tzM'),rx:0,ry:0,rz:0});break;
        case 'rotate': result=await placeOcctShape(inputs[0],{tx:0,ty:0,tz:0,rx:number(feature,'rxRad',0),ry:number(feature,'ryRad',0),rz:number(feature,'rzRad',0)});break;
        case 'scale': result=await scaleOcctShape(inputs[0],number(feature,'factor'),{x:number(feature,'centerXM',0),y:number(feature,'centerYM',0),z:number(feature,'centerZM',0)});break;
        case 'mirror': result=await mirrorOcctShape(inputs[0],{x:number(feature,'pointXM',0),y:number(feature,'pointYM',0),z:number(feature,'pointZM',0)},{x:number(feature,'normalXM',1),y:number(feature,'normalYM',0),z:number(feature,'normalZM',0)});break;
        case 'section': result=await sectionOcctPlane(inputs[0],{x:number(feature,'planePointXM',0),y:number(feature,'planePointYM',0),z:number(feature,'planePointZM',0)},{x:number(feature,'normalXM',0),y:number(feature,'normalYM',0),z:number(feature,'normalZM',1)});break;
        case 'fillet': result=await filletOcctShape(inputs[0],indices(feature,'edgeIndicesCsv'),number(feature,'radiusM'));break;
        case 'chamfer': result=await chamferOcctShape(inputs[0],indices(feature,'edgeIndicesCsv'),number(feature,'distanceM'));break;
        case 'shell': result=await shellOcctShape(inputs[0],indices(feature,'faceIndicesCsv'),number(feature,'thicknessM'));break;
        case 'offset': result=await offsetOcctShape(inputs[0],number(feature,'distanceM'));break;
        case 'thicken': result=await thickenOcctShape(inputs[0],number(feature,'thicknessM'));break;
        case 'draft': result=await draftOcctShape(inputs[0],indices(feature,'faceIndicesCsv'),number(feature,'angleRad'),{x:number(feature,'directionX',0),y:number(feature,'directionY',0),z:number(feature,'directionZ',1)});break;
        case 'loft': result=await loftOcctShapes(inputs[0],inputs[1],Boolean(feature.parameters.ruled));break;
        case 'sweep': result=await sweepOcctShapes(inputs[0],inputs[1]);break;
        case 'linear-pattern': result=await linearPatternOcctShape(inputs[0],{x:number(feature,'directionX',1),y:number(feature,'directionY',0),z:number(feature,'directionZ',0)},number(feature,'spacingM'),number(feature,'count'));break;
        case 'circular-pattern': result=await circularPatternOcctShape(inputs[0],{x:number(feature,'centerXM',0),y:number(feature,'centerYM',0),z:number(feature,'centerZM',0)},{x:number(feature,'axisX',0),y:number(feature,'axisY',0),z:number(feature,'axisZ',1)},number(feature,'angleRad'),number(feature,'count'));break;
        case 'planar-surface': result=await createOcctPlanarSurface(inputs[0]);break;
        case 'convert-solid': result=await convertOcctShellToSolid(inputs[0]);break;
        case 'sew': result=await sewOcctShapes([inputs[0],inputs[1]]);break;
        case 'align': result=await alignOcctShapeToOrigin(inputs[0]);break;
        case 'copy': result=await copyOcctShape(inputs[0]);break;
        case 'copy-faces': result=await copyOcctFaces(inputs[0],indices(feature,'faceIndicesCsv'));break;
        case 'patch': result=await patchOcctSurface(inputs[0],indices(feature,'edgeIndicesCsv'));break;
        case 'helix': result=await createOcctHelixWire(number(feature,'pitchM'),number(feature,'heightM'),number(feature,'radiusM'),feature.parameters.leftHanded===true);break;
        case 'thread': result=await threadOcctCylinder(inputs[0],number(feature,'pitchM'),number(feature,'depthM'),feature.parameters.leftHanded===true);break;
        case 'hole': result=await holeOcctShape(inputs[0],number(feature,'diameterM'),number(feature,'depthM',0));break;
        case 'defeature': result=await defeatureOcctShape(inputs[0],indices(feature,'faceIndicesCsv'));break;
        case 'reverse': result=await reverseOcctShape(inputs[0]);break;
        case 'simplify': result=await simplifyOcctShape(inputs[0]);break;
        case 'heal': result=await healOcctSolid(inputs[0]);break;
        case 'remove-degenerate-edges': result=await removeOcctDegenerateEdges(inputs[0]);break;
        case 'variable-fillet': result=await variableFilletOcctShape(inputs[0],indices(feature,'edgeIndicesCsv'),number(feature,'startRadiusM'),number(feature,'endRadiusM'));break;
        case 'chamfer-angle': result=await chamferAngleOcctShape(inputs[0],indices(feature,'edgeIndicesCsv'),number(feature,'distanceM'),number(feature,'angleDeg'));break;
        default: throw new Error('Unsupported OCCT feature operation '+String(feature.operation)+'.');
      }
      const info=await inspectOcctShape(result);
      if(!info.valid){await releaseOcctShape(result);throw new Error('OCCT feature '+feature.name+' produced an invalid B-rep shape.');}
      handles.set(feature.id,result);
    }
    if(document.activeFeatureId&&!handles.has(document.activeFeatureId))throw new Error('The active feature is suppressed or did not produce a model.');
    return handles;
  }catch(error){
    await Promise.all([...handles.values()].map(shape=>releaseOcctShape(shape).catch(()=>undefined)));
    throw error;
  }
}

/** Create a native OCCT compound from one or more B-rep components. */
export async function makeOcctCompound(shapes:ShapeHandle[]):Promise<ShapeHandle> {
  if(!shapes.length)throw new Error('An assembly compound requires at least one component shape.');
  return (await getOcctWorker()).kernel.makeCompound(shapes);
}
export async function scaleOcctShape(shape:ShapeHandle,factor:number,center:{x:number;y:number;z:number}={x:0,y:0,z:0}):Promise<ShapeHandle> {
  if(!Number.isFinite(factor)||factor<=0||![center.x,center.y,center.z].every(Number.isFinite))throw new Error('Scale factor must be positive and the scale centre finite.');
  return (await getOcctWorker()).kernel.scale(shape,{x:toKernelLength(center.x),y:toKernelLength(center.y),z:toKernelLength(center.z)},factor);
}
export async function mirrorOcctShape(shape:ShapeHandle,point:{x:number;y:number;z:number},normal:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(![point.x,point.y,point.z,normal.x,normal.y,normal.z].every(Number.isFinite)||Math.hypot(normal.x,normal.y,normal.z)<=1e-12)throw new Error('Mirror plane must have a finite point and non-zero normal.');
  return (await getOcctWorker()).kernel.mirror(shape,{x:toKernelLength(point.x),y:toKernelLength(point.y),z:toKernelLength(point.z)},normal);
}
export type OcctTechnicalDrawingOptions=Readonly<{width?:number;height?:number;padding?:number;deflectionMm?:number}>;
/** Generate four true OCCT hidden-line projections on the worker and compose a drawing-sheet SVG. */
export async function renderOcctTechnicalDrawing(shape:ShapeHandle,options:OcctTechnicalDrawingOptions={}):Promise<string> {
  const width=options.width??360,height=options.height??260,padding=options.padding??18,deflection=options.deflectionMm??1;
  if(![width,height,padding,deflection].every(Number.isFinite)||width<120||height<120||padding<4||deflection<=0)throw new Error('Technical drawing dimensions and deflection must be valid positive values.');
  const worker=await getOcctWorker(),kernel=worker.kernel,info=await inspectOcctShape(shape);
  const views=[
    {name:'FRONT',direction:{x:0,y:-1,z:0},xAxis:{x:1,y:0,z:0}},
    {name:'TOP',direction:{x:0,y:0,z:1},xAxis:{x:1,y:0,z:0}},
    {name:'RIGHT',direction:{x:1,y:0,z:0},xAxis:{x:0,y:1,z:0}},
    {name:'ISOMETRIC',direction:{x:1/Math.sqrt(3),y:1/Math.sqrt(3),z:1/Math.sqrt(3)},xAxis:{x:-1/Math.sqrt(2),y:1/Math.sqrt(2),z:0}},
  ];
  type Line=number[];type Projected={visible:Line[];hidden:Line[]};
  const projected:Projected[]=[];
  for(const view of views){
    const result=await kernel.projectEdges(shape,{x:0,y:0,z:0},view.direction,view.xAxis);
    const visible:Line[]=[],hidden:Line[]=[];
    try{
      for(const [field,target] of [['visibleOutline',visible],['visibleSmooth',visible],['visibleSharp',visible],['hiddenOutline',hidden],['hiddenSmooth',hidden],['hiddenSharp',hidden]] as const){
        const handle=result[field];
        if(Number(handle)===0)continue;
        const edgeData=await kernel.wireframe(handle,deflection);
        for(let g=0;g<edgeData.edgeGroups.length;g+=3){
          const start=edgeData.edgeGroups[g],count=edgeData.edgeGroups[g+1],line:Line=[];
          for(let i=0;i<count;i+=3)line.push(edgeData.points[start+i],edgeData.points[start+i+1]);
          if(line.length>=4)target.push(line);
        }
      }
    }finally{
      for(const field of ['visibleOutline','visibleSmooth','visibleSharp','hiddenOutline','hiddenSmooth','hiddenSharp'] as const){
        const handle=result[field];if(Number(handle)!==0)await kernel.release(handle);
      }
    }
    projected.push({visible,hidden});
  }
  const panel=(data:Projected,label:string,x:number,y:number):string=>{
    const all=[...data.visible,...data.hidden].flat();
    if(!all.length)return '<g transform="translate('+x+' '+y+')"><rect width="'+width+'" height="'+height+'" fill="white" stroke="#9aa8a4"/><text x="'+(width/2)+'" y="'+(height/2)+'" text-anchor="middle" fill="#9aa8a4">No projected edges</text><text x="10" y="18" fill="#24332f" font-size="12">'+label+'</text></g>';
    const xs=all.filter((_,i)=>i%2===0),ys=all.filter((_,i)=>i%2===1),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const sx=(width-padding*2)/Math.max(maxX-minX,1e-6),sy=(height-padding*2-18)/Math.max(maxY-minY,1e-6),scale=Math.min(sx,sy);
    const ox=(width-(maxX-minX)*scale)/2-minX*scale,oy=(height-(maxY-minY)*scale)/2+maxY*scale;
    const path=(lines:Line[])=>lines.map(line=>line.reduce((d,value,index)=>d+(index%2===0?(index===0?'M':'L')+(ox+value*scale).toFixed(2)+' '+(oy-line[index+1]*scale).toFixed(2):''),'')).join(' ');
    return '<g transform="translate('+x+' '+y+')"><rect width="'+width+'" height="'+height+'" fill="white" stroke="#9aa8a4"/><text x="10" y="17" fill="#24332f" font-size="12" font-weight="600">'+label+'</text><path d="'+path(data.hidden)+'" fill="none" stroke="#8b9692" stroke-width="1" stroke-dasharray="4 3"/><path d="'+path(data.visible)+'" fill="none" stroke="#172522" stroke-width="1.2"/></g>';
  };
  const totalWidth=width*2+padding,totalHeight=height*2+padding+34;
  const dimension='X '+(info.bounds.xmax-info.bounds.xmin).toFixed(3)+' m  ·  Y '+(info.bounds.ymax-info.bounds.ymin).toFixed(3)+' m  ·  Z '+(info.bounds.zmax-info.bounds.zmin).toFixed(3)+' m';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+totalWidth+'" height="'+totalHeight+'" viewBox="0 0 '+totalWidth+' '+totalHeight+'"><rect width="100%" height="100%" fill="#f5f7f6"/>'+panel(projected[0],'FRONT',0,0)+panel(projected[1],'TOP',width+padding,0)+panel(projected[2],'RIGHT',0,height+padding)+panel(projected[3],'ISOMETRIC',width+padding,height+padding)+'<text x="8" y="'+(totalHeight-8)+'" font-size="11" fill="#34443f">'+dimension+'</text></svg>';
}

export async function releaseAllOcctShapes():Promise<void> {
  await (await getOcctWorker()).kernel.releaseAll();
}
