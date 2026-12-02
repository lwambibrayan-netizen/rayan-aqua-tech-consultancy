import { createKJDrawSDK, type KJDocument, type KJDrawSDK, type KJPluginScope } from '@kanjieteam/kjdraw';
import { activateAquaCadNativeExtensions } from './kjdraw-native-extensions';
import type { WaterCadDocument, WaterCadComponent } from './water-cad';

export type AquaCad2DShape = {
  id: string;
  type: 'line' | 'polyline' | 'rect' | 'circle';
  points: Array<{ x: number; y: number }>;
  radius?: number;
  bulges?: number[];
  ellipse?: { center: { x: number; y: number }; majorRadius: number; minorRadius: number; rotationRad: number };
  layer: string;
  color?: string;
  lineType?: string;
  lineWeightMm?: number;
  closed?: boolean;
};

export type KJDrawProjectDocument = {
  sdk: KJDrawSDK;
  document: KJDocument;
  warnings: string[];
  nativeExtensionScope: KJPluginScope;
};

const point3 = (point: { x: number; y: number }): [number, number, number] => [point.x, point.y, 0];

/**
 * Creates an isolated KJDraw document for one AquaCAD project.
 * The project ID is part of the native document ID to prevent accidental
 * cross-project document reuse in a shared browser session.
 */
export function createKJDrawProjectDocument(
  projectId: string,
  units: 'millimeter' | 'meter' | 'inch' | 'foot' = 'millimeter',
): KJDrawProjectDocument {
  if (!projectId.trim()) throw new Error('AquaCAD project ID is required.');
  const sdk = createKJDrawSDK();
  const document = sdk.createDocument({
    documentId: `aquacad-${projectId.replace(/[^a-zA-Z0-9_-]/g, '-')}-2d`,
    title: 'AquaCAD 2D Drawing',
    units,
    measurement: 'metric',
    metadata: { aquaCadProjectId: projectId, application: 'RayanAqua AquaCAD' },
  });
  const nativeExtensionScope = activateAquaCadNativeExtensions(sdk);
  return { sdk, document, warnings: [], nativeExtensionScope };
}


/** Reopens the saved native KJD document only in the matching AquaCAD project. */
export function openKJDrawProjectDocument(projectId: string, serialized: string): KJDrawProjectDocument {
  if (!projectId.trim()) throw new Error('AquaCAD project ID is required.');
  if (!serialized.trim()) throw new Error('Saved KJDraw document content is empty.');
  const sdk = createKJDrawSDK();
  const document = sdk.openDocument(serialized);
  const owner = document.metadata.custom?.aquaCadProjectId;
  if (owner !== projectId) {
    sdk.closeDocument(document.id);
    throw new Error('This KJDraw drawing belongs to a different AquaCAD project. Cross-project drawing reuse is blocked.');
  }
  const nativeExtensionScope = activateAquaCadNativeExtensions(sdk);
  return { sdk, document, warnings: [], nativeExtensionScope };
}

async function resolveLayerId(
  sdk: KJDrawSDK,
  document: KJDocument,
  name: string,
  cache: Map<string, string>,
): Promise<string | undefined> {
  const normalized = name.trim() || '0';
  if (normalized === '0') return undefined;
  const cached = cache.get(normalized);
  if (cached) return cached;
  const existing = document.listObjects({ type: 'LAYER' }).find(record => record.name === normalized);
  let layerId = existing?.id;
  if (!layerId) {
    const created = await sdk.executeCommand<{ id: string }>(
      'LAYERNEW',
      { name: normalized, color: 7 },
      { document },
    );
    layerId = created?.id;
  }
  if (!layerId) return undefined;

  // Water-network entities must remain pickable in the host CAD editor.
  // KJDraw correctly excludes locked, hidden and frozen layers from click
  // selection, so normalize imported/previously-existing engineering layers
  // before attaching or updating their entities.
  await sdk.executeCommand(
    'LAYERUPDATE',
    { id: layerId, patch: { locked: false, frozen: false, visible: true } },
    { document },
  );
  cache.set(normalized, layerId);
  return layerId;
}

