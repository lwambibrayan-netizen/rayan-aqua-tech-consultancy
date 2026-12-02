import type { AquaCad2DShape } from './kjdraw-engine-adapter';
import type { CadCommandPoint } from './cad-command-input';
import { parseCadPointInput } from './cad-command-input';

export type NumericDrawingTool = 'line' | 'rectangle' | 'circle' | 'polyline' | 'ellipse' | 'arc' | 'polygon' | 'spline' | 'point' | 'ray' | 'xline' | 'text' | 'dimension' | 'hatch';
export type NumericDrawingSession = {
  tool: NumericDrawingTool;
  stage: 'first-point' | 'second-point' | 'line-angle' | 'rectangle-length' | 'rectangle-width' | 'circle-radius' | 'ellipse-major' | 'ellipse-minor' | 'polyline-points' | 'arc-third-point' | 'polygon-radius' | 'ray-direction' | 'text-height' | 'text-content' | 'dimension-second-point' | 'dimension-line-point';
  points: CadCommandPoint[];
  pendingLength?: number;
  method?: 'center-radius' | 'center-diameter' | 'two-point' | 'three-point';
};
export type NumericDrawingResult = {
  handled: boolean;
  session: NumericDrawingSession | null;
  prompt: string;
  shape?: AquaCad2DShape;
  nativeEntity?: { type: string; payload: Record<string, unknown> };
  error?: string;
};

