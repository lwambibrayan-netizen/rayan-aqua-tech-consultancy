/**
 * RayanAqua CAD geometry kernel.
 *
 * Engineering coordinates are stored in metres in a right-handed 2D world
 * (X east/right, Y north/up). Screen coordinates are a separate presentation
 * space and must never be persisted as engineering coordinates.
 */
import { classifySegmentIntersection, CAD_PRECISION } from './cad-precision';

export type CadUnit = 'm' | 'mm';

export type Point2D = { x: number; y: number };

export type CadViewport = {
  /** World coordinate at the screen origin, in metres. */
  worldOrigin: Point2D;
  /** Screen coordinate of the viewport origin, in CSS pixels. */
  screenOrigin: Point2D;
  /** Display scale in CSS pixels per metre. Must be finite and > 0. */
  pixelsPerMetre: number;
};

export type CadBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export const CAD_DOCUMENT_SCHEMA_VERSION = 1;
export const CAD_INTERNAL_LENGTH_UNIT = 'm' as const;

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) throw new Error(`${label} must be a finite number.`);
}

function assertViewport(viewport: CadViewport): void {
  assertFinite(viewport.worldOrigin.x, 'World origin X');
  assertFinite(viewport.worldOrigin.y, 'World origin Y');
  assertFinite(viewport.screenOrigin.x, 'Screen origin X');
  assertFinite(viewport.screenOrigin.y, 'Screen origin Y');
  if (!Number.isFinite(viewport.pixelsPerMetre) || viewport.pixelsPerMetre <= 0) {
    throw new Error('Viewport pixelsPerMetre must be a finite number greater than zero.');
  }
}

/** Convert a length to the CAD kernel's canonical metre unit. */
export function toMetres(value: number, unit: CadUnit): number {
  assertFinite(value, 'Length');
  if (unit === 'm') return value;
  if (unit === 'mm') return value / 1000;
  throw new Error(`Unsupported CAD length unit: ${String(unit)}`);
}

/** Convert a canonical metre length into the requested display unit. */
export function fromMetres(valueInMetres: number, unit: CadUnit): number {
  assertFinite(valueInMetres, 'Length');
  if (unit === 'm') return valueInMetres;
  if (unit === 'mm') return valueInMetres * 1000;
  throw new Error(`Unsupported CAD length unit: ${String(unit)}`);
}

/** Convert a point expressed in a selected unit into canonical metres. */
export function pointToMetres(point: Point2D, unit: CadUnit): Point2D {
  return { x: toMetres(point.x, unit), y: toMetres(point.y, unit) };
}

/** Convert canonical metre coordinates into a selected display unit. */
export function pointFromMetres(point: Point2D, unit: CadUnit): Point2D {
  return { x: fromMetres(point.x, unit), y: fromMetres(point.y, unit) };
}

/** Convert an engineering-world point (metres) into screen pixels. */
export function worldToScreen(point: Point2D, viewport: CadViewport): Point2D {
  assertViewport(viewport);
  assertFinite(point.x, 'Point X');
  assertFinite(point.y, 'Point Y');
  return {
    x: viewport.screenOrigin.x + (point.x - viewport.worldOrigin.x) * viewport.pixelsPerMetre,
    y: viewport.screenOrigin.y - (point.y - viewport.worldOrigin.y) * viewport.pixelsPerMetre,
  };
}

/** Convert screen pixels back into engineering-world coordinates (metres). */
export function screenToWorld(point: Point2D, viewport: CadViewport): Point2D {
  assertViewport(viewport);
  assertFinite(point.x, 'Screen X');
  assertFinite(point.y, 'Screen Y');
  return {
    x: viewport.worldOrigin.x + (point.x - viewport.screenOrigin.x) / viewport.pixelsPerMetre,
    y: viewport.worldOrigin.y - (point.y - viewport.screenOrigin.y) / viewport.pixelsPerMetre,
  };
}

/** Round a world point to the nearest metric grid interval, in metres. */
export function snapToGrid(point: Point2D, gridIntervalMetres: number): Point2D {
  assertFinite(point.x, 'Point X');
  assertFinite(point.y, 'Point Y');
  if (!Number.isFinite(gridIntervalMetres) || gridIntervalMetres <= 0) {
    throw new Error('Grid interval must be a finite number greater than zero.');
  }
  const round = (value: number) => Math.round(value / gridIntervalMetres) * gridIntervalMetres;
  return { x: round(point.x), y: round(point.y) };
}

