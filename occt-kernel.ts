/**
 * Lazy, off-main-thread OpenCascade B-rep kernel adapter.
 * Project geometry uses metres; STEP import/export is normalized to metres.
 */
import wasmAssetUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import type { BoundingBox, Mesh, ShapeHandle, ShapeType, TessellateOptions } from 'occt-wasm';
import type { OcctWorker as OcctWorkerInstance } from 'occt-wasm/worker';

/** OCCT uses millimetres internally; the AquaCAD project model uses metres. */
export const OCCT_INTERNAL_UNITS_PER_METRE = 1000;
const toKernelLength=(metres:number)=>metres*OCCT_INTERNAL_UNITS_PER_METRE;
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
export async function combineOcctShapes(operation:'fuse'|'cut'|'common',a:ShapeHandle,b:ShapeHandle):Promise<ShapeHandle> {
  const kernel=await getOcctWorker();
  if(operation==='fuse')return kernel.fuse(a,b);
  if(operation==='cut')return kernel.cut(a,b);
  return kernel.common(a,b);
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
export async function extrudeOcctShape(shape:ShapeHandle,vector:{x:number;y:number;z:number}):Promise<ShapeHandle> {
  if(![vector.x,vector.y,vector.z].every(Number.isFinite)||Math.hypot(vector.x,vector.y,vector.z)<=1e-12)throw new Error('Extrusion vector must be finite and non-zero.');
  return (await getOcctWorker()).kernel.extrude(shape,toKernelLength(vector.x),toKernelLength(vector.y),toKernelLength(vector.z));
}
export async function revolveOcctShape(shape:ShapeHandle,point:{x:number;y:number;z:number},direction:{x:number;y:number;z:number},angleRadians:number):Promise<ShapeHandle> {
  if(![point.x,point.y,point.z,direction.x,direction.y,direction.z,angleRadians].every(Number.isFinite))throw new Error('Revolution parameters must be finite.');
  if(Math.hypot(direction.x,direction.y,direction.z)<=1e-12||angleRadians===0||Math.abs(angleRadians)>Math.PI*2)throw new Error('Revolution requires a non-zero axis and an angle no greater than one full turn.');
  return (await getOcctWorker()).kernel.revolve(shape,{point:{x:toKernelLength(point.x),y:toKernelLength(point.y),z:toKernelLength(point.z)},direction},angleRadians);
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
        case 'import-step': result=await importOcctStep(text(feature,'stepData'));break;
        case 'fuse': case 'cut': case 'common':
          result=await combineOcctShapes(feature.operation,inputs[0],inputs[1]);break;
        case 'extrude': result=await extrudeOcctShape(inputs[0],{x:number(feature,'vectorXM'),y:number(feature,'vectorYM'),z:number(feature,'vectorZM')});break;
        case 'revolve': result=await revolveOcctShape(inputs[0],{x:number(feature,'pointXM',0),y:number(feature,'pointYM',0),z:number(feature,'pointZM',0)},{x:number(feature,'axisXM',0),y:number(feature,'axisYM',0),z:number(feature,'axisZM',1)},number(feature,'angleRad'));break;
        case 'translate': result=await placeOcctShape(inputs[0],{tx:number(feature,'txM'),ty:number(feature,'tyM'),tz:number(feature,'tzM'),rx:0,ry:0,rz:0});break;
        case 'rotate': result=await placeOcctShape(inputs[0],{tx:0,ty:0,tz:0,rx:number(feature,'rxRad',0),ry:number(feature,'ryRad',0),rz:number(feature,'rzRad',0)});break;
        case 'scale': result=await scaleOcctShape(inputs[0],number(feature,'factor'),{x:number(feature,'centerXM',0),y:number(feature,'centerYM',0),z:number(feature,'centerZM',0)});break;
        case 'mirror': result=await mirrorOcctShape(inputs[0],{x:number(feature,'pointXM',0),y:number(feature,'pointYM',0),z:number(feature,'pointZM',0)},{x:number(feature,'normalXM',1),y:number(feature,'normalYM',0),z:number(feature,'normalZM',0)});break;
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
/** Generate true OCCT hidden-line orthographic/isometric drawing views as SVG. */
export async function renderOcctTechnicalDrawing(shape:ShapeHandle,options:MultiviewSvgOptions={}):Promise<string> {
  return (await getOcctWorker()).kernel.toMultiviewSVG(shape,{views:['front','top','right','iso'],showHidden:true,showLabels:true,showDimensions:true,...options});
}

export async function releaseAllOcctShapes():Promise<void> {
  await (await getOcctWorker()).kernel.releaseAll();
}
