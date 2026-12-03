/**
 * OCCT-backed 2D drawing geometry for AquaCAD.
 *
 * The V3/CADCraft-style shell remains the drafting UI and document owner.
 * This adapter creates exact OCCT edges in the XY plane (project units: metres;
 * OCCT kernel units: millimetres) and returns sampled edge paths for the
 * existing viewport renderer. It deliberately does not replace DXF/document
 * persistence or pretend that OCCT supplies a drafting UI.
 */
import type { EdgeData, ShapeHandle, Vec3 } from 'occt-wasm';
import { getOcctWorker } from './occt-kernel';

export type Occt2DPoint = Readonly<{ x: number; y: number }>;
export type Occt2DEntity =
  | Readonly<{ id: string; type: 'line'; points: readonly [Occt2DPoint, Occt2DPoint] }>
  | Readonly<{ id: string; type: 'circle'; center: Occt2DPoint; radius: number }>
  | Readonly<{ id: string; type: 'rect'; points: readonly [Occt2DPoint, Occt2DPoint] }>
  | Readonly<{ id: string; type: 'polyline'; points: readonly Occt2DPoint[]; closed?: boolean; bulges?: readonly number[] }>;

export type Occt2DGeometry = Readonly<{
  shape: ShapeHandle;
  /** One sampled XY path per OCCT edge, converted back to project metres. */
  edgePaths: readonly (readonly Occt2DPoint[])[];
  edgeCount: number;
  release: () => Promise<void>;
}>;

const MM_PER_METRE = 1000;
const toKernelPoint = (point: Occt2DPoint): Vec3 => ({
  x: point.x * MM_PER_METRE,
  y: point.y * MM_PER_METRE,
  z: 0,
});
const finitePoint = (point: Occt2DPoint, label: string) => {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error(label + ' coordinates must be finite.');
  }
};

function segmentsOf(entity: Occt2DEntity): Array<readonly [Occt2DPoint, Occt2DPoint]> {
  if (entity.type === 'line') return [[entity.points[0], entity.points[1]]];
  if (entity.type === 'circle' || entity.type === 'arc') return [];
  if (entity.type === 'rect') {
    const [a, b] = entity.points;
    return [
      [a, { x: b.x, y: a.y }],
      [{ x: b.x, y: a.y }, b],
      [b, { x: a.x, y: b.y }],
      [{ x: a.x, y: b.y }, a],
    ];
  }
  if ((entity.bulges ?? []).some(value => Math.abs(value) > 1e-12)) {
    throw new Error('OCCT 2D adapter does not yet accept bulged polyline segments; preserve them in the native drawing document until arc conversion is enabled.');
  }
  const segments: Array<readonly [Occt2DPoint, Occt2DPoint]> = [];
  for (let index = 0; index < entity.points.length - 1; index++) {
    segments.push([entity.points[index], entity.points[index + 1]]);
  }
  if (entity.closed && entity.points.length > 2) {
    segments.push([entity.points[entity.points.length - 1], entity.points[0]]);
  }
  return segments;
}

function pathsFromWireframe(data: EdgeData): Occt2DPoint[][] {
  const paths: Occt2DPoint[][] = [];
  for (let group = 0; group < data.edgeGroups.length; group += 3) {
    const start = data.edgeGroups[group];
    const count = data.edgeGroups[group + 1];
    const path: Occt2DPoint[] = [];
    for (let point = start; point < start + count; point++) {
      const offset = point * 3;
      path.push({
        x: data.points[offset] / MM_PER_METRE,
        y: data.points[offset + 1] / MM_PER_METRE,
      });
    }
    if (path.length) paths.push(path);
  }
  return paths;
}

/**
 * Builds an OCCT compound from real analytic edges. The caller owns the
 * returned geometry and must call release() when replacing/closing it.
 */
export async function buildOcct2DGeometry(entities: readonly Occt2DEntity[]): Promise<Occt2DGeometry> {
  if (!entities.length) throw new Error('Add at least one 2D entity before building OCCT geometry.');
  const worker = await getOcctWorker();
  const edges: ShapeHandle[] = [];
  let compound: ShapeHandle | null = null;
  try {
    for (const entity of entities) {
      if (!entity.id) throw new Error('Every 2D entity must have a stable drawing ID.');
      if (entity.type === 'circle') {
        finitePoint(entity.center, 'Circle centre');
        if (!Number.isFinite(entity.radius) || entity.radius <= 0) {
          throw new Error('Circle radius must be finite and greater than zero.');
        }
        edges.push(await worker.kernel.makeCircleEdge(toKernelPoint(entity.center), { x: 0, y: 0, z: 1 }, entity.radius * MM_PER_METRE));
        continue;
      }
      const segments = segmentsOf(entity);
      for (const [start, end] of segments) {
        finitePoint(start, 'Start point');
        finitePoint(end, 'End point');
        if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-12) {
          throw new Error('Zero-length 2D edges are not valid drawing geometry.');
        }
        edges.push(await worker.kernel.makeLineEdge(toKernelPoint(start), toKernelPoint(end)));
      }
    }
    if (!edges.length) throw new Error('The drawing contains no supported 2D edges.');
    const builtCompound = await worker.kernel.makeCompound(edges);
    compound = builtCompound;
    const sampled = await worker.kernel.wireframe(builtCompound, { deflection: 0.05 });
    const edgePaths = pathsFromWireframe(sampled);
    return {
      shape: builtCompound,
      edgePaths,
      edgeCount: sampled.edgeCount,
      release: async () => { await worker.kernel.release(builtCompound); },
    };
  } catch (error) {
    if (compound !== null) await worker.kernel.release(compound);
    throw error;
  } finally {
    await Promise.all(edges.map(edge => worker.kernel.release(edge).catch(() => undefined)));
  }
}
