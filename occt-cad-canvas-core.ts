/** Geometry and coordinate primitives for the OCCT-backed 2D canvas. */
export type CanvasPoint = Readonly<{ x: number; y: number }>;
export type CanvasView = { scale: number; ox: number; oy: number };
export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'quadrant' | 'intersection' | 'apparentIntersection' | 'nearest' | 'perpendicular' | 'tangent' | 'extension' | 'parallel';
export type CanvasSnap = Readonly<{ point: CanvasPoint; kind: SnapKind; distancePx: number }>;
export type CanvasShape = Readonly<{ id: string; type: 'line' | 'polyline' | 'rect' | 'circle'; points: readonly CanvasPoint[]; radius?: number; closed?: boolean }>;
export type CanvasBounds = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;

/** Convert viewport client pixels into CSS-pixel canvas coordinates, independent of DPR. */
export function clientToCanvas(clientX:number,clientY:number,rect:Readonly<{left:number;top:number;width:number;height:number}>):CanvasPoint {
  return {x:clientX-rect.left,y:clientY-rect.top};
}

const EPS = 1e-10;
const distance = (a: CanvasPoint, b: CanvasPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: CanvasPoint, b: CanvasPoint, t: number): CanvasPoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const dot = (a: CanvasPoint, b: CanvasPoint) => a.x * b.x + a.y * b.y;

export function canvasToWorld(point: CanvasPoint, width: number, height: number, view: CanvasView): CanvasPoint {
  return { x: (point.x - width / 2 - view.ox) / view.scale, y: -(point.y - height / 2 - view.oy) / view.scale };
}
export function worldToCanvas(point: CanvasPoint, width: number, height: number, view: CanvasView): CanvasPoint {
  return { x: width / 2 + view.ox + point.x * view.scale, y: height / 2 + view.oy - point.y * view.scale };
}
/** Zoom around the pointer: the world coordinate under the pointer does not move. */
export function zoomAt(view: CanvasView, cursor: CanvasPoint, width: number, height: number, factor: number): CanvasView {
  const anchor = canvasToWorld(cursor, width, height, view);
  const scale = Math.max(0.001, Math.min(100000, view.scale * factor));
  return { scale, ox: cursor.x - width / 2 - anchor.x * scale, oy: cursor.y - height / 2 + anchor.y * scale };
}
export function adaptiveGrid(scale: number): { minor: number; major: number } {
  const raw = 20 / Math.max(scale, EPS);
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-12))));
  const normalized = raw / power;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const minor = factor * power;
  return { minor, major: minor * 5 };
}

