import type { ShapeHandle } from 'occt-wasm';
import { createOcctBox, createOcctCylinder, inspectOcctShape, releaseOcctShape, toKernelLength, getOcctWorker } from './occt-kernel';

export type SheetMetalSpec = Readonly<{
  lengthM:number;widthM:number;thicknessM:number;insideRadiusM:number;flangeHeightM:number;kFactor:number;
}>;
export function calculateSheetMetalBendAllowance(thicknessM:number,insideRadiusM:number,angleDeg:number,kFactor:number):number {
  if(!Number.isFinite(thicknessM)||thicknessM<=0)throw new Error('Sheet thickness must be positive.');
  if(!Number.isFinite(insideRadiusM)||insideRadiusM<0)throw new Error('Inside bend radius cannot be negative.');
  if(!Number.isFinite(angleDeg)||angleDeg<=0||angleDeg>180)throw new Error('Bend angle must be greater than 0 and no more than 180 degrees.');
  if(!Number.isFinite(kFactor)||kFactor<0||kFactor>1)throw new Error('K-factor must be between 0 and 1.');
  return angleDeg*Math.PI/180*(insideRadiusM+kFactor*thicknessM);
}

async function addQuarterBend(base:ShapeHandle,widthM:number,thicknessM:number,insideRadiusM:number,flangeHeightM:number):Promise<ShapeHandle> {
  const info=await inspectOcctShape(base);
  if(!info.valid||info.solidCount<1)throw new Error('Sheet-metal flange requires a valid OCCT solid plate.');
  const b=info.bounds,actualThickness=b.zmax-b.zmin;
  if(Math.abs(actualThickness-thicknessM)>Math.max(1e-5,thicknessM*0.02))throw new Error('Sheet-metal flange thickness must match the plate Z thickness.');
  if(Math.abs((b.ymax-b.ymin)-widthM)>Math.max(1e-5,widthM*0.02))throw new Error('Sheet-metal flange width must match the plate Y span.');
  const cx=b.xmin+insideRadiusM+thicknessM,cz=b.zmin+insideRadiusM+thicknessM;
  if(cx>=b.xmax)throw new Error('The plate is too short for the selected inside bend radius and thickness.');
  const worker=await getOcctWorker(),kernel=worker.kernel;
  const intermediates:ShapeHandle[]=[];
  const keep=(shape:ShapeHandle)=>{intermediates.push(shape);return shape;};
  let result:ShapeHandle|null=null;
  try {
    const trim=keep(await createOcctBox(insideRadiusM+thicknessM,widthM,thicknessM));
    const trimPlaced=keep(await kernel.translate(trim,toKernelLength(b.xmin),toKernelLength(b.ymin),toKernelLength(b.zmin)));
    const trimmed=keep(await kernel.cut(base,trimPlaced));
    const outer=keep(await createOcctCylinder(insideRadiusM+thicknessM,widthM));
    const inner=keep(await createOcctCylinder(Math.max(insideRadiusM,thicknessM*0.05),widthM));
    const axis={point:{x:0,y:0,z:0},direction:{x:1,y:0,z:0}};
    const outerRotated=keep(await kernel.rotate(outer,axis,-Math.PI/2));
    const innerRotated=keep(await kernel.rotate(inner,axis,-Math.PI/2));
    const outerPlaced=keep(await kernel.translate(outerRotated,toKernelLength(cx),toKernelLength(b.ymin),toKernelLength(cz)));
    const innerPlaced=keep(await kernel.translate(innerRotated,toKernelLength(cx),toKernelLength(b.ymin),toKernelLength(cz)));
    const annulus=keep(await kernel.cut(outerPlaced,innerPlaced));
    const clip=keep(await createOcctBox(insideRadiusM+thicknessM,widthM,insideRadiusM+thicknessM));
    const clipPlaced=keep(await kernel.translate(clip,toKernelLength(b.xmin),toKernelLength(b.ymin),toKernelLength(b.zmin)));
    const bend=keep(await kernel.common(annulus,clipPlaced));
    const wall=keep(await createOcctBox(thicknessM,widthM,flangeHeightM));
    const wallPlaced=keep(await kernel.translate(wall,toKernelLength(b.xmin),toKernelLength(b.ymin),toKernelLength(cz)));
    const withBend=keep(await kernel.fuse(trimmed,bend));
    result=await kernel.fuse(withBend,wallPlaced);
    const checked=await inspectOcctShape(result);
    if(!checked.valid||checked.solidCount<1||checked.volumeM3<=0)throw new Error('OpenCascade could not create a valid sheet-metal flange from the selected plate.');
    return result;
  }catch(error){if(result)await releaseOcctShape(result).catch(()=>undefined);throw error;}
  finally{await Promise.all(intermediates.filter(shape=>shape!==result).map(shape=>releaseOcctShape(shape).catch(()=>undefined)));}
}

export async function createOcctSheetMetalBaseFlange(spec:SheetMetalSpec):Promise<ShapeHandle> {
  const {lengthM,widthM,thicknessM,insideRadiusM,flangeHeightM,kFactor}=spec;
  if(!Number.isFinite(lengthM)||lengthM<=insideRadiusM+thicknessM)throw new Error('Base-flange length must exceed the bend radius plus sheet thickness.');
  if(!Number.isFinite(widthM)||widthM<=0)throw new Error('Base-flange width must be positive.');
  if(!Number.isFinite(flangeHeightM)||flangeHeightM<=0)throw new Error('Flange height must be positive.');
  calculateSheetMetalBendAllowance(thicknessM,insideRadiusM,90,kFactor);
  const plate=await createOcctBox(lengthM,widthM,thicknessM);
  try{return await addQuarterBend(plate,widthM,thicknessM,insideRadiusM,flangeHeightM);}
  finally{await releaseOcctShape(plate).catch(()=>undefined);}
}

export async function createOcctSheetMetalEdgeFlange(base:ShapeHandle,spec:SheetMetalSpec):Promise<ShapeHandle> {
  calculateSheetMetalBendAllowance(spec.thicknessM,spec.insideRadiusM,90,spec.kFactor);
  return addQuarterBend(base,spec.widthM,spec.thicknessM,spec.insideRadiusM,spec.flangeHeightM);
}

export async function createOcctSheetMetalFlatPattern(spec:SheetMetalSpec):Promise<ShapeHandle> {
  const bendAllowance=calculateSheetMetalBendAllowance(spec.thicknessM,spec.insideRadiusM,90,spec.kFactor);
  const straightBase=spec.lengthM-(spec.insideRadiusM+spec.thicknessM);
  const flatLength=straightBase+spec.flangeHeightM+bendAllowance;
  if(!Number.isFinite(flatLength)||flatLength<=0)throw new Error('Calculated flat pattern length is not positive. Check the sheet-metal dimensions.');
  return createOcctBox(flatLength,spec.widthM,spec.thicknessM);
}
