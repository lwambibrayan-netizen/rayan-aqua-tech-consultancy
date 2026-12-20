/**
 * Lossless, serializable AutoCAD-reference data carried beside OCCT display geometry.
 * OCCT remains the only geometry kernel; this model preserves native CAD semantics
 * that must not be flattened when documents are edited or exchanged.
 */
export type CadPoint2 = Readonly<{ x: number; y: number }>;
export type CadPoint3 = Readonly<{ x: number; y: number; z: number }>;
export type CadNurbsCurve = Readonly<{
  degree: number;
  controlPoints: readonly CadPoint3[];
  knots: readonly number[];
  weights: readonly number[];
  periodic?: boolean;
  closed?: boolean;
  startParameter?: number;
  endParameter?: number;
}>;
export type CadEllipse = Readonly<{
  center: CadPoint3;
  majorAxis: CadPoint3;
  minorToMajorRatio: number;
  startParameter: number;
  endParameter: number;
}>;
export type CadHatchLoop = Readonly<{
  type: 'polyline' | 'edges';
  vertices?: readonly CadPoint2[];
  bulges?: readonly number[];
  edges?: readonly ({ type: 'line'; start: CadPoint2; end: CadPoint2 } | { type: 'arc'; center: CadPoint2; radius: number; startAngle: number; endAngle: number; ccw: boolean } | { type: 'ellipse'; ellipse: CadEllipse } | { type: 'spline'; spline: CadNurbsCurve })[];
  external?: boolean;
}>;
export type CadHatch = Readonly<{
  pattern: string;
  scale: number;
  angle: number;
  solidFill: boolean;
  associative: boolean;
  loops: readonly CadHatchLoop[];
}>;
export type CadBlockDefinition = Readonly<{
  id: string;
  name: string;
  basePoint: CadPoint3;
  entityIds: readonly string[];
  attributeDefinitions: readonly { tag: string; prompt?: string; defaultValue?: string; required?: boolean }[];
  createdAt?: string; updatedAt?: string; revision?: number;
}>;
export type CadBlockInstance = Readonly<{
  id: string;
  definitionId: string;
  insertion: CadPoint3;
  scale: CadPoint3;
  rotation: number;
  attributes: Readonly<Record<string, string>>;
  engineeringObjectId?: string;
}>;
export type CadAssociativeDimension = Readonly<{
  id: string;
  kind: 'linear' | 'aligned' | 'angular' | 'radius' | 'diameter' | 'ordinate';
  references: readonly { entityId: string; subEntity?: string; parameter?: number }[];
  definitionPoints: readonly CadPoint3[];
  textOverride?: string;
  styleId: string;
  precision?: number;
}>;
export type CadExternalReference = Readonly<{
  id: string;
  path: string;
  status: 'resolved' | 'unresolved' | 'out-of-date';
  visible: boolean;
  locked: boolean;
  overlay: boolean;
  insertion: CadPoint3;
  scale: CadPoint3;
  rotation: number;
  lastResolvedRevision?: string;
}>;
export type CadUcs = Readonly<{
  name: string;
  origin: CadPoint3;
  xAxis: CadPoint3;
  yAxis: CadPoint3;
  saved: boolean;
}>;
export type CadLayerState = Readonly<{
  name: string;
  layers: Readonly<Record<string, { visible: boolean; frozen: boolean; locked: boolean; color?: string; lineType?: string; lineWeight?: number; plot?: boolean }>>;
}>;
export type CadLayoutViewport = Readonly<{
  id: string;
  center: CadPoint2;
  paperSize: CadPoint2;
  scale: number;
  viewCenter: CadPoint2;
  viewHeight: number;
  twist: number;
  locked: boolean;
  visible: boolean;
}>;
export type CadLayout = Readonly<{
  id: string;
  name: string;
  paperUnits: 'mm' | 'inch';
  pageSize: string;
  orientation: 'portrait' | 'landscape';
  plotArea: 'display' | 'extents' | 'limits' | 'window' | 'layout';
  plotStyleTable?: string;
  monochrome: boolean;
  lineWeights: boolean;
  viewports: readonly CadLayoutViewport[];
}>;
export type CadRecoverySnapshot = Readonly<{ savedAt: string; revision: number; documentJson: string; checksum: string }>;
export type CadRecoveryRecord = Readonly<{
  savedAt: string;
  revision: number;
  reason: 'autosave' | 'manual' | 'recovery';
  checksum: string;
}>;
export type CadNativeDxfRecord = Readonly<{ handle?: string; type: string; layer: string; pairs: readonly (readonly [string,string])[] }>;
export type CadNativeDxfBlock = Readonly<{ name: string; basePoint: CadPoint2; flags: number; path?: string; records: readonly CadNativeDxfRecord[] }>;
export type CadNativeDxfDocument = Readonly<{ version: 1; entities: readonly CadNativeDxfRecord[]; blocks: readonly CadNativeDxfBlock[] }>;
export type OcctCadParityData = Readonly<{
  version: 1;
  splines: Readonly<Record<string, CadNurbsCurve>>;
  ellipses: Readonly<Record<string, CadEllipse>>;
  hatches: Readonly<Record<string, CadHatch>>;
  blockDefinitions: Readonly<Record<string, CadBlockDefinition>>;
  blockInstances: Readonly<Record<string, CadBlockInstance>>;
  dimensions: Readonly<Record<string, CadAssociativeDimension>>;
  xrefs: Readonly<Record<string, CadExternalReference>>;
  ucs: Readonly<Record<string, CadUcs>>;
  activeUcs: string;
  layerStates: Readonly<Record<string, CadLayerState>>;
  layouts: readonly CadLayout[];
  recovery: readonly CadRecoveryRecord[];
  recoverySnapshots?: readonly CadRecoverySnapshot[];
  nativeDxf?: Readonly<Record<string, CadNativeDxfDocument>>;
}>;
const finite = (values: readonly number[]) => values.every(Number.isFinite);
const point2 = (p: CadPoint2) => finite([p.x, p.y]);
const point3 = (p: CadPoint3) => finite([p.x, p.y, p.z]);
export const EMPTY_OCCT_CAD_PARITY_DATA: OcctCadParityData = Object.freeze({
  version: 1, splines: {}, ellipses: {}, hatches: {}, blockDefinitions: {}, blockInstances: {},
  dimensions: {}, xrefs: {}, ucs: {}, activeUcs: 'WORLD', layerStates: {}, layouts: [], recovery: [], recoverySnapshots: [], nativeDxf: {},
});
export function validateOcctCadParityData(data: OcctCadParityData): void {
  if (!data || data.version !== 1) throw new Error('Unsupported OCCT CAD parity data version.');
  for (const [id, curve] of Object.entries(data.splines)) {
    if (!id || !Number.isInteger(curve.degree) || curve.degree < 1 || curve.controlPoints.length <= curve.degree ||
      curve.knots.length < curve.controlPoints.length + curve.degree + 1 ||
      curve.weights.length !== curve.controlPoints.length || !curve.controlPoints.every(point3) ||
      !finite(curve.knots) || !finite(curve.weights) || curve.weights.some(weight => weight <= 0)) {
      throw new Error('Invalid exact NURBS spline definition: ' + id);
    }
    if (curve.startParameter !== undefined && !Number.isFinite(curve.startParameter)) throw new Error('Invalid spline start parameter: ' + id);
    if (curve.endParameter !== undefined && !Number.isFinite(curve.endParameter)) throw new Error('Invalid spline end parameter: ' + id);
  }
  for (const [id, ellipse] of Object.entries(data.ellipses)) {
    if (!id || !point3(ellipse.center) || !point3(ellipse.majorAxis) ||
      !Number.isFinite(ellipse.minorToMajorRatio) || ellipse.minorToMajorRatio <= 0 || ellipse.minorToMajorRatio > 1 ||
      !finite([ellipse.startParameter, ellipse.endParameter])) throw new Error('Invalid analytic ellipse definition: ' + id);
  }
  for (const [id, hatch] of Object.entries(data.hatches)) {
    if (!id || !hatch.pattern.trim() || !Number.isFinite(hatch.scale) || hatch.scale <= 0 ||
      !Number.isFinite(hatch.angle) || !hatch.loops.length) throw new Error('Invalid hatch definition: ' + id);
    for (const loop of hatch.loops) {
      if (loop.type === 'polyline' && (!loop.vertices || loop.vertices.length < 3 || !loop.vertices.every(point2))) throw new Error('Invalid hatch polyline boundary: ' + id);
      if (loop.type === 'edges' && (!loop.edges?.length || loop.edges.some(edge =>
        edge.type === 'line' ? !point2(edge.start) || !point2(edge.end) :
        edge.type === 'arc' ? !point2(edge.center) || !finite([edge.radius, edge.startAngle, edge.endAngle]) || edge.radius <= 0 :
        edge.type === 'ellipse' ? !point3(edge.ellipse.center) || !point3(edge.ellipse.majorAxis) :
        edge.type === 'spline' ? edge.spline.controlPoints.length <= edge.spline.degree || !edge.spline.controlPoints.every(point3) : true))) throw new Error('Invalid edge-based hatch boundary: ' + id);
    }
  }
  for (const [id, block] of Object.entries(data.blockDefinitions)) {
    if (!id || block.id !== id || !block.name.trim() || !point3(block.basePoint) ||
      new Set(block.entityIds).size !== block.entityIds.length ||
      block.attributeDefinitions.some(attribute => !attribute.tag.trim()) || new Set(block.attributeDefinitions.map(attribute=>attribute.tag.toUpperCase())).size!==block.attributeDefinitions.length) throw new Error('Invalid reusable block definition: ' + id);
  }
  for (const [id, instance] of Object.entries(data.blockInstances)) {
    if (!id || instance.id !== id || !data.blockDefinitions[instance.definitionId] ||
      !point3(instance.insertion) || !point3(instance.scale) || !finite([instance.rotation]) || Object.entries(instance.attributes).some(([tag,value])=>!tag.trim()||typeof value!=='string') ||
      [instance.scale.x, instance.scale.y, instance.scale.z].some(value => value === 0)) throw new Error('Invalid block instance: ' + id);
  }
  for (const [id, dimension] of Object.entries(data.dimensions)) {
    if (!id || dimension.id !== id || !dimension.styleId.trim() || dimension.references.length === 0 ||
      dimension.definitionPoints.length < 2 || !dimension.definitionPoints.every(point3) ||
      dimension.references.some(reference => !reference.entityId.trim() || (reference.parameter !== undefined && !Number.isFinite(reference.parameter)))) throw new Error('Invalid associative dimension: ' + id);
  }
  for (const [id, xref] of Object.entries(data.xrefs)) {
    if (!id || xref.id !== id || !xref.path.trim() || !point3(xref.insertion) || !point3(xref.scale) ||
      !finite([xref.rotation])) throw new Error('Invalid external reference: ' + id);
  }
  for (const [name, state] of Object.entries(data.layerStates)) {
    if (!name || state.name !== name || !state.layers || Object.entries(state.layers).some(([layerName,layer]) => !layerName.trim() || typeof layer.visible!=='boolean' || typeof layer.frozen!=='boolean' || typeof layer.locked!=='boolean' || (layer.color!==undefined && typeof layer.color!=='string') || (layer.plot!==undefined && typeof layer.plot!=='boolean') || (layer.lineWeight!==undefined && (!Number.isFinite(layer.lineWeight)||layer.lineWeight<0)))) throw new Error('Invalid saved layer state: '+name);
  }
  for (const [name, coordinateSystem] of Object.entries(data.ucs)) {
    if (!name || coordinateSystem.name !== name || !point3(coordinateSystem.origin) ||
      !point3(coordinateSystem.xAxis) || !point3(coordinateSystem.yAxis)) throw new Error('Invalid user coordinate system: ' + name);
  }
  for (const [name, coordinateSystem] of Object.entries(data.ucs)) {
    const x=coordinateSystem.xAxis,y=coordinateSystem.yAxis,unitX=Math.hypot(x.x,x.y,x.z),unitY=Math.hypot(y.x,y.y,y.z),dot=x.x*y.x+x.y*y.y+x.z*y.z;
    if (Math.abs(unitX-1)>1e-6 || Math.abs(unitY-1)>1e-6 || Math.abs(dot)>1e-6) throw new Error('UCS axes must be normalized and orthogonal: '+name);
  }
  if (data.activeUcs !== 'WORLD' && !data.ucs[data.activeUcs]) throw new Error('Active UCS does not exist.');
  const layoutIds = new Set<string>();
  for (const layout of data.layouts) {
    if (!layout.id || layoutIds.has(layout.id) || !layout.name.trim()) throw new Error('Invalid or duplicate paper layout.');
    layoutIds.add(layout.id);
    const viewportIds = new Set<string>();
    for (const viewport of layout.viewports) {
      if (!viewport.id || viewportIds.has(viewport.id) || !point2(viewport.center) || !point2(viewport.paperSize) ||
        !point2(viewport.viewCenter) || !finite([viewport.scale, viewport.viewHeight, viewport.twist]) ||
        viewport.scale <= 0 || viewport.viewHeight <= 0) throw new Error('Invalid paper-space viewport: ' + viewport.id);
      viewportIds.add(viewport.id);
    }
  }
  for (const [sourceId, document] of Object.entries(data.nativeDxf ?? {})) {
    if (!sourceId || document.version !== 1 || !Array.isArray(document.entities) || !Array.isArray(document.blocks)) throw new Error('Invalid preserved native DXF document: ' + sourceId);
    const validateRecord = (record: CadNativeDxfRecord) => {
      if (!record.type.trim() || !record.layer.trim() || !Array.isArray(record.pairs) || record.pairs.some(pair => pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string')) throw new Error('Invalid preserved DXF entity record in ' + sourceId);
    };
    document.entities.forEach(validateRecord);
    for (const block of document.blocks) {
      if (!block.name.trim() || !point2(block.basePoint) || !Number.isFinite(block.flags)) throw new Error('Invalid preserved DXF block in ' + sourceId);
      block.records.forEach(validateRecord);
    }
  }
  for (const snapshot of data.recoverySnapshots ?? []) {
    if (!snapshot.savedAt || !Number.isInteger(snapshot.revision) || snapshot.revision < 0 || !snapshot.checksum || !snapshot.documentJson) throw new Error('Invalid CAD recovery snapshot.');
    try { const parsed=JSON.parse(snapshot.documentJson); if(!parsed || !parsed.document || parsed.document.schemaVersion!==1 || !Array.isArray(parsed.document.entities)) throw new Error('invalid'); }
    catch { throw new Error('CAD recovery snapshot contains invalid drawing data.'); }
  }
  for (const record of data.recovery) {
    if (!Number.isFinite(record.revision) || record.revision < 0 || !record.savedAt || !record.checksum) throw new Error('Invalid CAD recovery record.');
  }
}
export function cloneOcctCadParityData(data: OcctCadParityData): OcctCadParityData {
  validateOcctCadParityData(data);
  return JSON.parse(JSON.stringify(data)) as OcctCadParityData;
}
