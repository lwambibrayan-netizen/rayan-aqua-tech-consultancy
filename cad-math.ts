/**
 * UI-independent 3D math primitives for the AquaCAD kernel.
 * Coordinates and translations use canonical metres; angles use radians.
 */
export type Vec3 = Readonly<{ x:number; y:number; z:number }>;
export type Quaternion = Readonly<{ x:number; y:number; z:number; w:number }>;
export type Matrix4 = readonly number[]; // column-major, compatible with Three.js conventions
export type Bounds3 = Readonly<{ min:Vec3; max:Vec3 }>;

function finiteVec(v:Vec3,label='Vector'):void {
  if (![v.x,v.y,v.z].every(Number.isFinite)) throw new Error(`${label} components must be finite.`);
}
function finiteMatrix(m:Matrix4):void {
  if (m.length!==16 || !m.every(Number.isFinite)) throw new Error('A 4×4 matrix must contain 16 finite values.');
}
export const vec3 = (x:number,y:number,z:number):Vec3 => {
  const value={x,y,z}; finiteVec(value); return value;
};
export const add3 = (a:Vec3,b:Vec3):Vec3 => { finiteVec(a);finiteVec(b);return vec3(a.x+b.x,a.y+b.y,a.z+b.z); };
export const subtract3 = (a:Vec3,b:Vec3):Vec3 => { finiteVec(a);finiteVec(b);return vec3(a.x-b.x,a.y-b.y,a.z-b.z); };
export const scale3 = (v:Vec3,s:number):Vec3 => { finiteVec(v);if(!Number.isFinite(s))throw new Error('Scale must be finite.');return vec3(v.x*s,v.y*s,v.z*s); };
export const dot3 = (a:Vec3,b:Vec3):number => { finiteVec(a);finiteVec(b);return a.x*b.x+a.y*b.y+a.z*b.z; };
export const cross3 = (a:Vec3,b:Vec3):Vec3 => { finiteVec(a);finiteVec(b);return vec3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x); };
export const length3 = (v:Vec3):number => Math.hypot(v.x,v.y,v.z);
export function normalize3(v:Vec3,tolerance=1e-12):Vec3 {
  finiteVec(v); if(!Number.isFinite(tolerance)||tolerance<0)throw new Error('Vector tolerance must be finite and non-negative.');
  const length=length3(v);if(length<=tolerance)throw new Error('Cannot normalize a zero-length vector.');
  return scale3(v,1/length);
}
export function quaternionFromAxisAngle(axis:Vec3,angleRadians:number):Quaternion {
  if(!Number.isFinite(angleRadians))throw new Error('Quaternion angle must be finite.');
  const n=normalize3(axis),half=angleRadians/2,s=Math.sin(half);
  return {x:n.x*s,y:n.y*s,z:n.z*s,w:Math.cos(half)};
}
export function normalizeQuaternion(q:Quaternion,tolerance=1e-12):Quaternion {
  if(![q.x,q.y,q.z,q.w].every(Number.isFinite))throw new Error('Quaternion components must be finite.');
  const length=Math.hypot(q.x,q.y,q.z,q.w);
  if(length<=tolerance)throw new Error('Cannot normalize a zero-length quaternion.');
  return {x:q.x/length,y:q.y/length,z:q.z/length,w:q.w/length};
}
export function multiplyQuaternions(a:Quaternion,b:Quaternion):Quaternion {
  const q={x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,
    y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,
    z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,
    w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z};
  return normalizeQuaternion(q);
}
export function quaternionRotateVector(qInput:Quaternion,v:Vec3):Vec3 {
  const q=normalizeQuaternion(qInput);finiteVec(v);
  const u={x:q.x,y:q.y,z:q.z};
  const t=scale3(cross3(u,v),2);
  return add3(v,add3(scale3(t,q.w),cross3(u,t)));
}
export function identityMatrix4():number[] {
  return [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
}
export function multiplyMatrix4(a:Matrix4,b:Matrix4):number[] {
  finiteMatrix(a);finiteMatrix(b);const out=Array(16).fill(0);
  for(let col=0;col<4;col++)for(let row=0;row<4;row++)
    for(let k=0;k<4;k++)out[col*4+row]+=a[k*4+row]*b[col*4+k];
  return out;
}
export function transformPoint3(matrix:Matrix4,point:Vec3):Vec3 {
  finiteMatrix(matrix);finiteVec(point);
  const x=matrix[0]*point.x+matrix[4]*point.y+matrix[8]*point.z+matrix[12];
  const y=matrix[1]*point.x+matrix[5]*point.y+matrix[9]*point.z+matrix[13];
  const z=matrix[2]*point.x+matrix[6]*point.y+matrix[10]*point.z+matrix[14];
  const w=matrix[3]*point.x+matrix[7]*point.y+matrix[11]*point.z+matrix[15];
  if(!Number.isFinite(w)||Math.abs(w)<=Number.EPSILON)throw new Error('Point transform produced an invalid homogeneous coordinate.');
  return vec3(x/w,y/w,z/w);
}
/** Gauss-Jordan inverse with partial pivoting; rejects singular matrices. */
export function invertMatrix4(matrix:Matrix4,tolerance=1e-14):number[] {
  finiteMatrix(matrix);if(!Number.isFinite(tolerance)||tolerance<0)throw new Error('Matrix tolerance must be finite and non-negative.');
  const rows=Array.from({length:4},(_,r)=>[
    matrix[r],matrix[4+r],matrix[8+r],matrix[12+r],
    ...identityMatrix4().filter((_,i)=>i%5===0).slice(0,4).map((v,c)=>c===r?1:0),
  ]);
  for(let col=0;col<4;col++){
    let pivot=col;for(let row=col+1;row<4;row++)if(Math.abs(rows[row][col])>Math.abs(rows[pivot][col]))pivot=row;
    if(Math.abs(rows[pivot][col])<=tolerance)throw new Error('Matrix is singular and cannot be inverted.');
    [rows[col],rows[pivot]]=[rows[pivot],rows[col]];
    const divisor=rows[col][col];for(let j=0;j<8;j++)rows[col][j]/=divisor;
    for(let row=0;row<4;row++)if(row!==col){const factor=rows[row][col];for(let j=0;j<8;j++)rows[row][j]-=factor*rows[col][j];}
  }
  return Array.from({length:16},(_,i)=>rows[i%4][4+Math.floor(i/4)]);
}
export function bounds3(points:readonly Vec3[]):Bounds3|null {
  if(!points.length)return null;points.forEach(p=>finiteVec(p));
  return points.reduce((b,p)=>({min:vec3(Math.min(b.min.x,p.x),Math.min(b.min.y,p.y),Math.min(b.min.z,p.z)),
    max:vec3(Math.max(b.max.x,p.x),Math.max(b.max.y,p.y),Math.max(b.max.z,p.z))}),
    {min:vec3(points[0].x,points[0].y,points[0].z),max:vec3(points[0].x,points[0].y,points[0].z)});
}
export function bounds3Intersect(a:Bounds3,b:Bounds3,tolerance=0):boolean {
  [a.min,a.max,b.min,b.max].forEach(p=>finiteVec(p));
  if(!Number.isFinite(tolerance)||tolerance<0)throw new Error('Bounds tolerance must be finite and non-negative.');
  return a.min.x<=b.max.x+tolerance&&a.max.x+tolerance>=b.min.x&&
    a.min.y<=b.max.y+tolerance&&a.max.y+tolerance>=b.min.y&&
    a.min.z<=b.max.z+tolerance&&a.max.z+tolerance>=b.min.z;
}


export type OrientedBounds3 = Readonly<{
  center:Vec3;
  axes:readonly [Vec3,Vec3,Vec3];
  halfExtents:Vec3;
}>;
function validateObb(box:OrientedBounds3,tolerance:number):void {
  finiteVec(box.center,'OBB centre');finiteVec(box.halfExtents,'OBB half-extents');
  if([box.halfExtents.x,box.halfExtents.y,box.halfExtents.z].some(value=>value<0))throw new Error('OBB half-extents must be non-negative.');
  box.axes.forEach(axis=>finiteVec(axis,'OBB axis'));
  for(let i=0;i<3;i++){
    if(Math.abs(length3(box.axes[i])-1)>tolerance)throw new Error('OBB axes must be unit length.');
    for(let j=i+1;j<3;j++)if(Math.abs(dot3(box.axes[i],box.axes[j]))>tolerance)throw new Error('OBB axes must be mutually orthogonal.');
  }
}
/** Separating-axis test over the 3+3 face normals and 9 edge cross-products. */
export function orientedBounds3Intersect(a:OrientedBounds3,b:OrientedBounds3,tolerance=1e-10):boolean {
  if(!Number.isFinite(tolerance)||tolerance<0)throw new Error('OBB tolerance must be finite and non-negative.');
  validateObb(a,Math.max(tolerance,1e-12));validateObb(b,Math.max(tolerance,1e-12));
  const candidates:Vec3[]=[...a.axes,...b.axes];
  for(const axisA of a.axes)for(const axisB of b.axes){
    const cross=cross3(axisA,axisB);
    if(length3(cross)>tolerance)candidates.push(normalize3(cross));
  }
  const radius=(box:OrientedBounds3,axis:Vec3):number=>
    box.halfExtents.x*Math.abs(dot3(box.axes[0],axis))+
    box.halfExtents.y*Math.abs(dot3(box.axes[1],axis))+
    box.halfExtents.z*Math.abs(dot3(box.axes[2],axis));
  const separation=subtract3(b.center,a.center);
  return !candidates.some(axis=>
    Math.abs(dot3(separation,axis))>radius(a,axis)+radius(b,axis)+tolerance);
}