function segments(shape: CanvasShape): Array<[CanvasPoint, CanvasPoint]> {
  if(shape.type==='rect'&&shape.points.length>=2){
    const a=shape.points[0],b=shape.points[1],topRight={x:b.x,y:a.y},bottomLeft={x:a.x,y:b.y};
    return [[a,topRight],[topRight,b],[b,bottomLeft],[bottomLeft,a]];
  }
  const points=shape.points;
  const result: Array<[CanvasPoint, CanvasPoint]> = [];
  for (let i = 0; i < points.length - 1; i++) result.push([points[i], points[i + 1]]);
  if (shape.closed && points.length > 2) result.push([points[points.length - 1], points[0]]);
  return result;
}
function segmentsIntersectInclusive(a:CanvasPoint,b:CanvasPoint,c:CanvasPoint,d:CanvasPoint):boolean{
  const orient=(p:CanvasPoint,q:CanvasPoint,r:CanvasPoint)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const onSegment=(p:CanvasPoint,q:CanvasPoint,r:CanvasPoint)=>Math.min(p.x,r.x)-EPS<=q.x&&q.x<=Math.max(p.x,r.x)+EPS&&Math.min(p.y,r.y)-EPS<=q.y&&q.y<=Math.max(p.y,r.y)+EPS;
  const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
  if(((o1>EPS&&o2< -EPS)||(o1< -EPS&&o2>EPS))&&((o3>EPS&&o4< -EPS)||(o3< -EPS&&o4>EPS)))return true;
  return (Math.abs(o1)<=EPS&&onSegment(a,c,b))||(Math.abs(o2)<=EPS&&onSegment(a,d,b))||(Math.abs(o3)<=EPS&&onSegment(c,a,d))||(Math.abs(o4)<=EPS&&onSegment(c,b,d));
}
function intersection(a: CanvasPoint, b: CanvasPoint, c: CanvasPoint, d: CanvasPoint): CanvasPoint | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const cross = r.x * s.y - r.y * s.x;
  if (Math.abs(cross) < EPS) return null;
  const q = { x: c.x - a.x, y: c.y - a.y };
  const t = (q.x * s.y - q.y * s.x) / cross, u = (q.x * r.y - q.y * r.x) / cross;
  return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS ? lerp(a, b, t) : null;
}
function project(point: CanvasPoint, a: CanvasPoint, b: CanvasPoint): CanvasPoint {
  const ab = { x: b.x - a.x, y: b.y - a.y }, length2 = dot(ab, ab);
  const t = length2 <= EPS ? 0 : Math.max(0, Math.min(1, dot({ x: point.x - a.x, y: point.y - a.y }, ab) / length2));
  return lerp(a, b, t);
}
function projectInfinite(point: CanvasPoint, a: CanvasPoint, b: CanvasPoint): { point: CanvasPoint; parameter: number } | null {
  const dx=b.x-a.x,dy=b.y-a.y,length2=dx*dx+dy*dy;
  if(length2<=EPS)return null;
  const parameter=((point.x-a.x)*dx+(point.y-a.y)*dy)/length2;
  return {point:{x:a.x+parameter*dx,y:a.y+parameter*dy},parameter};
}
function infiniteIntersection(a:CanvasPoint,b:CanvasPoint,c:CanvasPoint,d:CanvasPoint):CanvasPoint|null {
  const r={x:b.x-a.x,y:b.y-a.y},s={x:d.x-c.x,y:d.y-c.y},cross=r.x*s.y-r.y*s.x;
  if(Math.abs(cross)<EPS)return null;
  const q={x:c.x-a.x,y:c.y-a.y},t=(q.x*s.y-q.y*s.x)/cross;
  return {x:a.x+t*r.x,y:a.y+t*r.y};
}
function addCandidate(out: CanvasSnap[], point: CanvasPoint, kind: SnapKind, cursor: CanvasPoint, scale: number, tolerance: number) {
  const distancePx = distance(point, cursor) * scale;
  if (distancePx <= tolerance) out.push({ point, kind, distancePx });
}
export function findObjectSnap(cursor: CanvasPoint, shapes: readonly CanvasShape[], scale: number, tolerancePx = 12, fromPoint?: CanvasPoint): CanvasSnap | null {
  const candidates: CanvasSnap[] = [];
  const allSegments = shapes.flatMap(shape => segments(shape));
  for (const shape of shapes) {
    if (shape.type === 'circle' && shape.points[0] && (shape.radius ?? 0) > 0) {
      const center = shape.points[0], radius = shape.radius!;
      addCandidate(candidates, center, 'center', cursor, scale, tolerancePx);
      // AutoCAD QUADRANT object snap: exact cardinal points on a circle.
      for (const quadrant of [{x:center.x+radius,y:center.y},{x:center.x,y:center.y+radius},{x:center.x-radius,y:center.y},{x:center.x,y:center.y-radius}]) {
        addCandidate(candidates, quadrant, 'quadrant', cursor, scale, tolerancePx);
      }
      // Tangent snaps are defined by the previous construction point, not the cursor.
      if (fromPoint) {
        const vx = fromPoint.x - center.x, vy = fromPoint.y - center.y, length = Math.hypot(vx, vy);
        if (length > radius + EPS) {
          const base = { x: center.x + vx * radius * radius / (length * length), y: center.y + vy * radius * radius / (length * length) };
          const offset = radius * Math.sqrt(length * length - radius * radius) / (length * length);
          for (const sign of [-1, 1]) addCandidate(candidates, { x: base.x - sign * vy * offset, y: base.y + sign * vx * offset }, 'tangent', cursor, scale, tolerancePx);
        }
      }
    } else {
      for (const p of shape.points) addCandidate(candidates, p, 'endpoint', cursor, scale, tolerancePx);
      for (const [a, b] of segments(shape)) addCandidate(candidates, lerp(a, b, 0.5), 'midpoint', cursor, scale, tolerancePx);
    }
  }
  const circles = shapes.filter(shape => shape.type === 'circle' && shape.points[0] && (shape.radius ?? 0) > 0);
  for (const [a, b] of allSegments) {
    const dx = b.x - a.x, dy = b.y - a.y, aa = dx * dx + dy * dy;
    for (const circle of circles) {
      const center = circle.points[0], radius = circle.radius!;
      const fx = a.x - center.x, fy = a.y - center.y;
      const bb = 2 * (fx * dx + fy * dy), cc = fx * fx + fy * fy - radius * radius;
      const discriminant = bb * bb - 4 * aa * cc;
      if (aa > EPS && discriminant >= 0) {
        const root = Math.sqrt(discriminant);
        for (const t of [(-bb - root) / (2 * aa), (-bb + root) / (2 * aa)]) {
          if (t >= -EPS && t <= 1 + EPS) addCandidate(candidates, { x: a.x + t * dx, y: a.y + t * dy }, 'intersection', cursor, scale, tolerancePx);
        }
      }
    }
  }
  for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) {
    const c1 = circles[i].points[0], c2 = circles[j].points[0], r1 = circles[i].radius!, r2 = circles[j].radius!;
    const dx = c2.x - c1.x, dy = c2.y - c1.y, d = Math.hypot(dx, dy);
    if (d <= EPS || d > r1 + r2 + EPS || d < Math.abs(r1 - r2) - EPS) continue;
    const along = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const height = Math.sqrt(Math.max(0, r1 * r1 - along * along));
    const base = { x: c1.x + along * dx / d, y: c1.y + along * dy / d };
    const offset = { x: -dy * height / d, y: dx * height / d };
    addCandidate(candidates, { x: base.x + offset.x, y: base.y + offset.y }, 'intersection', cursor, scale, tolerancePx);
    if (height > EPS) addCandidate(candidates, { x: base.x - offset.x, y: base.y - offset.y }, 'intersection', cursor, scale, tolerancePx);
  }
  for (let i = 0; i < allSegments.length; i++) {
    const [a, b] = allSegments[i];
    const nearest = projectInfinite(cursor, a, b);
    if (nearest && nearest.parameter >= -EPS && nearest.parameter <= 1 + EPS && !fromPoint) {
      addCandidate(candidates, nearest.point, 'nearest', cursor, scale, tolerancePx);
    } else if (nearest && fromPoint && (nearest.parameter < -EPS || nearest.parameter > 1 + EPS)) {
      // AutoCAD-style extension tracking is anchored to an acquired endpoint.
      // Do not treat every infinite line as an extension: that can steal a
      // nearer centre/quadrant snap from unrelated geometry.
      const anchorTolerance=tolerancePx/Math.max(scale,EPS);
      const atStart=distance(fromPoint,a)<=anchorTolerance;
      const atEnd=distance(fromPoint,b)<=anchorTolerance;
      if((atStart&&nearest.parameter< -EPS)||(atEnd&&nearest.parameter>1+EPS)){
        addCandidate(candidates, nearest.point, 'extension', cursor, scale, tolerancePx);
      }
    }
    if (fromPoint) {
      const perpendicular = projectInfinite(fromPoint, a, b);
      if (perpendicular && perpendicular.parameter >= -EPS && perpendicular.parameter <= 1 + EPS) {
        addCandidate(candidates, perpendicular.point, 'perpendicular', cursor, scale, tolerancePx);
      }
      const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
      if(length>EPS){
        const parallelProjection=((cursor.x-fromPoint.x)*dx+(cursor.y-fromPoint.y)*dy)/(length*length);
        addCandidate(candidates,{x:fromPoint.x+parallelProjection*dx,y:fromPoint.y+parallelProjection*dy},'parallel',cursor,scale,tolerancePx);
      }
    }
    for (let j = i + 1; j < allSegments.length; j++) {
      const [c,d] = allSegments[j];
      const p = intersection(a, b, c, d);
      if (p) addCandidate(candidates, p, 'intersection', cursor, scale, tolerancePx);
      else {
        const apparent = infiniteIntersection(a,b,c,d);
        if(apparent) {
          const first=projectInfinite(apparent,a,b),second=projectInfinite(apparent,c,d);
          if(first&&second&&(first.parameter < -EPS||first.parameter>1+EPS||second.parameter < -EPS||second.parameter>1+EPS)){
            addCandidate(candidates,apparent,'apparentIntersection',cursor,scale,tolerancePx);
          }
        }
      }
    }
  }
  // Match AutoCAD's object-snap ordering for ambiguous near-equal candidates.
  // Keep the nearest solution generally, but prefer an endpoint over a nearly
  // coincident perpendicular projection and use a stable priority for true ties.
  // A true geometric intersection must win over a coincident segment midpoint or circle quadrant.
  // Endpoint remains first (matching endpoint acquisition), then intersection, followed by
  // the individual-entity modes. Distance still decides whenever candidates are not tied.
  const priority: Record<SnapKind, number> = { endpoint: 0, intersection: 1, apparentIntersection: 2, midpoint: 3, center: 4, quadrant: 5, nearest: 6, perpendicular: 7, tangent: 8, extension: 9, parallel: 10 };
  if (!candidates.length) return null;
  const nearestDistance = Math.min(...candidates.map(candidate => candidate.distancePx));
  // Endpoint acquisition is an explicit CAD snap mode, not merely a tie-break
  // against perpendicular projection. If an endpoint is inside the pick aperture,
  // lock to the closest endpoint; otherwise a slightly closer perpendicular foot
  // can steal a deliberate endpoint pick and leave connected pipework disconnected.
  const endpoint = candidates
    .filter(candidate => candidate.kind === 'endpoint')
    .sort((a, b) => a.distancePx - b.distancePx)[0];
  if (endpoint) return endpoint;
  const tied = candidates.filter(candidate => candidate.distancePx <= nearestDistance + 0.05);
  return tied.sort((a, b) => priority[a.kind] - priority[b.kind] || a.distancePx - b.distancePx)[0] ?? null;
}
/** Parse absolute X,Y, relative @X,Y, or polar distance<angle input in metres/degrees. */
export function parseDynamicInput(value: string, origin?: CanvasPoint): CanvasPoint | null {
  const raw = value.trim();
  if (!raw) return null;
  const polar = raw.match(/^@?(-?\d+(?:\.\d+)?)<(-?\d+(?:\.\d+)?)$/);
  if (polar) {
    if (!origin) return null;
    const length = Number(polar[1]), angle = Number(polar[2]) * Math.PI / 180;
    return { x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) };
  }
  const pair = raw.match(/^(@)?(-?\d+(?:\.\d+)?)[, ]+(-?\d+(?:\.\d+)?)$/);
  if (!pair) return null;
  const x = Number(pair[2]), y = Number(pair[3]);
  if (pair[1]) return origin ? { x: origin.x + x, y: origin.y + y } : null;
  return { x, y };
}
/** Apply angular tracking while preserving the picked segment length. */
export function constrainPoint(start: CanvasPoint, point: CanvasPoint, ortho: boolean, polar: boolean, polarStepDegrees = 15): CanvasPoint {
  const dx = point.x - start.x, dy = point.y - start.y, length = Math.hypot(dx, dy);
  if (length <= EPS) return point;
  if (ortho) return Math.abs(dx) >= Math.abs(dy) ? { x: point.x, y: start.y } : { x: start.x, y: point.y };
  if (!polar) return point;
  const step = Math.max(1, polarStepDegrees) * Math.PI / 180;
  const angle = Math.atan2(dy, dx), snapped = Math.round(angle / step) * step;
  return { x: start.x + length * Math.cos(snapped), y: start.y + length * Math.sin(snapped) };
}
export function shapeBounds(shape: CanvasShape): CanvasBounds {
  if (shape.type === 'circle' && shape.points[0]) {
    const c = shape.points[0], r = shape.radius ?? 0;
    return { minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r };
  }
  const points = shape.type === 'rect' && shape.points.length >= 2
    ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }]
    : shape.points;
  return { minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)), maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)) };
}
/** Pick entities in CSS-pixel space using the exact viewport transform used to paint them. */
export function selectAtCanvasPoint(shapes: readonly CanvasShape[], point: CanvasPoint, width: number, height: number, view: CanvasView, tolerancePx = 16): string[] {
  const screen = (p: CanvasPoint) => worldToCanvas(p, width, height, view);
  const pointSegmentDistance = (p: CanvasPoint, a: CanvasPoint, b: CanvasPoint) => {
    const dx=b.x-a.x, dy=b.y-a.y, length2=dx*dx+dy*dy;
    const t=length2<=EPS?0:Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/length2));
    return distance(p,{x:a.x+t*dx,y:a.y+t*dy});
  };
  // Rank overlapping pick-aperture hits by actual cursor-to-geometry distance.
  // A CAD click selects one nearest entity; it must not select every nearby edge.
  return shapes.map(shape => {
    let nearest=Number.POSITIVE_INFINITY;
    if (shape.type === 'circle' && shape.points[0]) {
      const center=screen(shape.points[0]);
      const radial=distance(point,center), radius=(shape.radius??0)*view.scale;
      nearest=Math.min(Math.abs(radial-radius),radial);
    } else {
      let points=shape.points.map(screen);
      if(shape.type==='rect'&&shape.points.length>=2){
        const a=screen(shape.points[0]),b=screen(shape.points[1]);
        points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a];
      } else if(shape.closed&&points.length>2) points=[...points,points[0]];
      for(let i=0;i<points.length-1;i++) nearest=Math.min(nearest,pointSegmentDistance(point,points[i],points[i+1]));
      // Closed planar entities are selectable by their filled interior as well
      // as their outline, matching CAD pick semantics for rectangles and loops.
      if(shape.type==='rect'&&shape.points.length>=2){
        const a=screen(shape.points[0]),b=screen(shape.points[1]);
        if(point.x>=Math.min(a.x,b.x)&&point.x<=Math.max(a.x,b.x)&&point.y>=Math.min(a.y,b.y)&&point.y<=Math.max(a.y,b.y))nearest=0;
      } else if(shape.closed&&points.length>=4){
        let inside=false;
        for(let i=0,j=points.length-1;i<points.length;j=i++){
          const a=points[i],b=points[j];
          if(((a.y>point.y)!==(b.y>point.y))&&(point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x))inside=!inside;
        }
        if(inside)nearest=0;
      }
    }
    return {id:shape.id,distance:nearest};
  }).filter(hit=>hit.distance<=tolerancePx)
    .sort((a,b)=>a.distance-b.distance)
    .map(hit=>hit.id);
}

