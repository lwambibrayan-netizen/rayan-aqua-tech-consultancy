import { describe, expect, it } from 'vitest';
import { pathArrayDraftEntities, polarArrayDraftEntities, stretchDraftEntities, joinDraftEntities, explodeDraftEntities, type DraftEntity } from '../occt-cad-edit-operations';

const source: DraftEntity = { id:'source', type:'line', points:[{x:1,y:0},{x:2,y:0}], layer:'0' };
let id=0;
const nextId=()=> 'copy-'+(++id);

describe('OCCT array operations',()=>{
  it('creates equally spaced polar copies around the chosen centre',()=>{
    const result=polarArrayDraftEntities([source],['source'],{x:0,y:0},4,360,nextId);
    expect(result).toHaveLength(4);
    expect(result[1].points[0].x).toBeCloseTo(0,8);
    expect(result[1].points[0].y).toBeCloseTo(1,8);
    expect(result[3].points[0].x).toBeCloseTo(0,8);
    expect(result[3].points[0].y).toBeCloseTo(-1,8);
  });

  it('distributes copies along a polyline path',()=>{
    const path:DraftEntity={id:'path',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],layer:'0'};
    const result=pathArrayDraftEntities([source,path],['source'],'path',3,false,nextId);
    expect(result).toHaveLength(4);
    expect(result[2].points[0]).toEqual({x:11,y:0});
    expect(result[3].points[0]).toEqual({x:11,y:10});
  });

  it('rotates path copies to follow the path tangent when alignment is enabled',()=>{
    const path:DraftEntity={id:'path',type:'line',points:[{x:0,y:0},{x:0,y:10}],layer:'0'};
    const result=pathArrayDraftEntities([source,path],['source'],'path',2,true,nextId);
    expect(result[2].points[0].x).toBeCloseTo(0,8);
    expect(result[2].points[0].y).toBeCloseTo(11,8);
  });

  it('distributes path-array copies by true circular arc length',()=>{
    const arcPath:DraftEntity={id:'arc-path',type:'polyline',points:[{x:-1,y:0},{x:1,y:0}],bulges:[1],layer:'0'};
    const result=pathArrayDraftEntities([source,arcPath],['source'],'arc-path',3,false,nextId);
    expect(result[2].points[0].x).toBeCloseTo(2,8);
    expect(result[2].points[0].y).toBeCloseTo(-1,8);
  });

  it('joins connected line segments into one editable polyline',()=>{
    const a:DraftEntity={id:'a',type:'line',points:[{x:0,y:0},{x:1,y:0}],layer:'0'};
    const b:DraftEntity={id:'b',type:'line',points:[{x:2,y:0},{x:1,y:0}],layer:'0'};
    const result=joinDraftEntities([a,b],['a','b'],nextId);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({type:'polyline',points:[{x:0,y:0},{x:1,y:0},{x:2,y:0}],closed:false});
  });

  it('explodes circles into exact quarter-arc polyline segments and rectangles into edges',()=>{
    const circle:DraftEntity={id:'circle',type:'circle',points:[{x:0,y:0}],radius:2,layer:'0'};
    const rect:DraftEntity={id:'rect',type:'rect',points:[{x:0,y:0},{x:2,y:1}],layer:'0'};
    const result=explodeDraftEntities([circle,rect],['circle','rect'],nextId);
    expect(result).toHaveLength(8);
    expect(result.slice(0,4).every(entity=>entity.type==='polyline'&&entity.bulges?.[0]===Math.tan(Math.PI/8))).toBe(true);
    expect(result.slice(4).every(entity=>entity.type==='line')).toBe(true);
  });

  it('stretches only vertices inside the crossing window',()=>{
    const polyline:DraftEntity={id:'poly',type:'polyline',points:[{x:0,y:0},{x:5,y:0},{x:10,y:0}],layer:'0'};
    const result=stretchDraftEntities([polyline],['poly'],{minX:4,minY:-1,maxX:6,maxY:1},0,2);
    expect(result[0].points).toEqual([{x:0,y:0},{x:5,y:2},{x:10,y:0}]);
  });

  it('rejects invalid counts and missing path geometry',()=>{
    expect(()=>polarArrayDraftEntities([source],['source'],{x:0,y:0},1,360,nextId)).toThrow(/item count/);
    expect(()=>pathArrayDraftEntities([source],['source'],'missing',2,false,nextId)).toThrow(/could not find path/);
  });
});
