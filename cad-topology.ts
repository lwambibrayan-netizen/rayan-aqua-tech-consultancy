/**
 * Explicit boundary-representation topology graph for AquaCAD.
 * This module validates incidence/connectivity; geometric curves and surfaces
 * remain separate and must be attached by the B-rep kernel adapter.
 */
export type TopologyVertex = Readonly<{id:string}>;
export type TopologyEdge = Readonly<{id:string;startVertex:string;endVertex:string;adjacentFaces:readonly string[]}>;
export type TopologyFace = Readonly<{id:string;edgeIds:readonly string[]}>;
export type TopologyShell = Readonly<{id:string;faceIds:readonly string[];expectedGenus?:number}>;
export type TopologySolid = Readonly<{id:string;shellIds:readonly string[]}>;
export type TopologyCompound = Readonly<{id:string;solidIds:readonly string[]}>;
export type CadTopology = Readonly<{
  vertices:readonly TopologyVertex[];edges:readonly TopologyEdge[];faces:readonly TopologyFace[];
  shells:readonly TopologyShell[];solids:readonly TopologySolid[];compounds:readonly TopologyCompound[];
}>;
export type TopologyIssue = Readonly<{code:string;message:string;entityId?:string}>;
const duplicates=(ids:readonly string[])=>ids.filter((id,index)=>ids.indexOf(id)!==index);
export function vertexAdjacentEdges(topology:CadTopology,vertexId:string):TopologyEdge[] {
  return topology.edges.filter(edge=>edge.startVertex===vertexId||edge.endVertex===vertexId);
}
export function edgeAdjacentFaces(topology:CadTopology,edgeId:string):TopologyFace[] {
  const edge=topology.edges.find(item=>item.id===edgeId);
  if(!edge)return [];
  return topology.faces.filter(face=>face.edgeIds.includes(edgeId)||edge.adjacentFaces.includes(face.id));
}
export function faceAdjacentEdges(topology:CadTopology,faceId:string):TopologyEdge[] {
  const face=topology.faces.find(item=>item.id===faceId);
  if(!face)return [];
  return face.edgeIds.map(id=>topology.edges.find(edge=>edge.id===id)).filter((edge):edge is TopologyEdge=>Boolean(edge));
}
export function shellEulerCharacteristic(topology:CadTopology,shell:TopologyShell):number {
  const faceSet=new Set(shell.faceIds);
  const edges=topology.edges.filter(edge=>edge.adjacentFaces.some(faceId=>faceSet.has(faceId)));
  const vertexIds=new Set(edges.flatMap(edge=>[edge.startVertex,edge.endVertex]));
  return vertexIds.size-edges.length+shell.faceIds.length;
}
/** Validate incidence, edge manifoldness and Euler characteristic for each shell. */
export function checkTopology(topology:CadTopology):TopologyIssue[] {
  const issues:TopologyIssue[]=[];
  const collections:[string,readonly {id:string}[]][]=[
    ['vertex',topology.vertices],['edge',topology.edges],['face',topology.faces],
    ['shell',topology.shells],['solid',topology.solids],['compound',topology.compounds],
  ];
  for(const [kind,items] of collections)for(const id of duplicates(items.map(item=>item.id)))
    issues.push({code:'DUPLICATE_ID',message:`Duplicate ${kind} identifier ${id}.`,entityId:id});
  const vertexIds=new Set(topology.vertices.map(item=>item.id)),edgeIds=new Set(topology.edges.map(item=>item.id));
  const faceIds=new Set(topology.faces.map(item=>item.id)),shellIds=new Set(topology.shells.map(item=>item.id));
  for(const edge of topology.edges){
    if(!vertexIds.has(edge.startVertex)||!vertexIds.has(edge.endVertex))issues.push({code:'MISSING_VERTEX',message:'Edge references a missing endpoint vertex.',entityId:edge.id});
    if(edge.startVertex===edge.endVertex)issues.push({code:'DEGENERATE_EDGE',message:'Edge endpoints must be distinct.',entityId:edge.id});
    for(const faceId of edge.adjacentFaces){
      if(!faceIds.has(faceId))issues.push({code:'MISSING_FACE',message:'Edge references a missing adjacent face.',entityId:edge.id});
      else if(!topology.faces.find(face=>face.id===faceId)?.edgeIds.includes(edge.id))issues.push({code:'ADJACENCY_MISMATCH',message:'Edge-to-face adjacency is not reciprocated by the face boundary.',entityId:edge.id});
    }
  }
  for(const face of topology.faces)for(const edgeId of face.edgeIds){
    if(!edgeIds.has(edgeId))issues.push({code:'MISSING_EDGE',message:'Face references a missing boundary edge.',entityId:face.id});
    else if(!topology.edges.find(edge=>edge.id===edgeId)?.adjacentFaces.includes(face.id))issues.push({code:'ADJACENCY_MISMATCH',message:'Face-to-edge adjacency is not reciprocated by the edge.',entityId:face.id});
  }
  for(const shell of topology.shells){
    if(duplicates(shell.faceIds).length)issues.push({code:'DUPLICATE_FACE_REFERENCE',message:'Shell contains duplicate face references.',entityId:shell.id});
    const faceSet=new Set(shell.faceIds);
    if(shell.faceIds.some(id=>!faceIds.has(id)))issues.push({code:'MISSING_FACE',message:'Shell references a missing face.',entityId:shell.id});
    const shellEdges=topology.edges.filter(edge=>edge.adjacentFaces.some(id=>faceSet.has(id)));
    if(shell.faceIds.length>1){
      const visited=new Set<string>(),queue=[shell.faceIds[0]];
      while(queue.length){const current=queue.shift()!;if(visited.has(current))continue;visited.add(current);
        for(const edge of shellEdges)if(edge.adjacentFaces.includes(current))for(const adjacent of edge.adjacentFaces)if(faceSet.has(adjacent)&&!visited.has(adjacent))queue.push(adjacent);
      }
      if(visited.size!==faceSet.size)issues.push({code:'DISCONNECTED_SHELL',message:'Shell faces do not form one connected component.',entityId:shell.id});
    }
    for(const edge of shellEdges){
      const count=edge.adjacentFaces.filter(id=>faceSet.has(id)).length;
      if(count===1)issues.push({code:'OPEN_SHELL',message:'Shell has a boundary edge with only one adjacent face.',entityId:edge.id});
      if(count>2)issues.push({code:'NON_MANIFOLD_EDGE',message:'Shell edge has more than two adjacent faces.',entityId:edge.id});
      if(count===0)issues.push({code:'ORPHAN_EDGE',message:'Shell contains an edge with no adjacent face.',entityId:edge.id});
    }
    if(shell.expectedGenus!==undefined){
      if(!Number.isInteger(shell.expectedGenus)||shell.expectedGenus<0)issues.push({code:'INVALID_GENUS',message:'Expected shell genus must be a non-negative integer.',entityId:shell.id});
      else{
        const actual=shellEulerCharacteristic(topology,shell),expected=2-2*shell.expectedGenus;
        if(actual!==expected)issues.push({code:'EULER_MISMATCH',message:`Shell Euler characteristic ${actual} does not match expected ${expected} for genus ${shell.expectedGenus}.`,entityId:shell.id});
      }
    }
  }
  for(const solid of topology.solids)for(const shellId of solid.shellIds)if(!shellIds.has(shellId))
    issues.push({code:'MISSING_SHELL',message:'Solid references a missing shell.',entityId:solid.id});
  const solidIds=new Set(topology.solids.map(item=>item.id));
  for(const compound of topology.compounds)for(const solidId of compound.solidIds)if(!solidIds.has(solidId))
    issues.push({code:'MISSING_SOLID',message:'Compound references a missing solid.',entityId:compound.id});
  return issues;
}