export function distance(a: Point2D, b: Point2D): number {
  assertFinite(a.x, 'Point A X');
  assertFinite(a.y, 'Point A Y');
  assertFinite(b.x, 'Point B X');
  assertFinite(b.y, 'Point B Y');
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Return the included direction angle from A to B in degrees, clockwise-positive screen-independent math (CCW from +X). */
/** Constrain a cursor ray to the nearest angular increment while preserving its length. */
export function constrainPointToAngle(anchor: Point2D, cursor: Point2D, incrementDegrees = 15): Point2D {
  [anchor,cursor].forEach(point=>{assertFinite(point.x,'Point X');assertFinite(point.y,'Point Y');});
  if(!Number.isFinite(incrementDegrees)||incrementDegrees<=0||incrementDegrees>360)throw new Error('Polar angle increment must be greater than 0 and no more than 360 degrees.');
  const dx=cursor.x-anchor.x,dy=cursor.y-anchor.y,length=Math.hypot(dx,dy);
  if(length<=Number.EPSILON)return {...anchor};
  const increment=incrementDegrees*Math.PI/180;
  const angle=Math.round(Math.atan2(dy,dx)/increment)*increment;
  return {x:anchor.x+length*Math.cos(angle),y:anchor.y+length*Math.sin(angle)};
}

export function directionAngleDegrees(a: Point2D, b: Point2D): number {
  assertFinite(a.x, 'Point A X');
  assertFinite(a.y, 'Point A Y');
  assertFinite(b.x, 'Point B X');
  assertFinite(b.y, 'Point B Y');
  if (a.x === b.x && a.y === b.y) throw new Error('A direction angle is undefined for a zero-length segment.');
  const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  return (angle + 360) % 360;
}

export function boundsOfPoints(points: Point2D[]): CadBounds | null {
  if (!points.length) return null;
  points.forEach(point => {
    assertFinite(point.x, 'Point X');
    assertFinite(point.y, 'Point Y');
  });
  return points.reduce<CadBounds>((bounds, point) => ({
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y),
  }), {
    minX: points[0].x,
    minY: points[0].y,
    maxX: points[0].x,
    maxY: points[0].y,
  });
}

/** Segment intersection, including endpoints. Collinear overlap returns null for legacy callers. */
export function segmentIntersection(
  a: Point2D, b: Point2D, c: Point2D, d: Point2D,
  tolerance: number = CAD_PRECISION.tight.absolute,
): Point2D | null {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('Tolerance must be non-negative.');
  const result = classifySegmentIntersection(
    { a, b }, { a: c, b: d },
    { absolute: tolerance, relative: 0 },
  );
  return result.kind === 'point' ? result.point : null;
}


/** Standard CSS reference density; callers may supply the actual display density. */
export const CSS_PIXELS_PER_INCH = 96;

/** Derive CSS pixels per model metre for a paper scale such as 1:100. */
export function pixelsPerMetreAtScale(
  scaleDenominator: number,
  pixelsPerInch = CSS_PIXELS_PER_INCH,
): number {
  if (!Number.isFinite(scaleDenominator) || scaleDenominator <= 0) {
    throw new Error('Scale denominator must be a finite number greater than zero.');
  }
  if (!Number.isFinite(pixelsPerInch) || pixelsPerInch <= 0) {
    throw new Error('Pixels per inch must be a finite number greater than zero.');
  }
  // One model metre is 1000 mm; at 1:N it occupies 1000/N paper mm.
  return (1000 / scaleDenominator) * (pixelsPerInch / 25.4);
}

