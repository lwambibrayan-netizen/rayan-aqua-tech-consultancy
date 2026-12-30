import { describe, expect, it } from 'vitest';
import { checkTopology, edgeAdjacentFaces, faceAdjacentEdges, shellEulerCharacteristic, vertexAdjacentEdges, type CadTopology } from '../cad-topology';

const tetrahedron:CadTopology={
  vertices:[{id:'v1'},{id:'v2'},{id:'v3'},{id:'v4'}],
  edges:[
    {id:'e12',startVertex:'v1',endVertex:'v2',adjacentFaces:['f1','f2']},
    {id:'e13',startVertex:'v1',endVertex:'v3',adjacentFaces:['f1','f3']},
    {id:'e14',startVertex:'v1',endVertex:'v4',adjacentFaces:['f2','f3']},
    {id:'e23',startVertex:'v2',endVertex:'v3',adjacentFaces:['f1','f4']},
    {id:'e24',startVertex:'v2',endVertex:'v4',adjacentFaces:['f2','f4']},
    {id:'e34',startVertex:'v3',endVertex:'v4',adjacentFaces:['f3','f4']},
  ],
  faces:[{id:'f1',edgeIds:['e12','e13','e23']},{id:'f2',edgeIds:['e12','e14','e24']},{id:'f3',edgeIds:['e13','e14','e34']},{id:'f4',edgeIds:['e23','e24','e34']}],
  shells:[{id:'s1',faceIds:['f1','f2','f3','f4'],expectedGenus:0}],
  solids:[{id:'solid1',shellIds:['s1']}],compounds:[{id:'compound1',solidIds:['solid1']}],
};

describe('AquaCAD B-rep topology incidence',()=>{
  it('validates a closed tetrahedral shell with Euler characteristic two',()=>{
    expect(shellEulerCharacteristic(tetrahedron,tetrahedron.shells[0])).toBe(2);
    expect(checkTopology(tetrahedron)).toEqual([]);
  });
  it('answers vertex, edge and face adjacency queries',()=>{
    expect(vertexAdjacentEdges(tetrahedron,'v1')).toHaveLength(3);
    expect(edgeAdjacentFaces(tetrahedron,'e12')).toHaveLength(2);
    expect(faceAdjacentEdges(tetrahedron,'f1')).toHaveLength(3);
  });
  it('reports open and non-manifold shell edges',()=>{
    const open={...tetrahedron,edges:tetrahedron.edges.map(edge=>edge.id==='e12'?{...edge,adjacentFaces:['f1']}:edge)};
    expect(checkTopology(open).some(issue=>issue.code==='OPEN_SHELL')).toBe(true);
    const nonManifold={...tetrahedron,edges:tetrahedron.edges.map(edge=>edge.id==='e12'?{...edge,adjacentFaces:['f1','f2','f3']}:edge)};
    expect(checkTopology(nonManifold).some(issue=>issue.code==='NON_MANIFOLD_EDGE')).toBe(true);
  });
  it('reports broken references and Euler mismatches',()=>{
    const broken={...tetrahedron,edges:[...tetrahedron.edges,{id:'bad',startVertex:'missing',endVertex:'v1',adjacentFaces:[]}] ,shells:[{id:'s1',faceIds:['f1','f2','f3','f4'],expectedGenus:1}]};
    const issues=checkTopology(broken);
    expect(issues.some(issue=>issue.code==='MISSING_VERTEX')).toBe(true);
    expect(issues.some(issue=>issue.code==='EULER_MISMATCH')).toBe(true);
  });
});
