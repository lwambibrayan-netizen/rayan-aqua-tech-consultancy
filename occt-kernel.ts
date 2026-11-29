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