/** Window/crossing selection in the same CSS-pixel space used to paint the viewport. */
export function selectByCanvasWindow(
  shapes: readonly CanvasShape[],
  start: CanvasPoint,
  end: CanvasPoint,
  width: number,
  height: number,
  view: CanvasView,
): string[] {
  const leftToRight=end.x>=start.x;
  const bounds={minX:Math.min(start.x,end.x),minY:Math.min(start.y,end.y),maxX:Math.max(start.x,end.x),maxY:Math.max(start.y,end.y)};
  const inside=(p:CanvasPoint)=>p.x>=bounds.minX&&p.x<=bounds.maxX&&p.y>=bounds.minY&&p.y<=bounds.maxY;
  const edges:Array<[CanvasPoint,CanvasPoint]>=[
    [{x:bounds.minX,y:bounds.minY},{x:bounds.maxX,y:bounds.minY}],
    [{x:bounds.maxX,y:bounds.minY},{x:bounds.maxX,y:bounds.maxY}],
    [{x:bounds.maxX,y:bounds.maxY},{x:bounds.minX,y:bounds.maxY}],
    [{x:bounds.minX,y:bounds.maxY},{x:bounds.minX,y:bounds.minY}],
  ];
  return shapes.filter(shape=>{
    if(shape.type==='circle'&&shape.points[0]){
      const center=worldToCanvas(shape.points[0],width,height,view),radius=(shape.radius??0)*view.scale;
      const box={minX:center.x-radius,minY:center.y-radius,maxX:center.x+radius,maxY:center.y+radius};
      return leftToRight
        ? box.minX>=bounds.minX&&box.maxX<=bounds.maxX&&box.minY>=bounds.minY&&box.maxY<=bounds.maxY
        : box.maxX>=bounds.minX&&box.minX<=bounds.maxX&&box.maxY>=bounds.minY&&box.minY<=bounds.maxY;
    }
    let points=shape.points.map(point=>worldToCanvas(point,width,height,view));
    if(shape.type==='rect'&&shape.points.length>=2){
      const a=worldToCanvas(shape.points[0],width,height,view),b=worldToCanvas(shape.points[1],width,height,view);
      points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a];
    } else if(shape.closed&&points.length>2) points=[...points,points[0]];
    if(leftToRight) return points.every(inside);
    return points.some(inside)||points.slice(1).some((point,index)=>edges.some(([a,b])=>intersection(points[index],point,a,b)!==null));
  }).map(shape=>shape.id);
}

