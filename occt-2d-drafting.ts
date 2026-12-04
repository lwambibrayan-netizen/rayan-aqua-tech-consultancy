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
  | Readonly<{ id: string; type: 'arc'; center: Occt2DPoint; radius: number; startAngle: number; endAngle: number }>
  | Readonly<{ id: string; type: 'ellipse'; center: Occt2DPoint; majorRadius: number; minorRadius: number; rotationRad: number }>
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
  if (entity.type === 'circle' || entity.type === 'arc' || entity.type === 'ellipse') return [];
  if (entity.type === 'rect') {
    const [a, b] = entity.points;
    return [
      [a, { x: b.x, y: a.y }],
      [{ x: b.x, y: a.y }, b],
      [b, { x: a.x, y: b.y }],
      [{ x: a.x, y: b.y }, a],
    ];
  }
  const segments: Array<readonly [Occt2DPoint, Occt2DPoint]> = [];
  const segmentCount = entity.closed ? entity.points.length : entity.points.length - 1;
  for (let index = 0; index < segmentCount; index++) {
    segments.push([entity.points[index], entity.points[(index + 1) % entity.points.length]]);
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
      if(entity.type==='ellipse'){
        finitePoint(entity.center,'Ellipse centre');
        if(![entity.majorRadius,entity.minorRadius,entity.rotationRad].every(Number.isFinite)||entity.majorRadius<=0||entity.minorRadius<=0||entity.minorRadius>entity.majorRadius)throw new Error('Ellipse radii must be finite, positive and ordered.');
        const center=toKernelPoint(entity.center);
        // occt-wasm exposes the analytic ellipse constructor on the kernel facade,
        // but the generated worker proxy type currently omits that facade method.
        // Keep the call strongly typed at this boundary instead of weakening the
        // whole worker proxy or replacing the analytic edge with sampled segments.
        const ellipseKernel = worker.kernel as typeof worker.kernel & {
          makeEllipseEdge: (center: Vec3, normal: Vec3, majorRadius: number, minorRadius: number) => Promise<ShapeHandle>;
        };
        const base=await ellipseKernel.makeEllipseEdge(center,{x:0,y:0,z:1},entity.majorRadius*MM_PER_METRE,entity.minorRadius*MM_PER_METRE);
        edges.push(base);
        if(Math.abs(entity.rotationRad)>1e-12){
          const rotated=await worker.kernel.rotate(base,{point:center,direction:{x:0,y:0,z:1}},entity.rotationRad);
          await worker.kernel.release(base);
          edges[edges.length-1]=rotated;
        }
        continue;
      }
      if (entity.type === 'circle' || entity.type === 'arc') {
        finitePoint(entity.center, 'Circle centre');
        if (!Number.isFinite(entity.radius) || entity.radius <= 0) throw new Error('Circle radius must be finite and greater than zero.');
        if (entity.type === 'circle') {
          edges.push(await worker.kernel.makeCircleEdge(toKernelPoint(entity.center), { x: 0, y: 0, z: 1 }, entity.radius * MM_PER_METRE));
        } else {
          if (![entity.startAngle, entity.endAngle].every(Number.isFinite)) throw new Error('Arc angles must be finite.');
          const sweep = entity.endAngle - entity.startAngle;
          if (Math.abs(sweep) <= 1e-12 || Math.abs(sweep) >= Math.PI * 2 - 1e-12) throw new Error('An arc must span more than zero and less than one full revolution.');
          const startAngle = entity.startAngle;
          const pointAt = (angle: number): Occt2DPoint => ({ x: entity.center.x + entity.radius * Math.cos(angle), y: entity.center.y + entity.radius * Math.sin(angle) });
          edges.push(await worker.kernel.makeArcEdge(toKernelPoint(pointAt(startAngle)), toKernelPoint(pointAt(startAngle + sweep / 2)), toKernelPoint(pointAt(startAngle + sweep))));
        }
        continue;
      }
      const segments = segmentsOf(entity);
      for (let index = 0; index < segments.length; index++) {
        const [start, end] = segments[index];
        finitePoint(start, 'Start point');
        finitePoint(end, 'End point');
        if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-12) {
          throw new Error('Zero-length 2D edges are not valid drawing geometry.');
        }
        const bulge = entity.type === 'polyline' ? (entity.bulges?.[index] ?? 0) : 0;
        if (!Number.isFinite(bulge)) throw new Error('Polyline bulge values must be finite.');
        if (Math.abs(bulge) <= 1e-12) {
          edges.push(await worker.kernel.makeLineEdge(toKernelPoint(start), toKernelPoint(end)));
        } else {
          const dx = end.x - start.x, dy = end.y - start.y;
          const chord = Math.hypot(dx, dy);
          const sweep = 4 * Math.atan(bulge);
          const offset = chord * (1 - bulge * bulge) / (4 * bulge);
          const center = { x: (start.x + end.x) / 2 - (dy / chord) * offset, y: (start.y + end.y) / 2 + (dx / chord) * offset };
          const radius = Math.hypot(start.x - center.x, start.y - center.y);
          const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
          const pointAt = (angle: number): Occt2DPoint => ({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
          const middle = pointAt(startAngle + sweep / 2);
          edges.push(await worker.kernel.makeArcEdge(toKernelPoint(start), toKernelPoint(middle), toKernelPoint(end)));
        }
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