/** Import AquaCAD's supported legacy 2D primitives as native KJDraw entities. */
export async function importAquaCadShapes(
  target: KJDrawProjectDocument,
  shapes: readonly AquaCad2DShape[],
): Promise<void> {
  const layerIds = new Map<string, string>();
  for (const shape of shapes) {
    const layerId = await resolveLayerId(target.sdk, target.document, shape.layer || '0', layerIds);
    let type: string;
    let payload: Record<string, unknown> = {};
    if (shape.type === 'line') {
      if (shape.points.length < 2) {
        target.warnings.push(`Skipped line ${shape.id}: two points are required.`);
        continue;
      }
      type = 'LINE';
      Object.assign(payload, { start: point3(shape.points[0]), end: point3(shape.points[1]) });
    } else if (shape.type === 'circle') {
      if (!shape.points[0] || !(Number(shape.radius) > 0)) {
        target.warnings.push(`Skipped circle ${shape.id}: a centre and positive radius are required.`);
        continue;
      }
      type = 'CIRCLE';
      Object.assign(payload, { center: point3(shape.points[0]), radius: shape.radius });
    } else if (shape.ellipse) {
      const ellipse = shape.ellipse;
      type = 'ELLIPSE';
      payload = {
        center: point3(ellipse.center),
        majorAxis: [ellipse.majorRadius * Math.cos(ellipse.rotationRad), ellipse.majorRadius * Math.sin(ellipse.rotationRad), 0],
        ratio: ellipse.majorRadius > 0 ? ellipse.minorRadius / ellipse.majorRadius : 1,
        startParameter: 0,
        endParameter: Math.PI * 2,
      };
    } else {
      const points = shape.type === 'rect' && shape.points.length >= 2
        ? [
            shape.points[0],
            { x: shape.points[1].x, y: shape.points[0].y },
            shape.points[1],
            { x: shape.points[0].x, y: shape.points[1].y },
          ]
        : shape.points;
      if (points.length < 2 || (shape.type === 'rect' && points.length < 4)) {
        target.warnings.push(`Skipped ${shape.type} ${shape.id}: insufficient vertices.`);
        continue;
      }
      type = 'LWPOLYLINE';
      payload = {
        vertices: points.map((point, index) => ({
          point: point3(point),
          bulge: shape.bulges?.[index] ?? 0,
        })),
        closed: shape.type === 'rect' || !!shape.closed,
      };
    }
    if (layerId) payload.layerId = layerId;
    if (shape.color && /^#[0-9a-f]{6}$/i.test(shape.color)) {
      payload.color = 256;
      payload.trueColor = Number.parseInt(shape.color.slice(1), 16);
    }
    if (shape.lineType) {
      const name = shape.lineType.toUpperCase();
      if (name === 'BYLAYER' || name === 'BYBLOCK') {
        payload.linetypeName = name;
      } else {
        const patterns: Record<string, number[]> = { CONTINUOUS: [], DASHED: [4, -2], CENTER: [8, -1, 1, -1], HIDDEN: [2, -1], PHANTOM: [8, -1, 1, -1, 1, -1] };
        let record = target.document.getTable('linetypes')?.records.find(item => item.name === name);
        if (!record) {
          await target.sdk.executeCommand('LINETYPE', { name, pattern: patterns[name] || [4, -2] }, { document: target.document });
          record = target.document.getTable('linetypes')?.records.find(item => item.name === name);
        }
        if (record) { payload.linetypeId = record.id; payload.linetypeName = record.name; }
      }
    }
    if (Number.isFinite(shape.lineWeightMm) && Number(shape.lineWeightMm) >= 0) payload.lineweight = Math.round(Number(shape.lineWeightMm) * 100);
    await target.sdk.executeCommand('CREATE', {
      type,
      payload,
      options: { id: shape.id },
    }, { document: target.document });
  }
}

