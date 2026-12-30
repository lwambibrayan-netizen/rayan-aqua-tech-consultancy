import { EMPTY_CAD_DOCUMENT_SERVICES, validateCadDocumentServices, type CadDocumentServices } from './occt-cad-document-services';
import { EMPTY_OCCT_CAD_PARITY_DATA, cloneOcctCadParityData, validateOcctCadParityData, type OcctCadParityData, type CadNativeDxfRecord } from './occt-cad-parity-model';
/**
 * Serializable 2D drawing document and transaction history for AquaCAD.
 *
 * The document stores exact, unit-aware design parameters; OCCT B-rep handles
 * are rebuilt from these records and are deliberately not persisted as WASM
 * object references. This keeps projects portable across sessions and devices.
 */
export type OcctDocumentPoint = Readonly<{ x: number; y: number }>;
export type OcctDocumentEntity = Readonly<{
  id: string;
  type: 'line' | 'circle' | 'rect' | 'polyline';
  points: readonly OcctDocumentPoint[];
  radius?: number;
  bulges?: readonly number[];
  ellipse?: Readonly<{center:OcctDocumentPoint;majorRadius:number;minorRadius:number;rotationRad:number}>;
  hatch?: Readonly<{pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number}>;
  region?: boolean;
  wipeout?: boolean;
  controlPoints?: readonly OcctDocumentPoint[];
  widthMm?: number;
  groupId?: string;
  construction?: boolean;
  nativeRecord?: CadNativeDxfRecord;
  nativeFingerprint?: string;
  blockDefinitionId?: string; blockInstanceId?: string; blockName?: string;
  layer: string;
  closed?: boolean;
  annotation?: Readonly<{kind:'text'|'dimension'|'leader';text:string;height:number;rotation?:number;associativeRefs?:readonly [string,string];associativeIndices?:readonly [number,number];associationOffset?:OcctDocumentPoint;textOverride?:boolean}>;
}>;
export type Occt2DDocument = Readonly<{
  schemaVersion: 1;
  units: 'm';
  entities: readonly OcctDocumentEntity[];
}>;
export type Occt2DDocumentStore = Readonly<{
  document: Occt2DDocument;
  undoStack: readonly (readonly OcctDocumentEntity[])[];
  redoStack: readonly (readonly OcctDocumentEntity[])[];
  blocks?: Readonly<Record<string, readonly OcctDocumentEntity[]>>;
  services?: CadDocumentServices;
  parity?: OcctCadParityData;
  settings?: Readonly<Record<string,string|number|boolean>>;
}>;

function copyEntities(entities: readonly OcctDocumentEntity[]): OcctDocumentEntity[] {
  return entities.map(entity => ({
    ...entity,
    points: entity.points.map(point => ({ x: point.x, y: point.y })),
    ...(entity.controlPoints?{controlPoints:entity.controlPoints.map(point=>({x:point.x,y:point.y}))}:{}),
    ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
    ...(entity.ellipse ? { ellipse: { ...entity.ellipse, center: { ...entity.ellipse.center } } } : {}),
    ...(entity.hatch ? { hatch: { ...entity.hatch } } : {}),
    ...(entity.nativeRecord ? { nativeRecord: { ...entity.nativeRecord, pairs: entity.nativeRecord.pairs.map(pair=>[pair[0],pair[1]] as const) } } : {}),
  }));
}