/** Zoom around a screen-space anchor while keeping the world point under it fixed. */
export function zoomViewportAt(
  viewport: CadViewport,
  screenAnchor: Point2D,
  zoomFactor: number,
  minPixelsPerMetre = 0.001,
  maxPixelsPerMetre = 1e7,
): CadViewport {
  assertViewport(viewport);
  assertFinite(screenAnchor.x, 'Zoom anchor X');
  assertFinite(screenAnchor.y, 'Zoom anchor Y');
  if (!Number.isFinite(zoomFactor) || zoomFactor <= 0) throw new Error('Zoom factor must be greater than zero.');
  if (!Number.isFinite(minPixelsPerMetre) || !Number.isFinite(maxPixelsPerMetre) ||
      minPixelsPerMetre <= 0 || maxPixelsPerMetre < minPixelsPerMetre) {
    throw new Error('Invalid zoom limits.');
  }
  const anchorWorld = screenToWorld(screenAnchor, viewport);
  const pixelsPerMetre = Math.min(maxPixelsPerMetre, Math.max(minPixelsPerMetre, viewport.pixelsPerMetre * zoomFactor));
  return {
    ...viewport,
    pixelsPerMetre,
    worldOrigin: {
      x: anchorWorld.x - (screenAnchor.x - viewport.screenOrigin.x) / pixelsPerMetre,
      y: anchorWorld.y + (screenAnchor.y - viewport.screenOrigin.y) / pixelsPerMetre,
    },
  };
}

/** Pan by a screen-pixel delta. Positive screen Y moves the drawing down. */
export function panViewport(viewport: CadViewport, deltaScreen: Point2D): CadViewport {
  assertViewport(viewport);
  assertFinite(deltaScreen.x, 'Pan delta X');
  assertFinite(deltaScreen.y, 'Pan delta Y');
  return {
    ...viewport,
    worldOrigin: {
      x: viewport.worldOrigin.x - deltaScreen.x / viewport.pixelsPerMetre,
      y: viewport.worldOrigin.y + deltaScreen.y / viewport.pixelsPerMetre,
    },
  };
}

export type SnapKind = 'ENDPOINT' | 'MIDPOINT' | 'CENTER' | 'QUADRANT' | 'NEAREST' | 'INTERSECTION' | 'PERPENDICULAR' | 'TANGENT';

export type EllipseSnapGeometry = { center: Point2D; majorRadius: number; minorRadius: number; rotationRad: number };

/** Exact line/ellipse intersections and analytic axis/nearest snaps for authored ellipses. */
export function ellipticalCurveSnapCandidates(
  cursor: Point2D,
  ellipses: EllipseSnapGeometry[],
  segments: Array<[Point2D, Point2D]> = [],
  tolerance = CAD_PRECISION.tight.absolute,
): SnapCandidate[] {
  const finite = (v: number) => Number.isFinite(v);
  if (![cursor.x,cursor.y,tolerance].every(finite) || tolerance < 0) throw new Error('Ellipse snap coordinates and tolerance must be finite; tolerance must be non-negative.');
  const candidates: SnapCandidate[] = [];
  for (const ellipse of ellipses) {
    const {center,majorRadius:a,minorRadius:b,rotationRad:rotation} = ellipse;
    if (![center.x,center.y,a,b,rotation].every(finite) || a <= 0 || b <= 0) throw new Error('Ellipse snap geometry requires finite centre, positive radii and finite rotation.');
    const c=Math.cos(rotation), sn=Math.sin(rotation);
    const toLocal=(p:Point2D)=>{const x=p.x-center.x,y=p.y-center.y;return {x:x*c+y*sn,y:-x*sn+y*c};};
    const toWorld=(p:Point2D)=>({x:center.x+p.x*c-p.y*sn,y:center.y+p.x*sn+p.y*c});
    const localCursor=toLocal(cursor);
    // Newton minimization of squared distance; multiple seeds avoid choosing the wrong stationary point.
    let nearest:Point2D|undefined, nearestDistance=Infinity;
    for(let seed=0;seed<16;seed++){
      let t=seed*Math.PI/8;
      for(let iteration=0;iteration<24;iteration++){
        const ct=Math.cos(t),st=Math.sin(t);
        const x=a*ct,y=b*st,dx=-a*st,dy=b*ct,ddx=-a*ct,ddy=-b*st;
        const f=(x-localCursor.x)*dx+(y-localCursor.y)*dy;
        const fp=dx*dx+dy*dy+(x-localCursor.x)*ddx+(y-localCursor.y)*ddy;
        if(Math.abs(fp)<1e-14)break;
        const step=f/fp;t-=Math.max(-0.5,Math.min(0.5,step));
        if(Math.abs(step)<1e-12)break;
      }
      const point={x:a*Math.cos(t),y:b*Math.sin(t)};
      const d=Math.hypot(point.x-localCursor.x,point.y-localCursor.y);
      if(d<nearestDistance){nearestDistance=d;nearest=point;}
    }
    if(nearest)candidates.push({point:toWorld(nearest),kind:'NEAREST'});
    for(const point of [{x:a,y:0},{x:-a,y:0},{x:0,y:b},{x:0,y:-b}])candidates.push({point:toWorld(point),kind:'QUADRANT'});
    for(const [worldA,worldB] of segments){
      const p=toLocal(worldA),q=toLocal(worldB),dx=q.x-p.x,dy=q.y-p.y;
      const A=dx*dx/(a*a)+dy*dy/(b*b);
      const B=2*(p.x*dx/(a*a)+p.y*dy/(b*b));
      const C=p.x*p.x/(a*a)+p.y*p.y/(b*b)-1;
      if(A<=1e-24)continue;
      const discriminant=B*B-4*A*C;
      if(discriminant < -tolerance)continue;
      const root=Math.sqrt(Math.max(0,discriminant));
      const roots=discriminant<=tolerance?[(-B)/(2*A)]:[(-B-root)/(2*A),(-B+root)/(2*A)];
      for(const t of roots)if(t>=-tolerance&&t<=1+tolerance)candidates.push({point:toWorld({x:p.x+t*dx,y:p.y+t*dy}),kind:'INTERSECTION'});
    }
  }
  const unique:SnapCandidate[]=[];
  for(const candidate of candidates)if(!unique.some(item=>item.kind===candidate.kind&&distance(item.point,candidate.point)<=tolerance))unique.push(candidate);
  return unique;
}