/** Project native KJDraw 2D primitives back to AquaCAD's compatibility model. */
export function exportAquaCadShapes(document: KJDocument): AquaCad2DShape[] {
  const shapes: AquaCad2DShape[] = [];
  const aciHex: Record<number, string> = { 1: '#e53935', 2: '#fdd835', 3: '#43a047', 4: '#00acc1', 5: '#1e88e5', 6: '#d81b60', 7: '#ffffff' };
  for (const entity of document.listEntities()) {
    const payload = entity.payload as Record<string, unknown>;
    const layer = document.getObject(String(payload.layerId ?? ''))?.name ?? '0';
    const id = entity.id;
    const trueColor = payload.trueColor === null || payload.trueColor === undefined ? Number.NaN : Number(payload.trueColor);
    const colorIndex = Number(payload.color);
    const color = Number.isInteger(trueColor) && trueColor >= 0 && trueColor <= 0xffffff
      ? '#' + trueColor.toString(16).padStart(6, '0')
      : aciHex[colorIndex];
    const linetype = String(payload.linetypeName ?? document.getObject(String(payload.linetypeId ?? ''))?.name ?? '');
    const lineWeight = payload.lineweight === null || payload.lineweight === undefined ? Number.NaN : Number(payload.lineweight);
    const style = {
      ...(color ? { color } : {}),
      ...(linetype && linetype !== 'BYLAYER' && linetype !== 'BYBLOCK' ? { lineType: linetype } : {}),
      ...(Number.isFinite(lineWeight) && lineWeight >= 0 ? { lineWeightMm: lineWeight / 100 } : {}),
    };
    if (entity.type === 'LINE') {
      const start = payload.start as number[] | undefined;
      const end = payload.end as number[] | undefined;
      if (start && end) shapes.push({
        id, type: 'line',
        points: [{ x: start[0], y: start[1] }, { x: end[0], y: end[1] }],
        layer,
        ...style,
      });
    } else if (entity.type === 'CIRCLE') {
      const center = payload.center as number[] | undefined;
      const radius = Number(payload.radius);
      if (center && Number.isFinite(radius) && radius > 0) shapes.push({
        id, type: 'circle', points: [{ x: center[0], y: center[1] }], radius, layer,
        ...style,
      });
    } else if (entity.type === 'LWPOLYLINE') {
      const vertices = payload.vertices as Array<{ point?: number[]; bulge?: number } | number[]> | undefined;
      const points = (vertices ?? []).map(vertex => {
        const point = Array.isArray(vertex) ? vertex : vertex.point ?? [];
        return { x: Number(point[0]), y: Number(point[1]) };
      });
      if (points.length >= 2) {
        const closed = payload.closed === true;
        const isRectangle = closed && points.length === 4 &&
          points[0].y === points[1].y && points[1].x === points[2].x &&
          points[2].y === points[3].y && points[3].x === points[0].x;
        shapes.push({
          id,
          type: isRectangle ? 'rect' : 'polyline',
          points: isRectangle ? [points[0], points[2]] : points,
          bulges: (vertices ?? []).map(vertex => Array.isArray(vertex) ? 0 : Number(vertex.bulge ?? 0)),
          closed,
          layer,
          ...style,
        });
      }
    } else if (entity.type === 'ELLIPSE') {
      const center = payload.center as number[] | undefined;
      const majorAxis = payload.majorAxis as number[] | undefined;
      const ratio = Number(payload.ratio);
      if (center && majorAxis && Number.isFinite(ratio) && ratio > 0) {
        const majorRadius = Math.hypot(majorAxis[0], majorAxis[1]);
        if (!(majorRadius > 0)) continue;
        const minorRadius = majorRadius * ratio;
        const rotationRad = Math.atan2(majorAxis[1], majorAxis[0]);
        const cos = Math.cos(rotationRad);
        const sin = Math.sin(rotationRad);
        // Keep compatibility geometry valid while retaining exact ellipse parameters
        // so native KJDraw re-import does not lose the original ellipse definition.
        const points = Array.from({ length: 65 }, (_, index) => {
          const angle = (index / 64) * Math.PI * 2;
          const x = majorRadius * Math.cos(angle);
          const y = minorRadius * Math.sin(angle);
          return {
            x: center[0] + x * cos - y * sin,
            y: center[1] + x * sin + y * cos,
          };
        });
        shapes.push({
          id,
          type: 'polyline', points, closed: true, layer,
          ...style,
          ellipse: {
            center: { x: center[0], y: center[1] },
            majorRadius,
            minorRadius,
            rotationRad,
          },
        });
      }
    }
  }
  return shapes;
}

function waterLayerName(kind: WaterCadComponent['kind']): string {
  if (kind === 'pipe') return 'WATER_PIPE';
  if (kind === 'valve') return 'WATER_VALVE';
  if (kind === 'chamber') return 'WATER_CHAMBER';
  if (['tank', 'reservoir', 'source', 'hydrant'].includes(kind)) return 'WATER_STRUCTURE';
  if (['junction'].includes(kind)) return 'WATER_NETWORK';
  return 'WATER_FITTING';
}

