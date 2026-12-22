import { describe, expect, it } from 'vitest';
import { buildAquaCadCommandGeometry } from '../occt-cad-command-geometry';

let nextId = 0;
const build = (command: string, values: Record<string, any>) =>
  buildAquaCadCommandGeometry(command, values, () => 'entity-' + (++nextId), '0');

describe('OCCT staged command geometry executor', () => {
  it('creates a chain of real line entities from repeated vertices', () => {
    const result = build('line', { start: { x: 0, y: 0 }, next: [{ x: 4, y: 0 }, { x: 4, y: 3 }] });
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ type: 'line', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }], layer: '0' });
    expect(result[1]).toMatchObject({ type: 'line', points: [{ x: 4, y: 0 }, { x: 4, y: 3 }] });
  });

  it('creates a directed OCCT ray from its start and direction points', () => {
    const ray=build('ray',{start:{x:2,y:3},through:{x:3,y:3}})[0];
    expect(ray).toMatchObject({type:'line',construction:true,ray:true,points:[{x:2,y:3},{x:3,y:3}]});
  });

  it('creates closed and open polylines from staged fit points', () => {
    expect(build('polyline', { start: { x: 0, y: 0 }, vertex: [{ x: 1, y: 0 }, { x: 1, y: 1 }], closed: true })[0].closed).toBe(true);
    const spline = build('spline', { start: { x: 0, y: 0 }, fit: [{ x: 1, y: 2 }, { x: 2, y: 0 }] })[0];
    expect(spline.type).toBe('polyline');
    expect(spline.points.length).toBeGreaterThan(20);
    expect(spline.points[0]).toEqual({ x: 0, y: 0 });
    expect(spline.points[spline.points.length - 1]).toEqual({ x: 2, y: 0 });
  });

  it('creates a donut as inner and outer concentric OCCT circles',()=>{
    const donut=build('donut',{center:{x:2,y:3},inner:2,outer:6});
    expect(donut).toHaveLength(2);
    expect(donut[0]).toMatchObject({type:'circle',points:[{x:2,y:3}],radius:3});
    expect(donut[1]).toMatchObject({type:'circle',points:[{x:2,y:3}],radius:1});
    expect(()=>build('donut',{center:{x:0,y:0},inner:8,outer:4})).toThrow(/outer diameter/);
  });

  it('constructs tangent circles to two and three selected lines',()=>{
    const ttr=build('circle-ttr',{
      line1Start:{x:-5,y:0},line1End:{x:5,y:0},
      line2Start:{x:0,y:-5},line2End:{x:0,y:5},
      radius:1,sidePoint:{x:1,y:1},
    })[0];
    expect(ttr.type).toBe('circle');expect(ttr.radius).toBe(1);
    expect(ttr.points[0].x).toBeCloseTo(1,8);expect(ttr.points[0].y).toBeCloseTo(1,8);
    const ttt=build('circle-ttt',{
      line1Start:{x:0,y:-5},line1End:{x:0,y:5},
      line2Start:{x:-5,y:0},line2End:{x:5,y:0},
      line3Start:{x:0,y:4},line3End:{x:4,y:0},
      sidePoint:{x:1,y:1},
    })[0];
    expect(ttt.type).toBe('circle');
    expect(ttt.points[0].x).toBeCloseTo(ttt.points[0].y,6);
    expect(ttt.radius).toBeGreaterThan(0);
  });

  it('creates spaced multiline entities and a closed analytic slot outline',()=>{
    const lines=build('multiline',{start:{x:0,y:0},end:{x:10,y:0},spacing:0.5,count:3});
    expect(lines).toHaveLength(3);
    expect(lines.map(item=>item.points[0].y)).toEqual([-0.5,0,0.5]);
    const slot=build('slot',{start:{x:0,y:0},end:{x:10,y:0},width:2})[0];
    expect(slot.type).toBe('polyline');
    expect(slot.closed).toBe(true);
    expect(slot.bulges).toEqual([0,-1,0,-1]);
    expect(slot.points).toHaveLength(4);
  });

  it('creates revision clouds as editable closed OCCT polylines with scalloped bulges',()=>{
    const cloud=build('revisioncloud',{first:{x:0,y:0},opposite:{x:20,y:10}})[0];
    expect(cloud.type).toBe('polyline');
    expect(cloud.closed).toBe(true);
    expect(cloud.points.length).toBeGreaterThanOrEqual(8);
    expect(cloud.bulges).toHaveLength(cloud.points.length);
    expect(cloud.bulges?.every(value=>value===1)).toBe(true);
  });

  it('creates a persistent three-point ARC polyline whose bulge passes through the picked middle point',()=>{
    const start={x:1,y:0},through={x:0,y:1},end={x:-1,y:0};
    const arc=build('arc',{start,through,end})[0];
    expect(arc).toMatchObject({type:'polyline',points:[start,end]});
    expect(arc.bulges).toHaveLength(1);
    expect(arc.bulges?.[0]).toBeCloseTo(1,8);
    const major=build('arc',{start:{x:1,y:0},through:{x:0,y:-1},end:{x:-1,y:0}})[0];
    expect(major.bulges?.[0]).toBeCloseTo(-1,8);
    expect(()=>build('arc',{start,through:{x:2,y:0},end:{x:3,y:0}})).toThrow(/collinear/);
  });

  it('builds arcs from endpoints with included angle, radius or tangent direction',()=>{
    const start={x:1,y:0},end={x:0,y:1};
    const byAngle=build('arc-sea',{start,end,angleDeg:90})[0];
    expect(byAngle.points[1].x).toBeCloseTo(0,8);expect(byAngle.points[1].y).toBeCloseTo(1,8);
    expect(byAngle.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/8),8);
    const byRadius=build('arc-ser',{start,end,radius:1,sidePoint:{x:0,y:0}})[0];
    expect(byRadius.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/8),8);
    const byDirection=build('arc-sed',{start,end,directionPoint:{x:1,y:1}})[0];
    expect(byDirection.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/8),8);
    expect(()=>build('arc-ser',{start,end,radius:0.5,sidePoint:{x:0,y:0}})).toThrow(/at least half/);
    expect(()=>build('arc-sed',{start,end,directionPoint:end})).toThrow(/parallel to the chord/);
  });

  it('builds analytic arc variants from centre, angle and arc-length inputs',()=>{
    const start={x:1,y:0},center={x:0,y:0},end={x:0,y:1};
    for(const id of ['arc-sce','arc-cse']){
      const arc=build(id,{start,center,end})[0];
      expect(arc.type).toBe('polyline');expect(arc.points).toEqual([start,end]);
      expect(arc.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/8),8);
    }
    for(const id of ['arc-sca','arc-csa']){
      const arc=build(id,{start,center,angleDeg:90})[0];
      expect(arc.points[1].x).toBeCloseTo(0,8);expect(arc.points[1].y).toBeCloseTo(1,8);
    }
    for(const id of ['arc-scl','arc-csl']){
      const arc=build(id,{start,center,length:Math.PI/2})[0];
      expect(arc.points[1].x).toBeCloseTo(0,8);expect(arc.points[1].y).toBeCloseTo(1,8);
    }
    expect(()=>build('arc-sce',{start,center,end:{x:0,y:2}})).toThrow(/same non-zero circle/);
    expect(()=>build('arc-sca',{start,center,angleDeg:360})).toThrow(/less than 360/);
  });

  it('builds centre-defined ellipses and elliptical arcs with analytic metadata',()=>{
    const ellipse=build('ellipse-center',{center:{x:0,y:0},majorRadius:2,minorRadius:1,rotationDeg:0})[0];
    expect(ellipse.type).toBe('polyline');expect(ellipse.points).toHaveLength(192);
    expect(ellipse.ellipse).toMatchObject({majorRadius:2,minorRadius:1,rotationRad:0});
    const arc=build('ellipse-arc',{axisStart:{x:-2,y:0},axisEnd:{x:2,y:0},otherAxis:1,startAngleDeg:0,endAngleDeg:90})[0];
    expect(arc.points).toHaveLength(49);
    expect(arc.points[0].x).toBeCloseTo(2,8);expect(arc.points.at(-1)?.x).toBeCloseTo(0,8);expect(arc.points.at(-1)?.y).toBeCloseTo(1,8);
    expect(arc.closed).toBe(false);
    expect(()=>build('ellipse-center',{center:{x:0,y:0},majorRadius:1,minorRadius:2,rotationDeg:0})).toThrow(/cannot exceed/);
  });

  it('builds cubic control-vertex splines separately from fit-point splines',()=>{
    const points=[{x:0,y:0},{x:1,y:1},{x:2,y:0},{x:3,y:1}];
    const open=build('spline-cv',{start:points[0],controlPoints:points.slice(1),closed:false})[0];
    expect(open.type).toBe('polyline');expect(open.points.length).toBeGreaterThan(20);
    expect(open.points[0]).toEqual(points[0]);expect(open.points.at(-1)).toEqual(points.at(-1));
    const closed=build('spline-cv',{start:points[0],controlPoints:points.slice(1,3),closed:true})[0];
    expect(closed.closed).toBe(true);expect(closed.points.length).toBe(36);
  });

  it('creates multiple parallel multiline entities with symmetric spacing',()=>{
    const entities=build('multiline',{start:{x:0,y:0},end:{x:10,y:0},spacing:0.5,count:3});
    expect(entities).toHaveLength(3);
    expect(entities.map(entity=>entity.points[0].y)).toEqual([-0.5,0,0.5]);
    expect(entities.every(entity=>entity.type==='line')).toBe(true);
    expect(()=>build('multiline',{start:{x:0,y:0},end:{x:0,y:0},spacing:1,count:2})).toThrow(/distinct/);
  });

  it('creates a visible point marker from one location', () => {
    const marker = build('point', { location: { x: 2, y: 3 } });
    expect(marker).toHaveLength(2);
    expect(marker[0].type).toBe('line');
    expect(marker[0].points).toEqual([{ x: 1.975, y: 3 }, { x: 2.025, y: 3 }]);
    expect(marker[1].points).toEqual([{ x: 2, y: 2.975 }, { x: 2, y: 3.025 }]);
  });

  it('creates circle, length-width rectangle, and regular polygon geometry', () => {
    expect(build('circle', { center: { x: 2, y: 3 }, radius: 5 })[0]).toMatchObject({ type: 'circle', radius: 5 });
    expect(build('rectangle', { corner: { x: 1, y: 2 }, length: 8, width: 4 })[0].points).toEqual([{ x: 1, y: 2 }, { x: 9, y: 6 }]);
    expect(build('polygon', { sides: 6, center: { x: 0, y: 0 }, radius: 2, mode: 'INSCRIBED' })[0].points).toHaveLength(6);
  });

  it('preserves a PLINE ARC segment as a true bulged polyline edge',()=>{
    const polyline=build('polyline',{start:{x:0,y:0},vertex:[{x:10,y:0},{x:20,y:0}],_polylineBulges:[0,Math.tan(Math.PI/8)]})[0];
    expect(polyline.type).toBe('polyline');
    expect(polyline.bulges).toHaveLength(2);
    expect(polyline.bulges?.[0]).toBe(0);
    expect(polyline.bulges?.[1]).toBeCloseTo(Math.tan(Math.PI/8),8);
  });

  it('represents a three-point arc with an exact DXF bulge', () => {
    const arc = build('arc', { start: { x: 1, y: 0 }, through: { x: 0, y: 1 }, end: { x: -1, y: 0 } })[0];
    expect(arc.type).toBe('polyline');
    expect(arc.bulges?.[0]).toBeCloseTo(1, 8);
  });

  it('creates an ellipse as a closed OCCT-compatible polyline approximation', () => {
    const ellipse = build('ellipse', { axisStart: { x: -4, y: 0 }, axisEnd: { x: 4, y: 0 }, otherAxis: 2 })[0];
    expect(ellipse.closed).toBe(true);
    expect(ellipse.points).toHaveLength(192);
    expect(ellipse.ellipse).toMatchObject({center:{x:0,y:0},majorRadius:4,minorRadius:2,rotationRad:0});
    expect(Math.max(...ellipse.points.map(p => p.y))).toBeCloseTo(2, 2);
  });

  it('creates editable text, leaders and linear/aligned dimension annotations', () => {
    const text=build('text',{location:{x:1,y:2},height:0.25,content:'Valve chamber'});
    expect(text[0].annotation).toMatchObject({kind:'text',text:'Valve chamber',height:0.25});
    const leader=build('leader',{arrow:{x:0,y:0},landing:{x:2,y:1},content:'DN150 DI pipe'});
    expect(leader).toHaveLength(3);
    expect(leader[0]).toMatchObject({type:'polyline',annotation:{kind:'leader',text:'DN150 DI pipe'}});
    expect(leader.slice(1).every(entity=>entity.type==='line')).toBe(true);
    const linear=build('dimlinear',{first:{x:0,y:0},second:{x:4,y:0},location:{x:2,y:1}});
    expect(linear).toHaveLength(8);
    expect(linear[7].annotation).toMatchObject({kind:'dimension',text:'4.000 m'});
    const aligned=build('dimaligned',{first:{x:0,y:0},second:{x:3,y:4},location:{x:1,y:3}});
    expect(aligned[7].annotation?.text).toBe('5.000 m');
  });

  it('applies saved dimension text, precision, suffix and arrow size settings',()=>{
    const styled=buildAquaCadCommandGeometry('dimlinear',{first:{x:0,y:0},second:{x:4,y:0},location:{x:2,y:1}},()=> 'styled','0',{textHeight:0.3,arrowSize:0.2,precision:1,suffix:' mm'});
    expect(styled).toHaveLength(8);
    expect(styled[7].annotation).toMatchObject({text:'4.0 mm',height:0.3});
  });

  it('rejects invalid dimensions and collinear arcs', () => {
    expect(() => build('circle', { center: { x: 0, y: 0 }, radius: 0 })).toThrow(/greater than/);
    expect(() => build('arc', { start: { x: 0, y: 0 }, through: { x: 1, y: 1 }, end: { x: 2, y: 2 } })).toThrow(/collinear/);
    expect(() => build('polygon', { sides: 2, center: { x: 0, y: 0 }, radius: 2 })).toThrow(/integer/);
  });
});
