/**
 * AquaCAD precision policy and robust 2D predicates.
 *
 * Coordinates are canonical metres (see cad-geometry.ts). Tolerances are
 * explicit and scale-aware; callers should not silently mix screen pixels
 * with model-space tolerances. This module is the shared foundation for
 * geometry-kernel operations and is intentionally independent of the UI.
 */
export type CadPrecision = Readonly<{
  /** Absolute model-space tolerance in metres. */
  absolute: number;
  /** Relative tolerance multiplied by the geometry's characteristic scale. */
  relative: number;
}>;

export const CAD_PRECISION = Object.freeze({
  /** Default engineering drafting policy: 1 micrometre absolute + 1e-12 relative. */
  engineering: Object.freeze({ absolute: 1e-6, relative: 1e-12 }),
  /** Tight policy for exact-construction calculations; never use for screen picking. */
  tight: Object.freeze({ absolute: 1e-9, relative: 1e-13 }),
}) satisfies Readonly<Record<string, CadPrecision>>;

export type Point2D = Readonly<{ x: number; y: number }>;
export type Segment2D = Readonly<{ a: Point2D; b: Point2D }>;
export type SegmentIntersection =
  | { kind: 'none' }
  | { kind: 'point'; point: Point2D }
  | { kind: 'overlap'; from: Point2D; to: Point2D };

function finitePoint(point: Point2D, label: string): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error(`${label} coordinates must be finite.`);
  }
}

function validPrecision(precision: CadPrecision): void {
  if (!Number.isFinite(precision.absolute) || precision.absolute < 0 ||
      !Number.isFinite(precision.relative) || precision.relative < 0) {
    throw new Error('CAD precision values must be finite and non-negative.');
  }
}

/** Effective model-space tolerance for a geometry of the supplied scale. */
export function toleranceAtScale(scale: number, precision: CadPrecision = CAD_PRECISION.engineering): number {
  validPrecision(precision);
  if (!Number.isFinite(scale) || scale < 0) throw new Error('Geometry scale must be finite and non-negative.');
  return precision.absolute + precision.relative * scale;
}