/** Project water-network geometry into the native 2D drawing coordinate system. */
export function waterCadToAquaCadShapes(
  document: WaterCadDocument,
  metresPerDrawingUnit = 1,
): AquaCad2DShape[] {
  const scale = 1 / (Number.isFinite(metresPerDrawingUnit) && metresPerDrawingUnit > 0 ? metresPerDrawingUnit : 1);
  const shapes: AquaCad2DShape[] = [];
  for (const component of document.components) {
    const origin = component.geometry[0];
    if (!origin) continue;
    const id = 'water-' + component.id;
    const layer = waterLayerName(component.kind);
    const color = component.kind === 'pipe' ? '#087e83' : component.kind === 'valve' ? '#d04d3f' : component.kind === 'pump' ? '#d97706' : '#397c9b';
    if (component.kind === 'pipe' && component.geometry.length > 1) {
      shapes.push({
        id, type: 'polyline',
        points: component.geometry.map(point => ({ x: point.x * scale, y: point.y * scale })),
        layer, color, lineWeightMm: 0.35, closed: false,
      });
      continue;
    }
    if (component.kind === 'chamber') {
      const halfLength = Math.max(0.1, Number(component.properties.chamberLengthM ?? 1.2) / 2) * scale;
      const halfWidth = Math.max(0.1, Number(component.properties.chamberWidthM ?? 1) / 2) * scale;
      shapes.push({
        id, type: 'rect',
        points: [
          { x: (origin.x * scale) - halfLength, y: (origin.y * scale) - halfWidth },
          { x: (origin.x * scale) + halfLength, y: (origin.y * scale) + halfWidth },
        ],
        layer, color, lineWeightMm: 0.35, closed: true,
      });
      continue;
    }
    const radiusM = component.kind === 'tank' || component.kind === 'reservoir'
      ? Math.max(0.25, Number(component.properties.tankDiameterM ?? 7) / 2)
      : component.kind === 'pump' ? 0.3
      : Math.max(0.15, Number(component.properties.nominalDiameterMm ?? 100) / 2000);
    shapes.push({
      id, type: 'circle',
      points: [{ x: origin.x * scale, y: origin.y * scale }],
      radius: radiusM * scale,
      layer, color, lineWeightMm: 0.35,
    });
  }
  return shapes;
}

/** Keep the native KJDraw project document aligned with the separate hydraulic component model. */
export async function syncWaterCadShapes(
  target: KJDrawProjectDocument,
  shapes: readonly AquaCad2DShape[],
): Promise<void> {
  const expectedIds = new Set(shapes.map(shape => shape.id));
  const existingEntities = target.document.listEntities();
  const existingWaterEntities = existingEntities.filter(entity => entity.id.startsWith('water-'));
  const obsoleteIds = existingWaterEntities.filter(entity => !expectedIds.has(entity.id)).map(entity => entity.id);
  if (obsoleteIds.length) {
    await target.sdk.executeCommand('ERASE', { ids: obsoleteIds }, { document: target.document });
  }
  const currentById = new Map(target.document.listEntities().map(entity => [entity.id, entity]));
  const missing: AquaCad2DShape[] = [];
  for (const shape of shapes) {
    const entity = currentById.get(shape.id);
    if (!entity) { missing.push(shape); continue; }
    const layerId = await resolveLayerId(target.sdk, target.document, shape.layer || '0', new Map());
    const currentPayload = entity.payload as Record<string, unknown>;
    const payload: Record<string, unknown> = { ...currentPayload };
    if (shape.type === 'circle') {
      if (!shape.points[0] || !(Number(shape.radius) > 0)) continue;
      Object.assign(payload, { center: point3(shape.points[0]), radius: shape.radius });
    } else if (shape.type === 'line') {
      if (shape.points.length < 2) continue;
      Object.assign(payload, { start: point3(shape.points[0]), end: point3(shape.points[1]) });
    } else {
      const points = shape.type === 'rect' && shape.points.length >= 2
        ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }]
        : shape.points;
      if (points.length < 2) continue;
      Object.assign(payload, { vertices: points.map(point => ({ point: point3(point), bulge: 0 })), closed: shape.type === 'rect' || !!shape.closed });
    }
    if (layerId) payload.layerId = layerId;
    const changed = Object.entries(payload).some(([key, value]) => JSON.stringify(currentPayload[key]) !== JSON.stringify(value));
    if (changed) {
      await target.sdk.executeCommand('PROPERTIES', { ids: [shape.id], patch: { payload } }, { document: target.document });
    }
  }
  if (missing.length) await importAquaCadShapes(target, missing);
}
