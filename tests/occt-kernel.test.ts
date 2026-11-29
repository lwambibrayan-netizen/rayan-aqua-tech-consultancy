import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>{
  const worker={
    makeBox:vi.fn(),makeCylinder:vi.fn(),fuse:vi.fn(),cut:vi.fn(),common:vi.fn(),
    tessellate:vi.fn(),exportStep:vi.fn(),importStep:vi.fn(),release:vi.fn(),terminate:vi.fn(),
    kernel:{
      isValid:vi.fn(),getShapeType:vi.fn(),getBoundingBox:vi.fn(),getVolume:vi.fn(),getSurfaceArea:vi.fn(),
      subShapeCount:vi.fn(),getSubShapes:vi.fn(),
    },
  };
  return {worker,spawn:vi.fn(async()=>worker)};
});
vi.mock('occt-wasm/worker',()=>({OcctWorker:{spawn:mocks.spawn}}));

import {
  combineOcctShapes,createOcctBox,createOcctCylinder,exportOcctStep,getOcctWorker,
  importOcctStep,inspectOcctShape,releaseOcctShape,runOcctSafely,terminateOcctWorker,
  tessellateOcctShape,
} from '../occt-kernel';

describe('OpenCascade B-rep adapter',()=>{
  beforeEach(()=>{
    terminateOcctWorker();vi.clearAllMocks();
    mocks.spawn.mockResolvedValue(mocks.worker as never);
    mocks.worker.makeBox.mockResolvedValue(11);
    mocks.worker.makeCylinder.mockResolvedValue(12);
    mocks.worker.fuse.mockResolvedValue(13);
    mocks.worker.cut.mockResolvedValue(14);
    mocks.worker.common.mockResolvedValue(15);
    mocks.worker.tessellate.mockResolvedValue({positions:new Float32Array([0,0,0]),normals:new Float32Array([0,0,1]),indices:new Uint32Array([0])});
    mocks.worker.exportStep.mockResolvedValue('ISO-10303-21;');
    mocks.worker.importStep.mockResolvedValue(16);
    mocks.worker.release.mockResolvedValue(undefined);
    mocks.worker.kernel.isValid.mockResolvedValue(true);
    mocks.worker.kernel.getShapeType.mockResolvedValue('solid');
    mocks.worker.kernel.getBoundingBox.mockResolvedValue({xmin:0,ymin:0,zmin:0,xmax:2,ymax:3,zmax:4});
    mocks.worker.kernel.getVolume.mockResolvedValue(24);
    mocks.worker.kernel.getSurfaceArea.mockResolvedValue(52);
    mocks.worker.kernel.subShapeCount.mockResolvedValue(6);
  });
  it('starts one worker lazily and reuses it',async()=>{
    const first=await getOcctWorker(),second=await getOcctWorker();
    expect(first).toBe(second);expect(mocks.spawn).toHaveBeenCalledTimes(1);
  });
  it('validates primitive dimensions before creating real B-rep shapes',async()=>{
    expect(await createOcctBox(2,3,4)).toBe(11);
    expect(await createOcctCylinder(0.5,4)).toBe(12);
    expect(mocks.worker.makeBox).toHaveBeenCalledWith(2,3,4);
    await expect(createOcctBox(0,3,4)).rejects.toThrow(/greater than zero/);
  });
  it('runs fuse, cut and common boolean operations through the kernel',async()=>{
    expect(await combineOcctShapes('fuse',11 as never,12 as never)).toBe(13);
    expect(await combineOcctShapes('cut',11 as never,12 as never)).toBe(14);
    expect(await combineOcctShapes('common',11 as never,12 as never)).toBe(15);
  });
  it('inspects validity, bounds, measures and B-rep topology',async()=>{
    const info=await inspectOcctShape(11 as never);
    expect(info).toMatchObject({valid:true,type:'solid',volumeM3:24,surfaceAreaM2:52,vertexCount:6,edgeCount:6,wireCount:6,faceCount:6,shellCount:6,solidCount:6});
    expect(info.bounds.xmax).toBe(2);
    expect(info.bounds.ymax).toBe(3);
    expect(info.bounds.zmax).toBe(4);
  });
  it('tessellates, imports, exports and releases kernel shapes',async()=>{
    const mesh=await tessellateOcctShape(11 as never);
    expect(mesh.indices).toHaveLength(1);
    expect(await exportOcctStep(11 as never)).toContain('ISO-10303');
    expect(await importOcctStep('STEP')).toBe(16);
    await releaseOcctShape(11 as never);
    expect(mocks.worker.release).toHaveBeenCalledWith(11);
  });
  it('returns safe operation failures and terminates the worker',async()=>{
    const result=await runOcctSafely(async()=>{throw new Error('kernel fault');});
    expect(result).toEqual({ok:false,error:'kernel fault'});
    await getOcctWorker();terminateOcctWorker();
    expect(mocks.worker.terminate).toHaveBeenCalledOnce();
  });
});
