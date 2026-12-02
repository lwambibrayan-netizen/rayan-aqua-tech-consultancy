import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>{
  const worker={
    makeBox:vi.fn(),makeCylinder:vi.fn(),makeSphere:vi.fn(),makeCone:vi.fn(),makeTorus:vi.fn(),makeEllipsoid:vi.fn(),
    fuse:vi.fn(),cut:vi.fn(),common:vi.fn(),split:vi.fn(),section:vi.fn(),sectionPlane:vi.fn(),extrude:vi.fn(),revolve:vi.fn(),
    exportStl:vi.fn(),importStl:vi.fn(),toBREP:vi.fn(),fromBREP:vi.fn(),releaseAll:vi.fn(),
    tessellate:vi.fn(),exportStep:vi.fn(),importStep:vi.fn(),release:vi.fn(),terminate:vi.fn(),
    kernel:{
      isValid:vi.fn(),getShapeType:vi.fn(),getBoundingBox:vi.fn(),getVolume:vi.fn(),getSurfaceArea:vi.fn(),
      subShapeCount:vi.fn(),getSubShapes:vi.fn(),fixShape:vi.fn(),makeSphere:vi.fn(),makeCone:vi.fn(),makeTorus:vi.fn(),makeEllipsoid:vi.fn(),
      split:vi.fn(),section:vi.fn(),sectionPlane:vi.fn(),extrude:vi.fn(),revolve:vi.fn(),importStl:vi.fn(),exportStl:vi.fn(),toBREP:vi.fn(),fromBREP:vi.fn(),releaseAll:vi.fn(),
    },
  };
  return {worker,spawn:vi.fn(async()=>worker)};
});
vi.mock('occt-wasm/worker',()=>({OcctWorker:{spawn:mocks.spawn}}));

import {
  combineOcctShapes,createOcctBox,createOcctCone,createOcctCylinder,createOcctEllipsoid,createOcctSphere,createOcctTorus,
  deserializeOcctBrep,exportOcctStl,exportOcctStep,extrudeOcctShape,getOcctWorker,importOcctStl,importOcctStep,
  inspectOcctShape,releaseAllOcctShapes,releaseOcctShape,repairOcctShape,revolveOcctShape,runOcctSafely,sectionOcctPlane,
  sectionOcctShape,serializeOcctBrep,splitOcctShape,terminateOcctWorker,tessellateOcctShape,
} from '../occt-kernel';

