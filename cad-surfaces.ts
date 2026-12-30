/**
 * Analytic parametric surfaces for the AquaCAD kernel.
 * Parameters and coordinates are in radians and metres respectively.
 */
import { CAD_ANGULAR_TOLERANCE_RAD } from './cad-precision';
import { add3, cross3, dot3, length3, normalize3, scale3, subtract3, type Vec3 } from './cad-math';

export type PlaneSurface = Readonly<{kind:'plane';origin:Vec3;uAxis:Vec3;vAxis:Vec3}>;
export type CylinderSurface = Readonly<{kind:'cylinder';origin:Vec3;axis:Vec3;reference:Vec3;radius:number}>;
export type ConeSurface = Readonly<{kind:'cone';origin:Vec3;axis:Vec3;reference:Vec3;halfAngle:number}>;
export type SphereSurface = Readonly<{kind:'sphere';center:Vec3;radius:number}>;
export type TorusSurface = Readonly<{kind:'torus';center:Vec3;axis:Vec3;reference:Vec3;majorRadius:number;minorRadius:number}>;
export type CadSurface3D = PlaneSurface|CylinderSurface|ConeSurface|SphereSurface|TorusSurface;
export type SurfaceCurvatures = Readonly<{principal1:number;principal2:number}>;

const finite=(v:number,label:string)=>{if(!Number.isFinite(v))throw new Error(`${label} must be finite.`);};
const finiteVector=(v:Vec3,label:string)=>{if(![v.x,v.y,v.z].every(Number.isFinite))throw new Error(`${label} components must be finite.`);};
function validate(surface:CadSurface3D):void {
  if(surface.kind==='plane'){
    finiteVector(surface.origin,'Plane origin');
    const u=normalize3(surface.uAxis),v=normalize3(surface.vAxis);
    if(Math.abs(dot3(u,v))>CAD_ANGULAR_TOLERANCE_RAD)throw new Error('Plane parameter axes must be perpendicular.');
    return;
  }
  if(surface.kind==='sphere'){finiteVector(surface.center,'Sphere centre');finite(surface.radius,'Sphere radius');if(surface.radius<=0)throw new Error('Sphere radius must be positive.');return;}
  finiteVector(surface.kind==='torus'?surface.center:surface.origin,'Surface origin');
  const axis=normalize3(surface.axis),reference=normalize3(surface.reference);
  if(Math.abs(dot3(axis,reference))>CAD_ANGULAR_TOLERANCE_RAD)throw new Error('Surface axis and reference direction must be perpendicular.');
  if(surface.kind==='cylinder'){finite(surface.radius,'Cylinder radius');if(surface.radius<=0)throw new Error('Cylinder radius must be positive.');}
  if(surface.kind==='cone'){finite(surface.halfAngle,'Cone half-angle');if(surface.halfAngle<=0||surface.halfAngle>=Math.PI/2)throw new Error('Cone half-angle must be between 0 and π/2.');}
  if(surface.kind==='torus'){
    finite(surface.majorRadius,'Torus major radius');finite(surface.minorRadius,'Torus minor radius');
    if(surface.minorRadius<=0||surface.majorRadius<=surface.minorRadius)throw new Error('A ring torus requires major radius greater than positive minor radius.');
  }
}
const frame=(axis:Vec3,reference:Vec3)=>{const a=normalize3(axis),r=normalize3(reference),s=normalize3(cross3(a,r));return {axis:a,reference:r,side:s};};
const radial=(ref:Vec3,side:Vec3,u:number)=>add3(scale3(ref,Math.cos(u)),scale3(side,Math.sin(u)));

