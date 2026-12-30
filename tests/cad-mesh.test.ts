import { describe, expect, it } from 'vitest';
import { exportMeshOBJ, exportMeshSTL, meshBounds, meshVertexNormals, repairTriangleMesh, tessellateSurface, validateTriangleMesh, type CadTriangleMesh } from '../cad-mesh';

describe('AquaCAD triangle mesh foundation',()=>{
  it('tessellates analytic plane and cylinder surfaces into valid triangles',()=>{
    const plane={kind:'plane' as const,origin:{x:0,y:0,z:0},uAxis:{x:1,y:0,z:0},vAxis:{x:0,y:1,z:0}};
    const flat=tessellateSurface(plane,{uSegments:4,vSegments:2});
    expect(flat.vertices).toHaveLength(15);
    expect(flat.triangles).toHaveLength(16);
    expect(validateTriangleMesh(flat)).toEqual([]);
    const cylinder={kind:'cylinder' as const,origin:{x:0,y:0,z:0},axis:{x:0,y:0,z:1},reference:{x:1,y:0,z:0},radius:2};
    const curved=tessellateSurface(cylinder,{uSegments:16,vSegments:2,vRange:[0,5]});
    expect(curved.triangles).toHaveLength(64);
    expect(validateTriangleMesh(curved)).toEqual([]);
  });
  it('computes bounds and vertex normals and exports OBJ/STL text',()=>{
    const mesh:CadTriangleMesh={vertices:[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:0,y:1,z:0}],triangles:[[0,1,2]]};
    expect(meshBounds(mesh)).toEqual({min:{x:0,y:0,z:0},max:{x:1,y:1,z:0}});
    expect(meshVertexNormals(mesh)[0]).toEqual({x:0,y:0,z:1});
    expect(exportMeshOBJ(mesh)).toContain('f 1 2 3');
    expect(exportMeshSTL(mesh)).toContain('facet normal 0 0 1');
  });
  it('detects invalid indices, open boundaries and non-manifold edges',()=>{
    const open:CadTriangleMesh={vertices:[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:0,y:1,z:0}],triangles:[[0,1,2],[0,4,2]]};
    expect(validateTriangleMesh(open).some(issue=>issue.code==='INVALID_INDEX')).toBe(true);
    const nonFinite:CadTriangleMesh={vertices:[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:NaN,y:1,z:0}],triangles:[[0,1,2]]};
    expect(validateTriangleMesh(nonFinite).some(issue=>issue.code==='NON_FINITE_VERTEX')).toBe(true);
    expect(validateTriangleMesh({vertices:open.vertices,triangles:[[0,1,2]]},true).some(issue=>issue.code==='OPEN_BOUNDARY')).toBe(true);
    const nonManifold:CadTriangleMesh={vertices:[...open.vertices,{x:0,y:-1,z:0},{x:0,y:0,z:1}],triangles:[[0,1,2],[1,0,3],[0,1,4]]};
    expect(validateTriangleMesh(nonManifold).some(issue=>issue.code==='NON_MANIFOLD_EDGE')).toBe(true);
  });
  it('repairs duplicate and degenerate triangles without fabricating missing faces',()=>{
    const mesh:CadTriangleMesh={vertices:[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:0,y:1,z:0}],triangles:[[0,1,2],[2,1,0],[0,0,1]]};
    expect(repairTriangleMesh(mesh).triangles).toEqual([[0,1,2]]);
  });
});
