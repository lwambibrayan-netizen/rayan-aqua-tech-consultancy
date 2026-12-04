import { describe, expect, it } from 'vitest';
import {
  copyDraftEntities, eraseDraftEntities, extendDraftLine, mirrorDraftEntities,
  moveDraftEntities, offsetDraftLine, rectangularArrayDraftEntities,
  rotateDraftEntities, scaleDraftEntities, trimDraftLine, type DraftEntity,
} from '../occt-cad-edit-operations';

const line:DraftEntity={id:'l1',type:'line',points:[{x:0,y:0},{x:10,y:0}],layer:'0'};
const circle:DraftEntity={id:'c1',type:'circle',points:[{x:5,y:5}],radius:2,layer:'A'};

describe('OCCT drawing edit operations',()=>{
  it('moves and copies selected entities while preserving unselected geometry',()=>{
    expect(moveDraftEntities([line,circle],['l1'],2,3)[0].points).toEqual([{x:2,y:3},{x:12,y:3}]);
    const copied=copyDraftEntities([line,circle],['l1'],0,5,()=> 'copy-1');
    expect(copied).toHaveLength(3);expect(copied[2].points).toEqual([{x:0,y:5},{x:10,y:5}]);
  });
  it('rotates, mirrors and scales about a specified base point',()=>{
    expect(rotateDraftEntities([line],['l1'],{x:0,y:0},90)[0].points[1].y).toBeCloseTo(10);
    expect(mirrorDraftEntities([line],['l1'],{x:0,y:0},{x:0,y:1})[0].points[1].x).toBeCloseTo(-10);
    const scaled=scaleDraftEntities([circle],['c1'],{x:0,y:0},2)[0];
    expect(scaled.points[0]).toEqual({x:10,y:10});expect(scaled.radius).toBe(4);
  });
  it('creates rectangular arrays and erases selected IDs',()=>{
    const array=rectangularArrayDraftEntities([line],['l1'],2,3,4,5,()=>Math.random().toString());
    expect(array).toHaveLength(6);expect(array[5].points[0]).toEqual({x:10,y:4});
    expect(eraseDraftEntities([line,circle],['l1'])).toEqual([circle]);
  });
  it('offsets a line on the picked side',()=>{
    const offset=offsetDraftLine(line,2,{x:5,y:4},()=> 'offset');
    expect(offset.points).toEqual([{x:0,y:2},{x:10,y:2}]);
  });
  it('trims or extends a line at a boundary intersection',()=>{
    const boundary:DraftEntity={id:'b',type:'line',points:[{x:5,y:-5},{x:5,y:5}],layer:'0'};
    const trimmed=trimDraftLine(line,boundary,{x:9,y:0});
    expect(trimmed?.points).toEqual([{x:5,y:0},{x:10,y:0}]);
    const shortLine:DraftEntity={...line,points:[{x:0,y:0},{x:4,y:0}]};
    const extended=extendDraftLine(shortLine,boundary,{x:3.9,y:0});
    expect(extended.points[1]).toEqual({x:5,y:0});
  });
  it('rejects invalid scale, array counts, and degenerate mirror axes',()=>{
    expect(()=>scaleDraftEntities([line],['l1'],{x:0,y:0},0)).toThrow();
    expect(()=>rectangularArrayDraftEntities([line],['l1'],0,2,1,1,()=> 'x')).toThrow();
    expect(()=>mirrorDraftEntities([line],['l1'],{x:0,y:0},{x:0,y:0})).toThrow();
  });
});
