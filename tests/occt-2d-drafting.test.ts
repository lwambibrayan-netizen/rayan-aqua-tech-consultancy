import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EdgeData, ShapeHandle } from 'occt-wasm';

const { getOcctWorker } = vi.hoisted(() => ({ getOcctWorker: vi.fn() }));
vi.mock('../occt-kernel', () => ({ getOcctWorker }));

import { buildOcct2DGeometry, type Occt2DEntity } from '../occt-2d-drafting';

describe('OCCT 2D drafting geometry adapter', () => {
  const edgeData: EdgeData = {
    points: new Float32Array([0, 0, 0, 1000, 0, 0, 1000, 1000, 0]),
    edgeGroups: new Int32Array([0, 3, 11]),
    pointCount: 9,
    edgeCount: 1,
  };
  const kernel = {
    makeLineEdge: vi.fn(async () => 21 as ShapeHandle),
    makeCircleEdge: vi.fn(async () => 22 as ShapeHandle),
    makeArcEdge: vi.fn(async (_start: { x: number; y: number; z: number }, _middle: { x: number; y: number; z: number }, _end: { x: number; y: number; z: number }) => 23 as ShapeHandle),
    makeEllipseEdge: vi.fn(async () => 24 as ShapeHandle),
    rotate: vi.fn(async () => 25 as ShapeHandle),
    makeCompound: vi.fn(async () => 30 as ShapeHandle),
    wireframe: vi.fn(async () => edgeData),
    release: vi.fn(async () => undefined),
  };
  const worker = { kernel };

  beforeEach(() => {
    vi.clearAllMocks();
    getOcctWorker.mockResolvedValue(worker);
  });

  it('creates analytic OCCT line edges in millimetres from metre drawing coordinates', async () => {
    const entities: Occt2DEntity[] = [{
      id: 'pipe-axis', type: 'line', points: [{ x: 1.25, y: -0.5 }, { x: 4.25, y: 2.5 }],
    }];
    const result = await buildOcct2DGeometry(entities);
    expect(kernel.makeLineEdge).toHaveBeenCalledWith(
      { x: 1250, y: -500, z: 0 }, { x: 4250, y: 2500, z: 0 },
    );
    expect(kernel.makeCompound).toHaveBeenCalledWith([21]);
    expect(result.shape).toBe(30);
    expect(result.edgePaths[0]).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]);
    expect(result.edgeCount).toBe(1);
    await result.release();
    expect(kernel.release).toHaveBeenCalledWith(30);
  });

  it('creates a true circular edge and four independent rectangle edges', async () => {
    await buildOcct2DGeometry([{ id: 'c1', type: 'circle', center: { x: 2, y: 3 }, radius: 0.4 }]);
    expect(kernel.makeCircleEdge).toHaveBeenCalledWith(
      { x: 2000, y: 3000, z: 0 }, { x: 0, y: 0, z: 1 }, 400,
    );
    kernel.makeLineEdge.mockClear();
    await buildOcct2DGeometry([{ id: 'r1', type: 'rect', points: [{ x: 0, y: 0 }, { x: 2, y: 1 }] }]);
    expect(kernel.makeLineEdge).toHaveBeenCalledTimes(4);
  });

  it('builds analytic OCCT arcs and converts positive and negative polyline bulges', async () => {
    await buildOcct2DGeometry([{ id: 'arc', type: 'arc', center: { x: 0, y: 0 }, radius: 2, startAngle: 0, endAngle: Math.PI / 2 }]);
    expect(kernel.makeArcEdge).toHaveBeenCalledTimes(1);
    const explicitArc = kernel.makeArcEdge.mock.calls[0]!;
    expect(explicitArc[0]).toEqual({ x: 2000, y: 0, z: 0 });
    expect(explicitArc[1].x).toBeCloseTo(1414.21356);
    expect(explicitArc[1].y).toBeCloseTo(1414.21356);
    expect(explicitArc[2].x).toBeCloseTo(0);
    expect(explicitArc[2].y).toBeCloseTo(2000);
    kernel.makeArcEdge.mockClear();
    await buildOcct2DGeometry([{ id: 'bulged', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }], bulges: [1, -1] }]);
    expect(kernel.makeArcEdge).toHaveBeenCalledTimes(2);
    expect(kernel.makeLineEdge).not.toHaveBeenCalled();
    const calls = kernel.makeArcEdge.mock.calls;
    const firstBulgeArc = calls[0]!;
    const secondBulgeArc = calls[1]!;
    expect(firstBulgeArc[0]).toEqual({ x: 0, y: 0, z: 0 });
    expect(firstBulgeArc[2]).toEqual({ x: 2000, y: 0, z: 0 });
    expect(secondBulgeArc[0]).toEqual({ x: 2000, y: 0, z: 0 });
    expect(secondBulgeArc[2]).toEqual({ x: 4000, y: 0, z: 0 });
    expect(firstBulgeArc[1].y).toBeLessThan(0);
    expect(secondBulgeArc[1].y).toBeGreaterThan(0);
  });

  it('creates rotated ellipses as native analytic OCCT edges',async()=>{
    const result=await buildOcct2DGeometry([{id:'ellipse',type:'ellipse',center:{x:1,y:2},majorRadius:4,minorRadius:2,rotationRad:Math.PI/4}]);
    expect(kernel.makeEllipseEdge).toHaveBeenCalledWith({x:1000,y:2000,z:0},{x:0,y:0,z:1},4000,2000);
    expect(kernel.rotate).toHaveBeenCalledWith(24,{point:{x:1000,y:2000,z:0},direction:{x:0,y:0,z:1}},Math.PI/4);
    expect(result.edgeCount).toBe(1);
    expect(kernel.release).toHaveBeenCalledWith(24);
    await result.release();
  });

  it('rejects zero-length geometry and malformed arc parameters', async () => {
    await expect(buildOcct2DGeometry([
      { id: 'bad', type: 'line', points: [{ x: 1, y: 1 }, { x: 1, y: 1 }] },
    ])).rejects.toThrow(/Zero-length/);
    await expect(buildOcct2DGeometry([
      { id: 'bad-arc', type: 'arc', center: { x: 0, y: 0 }, radius: 1, startAngle: 0, endAngle: Math.PI * 2 },
    ])).rejects.toThrow(/less than one full revolution/);
  });

  it('releases partially built geometry when OCCT reports a failure', async () => {
    kernel.wireframe.mockRejectedValueOnce(new Error('tessellation failed'));
    await expect(buildOcct2DGeometry([
      { id: 'l1', type: 'line', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
    ])).rejects.toThrow('tessellation failed');
    expect(kernel.release).toHaveBeenCalledWith(30);
    expect(kernel.release).toHaveBeenCalledWith(21);
  });
});
