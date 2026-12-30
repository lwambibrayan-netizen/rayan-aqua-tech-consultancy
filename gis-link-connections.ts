export type HydraulicDrawingFeature = {
  id: string;
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[] | number[][] | number[][][];
  properties?: Record<string, unknown>;
};

/** Assigning a GIS node to a link also moves that endpoint onto the node geometry. */
export function connectLineEndpoint<T extends HydraulicDrawingFeature>(
  features: T[],
  linkId: string,
  nodeReference: string,
  endpoint: 'from' | 'to',
): T[] {
  const link = features.find(feature => feature.id === linkId && feature.type === 'LineString');
  if (!link) return features;
  const node = nodeReference
    ? features.find(feature => feature.type === 'Point'
      && (feature.id === nodeReference || String(feature.properties?.epanetId || '') === nodeReference))
    : undefined;
  if (nodeReference && !node) return features;

  const coordinates = (link.coordinates as number[][]).map(coordinate => [...coordinate]);
  if (node) {
    const nodeCoordinate = node.coordinates as number[];
    if (nodeCoordinate.length < 2
      || !Number.isFinite(Number(nodeCoordinate[0]))
      || !Number.isFinite(Number(nodeCoordinate[1]))) return features;
    coordinates[endpoint === 'from' ? 0 : coordinates.length - 1] = [...nodeCoordinate];
  }

  return features.map(feature => feature.id !== linkId ? feature : {
    ...feature,
    coordinates,
    properties: {
      ...feature.properties,
      [endpoint === 'from' ? 'from_node_id' : 'to_node_id']: node ? nodeReference : '',
    },
  }) as T[];
}
