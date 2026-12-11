import { describe, expect, it } from 'vitest';
import {
  adaptiveGrid, clientToCanvas, canvasToWorld, constrainPoint, findObjectSnap, fitViewToShapes, parseDynamicInput, selectAtCanvasPoint, selectAtPoint, selectByCanvasWindow, selectByFence, selectByLasso, selectByWindow, worldToCanvas, zoomAt,
  type CanvasPoint, type CanvasShape,
} from '../occt-cad-canvas-core';

const shapes: CanvasShape[] = [
  { id: 'line-a', type: 'line', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
  { id: 'line-b', type: 'line', points: [{ x: 5, y: -5 }, { x: 5, y: 5 }] },
  { id: 'circle-a', type: 'circle', points: [{ x: 20, y: 0 }], radius: 5 },
  { id: 'rect-a', type: 'rect', points: [{ x: 30, y: 0 }, { x: 40, y: 10 }] },
];

describe('OCCT CAD canvas coordinate and interaction core', () => {
  it('round-trips world and canvas coordinates with offset and scale', () => {
    const view = { scale: 64, ox: 125, oy: -48 };
    const world = { x: 12.5, y: -7.25 };
    const screen = worldToCanvas(world, 1200, 800, view);
    expect(canvasToWorld(screen, 1200, 800, view).x).toBeCloseTo(world.x);
    expect(canvasToWorld(screen, 1200, 800, view).y).toBeCloseTo(world.y);
  });
  it('keeps the world point under the cursor fixed when zooming', () => {
    const view = { scale: 48, ox: 90, oy: -20 }, cursor = { x: 310, y: 275 };
    const before = canvasToWorld(cursor, 900, 600, view);
    const afterView = zoomAt(view, cursor, 900, 600, 1.5);
    const after = canvasToWorld(cursor, 900, 600, afterView);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
  it('fits zoom extents using complete circle and line bounds', () => {
    const fitted = fitViewToShapes([
      { id: 'large-circle', type: 'circle', points: [{ x: 10, y: 5 }], radius: 4 },
      { id: 'line', type: 'line', points: [{ x: -2, y: -1 }, { x: 2, y: 1 }] },
    ], 1000, 800);
    const left = canvasToWorld({ x: 0, y: 400 }, 1000, 800, fitted).x;
    const right = canvasToWorld({ x: 1000, y: 400 }, 1000, 800, fitted).x;
    expect(left).toBeLessThan(-2);
    expect(right).toBeGreaterThan(14);
  });
  it('fits kilometre-scale engineering drawings without forcing a zoomed-in minimum', () => {
    const fitted = fitViewToShapes([{ id: 'trunk-main', type: 'line', points: [{ x: 0, y: 0 }, { x: 10000, y: 0 }] }], 1000, 600);
    expect(fitted.scale).toBeGreaterThan(0.001);
    expect(fitted.scale).toBeLessThan(2);
    const atMinimum = zoomAt({ scale: 0.001, ox: 0, oy: 0 }, { x: 500, y: 300 }, 1000, 600, 0.5);
    expect(atMinimum.scale).toBe(0.001);
  });
  it('chooses readable adaptive grid spacing at wide zoom levels', () => {
    const near = adaptiveGrid(100), far = adaptiveGrid(5);
    expect(near.minor * 100).toBeGreaterThanOrEqual(20);
    expect(far.minor).toBeGreaterThan(near.minor);
    expect(near.major).toBe(near.minor * 5);
  });
  it('detects endpoint midpoint center intersection perpendicular and tangent snaps', () => {
    expect(findObjectSnap({ x: 0.02, y: 0.01 }, shapes, 100)?.kind).toBe('endpoint');
    expect(findObjectSnap({ x: 5, y: 0 }, shapes, 100)?.kind).toBe('intersection');
    expect(findObjectSnap({ x: 5, y: 0.03 }, [shapes[0]], 100)?.kind).toBe('midpoint');
    expect(findObjectSnap({ x: 20.01, y: 0 }, shapes, 100)?.kind).toBe('center');
    expect(findObjectSnap({ x: 25, y: 0.02 }, [shapes[2]], 100)?.kind).toBe('quadrant');
    expect(findObjectSnap({ x: 7, y: 0.1 }, [shapes[0]], 100)?.kind).toBe('nearest');
    // Cursor is placed on the actual upper tangent point from (30, 0) to the circle.
    // Keep the aperture tight so the nearby east quadrant is not a competing candidate.
    expect(findObjectSnap({ x: 22.5, y: 4.3301270189 }, [shapes[2]], 1, 1, { x: 30, y: 0 })?.kind).toBe('tangent');
  });
  it('supports nearest, perpendicular, extension, parallel and apparent-intersection snaps', () => {
    const segment: CanvasShape = { id:'finite', type:'line', points:[{x:0,y:0},{x:10,y:0}] };
    expect(findObjectSnap({x:4,y:0.04},[segment],100)?.kind).toBe('nearest');
    expect(findObjectSnap({x:4,y:0.04},[segment],100)?.point).toEqual({x:4,y:0});
    // With a construction origin, perpendicular acquisition is evaluated from that origin.
    expect(findObjectSnap({x:3.04,y:0},[segment],100,12,{x:3,y:2})?.kind).toBe('perpendicular');
    expect(findObjectSnap({x:12,y:0.02},[segment],100,12,{x:10,y:0})?.kind).toBe('extension');
    expect(findObjectSnap({x:5,y:2.03},[segment],100,12,{x:0,y:2})?.kind).toBe('parallel');
    const separated:CanvasShape[]=[
      {id:'short-horizontal',type:'line',points:[{x:0,y:0},{x:2,y:0}]},
      {id:'short-vertical',type:'line',points:[{x:5,y:-2},{x:5,y:2}]},
    ];
    expect(findObjectSnap({x:5,y:0},separated,100)?.kind).toBe('apparentIntersection');
  });
  it('finds line-circle and circle-circle intersections', () => {
    const lineCircle: CanvasShape[] = [
      { id: 'secant', type: 'line', points: [{ x: 15, y: -10 }, { x: 15, y: 10 }] },
      { id: 'ring', type: 'circle', points: [{ x: 20, y: 0 }], radius: 5 },
    ];
    expect(findObjectSnap({ x: 15, y: 0 }, lineCircle, 100)?.kind).toBe('intersection');
    const twoCircles: CanvasShape[] = [
      { id: 'left', type: 'circle', points: [{ x: 0, y: 0 }], radius: 5 },
      { id: 'right', type: 'circle', points: [{ x: 8, y: 0 }], radius: 5 },
    ];
    expect(findObjectSnap({ x: 4, y: 3 }, twoCircles, 100)?.kind).toBe('intersection');
  });
  it('parses absolute, relative and polar dynamic input in drawing units', () => {
    expect(parseDynamicInput('12.5,-3.25')).toEqual({ x: 12.5, y: -3.25 });
    expect(parseDynamicInput('@2,3', { x: 10, y: 20 })).toEqual({ x: 12, y: 23 });
    const polar = parseDynamicInput('@10<90', { x: 2, y: 4 });
    expect(polar?.x).toBeCloseTo(2);
    expect(polar?.y).toBeCloseTo(14);
    expect(parseDynamicInput('@10<90')).toBeNull();
    expect(parseDynamicInput('invalid')).toBeNull();
  });
  it('applies orthographic and 15-degree polar tracking without changing segment length', () => {
    expect(constrainPoint({ x: 0, y: 0 }, { x: 4, y: 2 }, true, false)).toEqual({ x: 4, y: 0 });
    const polar = constrainPoint({ x: 0, y: 0 }, { x: 4, y: 2 }, false, true);
    expect(Math.hypot(polar.x, polar.y)).toBeCloseTo(Math.hypot(4, 2));
    expect(Math.atan2(polar.y, polar.x) * 180 / Math.PI).toBeCloseTo(30);
  });
  it('does not select entities whose bounding boxes overlap without geometry crossing', () => {
    const diagonal: CanvasShape = { id: 'diagonal', type: 'line', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] };
    const cornerCircle: CanvasShape = { id: 'corner-circle', type: 'circle', points: [{ x: 0, y: 0 }], radius: 5 };
    expect(selectByWindow([diagonal], { x: 0, y: 8 }, { x: 2, y: 10 })).toEqual([]);
    expect(selectByWindow([cornerCircle], { x: 5, y: 5 }, { x: 4, y: 4 })).toEqual([]);
  });
  it('picks geometry in canvas CSS pixels using the same view transform as rendering',()=>{
    const view={scale:48,ox:0,oy:0},width=800,height=600;
    const dynamicLine:CanvasShape={id:'dynamic-line',type:'line',points:[{x:1,y:1},{x:2,y:1}]};
    const screen=worldToCanvas({x:1.5,y:1},width,height,view);
    expect(selectAtCanvasPoint([dynamicLine],{x:screen.x,y:screen.y+12},width,height,view,16)).toEqual(['dynamic-line']);
    expect(selectAtCanvasPoint([dynamicLine],{x:screen.x,y:screen.y+30},width,height,view,16)).toEqual([]);
  });
  it('selects geometry in CSS-pixel window and crossing rectangles',()=>{
    const view={scale:48,ox:0,oy:0},width=800,height=600;
    const dynamicLine:CanvasShape={id:'dynamic-line',type:'line',points:[{x:1,y:1},{x:2,y:1}]};
    const start=worldToCanvas({x:0.625,y:1.45},width,height,view);
    const end=worldToCanvas({x:2.4,y:0.6},width,height,view);
    expect(selectByCanvasWindow([dynamicLine],start,end,width,height,view)).toEqual(['dynamic-line']);
    expect(selectByCanvasWindow([dynamicLine],end,start,width,height,view)).toEqual(['dynamic-line']);
  });
  it('uses left-to-right window containment and right-to-left crossing overlap', () => {
    const window = selectByWindow(shapes, { x: 29, y: -1 }, { x: 41, y: 11 });
    const crossing = selectByWindow(shapes, { x: 31, y: 1 }, { x: 24, y: -1 });
    expect(window).toContain('rect-a');
    expect(window).not.toContain('circle-a');
    expect(crossing).toContain('rect-a');
    expect(crossing).toContain('circle-a');
    expect(selectAtPoint(shapes, { x: 5, y: 0.01 }, 100)).toContain('line-a');
    expect(selectAtPoint(shapes, { x: 20, y: 0 }, 100)).toContain('circle-a');
  });
  it('selects entities crossed by a multi-segment fence path',()=>{
    const path:CanvasPoint[]=[{x:4,y:-2},{x:4,y:2},{x:6,y:2},{x:6,y:-2}];
    expect(selectByFence(shapes,path)).toContain('line-a');
    expect(selectByFence(shapes,path)).toContain('line-b');
    // Rectangle selection includes its fourth edge, not only the first three.
    expect(selectByFence(shapes,[{x:30,y:2},{x:30,y:8}])).toContain('rect-a');
    // A fence overlapping a rectangle edge is a crossing selection, even when
    // the two segments are collinear (the strict intersection helper excludes this case).
    expect(selectByFence(shapes,[{x:30,y:2},{x:30,y:8}])).toContain('rect-a');
    expect(selectByFence([{id:'edge',type:'line',points:[{x:0,y:0},{x:10,y:0}]}],[{x:3,y:0},{x:7,y:0}])).toContain('edge');
    expect(selectByFence(shapes,[])).toEqual([]);
  });
  it('selects entities inside or crossing a lasso polygon',()=>{
    const polygon:CanvasPoint[]=[{x:3,y:-2},{x:8,y:-2},{x:8,y:2},{x:3,y:2}];
    expect(selectByLasso(shapes,polygon)).toContain('line-a');
    expect(selectByLasso(shapes,polygon)).toContain('line-b');
    expect(selectByLasso(shapes,polygon)).not.toContain('circle-a');
    expect(selectByLasso(shapes,[])).toEqual([]);
  });
  it('selects a dynamic-input line using the viewport world-space drag rectangle', () => {
    const dynamicLine: CanvasShape = { id: 'dynamic-line', type: 'line', points: [{ x: 1, y: 1 }, { x: 2, y: 1 }] };
    // Equivalent to a left-to-right drag around the line at a fractional viewport scale.
    expect(selectByWindow([dynamicLine], { x: 0.625, y: 1.45 }, { x: 2.4, y: 0.6 })).toEqual(['dynamic-line']);
    // Right-to-left crossing selection must still intersect the same entity.
    expect(selectByWindow([dynamicLine], { x: 2.4, y: 0.6 }, { x: 1.4, y: 1.4 })).toEqual(['dynamic-line']);
  });
});


describe('CSS canvas coordinate conversion',()=>{
  it('maps pointer client coordinates through the canvas bounding rectangle',()=>{
    expect(clientToCanvas(415,260,{left:115,top:80,width:900,height:500})).toEqual({x:300,y:180});
  });
});