export type SnapCandidate = { point: Point2D; kind: SnapKind };

/** Stable default snap priority used only when candidates are effectively equidistant. */
export const DEFAULT_SNAP_PRIORITY: Readonly<Record<string, number>> = Object.freeze({
  ENDPOINT: 0,
  INTERSECTION: 1,
  CENTER: 2,
  MIDPOINT: 3,
  QUADRANT: 4,
  PERPENDICULAR: 5,
  TANGENT: 6,
  NEAREST: 7,
  GRID: 8,
});

/**
 * Choose the closest candidate inside the caller's aperture. Candidates within
 * tieTolerancePixels are resolved by drafting priority, then by kind name so
 * repeated runs produce the same result regardless of iteration order.
 */
export function chooseSnapCandidate<T extends { kind: string; distance: number }>(
  candidates: readonly T[],
  priorities: Readonly<Record<string, number>> = DEFAULT_SNAP_PRIORITY,
  tieTolerancePixels = 0.25,
): T | null {
  if (!Number.isFinite(tieTolerancePixels) || tieTolerancePixels < 0) {
    throw new Error('Snap tie tolerance must be a finite non-negative pixel value.');
  }
  let best: T | null = null;
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.distance) || candidate.distance < 0) {
      throw new Error('Snap candidate distance must be finite and non-negative.');
    }
    if (!best || candidate.distance < best.distance - tieTolerancePixels) {
      best = candidate;
      continue;
    }
    if (Math.abs(candidate.distance - best.distance) <= tieTolerancePixels) {
      const candidatePriority = priorities[candidate.kind] ?? Number.MAX_SAFE_INTEGER;
      const bestPriority = priorities[best.kind] ?? Number.MAX_SAFE_INTEGER;
      if (candidatePriority < bestPriority ||
          (candidatePriority === bestPriority && candidate.kind.localeCompare(best.kind) < 0)) {
        best = candidate;
      }
    }
  }
  return best;
}