/** Validate serializable geometry before it enters the drawing document. */
export function validateOcct2DEntities(entities: readonly OcctDocumentEntity[]): void {
  const ids = new Set<string>();
  for (const entity of entities) {
    if (!entity.id.trim()) throw new Error('Every drawing entity must have a stable ID.');
    if (ids.has(entity.id)) throw new Error('Duplicate drawing entity ID: ' + entity.id);
    ids.add(entity.id);
    if (!entity.layer.trim()) throw new Error('Every drawing entity must belong to a layer.');
    if (!Array.isArray(entity.points) || entity.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('Drawing entity coordinates must be finite.');
    }
    if (entity.type === 'line' && entity.points.length !== 2) throw new Error('A line requires exactly two endpoints.');
    if (entity.type === 'line' && Math.hypot(entity.points[1].x - entity.points[0].x, entity.points[1].y - entity.points[0].y) <= 1e-12) {
      throw new Error('A line cannot have zero length.');
    }
    if (entity.type === 'circle') {
      if (entity.points.length !== 1) throw new Error('A circle requires one centre point.');
      if (!Number.isFinite(entity.radius) || (entity.radius ?? 0) <= 0) throw new Error('A circle radius must be greater than zero.');
    }
    if (entity.type === 'rect') {
      if (entity.points.length !== 2) throw new Error('A rectangle requires two opposite corners.');
      if (Math.abs(entity.points[1].x - entity.points[0].x) <= 1e-12 || Math.abs(entity.points[1].y - entity.points[0].y) <= 1e-12) {
        throw new Error('A rectangle must have non-zero width and height.');
      }
    }
    if (entity.type === 'polyline' && entity.points.length < 2) throw new Error('A polyline requires at least two vertices.');
    if (entity.annotation && (!entity.annotation.text.trim() || !Number.isFinite(entity.annotation.height) || entity.annotation.height <= 0 || (entity.annotation.rotation !== undefined && !Number.isFinite(entity.annotation.rotation)))) throw new Error('Annotation text, height and rotation must be valid.');
    if (entity.bulges?.some(value => !Number.isFinite(value))) throw new Error('Polyline bulge values must be finite.');
    if (entity.type === 'polyline' && entity.bulges && entity.bulges.length !== (entity.closed ? entity.points.length : entity.points.length - 1)) throw new Error('Polyline bulges must contain one value per segment.');
    if (entity.hatch && (!['ANSI31','ANSI32','ANSI33','SOLID'].includes(entity.hatch.pattern) || !Number.isFinite(entity.hatch.scale) || entity.hatch.scale<=0 || !Number.isFinite(entity.hatch.angle))) throw new Error('Hatch pattern, scale and angle must be valid.');
    if (entity.nativeRecord && (!entity.nativeRecord.type.trim() || !entity.nativeRecord.layer.trim() || !Array.isArray(entity.nativeRecord.pairs) || entity.nativeRecord.pairs.some(pair=>pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string'))) throw new Error('Preserved native DXF record is invalid.');
    if (entity.nativeFingerprint!==undefined && typeof entity.nativeFingerprint!=='string') throw new Error('Native DXF fingerprint must be text.');
    if (entity.ellipse && (![entity.ellipse.center.x,entity.ellipse.center.y,entity.ellipse.majorRadius,entity.ellipse.minorRadius,entity.ellipse.rotationRad].every(Number.isFinite) || entity.ellipse.majorRadius<=0 || entity.ellipse.minorRadius<=0 || entity.ellipse.minorRadius>entity.ellipse.majorRadius)) throw new Error('Ellipse metadata must contain a finite centre, positive ordered radii and finite rotation.');
  }
}

export function createOcct2DDocument(entities: readonly OcctDocumentEntity[] = []): Occt2DDocument {
  validateOcct2DEntities(entities);
  return { schemaVersion: 1, units: 'm', entities: copyEntities(entities) };
}

export function createOcct2DDocumentStore(entities: readonly OcctDocumentEntity[] = []): Occt2DDocumentStore {
  const document = createOcct2DDocument(entities);
  return { document, undoStack: [], redoStack: [], blocks: {}, services: EMPTY_CAD_DOCUMENT_SERVICES, parity: EMPTY_OCCT_CAD_PARITY_DATA };
}

/** Commit one atomic edit. A single command is one undo step. */
export function commitOcct2DEntities(
  store: Occt2DDocumentStore,
  entities: readonly OcctDocumentEntity[],
): Occt2DDocumentStore {
  validateOcct2DEntities(entities);
  const previous = copyEntities(store.document.entities);
  return {
    document: { schemaVersion: 1, units: 'm', entities: copyEntities(entities) },
    undoStack: [...store.undoStack, previous],
    redoStack: [],
    blocks: store.blocks ? Object.fromEntries(Object.entries(store.blocks).map(([name, entities]) => [name, copyEntities(entities)])) : {},
    services: store.services ?? EMPTY_CAD_DOCUMENT_SERVICES,
    parity: cloneOcctCadParityData(store.parity ?? EMPTY_OCCT_CAD_PARITY_DATA),
  };
}

export function undoOcct2DDocument(store: Occt2DDocumentStore): Occt2DDocumentStore {
  if (!store.undoStack.length) return store;
  const previous = store.undoStack[store.undoStack.length - 1];
  return {
    document: { schemaVersion: 1, units: 'm', entities: copyEntities(previous) },
    undoStack: store.undoStack.slice(0, -1),
    redoStack: [...store.redoStack, copyEntities(store.document.entities)],
    ...(store.blocks ? { blocks: Object.fromEntries(Object.entries(store.blocks).map(([name, entities]) => [name, copyEntities(entities)])) } : {}),
    services: store.services ?? EMPTY_CAD_DOCUMENT_SERVICES,
    parity: cloneOcctCadParityData(store.parity ?? EMPTY_OCCT_CAD_PARITY_DATA),
  };
}

export function redoOcct2DDocument(store: Occt2DDocumentStore): Occt2DDocumentStore {
  if (!store.redoStack.length) return store;
  const next = store.redoStack[store.redoStack.length - 1];
  return {
    document: { schemaVersion: 1, units: 'm', entities: copyEntities(next) },
    undoStack: [...store.undoStack, copyEntities(store.document.entities)],
    redoStack: store.redoStack.slice(0, -1),
    ...(store.blocks ? { blocks: Object.fromEntries(Object.entries(store.blocks).map(([name, entities]) => [name, copyEntities(entities)])) } : {}),
    services: store.services ?? EMPTY_CAD_DOCUMENT_SERVICES,
    parity: cloneOcctCadParityData(store.parity ?? EMPTY_OCCT_CAD_PARITY_DATA),
  };
}

/** Restore a persisted document and its undo/redo history after validating every snapshot. */
export function restoreOcct2DDocumentStore(value: unknown, fallbackEntities: readonly OcctDocumentEntity[] = []): Occt2DDocumentStore {
  if (!value || typeof value !== 'object') return createOcct2DDocumentStore(fallbackEntities);
  const candidate = value as Partial<Occt2DDocumentStore>;
  if (!candidate.document || candidate.document.schemaVersion !== 1 || candidate.document.units !== 'm' || !Array.isArray(candidate.document.entities)) {
    throw new Error('Saved OCCT drawing document has an unsupported schema or missing entity list.');
  }
  const undoStack = candidate.undoStack ?? [];
  const redoStack = candidate.redoStack ?? [];
  if (!Array.isArray(undoStack) || !Array.isArray(redoStack)) throw new Error('Saved OCCT drawing history is invalid.');
  validateOcct2DEntities(candidate.document.entities);
  undoStack.forEach(snapshot => validateOcct2DEntities(snapshot));
  redoStack.forEach(snapshot => validateOcct2DEntities(snapshot));
  const services = candidate.services ?? EMPTY_CAD_DOCUMENT_SERVICES;
  validateCadDocumentServices(services);
  const parity = candidate.parity ?? EMPTY_OCCT_CAD_PARITY_DATA;
  validateOcctCadParityData(parity);
  const blocks = candidate.blocks ?? {};
  if (!blocks || typeof blocks !== 'object' || Array.isArray(blocks)) throw new Error('Saved OCCT block definitions are invalid.');
  for (const [name, entities] of Object.entries(blocks)) {
    if (!name.trim() || !Array.isArray(entities)) throw new Error('Saved OCCT block definition is invalid: ' + name);
    validateOcct2DEntities(entities);
  }
  return {
    document: createOcct2DDocument(candidate.document.entities),
    undoStack: undoStack.map(snapshot => copyEntities(snapshot)),
    redoStack: redoStack.map(snapshot => copyEntities(snapshot)),
    blocks: Object.fromEntries(Object.entries(blocks).map(([name, entities]) => [name, copyEntities(entities)])),
    services,
    parity: cloneOcctCadParityData(parity),
  };
}
