import { describe, expect, it } from 'vitest';
import {
  alignDraftEntities, breakDraftLine, divideDraftPath, measureDraftPath, matchDraftProperties, reverseDraftEntities, copyDraftEntities, eraseDraftEntities, extendDraftLine, extendDraftLineToBoundary, lengthenDraftLine, mirrorDraftEntities,
  moveDraftEntities, offsetDraftLine, rectangularArrayDraftEntities, polarArrayDraftEntities, pathArrayDraftEntities,
  rotateDraftEntities, scaleDraftEntities, stretchDraftEntities, trimDraftLine, type DraftEntity,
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
  it('stretches only vertices inside the actual crossing-window bounds',()=>{
    const changed=stretchDraftEntities([line],['l1'],{minX:-1,minY:-1,maxX:1,maxY:1},0,4)[0];
    expect(changed.points).toEqual([{x:0,y:4},{x:10,y:0}]);
  });
  it('reverses bulge direction when mirroring circular polyline segments',()=>{
    const arc:DraftEntity={id:'arc',type:'polyline',points:[{x:0,y:0},{x:10,y:0}],bulges:[1],layer:'0'};
    const mirrored=mirrorDraftEntities([arc],['arc'],{x:0,y:0},{x:0,y:1})[0];
    expect(mirrored.type).toBe('polyline');
    if(mirrored.type==='polyline')expect(mirrored.bulges).toEqual([-1]);
  });
  it('creates rectangular arrays and erases selected IDs',()=>{
    const array=rectangularArrayDraftEntities([line],['l1'],2,3,4,5,()=>Math.random().toString());
    expect(array).toHaveLength(6);expect(array[5].points[0]).toEqual({x:10,y:4});
    expect(eraseDraftEntities([line,circle],['l1'])).toEqual([circle]);
  });
  it('creates polar and path arrays with independent editable copies',()=>{
    const polar=polarArrayDraftEntities([line],['l1'],{x:0,y:0},4,360,()=> 'polar-'+Math.random());
    expect(polar).toHaveLength(4);
    expect(polar[1].points[0].x).toBeCloseTo(0);
    expect(polar[1].points[0].y).toBeCloseTo(0);
    const source:DraftEntity={id:'source',type:'line',points:[{x:0,y:1},{x:1,y:1}],layer:'0'};
    const path:DraftEntity={id:'path',type:'line',points:[{x:0,y:0},{x:10,y:0}],layer:'0'};
    const along=pathArrayDraftEntities([source,path],['source','path'],'path',3,false,()=> 'path-copy-'+Math.random());
    expect(along).toHaveLength(4);
    expect(along[2].points).toEqual([{x:5,y:1},{x:6,y:1}]);
    expect(along[3].points).toEqual([{x:10,y:1},{x:11,y:1}]);
  });
  it('offsets lines and circles on the picked side',()=>{
    const offset=offsetDraftLine(line,2,{x:5,y:4},()=> 'offset');
    expect(offset.points).toEqual([{x:0,y:2},{x:10,y:2}]);
    const outside=offsetDraftLine(circle,1,{x:8,y:5},()=> 'circle-out');
    expect(outside.type).toBe('circle');expect(outside.radius).toBe(3);
    const inside=offsetDraftLine(circle,1,{x:5,y:5},()=> 'circle-in');
    expect(inside.radius).toBe(1);
    expect(()=>offsetDraftLine(circle,2,{x:5,y:5},()=> 'collapse')).toThrow(/collapse/);
  });
  it('offsets open polylines including bulged segments into editable geometry',()=>{
    const poly:DraftEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],bulges:[0,0],layer:'0'};
    const offset=offsetDraftLine(poly,2,{x:5,y:4},()=> 'p-offset');
    expect(offset.type).toBe('polyline');
    expect(offset.points.length).toBeGreaterThanOrEqual(3);
    expect(offset.points[0].y).toBeCloseTo(2);
    expect(offset.points[offset.points.length-1].x).toBeCloseTo(8);
    const arc:DraftEntity={id:'arc-path',type:'polyline',points:[{x:0,y:0},{x:10,y:0}],bulges:[1],layer:'0'};
    const arcOffset=offsetDraftLine(arc,1,{x:5,y:5},()=> 'arc-offset');
    expect(arcOffset.type).toBe('polyline');
    expect(arcOffset.points).toHaveLength(2);
    expect(arcOffset.bulges?.[0]).toBeCloseTo(1);
    expect(Math.hypot(arcOffset.points[0].x-5,arcOffset.points[0].y)).toBeCloseTo(4);
    const mixed:DraftEntity={id:'mixed',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],bulges:[0.5,0],layer:'0'};
    const mixedOffset=offsetDraftLine(mixed,0.5,{x:5,y:8},()=> 'mixed-offset');
    expect(mixedOffset.type).toBe('polyline');
    expect(mixedOffset.bulges?.some(value=>Math.abs(value)>1e-6)).toBe(true);
    const rectangle:DraftEntity={id:'rect',type:'rect',points:[{x:0,y:0},{x:10,y:10}],layer:'0'};
    const rectOffset=offsetDraftLine(rectangle,1,{x:5,y:2},()=> 'rect-offset');
    expect(rectOffset.type).toBe('polyline');
    expect(rectOffset.closed).toBe(true);
    expect(rectOffset.points).toHaveLength(4);
    const closed:DraftEntity={id:'closed',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}],closed:true,layer:'0'};
    const inner=offsetDraftLine(closed,2,{x:5,y:4},()=> 'closed-offset');
    expect(inner.type).toBe('polyline');
    expect(inner.closed).toBe(true);
    expect(inner.points).toHaveLength(4);
    expect(inner.points[0].x).toBeCloseTo(2);
    expect(inner.points[0].y).toBeCloseTo(2);
    const closedCircle:DraftEntity={id:'closed-circle',type:'polyline',points:[{x:5,y:0},{x:0,y:5},{x:-5,y:0},{x:0,y:-5}],bulges:Array(4).fill(Math.tan(Math.PI/8)),closed:true,layer:'0'};
    const smaller=offsetDraftLine(closedCircle,1,{x:0,y:0},()=> 'smaller-circle');
    expect(smaller.closed).toBe(true);
    expect(smaller.points).toHaveLength(4);
    expect(smaller.bulges).toHaveLength(4);
    expect(smaller.bulges?.every(value=>Math.abs(value)>1e-6)).toBe(true);
    expect(Math.hypot(smaller.points[0].x,smaller.points[0].y)).toBeCloseTo(4);
  });
  it('trims a polyline segment while preserving the untrimmed vertices and arc bulge',()=>{
    const target:DraftEntity={id:'target',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:20,y:0}],bulges:[0.5,0],layer:'0'};
    const cutter:DraftEntity={id:'cutter',type:'line',points:[{x:5,y:-5},{x:5,y:5}],layer:'0'};
    const trimmed=trimDraftLine(target,cutter,{x:2,y:0});
    expect(trimmed?.type).toBe('polyline');
    expect(trimmed?.points[0].x).toBeCloseTo(5);
    expect(trimmed?.points[0].y).toBeCloseTo(-2.5,1);
    expect(trimmed?.points[1]).toEqual({x:10,y:0});
    expect(trimmed?.bulges?.[0]).toBeCloseTo(Math.tan(4*Math.atan(0.5)*0.5/4));
  });
  it('trims closed polylines into an open remaining path without dropping vertices',()=>{
    const square:DraftEntity={id:'square',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}],closed:true,bulges:[0,0,0,0],layer:'0'};
    const cutter:DraftEntity={id:'cutter',type:'line',points:[{x:5,y:-2},{x:5,y:2}],layer:'0'};
    const trimmed=trimDraftLine(square,cutter,{x:2,y:0});
    expect(trimmed?.type).toBe('polyline');
    expect(trimmed?.closed).toBe(false);
    expect(trimmed?.points).toHaveLength(5);
    expect(trimmed?.points[0]).toEqual({x:5,y:0});
    expect(trimmed?.points[1]).toEqual({x:10,y:0});
    expect(trimmed?.points[4]).toEqual({x:0,y:0});
    expect(trimmed?.bulges).toHaveLength(4);
  });
  it('trims rectangular entities through the closed-polyline editing path',()=>{
    const rectangle:DraftEntity={id:'rect-target',type:'rect',points:[{x:0,y:0},{x:10,y:10}],layer:'0'};
    const cutter:DraftEntity={id:'cutter',type:'line',points:[{x:5,y:-2},{x:5,y:2}],layer:'0'};
    const trimmed=trimDraftLine(rectangle,cutter,{x:2,y:0});
    expect(trimmed?.type).toBe('polyline');
    expect(trimmed?.closed).toBe(false);
    expect(trimmed?.points[0]).toEqual({x:5,y:0});
    expect(trimmed?.points[1]).toEqual({x:10,y:0});
    const broken=breakDraftLine([rectangle],'rect-target',{x:2,y:0},{x:8,y:10},()=> 'rect-open');
    expect(broken).toHaveLength(1);
    expect(broken[0].type).toBe('polyline');
    expect(broken[0].closed).toBe(false);
    expect(broken[0].points[0]).toEqual({x:8,y:10});
    expect(broken[0].points[broken[0].points.length-1]).toEqual({x:2,y:0});
  });
  it('trims circles and breaks closed circular paths into editable open arcs',()=>{
    const circle:DraftEntity={id:'circle-target',type:'circle',points:[{x:0,y:0}],radius:5,layer:'0'};
    const cutter:DraftEntity={id:'cutter',type:'line',points:[{x:0,y:-8},{x:0,y:8}],layer:'0'};
    const trimmed=trimDraftLine(circle,cutter,{x:4,y:0});
    expect(trimmed?.type).toBe('polyline');
    expect(trimmed?.closed).toBe(false);
    expect(trimmed?.bulges?.some(value=>Math.abs(value)>1e-6)).toBe(true);
    const broken=breakDraftLine([circle],'circle-target',{x:3.5355339,y:3.5355339},{x:-3.5355339,y:-3.5355339},()=> 'circle-arc',1e-4);
    expect(broken).toHaveLength(1);
    expect(broken[0].type).toBe('polyline');
    expect(broken[0].closed).toBe(false);
    expect(broken[0].bulges?.some(value=>Math.abs(value)>1e-6)).toBe(true);
  });
  it('extends open polyline ends and lengthens line/polyline straight or circular ends',()=>{
    const boundary:DraftEntity={id:'b',type:'line',points:[{x:12,y:-5},{x:12,y:5}],layer:'0'};
    const poly:DraftEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:10,y:0}],bulges:[0],layer:'0'};
    expect(extendDraftLineToBoundary(poly,boundary).points[1]).toEqual({x:12,y:0});
    const arcBoundary:DraftEntity={id:'arc-boundary',type:'line',points:[{x:8,y:-8},{x:8,y:8}],layer:'0'};
    const arc:DraftEntity={id:'arc',type:'polyline',points:[{x:0,y:0},{x:10,y:0}],bulges:[1],layer:'0'};
    const extended=extendDraftLineToBoundary(arc,arcBoundary);
    expect(extended.type).toBe('polyline');
    if(extended.type==='polyline'){
      expect(extended.points[1].x).toBeCloseTo(8);
      expect(extended.points[1].y).toBeCloseTo(4);
      expect(extended.bulges?.[0]).not.toBe(arc.bulges?.[0]);
      expect(Math.hypot(extended.points[1].x-5,extended.points[1].y)).toBeCloseTo(5);
    }
    expect(lengthenDraftLine(poly,5).points[1]).toEqual({x:15,y:0});
    const arcToLengthen:DraftEntity={id:'arc-lengthen',type:'polyline',points:[{x:0,y:0},{x:10,y:0}],bulges:[1],layer:'0'};
    const extendedArc=lengthenDraftLine(arcToLengthen,2);
    expect(extendedArc.type).toBe('polyline');
    if(extendedArc.type==='polyline'){
      expect(extendedArc.bulges?.[0]).not.toBe(arcToLengthen.bulges?.[0]);
      expect(Math.hypot(extendedArc.points[1].x-5,extendedArc.points[1].y)).toBeCloseTo(5);
    }
  });
  it('breaks open polylines at two interior picks and preserves arc bulges',()=>{
    const poly:DraftEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:20,y:0}],bulges:[0.5,0],layer:'0'};
    const broken=breakDraftLine([poly],'p',{x:5,y:-2.5},{x:15,y:0},()=> 'p-right');
    expect(broken).toHaveLength(2);
    expect(broken[0].points[0]).toEqual({x:0,y:0});
    expect(broken[0].points[1].x).toBeCloseTo(5);
    expect(broken[0].points[1].y).toBeCloseTo(-2.5,1);
    expect(broken[1].points[0].x).toBeCloseTo(15);
    expect(broken[1].points[1]).toEqual({x:20,y:0});
    expect(broken[0].type).toBe('polyline');
  });
  it('trims or extends a line at a boundary intersection',()=>{
    const boundary:DraftEntity={id:'b',type:'line',points:[{x:5,y:-5},{x:5,y:5}],layer:'0'};
    // AutoCAD TRIM removes the segment clicked by the user.
    const trimRight=trimDraftLine(line,boundary,{x:9,y:0});
    expect(trimRight?.points).toEqual([{x:0,y:0},{x:5,y:0}]);
    const trimLeft=trimDraftLine(line,boundary,{x:1,y:0});
    expect(trimLeft?.points).toEqual([{x:5,y:0},{x:10,y:0}]);
    const shortLine:DraftEntity={...line,points:[{x:0,y:0},{x:4,y:0}]};
    const extended=extendDraftLine(shortLine,boundary,{x:3.9,y:0});
    expect(extended.points[1]).toEqual({x:5,y:0});
    // Clicking the opposite endpoint must not extend the right endpoint.
    const wrongEnd=extendDraftLine(shortLine,boundary,{x:0.1,y:0});
    expect(wrongEnd.points).toEqual(shortLine.points);
    const reversed:DraftEntity={...shortLine,points:[{x:4,y:0},{x:0,y:0}]};
    expect(extendDraftLineToBoundary(reversed,boundary).points).toEqual([{x:5,y:0},{x:0,y:0}]);
    expect(extendDraftLineToBoundary(shortLine,boundary).points).toEqual([{x:0,y:0},{x:5,y:0}]);
    const parallel:DraftEntity={id:'parallel',type:'line',points:[{x:0,y:2},{x:10,y:2}],layer:'0'};
    expect(trimDraftLine(line,parallel,{x:8,y:0})?.points).toEqual(line.points);
    expect(extendDraftLine(shortLine,parallel,{x:3.9,y:0}).points).toEqual(shortLine.points);
  });
  it('lengthens, breaks and aligns selected geometry without touching other entities',()=>{
    const lengthened=lengthenDraftLine(line,5);
    expect(lengthened.points[1]).toEqual({x:15,y:0});
    expect(()=>lengthenDraftLine(line,-10)).toThrow(/collapse/);
    const broken=breakDraftLine([line,circle],'l1',{x:3,y:0},{x:7,y:0},()=> 'l2');
    expect(broken).toHaveLength(3);
    expect(broken[0].points).toEqual([{x:0,y:0},{x:3,y:0}]);
    expect(broken[1].points).toEqual([{x:7,y:0},{x:10,y:0}]);
    expect(broken[2]).toEqual(circle);
    const aligned=alignDraftEntities([line,circle],['l1'],{x:0,y:0},{x:10,y:0},{x:20,y:20},{x:20,y:40},true);
    expect(aligned[0].points[0]).toEqual({x:20,y:20});
    expect(aligned[0].points[1].y).toBeCloseTo(40);
    expect(aligned[1]).toEqual(circle);
  });
  it('DIVIDE and MEASUREPATH place equal-distance markers on paths',()=>{
    const divided=divideDraftPath(line,4,()=> 'division-'+Math.random());
    expect(divided).toHaveLength(3);
    expect(divided.map(item=>item.points[0].x)).toEqual([2.5,5,7.5]);
    const measured=measureDraftPath(line,3,()=> 'measure-'+Math.random());
    expect(measured.map(item=>item.points[0].x)).toEqual([3,6,9]);
    expect(()=>divideDraftPath(line,1,()=> 'x')).toThrow();
  });
  it('MATCHPROP copies layer and hatch properties without altering geometry',()=>{
    const source:DraftEntity={...line,layer:'DIMENSIONS',hatch:{pattern:'ANSI31',scale:2,angle:45}};
    const target:DraftEntity={...circle,layer:'0'};
    const matched=matchDraftProperties([source,target],'l1',['c1']);
    expect(matched[1].layer).toBe('DIMENSIONS');
    expect(matched[1].hatch).toEqual(source.hatch);
    expect(matched[1].points).toEqual(target.points);
    expect(matched[1].radius).toBe(target.radius);
  });
  it('REVERSE reverses line and polyline direction while preserving geometry',()=>{
    const reversed=reverseDraftEntities([line],['l1']);
    expect(reversed[0].points).toEqual([{x:10,y:0},{x:0,y:0}]);
    const poly:DraftEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:2,y:0},{x:2,y:2}],bulges:[0.5,0],layer:'0'};
    const result=reverseDraftEntities([poly],['p'])[0];
    expect(result.points).toEqual([...poly.points].reverse());
    expect(result.bulges).toEqual([0,-0.5]);
  });
  it('rejects invalid scale, array counts, and degenerate mirror axes',()=>{
    expect(()=>scaleDraftEntities([line],['l1'],{x:0,y:0},0)).toThrow();
    expect(()=>rectangularArrayDraftEntities([line],['l1'],0,2,1,1,()=> 'x')).toThrow();
    expect(()=>mirrorDraftEntities([line],['l1'],{x:0,y:0},{x:0,y:0})).toThrow();
  });
});
