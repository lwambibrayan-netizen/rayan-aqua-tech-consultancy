export type HydraulicGisFeature = {
  id?: string | number;
  type?: string;
  category?: string;
  name?: string;
  geometry?: { type: string; coordinates: any };
  coordinates?: any;
  properties?: Record<string, any>;
};

type XY = { x: number; y: number };
type Break = { distance: number; coordinate: number[] };

export const normalizeHydraulicGisCategory = (value: unknown): string => String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');

const EARTH_RADIUS_M = 6371008.8;
const toLocal = (coordinate: number[], latitudeOrigin: number): XY => ({
  x: Number(coordinate[0]) * Math.PI / 180 * EARTH_RADIUS_M * Math.cos(latitudeOrigin * Math.PI / 180),
  y: Number(coordinate[1]) * Math.PI / 180 * EARTH_RADIUS_M,
});
const fromLocal = (point: XY, latitudeOrigin: number): number[] => [
  point.x / (EARTH_RADIUS_M * Math.cos(latitudeOrigin * Math.PI / 180)) * 180 / Math.PI,
  point.y / EARTH_RADIUS_M * 180 / Math.PI,
];
const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
const interpolate = (a: XY, b: XY, t: number): XY => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function intersection(a: XY, b: XY, c: XY, d: XY): { t: number; u: number; point: XY } | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-9) return null;
  const qx = c.x - a.x, qy = c.y - a.y;
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)), point: interpolate(a, b, Math.max(0, Math.min(1, t))) };
}

function isConnectedCrossing(feature: HydraulicGisFeature): boolean {
  const p = feature.properties || {};
  if (p.hydraulic_connection === false || p.hydraulic_connection === 'false') return false;
  const crossing = String(p.crossing_type || p.connection_type || '').toLowerCase().replace(/[ _-]+/g, '');
  return !['unconnected', 'gradeseparated', 'overpass', 'underpass', 'notconnected'].includes(crossing);
}

/**
 * Builds an EPANET-ready planar topology from GIS water-network lines.
 * Every line endpoint becomes a node, and true geometric crossings between
 * water-network links become shared junctions. Explicitly unconnected or
 * grade-separated crossings are deliberately left unsplit.
 */
