import { describe, expect, it } from 'vitest';
import { createTopologyCopies, editPolylineTopology, isClosedTopologyEntity, topologyArea, type TopologyEntity } from '../occt-cad-topology';

const rectangle:TopologyEntity={id:'rect-1',type:'rect',points:[{x:0,y:0},{x:4,y:3}],layer:'0'};
const polyline:TopologyEntity={id:'poly-1',type:'polyline',points:[{x:0,y:0},{x:4,y:0},{x:4,y:3},{x:0,y:3}],closed:true,layer:'0'};

describe('OCCT document topology commands',()=>{
  it('recognizes closed analytic and polyline boundaries and computes their area',()=>{
    expect(isClosedTopologyEntity(rectangle)).toBe(true);
    expect(topologyArea(rectangle)).toBe(12);
    expect(topologyArea({...rectangle,type:'circle',radius:2})).toBeCloseTo(Math.PI*4);
    expect(topologyArea(polyline)).toBe(12);
  });
  it('creates separate persistent boundary, region and wipeout entities',()=>{
    expect(createTopologyCopies([rectangle],'boundary',()=> 'b-1','0')[0]).toMatchObject({id:'b-1',region:false,wipeout:false});
    expect(createTopologyCopies([polyline],'region',()=> 'r-1','REGIONS')[0]).toMatchObject({id:'r-1',region:true,layer:'REGIONS'});
    expect(createTopologyCopies([rectangle],'wipeout',()=> 'w-1','WIPEOUT')[0]).toMatchObject({id:'w-1',wipeout:true,layer:'WIPEOUT'});
    expect(createTopologyCopies([rectangle],'region',()=> 'r-2','REGIONS')[0].hatch).toMatchObject({pattern:'SOLID'});
    expect(createTopologyCopies([rectangle],'wipeout',()=> 'w-2','WIPEOUT')[0].hatch).toMatchObject({pattern:'SOLID'});
  });
  it('rejects open and zero-area boundaries without creating objects',()=>{
    expect(()=>createTopologyCopies([{...polyline,closed:false}],'region',()=> 'x','0')).toThrow(/closed/);
    expect(()=>topologyArea({...polyline,points:[{x:0,y:0},{x:1,y:0},{x:2,y:0}]})).toThrow(/zero area/);
  });
  it('edits a polyline without mutating its source',()=>{
    const closed=editPolylineTopology(polyline,'open');
    expect(closed.closed).toBe(false);
    expect(polyline.closed).toBe(true);
    expect(editPolylineTopology(polyline,'reverse').points[0]).toEqual({x:0,y:3});
    expect(editPolylineTopology(polyline,'add-vertex',{point:{x:2,y:0}}).points).toHaveLength(5);
    expect(editPolylineTopology(polyline,'remove-vertex',{index:1}).points).toHaveLength(3);
  });
});
