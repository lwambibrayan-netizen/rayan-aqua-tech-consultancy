import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>{
  let id=0;
  const shape=()=>({id:++id});
  const kernel={
    translate:vi.fn(async()=>shape()),rotate:vi.fn(async()=>shape()),cut:vi.fn(async()=>shape()),
    common:vi.fn(async()=>shape()),fuse:vi.fn(async()=>shape()),
  };
  return {shape,kernel,createOcctBox:vi.fn(async()=>shape()),createOcctCylinder:vi.fn(async()=>shape()),
    inspectOcctShape:vi.fn(async()=>({valid:true,solidCount:1,volumeM3:0.01,bounds:{xmin:0,xmax:1.2,ymin:0,ymax:0.6,zmin:0,zmax:0.002}})),
    releaseOcctShape:vi.fn(async()=>undefined),getOcctWorker:vi.fn(async()=>({kernel})),toKernelLength:(value:number)=>value*1000};
});
vi.mock('../occt-kernel',()=>mocks);
import { createOcctSheetMetalBaseFlange, createOcctSheetMetalFlatPattern } from '../occt-sheet-metal';

describe('OpenCascade sheet-metal B-rep construction',()=>{
  beforeEach(()=>{vi.clearAllMocks();});
  const spec={lengthM:1.2,widthM:0.6,thicknessM:0.002,insideRadiusM:0.002,flangeHeightM:0.08,kFactor:0.42};
  it('builds a quarter-radius flange using OCCT trim, cylinder, common and fuse operations',async()=>{
    const result=await createOcctSheetMetalBaseFlange(spec);
    expect(result).toBeTruthy();
    expect(mocks.kernel.rotate).toHaveBeenCalledTimes(2);
    expect(mocks.kernel.cut).toHaveBeenCalledTimes(2);
    expect(mocks.kernel.common).toHaveBeenCalledTimes(1);
    expect(mocks.kernel.fuse).toHaveBeenCalledTimes(2);
    expect(mocks.inspectOcctShape).toHaveBeenCalledTimes(2);
  });
  it('creates the flat pattern using calculated bend allowance',async()=>{
    await createOcctSheetMetalFlatPattern(spec);
    const allowance=Math.PI/2*(spec.insideRadiusM+spec.kFactor*spec.thicknessM);
    const flatLength=spec.lengthM-(spec.insideRadiusM+spec.thicknessM)+spec.flangeHeightM+allowance;
    expect(mocks.createOcctBox).toHaveBeenCalledWith(flatLength,spec.widthM,spec.thicknessM);
  });
});
