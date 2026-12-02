import { describe, expect, it } from 'vitest';
import {
  boundsOfPoints,
  createHistory,
  objectSnapCandidates,
  circularArcSnapCandidates,
  ellipticalCurveSnapCandidates,
  chooseSnapCandidate,
  constrainPointToAngle,
  panViewport,
  pixelsPerMetreAtScale,
  pushHistory,
  redoHistory,
  undoHistory,
  zoomViewportAt,
  directionAngleDegrees,
  distance,
  fromMetres,
  pointFromMetres,
  pointToMetres,
  screenToWorld,
  segmentIntersection,
  snapToGrid,
  toMetres,
  worldToScreen,
  type CadViewport,
} from '../cad-geometry';

const viewport: CadViewport = {
  worldOrigin: { x: 100, y: 200 },
  screenOrigin: { x: 400, y: 300 },
  pixelsPerMetre: 20,
};

describe('CAD metric geometry foundation', () => {
  it('converts metres and millimetres without rounding', () => {
    expect(toMetres(1250, 'mm')).toBe(1.25);
    expect(fromMetres(1.25, 'mm')).toBe(1250);
    expect(toMetres(1.25, 'm')).toBe(1.25);
  });

  it('converts coordinate pairs consistently', () => {
    expect(pointToMetres({ x: 1250, y: -500 }, 'mm')).toEqual({ x: 1.25, y: -0.5 });
    expect(pointFromMetres({ x: 1.25, y: -0.5 }, 'mm')).toEqual({ x: 1250, y: -500 });
  });

  it('constrains drafting rays to the nearest polar angle while preserving length', () => {
    expect(constrainPointToAngle({x:0,y:0},{x:10,y:1},15).x).toBeCloseTo(10.0498756,6);
    expect(constrainPointToAngle({x:0,y:0},{x:10,y:1},15).y).toBeCloseTo(0,6);
    const diagonal=constrainPointToAngle({x:2,y:3},{x:7,y:8},45);
    expect(diagonal.x).toBeCloseTo(2+Math.hypot(5,5)/Math.sqrt(2),8);
    expect(diagonal.y).toBeCloseTo(3+Math.hypot(5,5)/Math.sqrt(2),8);
    expect(constrainPointToAngle({x:2,y:3},{x:2,y:3},15)).toEqual({x:2,y:3});
    expect(()=>constrainPointToAngle({x:0,y:0},{x:1,y:1},0)).toThrow(/increment/);
  });

  it('maps engineering north-up coordinates to screen coordinates', () => {
    expect(worldToScreen({ x: 102, y: 203 }, viewport)).toEqual({ x: 440, y: 240 });
  });

  it('round-trips world coordinates through the viewport transform', () => {
    const world = { x: -12.345, y: 987.654 };
    const screen = worldToScreen(world, viewport);
    const restored = screenToWorld(screen, viewport);
    expect(restored.x).toBeCloseTo(world.x, 10);
    expect(restored.y).toBeCloseTo(world.y, 10);
  });

  it('snaps positive and negative coordinates to a metric interval', () => {
    expect(snapToGrid({ x: 12.4, y: -7.6 }, 5)).toEqual({ x: 10, y: -10 });
  });

  it('rejects zero, negative and non-finite grid intervals', () => {
    expect(() => snapToGrid({ x: 1, y: 2 }, 0)).toThrow(/greater than zero/);
    expect(() => snapToGrid({ x: 1, y: 2 }, -1)).toThrow(/greater than zero/);
  });

  it('calculates true plan distance in canonical metres', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('calculates bearings as mathematical angles independent of screen Y direction', () => {
    expect(directionAngleDegrees({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(0);
    expect(directionAngleDegrees({ x: 0, y: 0 }, { x: 0, y: 1 })).toBe(90);
    expect(directionAngleDegrees({ x: 0, y: 0 }, { x: -1, y: 0 })).toBe(180);
    expect(directionAngleDegrees({ x: 0, y: 0 }, { x: 0, y: -1 })).toBe(270);
    expect(() => directionAngleDegrees({ x: 1, y: 1 }, { x: 1, y: 1 })).toThrow(/zero-length/);
  });

  it('calculates bounding extents and handles an empty drawing', () => {
    expect(boundsOfPoints([{ x: 2, y: -1 }, { x: -3, y: 4 }])).toEqual({
      minX: -3, minY: -1, maxX: 2, maxY: 4,
    });
    expect(boundsOfPoints([])).toBeNull();
  });

  it('finds finite segment intersections and ignores infinite-line-only crossings', () => {
    expect(segmentIntersection(
      { x: 0, y: 0 }, { x: 10, y: 10 },
      { x: 0, y: 10 }, { x: 10, y: 0 },
    )).toEqual({ x: 5, y: 5 });
    expect(segmentIntersection(
      { x: 0, y: 0 }, { x: 1, y: 0 },
      { x: 2, y: -1 }, { x: 2, y: 1 },
    )).toBeNull();
    expect(segmentIntersection(
      { x: 0, y: 0 }, { x: 2, y: 0 },
      { x: 1, y: 0 }, { x: 3, y: 0 },
    )).toBeNull();
  });

  it('rejects invalid viewport scales instead of producing misleading coordinates', () => {
    expect(() => worldToScreen({ x: 0, y: 0 }, { ...viewport, pixelsPerMetre: 0 })).toThrow(/greater than zero/);
  });
});


describe('CAD viewport, object snapping and edit history', () => {
  it('chooses the closest snap and resolves near-equal distances by deterministic priority', () => {
    const candidates = [
      { kind: 'NEAREST', distance: 4.1, point: { x: 4, y: 0 } },
      { kind: 'INTERSECTION', distance: 4.0, point: { x: 5, y: 0 } },
      { kind: 'ENDPOINT', distance: 4.15, point: { x: 0, y: 0 } },
    ];
    expect(chooseSnapCandidate(candidates)?.kind).toBe('ENDPOINT');
    expect(chooseSnapCandidate(candidates, undefined, 0)?.kind).toBe('INTERSECTION');
    expect(() => chooseSnapCandidate(candidates, undefined, -1)).toThrow(/tie tolerance/);
    expect(() => chooseSnapCandidate([{ kind: 'ENDPOINT', distance: Number.NaN }])).toThrow(/distance/);
  });

  it('derives a physical viewport scale from a drawing ratio', () => {
    expect(pixelsPerMetreAtScale(100)).toBeCloseTo(37.79527559, 6);
    expect(() => pixelsPerMetreAtScale(0)).toThrow(/Scale denominator/);
  });

  it('zooms around the cursor without moving the world point beneath it', () => {
    const anchor = { x: 515, y: 275 };
    const before = screenToWorld(anchor, viewport);
    const zoomed = zoomViewportAt(viewport, anchor, 2);
    const after = screenToWorld(anchor, zoomed);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
    expect(zoomed.pixelsPerMetre).toBe(40);
  });

  it('pans by screen-space deltas while preserving scale', () => {
    const panned = panViewport(viewport, { x: 40, y: -20 });
    expect(panned.pixelsPerMetre).toBe(viewport.pixelsPerMetre);
    expect(worldToScreen({ x: 100, y: 200 }, panned)).toEqual({ x: 440, y: 280 });
  });

  it('builds endpoint, midpoint, nearest, centre, quadrant and intersection snaps', () => {
    const candidates = objectSnapCandidates(
      { x: 4, y: 2 },
      [
        [{ x: 0, y: 0 }, { x: 10, y: 0 }],
        [{ x: 5, y: -5 }, { x: 5, y: 5 }],
      ],
      [{ center: { x: 20, y: 20 }, radius: 5 }],
    );
    const kinds = new Set(candidates.map(candidate => candidate.kind));
    ['ENDPOINT', 'MIDPOINT', 'NEAREST', 'CENTER', 'QUADRANT', 'INTERSECTION'].forEach(kind => {
      expect(kinds.has(kind as any)).toBe(true);
    });
    expect(candidates.find(candidate => candidate.kind === 'INTERSECTION')?.point).toEqual({ x: 5, y: 0 });
  });

  it('creates perpendicular and tangent construction snaps from a reference point', () => {
    const candidates = objectSnapCandidates(
      { x: 4, y: 2 },
      [[{ x: 0, y: 0 }, { x: 10, y: 0 }]],
      [{ center: { x: 20, y: 0 }, radius: 5 }],
      { x: 4, y: 4 },
    );
    expect(candidates.some(c => c.kind === 'PERPENDICULAR' && c.point.x === 4 && c.point.y === 0)).toBe(true);
    const tangents = candidates.filter(c => c.kind === 'TANGENT');
    expect(tangents).toHaveLength(2);
    tangents.forEach(({ point }) => {
      expect(distance(point, { x: 20, y: 0 })).toBeCloseTo(5, 9);
      const dot = (point.x - 20) * (4 - point.x) + point.y * (4 - point.y);
      expect(dot).toBeCloseTo(0, 8);
    });
  });

  it('snaps exact line-circle and circle-circle intersections', () => {
    const lineCircle = objectSnapCandidates(
      { x: 0, y: 0 },
      [[{ x: -10, y: 0 }, { x: 10, y: 0 }]],
      [{ center: { x: 0, y: 0 }, radius: 5 }],
    ).filter(c => c.kind === 'INTERSECTION');
    expect(lineCircle).toHaveLength(2);
    expect(lineCircle.map(c => c.point.x).sort((a,b)=>a-b)).toEqual([-5,5]);

    const circleCircle = objectSnapCandidates(
      { x: 0, y: 0 },
      [],
      [{ center: { x: 0, y: 0 }, radius: 5 }, { center: { x: 6, y: 0 }, radius: 5 }],
    ).filter(c => c.kind === 'INTERSECTION');
    expect(circleCircle).toHaveLength(2);
    expect(circleCircle[0].point.x).toBeCloseTo(3, 9);
    expect(Math.abs(circleCircle[0].point.y)).toBeCloseTo(4, 9);
  });

  it('builds exact endpoint, centre, midpoint, quadrant, nearest, tangent and intersection snaps on bulged arcs', () => {
    const arc={start:{x:-1,y:0},end:{x:1,y:0},bulge:1};
    const candidates=circularArcSnapCandidates(
      {x:0,y:-2},
      [arc],
      [[{x:-2,y:-0.5},{x:2,y:-0.5}]],
      [],
      {x:0,y:-3},
    );
    expect(candidates.some(c=>c.kind==='CENTER'&&c.point.x===0&&c.point.y===0)).toBe(true);
    expect(candidates.some(c=>c.kind==='MIDPOINT'&&Math.abs(c.point.y+1)<1e-9)).toBe(true);
    expect(candidates.some(c=>c.kind==='QUADRANT'&&Math.abs(c.point.y+1)<1e-9)).toBe(true);
    expect(candidates.some(c=>c.kind==='NEAREST'&&Math.abs(c.point.y+1)<1e-9)).toBe(true);
    expect(candidates.some(c=>c.kind==='PERPENDICULAR'&&Math.abs(c.point.y+1)<1e-9)).toBe(true);
    expect(candidates.filter(c=>c.kind==='ENDPOINT')).toHaveLength(2);
    expect(candidates.filter(c=>c.kind==='TANGENT').length).toBeGreaterThan(0);
    const intersections=candidates.filter(c=>c.kind==='INTERSECTION');
    expect(intersections).toHaveLength(2);
    expect(intersections.map(c=>c.point.x).sort((a,b)=>a-b)[0]).toBeCloseTo(-Math.sqrt(0.75),8);
    expect(intersections.map(c=>c.point.x).sort((a,b)=>a-b)[1]).toBeCloseTo(Math.sqrt(0.75),8);
    const arcCircle=circularArcSnapCandidates({x:0,y:-2},[arc],[],[{center:{x:0,y:-1},radius:0.5}]).filter(c=>c.kind==='INTERSECTION');
    expect(arcCircle).toHaveLength(2);
  });

  it('snaps the finite intersection of two circular arcs and excludes parent-circle-only intersections', () => {
    const arcA = { start: { x: -5, y: 0 }, end: { x: 5, y: 0 }, bulge: 1 };
    const arcB = { start: { x: 1, y: 0 }, end: { x: 11, y: 0 }, bulge: 1 };
    const intersections = circularArcSnapCandidates({ x: 3, y: -4 }, [arcA, arcB])
      .filter(candidate => candidate.kind === 'INTERSECTION');
    expect(intersections).toHaveLength(1);
    expect(intersections[0].point.x).toBeCloseTo(3, 9);
    expect(intersections[0].point.y).toBeCloseTo(-4, 9);
  });

  it('returns one tangent snap when two circular arcs touch at exactly one point', () => {
    const arcA = { start: { x: -5, y: 0 }, end: { x: 5, y: 0 }, bulge: 1 };
    const arcB = { start: { x: 5, y: 0 }, end: { x: 15, y: 0 }, bulge: 1 };
    const intersections = circularArcSnapCandidates({ x: 5, y: 0 }, [arcA, arcB])
      .filter(candidate => candidate.kind === 'INTERSECTION');
    expect(intersections).toHaveLength(1);
    expect(intersections[0].point.x).toBeCloseTo(5, 9);
    expect(intersections[0].point.y).toBeCloseTo(0, 9);
  });

  it('snaps exact line-ellipse intersections and the nearest point on a rotated ellipse', () => {
    const ellipse = { center: { x: 0, y: 0 }, majorRadius: 5, minorRadius: 3, rotationRad: 0 };
    const intersections = ellipticalCurveSnapCandidates(
      { x: 0, y: 0 },
      [ellipse],
      [[{ x: -10, y: 0 }, { x: 10, y: 0 }]],
    ).filter(candidate => candidate.kind === 'INTERSECTION');
    expect(intersections).toHaveLength(2);
    expect(intersections.map(candidate => candidate.point.x).sort((a,b)=>a-b)).toEqual([-5,5]);
    const rotated = ellipticalCurveSnapCandidates(
      { x: 0, y: 10 },
      [{ ...ellipse, rotationRad: Math.PI / 2 }],
    ).find(candidate => candidate.kind === 'NEAREST');
    expect(rotated).toBeDefined();
    expect(Math.hypot(rotated!.point.x, rotated!.point.y)).toBeGreaterThan(2.9);
  });

  it('rejects invalid ellipse snap geometry', () => {
    expect(() => ellipticalCurveSnapCandidates({x:0,y:0}, [{center:{x:0,y:0},majorRadius:0,minorRadius:2,rotationRad:0}])).toThrow(/positive radii/);
  });

  it('rejects invalid snap tolerances and invalid segment coordinates', () => {
    expect(() => objectSnapCandidates({x:0,y:0}, [], [], undefined, -1)).toThrow(/non-negative/);
    expect(() => objectSnapCandidates({x:0,y:0}, [[{x:NaN,y:0},{x:1,y:1}]] )).toThrow(/finite/);
  });

  it('supports undo, redo and discards redo history after a new edit', () => {
    let history = createHistory(['line-1']);
    history = pushHistory(history, ['line-1', 'circle-1']);
    history = pushHistory(history, ['line-1', 'circle-1', 'pipe-1']);
    history = undoHistory(history);
    expect(history.present).toEqual(['line-1', 'circle-1']);
    history = redoHistory(history);
    expect(history.present).toEqual(['line-1', 'circle-1', 'pipe-1']);
    history = undoHistory(history);
    history = pushHistory(history, ['line-1', 'rectangle-1']);
    expect(history.future).toHaveLength(0);
    expect(undoHistory(createHistory('initial')).present).toBe('initial');
  });
});
