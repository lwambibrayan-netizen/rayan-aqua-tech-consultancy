import type { ShapeHandle, Vec3 } from 'occt-wasm';

declare module 'occt-wasm/worker' {
  interface OcctWorkerProxy {
    buildTriFace(a: Vec3, b: Vec3, c: Vec3): Promise<ShapeHandle>;
    buildSolidFromFaces(faces: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
    thicken(shape: ShapeHandle, thickness: number, tolerance: number): Promise<ShapeHandle>;
    sewAndSolidify(shapes: ShapeHandle[], tolerance?: number): Promise<ShapeHandle>;
    fillSurface(boundary: ShapeHandle[], options?: {degree?:number;pointsOnCurve?:number;iterations?:number;anisotropy?:boolean;tolerance2d?:number;tolerance3d?:number;toleranceAngular?:number;toleranceCurvature?:number;maxDegree?:number;maxSegments?:number;points?:{x:number;y:number;z:number}[];guides?:ShapeHandle[];initSurface?:ShapeHandle}): Promise<ShapeHandle>;
    makeHelixWireHanded(origin:Vec3,axis:Vec3,pitch:number,height:number,radius:number,leftHanded?:boolean):Promise<ShapeHandle>;
    threadGroove(origin:Vec3,axis:Vec3,groove:{pitch:number;length:number;coverRadius:number;rootRadius:number;coverHalfWidth:number;rootHalfWidth:number;phase?:number}):Promise<ShapeHandle>;
    defeature(shape: ShapeHandle, faces: ShapeHandle[], tolerance: number): Promise<ShapeHandle>;
    reverseShape(shape: ShapeHandle): Promise<ShapeHandle>;
    simplify(shape: ShapeHandle): Promise<ShapeHandle>;
    filletVariable(solid: ShapeHandle, edge: ShapeHandle, startRadius: number, endRadius: number): Promise<ShapeHandle>;
    chamferDistAngle(solid: ShapeHandle, edges: ShapeHandle[], distance: number, angleDeg: number): Promise<ShapeHandle>;
    healSolid(shape: ShapeHandle, tolerance?: number): Promise<ShapeHandle>;
    removeDegenerateEdges(shape: ShapeHandle): Promise<ShapeHandle>;
  }
}
