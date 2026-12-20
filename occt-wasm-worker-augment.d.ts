import type { ShapeHandle, Vec3 } from 'occt-wasm';

declare module 'occt-wasm/worker' {
  interface OcctWorkerProxy {
    buildTriFace(a: Vec3, b: Vec3, c: Vec3): Promise<ShapeHandle>;
    buildSolidFromFaces(faces: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
    thicken(shape: ShapeHandle, thickness: number, tolerance: number): Promise<ShapeHandle>;
    sewAndSolidify(shapes: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
  }
}
