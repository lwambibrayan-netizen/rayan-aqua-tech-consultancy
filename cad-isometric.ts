export type IsoPlane = 'LEFT' | 'TOP' | 'RIGHT';
export type IsoPoint = { x: number; y: number };

const AXES: Record<IsoPlane, readonly [number, number]> = {
  LEFT: [90, 150],
  TOP: [30, 150],
  RIGHT: [30, 90],
};

/**
 * Snap a point to the nearest point on a two-axis isometric construction grid.
 * Coordinates use the drawing's world units; spacing is measured along each
 * isometric axis. The 3x3 local search chooses the nearest lattice point rather
 * than independently rounding skew coordinates.
 */
export function snapToIsometricGrid(
  point: IsoPoint,
  origin: IsoPoint,
  spacing: number,
  plane: IsoPlane,
): IsoPoint {
  if (![point.x, point.y, origin.x, origin.y].every(Number.isFinite)) {
    throw new Error('Isometric grid coordinates must be finite.');
  }
  if (!Number.isFinite(spacing) || spacing <= 0) {
    throw new Error('Isometric grid spacing must be greater than zero.');
  }
  if (!(plane in AXES)) throw new Error('Unsupported isometric plane.');
  const [angleU, angleV] = AXES[plane];
  const radiansU = angleU * Math.PI / 180;
  const radiansV = angleV * Math.PI / 180;
  const u = { x: Math.cos(radiansU), y: Math.sin(radiansU) };
  const v = { x: Math.cos(radiansV), y: Math.sin(radiansV) };
  const determinant = u.x * v.y - u.y * v.x;
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const coefficientU = (dx * v.y - dy * v.x) / determinant;
  const coefficientV = (u.x * dy - u.y * dx) / determinant;
  const baseU = Math.round(coefficientU / spacing);
  const baseV = Math.round(coefficientV / spacing);
  let best: IsoPoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = baseU - 1; i <= baseU + 1; i++) {
    for (let j = baseV - 1; j <= baseV + 1; j++) {
      const candidate = {
        x: origin.x + spacing * (i * u.x + j * v.x),
        y: origin.y + spacing * (i * u.y + j * v.y),
      };
      const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
      if (distance < bestDistance - 1e-12) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best!;
}

/** Cycle the standard isoplane order used by drafting keyboards and menus. */
export function nextIsoPlane(plane: IsoPlane): IsoPlane {
  return plane === 'LEFT' ? 'TOP' : plane === 'TOP' ? 'RIGHT' : 'LEFT';
}

/** Constrain a cursor point to the nearest of the two active isoplane axes. */
export function constrainToIsoplaneAxis(
  point: IsoPoint,
  origin: IsoPoint,
  spacing: number,
  plane: IsoPlane,
): IsoPoint {
  if (![point.x, point.y, origin.x, origin.y].every(Number.isFinite)) {
    throw new Error('Isometric axis coordinates must be finite.');
  }
  if (!Number.isFinite(spacing) || spacing <= 0) {
    throw new Error('Isometric axis spacing must be greater than zero.');
  }
  if (!(plane in AXES)) throw new Error('Unsupported isometric plane.');
  const [angleU, angleV] = AXES[plane];
  const axes = [angleU, angleV].map(angle => ({
    x: Math.cos(angle * Math.PI / 180),
    y: Math.sin(angle * Math.PI / 180),
  }));
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  let best: IsoPoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const axis of axes) {
    const projected = dx * axis.x + dy * axis.y;
    const steps = Math.round(projected / spacing);
    const candidate = {
      x: origin.x + steps * spacing * axis.x,
      y: origin.y + steps * spacing * axis.y,
    };
    const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
    if (distance < bestDistance - 1e-12) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best!;
}

/** Recommended text baseline angle for the selected manual isoplane. */
export function isoplaneTextRotationDeg(plane: IsoPlane): number {
  if (!(plane in AXES)) throw new Error('Unsupported isoplane.');
  return plane === 'LEFT' ? 150 : plane === 'TOP' ? 30 : 90;
}