function cross(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function onSegment(point: Point2D, segment: Segment2D, tolerance: number): boolean {
  return point.x >= Math.min(segment.a.x, segment.b.x) - tolerance &&
    point.x <= Math.max(segment.a.x, segment.b.x) + tolerance &&
    point.y >= Math.min(segment.a.y, segment.b.y) - tolerance &&
    point.y <= Math.max(segment.a.y, segment.b.y) + tolerance;
}

/**
 * Classify finite segment intersection robustly, including endpoint contact,
 * collinear overlap, and zero-length segments. Inputs are never mutated.
 * Collinear overlap endpoints are returned in the direction of segment A.
 */
export function classifySegmentIntersection(
  first: Segment2D,
  second: Segment2D,
  precision: CadPrecision = CAD_PRECISION.engineering,
): SegmentIntersection {
  [first.a, first.b, second.a, second.b].forEach((p, i) => finitePoint(p, `Segment point ${i + 1}`));
  const scale = Math.max(
    distance(first.a, first.b), distance(second.a, second.b),
    distance(first.a, second.a), distance(first.a, second.b),
  );
  const tol = toleranceAtScale(scale, precision);
  const firstLength = distance(first.a, first.b);
  const secondLength = distance(second.a, second.b);

  if (firstLength <= tol && secondLength <= tol) {
    return distance(first.a, second.a) <= tol ? { kind: 'point', point: { ...first.a } } : { kind: 'none' };
  }
  if (firstLength <= tol) {
    return Math.abs(cross(second.a, second.b, first.a)) <= tol * secondLength &&
      onSegment(first.a, second, tol) ? { kind: 'point', point: { ...first.a } } : { kind: 'none' };
  }
  if (secondLength <= tol) {
    return Math.abs(cross(first.a, first.b, second.a)) <= tol * firstLength &&
      onSegment(second.a, first, tol) ? { kind: 'point', point: { ...second.a } } : { kind: 'none' };
  }

  const r = { x: first.b.x - first.a.x, y: first.b.y - first.a.y };
  const s = { x: second.b.x - second.a.x, y: second.b.y - second.a.y };
  const denominator = r.x * s.y - r.y * s.x;
  const qmp = { x: second.a.x - first.a.x, y: second.a.y - first.a.y };
  const crossTolerance = tol * Math.max(firstLength, secondLength);

  if (Math.abs(denominator) <= crossTolerance) {
    if (Math.abs(cross(first.a, first.b, second.a)) > tol * firstLength ||
        Math.abs(cross(first.a, first.b, second.b)) > tol * firstLength) return { kind: 'none' };

    const useX = Math.abs(r.x) >= Math.abs(r.y);
    const start = useX ? first.a.x : first.a.y;
    const end = useX ? first.b.x : first.b.y;
    const otherStart = useX ? second.a.x : second.a.y;
    const otherEnd = useX ? second.b.x : second.b.y;
    const low = Math.max(Math.min(start, end), Math.min(otherStart, otherEnd));
    const high = Math.min(Math.max(start, end), Math.max(otherStart, otherEnd));
    if (high < low - tol) return { kind: 'none' };
    const pointAt = (coordinate: number): Point2D => {
      const delta = useX ? r.x : r.y;
      const t = Math.abs(delta) <= Number.EPSILON ? 0 : (coordinate - start) / delta;
      return { x: first.a.x + t * r.x, y: first.a.y + t * r.y };
    };
    const from = pointAt(start <= end ? low : high);
    const to = pointAt(start <= end ? high : low);
    return distance(from, to) <= tol ? { kind: 'point', point: from } : { kind: 'overlap', from, to };
  }

  const t = (qmp.x * s.y - qmp.y * s.x) / denominator;
  const u = (qmp.x * r.y - qmp.y * r.x) / denominator;
  const tTolerance = tol / firstLength;
  const uTolerance = tol / secondLength;
  if (t < -tTolerance || t > 1 + tTolerance || u < -uTolerance || u > 1 + uTolerance) return { kind: 'none' };
  const clampedT = Math.max(0, Math.min(1, t));
  const point = { x: first.a.x + clampedT * r.x, y: first.a.y + clampedT * r.y };
  return { kind: 'point', point };
}

export type SelfIntersection = Readonly<{ firstSegment: number; secondSegment: number; kind: 'point' | 'overlap' }>;

/**
 * Find non-adjacent segment contacts in a polyline. For closed rings, the
 * first/last segments are treated as adjacent. Segment indices are zero-based.
 */
export function findSelfIntersections(
  points: readonly Point2D[],
  closed = false,
  precision: CadPrecision = CAD_PRECISION.tight,
): SelfIntersection[] {
  points.forEach((point, index) => finitePoint(point, `Polyline vertex ${index + 1}`));
  const count = Math.max(0, points.length - 1);
  const found: SelfIntersection[] = [];
  for (let i = 0; i < count; i++) {
    const first = { a: points[i], b: points[i + 1] };
    for (let j = i + 1; j < count; j++) {
      if (j === i + 1 || (closed && i === 0 && j === count - 1)) continue;
      const result = classifySegmentIntersection(first, { a: points[j], b: points[j + 1] }, precision);
      if (result.kind !== 'none') found.push({ firstSegment: i, secondSegment: j, kind: result.kind });
    }
  }
  return found;
}

/** Exact orientation sign for finite IEEE-754 coordinates (BigInt fallback).
 * Returns -1 for clockwise, +1 for counter-clockwise and 0 for collinear.
 * Unlike a fixed epsilon test, this predicate is scale-independent.
 */
function exactBinary(value: number): { mantissa: bigint; exponent: number } {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const negative = (bits >> 63n) !== 0n;
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  if (exponentBits === 0x7ff) throw new Error('Orientation coordinates must be finite.');
  const mantissa = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  return { mantissa: negative ? -mantissa : mantissa, exponent: exponentBits === 0 ? -1074 : exponentBits - 1023 - 52 };
}

export function exactOrientationSign(a: Point2D, b: Point2D, c: Point2D): -1 | 0 | 1 {
  [a, b, c].forEach((point, index) => finitePoint(point, `Orientation point ${index + 1}`));
  const values = [a.x, a.y, b.x, b.y, c.x, c.y].map(exactBinary);
  const minExponent = Math.min(...values.map(value => value.exponent));
  const scaled = values.map(value => value.mantissa << BigInt(value.exponent - minExponent));
  const [ax, ay, bx, by, cx, cy] = scaled;
  const determinant = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return determinant > 0n ? 1 : determinant < 0n ? -1 : 0;
}


/**
 * Exact in-circle determinant sign for finite IEEE-754 points.
 * Positive means D is inside ABC when ABC is counter-clockwise; negative
 * means outside; zero means cocircular. This avoids unstable epsilon-only
 * decisions in Delaunay and circle construction predicates.
 */
export function exactInCircleSign(a:Point2D,b:Point2D,c:Point2D,d:Point2D):-1|0|1 {
  [a,b,c,d].forEach((point,index)=>finitePoint(point,`In-circle point ${index+1}`));
  const values=[a.x,a.y,b.x,b.y,c.x,c.y,d.x,d.y].map(exactBinary);
  const minExponent=Math.min(...values.map(value=>value.exponent));
  const scaled=values.map(value=>value.mantissa<<BigInt(value.exponent-minExponent));
  const [ax,ay,bx,by,cx,cy,dx,dy]=scaled;
  const adx=ax-dx,ady=ay-dy,bdx=bx-dx,bdy=by-dy,cdx=cx-dx,cdy=cy-dy;
  const abdet=adx*bdy-bdx*ady;
  const bcdet=bdx*cdy-cdx*bdy;
  const cadet=cdx*ady-adx*cdy;
  const alift=adx*adx+ady*ady,blift=bdx*bdx+bdy*bdy,clift=cdx*cdx+cdy*cdy;
  const determinant=alift*bcdet+blift*cadet+clift*abdet;
  return determinant>0n?1:determinant<0n?-1:0;
}

/** Angular comparison tolerance in radians, independent of model length units. */
export const CAD_ANGULAR_TOLERANCE_RAD = 1e-9;
/** Normalized curve/surface parameter tolerance (dimensionless). */
export const CAD_PARAMETRIC_TOLERANCE = 1e-12;