export function selectAtPoint(shapes: readonly CanvasShape[], point: CanvasPoint, scale: number, tolerancePx = 8): string[] {
  const tolerance = tolerancePx / Math.max(scale, EPS);
  return shapes.filter(shape => {
    if (shape.type === 'circle' && shape.points[0]) { const radial = distance(shape.points[0], point); return radial <= tolerance || Math.abs(radial - (shape.radius ?? 0)) <= tolerance; }
    return segments(shape).some(([a, b]) => distance(project(point, a, b), point) <= tolerance);
  }).map(shape => shape.id);
}
export function fitViewToShapes(shapes: readonly CanvasShape[], width: number, height: number, padding = 1.2): CanvasView {
  if (!shapes.length || width <= 0 || height <= 0) return { scale: 48, ox: 0, oy: 0 };
  const bounds = shapes.map(shapeBounds);
  const minX = Math.min(...bounds.map(item => item.minX)), maxX = Math.max(...bounds.map(item => item.maxX));
  const minY = Math.min(...bounds.map(item => item.minY)), maxY = Math.max(...bounds.map(item => item.maxY));
  const spanX = Math.max(0.1, maxX - minX), spanY = Math.max(0.1, maxY - minY);
  const scale = Math.max(0.001, Math.min(100000, Math.min(width / (spanX * padding), height / (spanY * padding))));
  return { scale, ox: -(minX + maxX) * 0.5 * scale, oy: (minY + maxY) * 0.5 * scale };
}
/** Left-to-right window requires full containment; right-to-left crossing selects overlap. */
export function selectByWindow(shapes: readonly CanvasShape[], a: CanvasPoint, b: CanvasPoint): string[] {
  const leftToRight = b.x >= a.x;
  const bounds = { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
  const inside = (p: CanvasPoint) => p.x >= bounds.minX && p.x <= bounds.maxX && p.y >= bounds.minY && p.y <= bounds.maxY;
  const edges: Array<[CanvasPoint, CanvasPoint]> = [
    [{ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.minY }],
    [{ x: bounds.maxX, y: bounds.minY }, { x: bounds.maxX, y: bounds.maxY }],
    [{ x: bounds.maxX, y: bounds.maxY }, { x: bounds.minX, y: bounds.maxY }],
    [{ x: bounds.minX, y: bounds.maxY }, { x: bounds.minX, y: bounds.minY }],
  ];
  return shapes.filter(shape => {
    const item = shapeBounds(shape);
    const contained = item.minX >= bounds.minX && item.maxX <= bounds.maxX && item.minY >= bounds.minY && item.maxY <= bounds.maxY;
    if (leftToRight) return contained;
    if (shape.type === 'circle' && shape.points[0]) {
      const center = shape.points[0], radius = shape.radius ?? 0;
      const closest = { x: Math.max(bounds.minX, Math.min(center.x, bounds.maxX)), y: Math.max(bounds.minY, Math.min(center.y, bounds.maxY)) };
      const nearestDistance = distance(center, closest);
      const farthestDistance = Math.max(...edges.map(([p, q]) => Math.max(distance(center, p), distance(center, q))));
      return inside(center) || (nearestDistance <= radius + EPS && farthestDistance >= radius - EPS);
    }
    const lineSegments = segments(shape);
    return lineSegments.some(([p, q]) => inside(p) || inside(q) || edges.some(([r, t]) => intersection(p, q, r, t) !== null));
  }).map(shape => shape.id);
}

/** Select every entity crossed by a two-or-more-point fence path. */
export function selectByFence(shapes:readonly CanvasShape[],fence:readonly CanvasPoint[]):string[]{
  if(fence.length<2)return[];
  const fenceSegments:Array<[CanvasPoint,CanvasPoint]>=fence.slice(1).map((point,index)=>[fence[index],point]);
  const pointSegmentDistance=(p:CanvasPoint,a:CanvasPoint,b:CanvasPoint)=>distance(project(p,a,b),p);
  return shapes.filter(shape=>{
    if(shape.type==='circle'&&shape.points[0]){
      const center=shape.points[0],radius=shape.radius??0;
      return fenceSegments.some(([a,b])=>pointSegmentDistance(center,a,b)<=radius+EPS);
    }
    return segments(shape).some(([a,b])=>fenceSegments.some(([c,d])=>segmentsIntersectInclusive(a,b,c,d)));
  }).map(shape=>shape.id);
}
/** Crossing lasso selection: geometry inside the polygon or crossing its boundary is selected. */
export function selectByLasso(shapes:readonly CanvasShape[],polygon:readonly CanvasPoint[]):string[]{
  if(polygon.length<3)return[];
  const edges:Array<[CanvasPoint,CanvasPoint]>=polygon.map((point,index)=>[point,polygon[(index+1)%polygon.length]]);
  const inside=(point:CanvasPoint)=>{
    let hit=false;
    for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
      const a=polygon[i],b=polygon[j];
      if(((a.y>point.y)!==(b.y>point.y))&&(point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x))hit=!hit;
    }
    return hit;
  };
  const pointSegmentDistance=(p:CanvasPoint,a:CanvasPoint,b:CanvasPoint)=>distance(project(p,a,b),p);
  return shapes.filter(shape=>{
    if(shape.type==='circle'&&shape.points[0]){
      const center=shape.points[0],radius=shape.radius??0;
      return inside(center)||edges.some(([a,b])=>pointSegmentDistance(center,a,b)<=radius+EPS)||polygon.some(point=>distance(point,center)<=radius+EPS);
    }
    const entitySegments=segments(shape);
    if(shape.points.some(inside))return true;
    if(entitySegments.some(([a,b])=>edges.some(([c,d])=>intersection(a,b,c,d)!==null)))return true;
    return false;
  }).map(shape=>shape.id);
}