export function buildHydraulicGisTopology(
  pointFeatures: HydraulicGisFeature[],
  lineFeatures: HydraulicGisFeature[],
  snapToleranceMeters = 10,
): { points: HydraulicGisFeature[]; lines: HydraulicGisFeature[]; generatedJunctions: number; splitLinks: number } {
  const allCoordinates = lineFeatures.flatMap(line => line.geometry?.coordinates || line.coordinates || []);
  const latitudeOrigin = allCoordinates.length
    ? allCoordinates.reduce((sum, c) => sum + Number(c[1]), 0) / allCoordinates.length
    : 0;
  const existing = pointFeatures.map(feature => {
    const coordinates = feature.geometry?.coordinates || feature.coordinates || [];
    return { feature, coordinate: [Number(coordinates[0]), Number(coordinates[1])], local: toLocal(coordinates, latitudeOrigin) };
  }).filter(row => Number.isFinite(row.coordinate[0]) && Number.isFinite(row.coordinate[1]));
  const projected = lineFeatures.map((feature, index) => {
    const coordinates = (feature.geometry?.coordinates || feature.coordinates || []) as number[][];
    const local: XY[] = coordinates.map((c: number[]) => toLocal(c, latitudeOrigin));
    const cumulative = [0];
    for (let i = 1; i < local.length; i++) cumulative.push(cumulative[i - 1] + distance(local[i - 1], local[i]));
    return { feature, index, coordinates, local, cumulative, breaks: [] as Break[] };
  }).filter(row => row.local.length >= 2 && row.local.every((p: XY) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  // Explicit hydraulic point features (reservoirs, tanks and junctions) are
  // connection targets even when they sit in the middle of a digitized pipe.
  // Project each point onto nearby pipe segments and add a split at that station.
  // nodeAt() then reuses the mapped point ID, creating a true shared EPANET node.
  for (const row of projected) {
    for (const point of existing) {
      for (let segment = 0; segment < row.local.length - 1; segment++) {
        const a = row.local[segment], b = row.local[segment + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const spanSquared = dx * dx + dy * dy;
        if (spanSquared <= 1e-12) continue;
        const t = Math.max(0, Math.min(1, ((point.local.x - a.x) * dx + (point.local.y - a.y) * dy) / spanSquared));
        const projectedPoint = interpolate(a, b, t);
        if (distance(point.local, projectedPoint) > snapToleranceMeters) continue;
        const station = row.cumulative[segment] + distance(a, projectedPoint);
        row.breaks.push({ distance: station, coordinate: fromLocal(projectedPoint, latitudeOrigin) });
      }
    }
  }

  const intersections: XY[] = [];
  for (let i = 0; i < projected.length; i++) {
    for (let j = i + 1; j < projected.length; j++) {
      if (!isConnectedCrossing(projected[i].feature) || !isConnectedCrossing(projected[j].feature)) continue;
      for (let a = 0; a < projected[i].local.length - 1; a++) {
        for (let b = 0; b < projected[j].local.length - 1; b++) {
          const hit = intersection(projected[i].local[a], projected[i].local[a + 1], projected[j].local[b], projected[j].local[b + 1]);
          if (!hit) continue;
          const point = hit.point;
          if (!intersections.some(other => distance(other, point) <= 0.75)) intersections.push(point);
          projected[i].breaks.push({ distance: projected[i].cumulative[a] + distance(projected[i].local[a], point), coordinate: fromLocal(point, latitudeOrigin) });
          projected[j].breaks.push({ distance: projected[j].cumulative[b] + distance(projected[j].local[b], point), coordinate: fromLocal(point, latitudeOrigin) });
        }
      }
    }
  }

  const outputPoints = [...pointFeatures];
  const nodeAt = (coordinate: number[], label: string, preferredReference?: unknown): string => {
    const preferred = String(preferredReference ?? '');
    if (preferred) {
      const referenced = existing.find(row => String(row.feature.id || '') === preferred || String(row.feature.properties?.epanetId || '') === preferred);
      if (referenced) return String(referenced.feature.id || referenced.feature.properties?.epanetId || '');
    }
    const local = toLocal(coordinate, latitudeOrigin);
    const nearest = existing.map(row => ({ row, d: distance(local, row.local) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d <= snapToleranceMeters) return String(nearest.row.feature.id || nearest.row.feature.properties?.epanetId || '');
    const generated = outputPoints.find(feature => {
      if (!feature.properties?.__generatedHydraulicJunction) return false;
      const c = feature.geometry?.coordinates || feature.coordinates || [];
      return distance(local, toLocal(c, latitudeOrigin)) <= 0.75;
    });
    if (generated) return String(generated.id);
    const id = 'auto-junction-' + (outputPoints.filter(feature => feature.properties?.__generatedHydraulicJunction).length + 1);
    outputPoints.push({
      id, type: 'Point', category: 'Junction', name: label,
      geometry: { type: 'Point', coordinates: coordinate },
      coordinates: coordinate,
      properties: { hydraulicNodeType: 'J', demand_lps: 0, __generatedHydraulicJunction: true, topology_generated: true },
    });
    return id;
  };

  const outputLines: HydraulicGisFeature[] = [];
  for (const row of projected) {
    const total = row.cumulative[row.cumulative.length - 1];
    if (!(total > 0)) continue;
    const sorted = [
      { distance: 0, coordinate: row.coordinates[0] },
      ...row.breaks,
      { distance: total, coordinate: row.coordinates[row.coordinates.length - 1] },
    ].sort((a, b) => a.distance - b.distance);
    const unique: Break[] = [];
    for (const item of sorted) {
      if (!unique.length || item.distance - unique[unique.length - 1].distance > 0.75) unique.push(item);
    }
    if (unique[0].distance !== 0) unique.unshift({ distance: 0, coordinate: row.coordinates[0] });
    if (Math.abs(unique[unique.length - 1].distance - total) > 0.75) unique.push({ distance: total, coordinate: row.coordinates[row.coordinates.length - 1] });

    const routeAt = (target: number): number[] => {
      for (let i = 1; i < row.cumulative.length; i++) {
        if (target <= row.cumulative[i] + 1e-7) {
          const span = row.cumulative[i] - row.cumulative[i - 1];
          const t = span > 0 ? Math.max(0, Math.min(1, (target - row.cumulative[i - 1]) / span)) : 0;
          return fromLocal(interpolate(row.local[i - 1], row.local[i], t), latitudeOrigin);
        }
      }
      return row.coordinates[row.coordinates.length - 1];
    };
    for (let i = 1; i < unique.length; i++) {
      const start = unique[i - 1], end = unique[i];
      if (end.distance - start.distance <= 0.75) continue;
      const from = nodeAt(start.coordinate, 'GIS endpoint junction', i === 1 ? row.feature.properties?.from_node_id : undefined);
      const to = nodeAt(end.coordinate, 'GIS intersection junction', i === unique.length - 1 ? row.feature.properties?.to_node_id : undefined);
      if (from === to) continue;
      const route = [start.coordinate];
      for (let vertex = 1; vertex < row.cumulative.length - 1; vertex++) {
        if (row.cumulative[vertex] > start.distance + 0.75 && row.cumulative[vertex] < end.distance - 0.75) route.push(row.coordinates[vertex]);
      }
      route.push(end.coordinate);
      const original = row.feature;
      const baseId = String(original.id || original.properties?.name || 'gis-link-' + (row.index + 1));
      const part = outputLines.filter(line => String(line.properties?.__sourceGisFeatureId) === baseId).length + 1;
      outputLines.push({
        ...original,
        id: unique.length > 2 ? baseId + '-epanet-' + part : original.id,
        type: 'LineString',
        geometry: { type: 'LineString', coordinates: route },
        coordinates: route,
        properties: { ...(original.properties || {}), ...(Number.isFinite(Number(original.properties?.length_m)) && Number(original.properties?.length_m) > 0 ? { length_m: Number(original.properties?.length_m) * (end.distance - start.distance) / total } : {}), from_node_id: from, to_node_id: to, __sourceGisFeatureId: baseId, __topologySegment: part },
      });
    }
  }
  const generatedJunctions = outputPoints.filter(feature => feature.properties?.__generatedHydraulicJunction).length;
  return { points: outputPoints, lines: outputLines, generatedJunctions, splitLinks: outputLines.length };
}
