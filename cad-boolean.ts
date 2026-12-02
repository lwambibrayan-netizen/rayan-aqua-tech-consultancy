/**
 * Planar polygon boolean operations for AquaCAD.
 *
 * This is deliberately a 2D area kernel, not a substitute for a 3D B-rep
 * kernel. Coordinates are canonical metres. Curved/bulged boundaries must be
 * explicitly tessellated by a caller with a stated chord tolerance; this
 * module never silently approximates them.
 */
import { difference, featureCollection, intersect, polygon, union } from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { Point2D } from './cad-geometry';
import { CAD_PRECISION, classifySegmentIntersection, toleranceAtScale } from './cad-precision';

export type CadLinearRing = readonly Point2D[];
export type CadPolygonInput = Readonly<{ outer: CadLinearRing; holes?: readonly CadLinearRing[] }>;
export type CadAreaGeometry = Polygon | MultiPolygon;
export type CadBooleanOperation = 'union' | 'subtract' | 'intersect';

function samePoint(a: Point2D, b: Point2D, tolerance: number): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
}

function normalizeRing(input: CadLinearRing, tolerance: number): number[][] {
  if (input.length < 3) throw new Error('A polygon ring requires at least three distinct vertices.');
  const points = input.map((point, index) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new Error(`Polygon vertex ${index + 1} must have finite coordinates.`);
    }
    return [point.x, point.y];
  });
  if (!samePoint(input[0], input[input.length - 1], tolerance)) points.push([...points[0]]);
  if (points.length < 4) throw new Error('A polygon ring requires three distinct vertices and a closing point.');
  const distinct: string[] = [];
  for (const point of points.slice(0, -1)) {
    if (!distinct.some(value => {
      const [x, y] = value.split(',').map(Number);
      return Math.hypot(point[0] - x, point[1] - y) <= tolerance;
    })) distinct.push(point.join(','));
  }
  if (distinct.length < 3) throw new Error('A polygon ring requires at least three distinct vertices.');
  return points;
}

function signedArea(ring: number[][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return area / 2;
}

function toFeature(input: CadPolygonInput, tolerance: number): Feature<Polygon> {
  const rings = [normalizeRing(input.outer, tolerance), ...(input.holes ?? []).map(ring => normalizeRing(ring, tolerance))];
  if (rings.some(ring => Math.abs(signedArea(ring)) <= tolerance * tolerance)) {
    throw new Error('Polygon contains a zero-area ring.');
  }
  return polygon(rings);
}

/**
 * Perform deterministic planar union/subtract/intersect on valid linear
 * polygons. Subtract/intersect use the first polygon as the subject and the
 * second as the tool. Inputs are never mutated. Empty intersections return
 * null. The result preserves holes and disconnected regions as GeoJSON.
 */
export function cadPolygonBoolean(
  operation: CadBooleanOperation,
  subject: CadPolygonInput,
  tool: CadPolygonInput,
  tolerance: number = CAD_PRECISION.engineering.absolute,
): CadAreaGeometry | null {
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new Error('Boolean tolerance must be a finite positive model-space value.');
  }
  const all = [...subject.outer, ...(subject.holes ?? [] ).flat(), ...tool.outer, ...(tool.holes ?? []).flat()];
  const xs = all.map(point => point.x), ys = all.map(point => point.y);
  if (all.length === 0 || !xs.every(Number.isFinite) || !ys.every(Number.isFinite)) {
    throw new Error('Boolean input coordinates must be finite.');
  }
  const scale = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const effectiveTolerance = Math.max(tolerance, toleranceAtScale(scale, { absolute: 0, relative: 1e-12 }));
  const first = toFeature(subject, effectiveTolerance);
  const second = toFeature(tool, effectiveTolerance);
  const collection = featureCollection([first, second]);
  let result: Feature<Polygon | MultiPolygon> | null;
  if (operation === 'union') result = union(collection);
  else if (operation === 'subtract') result = difference(collection);
  else if (operation === 'intersect') result = intersect(collection);
  else throw new Error(`Unsupported polygon boolean operation: ${String(operation)}`);
  return result?.geometry ?? null;
}


export type CadBooleanResult =
  | { ok: true; geometry: CadAreaGeometry | null }
  | { ok: false; error: string };

/** Non-throwing command boundary; source polygon inputs remain untouched on failure. */
export function applyCadPolygonBooleanSafely(
  operation: CadBooleanOperation,
  subject: CadPolygonInput,
  tool: CadPolygonInput,
  tolerance = CAD_PRECISION.engineering.absolute,
): CadBooleanResult {
  try {
    return { ok: true, geometry: cadPolygonBoolean(operation, subject, tool, tolerance) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'CAD boolean operation failed.' };
  }
}


export type CadPolygonSplitResult = Readonly<{
  positive:CadAreaGeometry|null;
  negative:CadAreaGeometry|null;
}>;

/**
 * Split a linear polygon by an infinite 2D construction line. Each side is
 * clipped independently; holes and disconnected components are retained.
 * A tangent/coincident cut may legitimately return one empty side.
 */
