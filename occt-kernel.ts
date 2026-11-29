/**
 * Lazy, off-main-thread OpenCascade B-rep kernel adapter.
 * Project geometry uses metres; STEP import/export is normalized to metres.
 */
import wasmAssetUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import type { BoundingBox, Mesh, ShapeHandle, ShapeType, TessellateOptions } from 'occt-wasm';
import type { OcctWorker as OcctWorkerInstance } from 'occt-wasm/worker';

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
export async function getOcctWorker():Promise<OcctWorkerInstance> {
  if(worker)return worker;
  if(!workerPromise){
    workerPromise=import('occt-wasm/worker').then(async({OcctWorker})=>{
      const override=import.meta.env.VITE_OCCT_WASM_URL?.trim();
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
  return (await getOcctWorker()).makeBox(widthM,heightM,depthM);
}
export async function createOcctCylinder(radiusM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(radiusM,'Cylinder radius');positiveFinite(heightM,'Cylinder height');
  return (await getOcctWorker()).makeCylinder(radiusM,heightM);
}
export async function combineOcctShapes(operation:'fuse'|'cut'|'common',a:ShapeHandle,b:ShapeHandle):Promise<ShapeHandle> {
  const kernel=await getOcctWorker();
  if(operation==='fuse')return kernel.fuse(a,b);
  if(operation==='cut')return kernel.cut(a,b);
  return kernel.common(a,b);
}
export async function inspectOcctShape(shape:ShapeHandle):Promise<KernelShapeInfo> {
  const kernel=await getOcctWorker(),proxy=kernel.kernel;
  const [valid,type,bounds,volumeM3,surfaceAreaM2,vertexCount,edgeCount,wireCount,faceCount,shellCount,solidCount]=await Promise.all([
    proxy.isValid(shape),proxy.getShapeType(shape),proxy.getBoundingBox(shape,{precise:true}),
    proxy.getVolume(shape),proxy.getSurfaceArea(shape),
    proxy.subShapeCount(shape,'vertex'),proxy.subShapeCount(shape,'edge'),
    proxy.subShapeCount(shape,'wire'),proxy.subShapeCount(shape,'face'),
    proxy.subShapeCount(shape,'shell'),proxy.subShapeCount(shape,'solid'),
  ]);
  return {shape,valid,type,bounds,volumeM3,surfaceAreaM2,vertexCount,edgeCount,wireCount,faceCount,shellCount,solidCount};
}
export async function tessellateOcctShape(shape:ShapeHandle,options:TessellateOptions={linearDeflection:0.001,angularDeflection:0.1}):Promise<Mesh> {
  return (await getOcctWorker()).tessellate(shape,options);
}
export async function getOcctSubShapes(shape:ShapeHandle,type:'vertex'|'edge'|'wire'|'face'|'shell'|'solid'):Promise<ShapeHandle[]> {
  return (await getOcctWorker()).kernel.getSubShapes(shape,type);
}
export async function exportOcctStep(shape:ShapeHandle):Promise<string> {
  return (await getOcctWorker()).exportStep(shape,{unit:'m',schema:'AP214'});
}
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
  positiveFinite(radiusM,'Sphere radius');return (await getOcctWorker()).makeSphere(radiusM);
}
export async function createOcctCone(bottomRadiusM:number,topRadiusM:number,heightM:number):Promise<ShapeHandle> {
  positiveFinite(bottomRadiusM,'Cone bottom radius');if(!Number.isFinite(topRadiusM)||topRadiusM<0)throw new Error('Cone top radius must be finite and non-negative.');
  positiveFinite(heightM,'Cone height');return (await getOcctWorker()).makeCone(bottomRadiusM,topRadiusM,heightM);
}
export async function createOcctTorus(majorRadiusM:number,minorRadiusM:number):Promise<ShapeHandle> {
  positiveFinite(majorRadiusM,'Torus major radius');positiveFinite(minorRadiusM,'Torus minor radius');
  return (await getOcctWorker()).makeTorus(majorRadiusM,minorRadiusM);
}
export async function createOcctEllipsoid(rxM:number,ryM:number,rzM:number):Promise<ShapeHandle> {
  positiveFinite(rxM,'Ellipsoid X radius');positiveFinite(ryM,'Ellipsoid Y radius');positiveFinite(rzM,'Ellipsoid Z radius');
  return (await getOcctWorker()).makeEllipsoid(rxM,ryM,rzM);
}
export async function splitOcctShape(shape:ShapeHandle,tools:ShapeHandle[]):Promise<ShapeHandle> {
  if(!tools.length)throw new Error('At least one splitting tool is required.');
  return (await getOcctWorker()).split(shape,tools);
}
export async function sectionOcctShape(a:ShapeHandle,b:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).section(a,b);
}
export async function sectionOcctPlane(shape:ShapeHandle,origin:{x:number;y:number;z:number},normal:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(![origin.x,origin.y,origin.z,normal.x,normal.y,normal.z].every(Number.isFinite))throw new Error('Section plane vectors must be finite.');
  if(Math.hypot(normal.x,normal.y,normal.z)<=1e-12)throw new Error('Section plane normal must be non-zero.');
  return (await getOcctWorker()).sectionPlane(shape,origin,normal);
}
export async function extrudeOcctShape(shape:ShapeHandle,vector:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(![vector.x,vector.y,vector.z].every(Number.isFinite)||Math.hypot(vector.x,vector.y,vector.z)<=1e-12)throw new Error('Extrusion vector must be finite and non-zero.');
  return (await getOcctWorker()).extrude(shape,vector.x,vector.y,vector.z);
}
export async function revolveOcctShape(shape:ShapeHandle,point:{x:number;y:number;z:number},direction:{x:number;y:number;z:number},angleRadians:number):Promise<ShapeHandle> {
  if(![point.x,point.y,point.z,direction.x,direction.y,direction.z,angleRadians].every(Number.isFinite))throw new Error('Revolution parameters must be finite.');
  if(Math.hypot(direction.x,direction.y,direction.z)<=1e-12||angleRadians===0||Math.abs(angleRadians)>Math.PI*2)throw new Error('Revolution requires a non-zero axis and an angle no greater than one full turn.');
  return (await getOcctWorker()).revolve(shape,{point,direction},angleRadians);
}
export async function repairOcctShape(shape:ShapeHandle):Promise<ShapeHandle> {
  return (await getOcctWorker()).kernel.fixShape(shape);
}
export async function importOcctStl(data:string|ArrayBuffer|Uint8Array):Promise<ShapeHandle> {
  return (await getOcctWorker()).importStl(data);
}
export async function exportOcctStl(shape:ShapeHandle,linearDeflection=0.001):Promise<string> {
  positiveFinite(linearDeflection,'STL linear deflection');
  return (await getOcctWorker()).exportStl(shape,linearDeflection,true);
}
export async function serializeOcctBrep(shape:ShapeHandle):Promise<string> {
  return (await getOcctWorker()).toBREP(shape);
}
export async function deserializeOcctBrep(data:string):Promise<ShapeHandle> {
  if(!data.trim())throw new Error('B-rep serialization data cannot be empty.');
  return (await getOcctWorker()).fromBREP(data);
}
export async function releaseAllOcctShapes():Promise<void> {
  await (await getOcctWorker()).releaseAll();
}
