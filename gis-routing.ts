import * as turf from '@turf/turf';

export type GisPolygonObstacle = Readonly<{ type: 'Polygon'; coordinates: number[][][] }>;

/** Reject a route edge that crosses or touches a mapped obstacle polygon. */
export function gisSegmentIntersectsObstacle(start: readonly number[], end: readonly number[], obstacles: readonly GisPolygonObstacle[]): boolean {
  if (start.length < 2 || end.length < 2 || ![start[0], start[1], end[0], end[1]].every(Number.isFinite)) {
    throw new Error('Route segment coordinates must be finite longitude/latitude pairs.');
  }
  const segment = turf.lineString([[start[0], start[1]], [end[0], end[1]]]);
  return obstacles.some(obstacle => turf.booleanIntersects(segment, {
    type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: obstacle.coordinates },
  } as any));
}