/** Closest point on a finite segment, including endpoints. */
export function nearestPointOnSegment(point: Point2D, a: Point2D, b: Point2D): Point2D {
  [point, a, b].forEach(p => {
    assertFinite(p.x, 'Point X');
    assertFinite(p.y, 'Point Y');
  });
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { ...a };
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/**
 * Build deterministic object-snap candidates for linear and circular geometry.
 * referencePoint is the previous construction point used for perpendicular and tangent snaps.
 * Segment and circle intersections are exact within the supplied geometric tolerance.
 */
export function objectSnapCandidates(
  cursor: Point2D,
  segments: Array<[Point2D, Point2D]>,
  circles: Array<{ center: Point2D; radius: number }> = [],
  referencePoint?: Point2D,
  tolerance: number = CAD_PRECISION.tight.absolute,
): SnapCandidate[] {
  assertFinite(cursor.x, 'Cursor X');
  assertFinite(cursor.y, 'Cursor Y');
  if (referencePoint) {
    assertFinite(referencePoint.x, 'Reference point X');
    assertFinite(referencePoint.y, 'Reference point Y');
  }
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('Snap tolerance must be non-negative.');
  const candidates: SnapCandidate[] = [];
  segments.forEach(([a, b]) => {
    [a, b].forEach(p => { assertFinite(p.x, 'Segment X'); assertFinite(p.y, 'Segment Y'); });
    candidates.push({ point: { ...a }, kind: 'ENDPOINT' }, { point: { ...b }, kind: 'ENDPOINT' });
    candidates.push({ point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, kind: 'MIDPOINT' });
    const nearest = nearestPointOnSegment(cursor, a, b);
    candidates.push({ point: nearest, kind: 'NEAREST' });
    if (referencePoint) {
      const perpendicular = nearestPointOnSegment(referencePoint, a, b);
      const dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
      if (length > tolerance && distance(perpendicular, referencePoint) > tolerance) {
        candidates.push({ point: perpendicular, kind: 'PERPENDICULAR' });
      }
    }
  });
  circles.forEach(({ center, radius }) => {
    assertFinite(center.x, 'Circle centre X');
    assertFinite(center.y, 'Circle centre Y');
    if (!Number.isFinite(radius) || radius <= 0) throw new Error('Circle radius must be greater than zero.');
    candidates.push({ point: { ...center }, kind: 'CENTER' });
    const dx = cursor.x - center.x, dy = cursor.y - center.y, length = Math.hypot(dx, dy);
    if (length > tolerance) candidates.push({
      point: { x: center.x + dx / length * radius, y: center.y + dy / length * radius },
      kind: 'NEAREST',
    });
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(angle => candidates.push({
      point: { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius },
      kind: 'QUADRANT',
    }));
    if (referencePoint) {
      const vx=referencePoint.x-center.x, vy=referencePoint.y-center.y, d2=vx*vx+vy*vy;
      if (d2 > radius*radius + tolerance) {
        const base=Math.atan2(vy,vx), offset=Math.acos(Math.min(1,radius/Math.sqrt(d2)));
        [base+offset,base-offset].forEach(angle=>candidates.push({
          point:{x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)},kind:'TANGENT',
        }));
      }
    }
  });
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const point = segmentIntersection(segments[i][0], segments[i][1], segments[j][0], segments[j][1], tolerance);
      if (point) candidates.push({ point, kind: 'INTERSECTION' });
    }
    for (const circle of circles) {
      const [a,b]=segments[i], dx=b.x-a.x, dy=b.y-a.y, fx=a.x-circle.center.x, fy=a.y-circle.center.y;
      const A=dx*dx+dy*dy, B=2*(fx*dx+fy*dy), C=fx*fx+fy*fy-circle.radius*circle.radius;
      if (A <= tolerance*tolerance) continue;
      const discriminant=B*B-4*A*C;
      if (discriminant < -tolerance) continue;
      const root=Math.sqrt(Math.max(0,discriminant));
      for (const t of [(-B-root)/(2*A),(-B+root)/(2*A)]) {
        if (t >= -tolerance && t <= 1+tolerance) candidates.push({
          point:{x:a.x+t*dx,y:a.y+t*dy},kind:'INTERSECTION',
        });
      }
    }
  }
  for(let i=0;i<circles.length;i++) for(let j=i+1;j<circles.length;j++) {
    const a=circles[i],b=circles[j],dx=b.center.x-a.center.x,dy=b.center.y-a.center.y,d=Math.hypot(dx,dy);
    if(d<=tolerance||d>a.radius+b.radius+tolerance||d<Math.abs(a.radius-b.radius)-tolerance) continue;
    const along=(a.radius*a.radius-b.radius*b.radius+d*d)/(2*d);
    const height=Math.sqrt(Math.max(0,a.radius*a.radius-along*along));
    const base={x:a.center.x+along*dx/d,y:a.center.y+along*dy/d};
    const offset={x:-dy*height/d,y:dx*height/d};
    candidates.push({point:{x:base.x+offset.x,y:base.y+offset.y},kind:'INTERSECTION'});
    if(height>tolerance)candidates.push({point:{x:base.x-offset.x,y:base.y-offset.y},kind:'INTERSECTION'});
  }
  const unique: SnapCandidate[] = [];
  candidates.forEach(candidate => {
    if (!unique.some(existing => existing.kind === candidate.kind &&
      Math.hypot(existing.point.x-candidate.point.x, existing.point.y-candidate.point.y) <= tolerance)) {
      unique.push(candidate);
    }
  });
  return unique;
}

