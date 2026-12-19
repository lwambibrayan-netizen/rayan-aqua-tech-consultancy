export type CadCommandPoint = { x: number; y: number };
export type CadPointParseResult = { ok: true; point: CadCommandPoint } | { ok: false; error: string };

function lengthInDrawingUnits(token: string, metresPerDrawingUnit?: number): number | null {
  const match = token.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(mm|cm|m|km|in|ft)?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = (match[2] || '').toLowerCase();
  if (!unit) return value;
  if (!Number.isFinite(metresPerDrawingUnit) || Number(metresPerDrawingUnit) <= 0) return null;
  const metres = value * ({ mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 }[unit] ?? 1);
  return metres / metresPerDrawingUnit!;
}

/** Parse typed CAD coordinates. Bare values use drawing units; suffixed values require a verified metre calibration. */
export function parseCadPointInput(raw: string, previous?: CadCommandPoint, metresPerDrawingUnit?: number): CadPointParseResult {
  const value = raw.trim().replace(/\s+/g, '');
  if (!value) return { ok: false, error: 'Enter coordinates such as 10,20 or @5,0.' };
  const relative = value.startsWith('@');
  const body = relative ? value.slice(1) : value.startsWith('#') ? value.slice(1) : value;
  const polar = body.match(/^(.+)<([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
  let dx: number, dy: number;
  if (polar) {
    if (!previous) return { ok: false, error: 'Pick a start point before entering a relative distance and angle.' };
    const distance = lengthInDrawingUnits(polar[1], metresPerDrawingUnit);
    const angle = Number(polar[2]);
    if (distance === null || !Number.isFinite(angle) || distance < 0) return { ok: false, error: 'Invalid distance-angle input. Use @distance<angle.' };
    const radians = angle * Math.PI / 180;
    dx = distance * Math.cos(radians);
    dy = distance * Math.sin(radians);
    return { ok: true, point: { x: previous.x + dx, y: previous.y + dy } };
  }
  const parts = body.split(',');
  if (parts.length !== 2) return { ok: false, error: 'Invalid point. Enter x,y or @dx,dy.' };
  const x = lengthInDrawingUnits(parts[0], metresPerDrawingUnit);
  const y = lengthInDrawingUnits(parts[1], metresPerDrawingUnit);
  if (x === null || y === null) return { ok: false, error: 'Cannot parse coordinate or unit. Use numeric x,y values; unit suffixes require a verified drawing calibration.' };
  if (relative) {
    if (!previous) return { ok: false, error: 'Pick a start point before entering relative coordinates.' };
    return { ok: true, point: { x: previous.x + x, y: previous.y + y } };
  }
  return { ok: true, point: { x, y } };
}

/** Convert AutoCAD-style typed values into the model's metre-based coordinates.
 * Bare distances use the active drawing unit; explicit suffixes always use their
 * physical unit. Angles are normalised to degrees for the command interpreter.
 */
export function convertCadInputToMetres(raw: string, kind: string, metresPerDrawingUnit = 1): string {
  const value = raw.trim();
  if (!value) return value;
  const unitScale: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 };
  const numeric = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  const lengthPattern = new RegExp('^(' + numeric + ')(mm|cm|km|m|in|ft)?$', 'i');
  const toMetres = (token: string): number | null => {
    const match = lengthPattern.exec(token.trim());
    if (!match) return null;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount)) return null;
    const unit = (match[2] || '').toLowerCase();
    if (unit) return amount * unitScale[unit];
    if (!Number.isFinite(metresPerDrawingUnit) || metresPerDrawingUnit <= 0) return null;
    return amount * metresPerDrawingUnit;
  };
  const format = (number: number) => String(Number(number.toPrecision(14)));
  if (kind === 'distance') {
    const metres = toMetres(value);
    return metres === null ? raw : format(metres);
  }
  if (kind === 'point') {
    const relative = value.startsWith('@');
    const body = value.replace(/^[@#]/, '');
    const polar = relative ? new RegExp('^(' + numeric + '(?:mm|cm|km|m|in|ft)?)<(' + numeric + ')(?:deg)?$', 'i').exec(body) : null;
    if (polar) {
      const distance = toMetres(polar[1]);
      return distance === null ? raw : '@' + format(distance) + '<' + polar[2];
    }
    const coords = new RegExp('^(' + numeric + '(?:mm|cm|km|m|in|ft)?),(' + numeric + '(?:mm|cm|km|m|in|ft)?)$', 'i').exec(body);
    if (!coords) return raw;
    const x = toMetres(coords[1]), y = toMetres(coords[2]);
    return x === null || y === null ? raw : (relative ? '@' : '') + format(x) + ',' + format(y);
  }
  if (kind === 'angle') {
    const angle = new RegExp('^(' + numeric + ')(deg|°|rad)?$', 'i').exec(value);
    if (!angle) return raw;
    const amount = Number(angle[1]);
    if (!Number.isFinite(amount)) return raw;
    return format((angle[2] || '').toLowerCase() === 'rad' ? amount * 180 / Math.PI : amount);
  }
  return raw;
}