export function cadPolygonSplit(
  subject:CadPolygonInput,lineStart:Point2D,lineEnd:Point2D,
  tolerance=CAD_PRECISION.engineering.absolute,
):CadPolygonSplitResult {
  if(!Number.isFinite(tolerance)||tolerance<=0)throw new Error('Split tolerance must be finite and positive.');
  [lineStart,lineEnd].forEach((point,index)=>{
    if(!Number.isFinite(point.x)||!Number.isFinite(point.y))throw new Error(`Split line point ${index+1} must be finite.`);
  });
  const dx=lineEnd.x-lineStart.x,dy=lineEnd.y-lineStart.y,length=Math.hypot(dx,dy);
  if(length<=tolerance)throw new Error('Split line must have non-zero length.');
  const direction={x:dx/length,y:dy/length},normal={x:-dy/length,y:dx/length};
  const source=toFeature(subject,tolerance);
  const vertices=[...subject.outer,...(subject.holes??[]).flat()];
  const extent=vertices.reduce((maximum,point)=>Math.max(maximum,Math.hypot(point.x-lineStart.x,point.y-lineStart.y)),1);
  const reach=extent*4+length*4+1;
  const halfPlane=(sign:1|-1)=>{
    const n={x:normal.x*sign,y:normal.y*sign};
    const at=(along:number,offset:number)=>[lineStart.x+direction.x*along+n.x*offset,lineStart.y+direction.y*along+n.y*offset];
    return polygon([[at(-reach,0),at(reach,0),at(reach,reach),at(-reach,reach),at(-reach,0)]]);
  };
  const positive=intersect(featureCollection([source,halfPlane(1)]))?.geometry??null;
  const negative=intersect(featureCollection([source,halfPlane(-1)]))?.geometry??null;
  return {positive,negative};
}


export type CadSectionSegment = Readonly<{start:Point2D;end:Point2D}>;
function pointInRing(point:Point2D,ring:readonly number[][],tolerance:number):boolean {
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a={x:ring[j][0],y:ring[j][1]},b={x:ring[i][0],y:ring[i][1]};
    const dx=b.x-a.x,dy=b.y-a.y,den=Math.hypot(dx,dy);
    if(den<=Number.EPSILON)continue;
    const cross=dx*(point.y-a.y)-dy*(point.x-a.x);
    const projection=(point.x-a.x)*dx+(point.y-a.y)*dy;
    if(Math.abs(cross)<=tolerance*den&&projection>=-tolerance*den&&projection<=den*den+tolerance*den)return true;
    if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  return inside;
}
/** Intersect an infinite construction line with a polygonal area, preserving holes as separate section spans. */
export function cadPolygonSection(
  subject:CadPolygonInput,lineStart:Point2D,lineEnd:Point2D,
  tolerance=CAD_PRECISION.engineering.absolute,
):CadSectionSegment[] {
  if(!Number.isFinite(tolerance)||tolerance<=0)throw new Error('Section tolerance must be finite and positive.');
  const source=toFeature(subject,tolerance);
  [lineStart,lineEnd].forEach((point,index)=>{
    if(!Number.isFinite(point.x)||!Number.isFinite(point.y))throw new Error(`Section line point ${index+1} must be finite.`);
  });
  const dx=lineEnd.x-lineStart.x,dy=lineEnd.y-lineStart.y,length=Math.hypot(dx,dy);
  if(length<=tolerance)throw new Error('Section line must have non-zero length.');
  const direction={x:dx/length,y:dy/length};
  const rings=[normalizeRing(subject.outer,tolerance),...(subject.holes??[]).map(ring=>normalizeRing(ring,tolerance))];
  const reach=[...subject.outer,...(subject.holes??[]).flat()].reduce((maximum,p)=>Math.max(maximum,Math.hypot(p.x-lineStart.x,p.y-lineStart.y)),1)*4+length*4+1;
  const a={x:lineStart.x-direction.x*reach,y:lineStart.y-direction.y*reach};
  const b={x:lineStart.x+direction.x*reach,y:lineStart.y+direction.y*reach};
  const parameters:number[]=[];
  for(const ring of rings)for(let index=0;index<ring.length-1;index++){
    const hit=classifySegmentIntersection({a,b},{a:{x:ring[index][0],y:ring[index][1]},b:{x:ring[index+1][0],y:ring[index+1][1]}},{absolute:tolerance,relative:0});
    const add=(point:Point2D)=>parameters.push((point.x-lineStart.x)*direction.x+(point.y-lineStart.y)*direction.y);
    if(hit.kind==='point')add(hit.point);
    if(hit.kind==='overlap'){add(hit.from);add(hit.to);}
  }
  parameters.sort((left,right)=>left-right);
  const unique=parameters.filter((value,index)=>index===0||Math.abs(value-parameters[index-1])>tolerance);
  const inside=(point:Point2D)=>pointInRing(point,rings[0],tolerance)&&!rings.slice(1).some(ring=>pointInRing(point,ring,tolerance));
  const sections:CadSectionSegment[]=[];
  for(let index=0;index<unique.length-1;index++){
    const start=unique[index],end=unique[index+1];
    if(end-start<=tolerance)continue;
    const middle=(start+end)/2;
    const midpoint={x:lineStart.x+direction.x*middle,y:lineStart.y+direction.y*middle};
    if(inside(midpoint))sections.push({
      start:{x:lineStart.x+direction.x*start,y:lineStart.y+direction.y*start},
      end:{x:lineStart.x+direction.x*end,y:lineStart.y+direction.y*end},
    });
  }
  return sections;
}
