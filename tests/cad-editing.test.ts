import { describe, expect, it } from 'vitest';
import {
  applyCadEditSafely, repairCadPolyline, chamferPolylineCorner, copyEntities, editEntityGrip, extendLine, extendPolylineSegment, filletPolylineCorner,
  mirrorEntities, moveEntities, offsetLine, offsetPolyline, rectangularArray, rotateEntities,
  stretchEntities, trimLine, trimPolylineSegment, selectEntitiesInWindow, scaleEntities, validateCadEntities, type CadEditableEntity,
} from '../cad-editing';

const line: CadEditableEntity = { id: 'l1', type: 'line', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], layer: 'WATER' };

describe('CAD editing geometry operations', () => {
  it('repairs duplicate consecutive polyline vertices without mutating source', () => {
    const damaged: CadEditableEntity = {
      id:'repair-me',type:'polyline',
      points:[{x:0,y:0},{x:0,y:0},{x:4,y:0},{x:4,y:4}],
      bulges:[0,0,0],layer:'WATER',
    };
    const repaired = repairCadPolyline(damaged);
    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      expect(repaired.changed).toBe(true);
      expect(repaired.entity.points).toEqual([{x:0,y:0},{x:4,y:0},{x:4,y:4}]);
      expect(repaired.entity.bulges).toEqual([0,0]);
    }
    expect(damaged.points).toHaveLength(4);
  });

  it('refuses to guess repairs for curved polylines', () => {
    const curved: CadEditableEntity = {
      id:'curved-repair',type:'polyline',points:[{x:0,y:0},{x:2,y:0},{x:4,y:0}],
      bulges:[0.5,0],layer:'WATER',
    };
    const result = repairCadPolyline(curved);
    expect(result.ok).toBe(false);
    expect(curved.points).toHaveLength(3);
  });

  it('applies valid edits atomically and leaves source unchanged on failure', () => {
    const valid = applyCadEditSafely([line], snapshot => moveEntities(snapshot, {x:1,y:2}));
    expect(valid.ok).toBe(true);
    if (valid.ok) expect(valid.entities[0].points[0]).toEqual({x:1,y:2});
    expect(line.points[0]).toEqual({x:0,y:0});

    const invalid = applyCadEditSafely([line], snapshot => {
      snapshot[0].points[1] = {x:0,y:0};
      return snapshot;
    });
    expect(invalid.ok).toBe(false);
    expect(line.points[1]).toEqual({x:10,y:0});

    const thrown = applyCadEditSafely([line], () => { throw new Error('edit rejected'); });
    expect(thrown).toEqual({ok:false,issues:['edit rejected']});
  });

  it('moves and copies entities without mutating originals', () => {
    expect(moveEntities([line], { x: 2, y: 3 })[0].points).toEqual([{ x: 2, y: 3 }, { x: 12, y: 3 }]);
    const copied = copyEntities([line], { x: 0, y: 5 }, () => 'copy-1');
    expect(copied[0].id).toBe('copy-1');
    expect(copied[0].points).toEqual([{ x: 0, y: 5 }, { x: 10, y: 5 }]);
    expect(line.points[0]).toEqual({ x: 0, y: 0 });
  });
  it('rotates around a pivot and mirrors about an arbitrary axis', () => {
    const rotated = rotateEntities([line], { x: 0, y: 0 }, 90);
    expect(rotated[0].points[1].x).toBeCloseTo(0);
    expect(rotated[0].points[1].y).toBeCloseTo(10);
    const mirrored = mirrorEntities([line], { x: 0, y: 0 }, { x: 0, y: 1 });
    expect(mirrored[0].points).toEqual([{ x: 0, y: 0 }, { x: -10, y: 0 }]);
  });
  it('rotates and mirrors rectangles as closed true four-corner polylines', () => {
    const rect: CadEditableEntity = { id: 'r', type: 'rect', points: [{ x: 0, y: 0 }, { x: 4, y: 2 }], layer: 'CIVIL' };
    const rotated = rotateEntities([rect], { x: 0, y: 0 }, 90)[0];
    expect(rotated.type).toBe('polyline');
    expect(rotated.points).toHaveLength(5);
    expect(rotated.points[0]).toEqual({ x: 0, y: 0 });
    expect(rotated.points[1].x).toBeCloseTo(0);
    expect(rotated.points[1].y).toBeCloseTo(4);
    expect(rotated.points[4]).toEqual(rotated.points[0]);
    const mirrored = mirrorEntities([rect], { x: 0, y: 0 }, { x: 0, y: 1 })[0];
    expect(mirrored.type).toBe('polyline');
    expect(mirrored.points[0].x).toBe(0);
    expect(mirrored.points[1].x).toBe(-4);
    expect(mirrored.points[4]).toEqual(mirrored.points[0]);
  });
  it('stretches only vertices inside the crossing window', () => {
    const poly: CadEditableEntity = { id: 'p', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 10 }], layer: 'WATER' };
    const result = stretchEntities([poly], { minX: 4, minY: 4, maxX: 6, maxY: 6 }, { x: 2, y: 0 });
    expect(result[0].points).toEqual([{ x: 0, y: 0 }, { x: 7, y: 5 }, { x: 10, y: 10 }]);
  });
  it('creates a rectangular array with predictable row and column spacing', () => {
    const result = rectangularArray([line], 2, 3, 20, 15, (() => { let n = 0; return () => 'array-' + ++n; })());
    expect(result).toHaveLength(5);
    expect(result[0].points[0]).toEqual({ x: 15, y: 0 });
    expect(result[2].points[0]).toEqual({ x: 0, y: 20 });
  });
  it('trims and extends line endpoints to cutting/boundary edges', () => {
    const cutter: CadEditableEntity = { id: 'c', type: 'line', points: [{ x: 5, y: -5 }, { x: 5, y: 5 }], layer: '0' };
    expect(trimLine(line, cutter, { x: 1, y: 0 }).points[0]).toEqual({ x: 5, y: 0 });
    const shortLine: CadEditableEntity = { ...line, points: [{ x: 0, y: 0 }, { x: 3, y: 0 }] };
    expect(extendLine(shortLine, cutter, 1).points[1]).toEqual({ x: 5, y: 0 });
    expect(() => extendLine(line, cutter, 1)).toThrow(/not beyond/);
    const finiteCutter: CadEditableEntity = { ...cutter, points: [{ x: 5, y: 4 }, { x: 5, y: 5 }] };
    expect(() => trimLine(line, finiteCutter, { x: 1, y: 0 })).toThrow(/finite cutting edge/);
  });
  it('offsets a line by a true perpendicular distance', () => {
    expect(offsetLine(line, 2).points).toEqual([{ x: 0, y: 2 }, { x: 10, y: 2 }]);
  });

  it('offsets open polylines with perpendicular segments and safe joins', () => {
    const poly:CadEditableEntity={id:'offset-me',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],layer:'WATER'};
    const result=offsetPolyline(poly,2);
    expect(result.points[0]).toEqual({x:0,y:2});
    expect(result.points[1].x).toBeCloseTo(8);
    expect(result.points[1].y).toBeCloseTo(2);
    expect(result.points[2]).toEqual({x:8,y:10});
    expect(result.id).not.toBe(poly.id);
    expect(()=>offsetPolyline({...poly,points:[{x:0,y:0},{x:0,y:0},{x:2,y:2}]},2)).toThrow(/zero-length/);
  });

  it('offsets collinear polyline segments continuously and rejects excessive mitres', () => {
    const straight:CadEditableEntity={id:'s',type:'polyline',points:[{x:0,y:0},{x:5,y:0},{x:10,y:0}],layer:'WATER'};
    expect(offsetPolyline(straight,2).points).toEqual([{x:0,y:2},{x:5,y:2},{x:10,y:2}]);
    const acute:CadEditableEntity={id:'a',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:0.1,y:0.1}],layer:'WATER'};
    expect(()=>offsetPolyline(acute,2)).toThrow(/miter exceeds/);
    const closed:CadEditableEntity={id:'closed',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10},{x:0,y:0}],layer:'WATER'};
    const inset=offsetPolyline(closed,1);
    expect(inset.points).toEqual([{x:1,y:1},{x:9,y:1},{x:9,y:9},{x:1,y:9},{x:1,y:1}]);
    const expanded=offsetPolyline(closed,1,-1);
    expect(expanded.points).toEqual([{x:-1,y:-1},{x:11,y:-1},{x:11,y:11},{x:-1,y:11},{x:-1,y:-1}]);
    expect(()=>offsetPolyline(closed,6)).toThrow(/collapses\/inverts|inward offset exceeds/);
    expect(()=>offsetPolyline({...straight,points:[{x:0,y:0},{x:5,y:0},{x:0,y:0}]},2)).toThrow(/three distinct vertices/);

  });
  it('chamfers and fillets an internal polyline corner', () => {
    const poly: CadEditableEntity = { id: 'p', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], layer: 'WATER' };
    const chamfered = chamferPolylineCorner(poly, 1, 2);
    expect(chamfered.points).toEqual([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 10, y: 2 }, { x: 10, y: 10 }]);
    const filleted = filletPolylineCorner(poly, 1, 2);
    expect(filleted.points).toHaveLength(4);
    expect(filleted.points[1]).toEqual({x:8,y:0});
    expect(filleted.points[2].x).toBeCloseTo(10);
    expect(filleted.points[2].y).toBeCloseTo(2);
    expect(filleted.bulges?.[1]).toBeCloseTo(Math.tan(Math.PI/8));
  });
  it('supports both trim endpoints and extension directions', () => {
    const cutter: CadEditableEntity = { id: 'c', type: 'line', points: [{ x: 5, y: -5 }, { x: 5, y: 5 }], layer: '0' };
    const trimmedEnd = trimLine(line, cutter, { x: 9, y: 0 });
    expect(trimmedEnd.points[1]).toEqual({ x: 5, y: 0 });
    const reversed: CadEditableEntity = { ...line, points: [{ x: 7, y: 0 }, { x: 10, y: 0 }] };
    const extendedStart = extendLine(reversed, cutter, 0);
    expect(extendedStart.points[0]).toEqual({ x: 5, y: 0 });
  });
  it('keeps fillet tangent points at the requested radius and rejects oversized corners', () => {
    const poly: CadEditableEntity = { id: 'p', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], layer: 'WATER' };
    const result = filletPolylineCorner(poly, 1, 2);
    const start = result.points[1], end = result.points[2];
    expect(start).toEqual({x:8,y:0});
    expect(end.x).toBeCloseTo(10);
    expect(end.y).toBeCloseTo(2);
    expect(result.points).toHaveLength(4);
    expect(result.bulges?.[1]).toBeCloseTo(Math.tan(Math.PI/8));
    expect(() => filletPolylineCorner(poly, 1, 11)).toThrow(/too large/);
    const curved:CadEditableEntity={...poly,bulges:[0.5,0]};
    expect(()=>chamferPolylineCorner(curved,1,1)).toThrow(/straight adjacent/);
  });

  it('flags self-intersecting closed polylines during geometry validation', () => {
    const bowtie: CadEditableEntity = {
      id: 'bowtie', type: 'polyline',
      points: [{x:0,y:0},{x:4,y:4},{x:0,y:4},{x:4,y:0},{x:0,y:0}],
      layer: 'WATER',
    };
    expect(validateCadEntities([bowtie]).some(issue => issue.includes('self-intersects'))).toBe(true);
    const square: CadEditableEntity = {
      id: 'square', type: 'polyline',
      points: [{x:0,y:0},{x:4,y:0},{x:4,y:4},{x:0,y:4},{x:0,y:0}],
      layer: 'WATER',
    };
    expect(validateCadEntities([square])).toEqual([]);
  });

  it('selects crossing geometry by exact segment/window intersection, not bounding boxes', () => {
    const cross:CadEditableEntity={id:'cross',type:'line',points:[{x:-5,y:5},{x:15,y:5}],layer:'0'};
    const falseHit:CadEditableEntity={id:'false',type:'line',points:[{x:-5,y:-5},{x:-1,y:-1}],layer:'0'};
    const inside:CadEditableEntity={id:'inside',type:'line',points:[{x:2,y:2},{x:8,y:8}],layer:'0'};
    const circle:CadEditableEntity={id:'circle',type:'circle',points:[{x:11,y:5}],radius:2,layer:'0'};
    const w={minX:0,minY:0,maxX:10,maxY:10};
    expect(selectEntitiesInWindow([cross,falseHit,inside,circle],w,true).map(x=>x.id)).toEqual(['cross','inside','circle']);
    expect(selectEntitiesInWindow([cross,falseHit,inside,circle],w,false).map(x=>x.id)).toEqual(['inside']);
  });


  it('counts collinear edge overlap as a crossing-window contact', () => {
    const alongBottom: CadEditableEntity = { id: 'edge-overlap', type: 'line', points: [{x:-2,y:0},{x:12,y:0}], layer: 'WATER' };
    expect(selectEntitiesInWindow([alongBottom], {minX:0,minY:0,maxX:10,maxY:10}, true)).toHaveLength(1);
    expect(selectEntitiesInWindow([alongBottom], {minX:0,minY:0,maxX:10,maxY:10}, false)).toHaveLength(0);
  });

  it('uses the circular arc rather than the tangent chord for crossing selection', () => {
    const poly:CadEditableEntity={id:'arc',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],layer:'WATER'};
    const fillet=filletPolylineCorner(poly,1,2);
    const window={minX:9.3,minY:0.5,maxX:9.5,maxY:0.7};
    expect(selectEntitiesInWindow([fillet],window,true)).toHaveLength(1);
    expect(selectEntitiesInWindow([fillet],window,false)).toHaveLength(0);
  });
  it('mirrors arc bulges and retains exact circular fillet geometry', () => {
    const poly:CadEditableEntity={id:'p',type:'polyline',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],layer:'WATER'};
    const fillet=filletPolylineCorner(poly,1,2);
    const bulge=fillet.bulges?.[1]||0;
    expect(bulge).not.toBe(0);
    expect(mirrorEntities([fillet],{x:0,y:0},{x:0,y:1})[0].bulges?.[1]).toBeCloseTo(-bulge);
    expect(()=>offsetPolyline(fillet,2)).toThrow(/curved polylines/);
  });
  it('creates unique IDs for every generated array entity', () => {
    let n = 0;
    const result = rectangularArray([line], 2, 2, 5, 5, () => 'generated-' + ++n);
    expect(new Set(result.map(item => item.id)).size).toBe(result.length);
  });
  it('trims and extends selected straight polyline segments', () => {
    const poly: CadEditableEntity = { id:'route', type:'polyline', points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}], layer:'WATER' };
    const cutter: CadEditableEntity = { id:'cut', type:'line', points:[{x:5,y:-5},{x:5,y:5}], layer:'0' };
    expect(trimPolylineSegment(poly,cutter,{x:1,y:0},0).points[0]).toEqual({x:5,y:0});
    const boundary: CadEditableEntity = { id:'boundary', type:'line', points:[{x:12,y:-5},{x:12,y:5}], layer:'0' };
    expect(extendPolylineSegment(poly,boundary,1,0).points[1]).toEqual({x:12,y:0});
    expect(() => trimPolylineSegment(poly,cutter,{x:1,y:0},1)).toThrow(/does not intersect/);
  });

  it('trims and extends bulged circular-arc polyline segments without losing curvature', () => {
    const quarterArc: CadEditableEntity = {
      id:'arc-route',type:'polyline',points:[{x:1,y:0},{x:0,y:1}],bulges:[Math.tan(Math.PI/8)],layer:'WATER',
    };
    const trimStart: CadEditableEntity = {id:'trim-start',type:'line',points:[{x:0.5,y:-1},{x:0.5,y:1}],layer:'0'};
    const trimmedStart=trimPolylineSegment(quarterArc,trimStart,{x:1,y:0},0);
    expect(trimmedStart.points[0].x).toBeCloseTo(0.5,8);
    expect(trimmedStart.points[0].y).toBeCloseTo(Math.sqrt(0.75),8);
    expect(trimmedStart.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/24),8);

    const trimEnd: CadEditableEntity = {id:'trim-end',type:'line',points:[{x:-1,y:0.5},{x:1,y:0.5}],layer:'0'};
    const trimmedEnd=trimPolylineSegment(quarterArc,trimEnd,{x:0,y:1},0);
    expect(trimmedEnd.points[1].x).toBeCloseTo(Math.sqrt(0.75),8);
    expect(trimmedEnd.points[1].y).toBeCloseTo(0.5,8);
    expect(trimmedEnd.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/24),8);

    const extendEnd: CadEditableEntity = {id:'extend-end',type:'line',points:[{x:-0.5,y:0.5},{x:-0.5,y:1}],layer:'0'};
    const extendedEnd=extendPolylineSegment(quarterArc,extendEnd,1,0);
    expect(extendedEnd.points[1].x).toBeCloseTo(-0.5,8);
    expect(extendedEnd.points[1].y).toBeCloseTo(Math.sqrt(0.75),8);
    expect(extendedEnd.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/6),8);

    const extendStart: CadEditableEntity = {id:'extend-start',type:'line',points:[{x:0.5,y:-0.5},{x:1,y:-0.5}],layer:'0'};
    const extendedStart=extendPolylineSegment(quarterArc,extendStart,0,0);
    expect(extendedStart.points[0].x).toBeCloseTo(Math.sqrt(0.75),8);
    expect(extendedStart.points[0].y).toBeCloseTo(-0.5,8);
    expect(extendedStart.bulges?.[0]).toBeCloseTo(Math.tan(Math.PI/6),8);
  });

  it('edits vertex and circle grips without mutating source geometry', () => {
    const moved = editEntityGrip(line, 1, { x: 12, y: 3 });
    expect(moved.points[1]).toEqual({ x: 12, y: 3 });
    expect(line.points[1]).toEqual({ x: 10, y: 0 });
    const circle: CadEditableEntity = { id: 'c1', type: 'circle', points: [{x: 2, y: 3}], radius: 4, layer: 'WATER' };
    expect(editEntityGrip(circle, 0, {x: 5, y: 6}).points[0]).toEqual({x: 5, y: 6});
    expect(editEntityGrip(circle, 1, {x: 2, y: 8}).radius).toBe(5);
    expect(() => editEntityGrip(circle, 2, {x: 0, y: 0})).toThrow(/grip index/);
    const rectangle: CadEditableEntity = { id: 'r1', type: 'rect', points: [{x:0,y:0},{x:10,y:8}], layer: 'WATER' };
    expect(editEntityGrip(rectangle, 0, {x:-2,y:-3}).points).toEqual([{x:-2,y:-3},{x:10,y:8}]);
    expect(editEntityGrip(rectangle, 1, {x:12,y:-2}).points).toEqual([{x:0,y:-2},{x:12,y:8}]);
    expect(editEntityGrip(rectangle, 2, {x:12,y:9}).points).toEqual([{x:0,y:0},{x:12,y:9}]);
    expect(editEntityGrip(rectangle, 3, {x:-2,y:9}).points).toEqual([{x:-2,y:0},{x:10,y:9}]);
    expect(() => editEntityGrip(rectangle, 4, {x:0,y:0})).toThrow(/Rectangle grip index/);
  });

  it('keeps closed polyline grips closed when editing either copy of the seam vertex', () => {
    const closed: CadEditableEntity = {
      id: 'closed-grip', type: 'polyline',
      points: [{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10},{x:0,y:0}],
      layer: 'WATER',
    };
    const movedFirst = editEntityGrip(closed, 0, {x:-2,y:-3});
    expect(movedFirst.points[0]).toEqual({x:-2,y:-3});
    expect(movedFirst.points[movedFirst.points.length-1]).toEqual({x:-2,y:-3});
    const movedClosing = editEntityGrip(closed, 4, {x:2,y:3});
    expect(movedClosing.points[0]).toEqual({x:2,y:3});
    expect(movedClosing.points[4]).toEqual({x:2,y:3});
    expect(closed.points[0]).toEqual({x:0,y:0});
    expect(closed.points[4]).toEqual({x:0,y:0});
  });

  it('scales geometry accurately and preserves circular arc orientation', () => {
    expect(scaleEntities([line], {x: 0, y: 0}, 2)[0].points[1]).toEqual({x: 20, y: 0});
    const circle: CadEditableEntity = { id: 'c1', type: 'circle', points: [{x: 1, y: 1}], radius: 3, layer: 'WATER' };
    expect(scaleEntities([circle], {x: 0, y: 0}, 2)[0].radius).toBe(6);
    const arc: CadEditableEntity = { id: 'a1', type: 'polyline', points: [{x:0,y:0},{x:4,y:0}], bulges: [0.5], layer: 'WATER' };
    expect(scaleEntities([arc], {x:0,y:0}, -1, 1)[0].bulges?.[0]).toBe(-0.5);
    expect(() => scaleEntities([circle], {x:0,y:0}, 2, 1)).toThrow(/Non-uniform scaling/);
    expect(() => scaleEntities([arc], {x:0,y:0}, 2, 1)).toThrow(/Non-uniform scaling/);
  });

  it('validates entity structure and reports duplicate IDs and malformed circles', () => {
    const malformed: CadEditableEntity = { id: 'bad', type: 'circle', points: [{x:0,y:0}], radius: 0, layer: '0' };
    const issues = validateCadEntities([line, {...line}, malformed]);
    expect(issues.some(issue => issue.includes('duplicate entity ID'))).toBe(true);
    expect(issues.some(issue => issue.includes('positive finite radius'))).toBe(true);
    expect(validateCadEntities([line])).toEqual([]);
    const importedDxf: CadEditableEntity = { id:'dxf-poly', type:'polyline', points:[{x:0,y:0},{x:5,y:0},{x:10,y:0}], bulges:[0,0,0], layer:'WATER' };
    expect(validateCadEntities([importedDxf])).toEqual([]);
  });

  it('rejects closed polylines that enclose no area', () => {
    const collapsed: CadEditableEntity = {
      id:'collapsed-ring',type:'polyline',
      points:[{x:0,y:0},{x:2,y:0},{x:4,y:0},{x:0,y:0}],layer:'WATER',
    };
    expect(validateCadEntities([collapsed]).some(issue => issue.includes('non-zero area'))).toBe(true);
  });

  it('blocks zero-length lines, zero-area rectangles, duplicate polyline vertices and blank layers', () => {
    const invalid: CadEditableEntity[] = [
      {id:'zero-line',type:'line',points:[{x:1,y:1},{x:1,y:1}],layer:'0'},
      {id:'zero-rect',type:'rect',points:[{x:0,y:0},{x:0,y:4}],layer:'0'},
      {id:'duplicate-vertex',type:'polyline',points:[{x:0,y:0},{x:0,y:0}],layer:'WATER'},
      {id:'blank-layer',type:'line',points:[{x:0,y:0},{x:1,y:1}],layer:'  '},
    ];
    const issues=validateCadEntities(invalid);
    expect(issues.some(issue=>issue.includes('non-zero length'))).toBe(true);
    expect(issues.some(issue=>issue.includes('non-zero width and height'))).toBe(true);
    expect(issues.some(issue=>issue.includes('consecutive polyline vertices'))).toBe(true);
    expect(issues.some(issue=>issue.includes('layer name must not be empty'))).toBe(true);
  });

  it('rejects degenerate geometry and invalid array dimensions', () => {
    expect(() => mirrorEntities([line], { x: 1, y: 1 }, { x: 1, y: 1 })).toThrow(/non-zero/);
    expect(() => rectangularArray([line], 0, 2, 1, 1)).toThrow(/positive integers/);
    expect(() => offsetLine({ ...line, points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] }, 2)).toThrow(/zero-length/);
    expect(() => stretchEntities([line], { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity }, { x: 1, y: 0 })).toThrow(/finite/);
  });

  it('validates closed polyline area independently of its world-coordinate offset', () => {
    const shifted: CadEditableEntity = {
      id:'shifted-square',type:'polyline',
      points:[{x:1e12,y:1e12},{x:1e12+4,y:1e12},{x:1e12+4,y:1e12+4},{x:1e12,y:1e12+4},{x:1e12,y:1e12}],
      layer:'WATER',
    };
    expect(validateCadEntities([shifted])).toEqual([]);
  });

});