export type CircularArc2D = { start: Point2D; end: Point2D; bulge: number };

/** Exact circular-arc snaps for bulged polyline segments. */
export function circularArcSnapCandidates(
  cursor: Point2D,
  arcs: CircularArc2D[],
  segments: Array<[Point2D, Point2D]> = [],
  circles: Array<{ center: Point2D; radius: number }> = [],
  referencePoint?: Point2D,
  tolerance = CAD_PRECISION.tight.absolute,
): SnapCandidate[] {
  const candidates: SnapCandidate[] = [];
  const arcData: Array<{ startPoint: Point2D; endPoint: Point2D; center: Point2D; radius: number; startAngle: number; sweep: number; contains: (angle: number) => boolean }> = arcs.flatMap(arc => {
    const dx=arc.end.x-arc.start.x,dy=arc.end.y-arc.start.y,chord=Math.hypot(dx,dy),b=arc.bulge;
    if (![arc.start.x,arc.start.y,arc.end.x,arc.end.y,b].every(Number.isFinite) || chord<=tolerance || Math.abs(b)<=1e-12) return [];
    const offset=chord*(1-b*b)/(4*b);
    const center={x:(arc.start.x+arc.end.x)/2-dy/chord*offset,y:(arc.start.y+arc.end.y)/2+dx/chord*offset};
    const radius=chord*(1+b*b)/(4*Math.abs(b));
    const start=Math.atan2(arc.start.y-center.y,arc.start.x-center.x),sweep=4*Math.atan(b);
    const contains=(angle:number)=>{
      const tau=Math.PI*2;
      const delta=sweep>=0?(angle-start+tau)%tau:(start-angle+tau)%tau;
      return delta<=Math.abs(sweep)+tolerance/Math.max(radius,1);
    };
    return [{startPoint:arc.start,endPoint:arc.end,center,radius,startAngle:start,sweep,contains}];
  });
  const pushOnArc=(arc:typeof arcData[number],angle:number,kind:SnapCandidate['kind'])=>{
    if(arc.contains(angle))candidates.push({point:{x:arc.center.x+arc.radius*Math.cos(angle),y:arc.center.y+arc.radius*Math.sin(angle)},kind});
  };
  // Intersections between two finite circular arcs (not merely their parent circles).
  for (let i = 0; i < arcData.length; i++) {
    for (let j = i + 1; j < arcData.length; j++) {
      const a = arcData[i], b = arcData[j];
      const dx = b.center.x - a.center.x, dy = b.center.y - a.center.y;
      const d = Math.hypot(dx, dy);
      if (d <= tolerance || d > a.radius + b.radius + tolerance || d < Math.abs(a.radius - b.radius) - tolerance) continue;
      const along = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d);
      const heightSquared = a.radius * a.radius - along * along;
      if (heightSquared < -tolerance * Math.max(a.radius, b.radius, 1)) continue;
      const height = Math.sqrt(Math.max(0, heightSquared));
      const base = { x: a.center.x + along * dx / d, y: a.center.y + along * dy / d };
      const offset = { x: -dy * height / d, y: dx * height / d };
      const points = height <= tolerance
        ? [base]
        : [{ x: base.x + offset.x, y: base.y + offset.y }, { x: base.x - offset.x, y: base.y - offset.y }];
      for (const point of points) {
        const angleA = Math.atan2(point.y - a.center.y, point.x - a.center.x);
        const angleB = Math.atan2(point.y - b.center.y, point.x - b.center.x);
        if (a.contains(angleA) && b.contains(angleB)) candidates.push({ point, kind: 'INTERSECTION' });
      }
    }
  }
  for(const arc of arcData){
    candidates.push({point:{...arc.startPoint},kind:'ENDPOINT'},{point:{...arc.endPoint},kind:'ENDPOINT'},{point:{...arc.center},kind:'CENTER'});
    pushOnArc(arc,arc.startAngle+arc.sweep/2,'MIDPOINT');
    const cursorAngle=Math.atan2(cursor.y-arc.center.y,cursor.x-arc.center.x);
    pushOnArc(arc,cursorAngle,'NEAREST');
    [0,Math.PI/2,Math.PI,Math.PI*1.5].forEach(angle=>pushOnArc(arc,angle,'QUADRANT'));
    if(referencePoint){
      const vx=referencePoint.x-arc.center.x,vy=referencePoint.y-arc.center.y,d2=vx*vx+vy*vy;
      if(d2>arc.radius*arc.radius+tolerance){
        const base=Math.atan2(vy,vx),delta=Math.acos(Math.min(1,arc.radius/Math.sqrt(d2)));
        pushOnArc(arc,base+delta,'TANGENT');pushOnArc(arc,base-delta,'TANGENT');
      }
      const referenceAngle=Math.atan2(vy,vx);
      pushOnArc(arc,referenceAngle,'PERPENDICULAR');
    }
    for(const [a,b] of segments){
      const dx=b.x-a.x,dy=b.y-a.y,fx=a.x-arc.center.x,fy=a.y-arc.center.y;
      const A=dx*dx+dy*dy,B=2*(fx*dx+fy*dy),C=fx*fx+fy*fy-arc.radius*arc.radius;
      if(A<=tolerance*tolerance)continue;
      const discriminant=B*B-4*A*C;
      if(discriminant < -tolerance)continue;
      const root=Math.sqrt(Math.max(0,discriminant));
      for(const t of [(-B-root)/(2*A),(-B+root)/(2*A)]){
        if(t < -tolerance || t > 1+tolerance)continue;
        const point={x:a.x+t*dx,y:a.y+t*dy},angle=Math.atan2(point.y-arc.center.y,point.x-arc.center.x);
        if(arc.contains(angle))candidates.push({point,kind:'INTERSECTION'});
      }
    }
    for(const circle of circles){
      const dx=circle.center.x-arc.center.x,dy=circle.center.y-arc.center.y,d=Math.hypot(dx,dy);
      if(d<=tolerance||d>arc.radius+circle.radius+tolerance||d<Math.abs(arc.radius-circle.radius)-tolerance)continue;
      const along=(arc.radius*arc.radius-circle.radius*circle.radius+d*d)/(2*d);
      const height=Math.sqrt(Math.max(0,arc.radius*arc.radius-along*along));
      const base={x:arc.center.x+along*dx/d,y:arc.center.y+along*dy/d};
      const offset={x:-dy*height/d,y:dx*height/d};
      for(const point of [{x:base.x+offset.x,y:base.y+offset.y},{x:base.x-offset.x,y:base.y-offset.y}]){
        const angle=Math.atan2(point.y-arc.center.y,point.x-arc.center.x);
        if(arc.contains(angle))candidates.push({point,kind:'INTERSECTION'});
      }
    }
  }
  const unique:SnapCandidate[]=[];
  for(const candidate of candidates)if(!unique.some(item=>item.kind===candidate.kind&&distance(item.point,candidate.point)<=tolerance))unique.push(candidate);
  return unique;
}

export type HistoryState<T> = {
  past: T[];
  present: T;
  future: T[];
};

/** Immutable undo/redo history suitable for CAD document snapshots. */
export function createHistory<T>(initial: T): HistoryState<T> {
  return { past: [], present: initial, future: [] };
}

export function pushHistory<T>(history: HistoryState<T>, next: T, limit = 100): HistoryState<T> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('History limit must be a positive integer.');
  if (Object.is(history.present, next)) return history;
  return {
    past: [...history.past, history.present].slice(-limit),
    present: next,
    future: [],
  };
}

export function undoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
