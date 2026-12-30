/**
 * Triangle-mesh utilities and tessellation for analytic AquaCAD surfaces.
 * This is a surface tessellator, not a B-rep mesher; the latter requires the
 * geometric/topological kernel adapter tracked in docs/GAPS.md.
 */
import { cross3, length3, subtract3, type Vec3 } from './cad-math';
import { surfacePointAt, type CadSurface3D } from './cad-surfaces';

export type Triangle = readonly [number,number,number];
export type CadTriangleMesh = Readonly<{vertices:readonly Vec3[];triangles:readonly Triangle[]}>;
export type MeshIssue = Readonly<{code:string;message:string;triangleIndex?:number}>;
export type TessellationOptions = Readonly<{
  uSegments:number;vSegments:number;
  uRange?:readonly [number,number];vRange?:readonly [number,number];
}>;

export function triangleNormal(mesh:CadTriangleMesh,triangle:Triangle):Vec3 {
  const [a,b,c]=triangle.map(index=>mesh.vertices[index]);
  if(!a||!b||!c)throw new Error('Triangle references a missing mesh vertex.');
  const normal=cross3(subtract3(b,a),subtract3(c,a)),length=length3(normal);
  if(length<=1e-14)throw new Error('Triangle is degenerate and has no normal.');
  return {x:normal.x/length,y:normal.y/length,z:normal.z/length};
}
export function meshBounds(mesh:CadTriangleMesh):{min:Vec3;max:Vec3}|null {
  if(!mesh.vertices.length)return null;
  const xs=mesh.vertices.map(p=>p.x),ys=mesh.vertices.map(p=>p.y),zs=mesh.vertices.map(p=>p.z);
  if(![...xs,...ys,...zs].every(Number.isFinite))throw new Error('Mesh vertices must be finite.');
  return {min:{x:Math.min(...xs),y:Math.min(...ys),z:Math.min(...zs)},max:{x:Math.max(...xs),y:Math.max(...ys),z:Math.max(...zs)}};
}
export function validateTriangleMesh(mesh:CadTriangleMesh,requireClosed=false):MeshIssue[] {
  const issues:MeshIssue[]=[];
  mesh.vertices.forEach((p,index)=>{if(![p.x,p.y,p.z].every(Number.isFinite))issues.push({code:'NON_FINITE_VERTEX',message:`Vertex ${index} has non-finite coordinates.`});});
  const edgeCounts=new Map<string,number>(),faceKeys=new Set<string>();
  mesh.triangles.forEach((triangle,index)=>{
    if(triangle.some(i=>!Number.isInteger(i)||i<0||i>=mesh.vertices.length)){
      issues.push({code:'INVALID_INDEX',message:'Triangle references an invalid vertex index.',triangleIndex:index});return;
    }
    const [a,b,c]=triangle;
    if(a===b||b===c||c===a){issues.push({code:'DEGENERATE_TRIANGLE',message:'Triangle repeats a vertex index.',triangleIndex:index});return;}
    const key=[a,b,c].sort((x,y)=>x-y).join(':');
    if(faceKeys.has(key))issues.push({code:'DUPLICATE_TRIANGLE',message:'Mesh contains a duplicate triangle.',triangleIndex:index});
    faceKeys.add(key);
    const pa=mesh.vertices[a],pb=mesh.vertices[b],pc=mesh.vertices[c];
    if(![pa,pb,pc].every(point=>[point.x,point.y,point.z].every(Number.isFinite)))return;
    const area2=length3(cross3(subtract3(pb,pa),subtract3(pc,pa)));
    if(!Number.isFinite(area2)||area2<=1e-14)issues.push({code:'ZERO_AREA_TRIANGLE',message:'Triangle area is zero or numerically degenerate.',triangleIndex:index});
    for(const [x,y] of [[a,b],[b,c],[c,a]] as const){const edge=x<y?`${x}:${y}`:`${y}:${x}`;edgeCounts.set(edge,(edgeCounts.get(edge)??0)+1);}
  });
  for(const count of edgeCounts.values()){
    if(count>2)issues.push({code:'NON_MANIFOLD_EDGE',message:'An undirected mesh edge belongs to more than two triangles.'});
    if(requireClosed&&count===1)issues.push({code:'OPEN_BOUNDARY',message:'A closed mesh contains a boundary edge used by one triangle.'});
  }
  return issues;
}
/** Uniform parameter-grid tessellation. Periodic surfaces should use a full 2π range. */
export function tessellateSurface(surface:CadSurface3D,options:TessellationOptions):CadTriangleMesh {
  const {uSegments,vSegments}=options;
  if(!Number.isInteger(uSegments)||uSegments<3||!Number.isInteger(vSegments)||vSegments<1)throw new Error('Tessellation requires at least 3 U segments and 1 V segment.');
  const defaultURange:readonly [number,number]=surface.kind==='plane'?[0,1]:[0,Math.PI*2];
  const defaultVRange:readonly [number,number]=surface.kind==='sphere'?[-Math.PI/2,Math.PI/2]:surface.kind==='torus'?[0,Math.PI*2]:[0,1];
  const [u0,u1]=options.uRange??defaultURange,[v0,v1]=options.vRange??defaultVRange;
  if(![u0,u1,v0,v1].every(Number.isFinite)||u0>=u1||v0>=v1)throw new Error('Tessellation parameter ranges must be finite and ordered.');
  const vertices:Vec3[]=[];
  for(let j=0;j<=vSegments;j++)for(let i=0;i<=uSegments;i++){
    const u=u0+(u1-u0)*i/uSegments,v=v0+(v1-v0)*j/vSegments;
    vertices.push(surfacePointAt(surface,u,v));
  }
  const triangles:Triangle[]=[];
  const stride=uSegments+1;
  for(let j=0;j<vSegments;j++)for(let i=0;i<uSegments;i++){
    const a=j*stride+i,b=a+1,c=a+stride,d=c+1;
    for(const triangle of [[a,b,d],[a,d,c]] as const){
      const [p,q,r]=triangle.map(index=>vertices[index]);
      if(length3(cross3(subtract3(q,p),subtract3(r,p)))>1e-14)triangles.push(triangle);
    }
  }
  const mesh={vertices,triangles};
  const issues=validateTriangleMesh(mesh);
  if(issues.length)throw new Error(`Tessellation produced invalid mesh: ${issues[0].message}`);
  return mesh;
}
export function meshVertexNormals(mesh:CadTriangleMesh):Vec3[] {
  const sums=mesh.vertices.map(()=>({x:0,y:0,z:0}));
  for(const triangle of mesh.triangles){
    const normal=triangleNormal(mesh,triangle);
    for(const index of triangle)sums[index]={x:sums[index].x+normal.x,y:sums[index].y+normal.y,z:sums[index].z+normal.z};
  }
  return sums.map(normal=>{
    const length=length3(normal);
    return length<=1e-14?{x:0,y:0,z:0}:{x:normal.x/length,y:normal.y/length,z:normal.z/length};
  });
}
/** Remove duplicate and zero-area faces only; never invent missing geometry or close holes. */
export function repairTriangleMesh(mesh:CadTriangleMesh):CadTriangleMesh {
  const triangles:Triangle[]=[],seen=new Set<string>();
  for(const triangle of mesh.triangles){
    if(triangle.some(i=>!Number.isInteger(i)||i<0||i>=mesh.vertices.length))continue;
    const [a,b,c]=triangle;if(a===b||b===c||c===a)continue;
    const pa=mesh.vertices[a],pb=mesh.vertices[b],pc=mesh.vertices[c];
    if(![pa,pb,pc].every(p=>[p.x,p.y,p.z].every(Number.isFinite)))continue;
    if(length3(cross3(subtract3(pb,pa),subtract3(pc,pa)))<=1e-14)continue;
    const key=[a,b,c].sort((x,y)=>x-y).join(':');
    if(seen.has(key))continue;seen.add(key);triangles.push(triangle);
  }
  return {vertices:mesh.vertices.map(p=>({...p})),triangles};
}
export function exportMeshOBJ(mesh:CadTriangleMesh):string {
  const issues=validateTriangleMesh(mesh);if(issues.length)throw new Error(`Cannot export invalid mesh: ${issues[0].message}`);
  const lines=mesh.vertices.map(v=>`v ${v.x} ${v.y} ${v.z}`);
  for(const face of mesh.triangles)lines.push(`f ${face[0]+1} ${face[1]+1} ${face[2]+1}`);
  return lines.join('\n')+'\n';
}
export function exportMeshSTL(mesh:CadTriangleMesh,solidName='AquaCAD'):string {
  const issues=validateTriangleMesh(mesh);if(issues.length)throw new Error(`Cannot export invalid mesh: ${issues[0].message}`);
  const lines=[`solid ${solidName.replace(/[^a-zA-Z0-9_-]/g,'_')}`];
  mesh.triangles.forEach(face=>{
    const normal=triangleNormal(mesh,face);
    lines.push(`  facet normal ${normal.x} ${normal.y} ${normal.z}`,'    outer loop');
    for(const index of face){const v=mesh.vertices[index];lines.push(`      vertex ${v.x} ${v.y} ${v.z}`);}
    lines.push('    endloop','  endfacet');
  });
  lines.push(`endsolid ${solidName.replace(/[^a-zA-Z0-9_-]/g,'_')}`);
  return lines.join('\n')+'\n';
}
