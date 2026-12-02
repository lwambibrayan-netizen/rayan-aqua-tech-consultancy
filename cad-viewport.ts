/** Fit a 2D CAD viewport to the extents of editable drawing geometry. */
export type CadViewportPoint = { x: number; y: number };
export type CadViewportShape = {
  type: 'line' | 'polyline' | 'rect' | 'circle';
  points: CadViewportPoint[];
  radius?: number;
  bulges?: number[];
};
export type CadViewBox = { x: number; y: number; width: number; height: number };

function finitePoint(point: CadViewportPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function includePoint(bounds: { minX: number; minY: number; maxX: number; maxY: number } | null, point: CadViewportPoint) {
  if (!finitePoint(point)) return bounds;
  if (!bounds) return { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
  return {
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y),
  };
}

function bulgeArcPoints(a: CadViewportPoint, b: CadViewportPoint, bulge: number): CadViewportPoint[] {
  const dx = b.x - a.x, dy = b.y - a.y, chord = Math.hypot(dx, dy);
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-12 || chord < 1e-12) return [a, b];
  const offset = chord * (1 - bulge * bulge) / (4 * bulge);
  const center = { x: (a.x + b.x) / 2 - dy / chord * offset, y: (a.y + b.y) / 2 + dx / chord * offset };
  const radius = chord * (1 + bulge * bulge) / (4 * Math.abs(bulge));
  const start = Math.atan2(a.y - center.y, a.x - center.x), sweep = 4 * Math.atan(bulge);
  const points: CadViewportPoint[] = [a, b];
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const delta = sweep >= 0 ? (angle - start + Math.PI * 2) % (Math.PI * 2) : (start - angle + Math.PI * 2) % (Math.PI * 2);
    if (delta <= Math.abs(sweep) + 1e-10) points.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
  }
  return points;
}

export function fitCadViewport(
  shapes: CadViewportShape[],
  current: CadViewBox,
  options: { padding?: number; minimumSpan?: number } = {},
): CadViewBox {
  if (![current.x, current.y, current.width, current.height].every(Number.isFinite) || current.width <= 0 || current.height <= 0) {
    throw new Error('Current CAD viewport must have finite positive dimensions.');
  }
  const padding = options.padding ?? 0.08;
  const minimumSpan = options.minimumSpan ?? 10;
  if (!Number.isFinite(padding) || padding < 0 || padding >= 0.5 || !Number.isFinite(minimumSpan) || minimumSpan <= 0) {
    throw new Error('Viewport fit padding and minimum span are invalid.');
  }
  let bounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const shape of shapes) {
    if (shape.type === 'circle' && shape.points[0] && Number.isFinite(shape.radius) && Number(shape.radius) > 0) {
      const center = shape.points[0], radius = Number(shape.radius);
      bounds = includePoint(bounds, { x: center.x - radius, y: center.y - radius });
      bounds = includePoint(bounds, { x: center.x + radius, y: center.y + radius });
      continue;
    }
    shape.points.forEach(point => { bounds = includePoint(bounds, point); });
    if (shape.type === 'polyline') {
      for (let i = 0; i < shape.points.length - 1; i++) {
        for (const point of bulgeArcPoints(shape.points[i], shape.points[i + 1], shape.bulges?.[i] ?? 0)) {
          bounds = includePoint(bounds, point);
        }
      }
    }
  }
  if (!bounds) return { ...current };
  const aspect = current.width / current.height;
  const rawWidth = Math.max(bounds.maxX - bounds.minX, minimumSpan * 0.01);
  const rawHeight = Math.max(bounds.maxY - bounds.minY, minimumSpan * 0.01);
  const paddedWidth = rawWidth * (1 + padding * 2);
  const paddedHeight = rawHeight * (1 + padding * 2);
  const width = Math.max(minimumSpan, paddedWidth, paddedHeight * aspect);
  const height = width / aspect;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return { x: centerX - width / 2, y: centerY - height / 2, width, height };
}