export function surfacePointAt(surface:CadSurface3D,u:number,v:number):Vec3 {
  validate(surface);finite(u,'Surface U parameter');finite(v,'Surface V parameter');
  if(surface.kind==='plane')return add3(surface.origin,add3(scale3(normalize3(surface.uAxis),u),scale3(normalize3(surface.vAxis),v)));
  if(surface.kind==='sphere'){
    if(v< -Math.PI/2||v>Math.PI/2)throw new Error('Sphere latitude must be between -π/2 and π/2.');
    return add3(surface.center,scale3({x:Math.cos(v)*Math.cos(u),y:Math.cos(v)*Math.sin(u),z:Math.sin(v)},surface.radius));
  }
  const f=frame(surface.axis,surface.reference),r=radial(f.reference,f.side,u);
  if(surface.kind==='cylinder')return add3(surface.origin,add3(scale3(f.axis,v),scale3(r,surface.radius)));
  if(surface.kind==='cone'){
    if(v<0)throw new Error('Cone axial parameter must be non-negative.');
    return add3(surface.origin,add3(scale3(f.axis,v),scale3(r,v*Math.tan(surface.halfAngle))));
  }
  const ring=surface.majorRadius+surface.minorRadius*Math.cos(v);
  return add3(surface.center,add3(scale3(r,ring),scale3(f.axis,surface.minorRadius*Math.sin(v))));
}
export function surfaceNormalAt(surface:CadSurface3D,u:number,v:number):Vec3 {
  validate(surface);finite(u,'Surface U parameter');finite(v,'Surface V parameter');
  if(surface.kind==='plane')return normalize3(cross3(surface.uAxis,surface.vAxis));
  if(surface.kind==='sphere')return normalize3(subtract3(surfacePointAt(surface,u,v),surface.center));
  const f=frame(surface.axis,surface.reference),r=radial(f.reference,f.side,u);
  if(surface.kind==='cylinder')return r;
  if(surface.kind==='cone')return normalize3(subtract3(scale3(r,Math.cos(surface.halfAngle)),scale3(f.axis,Math.sin(surface.halfAngle))));
  return normalize3(add3(scale3(r,Math.cos(v)),scale3(f.axis,Math.sin(v))));
}
export function surfaceCurvatures(surface:CadSurface3D,u:number,v:number):SurfaceCurvatures {
  validate(surface);finite(u,'Surface U parameter');finite(v,'Surface V parameter');
  if(surface.kind==='plane')return {principal1:0,principal2:0};
  if(surface.kind==='sphere'){if(v< -Math.PI/2||v>Math.PI/2)throw new Error('Sphere latitude must be between -π/2 and π/2.');return {principal1:1/surface.radius,principal2:1/surface.radius};}
  if(surface.kind==='cylinder')return {principal1:1/surface.radius,principal2:0};
  if(surface.kind==='cone'){
    if(v<0)throw new Error('Cone axial parameter must be non-negative.');
    const radius=v*Math.tan(surface.halfAngle);
    if(radius===0)throw new Error('Cone curvature is singular at the apex.');
    return {principal1:Math.cos(surface.halfAngle)/radius,principal2:0};
  }
  const ring=surface.majorRadius+surface.minorRadius*Math.cos(v);
  return {principal1:1/surface.minorRadius,principal2:Math.cos(v)/ring};
}
export function surfaceClosestPoint(surface:CadSurface3D,p:Vec3):Vec3 {
  validate(surface);
  if(![p.x,p.y,p.z].every(Number.isFinite))throw new Error('Closest-point query must be finite.');
  if(surface.kind==='plane'){
    const delta=subtract3(p,surface.origin),u=normalize3(surface.uAxis),v=normalize3(surface.vAxis);
    return add3(surface.origin,add3(scale3(u,dot3(delta,u)),scale3(v,dot3(delta,v))));
  }
  if(surface.kind==='sphere'){
    const direction=subtract3(p,surface.center);
    return add3(surface.center,scale3(normalize3(length3(direction)===0?{x:0,y:0,z:1}:direction),surface.radius));
  }
  const f=frame(surface.axis,surface.reference),delta=subtract3(p,surface.kind==='torus'?surface.center:surface.origin);
  const axial=dot3(delta,f.axis),x=dot3(delta,f.reference),y=dot3(delta,f.side);
  const angle=Math.atan2(y,x),rho=Math.hypot(x,y);
  if(surface.kind==='cylinder')return surfacePointAt(surface,angle,axial);
  if(surface.kind==='cone'){
    const v=Math.max(0,(axial+rho*Math.tan(surface.halfAngle))/(1+Math.tan(surface.halfAngle)**2));
    return surfacePointAt(surface,angle,v);
  }
  const minorAngle=Math.atan2(axial,rho-surface.majorRadius);
  return surfacePointAt(surface,angle,minorAngle);
}
