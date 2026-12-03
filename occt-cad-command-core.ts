/**
 * OpenCASCADE drafting command core.
 *
 * Commands are engine-neutral descriptions; the viewport supplies input and
 * commits completed entities through its document/publish boundary. Geometry
 * construction remains in occt-2d-drafting.ts.
 */
export type OcctCommandId = 'select' | 'line' | 'circle' | 'rectangle';
export type OcctCommandPoint = Readonly<{ x: number; y: number }>;
export type OcctCommandEntity = Readonly<{
  id: string;
  type: 'line' | 'circle' | 'rect';
  points: readonly OcctCommandPoint[];
  radius?: number;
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
]);

const commandByAlias = new Map<string, OcctCommandSpec>(
  OCCT_COMMANDS.flatMap(spec => [spec.id, ...spec.aliases].map(alias => [alias.toUpperCase(), spec] as const)),
);

export function resolveOcctCommand(input: string): OcctCommandSpec | null {
  const token = input.trim().split(/\\s+/, 1)[0]?.toUpperCase() ?? '';
  return commandByAlias.get(token) ?? null;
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
  if (points.length < 2) {
    const spec = OCCT_COMMANDS.find(item => item.id === session.command)!;
    return { status: 'prompt', session: { ...session, step: 1, points, prompt: spec.prompts[1] } };
  }
  const [a, b] = points;
  const id = createId();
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