describe('OpenCascade B-rep adapter',()=>{
  beforeEach(()=>{
    terminateOcctWorker();vi.clearAllMocks();
    mocks.spawn.mockResolvedValue(mocks.worker as never);
    mocks.worker.makeBox.mockResolvedValue(11);
    mocks.worker.makeCylinder.mockResolvedValue(12);
    mocks.worker.kernel.makeSphere.mockResolvedValue(17);
    mocks.worker.kernel.makeCone.mockResolvedValue(18);
    mocks.worker.kernel.makeTorus.mockResolvedValue(19);
    mocks.worker.kernel.makeEllipsoid.mockResolvedValue(20);
    mocks.worker.fuse.mockResolvedValue(13);
    mocks.worker.cut.mockResolvedValue(14);
    mocks.worker.common.mockResolvedValue(15);
    mocks.worker.kernel.split.mockResolvedValue(21);
    mocks.worker.kernel.section.mockResolvedValue(22);
    mocks.worker.kernel.sectionPlane.mockResolvedValue(23);
    mocks.worker.kernel.extrude.mockResolvedValue(24);
    mocks.worker.kernel.revolve.mockResolvedValue(25);
    mocks.worker.kernel.exportStl.mockResolvedValue('solid mesh');
    mocks.worker.kernel.importStl.mockResolvedValue(26);
    mocks.worker.kernel.toBREP.mockResolvedValue('BREP');
    mocks.worker.kernel.fromBREP.mockResolvedValue(27);
    mocks.worker.kernel.releaseAll.mockResolvedValue(undefined);
    mocks.worker.kernel.fixShape.mockResolvedValue(28);
    mocks.worker.tessellate.mockResolvedValue({positions:new Float32Array([1000,0,0]),normals:new Float32Array([0,0,1]),indices:new Uint32Array([0])});
    mocks.worker.exportStep.mockResolvedValue('ISO-10303-21;');
    mocks.worker.importStep.mockResolvedValue(16);
    mocks.worker.release.mockResolvedValue(undefined);
    mocks.worker.kernel.isValid.mockResolvedValue(true);
    mocks.worker.kernel.getShapeType.mockResolvedValue('solid');
    mocks.worker.kernel.getBoundingBox.mockResolvedValue({xmin:0,ymin:0,zmin:0,xmax:2000,ymax:3000,zmax:4000});
    mocks.worker.kernel.getVolume.mockResolvedValue(24_000_000_000);
    mocks.worker.kernel.getSurfaceArea.mockResolvedValue(52_000_000);
    mocks.worker.kernel.subShapeCount.mockResolvedValue(6);
  });
  it('starts one worker lazily and reuses it',async()=>{
    const first=await getOcctWorker(),second=await getOcctWorker();
    expect(first).toBe(second);expect(mocks.spawn).toHaveBeenCalledTimes(1);
  });
  it('validates primitive dimensions before creating real B-rep shapes',async()=>{
    expect(await createOcctBox(2,3,4)).toBe(11);
    expect(await createOcctCylinder(0.5,4)).toBe(12);
    expect(mocks.worker.makeCylinder).toHaveBeenCalledWith(500,4000);
    expect(mocks.worker.makeBox).toHaveBeenCalledWith(2000,3000,4000);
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
    expect([...mesh.positions]).toEqual([1,0,0]);
    expect(mocks.worker.tessellate).toHaveBeenCalledWith(11,{linearDeflection:1,angularDeflection:0.1});
    expect(await exportOcctStep(11 as never)).toContain('ISO-10303');
    expect(mocks.worker.exportStep).toHaveBeenCalledWith(11,{unit:'mm',schema:'AP214'});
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

  it('creates sphere cone torus and ellipsoid primitives with parameter checks',async()=>{
    expect(await createOcctSphere(2)).toBe(17);
    expect(mocks.worker.kernel.makeSphere).toHaveBeenCalledWith(2000);
    expect(await createOcctCone(2,0.5,4)).toBe(18);
    expect(mocks.worker.kernel.makeCone).toHaveBeenCalledWith(2000,500,4000);
    expect(await createOcctTorus(3,1)).toBe(19);
    expect(mocks.worker.kernel.makeTorus).toHaveBeenCalledWith(3000,1000);
    expect(await createOcctEllipsoid(2,3,4)).toBe(20);
    expect(mocks.worker.kernel.makeEllipsoid).toHaveBeenCalledWith(2000,3000,4000);
    await expect(createOcctCone(2,-1,4)).rejects.toThrow(/non-negative/);
    await expect(createOcctTorus(0,1)).rejects.toThrow(/greater than zero/);
    await expect(createOcctTorus(1,2)).rejects.toThrow(/must exceed/);
  });
  it('exposes B-rep split section extrusion revolution and repair operations',async()=>{
    expect(await splitOcctShape(11 as never,[12 as never])).toBe(21);
    expect(await sectionOcctShape(11 as never,12 as never)).toBe(22);
    expect(await sectionOcctPlane(11 as never,{x:1,y:2,z:3},{x:0,y:0,z:1})).toBe(23);
    expect(mocks.worker.kernel.sectionPlane).toHaveBeenCalledWith(11,{x:1000,y:2000,z:3000},{x:0,y:0,z:1});
    expect(await extrudeOcctShape(11 as never,{x:0,y:0,z:2})).toBe(24);
    expect(mocks.worker.kernel.extrude).toHaveBeenCalledWith(11,0,0,2000);
    expect(await revolveOcctShape(11 as never,{x:1,y:2,z:3},{x:0,y:0,z:1},Math.PI)).toBe(25);
    expect(mocks.worker.kernel.revolve).toHaveBeenCalledWith(11,{point:{x:1000,y:2000,z:3000},direction:{x:0,y:0,z:1}},Math.PI);
    expect(await repairOcctShape(11 as never)).toBe(28);
    await expect(sectionOcctPlane(11 as never,{x:0,y:0,z:0},{x:0,y:0,z:0})).rejects.toThrow(/non-zero/);
    await expect(extrudeOcctShape(11 as never,{x:0,y:0,z:0})).rejects.toThrow(/non-zero/);
  });
  it('imports and exports STL and native B-rep serialization',async()=>{
    expect(await exportOcctStl(11 as never)).toBe('solid mesh');
    expect(mocks.worker.kernel.exportStl).toHaveBeenCalledWith(11,1,true);
    expect(await importOcctStl('STL')).toBe(26);
    expect(await serializeOcctBrep(11 as never)).toBe('BREP');
    expect(await deserializeOcctBrep('BREP')).toBe(27);
    await expect(deserializeOcctBrep('  ')).rejects.toThrow(/cannot be empty/);
    await releaseAllOcctShapes();
    expect(mocks.worker.kernel.releaseAll).toHaveBeenCalledOnce();
  });

});
