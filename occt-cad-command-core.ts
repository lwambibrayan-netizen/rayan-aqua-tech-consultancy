/**
 * OpenCASCADE drafting command core.
 *
 * Commands are engine-neutral descriptions; the viewport supplies input and
 * commits completed entities through its document/publish boundary. Geometry
 * construction remains in occt-2d-drafting.ts.
 */
import { resolveAquaCadCommand } from './occt-cad-command-system';

export type OcctCommandId = 'select' | 'line' | 'circle' | 'rectangle' | 'arc' | 'polyline';
export type OcctCommandPoint = Readonly<{ x: number; y: number }>;
export type OcctCommandEntity = Readonly<{
  id: string;
  type: 'line' | 'circle' | 'rect' | 'arc' | 'polyline';
  points: readonly OcctCommandPoint[];
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  layer: string;
  closed?: boolean;
}>;
export type OcctCommandSession = Readonly<{
  command: OcctCommandId;
  step: number;
  points: readonly OcctCommandPoint[];
  prompt: string;
}>;
export type OcctCommandResult =
  | Readonly<{ status: 'prompt'; session: OcctCommandSession }>
  | Readonly<{ status: 'complete'; entity: OcctCommandEntity }>
  | Readonly<{ status: 'cancelled' }>;

export type OcctCommandSpec = Readonly<{
  id: OcctCommandId;
  label: string;
  aliases: readonly string[];
  prompts: readonly string[];
}>;

export const OCCT_COMMANDS: readonly OcctCommandSpec[] = Object.freeze([
  { id: 'select', label: 'Select', aliases: ['SELECT', 'S'], prompts: ['Select objects'] },
  { id: 'line', label: 'Line', aliases: ['LINE', 'L'], prompts: ['Specify first point', 'Specify next point'] },
  { id: 'circle', label: 'Circle', aliases: ['CIRCLE', 'C'], prompts: ['Specify center point', 'Specify radius'] },
  { id: 'rectangle', label: 'Rectangle', aliases: ['RECTANGLE', 'RECTANG', 'RECT', 'REC'], prompts: ['Specify first corner', 'Specify opposite corner'] },
  { id: 'arc', label: 'Arc', aliases: ['ARC', 'A'], prompts: ['Specify start point', 'Specify point on arc', 'Specify end point'] },
  { id: 'polyline', label: 'Polyline', aliases: ['PLINE', 'PL', 'POLYLINE'], prompts: ['Specify start point', 'Specify next vertex or press Enter to finish'] },
]);

/** Resolve drawing commands through the shared AquaCAD command catalog. */
export function resolveOcctCommand(input: string): OcctCommandSpec | null {
  const definition = resolveAquaCadCommand(input);
  if (!definition) return null;
  return OCCT_COMMANDS.find(spec => spec.id === definition.id) ?? null;
}

export function beginOcctCommand(command: OcctCommandId): OcctCommandSession {
  const spec = OCCT_COMMANDS.find(item => item.id === command);
  if (!spec) throw new Error('Unknown OCCT drafting command: ' + command);
  return { command, step: 0, points: [], prompt: spec.prompts[0] };
}

export function cancelOcctCommand(): OcctCommandResult {
  return { status: 'cancelled' };
}

/** Accept one world-coordinate point; the second point commits a drawing entity. */
export function acceptOcctCommandPoint(
  session: OcctCommandSession,
  point: OcctCommandPoint,
  createId: () => string,
  layer = '0',
): OcctCommandResult {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('Command coordinates must be finite world coordinates.');
  }
  if (!layer.trim()) throw new Error('A drawing layer is required.');
  if (session.command === 'select') {
    return { status: 'prompt', session: { ...session, prompt: 'Select objects or enter another command' } };
  }
  const points = [...session.points, { x: point.x, y: point.y }];
  if (session.command === 'polyline') {
    if (points.length < 2) return { status:'prompt', session:{...session,step:1,points,prompt:'Specify next vertex or press Enter to finish'} };
    return { status:'prompt', session:{...session,step:1,points,prompt:'Specify next vertex or press Enter to finish'} };
  }
  if (session.command === 'arc' && points.length < 3) {
    return { status: 'prompt', session: { ...session, step: points.length, points, prompt: OCCT_COMMANDS.find(item => item.id === 'arc')!.prompts[points.length] } };
  }
  if (points.length < 2) {
    const spec = OCCT_COMMANDS.find(item => item.id === session.command)!;
    return { status: 'prompt', session: { ...session, step: 1, points, prompt: spec.prompts[1] } };
  }
  const [a, b] = points;
  const id = createId();
  if (session.command === 'arc') {
    const c = points[2];
    const determinant = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(determinant) <= 1e-12) throw new Error('Arc points must not be collinear.');
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    const center = {
      x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / determinant,
      y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / determinant,
    };
    const radius = Math.hypot(a.x - center.x, a.y - center.y);
    const startAngle = Math.atan2(a.y - center.y, a.x - center.x);
    const midAngle = Math.atan2(b.y - center.y, b.x - center.x);
    const endAngle = Math.atan2(c.y - center.y, c.x - center.x);
    const ccw = (angle: number) => (angle + Math.PI * 2) % (Math.PI * 2);
    const midOffset = ccw(midAngle - startAngle), endOffset = ccw(endAngle - startAngle);
    const sweep = midOffset <= endOffset ? endOffset : endOffset - Math.PI * 2;
    return { status: 'complete', entity: { id, type: 'arc', points: [center], radius, startAngle, endAngle: startAngle + sweep, layer } };
  }
  if (session.command === 'line') {
    if (Math.hypot(b.x - a.x, b.y - a.y) <= 1e-12) throw new Error('Line endpoints must be different.');
    return { status: 'complete', entity: { id, type: 'line', points: [a, b], layer } };
  }
  if (session.command === 'rectangle') {
    if (Math.abs(b.x - a.x) <= 1e-12 || Math.abs(b.y - a.y) <= 1e-12) {
      throw new Error('Rectangle width and height must both be greater than zero.');
    }
    return { status: 'complete', entity: { id, type: 'rect', points: [a, b], layer, closed: true } };
  }
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  if (radius <= 1e-12) throw new Error('Circle radius must be greater than zero.');
  return { status: 'complete', entity: { id, type: 'circle', points: [a], radius, layer } };
}

/** Finish a repeatable polyline command with an optional closed boundary. */
export function finishOcctPolylineCommand(session:OcctCommandSession,createId:()=>string,layer='0',closed=false):OcctCommandResult {
  if(session.command!=='polyline')return {status:'cancelled'};
  if(session.points.length<2)throw new Error('A polyline requires at least two vertices.');
  if(closed&&session.points.length<3)throw new Error('A closed polyline requires at least three vertices.');
  return {status:'complete',entity:{id:createId(),type:'polyline',points:[...session.points],layer,closed}};
}