const NUMBER_WITH_UNIT = /^([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)(mm|cm|m|km|in|ft)?$/i;

export function parseCadLength(raw: string, metresPerDrawingUnit = 1): number | null {
  const match = raw.trim().match(NUMBER_WITH_UNIT);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const suffix = (match[2] || '').toLowerCase();
  if (!suffix) return value;
  if (!(metresPerDrawingUnit > 0) || !Number.isFinite(metresPerDrawingUnit)) return null;
  const metres = value * ({ mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 }[suffix] ?? 1);
  return metres / metresPerDrawingUnit;
}

function point(raw: string, previous: CadCommandPoint | undefined, metresPerDrawingUnit: number): CadCommandPoint | null {
  const result = parseCadPointInput(raw, previous, metresPerDrawingUnit);
  return result.ok ? result.point : null;
}

function fail(session: NumericDrawingSession, prompt: string, error: string): NumericDrawingResult {
  return { handled: true, session, prompt, error };
}

function done(shape: AquaCad2DShape, prompt: string): NumericDrawingResult {
  return { handled: true, session: null, prompt, shape };
}

function doneNative(type: string, payload: Record<string, unknown>, prompt: string): NumericDrawingResult {
  return { handled: true, session: null, prompt, nativeEntity: { type, payload } };
}

export function beginNumericDrawing(
  tool: NumericDrawingTool,
  method: NumericDrawingSession['method'] = 'center-radius',
): NumericDrawingSession {
  const stage: NumericDrawingSession['stage'] = 'first-point';
  return { tool, stage, points: [], method };
}

/**
 * Shared command-line state machine for typed 2D geometry. Coordinates accept
 * x,y, @dx,dy and @distance<angle. Scalar dimensions accept mm/cm/m/in/ft.
 */
export function acceptNumericDrawingInput(
  current: NumericDrawingSession,
  raw: string,
  metresPerDrawingUnit = 1,
  layer = '0',
  id = 'typed-cad-entity',
  polygonSides = 6,
): NumericDrawingResult {
  const value = raw.trim();
  const upper = value.toUpperCase();
  if (!value) return fail(current, 'Enter a point or dimension. Type ESC to cancel.', 'No value entered.');
  if (upper === 'CANCEL' || upper === 'ESC') return { handled: true, session: null, prompt: 'Command cancelled.' };

  const last = current.points[current.points.length - 1];
  const parsedPoint = point(value, last, metresPerDrawingUnit);
  const length = parseCadLength(value, metresPerDrawingUnit);
  const makePoint = (x: number, y: number) => ({ x, y });

  if (current.tool === 'line') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'LINE: enter first point as x,y.', 'Invalid first point. Use x,y.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'second-point' }, prompt: 'LINE: enter endpoint x,y, @dx,dy or @length<angle; alternatively enter a length then an angle.' };
    }
    if (current.stage === 'line-angle') {
      const angle = Number(value);
      if (!Number.isFinite(angle) || length === null || !last || current.pendingLength === undefined) return fail(current, 'LINE: enter an angle in degrees.', 'Invalid line angle.');
      const radians = angle * Math.PI / 180;
      const end = makePoint(last.x + current.pendingLength * Math.cos(radians), last.y + current.pendingLength * Math.sin(radians));
      return done({ id, type: 'line', points: [last, end], layer }, 'LINE created from numeric length and angle.');
    }
    if (parsedPoint && last) return done({ id, type: 'line', points: [last, parsedPoint], layer }, 'LINE created from typed coordinates.');
    const polar = value.match(/^([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:mm|cm|m|km|in|ft)?)<([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))$/i);
    if (polar && last) {
      const distance = parseCadLength(polar[1], metresPerDrawingUnit);
      const angle = Number(polar[2]);
      if (distance === null || distance <= 0 || !Number.isFinite(angle)) return fail(current, 'LINE: use @length<angle> or a positive length.', 'Invalid polar line input.');
      const radians = angle * Math.PI / 180;
      return done({ id, type: 'line', points: [last, makePoint(last.x + distance * Math.cos(radians), last.y + distance * Math.sin(radians))], layer }, 'LINE created from polar dimensions.');
    }
    if (length !== null && length > 0) return { handled: true, session: { ...current, stage: 'line-angle', pendingLength: length }, prompt: 'LINE: enter angle in degrees (0 = right, 90 = up).' };
    return fail(current, 'LINE: enter endpoint x,y, @dx,dy or length<angle>.', 'Invalid line endpoint or length.');
  }

  if (current.tool === 'rectangle') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'RECTANGLE: enter first corner as x,y.', 'Invalid rectangle first corner.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'rectangle-length' }, prompt: 'RECTANGLE: enter length, or enter opposite corner as x,y.' };
    }
    if (current.stage === 'rectangle-length') {
      if (parsedPoint && last) return done({ id, type: 'rect', points: [last, parsedPoint], layer }, 'RECTANGLE created from opposite corners.');
      if (length === null || length <= 0) return fail(current, 'RECTANGLE: enter a positive length or opposite corner x,y.', 'Invalid rectangle length.');
      return { handled: true, session: { ...current, stage: 'rectangle-width', pendingLength: length }, prompt: 'RECTANGLE: enter width.' };
    }
    if (length === null || length <= 0 || !last || current.pendingLength === undefined) return fail(current, 'RECTANGLE: enter a positive width.', 'Invalid rectangle width.');
    return done({ id, type: 'rect', points: [last, makePoint(last.x + current.pendingLength, last.y + length)], layer }, 'RECTANGLE created from length and width.');
  }

  if (current.tool === 'circle') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'CIRCLE: enter centre point as x,y.', 'Invalid circle centre.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'circle-radius' }, prompt: current.method === 'center-diameter' ? 'CIRCLE: enter diameter.' : 'CIRCLE: enter radius.' };
    }
    if (current.stage === 'circle-radius') {
      if (current.method === 'two-point' || current.method === 'three-point') {
        if (!parsedPoint) return fail(current, 'CIRCLE: enter the next construction point as x,y.', 'Invalid circle construction point.');
        const points = [...current.points, parsedPoint];
        const required = current.method === 'three-point' ? 3 : 2;
        if (points.length < required) return { handled: true, session: { ...current, points }, prompt: 'CIRCLE: enter construction point ' + (points.length + 1) + ' of ' + required + '.' };
        const [a,b,c] = points;
        if (current.method === 'two-point') {
          const center = makePoint((a.x+b.x)/2,(a.y+b.y)/2);
          const radius = Math.hypot(b.x-a.x,b.y-a.y)/2;
          return done({ id, type: 'circle', points: [center], radius, layer }, 'CIRCLE created from diameter endpoints.');
        }
        const d = 2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));
        if (Math.abs(d) < 1e-10) return fail(current, 'CIRCLE: points are collinear; enter a different third point.', 'Three-point circle is undefined for collinear points.');
        const aa=a.x*a.x+a.y*a.y, bb=b.x*b.x+b.y*b.y, cc=c.x*c.x+c.y*c.y;
        const center=makePoint((aa*(b.y-c.y)+bb*(c.y-a.y)+cc*(a.y-b.y))/d,(aa*(c.x-b.x)+bb*(a.x-c.x)+cc*(b.x-a.x))/d);
        return done({ id, type: 'circle', points: [center], radius: Math.hypot(a.x-center.x,a.y-center.y), layer }, 'CIRCLE created from three points.');
      }
      if (length === null || length <= 0 || !last) return fail(current, 'CIRCLE: enter a positive radius.', 'Invalid circle radius.');
      const radius = current.method === 'center-diameter' ? length / 2 : length;
      return done({ id, type: 'circle', points: [last], radius, layer }, 'CIRCLE created from numeric ' + (current.method === 'center-diameter' ? 'diameter.' : 'radius.'));
    }
  }

  if (current.tool === 'polyline' || current.tool === 'spline') {
    if (!parsedPoint) return fail(current, current.tool.toUpperCase() + ': enter a vertex as x,y or type FINISH/CLOSE.', 'Invalid vertex.');
    const points = [...current.points, parsedPoint];
    return { handled: true, session: { ...current, points, stage: 'polyline-points' }, prompt: current.tool.toUpperCase() + ': vertex ' + points.length + ' accepted. Enter next vertex or FINISH/CLOSE.' };
  }

  if (current.tool === 'point') {
    if (!parsedPoint) return fail(current, 'POINT: enter insertion coordinate x,y.', 'Invalid point coordinate.');
    return doneNative('POINT', { position: [parsedPoint.x, parsedPoint.y, 0] }, 'POINT created at the typed coordinate.');
  }

  if (current.tool === 'ray' || current.tool === 'xline') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, current.tool.toUpperCase() + ': enter origin x,y.', 'Invalid construction origin.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'ray-direction' }, prompt: current.tool.toUpperCase() + ': enter a second point to define direction.' };
    }
    if (!parsedPoint || !last) return fail(current, current.tool.toUpperCase() + ': enter a direction point x,y.', 'Invalid direction point.');
    const origin = current.points[0]!;
    const dx = parsedPoint.x - origin.x, dy = parsedPoint.y - origin.y;
    if (Math.hypot(dx, dy) < 1e-12) return fail(current, current.tool.toUpperCase() + ': direction point must differ from origin.', 'Zero-length direction.');
    return doneNative(current.tool.toUpperCase(), { origin: [origin.x, origin.y, 0], direction: [dx, dy, 0] }, current.tool.toUpperCase() + ' created from origin and direction point.');
  }

  if (current.tool === 'text') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'TEXT: enter insertion point x,y.', 'Invalid text insertion point.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'text-height' }, prompt: 'TEXT: enter text height.' };
    }
    if (current.stage === 'text-height') {
      if (length === null || length <= 0 || !last) return fail(current, 'TEXT: enter a positive text height.', 'Invalid text height.');
      return { handled: true, session: { ...current, pendingLength: length, stage: 'text-content' }, prompt: 'TEXT: enter annotation text and press Enter.' };
    }
    if (current.stage === 'text-content' && last && value.length) return doneNative('TEXT', { position: [last.x, last.y, 0], text: raw.trim(), height: current.pendingLength ?? 2 }, 'TEXT annotation created.');
    return fail(current, 'TEXT: enter annotation text.', 'Text content is required.');
  }

  if (current.tool === 'dimension') {
    if (!parsedPoint) return fail(current, 'DIMENSION: enter the next definition point as x,y.', 'Invalid dimension point.');
    const points = [...current.points, parsedPoint];
    if (points.length === 1) return { handled: true, session: { ...current, points, stage: 'dimension-second-point' }, prompt: 'DIMENSION: enter second extension point.' };
    if (points.length === 2) return { handled: true, session: { ...current, points, stage: 'dimension-line-point' }, prompt: 'DIMENSION: enter dimension-line location.' };
    return doneNative('DIMENSION', { dimensionType: 'ALIGNED', definitionPoints: points.map(p => [p.x, p.y, 0]) }, 'Aligned dimension created from three definition points.');
  }

  if (current.tool === 'hatch') {
    if (!parsedPoint) return fail(current, 'HATCH: enter boundary vertices as x,y; type CLOSE when complete.', 'Invalid hatch boundary vertex.');
    const points = [...current.points, parsedPoint];
    return { handled: true, session: { ...current, points, stage: 'polyline-points' }, prompt: 'HATCH: boundary vertex ' + points.length + ' accepted. Enter next vertex or CLOSE.' };
  }

  if (current.tool === 'ellipse') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'ELLIPSE: enter centre as x,y.', 'Invalid ellipse centre.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'ellipse-major' }, prompt: 'ELLIPSE: enter major radius.' };
    }
    if (current.stage === 'ellipse-major') {
      if (length === null || length <= 0 || !last) return fail(current, 'ELLIPSE: enter a positive major radius.', 'Invalid major radius.');
      return { handled: true, session: { ...current, stage: 'ellipse-minor', pendingLength: length }, prompt: 'ELLIPSE: enter minor radius.' };
    }
    if (length === null || length <= 0 || !last || current.pendingLength === undefined || length > current.pendingLength) return fail(current, 'ELLIPSE: enter a positive minor radius no greater than the major radius.', 'Invalid minor radius.');
    const major = current.pendingLength, minor = length;
    const pts = Array.from({ length: 65 }, (_, i) => ({ x: last.x + major * Math.cos(i * Math.PI * 2 / 64), y: last.y + minor * Math.sin(i * Math.PI * 2 / 64) }));
    return done({ id, type: 'polyline', points: pts, ellipse: { center: last, majorRadius: major, minorRadius: minor, rotationRad: 0 }, closed: true, layer }, 'ELLIPSE created from numeric major and minor radii.');
  }

  if (current.tool === 'arc') {
    const required = 3;
    if (!parsedPoint) return fail(current, 'ARC: enter point ' + (current.points.length + 1) + ' as x,y.', 'Invalid arc point.');
    const points = [...current.points, parsedPoint];
    if (points.length < required) return { handled: true, session: { ...current, points, stage: 'arc-third-point' }, prompt: 'ARC: enter point ' + (points.length + 1) + ' of 3.' };
    const [a,b,c] = points;
    const d=2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));
    if(Math.abs(d)<1e-10)return fail(current,'ARC: points are collinear; enter a different third point.','Three-point arc is undefined for collinear points.');
    const aa=a.x*a.x+a.y*a.y,bb=b.x*b.x+b.y*b.y,cc=c.x*c.x+c.y*c.y;
    const center=makePoint((aa*(b.y-c.y)+bb*(c.y-a.y)+cc*(a.y-b.y))/d,(aa*(c.x-b.x)+bb*(a.x-c.x)+cc*(b.x-a.x))/d);
    const radius=Math.hypot(a.x-center.x,a.y-center.y);
    const start=Math.atan2(a.y-center.y,a.x-center.x),mid=Math.atan2(b.y-center.y,b.x-center.x),end=Math.atan2(c.y-center.y,c.x-center.x);
    const tau=Math.PI*2, mod=(v:number)=>(v%tau+tau)%tau;
    const ccw=mod(mid-start)<=mod(end-start);
    const sweep=ccw?mod(end-start):-mod(start-end);
    const steps=Math.max(8,Math.ceil(Math.abs(sweep)/(Math.PI/24)));
    const pointsOnArc=Array.from({length:steps+1},(_,i)=>{const angle=start+sweep*i/steps;return makePoint(center.x+radius*Math.cos(angle),center.y+radius*Math.sin(angle));});
    return done({ id, type: 'polyline', points: pointsOnArc, closed: false, layer }, 'ARC created from three points.');
  }

  if (current.tool === 'polygon') {
    if (current.stage === 'first-point') {
      if (!parsedPoint) return fail(current, 'POLYGON: enter centre as x,y.', 'Invalid polygon centre.');
      return { handled: true, session: { ...current, points: [parsedPoint], stage: 'polygon-radius' }, prompt: 'POLYGON: enter circumradius.' };
    }
    if (length === null || length <= 0 || !last) return fail(current, 'POLYGON: enter a positive circumradius.', 'Invalid polygon radius.');
    const sides = Math.max(3, Math.min(128, Math.floor(polygonSides)));
    const vertices = Array.from({ length: sides }, (_, i) => ({ x: last.x + length * Math.cos((Math.PI * 2 * i) / sides), y: last.y + length * Math.sin((Math.PI * 2 * i) / sides) }));
    return done({ id, type: 'polyline', points: vertices, closed: true, layer }, 'POLYGON created with ' + sides + ' sides.');
  }

  return fail(current, 'This tool does not accept numeric geometry input yet.', 'Numeric input is not available for this tool.');
}

export function finishNumericDrawing(
  current: NumericDrawingSession,
  close = false,
  layer = '0',
  id = 'typed-cad-entity',
): NumericDrawingResult {
if (current.tool === 'hatch') {
    if (current.points.length < 3) return fail(current, 'HATCH: enter at least three boundary vertices before CLOSE.', 'A hatch requires at least three boundary vertices.');
    return doneNative('HATCH', { boundaryLoops: [{ vertices: current.points.map(p => [p.x, p.y, 0]) }], patternName: 'ANSI31', patternScale: 1 }, 'ANSI31 hatch created from the closed numeric boundary.');
  }
  if (current.tool !== 'polyline' && current.tool !== 'spline') return fail(current, 'The active command is not a multi-point path.', 'Nothing to finish.');
  if (current.points.length < 2) return fail(current, current.tool.toUpperCase() + ': enter at least two vertices before finishing.', 'At least two vertices are required.');
  return done({ id, type: 'polyline', points: current.points, closed: close, layer }, current.tool === 'spline'
    ? 'Spline fit points committed as a KJDraw polyline approximation.'
    : close ? 'Polyline closed and committed.' : 'Polyline committed.');
}
