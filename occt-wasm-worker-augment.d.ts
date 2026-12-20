import type { ShapeHandle, Vec3 } from 'occt-wasm';

declare module 'occt-wasm/worker' {
  interface OcctWorkerProxy {
    buildTriFace(a: Vec3, b: Vec3, c: Vec3): Promise<ShapeHandle>;
    buildSolidFromFaces(faces: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
    thicken(shape: ShapeHandle, thickness: number, tolerance: number): Promise<ShapeHandle>;
    sewAndSolidify(shapes: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
    defeature(shape: ShapeHandle, faces: ShapeHandle[], tolerance: number): Promise<ShapeHandle>;
    reverseShape(shape: ShapeHandle): Promise<ShapeHandle>;
    simplify(shape: ShapeHandle): Promise<ShapeHandle>;
    filletVariable(solid: ShapeHandle, edge: ShapeHandle, startRadius: number, endRadius: number): Promise<ShapeHandle>;
    chamferDistAngle(solid: ShapeHandle, edges: ShapeHandle[], distance: number, angleDeg: number): Promise<ShapeHandle>;
    healSolid(shape: ShapeHandle, tolerance?: number): Promise<ShapeHandle>;
    removeDegenerateEdges(shape: ShapeHandle): Promise<ShapeHandle>;
  }
}
