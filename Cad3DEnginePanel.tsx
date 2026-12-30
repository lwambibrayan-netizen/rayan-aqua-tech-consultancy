import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createHistory, pushHistory, undoHistory, redoHistory, objectSnapCandidates, circularArcSnapCandidates, ellipticalCurveSnapCandidates, constrainPointToAngle, DEFAULT_SNAP_PRIORITY } from './cad-geometry';
import { snapToIsometricGrid, constrainToIsoplaneAxis, isoplaneTextRotationDeg, nextIsoPlane, type IsoPlane } from './cad-isometric';
import { moveEntities, copyEntities, rotateEntities, mirrorEntities, stretchEntities, rectangularArray, trimLine, extendLine, offsetLine, offsetPolyline, selectEntitiesInWindow, chamferPolylineCorner, filletPolylineCorner, editEntityGrip, scaleEntities, validateCadEntities, trimPolylineSegment, extendPolylineSegment } from './cad-editing';
import { Download, FileUp, Layers3, Save, Crosshair, Maximize2, Minimize2, ChevronDown } from 'lucide-react';
import { api } from './client';
import Occt2DDraftingViewport from './Occt2DDraftingViewport';
import { createOcct2DDocumentStore, type Occt2DDocumentStore } from './occt-2d-document';
import { EMPTY_CAD_DOCUMENT_SERVICES } from './occt-cad-document-services';
import { EMPTY_OCCT_CAD_PARITY_DATA } from './occt-cad-parity-model';
import { connectPipeEndpoints, createWaterComponent, component3dLength, componentPlanLength, restoreWaterCadComponentsFromDxf, waterComponentToDxfShape, type WaterCadComponent, type WaterCadDocument, type WaterComponentKind } from './water-cad';
import { createDraftingDocument, makeAlignedDimension, makeLinearDimension, measureDimension, formatDimension, sheetDimensionsMm, validateDraftingDocument, findAssociativeAnchor, findAssociativeCircle, resolveAssociativeDimension, resolveAssociativeRadialDimension, resolveAssociativeAngularDimension, measureAngularDimension, type DraftingDocument, type DraftAnnotation, type DraftLayer } from './cad-drafting';
import { exportDraftingDxf, importDraftingDxf, type DxfShape } from './cad-dxf';
import { DIMENSION_STYLES, formatStyledDimension, validateDimensionStyle, appendDrawingRevision, type DimensionStyle } from './cad-dimension-standards';
import { synchronizeLayerTemplate, validateLayerStandard, validatePlotConfiguration, type LayerStandard } from './cad-layer-standards';
import { auditEngineeringDrawing, type EngineeringDrawingAudit } from './cad-engineering-verification';
import { ENGINEERING_BLOCK_LIBRARY, getEngineeringBlock, instantiateEngineeringBlock, instantiateEngineeringPorts, type BlockInsert } from './cad-object-library';
import { fitViewportScale, pointInsideViewport, validatePaperLayout, type PaperLayout } from './cad-paper-space';
import { suggestPlotScale } from './cad-scale-assistant';
import { applyDrawingSheetTemplate, DRAWING_SHEET_TEMPLATES, type SheetTemplateId } from './cad-sheet-templates';
import { applyDraftingStandardPreset } from './cad-standard-presets';
import { fitCadViewport, type CadViewportShape } from './cad-viewport';
import { calculateAngularDimension, calculateRadiusDimension, calculateDiameterDimension, calculateOrdinateDimension, calculateBaselineDimensions, calculateChainDimensions } from './cad-dimension-geometry';
import { circleFromCenterRadius, circleFromCenterDiameter, circleFromDiameter, circleFromThreePoints, ellipseFromBounds, ellipseFromAxisEndpoints, arcFromThreePoints, arcFromCenterStartAngle } from './cad-primitives';
import { buildBendCentreline, buildPipeLongitudinalProfile, buildPreliminaryBoq, buildReducerCentreline, buildTeeCentreline, connectWaterPorts, exportWaterNetworkToEpanet, getWaterPorts, validateWaterNetworkTopology } from './water-network-engineering';
import { applyTerrainToPipe, buildTerrainAwarePipeProfile, buildTerrainIssues, sampleGroundProfile, sampleTerrainElevation, samplePipeCentrelineElevation, type TerrainGrid } from './water-terrain-engineering';
import { epanetSimulationToHydraulicSeries, importEpanetInp, mergeEpanetRoundTrip, type HydraulicResults } from './water-epanet-bridge';
import { buildHydraulicOverlay, type HydraulicOverlay, type HydraulicOverlayMetric } from './water-hydraulic-overlays';
import { checkWaterPipeClashes, type WaterClashResult } from './water-clash-engineering';
import { runEpanetHydraulicSimulation } from './water-epanet-runner';
import { exportWaterPidSvg } from './water-pid';
import { exportWaterIsometricSvg, exportWaterProfilesCsv } from './water-network-outputs';
import { applyPipeCatalogueEntry, catalogueEntryFromPipe, savePipeCatalogueEntry } from './water-pipe-catalogue';
import { applyWaterComponentCatalogueEntry, componentCatalogueEntryFromComponent, saveWaterComponentCatalogueEntry } from './water-component-catalogue';
import OcctKernelWorkbench, { type SavedOcctModels } from './OcctKernelWorkbench';
import WaterEngineeringDesignPanel from './WaterEngineeringDesignPanel';
import { ALL_CAD_TOOL_REGISTRY, findCadTool, searchCadTools, type CadToolAction } from './cad-tool-registry';
import { parseCadPointInput } from './cad-command-input';
import { AQUACAD_COMMANDS } from './occt-cad-command-system';
import { isOcct2DCommandAction, resolveOcctCadCommand } from './cad-occt-action-routing';
import { resolveOcct3DCommand } from './occt-3d-command-routing';
import { importIgesWireframe, exportIgesWireframe } from './cad-iges';
import { importSvgWireframe } from './cad-svg';
import { createBlockDefinition, updateBlockDefinitionFromInstance, instantiateBlock, saveLayerState, restoreLayerState, translateLayerEntities, deleteLayerWithMigration, walkLayer, createCadTable, updateCadTableCell, identifyCadPoint, blendPolylineVertex, generateSpoolTakeoff, createOrthogonalRoute, clipLineOutsideBoundary, type CadBlockDefinition, type CadBlockInstance, type CadLayerState, type CadTable } from './cad-advanced-operations';
import { collectGisCoordinatePairs, inferWgs84UtmEpsg, toCadLocalPoint, type CadGisReference } from './cad-gis-reference';
import { listLocalGisDrafts } from './gis-local-store';

type Point2D = { x: number; y: number };

type Shape = {
  id: string;
  type: 'line' | 'polyline' | 'rect' | 'circle';
  points: Point2D[];
  radius?: number;
  bulges?: number[];
  ellipse?: { center: Point2D; majorRadius: number; minorRadius: number; rotationRad: number };
  layer: string;
  color?: string;
  lineType?: string;
  lineWeightMm?: number;
  fill?: string;
  fillOpacity?: number;
  closed?: boolean;
  blockDefinitionId?: string;
  blockInstanceId?: string;
  blockName?: string;
  sourceEntityId?: string;
  annotation?: {kind:'text'|'dimension'|'leader';text:string;height:number;rotation?:number};
};
type Props = {
  projectId: string;
  userId?: string;
  gisUpdatedAt?: string;
  projectName?: string;
  initialData?: any;
  gisFeatures?: any[];
  linkedEpanetInp?: string;
  linkedEpanetSimulation?: any;
  linkedEpanetIdMap?: Array<{epanetId:string;cadId:string;kind:'node'|'link'}>;
  linkedEpanetUpdatedAt?: string;
  linkedEpanetForceSync?: boolean;
  onSendToEpanet?: (input: string, idMap: Array<{epanetId:string;cadId:string;kind:'node'|'link'}>) => void;
  onSave: (data: any) => Promise<void> | void;
  onExitWorkspace?: () => void;
};
type SnapPoint = { point: Point2D; kind: string; distance: number };
const RUNNING_SNAP_MODES = ['ENDPOINT','MIDPOINT','CENTER','QUADRANT','INTERSECTION','PERPENDICULAR','TANGENT','NEAREST'] as const;
type SelectedShape = Shape | null;

const makeId = () => Math.random().toString(36).slice(2, 10);

const WIDTH = 1000;
const HEIGHT = 650;
const SNAP_PIXELS = 16;

function nearestPointOnSegment(point: Point2D, a: Point2D, b: Point2D): Point2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return { ...a };
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

export function exportDxf(shapes: Shape[]) {
  const output = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '0', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  shapes.forEach(shape => {
    // A rectangle is four edges, not a two-vertex diagonal polyline.
    if (shape.type === 'rect') {
      const [a, b] = shape.points;
      const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
      for (let i = 0; i < 4; i++) {
        const start = corners[i];
        const end = corners[(i + 1) % 4];
        output.push('0', 'LINE', '8', shape.layer || '0',
          '10', String(start.x), '20', String(start.y),
          '11', String(end.x), '21', String(end.y));
      }
      return;
    }
    if (shape.type === 'polyline' && shape.ellipse) {
      const ellipse=shape.ellipse, a=ellipse.majorRadius, rotation=ellipse.rotationRad;
      output.push('0','ELLIPSE','8',shape.layer||'0',
        '10',String(ellipse.center.x),'20',String(ellipse.center.y),
        '11',String(a*Math.cos(rotation)),'21',String(a*Math.sin(rotation)),
        '40',String(ellipse.minorRadius/a),'41','0','42',String(Math.PI*2));
      return;
    }
    output.push(
      '0',
      shape.type === 'line' ? 'LINE' : shape.type === 'circle' ? 'CIRCLE' : 'LWPOLYLINE',
      '8',
      shape.layer || '0'
    );
    if (shape.type === 'line') {
      output.push(
        '10', String(shape.points[0].x), '20', String(shape.points[0].y),
        '11', String(shape.points[1].x), '21', String(shape.points[1].y)
      );
    } else if (shape.type === 'circle') {
      output.push(
        '10', String(shape.points[0].x), '20', String(shape.points[0].y),
        '40', String(shape.radius || 1)
      );
    } else {
      output.push('90', String(shape.points.length), '70', shape.closed ? '1' : '0');
      shape.points.forEach((point,index) => {
        output.push('10', String(point.x), '20', String(point.y));
        const bulge=shape.bulges?.[index]||0;
        if(Math.abs(bulge)>1e-12)output.push('42',String(bulge));
      });
    }
  });
  return output.concat(['0', 'ENDSEC', '0', 'EOF']).join('\n');
}

export function importDxf(source: string): Shape[] {
  const rows = source.replace(/\r/g, '').split('\n');
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i + 1 < rows.length; i += 2) {
    pairs.push([rows[i].trim(), rows[i + 1].trim()]);
  }
  const start = pairs.findIndex(pair => pair[0] === '2' && pair[1] === 'ENTITIES');
  if (start < 0) throw new Error('DXF ENTITIES section not found.');

  const result: Shape[] = [];
  let entity: { type: string; values: Array<[string, string]> } | null = null;
  const flush = () => {
    if (!entity) return;
    const get = (code: string) => entity!.values.find(pair => pair[0] === code)?.[1];
    const number = (code: string) => Number(get(code) || 0);
    const layer = get('8') || '0';
    if (entity.type === 'LINE') {
      result.push({
        id: makeId(), type: 'line',
        points: [{ x: number('10'), y: number('20') }, { x: number('11'), y: number('21') }],
        layer,
      });
    }
    if (entity.type === 'CIRCLE') {
      result.push({
        id: makeId(), type: 'circle',
        points: [{ x: number('10'), y: number('20') }],
        radius: number('40'), layer,
      });
    }
    if (entity.type === 'ELLIPSE') {
      const center={x:number('10'),y:number('20')}, majorX=number('11'), majorY=number('21');
      const majorRadius=Math.hypot(majorX,majorY), ratio=number('40'), minorRadius=majorRadius*ratio;
      const rotationRad=Math.atan2(majorY,majorX), startAngle=number('41'), endAngle=number('42');
      if(majorRadius>0&&minorRadius>0&&ratio<=1&&Number.isFinite(startAngle)&&Number.isFinite(endAngle)&&Math.abs(endAngle-startAngle)>=Math.PI*2-1e-8){
        const points=Array.from({length:65},(_,index)=>{const t=startAngle+(endAngle-startAngle)*index/64;return {x:center.x+majorRadius*Math.cos(t)*Math.cos(rotationRad)-minorRadius*Math.sin(t)*Math.sin(rotationRad),y:center.y+majorRadius*Math.cos(t)*Math.sin(rotationRad)+minorRadius*Math.sin(t)*Math.cos(rotationRad)};});
        points[64]={...points[0]};
        result.push({id:makeId(),type:'polyline',points,bulges:Array(65).fill(0),ellipse:{center,majorRadius,minorRadius,rotationRad},layer,closed:true});
      }
    }
    if (entity.type === 'LWPOLYLINE') {
      const points: Point2D[] = [];
      const bulges: number[] = [];
      let x: number | null = null;
      entity.values.forEach(([code, value]) => {
        if (code === '10') x = Number(value);
        if (code === '20' && x !== null) {
          points.push({ x, y: Number(value) });
          bulges.push(0);
          x = null;
        }
        if (code === '42' && bulges.length) bulges[bulges.length-1]=Number(value);
      });
      if (points.length > 1) result.push({ id: makeId(), type: 'polyline', points, bulges, layer, closed: (number('70') & 1) === 1 });
    }
    entity = null;
  };

  for (let i = start + 1; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === '0') {
      flush();
      if (value === 'ENDSEC') break;
      if (['LINE', 'CIRCLE', 'LWPOLYLINE', 'ELLIPSE'].includes(value)) {
        entity = { type: value, values: [] };
      }
    } else if (entity) {
      entity.values.push([code, value]);
    }
  }
  flush();
  if (!result.length) throw new Error('No supported LINE, CIRCLE or LWPOLYLINE entities found.');
  return result;
}

function toSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number): Point2D {
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const transformed = point.matrixTransform(matrix.inverse());
  return { x: transformed.x, y: transformed.y };
}

function screenDistance(svg: SVGSVGElement, a: Point2D, b: Point2D): number {
  const matrix = svg.getScreenCTM();
  if (!matrix) return Infinity;
  const pa = svg.createSVGPoint();
  pa.x = a.x;
  pa.y = a.y;
  const pb = svg.createSVGPoint();
  pb.x = b.x;
  pb.y = b.y;
  const sa = pa.matrixTransform(matrix);
  const sb = pb.matrixTransform(matrix);
  return Math.hypot(sa.x - sb.x, sa.y - sb.y);
}


function bulgeSegmentPoints(a:Point2D,b:Point2D,bulge:number,steps=16):Point2D[] {
  if(!Number.isFinite(bulge)||Math.abs(bulge)<1e-12)return [a,b];
  const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy);
  if(chord<1e-12)return [a,b];
  const sweep=4*Math.atan(bulge),radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
  const midpoint={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const offset=chord*(1-bulge*bulge)/(4*bulge);
  const center={x:midpoint.x-dy/chord*offset,y:midpoint.y+dx/chord*offset};
  const start=Math.atan2(a.y-center.y,a.x-center.x);
  return Array.from({length:steps+1},(_,i)=>{const angle=start+sweep*i/steps;return {x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)};});
}
function nearestPointOnBulgeArc(cursor:Point2D,a:Point2D,b:Point2D,bulge:number):Point2D {
  const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy);
  if(chord<=1e-12||Math.abs(bulge)<=1e-12)return nearestPointOnSegment(cursor,a,b);
  const offset=chord*(1-bulge*bulge)/(4*bulge);
  const center={x:(a.x+b.x)/2-dy/chord*offset,y:(a.y+b.y)/2+dx/chord*offset};
  const radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
  const start=Math.atan2(a.y-center.y,a.x-center.x),sweep=4*Math.atan(bulge);
  const dxCursor=cursor.x-center.x,dyCursor=cursor.y-center.y;
  if(Math.hypot(dxCursor,dyCursor)<1e-12)return a;
  const angle=Math.atan2(dyCursor,dxCursor);
  const tau=Math.PI*2,mod=(v:number)=>(v%tau+tau)%tau;
  const onArc=sweep>=0?mod(angle-start)<=sweep+1e-9:mod(start-angle)<=-sweep+1e-9;
  if(!onArc)return Math.hypot(cursor.x-a.x,cursor.y-a.y)<=Math.hypot(cursor.x-b.x,cursor.y-b.y)?a:b;
  return {x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)};
}
function expandedPolylinePoints(shape:{points:Point2D[];bulges?:number[]}):Point2D[] {
  const result:Point2D[]=[];
  for(let i=0;i<shape.points.length-1;i++){
    const segment=bulgeSegmentPoints(shape.points[i],shape.points[i+1],shape.bulges?.[i]||0);
    result.push(...(i?segment.slice(1):segment));
  }
  return result;
}
function polylineSvgPath(shape:{points:Point2D[];bulges?:number[];closed?:boolean}):string {
  if(!shape.points.length)return '';
  let path='M '+shape.points[0].x+' '+shape.points[0].y;
  for(let i=0;i<shape.points.length-1;i++){
    const a=shape.points[i],b=shape.points[i+1],bulge=shape.bulges?.[i]||0;
    if(Math.abs(bulge)<1e-12){path+=' L '+b.x+' '+b.y;continue;}
    const chord=Math.hypot(b.x-a.x,b.y-a.y),radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
    const sweep=4*Math.atan(bulge),large=Math.abs(sweep)>Math.PI?1:0,flag=bulge>0?1:0;
    path+=' A '+radius+' '+radius+' 0 '+large+' '+flag+' '+b.x+' '+b.y;
  }
  return shape.closed ? path+' Z' : path;
}

function getSnapCandidates(shapes: Shape[], cursor: Point2D): Array<{ point: Point2D; kind: string }> {
  const candidates: Array<{ point: Point2D; kind: string }> = [];
  shapes.forEach(shape => {
    if (shape.type === 'circle') {
      const center = shape.points[0];
      const radius = shape.radius || 12;
      const dx = cursor.x - center.x;
      const dy = cursor.y - center.y;
      const length = Math.hypot(dx, dy) || 1;
      candidates.push({ point: center, kind: 'CENTER' });
      candidates.push({
        point: { x: center.x + (dx / length) * radius, y: center.y + (dy / length) * radius },
        kind: 'NEAREST',
      });
      [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(angle => {
        candidates.push({
          point: { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius },
          kind: 'QUADRANT',
        });
      });
      return;
    }
    shape.points.forEach(point => candidates.push({ point, kind: 'ENDPOINT' }));
    if(shape.type==='polyline'){
      for(let i=0;i<shape.points.length-1;i++){
        const a=shape.points[i],b=shape.points[i+1],bulge=shape.bulges?.[i]||0;
        candidates.push({point:Math.abs(bulge)>1e-12?nearestPointOnBulgeArc(cursor,a,b,bulge):nearestPointOnSegment(cursor,a,b),kind:'NEAREST'});
        const segment=bulgeSegmentPoints(a,b,bulge,2);
        candidates.push({point:segment[Math.floor(segment.length/2)],kind:'MIDPOINT'});
      }
    }else if(shape.type==='line'){
      candidates.push({point:nearestPointOnSegment(cursor,shape.points[0],shape.points[1]),kind:'NEAREST'});
      candidates.push({point:{x:(shape.points[0].x+shape.points[1].x)/2,y:(shape.points[0].y+shape.points[1].y)/2},kind:'MIDPOINT'});
    }else if(shape.type==='rect'){
      getSegments([shape]).forEach(([a,b])=>candidates.push({point:nearestPointOnSegment(cursor,a,b),kind:'NEAREST'}));
    }
  });
  return candidates;
}

function segmentIntersection(a: Point2D, b: Point2D, c: Point2D, d: Point2D): Point2D | null {
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(denominator) < 1e-9) return null;
  const determinantAB = a.x * b.y - a.y * b.x;
  const determinantCD = c.x * d.y - c.y * d.x;
  const x = (determinantAB * (c.x - d.x) - (a.x - b.x) * determinantCD) / denominator;
  const y = (determinantAB * (c.y - d.y) - (a.y - b.y) * determinantCD) / denominator;
  const within = (p: Point2D, q: Point2D, value: Point2D) =>
    value.x >= Math.min(p.x, q.x) - 1e-7 && value.x <= Math.max(p.x, q.x) + 1e-7 &&
    value.y >= Math.min(p.y, q.y) - 1e-7 && value.y <= Math.max(p.y, q.y) + 1e-7;
  return within(a, b, { x, y }) && within(c, d, { x, y }) ? { x, y } : null;
}

function getSegments(shapes: Shape[]): Array<[Point2D, Point2D]> {
  const segments: Array<[Point2D, Point2D]> = [];
  shapes.forEach(shape => {
    if (shape.type === 'line') {
      for (let i = 0; i < shape.points.length - 1; i++) segments.push([shape.points[i], shape.points[i + 1]]);
    } else if (shape.type === 'polyline') {
      for (let i = 0; i < shape.points.length - 1; i++) {
        if (Math.abs(shape.bulges?.[i] || 0) <= 1e-12) segments.push([shape.points[i], shape.points[i + 1]]);
      }
    } else if (shape.type === 'rect') {
      const [a, b] = shape.points;
      const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
      for (let i = 0; i < 4; i++) segments.push([corners[i], corners[(i + 1) % 4]]);
    }
  });
  return segments;
}

function findSnap(svg: SVGSVGElement, cursor: Point2D, shapes: Shape[], enabled: boolean, waterCad?: WaterCadDocument, metresPerDrawingUnit = 1, referencePoint?: Point2D, enabledKinds: ReadonlySet<string> = new Set(RUNNING_SNAP_MODES), cycleIndex = 0): SnapPoint | null {
  if (!enabled) return null;
  let best: SnapPoint | null = null;
  const candidates = getSnapCandidates(shapes, cursor);
  const straightSegments: Array<[Point2D, Point2D]> = [];
  const circularArcs: Array<{start:Point2D;end:Point2D;bulge:number}> = [];
  const circles: Array<{center:Point2D;radius:number}> = [];
  shapes.forEach(shape => {
    if (shape.type === 'line' && shape.points.length >= 2) straightSegments.push([shape.points[0], shape.points[1]]);
    else if (shape.type === 'polyline') {
      for (let i=0;i<shape.points.length-1;i++) {
        const bulge=shape.bulges?.[i] || 0;
        if (Math.abs(bulge) <= 1e-12) straightSegments.push([shape.points[i],shape.points[i+1]]);
        else circularArcs.push({start:shape.points[i],end:shape.points[i+1],bulge});
      }
    } else if (shape.type === 'rect' && shape.points.length >= 2) {
      const [a,b]=shape.points, corners=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];
      for(let i=0;i<4;i++) straightSegments.push([corners[i],corners[(i+1)%4]]);
    } else if (shape.type === 'circle' && shape.points.length && (shape.radius || 12) > 0) {
      circles.push({center:shape.points[0],radius:shape.radius || 12});
    }
  });
  candidates.push(...objectSnapCandidates(cursor,straightSegments,circles,referencePoint).map(candidate=>({point:candidate.point,kind:candidate.kind})));
  candidates.push(...circularArcSnapCandidates(cursor,circularArcs,straightSegments,circles,referencePoint).map(candidate=>({point:candidate.point,kind:candidate.kind})));
  const ellipses=shapes.flatMap(shape=>shape.type==='polyline'&&shape.ellipse?[shape.ellipse]:[]);
  candidates.push(...ellipticalCurveSnapCandidates(cursor,ellipses,straightSegments).map(candidate=>({point:candidate.point,kind:candidate.kind})));
  if (waterCad && Number.isFinite(metresPerDrawingUnit) && metresPerDrawingUnit > 0) {
    waterCad.components.forEach(component => getWaterPorts(component).forEach(port => candidates.push({
      point: { x: port.point.x / metresPerDrawingUnit, y: port.point.y / metresPerDrawingUnit }, kind: 'PORT ' + port.role.toUpperCase(),
    })));
  }
  const segments = getSegments(shapes);
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const point = segmentIntersection(segments[i][0], segments[i][1], segments[j][0], segments[j][1]);
      if (point) candidates.push({ point, kind: 'INTERSECTION' });
    }
  }
  const eligible = candidates.flatMap(candidate => {
    if (!enabledKinds.has(candidate.kind) && !candidate.kind.startsWith('PORT ')) return [];
    const distance = screenDistance(svg, cursor, candidate.point);
    return distance <= SNAP_PIXELS ? [{ ...candidate, distance }] : [];
  });
  const ranked = eligible.sort((a, b) => {
    const delta = a.distance - b.distance;
    if (Math.abs(delta) > 0.25) return delta;
    const priorityA = DEFAULT_SNAP_PRIORITY[a.kind] ?? Number.MAX_SAFE_INTEGER;
    const priorityB = DEFAULT_SNAP_PRIORITY[b.kind] ?? Number.MAX_SAFE_INTEGER;
    return priorityA - priorityB || a.kind.localeCompare(b.kind);
  });
  best = ranked.length ? ranked[((cycleIndex % ranked.length) + ranked.length) % ranked.length] : null;
  return best;
}


function resolveOcctBlockInterop(store:Occt2DDocumentStore|undefined,fallbackDefinitions:CadBlockDefinition[],fallbackInstances:CadBlockInstance[]):{definitions:CadBlockDefinition[];instances:CadBlockInstance[]}{
 if(!store?.parity)return{definitions:fallbackDefinitions,instances:fallbackInstances};
 const definitions=Object.values(store.parity.blockDefinitions).map(definition=>({
  id:definition.id,name:definition.name,basePoint:{x:definition.basePoint.x,y:definition.basePoint.y},
  entities:(store.blocks?.[definition.name]??[]) as any,attributeDefinitions:definition.attributeDefinitions,
  createdAt:definition.createdAt??'2026-12-20T00:00:00.000Z',updatedAt:definition.updatedAt??'2026-12-20T00:00:00.000Z',revision:definition.revision??1,
 }));
 const instances=Object.values(store.parity.blockInstances).map(instance=>{
  const definition=store.parity!.blockDefinitions[instance.definitionId];
  const entityIds=store.document.entities.filter(entity=>(entity as unknown as {blockInstanceId?:string}).blockInstanceId===instance.id).map(entity=>entity.id);
  return{id:instance.id,definitionId:instance.definitionId,name:definition?.name??instance.definitionId,entityIds,insertion:{x:instance.insertion.x,y:instance.insertion.y},rotationDeg:instance.rotation*180/Math.PI,scaleX:instance.scale.x,scaleY:instance.scale.y,attributes:instance.attributes} as CadBlockInstance;
 });
 const xrefDefinitions=(store.services?.xrefs??[]).flatMap(xref=>{
  const entities=store.blocks?.['__XREF__'+xref.id];if(!entities)return[];
  return[{id:'xref-block-'+xref.id,name:'XREF_'+xref.id.replace(/[^A-Za-z0-9_-]/g,'_'),basePoint:{x:0,y:0},entities:entities as any,createdAt:'2026-12-20T00:00:00.000Z',updatedAt:'2026-12-20T00:00:00.000Z',revision:1} as CadBlockDefinition];
 });
 const xrefInstances=(store.services?.xrefs??[]).map(xref=>({
  id:xref.id,definitionId:'xref-block-'+xref.id,name:'XREF_'+xref.id.replace(/[^A-Za-z0-9_-]/g,'_'),
  entityIds:store.document.entities.filter(entity=>(entity as unknown as {blockInstanceId?:string}).blockInstanceId===xref.id).map(entity=>entity.id),
  insertion:{x:xref.insertion.x,y:xref.insertion.y},rotationDeg:xref.rotationDeg,scaleX:xref.scale.x,scaleY:xref.scale.y,
  visible:xref.visible,locked:xref.locked,source:xref.source,status:xref.status,revision:xref.revision,
 }) as CadBlockInstance);
 const mergedInstances=instances.map(instance=>{const xref=(store.services?.xrefs??[]).find(item=>item.id===instance.id);return xref?({...instance,visible:xref.visible,locked:xref.locked,source:xref.source,status:xref.status,revision:xref.revision} as CadBlockInstance):instance;});
 return{
  definitions:[...fallbackDefinitions.filter(item=>!definitions.some(incoming=>incoming.id===item.id)&&!xrefDefinitions.some(incoming=>incoming.id===item.id)),...definitions,...xrefDefinitions.filter(item=>!definitions.some(existing=>existing.id===item.id))],
  instances:[...fallbackInstances.filter(item=>!mergedInstances.some(incoming=>incoming.id===item.id)&&!xrefInstances.some(incoming=>incoming.id===item.id)),...mergedInstances,...xrefInstances.filter(item=>!mergedInstances.some(existing=>existing.id===item.id))],
 };
}

export default function Cad3DEnginePanel({ projectId, userId = '', gisUpdatedAt = '', projectName, initialData, gisFeatures = [], linkedEpanetInp = '', linkedEpanetSimulation, linkedEpanetIdMap, linkedEpanetUpdatedAt, linkedEpanetForceSync = false, onSendToEpanet, onSave, onExitWorkspace }: Props) {
  // AquaCAD has one authoritative 2D drafting engine. Legacy URL overrides are ignored.
  const cadEngineMode: string = 'occt';
  const saveDrawingRef = useRef<(documentStore?: Occt2DDocumentStore)=>Promise<void>>(async()=>{});
  const occtDocumentStoreRef = useRef<Occt2DDocumentStore|undefined>(initialData?.occtDocumentStore);
  const lastSyncedSelectionRef = useRef<string|null>(null);
  const handleOcctSave = useCallback((documentStore?: Occt2DDocumentStore) => { void saveDrawingRef.current(documentStore); }, []);
  const [engineViewport, setEngineViewport] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [shellViewportElement, setShellViewportElement] = useState<HTMLElement | null>(null);

  const [history, setHistory] = useState(() => createHistory<Shape[]>(initialData?.shapes || []));
  const [waterCad, setWaterCad] = useState<WaterCadDocument>(() => initialData?.waterCad ? { ...initialData.waterCad, horizontalCrs: initialData.waterCad.horizontalCrs ?? 'LOCAL_METRIC', horizontalUnits: initialData.waterCad.horizontalUnits ?? 'm' } : { schemaVersion: 1, units: 'm', verticalDatum: 'Project datum - confirm before design', horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' as const, components: [] });
  const [terrainGrid, setTerrainGrid] = useState<TerrainGrid | null>(() => initialData?.terrainGrid || null);
  const [cadGisReference, setCadGisReference] = useState<CadGisReference | null>(() => initialData?.cadGisReference || null);
  const [occtStepModels, setOcctStepModels] = useState<SavedOcctModels>(() => initialData?.occtStepModels || {a:null,b:null,active:'a'});
  const [occtCommandRequest, setOcctCommandRequest] = useState<{name:string;token:number}|null>(null);
  const occtCommandCounter = useRef(0);
  const pendingOcctCommandsRef = useRef<string[]>([]);
  const occtViewportReadyRef = useRef(false);
  const cadGisZoomPendingRef = useRef(false);
  // The project document is loaded asynchronously after the workspace can mount.
  // Hydrate the 3D STEP payload when that saved document arrives; useState's
  // initializer alone would leave the workbench permanently empty after reload.
  useEffect(() => {
    if (initialData?.occtStepModels) setOcctStepModels(initialData.occtStepModels);
  }, [initialData?.occtStepModels]);
  const [terrainTransferBusy, setTerrainTransferBusy] = useState(false);
  const [hydraulicResults, setHydraulicResults] = useState<HydraulicResults | null>(() => initialData?.hydraulicResults || null);
  const [hydraulicResultSeries, setHydraulicResultSeries] = useState<HydraulicResults[]>(() => initialData?.hydraulicResultSeries || []);
  const [hydraulicReport, setHydraulicReport] = useState<string>(() => initialData?.hydraulicReport || '');
  const [hydraulicTimeIndex, setHydraulicTimeIndex] = useState(0);
  const [simulationBusy, setSimulationBusy] = useState(false);
  const [epanetImportMode, setEpanetImportMode] = useState<'replace'|'merge'>('replace');
  const [hydraulicMetric, setHydraulicMetric] = useState<HydraulicOverlayMetric>('velocityMs');
  const [hydraulicOverlay, setHydraulicOverlay] = useState<HydraulicOverlay | null>(() => initialData?.hydraulicOverlay || null);
  const [pipeClashResults, setPipeClashResults] = useState<WaterClashResult[]>(() => initialData?.pipeClashResults || []);
  const [clashClearanceM, setClashClearanceM] = useState(0.3);
  const [catalogueEntryName, setCatalogueEntryName] = useState('');
  const [catalogueManufacturer, setCatalogueManufacturer] = useState('');
  const [catalogueSourceReference, setCatalogueSourceReference] = useState('');
  const [catalogueVerified, setCatalogueVerified] = useState(false);
  const [selectedCatalogueEntryId, setSelectedCatalogueEntryId] = useState('');
  const [componentCatalogueName, setComponentCatalogueName] = useState('');
  const [componentCatalogueManufacturer, setComponentCatalogueManufacturer] = useState('');
  const [componentCatalogueSource, setComponentCatalogueSource] = useState('');
  const [componentCatalogueVerified, setComponentCatalogueVerified] = useState(false);
  const [selectedComponentCatalogueId, setSelectedComponentCatalogueId] = useState('');
  useEffect(() => {
    if(!linkedEpanetInp.trim())return;
    const epanetTime=linkedEpanetUpdatedAt?Date.parse(linkedEpanetUpdatedAt):NaN;
    const drawingTime=initialData?.updatedAt?Date.parse(initialData.updatedAt):NaN;
    if(!linkedEpanetForceSync&&Number.isFinite(epanetTime)&&Number.isFinite(drawingTime)&&drawingTime>epanetTime){
      setMessage('The saved CAD drawing is newer than the saved EPANET model. Send CAD to EPANET again before synchronizing to avoid replacing newer drawing edits.');
      return;
    }
    try{
      const imported=importEpanetInp(linkedEpanetInp,waterCad.verticalDatum);
      const merged=mergeEpanetRoundTrip(waterCad,imported.document,linkedEpanetIdMap??[]);
      const resultIdMap=new Map<string,string>();
      if(linkedEpanetIdMap?.length){
        linkedEpanetIdMap.forEach(item=>{
          const target=merged.components.find(component=>component.id===item.cadId);
          if(item.kind==='link'||(target&&['junction','source','tank','reservoir'].includes(target.kind)))resultIdMap.set(item.epanetId,item.cadId);
        });
      }else exportWaterNetworkToEpanet(merged).idMap.forEach(item=>resultIdMap.set(item.epanetId,item.cadId));
      const frames=epanetSimulationToHydraulicSeries(linkedEpanetSimulation).map(frame=>({
        ...frame,
        nodes:frame.nodes.map(node=>({...node,id:resultIdMap.get(node.id)??node.id})),
        links:frame.links.map(link=>({...link,id:resultIdMap.get(link.id)??link.id}))
      }));
      const report=typeof linkedEpanetSimulation?.report==='string'?linkedEpanetSimulation.report:'';
      const latestResults=frames.length?frames[frames.length-1]:null;
      const overlay=latestResults?buildHydraulicOverlay(merged,latestResults,hydraulicMetric):null;
      setWaterCad(merged);
      setHydraulicReport(report);
      setHydraulicResultSeries(frames);
      setHydraulicTimeIndex(frames.length?frames.length-1:0);
      setHydraulicResults(latestResults);
      setHydraulicOverlay(overlay);
      // Persist the received network and results as one atomic drawing snapshot.
      // Do not rely on a later command-line save to capture state updates that
      // React has not committed yet.
      void (async () => {
        try {
          await onSave({
            ...(initialData||{}),
            shapes,
            waterCad:merged,
            cadGisReference,
            cadPreferences: { snapEnabled, gridVisible, annotationsVisible, showLineweights, snapModes, orthoEnabled, polarEnabled, polarIncrement, gridSnapEnabled, isometricEnabled, isoplane, gridSize },
            hydraulicResults:latestResults,
            hydraulicResultSeries:frames,
            hydraulicReport:report,
            hydraulicOverlay:overlay,
            hydraulicTimeIndex:frames.length?frames.length-1:0,
            updatedAt:new Date().toISOString(),
            format:'RayanAqua CAD v3',
            schemaVersion:1,
          });
          setMessage('Synchronized saved EPANET network into CAD: '+merged.components.length+' network objects'+(frames.length?' and '+frames.length+' hydraulic result timestep(s)':'')+'. Network geometry, hydraulic properties and simulation results saved to this drawing.');
        } catch (error: unknown) {
          setMessage(error instanceof Error?'EPANET network imported but drawing save failed: '+error.message:'EPANET network imported but drawing save failed.');
        }
      })();
    }catch(error){setMessage(error instanceof Error?'EPANET-to-CAD synchronization failed: '+error.message:'EPANET-to-CAD synchronization failed.');}
  },[linkedEpanetInp,linkedEpanetUpdatedAt,linkedEpanetSimulation,linkedEpanetIdMap,linkedEpanetForceSync]);
  const [terrainCoverM, setTerrainCoverM] = useState(1.2);
  const [terrainProfileSpacingM, setTerrainProfileSpacingM] = useState(5);
  const [drafting, setDrafting] = useState<DraftingDocument>(() => createDraftingDocument(initialData?.drafting));
  const [draftTool, setDraftTool] = useState<'none' | 'dimension' | 'text' | 'leader'>('none');
  const [pointInquiryActive, setPointInquiryActive] = useState(false);
  const [annotationDraft, setAnnotationDraft] = useState<Point2D[]>([]);
  const [annotationText, setAnnotationText] = useState('');
  const [dimensionOffset, setDimensionOffset] = useState(2);
  const [dimensionPrecision, setDimensionPrecision] = useState(3);
  const [dimensionKind, setDimensionKind] = useState<'aligned' | 'linear' | 'angular' | 'radius' | 'diameter' | 'ordinate' | 'baseline' | 'chain'>('aligned');
  const [ordinateAxis, setOrdinateAxis] = useState<'x' | 'y'>('x');
  const [dimensionStyle, setDimensionStyle] = useState<DimensionStyle>(() => initialData?.drafting?.dimensionStyle || DIMENSION_STYLES.ISO);
  const [layerTemplate, setLayerTemplate] = useState<LayerStandard>('WATER_UTILITY');
  const [revisionDraft, setRevisionDraft] = useState({ revision: '', date: new Date().toISOString().slice(0,10), description: '', drawnBy: '', checkedBy: '', approvedBy: '', status: 'FOR REVIEW' as const });
  const [newLayerName, setNewLayerName] = useState('');
  const [layerFilter, setLayerFilter] = useState('');
  const [layerRenameTarget, setLayerRenameTarget] = useState('');
  const [layerRenameValue, setLayerRenameValue] = useState('');
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetTemplateId, setSheetTemplateId] = useState<SheetTemplateId>('WATER_SITE_PLAN');
  const [libraryBlockName, setLibraryBlockName] = useState(ENGINEERING_BLOCK_LIBRARY[0].name);
  const [libraryProperties, setLibraryProperties] = useState<Record<string,string|number|boolean>>(() => ({ ...ENGINEERING_BLOCK_LIBRARY[0].defaultProperties }));
  const [libraryRotationDeg, setLibraryRotationDeg] = useState(0);
  const [libraryPlacementActive, setLibraryPlacementActive] = useState(false);
  const [blockDefinitions, setBlockDefinitions] = useState<CadBlockDefinition[]>(() => initialData?.blockDefinitions || []);
  const [blockInstances, setBlockInstances] = useState<CadBlockInstance[]>(() => initialData?.blockInstances || []);
  const [blockNameDraft, setBlockNameDraft] = useState('NEW_BLOCK');
  const [layerStates, setLayerStates] = useState<CadLayerState[]>(() => initialData?.layerStates || []);
  const [layerStateName, setLayerStateName] = useState('Design State 1');
  const [selectedLayerStateId,setSelectedLayerStateId]=useState('');
  const previousLayerRef=useRef('0');
  const currentLayerRef=useRef('0');
  const isolationSnapshotRef=useRef<CadLayerState|null>(null);
  const [cadTables, setCadTables] = useState<CadTable[]>(() => initialData?.cadTables || []);
  const [tableNameDraft, setTableNameDraft] = useState('Water Pipe Schedule');
  const [tableStyle, setTableStyle] = useState<{textHeightMm:number;borderWeightMm:number;headerBold:boolean}>(()=>initialData?.tableStyle||{textHeightMm:2.5,borderWeightMm:0.18,headerBold:true});
  const [annotationStyles, setAnnotationStyles] = useState<{textHeightMm:number;leaderTextHeightMm:number;leaderArrowSizeMm:number}>(()=>initialData?.annotationStyles||{textHeightMm:2.5,leaderTextHeightMm:2.5,leaderArrowSizeMm:2.5});
  const [autoRouteFromId,setAutoRouteFromId]=useState('');
  const [autoRouteToId,setAutoRouteToId]=useState('');
  const [pdfUnderlay,setPdfUnderlay]=useState<{name:string;dataUrl:string}|null>(()=>initialData?.pdfUnderlay||null);
  const [engineeringAudit, setEngineeringAudit] = useState<EngineeringDrawingAudit | null>(null);
  const [paperLayouts, setPaperLayouts] = useState<PaperLayout[]>(() => initialData?.paperLayouts || []);
  const [selectedWaterId, setSelectedWaterId] = useState('');
  const [activeWaterTool, setActiveWaterTool] = useState<WaterComponentKind | null>(null);
  const [waterDraft, setWaterDraft] = useState<Point2D[]>([]);
  const [portA, setPortA] = useState('');
  const [portB, setPortB] = useState('');
  const shapes = history.present;
  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  async function toggleCadFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setIsFullscreen(value => !value);
    }
  }

  function setShapes(next: Shape[] | ((current: Shape[]) => Shape[])) {
    setHistory(current => pushHistory(current, typeof next === 'function' ? next(current.present) : next));
  }
  const [mode, setMode] = useState<'select' | 'line' | 'polyline' | 'polygon' | 'spline' | 'revision-cloud' | 'rect' | 'circle' | 'ellipse' | 'arc' | 'point' | 'donut' | 'wipeout'>('select');
  const [circleMethod, setCircleMethod] = useState<'center-radius'|'center-diameter'|'two-point'|'three-point'>('center-radius');
  const [ellipseMethod, setEllipseMethod] = useState<'corner-corner'|'axis-endpoints'>('corner-corner');
  const [arcMethod, setArcMethod] = useState<'three-point'|'center-start-angle'>('three-point');
  const [arcSweepDegrees, setArcSweepDegrees] = useState(90);
  const [draft, setDraft] = useState<Point2D[]>([]);
  const [polygonSides, setPolygonSides] = useState(6);
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [workspace, setWorkspace] = useState<'Drafting & Annotation'|'3D Modeling'|'Piping & Aqua'|'Basics'>('Drafting & Annotation');
  const [ribbonTab, setRibbonTab] = useState<'Home'|'Modify'|'Insert'|'Annotate'|'Drafting'|'Water Network'|'3D Modeling'|'3D Tools'|'Piping'|'Aqua'|'Analyze'|'View'|'Output'|'Manage'|'Parametric'|'Collaborate'|'Add-ins'|'P&ID'|'Express Tools'|'Featured Apps'>('Home');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [commandLine, setCommandLine] = useState('');
  const [layer, setLayer] = useState('0');
  useEffect(()=>{if(layer!==currentLayerRef.current){previousLayerRef.current=currentLayerRef.current;currentLayerRef.current=layer;}},[layer]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [units, setUnits] = useState('m');
  const [calibratedMetresPerUnit, setCalibratedMetresPerUnit] = useState<number | null>(
    Number.isFinite(initialData?.calibratedMetresPerUnit) && initialData.calibratedMetresPerUnit > 0
      ? initialData.calibratedMetresPerUnit : null
  );
  const [snapEnabled, setSnapEnabled] = useState(initialData?.cadPreferences?.snapEnabled ?? true);
  const [gridVisible, setGridVisible] = useState(initialData?.cadPreferences?.gridVisible ?? true);
  const gridVisibleRef = useRef(gridVisible);
  const calibratedMetresPerUnitRef = useRef(calibratedMetresPerUnit);
  gridVisibleRef.current = gridVisible;
  calibratedMetresPerUnitRef.current = calibratedMetresPerUnit;
  const [annotationsVisible, setAnnotationsVisible] = useState(initialData?.cadPreferences?.annotationsVisible ?? true);
  const [showLineweights, setShowLineweights] = useState(initialData?.cadPreferences?.showLineweights ?? true);
  const [snapModes, setSnapModes] = useState<Record<string, boolean>>(() => ({ ...Object.fromEntries(RUNNING_SNAP_MODES.map(kind => [kind, true])), ...(initialData?.cadPreferences?.snapModes || {}) }));
  const [snapCycleIndex, setSnapCycleIndex] = useState(0);
  const snapCursorRef = useRef<Point2D | null>(null);
  const [orthoEnabled, setOrthoEnabled] = useState(initialData?.cadPreferences?.orthoEnabled ?? false);
  const [polarEnabled, setPolarEnabled] = useState(initialData?.cadPreferences?.polarEnabled ?? false);
  const [polarIncrement, setPolarIncrement] = useState(initialData?.cadPreferences?.polarIncrement ?? 15);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(initialData?.cadPreferences?.gridSnapEnabled ?? false);
  const [isometricEnabled, setIsometricEnabled] = useState(initialData?.cadPreferences?.isometricEnabled ?? false);
  const [isoplane, setIsoplane] = useState<IsoPlane>(initialData?.cadPreferences?.isoplane || 'TOP');
  const [gridSize, setGridSize] = useState(initialData?.cadPreferences?.gridSize ?? 10);
  const [snapMarker, setSnapMarker] = useState<SnapPoint | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState('');
  const [selectedShapeIds, setSelectedShapeIds] = useState<string[]>([]);
  const [selectionBox, setSelectionBox] = useState<{start:Point2D;end:Point2D}|null>(null);
  const [lastSelectionWindow, setLastSelectionWindow] = useState<{minX:number;minY:number;maxX:number;maxY:number}|null>(null);
  const selectionRef = useRef<{pointerId:number;start:Point2D;current:Point2D}|null>(null);
  const suppressSelectionClick = useRef(false);
  const [commandDistance, setCommandDistance] = useState(5);
  const [moveDeltaX, setMoveDeltaX] = useState(5);
  const [moveDeltaY, setMoveDeltaY] = useState(0);
  const [scaleFactor, setScaleFactor] = useState(1.1);
  const [gripIndex, setGripIndex] = useState(0);
  const [commandAngle, setCommandAngle] = useState(90);
  const [commandEndpoint, setCommandEndpoint] = useState<0|1>(0);
  const [cornerIndex, setCornerIndex] = useState(1);
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [offsetSide, setOffsetSide] = useState<1|-1>(1);
  const [arrayRows, setArrayRows] = useState(2);
  const [arrayColumns, setArrayColumns] = useState(2);
  const [arraySpacing, setArraySpacing] = useState(20);
  const [previewShapes, setPreviewShapes] = useState<Shape[]|null>(null);
  const [cursorPoint, setCursorPoint] = useState<Point2D | null>(null);
  const [gripTargetPoint, setGripTargetPoint] = useState<Point2D | null>(null);
  const [viewBox, setViewBox] = useState({ x: 0, y: 0, width: WIDTH, height: HEIGHT });
  const [panMode, setPanMode] = useState(false);
  const panRef = useRef<{ pointerId: number; x: number; y: number; viewBox: typeof viewBox } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const igesFileRef = useRef<HTMLInputElement>(null);
  const svgFileRef = useRef<HTMLInputElement>(null);
  const pdfFileRef = useRef<HTMLInputElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const v3FrameRef = useRef<HTMLIFrameElement>(null);
  const [shellMenu, setShellMenu] = useState<{ items: string[]; left: number; top: number } | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const terrainFileRef = useRef<HTMLInputElement>(null);
  const epanetFileRef = useRef<HTMLInputElement>(null);
  const hydraulicResultsFileRef = useRef<HTMLInputElement>(null);

  useEffect(()=>{
    if(!shellViewportElement)return;
    occtViewportReadyRef.current=false;
    v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_OCCT_READY_REQUEST'},window.location.origin);
  },[shellViewportElement]);

  useEffect(() => {
    const sendSync = () => {
      const target = v3FrameRef.current?.contentWindow;
      if (!target) return;
      const waterShapes = (waterCad.components || []).map(component => ({
        id: 'water-' + component.id,
        type: 'polyline',
        points: (component.geometry || []).map(point => ({ x: point.x, y: point.y })),
        layer: 'Water Network',
      }));
      const selectedIds=selectedWaterId?[...selectedShapeIds,'water-'+selectedWaterId]:selectedShapeIds;
      const selectionKey=JSON.stringify([...selectedIds].sort()),selectionChanged=lastSyncedSelectionRef.current!==selectionKey;
      if(selectionChanged)lastSyncedSelectionRef.current=selectionKey;
      target.postMessage({
        type: 'AQUACAD_ENGINE_SYNC',
        shapes: [...shapes, ...waterShapes],
        ...(selectionChanged?{selectedIds}:{}),
        currentLayer: layer,
        projectName: projectName || 'Project Drawing',
        projectId,
        commandCount: ALL_CAD_TOOL_REGISTRY.length,
          cadCommands: AQUACAD_COMMANDS.map(({id,label,aliases,description})=>({id,label,aliases,description})),
        blocks: ENGINEERING_BLOCK_LIBRARY.map(block=>({name:block.name,category:block.category,description:block.description})),
        settings: { OSNAP: snapEnabled, GRID: gridVisible, SNAP: gridSnapEnabled, ORTHO: orthoEnabled, POLAR: polarEnabled, ISO: isometricEnabled, ANNO: annotationsVisible, LWT: showLineweights },
        layers: [...drafting.layers.map(item => ({ name: item.name, color: item.color, visible: item.visible, locked: item.locked })), { name: 'Water Network', color: '#38a6a0', visible: true, locked: false }],
      }, window.location.origin);
    };
    sendSync();
  }, [shapes, selectedShapeIds, selectedWaterId, layer, drafting.layers, waterCad.components, snapEnabled, gridVisible, gridSnapEnabled, orthoEnabled, polarEnabled, isometricEnabled, annotationsVisible, showLineweights]);

  useEffect(() => {
    const onShellMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data || {};
      if(data.type==='AQUACAD_OCCT_READY'){
        occtViewportReadyRef.current=true;
        const frame=v3FrameRef.current?.contentWindow as (Window & {__AQUACAD_OCCT_EXECUTE__?:(command:string)=>void})|undefined;
        const execute=frame?.__AQUACAD_OCCT_EXECUTE__;
        const queued=pendingOcctCommandsRef.current.splice(0);
        if(typeof execute==='function')queued.forEach(command=>execute(command));
        else if(frame)queued.forEach(command=>frame.postMessage({type:'AQUACAD_OCCT_COMMAND',text:command},window.location.origin));
        if(queued.length)setMessage('OCCT viewport ready. Dispatched '+queued.length+' queued CAD command(s).');
        return;
      }
      if (data.type === 'AQUACAD_SETTINGS_REQUEST') {
        v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_SETTINGS_REQUEST'},window.location.origin);
        return;
      }
      if (data.type === 'AQUACAD_SETTINGS_STATE') {
        v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_SETTINGS_STATE',settings:data.settings||{}},window.location.origin);
        return;
      }
      if (data.type === 'AQUACAD_MENU_OPEN') {
        if (!Array.isArray(data.items)) return;
        setShellMenu({
          items: data.items.map((item: unknown) => String(item)),
          left: Math.max(4, Number(data.left) || 4),
          top: Math.max(4, Number(data.top) || 4),
        });
        return;
      }
      if (data.type === 'AQUACAD_MENU_CLOSE') {
        setShellMenu(null);
        return;
      }
      if (data.type === 'AQUACAD_SHELL_READY') {
        lastSyncedSelectionRef.current=null;
        const shellMode = 'AQUACAD_OCCT_MODE';
        v3FrameRef.current?.contentWindow?.postMessage({ type: shellMode }, window.location.origin);
        v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_OCCT_READY_REQUEST' }, window.location.origin);
        const waterShapes = (waterCad.components || []).map(component => ({ id: 'water-' + component.id, type: 'polyline', points: (component.geometry || []).map(point => ({ x: point.x, y: point.y })), layer: 'Water Network' }));
        v3FrameRef.current?.contentWindow?.postMessage({
          type: 'AQUACAD_ENGINE_SYNC',
          shapes: [...shapes, ...waterShapes],
          selectedIds: selectedWaterId ? [...selectedShapeIds, 'water-' + selectedWaterId] : selectedShapeIds,
          currentLayer: layer,
          projectName: projectName || 'Project Drawing',
          projectId,
          commandCount: ALL_CAD_TOOL_REGISTRY.length,
          cadCommands: AQUACAD_COMMANDS.map(({id,label,aliases,description})=>({id,label,aliases,description})),
        blocks: ENGINEERING_BLOCK_LIBRARY.map(block=>({name:block.name,category:block.category,description:block.description})),
          settings: { OSNAP: snapEnabled, GRID: gridVisible, SNAP: gridSnapEnabled, ORTHO: orthoEnabled, POLAR: polarEnabled, ISO: isometricEnabled, ANNO: annotationsVisible, LWT: showLineweights },
          layers: [...drafting.layers.map(item => ({ name: item.name, color: item.color, visible: item.visible, locked: item.locked })), { name: 'Water Network', color: '#38a6a0', visible: true, locked: false }],
        }, window.location.origin);
        v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message: message || 'Project CAD engine connected.' }, window.location.origin);
        return;
      }
      if (data.type === 'AQUACAD_SETTING') {
        v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_SETTING',key:data.key,value:data.value},window.location.origin);
        if (data.key === 'UNITS' || data.key === 'DIMSTYLE') return;
        const enabled=Boolean(data.value);
        switch(String(data.key||'')) {
          case 'OSNAP': setSnapEnabled(enabled); break;
          case 'GRID': setGridVisible(enabled); break;
          case 'SNAP': setGridSnapEnabled(enabled); break;
          case 'ORTHO': setOrthoEnabled(enabled); break;
          case 'POLAR': setPolarEnabled(enabled); break;
          case 'DYNINPUT': break;
          case 'ISO': setIsometricEnabled(enabled); break;
          case 'ANNO': setAnnotationsVisible(enabled); break;
          case 'LWT': setShowLineweights(enabled); break;
          default: setMessage(String(data.key||'Setting')+' is currently a shell display/control option; the project engine does not yet apply it to model geometry.');
        }
        return;
      }
      if (data.type === 'AQUACAD_SELECTION_SYNC') {
        const ids: string[] = Array.isArray(data.selectedIds) ? (data.selectedIds as unknown[]).map(String) : [];
        const waterId = ids.find(id => id.startsWith('water-'));
        const drawingIds = ids.filter(id => !id.startsWith('water-'));
        setSelectedWaterId(waterId ? waterId.slice('water-'.length) : '');
        setSelectedShapeIds(drawingIds);
        setSelectedShapeId(drawingIds[0] || '');
        setMessage(ids.length ? 'Model Explorer selected ' + ids.length + ' drawing ' + (ids.length === 1 ? 'entity.' : 'entities.') : 'Model Explorer selection cleared.');
        return;
      }
      if (data.type === 'AQUACAD_LAYER_ASSIGN') {
        const ids=Array.isArray(data.selectedIds)?data.selectedIds.map(String):[];
        const target=String(data.layer||'').trim();
        if(!ids.length||!target){setMessage('Select a drawing entity and a valid target layer.');return;}
        setShapes(current=>current.map(shape=>ids.includes(shape.id)?{...shape,layer:target}:shape));
        setDrafting(current=>current.layers.some(item=>item.name===target)?current:{...current,layers:[...current.layers,{name:target,color:'#4aa3e0',lineType:'CONTINUOUS',lineWeightMm:0.25,visible:true,locked:false,plot:true}]});
        setMessage('Layer '+target+' assigned to '+ids.length+' selected drawing '+(ids.length===1?'entity.':'entities.')+' in AquaCAD.');
        return;
      }
      if (data.type === 'AQUACAD_BLOCK_CREATE') {
        const name=String(data.name||'').trim();
        if(!name||!selectedShapes.length){setMessage('BLOCK: select geometry and provide a block name.');return;}
        try{
          const definition=createBlockDefinition(name,selectedShapes as Shape[]);
          if(blockDefinitions.some(item=>item.name.toLowerCase()===name.toLowerCase())) throw new Error('A block with this name already exists.');
          setBlockDefinitions(current=>[...current,definition]);
          setMessage('Created saved project block definition "'+name+'" from '+definition.entities.length+' selected entities. Save Drawing to persist it.');
        }catch(error){setMessage(error instanceof Error?error.message:'Project block creation failed.');}
        return;
      }
      if (data.type === 'AQUACAD_PROJECT_BLOCK_INSERT') {
        const name=String(data.name||'').trim(),definition=blockDefinitions.find(item=>item.name.toLowerCase()===name.toLowerCase());
        const insertion=data.insertion as {x:number;y:number};
        const scale=Number(data.scale??1),rotation=Number(data.rotationDeg??0),targetLayer=String(data.layer||layer);
        if(!definition||!insertion||!Number.isFinite(insertion.x)||!Number.isFinite(insertion.y)||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setMessage('Saved project block could not be inserted. Check its name, insertion point, scale and rotation.');return;}
        try{
          const placed=instantiateBlock(definition,insertion,rotation,scale,scale,targetLayer);
          setShapes(current=>[...current,...placed.entities as Shape[]]);
          setBlockInstances(current=>[...current,placed.instance]);
          setMessage('Inserted saved project block "'+name+'" with '+placed.entities.length+' entities.');
        }catch(error){setMessage(error instanceof Error?error.message:'Project block insertion failed.');}
        return;
      }
      if (data.type === 'AQUACAD_BLOCK_INSERT') {
        const blockName=String(data.blockName||'').trim();
        const block=ENGINEERING_BLOCK_LIBRARY.find(item=>item.name===blockName);
        if(!block){setMessage('The requested engineering block is not in the project block library.');return;}
        setLibraryBlockName(block.name);
        setLibraryProperties({...block.defaultProperties});
        setLibraryPlacementActive(true);
        setRibbonTab('Insert');
        setMessage(block.name+' selected. Click the drawing to place it; calibrate the drawing first for true-scale placement.');
        return;
      }
      if (data.type === 'AQUACAD_PROPERTY') {
        const key=String(data.key||''),value=String(data.value||'ByLayer'),ids=Array.isArray(data.selectedIds)?data.selectedIds.map(String):[];
        const colors:Record<string,string>={Red:'#e53935',Yellow:'#fdd835',Green:'#43a047',Cyan:'#00acc1',Blue:'#1e88e5',Magenta:'#d81b60',White:'#ffffff'};
        const patch:Partial<Shape>={};
        if(key==='color')patch.color=value==='ByLayer'||value==='ByBlock'?undefined:colors[value];
        else if(key==='lineType')patch.lineType=value==='ByLayer'||value==='ByBlock'?undefined:value.toUpperCase();
        else if(key==='lineWeightMm'){const match=value.match(/([0-9]+(?:\.[0-9]+)?)/);patch.lineWeightMm=match?Number(match[1]):undefined;}
        else return;
        if(ids.length)setShapes(current=>current.map(shape=>ids.includes(shape.id)?{...shape,...patch}:shape));
        else setDrafting(current=>({...current,layers:current.layers.map(item=>item.name===(typeof data.currentLayer==='string'?data.currentLayer:layer)?{
          ...item,...(key==='color'?{color:patch.color||'#ffffff'}:{}),
          ...(key==='lineType'?{lineType:(patch.lineType||'CONTINUOUS') as 'CONTINUOUS'|'DASHED'|'CENTER'|'HIDDEN'|'PHANTOM'}:{}),
          ...(key==='lineWeightMm'?{lineWeightMm:patch.lineWeightMm||0.25}:{})
        }:item)}));
        setMessage(key+' updated in the OCCT drawing properties.');return;
      }
      if (data.type === 'AQUACAD_LAYERS_SYNC') {
        const incoming=Array.isArray(data.layers)?data.layers:[];
        setDrafting(current=>{const existing=new Map(current.layers.map(item=>[item.name,item])),template=current.layers[0];
          const layers=incoming.map((item:{name:string;color?:string;visible?:boolean;locked?:boolean})=>{const previous=existing.get(item.name)||template;return {...previous,name:item.name,color:item.color||previous.color,visible:item.visible!==false,locked:Boolean(item.locked)};});
          return {...current,layers:layers.length?layers:current.layers};});
        if(typeof data.currentLayer==='string'&&data.currentLayer.trim())setLayer(data.currentLayer);
        setMessage('V3 layer palette changes synchronized with the OCCT drawing. Save the drawing to persist the changes.');return;
      }
      if (data.type === 'AQUACAD_SETTING') {
        const enabled = Boolean(data.value);
        switch (String(data.key || '').toUpperCase()) {
          case 'GRID': setGridVisible(enabled); setMessage('Grid display ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'SNAP': setGridSnapEnabled(enabled); setMessage('Grid snap ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'OSNAP': setSnapEnabled(enabled); setMessage('Object snap ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'ORTHO': setOrthoEnabled(enabled); setMessage('Orthographic mode ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'POLAR': setPolarEnabled(enabled); setMessage('Polar tracking ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'ISO': setIsometricEnabled(enabled); setMessage('Isometric drafting ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'GIZMO': if (enabled) setView('3d'); setMessage('3D transform gizmo ' + (enabled ? 'enabled' : 'disabled') + '.'); break;
          case 'QP': setRibbonTab('Manage'); setMessage('Quick properties are available in the Manage workspace panel.'); break;
          default: setMessage(String(data.key || 'CAD setting') + ' toggled in the V3 shell; this display preference is not persisted by the project engine yet.');
        }
        return;
      }
if (data.type === 'AQUACAD_VIEWPORT_RECT') {
        const left = Number(data.left), top = Number(data.top), width = Number(data.width), height = Number(data.height);
        if ([left, top, width, height].every(Number.isFinite) && width > 0 && height > 0) {
          // The shell reports viewport coordinates in its own iframe. Convert them
          // into the parent CAD frame's coordinate space before positioning the viewport
          // surface; otherwise it can drift upward over the ribbon.
          const frameRect = v3FrameRef.current?.getBoundingClientRect();
          const shellRect = v3FrameRef.current?.parentElement?.getBoundingClientRect();
          const frameOffsetX = frameRect && shellRect ? frameRect.left - shellRect.left : 0;
          const frameOffsetY = frameRect && shellRect ? frameRect.top - shellRect.top : 0;
          setEngineViewport({ left: left + frameOffsetX, top: top + frameOffsetY, width, height });
        }
        return;
      }
      if (data.type === 'AQUACAD_VIEW_CHANGE') {
        const requestedView = String(data.view || 'TOP').toUpperCase();
        setView(requestedView === 'TOP' || requestedView === '2D' ? '2d' : '3d');
        setMessage('AquaCAD viewport changed to ' + requestedView + '.');
        return;
      }
      if (data.type === 'AQUACAD_COMMAND') {
        const id = String(data.id || '');
        const label = String(data.label || '');
        const definition = ALL_CAD_TOOL_REGISTRY.find(tool => tool.id === id) || findCadTool(label);
        if (!definition) {
          setMessage('CAD command "' + (label || id || 'unknown') + '" is not registered; no drawing operation was executed.');
          return;
        }
        const threeDEngineActions = new Set<CadToolAction>([
          'open-view','open-water-network','water-pipe','water-bend','water-tee',
          'water-reducer','water-valve','water-pump','water-tank','run-epanet',
          'import-epanet','export-epanet','export-dxf','export-pid','export-profile',
          'export-isometric','export-boq','clash-check','drawing-audit','save',
          'new-drawing','open-dxf',
        ]);
        // Resolve the OCCT route before applying the 3D-only guard. A ribbon
        // drawing pick must be allowed to switch the workspace into model-space
        // 2D; rejecting it while view is still 3D prevents the automatic switch
        // and leaves the OCCT canvas idle.
        const commandLabel = label || definition.label;
        const occtCommand = resolveOcctCadCommand(definition.action, commandLabel);
        const isOcct2DDrawingCommand = Boolean(
          occtCommand && isOcct2DCommandAction(definition.action, commandLabel)
        );
        if (view !== '2d' && !threeDEngineActions.has(definition.action) && !isOcct2DDrawingCommand) {
          setMessage((label || definition.label) + ' is a 2D drafting tool. Switch to Top / 2D view to run it through the OCCT drawing engine.');
          return;
        }
        // Dispatch 2D drawing commands directly to the active OCCT interpreter.
        // This avoids routing a ribbon pick through the legacy React fallback.
        if (occtCommand && isOcct2DCommandAction(definition.action, commandLabel)) {
          // A 2D ribbon pick must activate model space before forwarding the
          // command; otherwise a stale 3D view state sends it to the legacy
          // React drawing fallback while the OCCT canvas remains idle.
          if (view !== '2d') setView('2d');
          const frame = v3FrameRef.current?.contentWindow;
          if (!frame) {
            setMessage('AquaCAD OCCT viewport is not ready; command was not started.');
            return;
          }
          const commands=[occtCommand];
          if (definition.action === 'draw-circle') {
            const normalizedLabel = commandLabel.trim().toUpperCase().replace(/\s+/g, ' ');
            const circleOption = normalizedLabel.includes('2-POINT') ? '2P'
              : normalizedLabel.includes('3-POINT') ? '3P'
              : normalizedLabel.includes('CENTER DIAMETER') ? 'D' : '';
            if (circleOption) commands.push(circleOption);
          }
          const execute=(frame as Window & {__AQUACAD_OCCT_EXECUTE__?:(command:string)=>void}).__AQUACAD_OCCT_EXECUTE__;
          if(occtViewportReadyRef.current&&typeof execute==='function'){commands.forEach(command=>execute(command));setMessage('OCCT ' + occtCommand + ' command activated in the ready viewport.');}
          else {pendingOcctCommandsRef.current.push(...commands);frame.postMessage({type:'AQUACAD_OCCT_READY_REQUEST'},window.location.origin);setMessage('Waiting for the OCCT viewport; '+occtCommand+' queued.');}
          
          return;
        }
        executeCadAction(definition.action, commandLabel);
        return;
      }
      if (data.type === 'AQUACAD_INPUT') {
        const value=String(data.value||'').trim(),typed=value.split(/\\s+/)[0].toUpperCase();
        if(value&&view==='2d')v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_OCCT_COMMAND',text:value},window.location.origin);
        else if(value&&['QSAVE','SAVE'].includes(typed))executeCadAction('save','Save');
        else if(value&&['UNDO','REDO'].includes(typed))executeCadAction(typed.toLowerCase() as CadToolAction,typed);
        else if(value&&resolveOcct3DCommand(typed))setOcctCommandRequest({name:resolveOcct3DCommand(typed)!,token:++occtCommandCounter.current});
        else if(value){const tool=findCadTool(value);if(tool)executeCadAction(tool.action,tool.label);else setMessage('Command "'+typed+'" is not registered in the active CAD command set.');}
        return;
      }
      if (data.type === 'AQUACAD_IMPORT_REQUEST') {
        const format=String(data.format||'DXF').toUpperCase();
        if(format==='STEP'||format==='STL'){
          setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');
          setOcctCommandRequest({name:format.toLowerCase()==='step'?'import-step':'import-stl',token:++occtCommandCounter.current});
        }else if(format==='SVG')svgFileRef.current?.click();
        else if(format==='PDF')pdfFileRef.current?.click();
        else if(format==='IGES')igesFileRef.current?.click();
        else if(format==='DXF')fileRef.current?.click();
        else setMessage(format+' import is not available in this drawing workspace; no substitute file was loaded.');
        return;
      }
      if (data.type === 'AQUACAD_EXIT') {
        onExitWorkspace?.();
        return;
      }

    };
    window.addEventListener('message', onShellMessage);
    return () => window.removeEventListener('message', onShellMessage);
  }, [onExitWorkspace, message, mode, cadEngineMode, view, occtStepModels, shapes, selectedShapeIds, selectedWaterId, layer, drafting.layers, waterCad.components, projectId, units]);

  useEffect(() => {
    if (!shellMenu) return;
    const dismissOutsideMenu = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('[data-aquacad-menu-portal]')) return;
      setShellMenu(null);
      v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_MENU_DISMISS' }, window.location.origin);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setShellMenu(null);
      v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_MENU_DISMISS' }, window.location.origin);
    };
    document.addEventListener('pointerdown', dismissOutsideMenu, true);
    document.addEventListener('keydown', dismissOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutsideMenu, true);
      document.removeEventListener('keydown', dismissOnEscape, true);
    };
  }, [shellMenu]);

  useEffect(() => {
    v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message }, window.location.origin);
  }, [message]);

  const initialDataIdentity=projectId+':'+String(initialData?.drawingId??initialData?.documentId??(initialData?'loaded':'pending'));
  const lastLoadedInitialDataIdentityRef=useRef<string|null>(null);
  useEffect(() => {
    if(lastLoadedInitialDataIdentityRef.current===initialDataIdentity)return;
    lastLoadedInitialDataIdentityRef.current=initialDataIdentity;
    occtDocumentStoreRef.current=initialData?.occtDocumentStore;lastSyncedSelectionRef.current=null;
    setHistory(createHistory<Shape[]>(initialData?.shapes || []));
    if(!linkedEpanetInp.trim()) {
      setWaterCad(initialData?.waterCad ? { ...initialData.waterCad, horizontalCrs: initialData.waterCad.horizontalCrs ?? 'LOCAL_METRIC', horizontalUnits: initialData.waterCad.horizontalUnits ?? 'm' } : { schemaVersion: 1, units: 'm', verticalDatum: 'Project datum - confirm before design', horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' as const, components: [] });
      setHydraulicResults(initialData?.hydraulicResults || null);
      setHydraulicResultSeries(initialData?.hydraulicResultSeries || []);
      setHydraulicReport(initialData?.hydraulicReport || '');
      setHydraulicTimeIndex(0);
      setHydraulicOverlay(initialData?.hydraulicOverlay || null);
    }
    setTerrainGrid(initialData?.terrainGrid || null);
    setCadGisReference(initialData?.cadGisReference || null);
    setOcctStepModels(initialData?.occtStepModels || {a:null,b:null,active:'a'});
    setDrafting(createDraftingDocument(initialData?.drafting));
    setPaperLayouts(initialData?.paperLayouts || []);
    setBlockDefinitions(initialData?.blockDefinitions || []);
    setBlockInstances(initialData?.blockInstances || []);
    setLayerStates(initialData?.layerStates || []);
    setCadTables(initialData?.cadTables || []);
    setTableStyle(initialData?.tableStyle || {textHeightMm:2.5,borderWeightMm:0.18,headerBold:true});
    setAnnotationStyles(initialData?.annotationStyles || {textHeightMm:2.5,leaderTextHeightMm:2.5,leaderArrowSizeMm:2.5});
    const preferences = initialData?.cadPreferences || {};
    setSnapEnabled(preferences.snapEnabled ?? true);
    setGridVisible(preferences.gridVisible ?? true);
    setAnnotationsVisible(preferences.annotationsVisible ?? true);
    setShowLineweights(preferences.showLineweights ?? true);
    setSnapModes({ ...Object.fromEntries(RUNNING_SNAP_MODES.map(kind => [kind, true])), ...(preferences.snapModes || {}) });
    setOrthoEnabled(preferences.orthoEnabled ?? false);
    setPolarEnabled(preferences.polarEnabled ?? false);
    setPolarIncrement(preferences.polarIncrement ?? 15);
    setGridSnapEnabled(preferences.gridSnapEnabled ?? false);
    setIsometricEnabled(preferences.isometricEnabled ?? false);
    setIsoplane(preferences.isoplane || 'TOP');
    setGridSize(preferences.gridSize ?? 10);
    setPdfUnderlay(initialData?.pdfUnderlay || null);
    setEngineeringAudit(null);
    setDimensionStyle(initialData?.drafting?.dimensionStyle || DIMENSION_STYLES.ISO);
    setDraftTool('none');
    setAnnotationDraft([]);
    setSelectedWaterId('');
    setActiveWaterTool(null);
    setWaterDraft([]);
    setCalibratedMetresPerUnit(Number.isFinite(initialData?.calibratedMetresPerUnit) && initialData.calibratedMetresPerUnit > 0 ? initialData.calibratedMetresPerUnit : null);
    setViewBox(initialData?.viewport && [initialData.viewport.x, initialData.viewport.y, initialData.viewport.width, initialData.viewport.height].every(Number.isFinite)
      ? initialData.viewport : { x: 0, y: 0, width: WIDTH, height: HEIGHT });
    setDraft([]);
    setSelectedShapeId('');
    setSelectedShapeIds([]);
  }, [initialData,initialDataIdentity]);

  useEffect(() => {
    if (!cadGisZoomPendingRef.current || !cadGisReference || !shapes.length) return;
    const frame = v3FrameRef.current?.contentWindow;
    if (!frame) return;
    cadGisZoomPendingRef.current = false;
    const execute = (frame as Window & { __AQUACAD_OCCT_EXECUTE__?: (command: string) => void }).__AQUACAD_OCCT_EXECUTE__;
    if (occtViewportReadyRef.current && typeof execute === 'function') execute('ZE');
    else {
      pendingOcctCommandsRef.current.push('ZE');
      frame.postMessage({ type: 'AQUACAD_OCCT_READY_REQUEST' }, window.location.origin);
    }
  }, [cadGisReference, shapes.length, view]);

  const counts = useMemo(() => ({
    routes: shapes.filter(shape => shape.type === 'line' || shape.type === 'polyline').length,
    structures: shapes.filter(shape => shape.type === 'rect').length,
    circles: shapes.filter(shape => shape.type === 'circle').length,
  }), [shapes]);
  const commandMatches = useMemo(() => searchCadTools(commandLine, 7), [commandLine]);
  const activePaperLayout = paperLayouts.find(layout => layout.id === 'LAY-' + drafting.sheet.drawingNumber);
  const activePaperViewport = activePaperLayout?.viewports[0];

  function zoomToDrawingExtents() {
    try {
      const scale = calibratedMetresPerUnit || 1;
      const toDrawingPoint = (point: Point2D) => ({ x: point.x / scale, y: point.y / scale });
      const waterShapes = waterCad.components
        .filter(component => drafting.layers.find(item => item.name === waterLayerName(component.kind))?.visible !== false)
        .map(component => ({ type: 'polyline' as const, points: component.geometry.map(toDrawingPoint) }));
      const annotationShapes = drafting.annotations
        .filter(item => drafting.layers.find(layer => layer.name === item.layer)?.visible !== false)
        .reduce<CadViewportShape[]>((result, item) => {
          if (item.kind === 'linear' || item.kind === 'aligned') result.push({ type: 'line', points: [toDrawingPoint(item.a), toDrawingPoint(item.b)] });
          else if ('center' in item) result.push({ type: 'circle', points: [toDrawingPoint(item.center)], radius: item.radiusM / scale });
          else if ('vertex' in item) result.push({ type: 'polyline', points: [toDrawingPoint(item.vertex), toDrawingPoint(item.rayA), toDrawingPoint(item.rayB)] });
          else if ('points' in item) result.push({ type: 'polyline', points: item.points.map(toDrawingPoint) });
          else if ('at' in item) result.push({ type: 'polyline', points: [toDrawingPoint(item.at), toDrawingPoint(item.at)] });
          return result;
        }, []);
      const fitShapes = [...visibleShapes, ...waterShapes, ...annotationShapes];
      const fitted = fitCadViewport(fitShapes, viewBox);
      setViewBox(fitted);
      setMessage(fitShapes.length ? 'Zoomed to drawing extents, including visible water-network and annotation geometry.' : 'The drawing is empty; viewport unchanged.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not fit drawing extents.');
    }
  }

  function resolveDraftPoint(svg: SVGSVGElement, raw: Point2D, cycleIndex = snapCycleIndex) {
    const objectSnap = findSnap(svg, raw, shapes, snapEnabled, waterCad, calibratedMetresPerUnit || 1, draft.length ? draft[draft.length - 1] : waterDraft.length ? waterDraft[waterDraft.length - 1] : undefined, new Set(Object.keys(snapModes).filter(kind => snapModes[kind])), cycleIndex);
    let point = objectSnap?.point || raw;
    const anchor = draft.length ? draft[draft.length - 1] : waterDraft.length ? waterDraft[waterDraft.length - 1] : null;
    if (!objectSnap && anchor && isometricEnabled) {
      point = snapToIsometricGrid(constrainToIsoplaneAxis(point, anchor, gridSize, isoplane), anchor, gridSize, isoplane);
    } else if (!objectSnap && gridSnapEnabled && gridSize > 0) {
      point = { x: Math.round(point.x / gridSize) * gridSize, y: Math.round(point.y / gridSize) * gridSize };
    }
    if (!objectSnap && anchor && !isometricEnabled && orthoEnabled) {
      const dx = point.x - anchor.x;
      const dy = point.y - anchor.y;
      point = Math.abs(dx) >= Math.abs(dy) ? { x: point.x, y: anchor.y } : { x: anchor.x, y: point.y };
    } else if (!objectSnap && anchor && !isometricEnabled && polarEnabled) {
      point = constrainPointToAngle(anchor, point, polarIncrement);
    }
    return { point, snapped: objectSnap };
  }

  function pointerPosition(event: React.PointerEvent<SVGSVGElement>) {
    const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
    const resolved = resolveDraftPoint(event.currentTarget, raw);
    return { raw, snapped: resolved.snapped, point: resolved.point };
  }

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (selectionRef.current && selectionRef.current.pointerId===event.pointerId) {
      const point=toSvgPoint(event.currentTarget,event.clientX,event.clientY);
      selectionRef.current.current=point; setSelectionBox({start:selectionRef.current.start,end:point}); return;
    }
    if (panRef.current && panRef.current.pointerId === event.pointerId) {
      const svg = event.currentTarget;
      const rect = svg.getBoundingClientRect();
      const start = panRef.current;
      const dx = (event.clientX - start.x) * start.viewBox.width / Math.max(rect.width, 1);
      const dy = (event.clientY - start.y) * start.viewBox.height / Math.max(rect.height, 1);
      setViewBox({ ...start.viewBox, x: start.viewBox.x - dx, y: start.viewBox.y - dy });
      return;
    }
    const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
    const previous = snapCursorRef.current;
    const moved = !previous || Math.hypot(raw.x - previous.x, raw.y - previous.y) > 0.5;
    const cycleIndex = moved ? 0 : snapCycleIndex;
    if (moved) setSnapCycleIndex(0);
    snapCursorRef.current = raw;
    const resolved = resolveDraftPoint(event.currentTarget, raw, cycleIndex);
    setCursorPoint(resolved.point);
    setGripTargetPoint(resolved.point);
    setSnapMarker(resolved.snapped);
  }

  function handlePointerLeave() {
    if (!panRef.current) setSnapMarker(null);
    snapCursorRef.current = null;
    setSnapCycleIndex(0);
    setCursorPoint(null);
  }

  function handleCanvasClick(event: React.MouseEvent<SVGSVGElement>) {
    if (suppressSelectionClick.current) { suppressSelectionClick.current=false; return; }
    if (panRef.current || panMode) return;
    if(pointInquiryActive){
      const raw=toSvgPoint(event.currentTarget,event.clientX,event.clientY),point=resolveDraftPoint(event.currentTarget,raw).point,result=identifyCadPoint(point,shapes as Shape[],0.02);
      setMessage(result?'ID Point: entity '+result.entityId+' · layer '+result.layer+' · X '+result.nearest.x.toFixed(3)+' · Y '+result.nearest.y.toFixed(3)+' · distance '+result.distance.toFixed(4):'ID Point: no entity within 0.02 drawing units at X '+point.x.toFixed(3)+', Y '+point.y.toFixed(3)+'.');setPointInquiryActive(false);return;
    }
    if (draftTool !== 'none') {
      const annotationLayer = draftTool === 'dimension' ? 'DIMENSIONS' : draftTool === 'text' ? 'TEXT' : 'ANNOTATION';
      if (drafting.layers.find(item => item.name === annotationLayer)?.locked) { setMessage('The annotation layer is locked. Unlock it before placing this annotation.'); return; }
      const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
      const point = resolveDraftPoint(event.currentTarget, raw).point;
      const metres = { x: point.x * (calibratedMetresPerUnit || 1), y: point.y * (calibratedMetresPerUnit || 1) };
      if (draftTool === 'text') {
        const item: DraftAnnotation = { id: makeId(), kind: 'text', layer: 'TEXT', at: metres, text: annotationText || 'Note', heightMm: annotationStyles.textHeightMm, rotationDeg: isometricEnabled ? isoplaneTextRotationDeg(isoplane) : 0 };
        setDrafting(current => ({ ...current, annotations: [...current.annotations, item] }));
        setDraftTool('none'); setAnnotationDraft([]);
        setMessage('Text annotation placed.'); return;
      }
      const next = [...annotationDraft, metres];
      const requiredPoints = draftTool === 'dimension' && ['angular','radius','diameter','ordinate'].includes(dimensionKind) ? 3 : draftTool === 'dimension' && ['baseline','chain'].includes(dimensionKind) ? 4 : 2;
      if (next.length < requiredPoints) { setAnnotationDraft(next); setMessage('Point ' + next.length + ' set. Choose point ' + (next.length + 1) + ' of ' + requiredPoints + '.'); return; }
      if (draftTool === 'dimension') {
        try {
          const scale = calibratedMetresPerUnit || 1;
          if (dimensionKind === 'linear' || dimensionKind === 'aligned') {
            const item = dimensionKind === 'linear' ? makeLinearDimension(makeId(), next[0], next[1], dimensionOffset * scale, 'DIMENSIONS', dimensionStyle.precision) : makeAlignedDimension(makeId(), next[0], next[1], dimensionOffset * scale, 'DIMENSIONS', dimensionStyle.precision);
            const measured = dimensionKind === 'linear' ? Math.abs(next[1].x-next[0].x) : Math.hypot(next[1].x-next[0].x,next[1].y-next[0].y);
            item.textOverride = formatStyledDimension(measured, dimensionStyle);
            if (isometricEnabled) item.textRotationDeg = Math.atan2(next[1].y-next[0].y,next[1].x-next[0].x)*180/Math.PI;
            const anchorA = findAssociativeAnchor(next[0], shapes, 0.002, scale);
            const anchorB = findAssociativeAnchor(next[1], shapes, 0.002, scale);
            if (anchorA || anchorB) item.association = { a: anchorA, b: anchorB };
            setDrafting(current => ({ ...current, annotations: [...current.annotations, item] }));
          } else if (dimensionKind === 'angular') {
            const item: Extract<DraftAnnotation, { kind: 'angular' }> = { id: makeId(), kind: 'angular', layer: 'DIMENSIONS', vertex: next[0], rayA: next[1], rayB: next[2], offsetM: Math.max(0.001, Math.abs(dimensionOffset * scale)), precision: dimensionStyle.precision };
            const vertex = findAssociativeAnchor(next[0], shapes, 0.002, scale), rayA = findAssociativeAnchor(next[1], shapes, 0.002, scale), rayB = findAssociativeAnchor(next[2], shapes, 0.002, scale);
            if (vertex || rayA || rayB) item.association = { vertex, rayA, rayB };
            measureAngularDimension(item);
            setDrafting(current => ({ ...current, annotations: [...current.annotations, item] }));
            setMessage('Associative angular dimension placed. Snapped line/polyline vertices will update its angle when edited.');
            setDraftTool('none'); setAnnotationDraft([]); return;
          } else if (dimensionKind === 'radius' || dimensionKind === 'diameter') {
            const circleId = findAssociativeCircle(next[0], shapes, 0.002, scale);
            const item: DraftAnnotation = { id: makeId(), kind: 'radial', layer: 'DIMENSIONS', circleId, center: next[0], radiusM: Math.hypot(next[1].x-next[0].x, next[1].y-next[0].y), dimensionType: dimensionKind, leaderAngleRad: Math.atan2(next[2].y-next[0].y, next[2].x-next[0].x), precision: dimensionStyle.precision };
            setDrafting(current => ({ ...current, annotations: [...current.annotations, item] }));
            setMessage(circleId ? 'Associative circle dimension placed. Radius and diameter update when the circle changes.' : 'Radius/diameter dimension placed without an associative circle reference.');
            setDraftTool('none'); setAnnotationDraft([]); return;
          } else {
            const id = makeId(), graphics: Shape[] = [], pushLine = (a: Point2D, b: Point2D) => graphics.push({ id: makeId(), type: 'line', points: [{x:a.x/scale,y:a.y/scale},{x:b.x/scale,y:b.y/scale}], layer: 'DIMENSIONS' });
            let labelPoint: Point2D, label = '';
            if (dimensionKind === 'ordinate') {
              const offset = ordinateAxis === 'x' ? next[2].y-next[1].y : next[2].x-next[1].x;
              const g = calculateOrdinateDimension(next[0],next[1],ordinateAxis,offset);
              pushLine(g.originExtension.a,g.originExtension.b); pushLine(g.featureExtension.a,g.featureExtension.b); pushLine(g.dimensionLine.a,g.dimensionLine.b);
              labelPoint=g.labelPoint; label=formatStyledDimension(g.value,dimensionStyle);
            } else if (dimensionKind === 'baseline') {
              const offset = ordinateAxis === 'x' ? next[3].y-next[2].y : next[3].x-next[2].x;
              const dimensions = calculateBaselineDimensions(next[0],next.slice(1,3),offset,ordinateAxis);
              const notes: DraftAnnotation[] = [];
              dimensions.forEach((g,index) => {
                pushLine(g.originExtension.a,g.originExtension.b); pushLine(g.featureExtension.a,g.featureExtension.b); pushLine(g.dimensionLine.a,g.dimensionLine.b);
                notes.push({id:makeId(),kind:'text',layer:'DIMENSIONS',at:g.labelPoint,text:formatStyledDimension(g.value,dimensionStyle),heightMm:dimensionStyle.textHeightMm,rotationDeg:0});
              });
              setShapes(current => [...current,...graphics]); setDrafting(current => ({...current,annotations:[...current.annotations,...notes]}));
              setMessage('Baseline dimensions placed. Geometry is editable linework and text, not associative.');
              setDraftTool('none'); setAnnotationDraft([]); return;
            } else {
              const basePoints = next.slice(0,3), first=basePoints[0], second=basePoints[1];
              const dx=second.x-first.x,dy=second.y-first.y,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len;
              const offset=(next[3].x-first.x)*nx+(next[3].y-first.y)*ny;
              const lines=calculateChainDimensions(basePoints,offset);
              lines.forEach((line,index) => {
                pushLine(basePoints[index],line.a); pushLine(basePoints[index+1],line.b); pushLine(line.a,line.b);
                const midpoint={x:(line.a.x+line.b.x)/2,y:(line.a.y+line.b.y)/2};
                const value=Math.hypot(basePoints[index+1].x-basePoints[index].x,basePoints[index+1].y-basePoints[index].y);
                const note: DraftAnnotation={id:makeId(),kind:'text',layer:'DIMENSIONS',at:midpoint,text:formatStyledDimension(value,dimensionStyle),heightMm:dimensionStyle.textHeightMm,rotationDeg:0};
                setDrafting(current=>({...current,annotations:[...current.annotations,note]}));
              });
              setShapes(current => [...current,...graphics]);
              setMessage('Chain dimensions placed. Geometry is editable linework and text, not associative.');
              setDraftTool('none'); setAnnotationDraft([]); return;
            }
            setShapes(current => [...current,...graphics]);
            const note: DraftAnnotation = {id,kind:'text',layer:'DIMENSIONS',at:labelPoint,text:label,heightMm:dimensionStyle.textHeightMm,rotationDeg:0};
            setDrafting(current => ({...current,annotations:[...current.annotations,note]}));
          }
          setMessage(dimensionKind.charAt(0).toUpperCase()+dimensionKind.slice(1)+' dimension placed. Snapped line/polyline endpoints are associative and remeasure when their source vertices move; free-picked points remain fixed.');
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Dimension could not be placed.'); }
      } else {
        const item: DraftAnnotation = { id: makeId(), kind: 'leader', layer: 'ANNOTATION', points: next, text: annotationText || 'Note', textHeightMm: annotationStyles.leaderTextHeightMm, arrowSizeMm: annotationStyles.leaderArrowSizeMm };
        setDrafting(current => ({ ...current, annotations: [...current.annotations, item] }));
        setMessage('Leader annotation placed.');
      }
      setDraftTool('none'); setAnnotationDraft([]); return;
    }
    if (libraryPlacementActive) {
      const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
      const resolved = resolveDraftPoint(event.currentTarget, raw);
      insertEngineeringBlock(resolved.point);
      return;
    }
    if (activeWaterTool) {
      const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
      const resolved = resolveDraftPoint(event.currentTarget, raw);
      if (activeWaterTool === 'pipe') {
        const last = waterDraft[waterDraft.length - 1];
        if (last && Math.hypot(resolved.point.x - last.x, resolved.point.y - last.y) < 0.01) {
          setMessage('Route vertex is too close to the previous point. Choose a distinct point.');
          return;
        }
        const next = [...waterDraft, resolved.point];
        setWaterDraft(next);
        setMessage(next.length === 1 ? 'Pipe route started. Click additional route vertices, then choose Finish pipe route.' : next.length + ' route points set. Continue drawing or finish the route.');
        return;
      }
      commitWaterPlacement(activeWaterTool,[resolved.point]); return;
    }
    if (mode === 'select') {
      setLastSelectionWindow(null);
      const target = (event.target as SVGElement).closest('[data-shape-id], [data-water-id]') as SVGElement | null;
      const id = target?.getAttribute('data-shape-id') || '';
      const waterId = target?.getAttribute('data-water-id') || '';
      if (waterId) {
        setSelectedWaterId(waterId);
        setSelectedShapeId('');
        setSelectedShapeIds([]);
        setMessage('Water component selected. Edit its engineering properties in the component register.');
        return;
      }
      if (event.shiftKey && id) {
        setSelectedShapeIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
        setSelectedShapeId(id);
      } else {
        setSelectedShapeId(id);
        setSelectedShapeIds(id ? [id] : []);
      }
      setMessage(id ? 'Entity selected. Hold Shift to add/remove entities from the selection.' : 'No entity selected.');
      return;
    }
    if (drafting.layers.find(item => item.name === layer)?.locked) { setMessage('The current layer is locked. Choose an unlocked layer before drawing.'); return; }
    const raw = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
    const resolved = resolveDraftPoint(event.currentTarget, raw);
    const snapped = resolved.snapped;
    const point = resolved.point;

    if (mode === 'point') {
      setShapes(current=>[...current,{id:makeId(),type:'circle',points:[point],radius:Math.max(1,viewBox.width/1200),layer}]);
      setMode('select');setDraft([]);setMessage('POINT marker created on layer '+layer+'.');return;
    }
    if (mode === 'donut') {
      const next=[...draft,point];
      if(next.length<3){setDraft(next);setMessage('DONUT: centre and outer radius set. Choose the inner radius.');return;}
      const outer=Math.hypot(next[1].x-next[0].x,next[1].y-next[0].y),inner=Math.hypot(next[2].x-next[0].x,next[2].y-next[0].y);
      if(outer<=0||inner<=0||inner>=outer){setDraft([]);setMode('select');setMessage('DONUT requires a positive inner radius smaller than the outer radius.');return;}
      setShapes(current=>[...current,{id:makeId(),type:'circle',points:[next[0]],radius:outer,layer},{id:makeId(),type:'circle',points:[next[0]],radius:inner,layer}]);
      setDraft([]);setMode('select');setMessage('DONUT created with concentric inner and outer boundaries.');return;
    }
    if (mode === 'wipeout') {
      const next=[...draft,point];
      if(next.length<2){setDraft(next);setMessage('WIPEOUT: first corner set. Choose the opposite corner.');return;}
      setShapes(current=>[...current,{id:makeId(),type:'rect',points:[next[0],point],layer,fill:'#ffffff',fillOpacity:1}]);
      setDraft([]);setMode('select');setMessage('WIPEOUT mask created. It covers underlying geometry in this drawing view.');return;
    }
    if (mode === 'circle') {
      const next=[...draft,point];
      const required=circleMethod==='three-point'?3:2;
      if(next.length<required){setDraft(next);setMessage('Circle '+circleMethod+': point '+next.length+' set. Choose point '+(next.length+1)+' of '+required+'.');return;}
      try{
        const id=makeId();
        const circle=circleMethod==='three-point'?circleFromThreePoints(next[0],next[1],next[2],id,layer)
          :circleMethod==='two-point'?circleFromDiameter(next[0],next[1],id,layer)
          :circleMethod==='center-diameter'?circleFromCenterDiameter(next[0],next[1],id,layer)
          :circleFromCenterRadius(next[0],next[1],id,layer);
        setShapes(current=>[...current,circle]);setDraft([]);setMode('select');
        setMessage('Circle created using '+circleMethod+'. Radius '+formatLength(circle.radius)+', diameter '+formatLength(circle.radius*2)+'.');
      }catch(error){setDraft([]);setMode('select');setMessage(error instanceof Error?error.message:'Circle construction failed.');}
      return;
    }
    if (mode === 'ellipse') {
      const next=[...draft,point];
      const required=ellipseMethod==='axis-endpoints'?3:2;
      if(next.length<required){setDraft(next);setMessage('Ellipse '+ellipseMethod+': point '+next.length+' set. Choose point '+(next.length+1)+' of '+required+'.');return;}
      try{const ellipse=ellipseMethod==='axis-endpoints'?ellipseFromAxisEndpoints(next[0],next[1],next[2],makeId(),layer):ellipseFromBounds(next[0],next[1],makeId(),layer);setShapes(current=>[...current,ellipse]);setDraft([]);setMode('select');setMessage('Ellipse created as a closed segmented polyline on layer '+layer+'.');}
      catch(error){setDraft([]);setMode('select');setMessage(error instanceof Error?error.message:'Ellipse construction failed.');}
      return;
    }
    if (mode === 'arc') {
      const next=[...draft,point];
      const required=arcMethod==='three-point'?3:2;
      if(next.length<required){setDraft(next);setMessage('Arc '+arcMethod+': point '+next.length+' set. Choose point '+(next.length+1)+' of '+required+'.');return;}
      try{const arc=arcMethod==='three-point'?arcFromThreePoints(next[0],next[1],next[2],makeId(),layer):arcFromCenterStartAngle(next[0],next[1],arcSweepDegrees,makeId(),layer);setShapes(current=>[...current,arc]);setDraft([]);setMode('select');setMessage('Circular arc created with true bulge geometry on layer '+layer+'.');}
      catch(error){setDraft([]);setMode('select');setMessage(error instanceof Error?error.message:'Arc construction failed.');}
      return;
    }

    if(mode==='polygon') {
      if(!draft.length){setDraft([point]);setMessage('Polygon centre set. Pick a vertex to define its radius.');return;}
      const center=draft[0],radius=Math.hypot(point.x-center.x,point.y-center.y);
      if(radius<=1e-9){setMessage('Polygon radius must be greater than zero.');return;}
      const sides=Math.max(3,Math.min(128,Math.round(polygonSides)));
      const start=Math.atan2(point.y-center.y,point.x-center.x);
      const points=Array.from({length:sides},(_,index)=>({x:center.x+radius*Math.cos(start+index*2*Math.PI/sides),y:center.y+radius*Math.sin(start+index*2*Math.PI/sides)}));
      setShapes(current=>[...current,{id:makeId(),type:'polyline',points,closed:true,layer}]);
      setDraft([]);setMode('select');setMessage('Regular '+sides+'-sided polygon created on layer '+layer+'.');return;
    }
    if(mode==='revision-cloud') {
      if(!draft.length){setDraft([point]);setMessage('Revision cloud first corner set. Pick the opposite corner.');return;}
      const a=draft[0],b=point,left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
      const width=right-left,height=bottom-top;
      if(width<=1e-6||height<=1e-6){setMessage('Revision cloud requires two distinct opposite corners.');return;}
      const corners=[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}],amp=Math.min(width,height)/18,points:Point2D[]=[];
      for(let edge=0;edge<4;edge++){
        const start=corners[edge],end=corners[(edge+1)%4],dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy),count=Math.max(2,Math.round(len/(amp*3)));
        const nx=dy/len,ny=-dx/len;
        for(let scallop=0;scallop<count;scallop++)for(let step=0;step<8;step++){
          const local=step/8,t=(scallop+local)/count,bulge=amp*Math.sin(Math.PI*local);
          points.push({x:start.x+dx*t+nx*bulge,y:start.y+dy*t+ny*bulge});
        }
      }
      setShapes(current=>[...current,{id:makeId(),type:'polyline',points,closed:true,layer}]);
      setDraft([]);setMode('select');setMessage('Revision cloud boundary created with scalloped polyline geometry.');return;
    }
    if(mode==='spline') {
      setDraft(current=>[...current,point]);setMessage('Spline fit point '+(draft.length+1)+' added. Add more points or press Enter to finish.');return;
    }
    if (!draft.length) {
      setDraft([point]);
      setMessage(snapped ? 'Start point snapped to ' + snapped.kind + '.' : 'Start point set. Choose the next point.');
      return;
    }

    if (mode === 'polyline') {
      setDraft(current => [...current, point]);
      setMessage(snapped ? 'Vertex snapped to ' + snapped.kind + '.' : 'Polyline vertex added.');
      return;
    }

    setShapes(current => [...current, { id: makeId(), type: mode, points: [draft[0], point], layer }]);
    setDraft([]);
    setMode('select');
    setMessage(snapped ? 'Geometry created with endpoint snapped to ' + snapped.kind + '.' : 'Geometry created.');
  }

  function finishPolyline(close = false) {
    if (draft.length > 1) {
      const points = close && draft.length > 2 ? [...draft, { ...draft[0] }] : draft;
      setShapes(current => [...current, { id: makeId(), type: 'polyline', points, layer }]);
    }
    setDraft([]);
    setMode('select');
    setMessage(close ? 'Polyline closed.' : 'Polyline finished.');
  }

  function finishSpline() {
    if (draft.length < 3) { setMessage('A spline requires at least three fit points. Add more points or cancel.'); return; }
    const samples: Point2D[]=[];
    for(let i=0;i<draft.length-1;i++){
      const p0=draft[Math.max(0,i-1)],p1=draft[i],p2=draft[i+1],p3=draft[Math.min(draft.length-1,i+2)];
      for(let step=0;step<8;step++){
        const t=step/8,t2=t*t,t3=t2*t;
        samples.push({
          x:0.5*((2*p1.x)+(-p0.x+p2.x)*t+(2*p0.x-5*p1.x+4*p2.x-p3.x)*t2+(-p0.x+3*p1.x-3*p2.x+p3.x)*t3),
          y:0.5*((2*p1.y)+(-p0.y+p2.y)*t+(2*p0.y-5*p1.y+4*p2.y-p3.y)*t2+(-p0.y+3*p1.y-3*p2.y+p3.y)*t3),
        });
      }
    }
    samples.push(draft[draft.length-1]);
    setShapes(current=>[...current,{id:makeId(),type:'polyline',points:samples,layer}]);
    setDraft([]);setMode('select');setMessage('Spline created from '+draft.length+' fit points using a Catmull–Rom curve.');
  }

  async function importFile(file?: File) {
    if (!file) return;
    try {
      const text = await file.text();
      let importedShapes: Shape[] = [];
      let importedAnnotations: DraftAnnotation[] = [];
      let importedLayers: DraftLayer[] = [];
      let importedWaterComponents: WaterCadComponent[] = [];
      let importedBlockDefinitions: CadBlockDefinition[] = [];
      let importedBlockInstances: CadBlockInstance[] = [];
      let importedDraftingMetadata: { dimensionStyle?: DimensionStyle; sheet?: DraftingDocument['sheet']; sheets?: DraftingDocument['sheets']; standard?: DraftingDocument['standard'] } = {};
      if (file.name.toLowerCase().endsWith('.json')) {
        const data = JSON.parse(text).shapes;
        if (!Array.isArray(data) || !data.length) throw new Error('No supported drawing entities in this file.');
        importedShapes = data.map((shape: Shape) => ({ ...shape, id: makeId() }));
      } else {
        const imported = importDraftingDxf(text, calibratedMetresPerUnit ?? undefined, Number(drafting.sheet.scale.split(':')[1]) || 100);
        const baseStore=occtDocumentStoreRef.current??createOcct2DDocumentStore(shapes as any),baseParity=baseStore.parity??EMPTY_OCCT_CAD_PARITY_DATA,baseServices=baseStore.services??EMPTY_CAD_DOCUMENT_SERVICES;
        let importedXrefs=baseServices.xrefs;
        if(typeof imported.documentMetadata?.cadXrefsJson==='string'){try{const parsed=JSON.parse(imported.documentMetadata.cadXrefsJson);if(Array.isArray(parsed))importedXrefs=parsed;}catch{/* Keep existing XREF metadata if the exchange record is malformed. */}}
        occtDocumentStoreRef.current={...baseStore,services:{...baseServices,xrefs:importedXrefs},parity:{...baseParity,nativeDxf:{...(baseParity.nativeDxf??{}),['dxf-import-'+Date.now()]:imported.nativeDocument}}};
        if (!imported.shapes.length && !imported.annotations.length) throw new Error('The DXF contains no supported drawing geometry or annotations.');
        if (!calibratedMetresPerUnit && imported.metresPerDrawingUnit !== null) setCalibratedMetresPerUnit(imported.metresPerDrawingUnit);
        // Restore engineering records before assigning fresh drawing-entity IDs.
        // The DXF geometry remains editable while the original network IDs,
        // elevations, pipe specs, ports and EPANET properties are retained.
        importedWaterComponents = restoreWaterCadComponentsFromDxf(imported.shapes, imported.metresPerDrawingUnit ?? calibratedMetresPerUnit ?? 1);
        importedShapes = imported.shapes.map(shape => ({ ...shape, id: makeId() } as Shape));
        const blockDefinitionsJson = imported.documentMetadata?.cadBlockDefinitionsJson;
        const blockInstancesJson = imported.documentMetadata?.cadBlockInstancesJson;
        const dimensionStyleJson = imported.documentMetadata?.cadDimensionStyleJson;
        const sheetJson = imported.documentMetadata?.cadSheetJson;
        const sheetsJson = imported.documentMetadata?.cadSheetsJson;
        const standardValue = imported.documentMetadata?.cadDraftingStandard;
        const gisReferenceJson = imported.documentMetadata?.cadGisReferenceJson;
        if (typeof gisReferenceJson === 'string') {
          try {
            const parsed = JSON.parse(gisReferenceJson) as CadGisReference;
            if (parsed?.schemaVersion === 1 && typeof parsed.targetCrs === 'string' && Number.isFinite(parsed.originEastingM) && Number.isFinite(parsed.originNorthingM)) {
              cadGisZoomPendingRef.current = true;
              setCadGisReference(parsed);
              setCalibratedMetresPerUnit(1);
              setUnits('m');
              setWaterCad(current => ({ ...current, horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' }));
            }
          } catch { /* Ignore invalid optional georeference metadata; retain imported drawing geometry. */ }
        }
        if (typeof dimensionStyleJson === 'string') importedDraftingMetadata.dimensionStyle = JSON.parse(dimensionStyleJson) as DimensionStyle;
        if (typeof sheetJson === 'string') importedDraftingMetadata.sheet = JSON.parse(sheetJson) as DraftingDocument['sheet'];
        if (typeof sheetsJson === 'string') importedDraftingMetadata.sheets = JSON.parse(sheetsJson) as DraftingDocument['sheets'];
        if (typeof standardValue === 'string') importedDraftingMetadata.standard = standardValue as DraftingDocument['standard'];
        if (typeof blockDefinitionsJson === 'string') {
          const parsed = JSON.parse(blockDefinitionsJson);
          if (Array.isArray(parsed)) importedBlockDefinitions = parsed as CadBlockDefinition[];
        }
        if (typeof blockInstancesJson === 'string') {
          const parsed = JSON.parse(blockInstancesJson);
          if (Array.isArray(parsed)) importedBlockInstances = parsed as CadBlockInstance[];
        }
        // DXF creates fresh drawing IDs. Re-link each block instance to the
        // newly imported entities by the source IDs and persistent instance ID.
        const sourceToImportedId = new Map(importedShapes.filter(shape => shape.sourceEntityId).map(shape => [shape.sourceEntityId!, shape.id]));
        importedBlockInstances = importedBlockInstances.map(instance => ({
          ...instance,
          entityIds: importedShapes.filter(shape => shape.blockInstanceId === instance.id).map(shape => shape.id)
            .concat(instance.entityIds.map(id => sourceToImportedId.get(id)).filter((id): id is string => !!id))
            .filter((id, index, all) => all.indexOf(id) === index),
        }));
        if(importedBlockDefinitions.length||importedBlockInstances.length){
          const currentStore=occtDocumentStoreRef.current??createOcct2DDocumentStore(importedShapes as any),currentParity=currentStore.parity??EMPTY_OCCT_CAD_PARITY_DATA;
          const importedBlocks=Object.fromEntries(importedBlockDefinitions.map(definition=>[definition.name,definition.entities as any]));
          const parityDefinitions=Object.fromEntries(importedBlockDefinitions.map(definition=>[definition.id,{id:definition.id,name:definition.name,basePoint:{x:definition.basePoint.x,y:definition.basePoint.y,z:0},entityIds:definition.entities.map(entity=>entity.id),attributeDefinitions:(definition as any).attributeDefinitions??[],createdAt:definition.createdAt,updatedAt:definition.updatedAt,revision:definition.revision}]));
          const parityInstances=Object.fromEntries(importedBlockInstances.map(instance=>[instance.id,{id:instance.id,definitionId:instance.definitionId,insertion:{x:instance.insertion.x,y:instance.insertion.y,z:0},scale:{x:instance.scaleX,y:instance.scaleY,z:1},rotation:instance.rotationDeg*Math.PI/180,attributes:(instance as any).attributes??{}}]));
          occtDocumentStoreRef.current={...currentStore,blocks:{...(currentStore.blocks??{}),...importedBlocks},parity:{...currentParity,blockDefinitions:{...currentParity.blockDefinitions,...parityDefinitions},blockInstances:{...currentParity.blockInstances,...parityInstances}}};
        }
        const remapAnchor = (anchor?: {entityId:string;pointIndex:number}) => anchor ? { ...anchor, entityId: sourceToImportedId.get(anchor.entityId) || anchor.entityId } : undefined;
        importedAnnotations = imported.annotations.map(annotation => {
          if (annotation.kind === 'linear' || annotation.kind === 'aligned') return { ...annotation, association: annotation.association ? { a: remapAnchor(annotation.association.a), b: remapAnchor(annotation.association.b) } : undefined };
          if (annotation.kind === 'angular') return { ...annotation, association: annotation.association ? { vertex: remapAnchor(annotation.association.vertex), rayA: remapAnchor(annotation.association.rayA), rayB: remapAnchor(annotation.association.rayB) } : undefined };
          if (annotation.kind === 'radial' && annotation.circleId) return { ...annotation, circleId: sourceToImportedId.get(annotation.circleId) || annotation.circleId };
          return annotation;
        });
        importedLayers = imported.layers;
        if (imported.warnings.length) setMessage('DXF import review: ' + imported.warnings.join(' '));
      }

      if (importedLayers.length) {
        setDrafting(current => {
          const known = new Set(current.layers.map(item => item.name.toUpperCase()));
          const added = importedLayers.filter(item => !known.has(item.name.toUpperCase()));
          return { ...current, layers: [...current.layers, ...added], annotations: [...current.annotations, ...importedAnnotations],
            ...(importedDraftingMetadata.dimensionStyle ? { dimensionStyle: importedDraftingMetadata.dimensionStyle } : {}),
            ...(importedDraftingMetadata.sheet ? { sheet: importedDraftingMetadata.sheet } : {}),
            ...(importedDraftingMetadata.sheets ? { sheets: importedDraftingMetadata.sheets } : {}),
            ...(importedDraftingMetadata.standard ? { standard: importedDraftingMetadata.standard } : {}) };
        });
      } else if (importedAnnotations.length) {
        setDrafting(current => ({ ...current, annotations: [...current.annotations, ...importedAnnotations],
          ...(importedDraftingMetadata.dimensionStyle ? { dimensionStyle: importedDraftingMetadata.dimensionStyle } : {}),
          ...(importedDraftingMetadata.sheet ? { sheet: importedDraftingMetadata.sheet } : {}),
          ...(importedDraftingMetadata.sheets ? { sheets: importedDraftingMetadata.sheets } : {}),
          ...(importedDraftingMetadata.standard ? { standard: importedDraftingMetadata.standard } : {}) }));
      }

      if (importedWaterComponents.length) {
        setWaterCad(current => {
          const existing = new Set(current.components.map(component => component.id));
          const unique = importedWaterComponents.filter(component => !existing.has(component.id));
          return { ...current, components: [...current.components, ...unique] };
        });
      }
      if (importedBlockDefinitions.length) {
        setBlockDefinitions(current => [...current.filter(item => !importedBlockDefinitions.some(incoming => incoming.id === item.id)), ...importedBlockDefinitions]);
      }
      if (importedBlockInstances.length) {
        setBlockInstances(current => [...current.filter(item => !importedBlockInstances.some(incoming => incoming.id === item.id)), ...importedBlockInstances]);
      }
      if (importedShapes.length) {
        setShapes(current => [...current, ...importedShapes]);
        setMessage('Imported ' + importedShapes.length + ' editable drawing entities and restored ' + importedWaterComponents.length + ' water-network component records. OCCT will build the 2D geometry in the active drafting workspace.');
      } else {
        setMessage('Imported ' + importedAnnotations.length + ' text annotations. Save the project to persist them.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Drawing import failed.');
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function importSvgFile(file?:File) {
    if(!file)return;
    try { const imported=importSvgWireframe(await file.text(),layer); if(!imported.entities.length)throw new Error(imported.warnings.join(' ')); setShapes(current=>[...current,...imported.entities.map(entity=>({...entity,id:makeId()} as Shape))]); setMessage('Imported '+imported.entities.length+' SVG geometry entities. '+imported.warnings.join(' ')); }
    catch(error){setMessage(error instanceof Error?'SVG import failed: '+error.message:'SVG import failed.');}
    if(svgFileRef.current)svgFileRef.current.value='';
  }
  async function importPdfUnderlay(file?:File) {
    if(!file)return;
    try { if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf'))throw new Error('Choose a PDF document.'); const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('PDF could not be read.'));reader.onerror=()=>reject(new Error('PDF file read failed.'));reader.readAsDataURL(file);}); setPdfUnderlay({name:file.name,dataUrl}); setMessage('Attached PDF reference "'+file.name+'" to this project. Open PDF Reference to inspect it; PDF pages are retained as a reference and are not converted into editable CAD geometry.'); }
    catch(error){setMessage(error instanceof Error?error.message:'PDF attachment failed.');}
    if(pdfFileRef.current)pdfFileRef.current.value='';
  }
  async function importIgesFile(file?:File) {
    if(!file)return;
    try { const imported=importIgesWireframe(await file.text(),layer); if(!imported.entities.length)throw new Error(imported.warnings.join(' ')); setShapes(current=>[...current,...imported.entities.map(entity=>({...entity,id:makeId()} as Shape))]); setMessage('Imported '+imported.entities.length+' planar IGES wireframe entities. '+imported.warnings.join(' ')); }
    catch(error){setMessage(error instanceof Error?'IGES import failed: '+error.message:'IGES import failed.');}
    if(igesFileRef.current)igesFileRef.current.value='';
  }

  async function importGisDraft() {
    const candidates: Array<{ features: any[]; updatedAt: string; source: string }> = [];
    if (gisFeatures.length) candidates.push({ features: gisFeatures, updatedAt: gisUpdatedAt || '', source: 'project GIS document' });
    let localError = '';
    if (userId) {
      try {
        const localDrafts = await listLocalGisDrafts(userId, projectId);
        const newestLocal = localDrafts[0];
        const localFeatures = newestLocal?.data?.featureCollection?.features;
        if (Array.isArray(localFeatures) && localFeatures.length) candidates.push({ features: localFeatures, updatedAt: newestLocal.updatedAt, source: 'device-only GIS draft' });
      } catch (error) { localError = error instanceof Error ? error.message : 'Local GIS drafts could not be read.'; }
    }
    let cloudError = '';
    if (navigator.onLine) {
      try {
        const response = await api.get('/api/projects/' + projectId + '/gis-drafts');
        const drafts = response.data.drafts || [];
        const newest = drafts.slice().sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
        if (newest) {
          let savedData = newest.data;
          if (newest.storageMode === 'chunked') {
            const parts: string[] = [];
            for (let offset = 0; offset < Number(newest.chunkCount); offset += 4) {
              const page = await api.get('/api/projects/' + projectId + '/gis-drafts/' + newest.draftId + '/chunks?revisionId=' + encodeURIComponent(newest.revisionId) + '&offset=' + offset + '&limit=4');
              const chunks = page.data?.chunks || [];
              if (!chunks.length && offset < Number(newest.chunkCount)) throw new Error('The saved GIS draft is missing chunk ' + offset + '.');
              parts.push(...chunks.map((chunk: any) => String(chunk.payload || '')));
            }
            if (parts.length !== Number(newest.chunkCount)) throw new Error('The saved GIS draft is missing one or more chunks.');
            const serialized = parts.join('');
            if (new TextEncoder().encode(serialized).length !== Number(newest.totalBytes)) throw new Error('The saved GIS draft failed its stored-size check.');
            savedData = JSON.parse(serialized);
          }
          const cloudFeatures = savedData?.featureCollection?.features;
          if (Array.isArray(cloudFeatures) && cloudFeatures.length) candidates.push({ features: cloudFeatures, updatedAt: String(newest.updatedAt || ''), source: 'cloud GIS draft' });
        }
      } catch (error) { cloudError = error instanceof Error ? error.message : 'Cloud GIS drafts could not be loaded.'; }
    }
    candidates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const selectedSource = candidates[0];
    const sourceFeatures = selectedSource?.features || [];
    if (!sourceFeatures.length) {
      setMessage('No saved or locally backed-up GIS features were available to import.' + (cloudError ? ' Cloud: ' + cloudError : '') + (localError ? ' Local: ' + localError : ''));
      return;
    }
    setMessage('Using the latest available features from the ' + selectedSource.source + '…');
    const features = sourceFeatures.filter(feature =>
      ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(feature.geometry?.type)
    );
    if (!features.length) {
      setMessage('No supported saved GIS features were found. Save the GIS draft first, then retry CAD import.');
      return;
    }
    const geographicPairs = features.flatMap(feature => collectGisCoordinatePairs(feature.geometry.coordinates));
    if (!geographicPairs.length) {
      setMessage('The saved GIS draft contains no valid coordinate pairs to import.');
      return;
    }
    // CAD engineering geometry is metre-based. Reproject WGS 84 GIS features
    // into a project UTM CRS through the same PyQGIS/PROJ service used by GIS,
    // then translate them into a persisted local origin to keep coordinates small.
    const targetCrs = cadGisReference?.targetCrs || inferWgs84UtmEpsg(geographicPairs);
    setMessage('Reprojecting saved GIS features from EPSG:4326 to ' + targetCrs + ' before CAD import…');
    try {
      const transformed = await api.post('/api/gis/crs/transform', {
        sourceCrs: 'EPSG:4326', targetCrs, projectId,
        features: features.map(feature => ({ type: feature.geometry.type, coordinates: feature.geometry.coordinates }))
      });
      const projectedFeatures = transformed.data?.transformedFeatures;
      if (!Array.isArray(projectedFeatures) || projectedFeatures.length !== features.length) throw new Error('PyQGIS returned an incomplete GIS-to-CAD coordinate transformation.');
      const projectedPairs = projectedFeatures.flatMap((feature: any) => collectGisCoordinatePairs(feature.coordinates));
      if (!projectedPairs.length) throw new Error('The projected GIS dataset contains no valid coordinates.');
      const minE = Math.min(...projectedPairs.map(point => point[0]));
      const maxE = Math.max(...projectedPairs.map(point => point[0]));
      const minN = Math.min(...projectedPairs.map(point => point[1]));
      const maxN = Math.max(...projectedPairs.map(point => point[1]));
      const originEastingM = cadGisReference?.originEastingM ?? (minE + maxE) / 2;
      const originNorthingM = cadGisReference?.originNorthingM ?? (minN + maxN) / 2;
      const geographicBounds = geographicPairs.reduce((bounds, point) => ({ minLon: Math.min(bounds.minLon, point[0]), maxLon: Math.max(bounds.maxLon, point[0]), minLat: Math.min(bounds.minLat, point[1]), maxLat: Math.max(bounds.maxLat, point[1]) }), { minLon: Infinity, maxLon: -Infinity, minLat: Infinity, maxLat: -Infinity });
      const reference: CadGisReference = cadGisReference || {
        schemaVersion: 1, sourceCrs: 'EPSG:4326', targetCrs,
        originEastingM, originNorthingM,
        originLongitude: (geographicBounds.minLon + geographicBounds.maxLon) / 2,
        originLatitude: (geographicBounds.minLat + geographicBounds.maxLat) / 2,
        units: 'm',
      };
      const convert = (coordinate: number[]) => toCadLocalPoint(coordinate, reference);
      const added: Shape[] = [];
      const layerFor = (feature: any) => String(feature.properties?.category || 'GIS').toUpperCase().replace(/[^A-Z0-9_ -]/g, '_').slice(0, 64) || 'GIS';
      const addLine = (coords: unknown, layer: string, closed = false) => {
        if (!Array.isArray(coords)) return;
        const points = coords.filter((point: any) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))).map((point: number[]) => convert(point));
        if (points.length >= 2) added.push({ id: makeId(), type: 'polyline', points, layer, closed });
      };
      features.forEach((feature, index) => {
        const geometry = projectedFeatures[index];
        const layer = layerFor(feature);
        if (geometry.type === 'Point') {
          added.push({ id: makeId(), type: 'circle', points: [convert(geometry.coordinates)], radius: 0.15, layer });
        } else if (geometry.type === 'MultiPoint') {
          geometry.coordinates.forEach((point: number[]) => added.push({ id: makeId(), type: 'circle', points: [convert(point)], radius: 0.15, layer }));
        } else if (geometry.type === 'LineString') {
          addLine(geometry.coordinates, layer);
        } else if (geometry.type === 'MultiLineString') {
          geometry.coordinates.forEach((line: unknown) => addLine(line, layer));
        } else if (geometry.type === 'Polygon') {
          geometry.coordinates.forEach((ring: unknown) => addLine(ring, layer, true));
        } else if (geometry.type === 'MultiPolygon') {
          geometry.coordinates.forEach((polygon: unknown) => { if (Array.isArray(polygon)) polygon.forEach((ring: unknown) => addLine(ring, layer, true)); });
        }
      });
      if (!added.length) throw new Error('The saved GIS draft contains no CAD-compatible points or lines.');
      setShapes(current => [...current, ...added]);
      cadGisZoomPendingRef.current = true;
      setView('2d');
      setCadGisReference(reference);
      setCalibratedMetresPerUnit(1);
      setUnits('m');
      setWaterCad(current => ({ ...current, horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' }));
      setMessage('Imported ' + added.length + ' CAD elements in true metre coordinates. GIS CRS: EPSG:4326 → ' + targetCrs + '; CAD origin: E ' + originEastingM.toFixed(3) + ' m, N ' + originNorthingM.toFixed(3) + ' m. The project georeference is saved with the drawing.');
    } catch (error) {
      setMessage(error instanceof Error ? 'GIS-to-CAD import stopped: ' + error.message : 'GIS-to-CAD coordinate transformation failed. No normalized-scale substitute was imported.');
    }
  }

  const selectedWaterComponent = waterCad.components.find(component => component.id === selectedWaterId) || null;
  function addWaterComponent(kind: WaterComponentKind) {
    if (!calibratedMetresPerUnit || calibratedMetresPerUnit <= 0) {
      setMessage('Calibrate the CAD drawing from a verified known length before placing water-engineering objects in metre coordinates.');
      return;
    }
    setActiveWaterTool(kind);
    setWaterDraft([]);
    setMode('select');
    setMessage(kind === 'pipe' ? 'Click the pipe start, any intermediate route vertices and its end point. Finish the route when ready; object snapping is active.' : 'Click the placement point for the ' + kind + '. Object snapping is active.');
  }
  function commitWaterPlacement(kind: WaterComponentKind, points: Point2D[]) {
    const prefix: Record<WaterComponentKind,string> = { pipe:'P', bend:'B', tee:'T', reducer:'RED', valve:'V', pump:'PU', tank:'TK', chamber:'CH', hydrant:'HYD', meter:'M', 'air-valve':'AV', washout:'WO', reservoir:'RES', source:'SRC', junction:'J' };
    let serial = 1;
    let id = prefix[kind] + '-' + String(serial).padStart(3, '0');
    while (waterCad.components.some(item => item.id === id)) {
      serial += 1;
      id = prefix[kind] + '-' + String(serial).padStart(3, '0');
    }
    const metres = points.map(point => ({ x: point.x * calibratedMetresPerUnit!, y: point.y * calibratedMetresPerUnit! }));
    const component = createWaterComponent(kind, id, metres[0].x, metres[0].y);
    component.geometry = kind === 'pipe' ? metres : [{ ...metres[0] }];
    setWaterCad(current => ({ ...current, components: [...current.components, component] }));
    setSelectedWaterId(id);
    setActiveWaterTool(null);
    setWaterDraft([]);
    setMessage(id + ' placed using calibrated drawing scale. Confirm surveyed elevations and engineering properties.');
  }
  function updateWaterProperties(patch: Partial<WaterCadComponent['properties']>) {
    if (!selectedWaterId) return;
    setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, properties: { ...item.properties, ...patch } } : item) }));
  }

  const selectedShape: SelectedShape = shapes.find(shape => shape.id === selectedShapeId) || null;
  const selectedShapes = shapes.filter(shape => selectedShapeIds.includes(shape.id));

  function placeRadialDimensionFromSelection(kind: 'radius' | 'diameter') {
    if (!selectedShape || selectedShape.type !== 'circle') return false;
    const scale = calibratedMetresPerUnit || 1;
    const centre = { x: selectedShape.points[0].x * scale, y: selectedShape.points[0].y * scale };
    const radiusM = (selectedShape.radius || 0) * scale;
    if (!Number.isFinite(radiusM) || radiusM <= 1e-9) {
      setMessage('Cannot dimension this circle: its radius is zero or invalid.');
      return true;
    }
    if (drafting.layers.find(item => item.name === 'DIMENSIONS')?.locked) {
      setMessage('The DIMENSIONS layer is locked. Unlock it before placing this dimension.');
      return true;
    }
    try {
      const edge = { x: centre.x + radiusM, y: centre.y };
      const offsetM = Math.max(radiusM * 0.35, Math.abs(dimensionOffset * scale), 0.01);
      const leaderPoint = { x: centre.x + (radiusM + offsetM) * Math.cos(-Math.PI / 4), y: centre.y + (radiusM + offsetM) * Math.sin(-Math.PI / 4) };
      const geometry = kind === 'radius'
        ? calculateRadiusDimension(centre, edge, leaderPoint)
        : calculateDiameterDimension(centre, edge, leaderPoint);
      const graphics: Shape[] = [];
      const pushLine = (a: Point2D, b: Point2D) => graphics.push({
        id: makeId(), type: 'line',
        points: [{ x: a.x / scale, y: a.y / scale }, { x: b.x / scale, y: b.y / scale }],
        layer: 'DIMENSIONS'
      });
      geometry.centerMark.forEach(line => pushLine(line.a, line.b));
      pushLine(geometry.leader.a, geometry.leader.b);
      if (kind === 'diameter') pushLine(edge, { x: centre.x - radiusM, y: centre.y });
      const value = kind === 'radius' ? radiusM : radiusM * 2;
      const annotation: DraftAnnotation = {
        id: makeId(), kind: 'text', layer: 'DIMENSIONS', at: geometry.labelPoint,
        text: (kind === 'radius' ? 'R ' : 'Ø ') + formatStyledDimension(value, dimensionStyle),
        heightMm: dimensionStyle.textHeightMm, rotationDeg: 0
      };
      setShapes(current => [...current, ...graphics]);
      setDrafting(current => ({ ...current, annotations: [...current.annotations, annotation] }));
      setDraftTool('none');
      setAnnotationDraft([]);
      setMessage((kind === 'radius' ? 'Radius' : 'Diameter') + ' dimension placed from selected circle. The measured value is captured as editable drawing geometry.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Radial dimension could not be placed.');
    }
    return true;
  }

  function previewDrawing(next: Shape[], label: string) {
    if (selectedShapes.some(shape => drafting.layers.find(item => item.name === shape.layer)?.locked)) { setMessage('Selection includes locked-layer entities. Unlock the layer before modifying them.'); return; }
    setPreviewShapes(next);
    setMessage(label + ' preview ready. Apply preview to commit, or cancel it.');
  }
  function commitPreview() {
    if (!previewShapes) return;
    setShapes(previewShapes);
    setPreviewShapes(null);
    setMessage('Preview committed to the drawing.');
  }

  function updateSelected(patch: Partial<Shape>) {
    if (!selectedShapeId) return;
    if (drafting.layers.find(item => item.name === selectedShape?.layer)?.locked) { setMessage('This layer is locked. Unlock it before editing entities.'); return; }
    setShapes(rows => rows.map(shape => shape.id === selectedShapeId ? { ...shape, ...patch } : shape));
  }

  function calibrateSelectedLine() {
    if (!selectedShape || selectedShape.type !== 'line') return;
    const drawingLength = Math.hypot(selectedShape.points[1].x - selectedShape.points[0].x, selectedShape.points[1].y - selectedShape.points[0].y);
    if (!Number.isFinite(drawingLength) || drawingLength <= 0) {
      setMessage('A zero-length line cannot be used for scale calibration.');
      return;
    }
    const entered = window.prompt('Enter the verified real-world length of this selected line in metres. Do not estimate.');
    if (entered === null) return;
    const knownLength = Number(entered);
    if (!Number.isFinite(knownLength) || knownLength <= 0) {
      setMessage('Calibration cancelled: enter a positive, verified length in metres.');
      return;
    }
    setCalibratedMetresPerUnit(knownLength / drawingLength);
    setMessage('Drawing calibrated from the selected line. Measurements now use the verified metre scale.');
  }

  function deleteSelectedShape() {
    const ids = selectedShapeIds.length ? selectedShapeIds : selectedShape ? [selectedShape.id] : [];
    if (!ids.length) return;
    const selected = shapes.filter(shape => ids.includes(shape.id));
    if (selected.some(shape => drafting.layers.find(item => item.name === shape.layer)?.locked)) {
      setMessage('Selection includes locked-layer entities. Unlock those layers before deleting.');
      return;
    }
    if (!window.confirm('Delete ' + ids.length + ' selected CAD entity/entities?')) return;
    setShapes(rows => rows.filter(shape => !ids.includes(shape.id)));
    setSelectedShapeId('');
    setSelectedShapeIds([]);
    setMessage(ids.length + ' selected CAD entity/entities deleted.');
  }

  function selectSimilarByType() {
    if (!selectedShape) { setMessage('Select an entity first.'); return; }
    const ids = shapes.filter(shape => shape.type === selectedShape.type &&
      drafting.layers.find(item => item.name === shape.layer)?.visible !== false).map(shape => shape.id);
    setSelectedShapeIds(ids);
    setSelectedShapeId(selectedShape.id);
    setMessage('Selected ' + ids.length + ' visible ' + selectedShape.type.toUpperCase() + ' entities.');
  }

  function selectSimilarByLayer() {
    if (!selectedShape) { setMessage('Select an entity first.'); return; }
    const targetLayer = selectedShape.layer;
    const ids = shapes.filter(shape => shape.layer === targetLayer &&
      drafting.layers.find(item => item.name === shape.layer)?.visible !== false).map(shape => shape.id);
    setSelectedShapeIds(ids);
    setSelectedShapeId(selectedShape.id);
    setMessage('Selected ' + ids.length + ' visible entities on layer ' + targetLayer + '.');
  }

  function insertEngineeringBlock(atDrawingPoint?: Point2D) {
    if (!calibratedMetresPerUnit) { setMessage('Calibrate the drawing from a verified real length before inserting engineering objects at true scale.'); return; }
    try {
      const block = getEngineeringBlock(libraryBlockName);
      const placement = atDrawingPoint || { x: viewBox.x + viewBox.width / 2, y: viewBox.y + viewBox.height / 2 };
      const atMetres = { x: placement.x * calibratedMetresPerUnit, y: placement.y * calibratedMetresPerUnit };
      const targetLayer = block.category === 'valve' ? 'WATER_VALVE' : block.category === 'structure' ? 'WATER_STRUCTURE' : block.category === 'pipework' ? 'WATER_PIPE' : 'WATER_FITTING';
      const insert: BlockInsert = { blockName: block.name, at: { x: atMetres.x * 1000, y: atMetres.y * 1000 }, rotationDeg: libraryRotationDeg, scaleX: 1, scaleY: 1, layer: targetLayer, properties: { ...block.defaultProperties, ...libraryProperties } };
      const primitives = instantiateEngineeringBlock(insert);
      const toDrawing = (point: { x: number; y: number }) => ({ x: point.x / 1000 / calibratedMetresPerUnit, y: point.y / 1000 / calibratedMetresPerUnit });
      const newShapes: Shape[] = primitives.map(primitive => {
        if (primitive.kind === 'line') return { id: makeId(), type: 'line', points: [toDrawing(primitive.a), toDrawing(primitive.b)], layer: targetLayer };
        if (primitive.kind === 'circle') return { id: makeId(), type: 'circle', points: [toDrawing(primitive.center)], radius: primitive.radius / 1000 / calibratedMetresPerUnit, layer: targetLayer };
        return { id: makeId(), type: 'polyline', points: primitive.points.map(toDrawing), layer: targetLayer };
      });
      setShapes(current => [...current, ...newShapes]);
      if (block.waterKind && block.name !== 'PIPE_BREAK') {
        const id = block.name + '-' + makeId();
        const component = createWaterComponent(block.waterKind, id, atMetres.x, atMetres.y);
        component.properties = { ...component.properties, ...insert.properties, rotationDeg: libraryRotationDeg };
        const transformedPorts = instantiateEngineeringPorts(insert, block);
        if (transformedPorts.length) {
          component.customPorts = transformedPorts.map((port,index) => ({
            id: port.id,
            point: { x: port.point.x / 1000, y: port.point.y / 1000 },
            role: block.waterKind === 'tee' ? (index === 2 ? 'branch' : 'run')
              : ['tank','reservoir','chamber','hydrant'].includes(block.waterKind || '') ? 'node'
              : /branch|drain/i.test(port.id) ? 'branch'
              : index === 0 ? 'inlet' : 'outlet',
            diameterMm: port.nominalDiameterMm ?? (Number(insert.properties.nominalDiameterMm ?? component.properties.nominalDiameterMm) || undefined),
          }));
        }
        setWaterCad(current => ({ ...current, components: [...current.components, component] }));
        setSelectedWaterId(id);
      }
      setLibraryPlacementActive(false);
      setMessage(block.name + ' inserted at calibrated scale and ' + libraryRotationDeg + '° rotation. Review position, orientation and engineering properties before design use.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Engineering object could not be inserted.'); }
  }

  function createOrRefreshPaperLayout() {
    if (!calibratedMetresPerUnit) { setMessage('Calibrate the drawing before creating a scaled paper-space viewport.'); return; }
    const dimensions = sheetDimensionsMm(drafting.sheet);
    const viewportWidthMm = dimensions.widthMm - 40;
    const viewportHeightMm = dimensions.heightMm - 80;
    if (viewportWidthMm <= 0 || viewportHeightMm <= 0) { setMessage('The selected sheet is too small for the default paper-space viewport.'); return; }
    try {
      const scaleDenominator = fitViewportScale(viewBox.width * calibratedMetresPerUnit, viewBox.height * calibratedMetresPerUnit, viewportWidthMm, viewportHeightMm, [20,25,50,75,100,150,200,250,500,1000,2000,5000]);
      const layoutId = 'LAY-' + drafting.sheet.drawingNumber;
      const layout: PaperLayout = {
        id: layoutId, name: drafting.sheet.title, sheetSize: drafting.sheet.size, widthMm: dimensions.widthMm, heightMm: dimensions.heightMm, orientation: drafting.sheet.orientation,
        printableMarginMm: 10, plotScale: '1:1',
        viewports: [{ id: 'VP-' + drafting.sheet.drawingNumber, name: 'Main model viewport', xMm: 20, yMm: 20, widthMm: viewportWidthMm, heightMm: viewportHeightMm, modelCenter: { x: (viewBox.x + viewBox.width / 2) * calibratedMetresPerUnit, y: (viewBox.y + viewBox.height / 2) * calibratedMetresPerUnit }, scaleDenominator, rotationDeg: 0, locked: true, visible: true }],
      };
      const issues = validatePaperLayout(layout);
      if (issues.length) { setMessage('Paper-space layout could not be created: ' + issues.join(' ')); return; }
      setPaperLayouts(current => [...current.filter(item => item.id !== layoutId), layout]);
      setMessage('Paper-space layout created for ' + drafting.sheet.drawingNumber + ' with a locked 1:' + scaleDenominator + ' model viewport. Save the drawing to persist it.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Paper-space layout could not be created.'); }
  }
  function updatePaperViewport(patch: Partial<PaperLayout['viewports'][number]>) {
    const layoutId = 'LAY-' + drafting.sheet.drawingNumber;
    setPaperLayouts(current => current.map(layout => layout.id === layoutId
      ? { ...layout, viewports: layout.viewports.map((viewport,index) => index === 0 ? { ...viewport, ...patch } : viewport) }
      : layout));
  }
  function runEngineeringAudit() {
    const result = auditEngineeringDrawing({ drafting: { ...drafting, dimensionStyle }, waterCad, shapes, metresPerDrawingUnit: calibratedMetresPerUnit, paperLayouts, layerStandard: layerTemplate, dimensionStyle });
    setEngineeringAudit(result);
    setMessage('Engineering drawing audit completed: ' + result.status + ' · ' + result.errors + ' errors · ' + result.warnings + ' warnings.');
  }
  async function importTerrainGridFile(file?: File) {
    if (!file) return;
    try {
      const grid = JSON.parse(await file.text()) as TerrainGrid;
      if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height) || !Array.isArray(grid.elevationsM) || !grid.crs || !grid.verticalDatum) throw new Error('Terrain JSON must include width, height, origin, cell sizes, elevationsM, crs and verticalDatum.');
      sampleTerrainElevation(grid,grid.originX,grid.originY);
      setTerrainGrid(grid);
      setMessage('Terrain grid loaded: ' + grid.width + ' × ' + grid.height + ' cells · ' + grid.crs + ' · vertical datum ' + grid.verticalDatum + '. Save the drawing to persist it.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Terrain import failed.'); }
    if (terrainFileRef.current) terrainFileRef.current.value = '';
  }

  async function fetchTerrainSurfaceFromGis() {
    if (!gisFeatures.length) { setMessage('Save GIS features first, then fetch their terrain surface here.'); return; }
    const points: number[][] = [];
    const collect = (value: any): void => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        if (Number.isFinite(value[0]) && Number.isFinite(value[1])) points.push(value);
        return;
      }
      value.forEach(collect);
    };
    gisFeatures.forEach(feature => collect(feature.geometry?.coordinates ?? feature.coordinates));
    const valid = points.filter(point => Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90);
    if (!valid.length) { setMessage('The saved GIS draft has no valid geographic coordinates for DEM clipping.'); return; }
    const bbox = {
      west: Math.min(...valid.map(point => point[0])) - 0.002,
      south: Math.min(...valid.map(point => point[1])) - 0.002,
      east: Math.max(...valid.map(point => point[0])) + 0.002,
      north: Math.max(...valid.map(point => point[1])) + 0.002,
    };
    setTerrainTransferBusy(true);
    setMessage('Requesting a project-clipped DEM grid from PyQGIS…');
    try {
      const response = await api.post('/api/projects/' + projectId + '/gis-terrain/grid', { bbox, maxDimension: 64 });
      const grid = response.data?.grid as TerrainGrid;
      if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height) || !Array.isArray(grid.elevationsM) || !grid.crs || !grid.verticalDatum) throw new Error('PyQGIS returned an incomplete terrain grid.');
      sampleTerrainElevation(grid, grid.originX, grid.originY);
      setTerrainGrid(grid);
      await onSave({
        shapes, waterCad, terrainGrid: grid, cadGisReference, cadPreferences: { snapEnabled, gridVisible, annotationsVisible, showLineweights, snapModes, orthoEnabled, polarEnabled, polarIncrement, gridSnapEnabled, isometricEnabled, isoplane, gridSize }, occtStepModels, hydraulicResults, hydraulicResultSeries, hydraulicReport, hydraulicOverlay,
        drafting: { ...drafting, dimensionStyle }, blockDefinitions, blockInstances, layerStates, cadTables, tableStyle, annotationStyles, pdfUnderlay, paperLayouts, units, schemaVersion: 1,
        coordinateSystem: calibratedMetresPerUnit ? 'calibrated-local-grid' : 'legacy-unscaled-drawing-units',
        calibratedMetresPerUnit, viewport: viewBox, format: 'RayanAqua CAD v3', updatedAt: new Date().toISOString(),
      });
      setMessage('PyQGIS DEM surface saved into this CAD drawing: ' + grid.width + ' × ' + grid.height + ' samples · ' + grid.crs + ' · ' + grid.verticalDatum + '. Terrain alignment still requires matching network CRS, metre units and vertical datum.');
    } catch (error) {
      setMessage(error instanceof Error ? 'CAD terrain acquisition failed: ' + error.message : 'CAD terrain acquisition failed.');
    } finally {
      setTerrainTransferBusy(false);
    }
  }

  async function importEpanetFile(file?: File, mode: 'replace'|'merge' = 'replace') {
    if (!file) return;
    try {
      if (mode==='replace' && waterCad.components.length && !window.confirm('Replace the current water CAD network with this EPANET model? CAD-only fittings and annotations in the water network will not be retained.')) return;
      const imported = importEpanetInp(await file.text());
      const nextDocument=mode==='merge'?mergeEpanetRoundTrip(waterCad,imported.document):imported.document;
      setWaterCad(nextDocument);
      setHydraulicResults(null);
      setHydraulicResultSeries([]);
      setHydraulicReport('');
      setHydraulicTimeIndex(0);
      setHydraulicOverlay(null);
      setMessage((mode==='merge'?'Merged ':'Imported ') + imported.document.components.length + ' EPANET network objects into CAD.' + (mode==='merge'?' Existing CAD-only fittings and matching surveyed vertex levels were preserved where IDs/coordinates matched.':'') + (imported.warnings.length ? ' Review: ' + imported.warnings.join(' ') : ' Hydraulic properties and supported network geometry were retained.'));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'EPANET import failed.'); }
    if (epanetFileRef.current) epanetFileRef.current.value = '';
  }

  async function runProjectHydraulics() {
    if (simulationBusy) return;
    setSimulationBusy(true);
    try {
      const exported = exportWaterNetworkToEpanet(waterCad);
      if(exported.warnings.some(warning=>warning.startsWith('EPANET ID collision') || warning.startsWith('EPANET node ID collision'))) throw new Error('EPANET IDs are not unique after normalization. Rename the conflicting CAD objects before simulation.');
      if (exported.warnings.length && !window.confirm('The EPANET export has '+exported.warnings.length+' warning(s). Some CAD components may not be represented in the hydraulic model. Review the warnings before proceeding. Run the model anyway?\n\n'+exported.warnings.slice(0,8).join('\n'))) return;
      const output = await runEpanetHydraulicSimulation(exported.input);
      if (!output.results.length) throw new Error('EPANET completed without returning hydraulic timesteps.');
      const nodeIdMap=new Map(exported.idMap.filter(item=>item.kind==='node').map(item=>[item.epanetId,item.cadId]));
      const linkIdMap=new Map(exported.idMap.filter(item=>item.kind==='link').map(item=>[item.epanetId,item.cadId]));
      const mappedResults=output.results.map(result=>({...result,nodes:result.nodes.map(node=>({...node,id:nodeIdMap.get(node.id)??node.id})),links:result.links.map(link=>({...link,id:linkIdMap.get(link.id)??link.id}))}));
      const finalIndex=mappedResults.length-1;
      const finalResult=mappedResults[finalIndex];
      setHydraulicResultSeries(mappedResults);
      setHydraulicReport(output.report);
      setHydraulicTimeIndex(finalIndex);
      setHydraulicResults(finalResult);
      setHydraulicOverlay(buildHydraulicOverlay(waterCad,finalResult,hydraulicMetric));
      setMessage('OWA-EPANET simulation completed: '+output.results.length+' hydraulic timestep(s); final time '+finalResult.timeSeconds+' s. Review pressure, flow, velocity and headloss overlays. '+(exported.warnings.length?exported.warnings.length+' export warning(s) remain.':''));
    } catch (error) { setMessage(error instanceof Error ? 'EPANET simulation failed: '+error.message : 'EPANET simulation failed.'); }
    finally { setSimulationBusy(false); }
  }

  function selectHydraulicTime(index:number) {
    const result=hydraulicResultSeries[index];
    if(!result)return;
    setHydraulicTimeIndex(index);
    setHydraulicResults(result);
    setHydraulicOverlay(buildHydraulicOverlay(waterCad,result,hydraulicMetric));
  }

  async function importHydraulicResultsFile(file?: File) {
    if (!file) return;
    try {
      const results = JSON.parse(await file.text()) as HydraulicResults;
      if (!Number.isFinite(results.timeSeconds) || !Array.isArray(results.nodes) || !Array.isArray(results.links)) throw new Error('Results JSON must include timeSeconds, nodes[] and links[].');
      const exportedIds=exportWaterNetworkToEpanet(waterCad).idMap;
      const nodeIdMap=new Map(exportedIds.filter(item=>item.kind==='node').map(item=>[item.epanetId,item.cadId]));
      const linkIdMap=new Map(exportedIds.filter(item=>item.kind==='link').map(item=>[item.epanetId,item.cadId]));
      const mappedResults={...results,nodes:results.nodes.map(node=>({...node,id:nodeIdMap.get(node.id)??node.id})),links:results.links.map(link=>({...link,id:linkIdMap.get(link.id)??link.id}))};
      setHydraulicResults(mappedResults);
      setHydraulicResultSeries([mappedResults]);
      setHydraulicTimeIndex(0);
      setHydraulicOverlay(buildHydraulicOverlay(waterCad, mappedResults, hydraulicMetric));
      setMessage('Hydraulic results loaded for ' + results.timeSeconds + ' seconds. Results are matched to CAD IDs; unmatched IDs are not displayed.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Hydraulic result import failed.'); }
    if (hydraulicResultsFileRef.current) hydraulicResultsFileRef.current.value = '';
  }

  function changeHydraulicMetric(metric: HydraulicOverlayMetric) {
    setHydraulicMetric(metric);
    if (hydraulicResults) setHydraulicOverlay(buildHydraulicOverlay(waterCad, hydraulicResults, metric));
  }

  function applyTerrainToSelectedPipe() {
    const selected = waterCad.components.find(component => component.id === selectedWaterId);
    if (!terrainGrid) { setMessage('Import a terrain elevation grid before routing a pipe.'); return; }
    if (waterCad.horizontalUnits !== 'm' || waterCad.horizontalCrs !== terrainGrid.crs || waterCad.verticalDatum !== terrainGrid.verticalDatum) { setMessage('Terrain routing blocked: project CRS ('+(waterCad.horizontalCrs||'unset')+', '+(waterCad.horizontalUnits||'unknown')+') must match terrain CRS ('+terrainGrid.crs+') and vertical datum ('+terrainGrid.verticalDatum+') in metres. Reproject/vertically transform the data first; do not relabel coordinates.'); return; }
    if (!selected || selected.kind !== 'pipe') { setMessage('Select a pipe in the component register first.'); return; }
    try {
      const updated = applyTerrainToPipe(selected, terrainGrid, terrainCoverM, 0, terrainProfileSpacingM);
      setWaterCad(current => ({ ...current, components: current.components.map(component => component.id === updated.id ? updated : component) }));
      const profile = sampleGroundProfile(terrainGrid, updated.geometry, terrainProfileSpacingM);
      setMessage('Terrain route applied to ' + updated.id + ': ' + profile.length + ' profile samples. Review cover and invert levels, then save.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Terrain routing failed.'); }
  }

  async function saveDrawing(occtDocumentStore?: Occt2DDocumentStore) {
    // OCCT exclusively owns active 2D geometry; legacy engine documents are not initialized.
    // In OCCT mode the viewport commits geometry synchronously to its document
    // transaction before React's parent setShapes state update is flushed.
    // QSAVE can therefore run in the same browser task and observe stale React
    // state. Persist the exact transaction supplied by the viewport instead
    // of the lagging React mirror; keep water-linked entities out of the CAD
    // document drawing-shape list just as onShapesChange does.
    const transactionShapes = cadEngineMode === 'occt' && occtDocumentStore
      ? occtDocumentStore.document.entities.filter(entity => !entity.id.startsWith('water-')).map(entity => ({
          ...entity,
          points: entity.points.map(point => ({ ...point })),
          ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
        })) as Shape[]
      : null;
    const drawingShapes = transactionShapes ?? shapes;
    const geometryIssues = validateCadEntities(drawingShapes);
    if (geometryIssues.length) {
      setMessage('Save blocked by CAD geometry validation: ' + geometryIssues.slice(0, 5).join(' '));
      return;
    }
    setBusy(true);
    try {
      if(!occtDocumentStore&&!transactionShapes)setShapes(drawingShapes);
      const baseStore=occtDocumentStore??createOcct2DDocumentStore(drawingShapes as any),currentParity=baseStore.parity??EMPTY_OCCT_CAD_PARITY_DATA;
      const persistedOcctDocumentStore:Occt2DDocumentStore={...baseStore,parity:currentParity};
      occtDocumentStoreRef.current=persistedOcctDocumentStore;
      const blockInterop=resolveOcctBlockInterop(persistedOcctDocumentStore,blockDefinitions,blockInstances);
      await onSave({
        shapes: drawingShapes,
        occtDocument: persistedOcctDocumentStore.document,
        occtDocumentStore: persistedOcctDocumentStore,
        waterCad,
        terrainGrid,
        cadGisReference,
        occtStepModels,
        hydraulicResults,
        hydraulicResultSeries,
        hydraulicReport,
        hydraulicOverlay,
        pipeClashResults,
        drafting: { ...drafting, dimensionStyle },
        blockDefinitions:blockInterop.definitions, blockInstances:blockInterop.instances, layerStates, cadTables, tableStyle, annotationStyles, pdfUnderlay,
        paperLayouts,
        cadPreferences: { snapEnabled, gridVisible, annotationsVisible, showLineweights, snapModes, orthoEnabled, polarEnabled, polarIncrement, gridSnapEnabled, isometricEnabled, isoplane, gridSize },
        units,
        schemaVersion: 1,
        coordinateSystem: calibratedMetresPerUnit ? 'calibrated-local-grid' : 'legacy-unscaled-drawing-units',
        calibratedMetresPerUnit,
        viewport: viewBox,
        format: 'RayanAqua CAD v3',
        updatedAt: new Date().toISOString(),
      });
      setMessage('Drawing, water network and drafting annotations saved to this project.');
    } catch (error) {
      setMessage(error instanceof Error ? 'Save failed: ' + error.message : 'Drawing could not be saved. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  saveDrawingRef.current = saveDrawing;

  function downloadWaterFile(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadEpanetInput() {
    const result = exportWaterNetworkToEpanet(waterCad);
    downloadWaterFile('rayanaqua-network.inp', result.input, 'text/plain');
    setMessage(result.warnings.length ? 'EPANET INP exported with ' + result.warnings.length + ' warning(s): ' + result.warnings.join(' ') : 'EPANET INP exported. You can run the bundled OWA-EPANET engine here or validate the file in desktop EPANET.');
  }

  function validateWaterTopology() {
    const issues = validateWaterNetworkTopology(waterCad);
    const errors = issues.filter(issue => issue.severity === 'error').length;
    const warnings = issues.filter(issue => issue.severity === 'warning').length;
    setMessage(issues.length ? 'Network check: ' + errors + ' error(s), ' + warnings + ' warning(s). ' + issues.slice(0, 5).map(issue => issue.message).join(' ') : 'Network topology check passed: all defined ports are connected within tolerance.');
  }

  function runPipeClashCheck() {
    try {
      const results = checkWaterPipeClashes(waterCad, clashClearanceM);
      setPipeClashResults(results);
      const clashes = results.filter(result => result.status === 'clash').length;
      const indeterminate = results.filter(result => result.status === 'indeterminate').length;
      setMessage('3D pipe clearance check complete: ' + clashes + ' confirmed clash(es), ' + indeterminate + ' indeterminate segment pair(s), ' + results.filter(result => result.status === 'clearance').length + ' borderline clearance(s). Save the drawing to retain this review.');
    } catch (error) { setMessage(error instanceof Error ? error.message : '3D pipe clearance check failed.'); }
  }

  function downloadWaterBoq() {
    const rows = buildPreliminaryBoq(waterCad);
    const csv = ['Code,Description,Unit,Quantity,Material,Nominal diameter (mm)', ...rows.map(row => [row.code, '"' + row.description.replace(/"/g, '""') + '"', row.unit, row.quantity.toFixed(3), row.material || '', row.nominalDiameterMm || ''].join(','))].join('\n');
    downloadWaterFile('rayanaqua-preliminary-boq.csv', csv, 'text/csv');
  }

  function suggestScaleForDrawing() {
    if (!calibratedMetresPerUnit) { setMessage('Calibrate the drawing against a verified real-world length before selecting a plot scale.'); return; }
    const points = [
      ...shapes.flatMap(shape => shape.points.map(point => ({ x: point.x * calibratedMetresPerUnit!, y: point.y * calibratedMetresPerUnit! }))),
      ...waterCad.components.flatMap(component => component.geometry.map(point => ({ x: point.x, y: point.y }))),
    ];
    if (points.length < 2) { setMessage('Draw or import geometry before requesting a scale suggestion.'); return; }
    const extents = { minX: Math.min(...points.map(point=>point.x)), minY: Math.min(...points.map(point=>point.y)), maxX: Math.max(...points.map(point=>point.x)), maxY: Math.max(...points.map(point=>point.y)) };
    try {
      const suggestion = suggestPlotScale(extents, sheetDimensionsMm(drafting.sheet));
      if (!suggestion.fits) {
        setMessage('No listed standard scale fits this sheet. The largest available scale is ' + suggestion.scale + '; use a larger sheet or custom scale.');
        return;
      }
      updateDrawingSheet({ scale: suggestion.scale });
      setMessage('Suggested plot scale ' + suggestion.scale + ' fits the current drawing extents and printable sheet area.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Scale suggestion failed.'); }
  }

  function applySelectedSheetTemplate() {
    try {
      const updated = applyDrawingSheetTemplate(drafting.sheet, sheetTemplateId);
      updateDrawingSheet(updated);
      setMessage('Applied ' + DRAWING_SHEET_TEMPLATES.find(item=>item.id===sheetTemplateId)?.label + ' template. Review the scale and title-block fields before issue.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Sheet template could not be applied.'); }
  }

  function updateDrawingSheet(patch: Partial<DraftingDocument['sheet']>) {
    setDrafting(current => {
      const sheet = { ...current.sheet, ...patch };
      const sheets = [...current.sheets];
      sheets[current.activeSheetIndex] = sheet;
      return { ...current, sheet, sheets };
    });
  }
  function selectDrawingSheet(index: number) {
    setDrafting(current => ({ ...current, activeSheetIndex: index, sheet: { ...current.sheets[index] } }));
  }
  function addDrawingSheet() {
    setDrafting(current => {
      const index = current.sheets.length;
      const nextNumber = current.sheets.reduce((maximum, item) => Math.max(maximum, Number(item.drawingNumber.match(/(\d+)$/)?.[1] || 0)), 0) + 1;
      const sheet = { ...current.sheet, drawingNumber: 'RA-WTR-' + String(nextNumber).padStart(3, '0'), title: 'Water Engineering Detail', revision: 'P01', status: 'PRELIMINARY' as const };
      return { ...current, sheet, sheets: [...current.sheets, sheet], activeSheetIndex: index };
    });
  }

  function addDraftLayer() {
    const name = newLayerName.trim().toUpperCase().replace(/\\s+/g, '_');
    if (!name) return;
    if (drafting.layers.some(item => item.name.toUpperCase() === name)) { setMessage('That layer already exists.'); return; }
    setDrafting(current => ({ ...current, layers: [...current.layers, { name, color: '#ffffff', lineType: 'CONTINUOUS', lineWeightMm: 0.18, visible: true, locked: false, plot: true }] }));
    setNewLayerName('');
  }
  function renameDraftLayer(oldName: string, requestedName: string) {
    const name = requestedName.trim().toUpperCase().split(' ').filter(Boolean).join('_');
    if (!name || name === oldName) { setMessage('Enter a different, non-empty layer name.'); return; }
    if (oldName === '0') { setMessage('The default layer 0 cannot be renamed.'); return; }
    if (drafting.layers.some(item => item.name.toUpperCase() === name)) { setMessage('A layer with that name already exists.'); return; }
    const waterLayerInUse = waterCad.components.some(component => {
      const mapped = component.kind === 'pipe' ? 'WATER_PIPE' : component.kind === 'valve' ? 'WATER_VALVE' : component.kind === 'chamber' ? 'WATER_CHAMBER' : ['tank','reservoir','source','hydrant'].includes(component.kind) ? 'WATER_STRUCTURE' : 'WATER_FITTING';
      return mapped === oldName;
    });
    if (waterLayerInUse) { setMessage('This layer is assigned to water-network components. Move those components to another supported category before renaming it.'); return; }
    setShapes(current => current.map(shape => shape.layer === oldName ? { ...shape, layer: name } : shape));
    setDrafting(current => ({
      ...current,
      layers: current.layers.map(item => item.name === oldName ? { ...item, name } : item),
      annotations: current.annotations.map(annotation => annotation.layer === oldName ? { ...annotation, layer: name } : annotation),
    }));
    if (layer === oldName) setLayer(name);
    setLayerRenameTarget('');
    setLayerRenameValue('');
    setMessage('Layer ' + oldName + ' renamed to ' + name + '; drawing entities and annotations were reassigned.');
  }

  function deleteDraftLayer(name: string) {
    if (name === '0') { setMessage('The default layer 0 cannot be deleted.'); return; }
    const hasShapes = shapes.some(shape => (shape.layer || '0') === name);
    const hasAnnotations = drafting.annotations.some(annotation => annotation.layer === name);
    const hasWater = waterCad.components.some(component => {
      const mapped = component.kind === 'pipe' ? 'WATER_PIPE' : component.kind === 'valve' ? 'WATER_VALVE' : component.kind === 'chamber' ? 'WATER_CHAMBER' : ['tank','reservoir','source'].includes(component.kind) ? 'WATER_STRUCTURE' : 'WATER_FITTING';
      return mapped === name;
    });
    if (hasShapes || hasAnnotations || hasWater) { setMessage('Cannot delete ' + name + ': it still contains drawing or water-network objects. Reassign them first.'); return; }
    setDrafting(current => ({ ...current, layers: current.layers.filter(item => item.name !== name) }));
    if (layer === name) setLayer('0');
    setMessage('Empty layer ' + name + ' deleted.');
  }

  function setAllLayerVisibility(visible: boolean) {
    setDrafting(current => ({ ...current, layers: current.layers.map(item => ({ ...item, visible })) }));
    setMessage(visible ? 'All drawing layers are visible.' : 'All drawing layers are hidden.');
  }

  function isolateCurrentLayer() {
    setDrafting(current => ({ ...current, layers: current.layers.map(item => ({ ...item, visible: item.name === layer })) }));
    setMessage('Layer ' + layer + ' isolated. Use Show all to restore visibility.');
  }

  function applyLayerTemplate() {
    const result = synchronizeLayerTemplate(drafting.layers, layerTemplate);
    setDrafting(current => ({ ...current, layers: result.layers }));
    const changes = [...result.added.map(name => 'added ' + name), ...result.updated.map(name => 'updated ' + name)];
    setMessage(changes.length ? 'Applied ' + layerTemplate + ' layer profile: ' + changes.join(', ') + '. Visibility, lock and plot settings were preserved.' : 'All layers already match the ' + layerTemplate + ' profile.');
  }
  function addRevisionEntry() {
    try {
      const revision = { ...revisionDraft, status: drafting.sheet.status };
      const history = appendDrawingRevision(drafting.revisionHistory || [], revision);
      setDrafting(current => ({ ...current, revisionHistory: history, sheet: { ...current.sheet, revision: revision.revision, status: revision.status }, sheets: current.sheets.map((sheet,index) => index === current.activeSheetIndex ? { ...sheet, revision: revision.revision, status: revision.status } : sheet) }));
      setRevisionDraft(current => ({ ...current, revision: '', description: '' }));
      setMessage('Revision ' + revision.revision + ' added to this drawing sheet history.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Revision could not be added.'); }
  }
  function validateDrafting() {
    const issues = [...validateDraftingDocument(drafting), ...validateDimensionStyle(dimensionStyle), ...validatePlotConfiguration(drafting.layers), ...validateLayerStandard(drafting.layers, layerTemplate)];
    setMessage(issues.length ? 'Drafting check: ' + issues.join(' ') : 'Drafting standards check passed. Check the drawing visually before issue.');
  }
  function removeAnnotation(id: string) {
    setDrafting(current => ({ ...current, annotations: current.annotations.filter(item => item.id !== id) }));
  }
  function exportSheetSvg(printToPdf = false, sheetOverride?: DraftingDocument['sheet'], batch = false): string | void {
    const sheet = sheetOverride || drafting.sheet;
    const { widthMm, heightMm } = sheetDimensionsMm(sheet);
    const denominator = Number(sheet.scale.split(':')[1]) || 100;
    const metresPerUnit = calibratedMetresPerUnit || 1;
    const paperLayout = paperLayouts.find(layout => layout.id === 'LAY-' + sheet.drawingNumber && Math.abs(layout.widthMm - widthMm) < 0.5 && Math.abs(layout.heightMm - heightMm) < 0.5);
    const viewport = paperLayout?.viewports.find(item => item.visible);
    const drawingScaleDenominator = viewport?.scaleDenominator || denominator;
    const factor = metresPerUnit * 1000 / drawingScaleDenominator;
    const margin = 10, titleBlockHeight = 42, usableWidth = widthMm - margin * 2, usableHeight = heightMm - margin * 2 - titleBlockHeight;
    const allPoints = shapes.flatMap(shape => shape.points)
      .concat(waterCad.components.flatMap(item => item.geometry.map(p => ({ x: p.x / metresPerUnit, y: p.y / metresPerUnit }))))
      .concat(drafting.annotations.flatMap(item => item.kind === 'text' ? [{x:item.at.x/metresPerUnit,y:item.at.y/metresPerUnit}] : item.kind === 'leader' ? item.points.map(p=>({x:p.x/metresPerUnit,y:p.y/metresPerUnit})) : item.kind === 'radial' ? [{x:item.center.x/metresPerUnit,y:item.center.y/metresPerUnit}] : item.kind === 'angular' ? [item.vertex,item.rayA,item.rayB].map(p=>({x:p.x/metresPerUnit,y:p.y/metresPerUnit})) : [{x:item.a.x/metresPerUnit,y:item.a.y/metresPerUnit},{x:item.b.x/metresPerUnit,y:item.b.y/metresPerUnit}]))
      .concat(cadTables.map(table=>({x:table.at.x/metresPerUnit,y:table.at.y/metresPerUnit})));
    const minX = allPoints.length ? Math.min(...allPoints.map(p=>p.x)) : 0;
    const maxX = allPoints.length ? Math.max(...allPoints.map(p=>p.x)) : 1;
    const minY = allPoints.length ? Math.min(...allPoints.map(p=>p.y)) : 0;
    const maxY = allPoints.length ? Math.max(...allPoints.map(p=>p.y)) : 1;
    const tx = margin + (usableWidth - (maxX-minX)*factor)/2 - minX*factor;
    const ty = margin + (usableHeight - (maxY-minY)*factor)/2 + maxY*factor;
    const mapPoint = (p: {x:number;y:number}) => {
      if (viewport) {
        const dx = p.x * metresPerUnit - viewport.modelCenter.x, dy = p.y * metresPerUnit - viewport.modelCenter.y;
        const angle = viewport.rotationDeg * Math.PI / 180, cosine = Math.cos(angle), sine = Math.sin(angle);
        return { x: viewport.xMm + viewport.widthMm / 2 + factor * (dx * cosine - dy * sine), y: viewport.yMm + viewport.heightMm / 2 - factor * (dx * sine + dy * cosine) };
      }
      return { x: tx + p.x * factor, y: ty - p.y * factor };
    };
    const layer = (name:string) => drafting.layers.find(x=>x.name===name);
     const plotColor = (value:string) => value.toLowerCase() === '#ffffff' ? '#111111' : value;
    const allowed = new Set(drafting.layers.filter(x=>x.visible&&x.plot).map(x=>x.name));
    const safe = (value:string) => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const drawing = shapes.filter(shape=>allowed.has(shape.layer||'0')).map(shape=>{
      const style=layer(shape.layer||'0'), color=plotColor(style?.color||'#111111'), weight=style?.lineWeightMm||0.18;
      if(shape.type==='line'){const a=mapPoint(shape.points[0]),b=mapPoint(shape.points[1]);return '<line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" stroke="'+color+'" stroke-width="'+weight+'"/>';}
      if(shape.type==='circle'){const a=mapPoint(shape.points[0]);return '<circle cx="'+a.x+'" cy="'+a.y+'" r="'+(shape.radius||1)*factor+'" fill="none" stroke="'+color+'" stroke-width="'+weight+'"/>';}
      const pts=shape.type==='rect'?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points;
      return '<polyline points="'+pts.map(p=>{const q=mapPoint(p);return q.x+','+q.y;}).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="'+weight+'"/>';
    }).join('');
    const water = waterCad.components.filter(item=>allowed.has(waterLayerName(item.kind))).map(item=>{
      const pts=item.geometry.map(p=>mapPoint({x:p.x/metresPerUnit,y:p.y/metresPerUnit}));
      if(!pts.length)return '';
      const result=hydraulicOverlay?.items.find(entry=>entry.componentId===item.id);
      const colour=result?.colour||'#087e83';
      const resultLabel=result?' '+safe(result.label):'';
      if(item.kind==='pipe'&&pts.length>1){
        let arrow='';
        if(result?.direction&&result.direction!=='stagnant'){
          const index=Math.max(0,Math.floor((pts.length-1)/2));let a=pts[index],b=pts[Math.min(index+1,pts.length-1)];
          if(result.direction==='reverse'){const swap=a;a=b;b=swap;}
          const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1,ux=dx/length,uy=dy/length,nx=-uy,ny=ux,size=2.5,mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2},tip={x:mid.x+ux*size,y:mid.y+uy*size},base={x:mid.x-ux*size*0.65,y:mid.y-uy*size*0.65};
          arrow='<polygon points="'+tip.x+','+tip.y+' '+(base.x+nx*size*0.55)+','+(base.y+ny*size*0.55)+' '+(base.x-nx*size*0.55)+','+(base.y-ny*size*0.55)+'" fill="'+colour+'"/>';
        }
        return '<polyline points="'+pts.map(p=>p.x+','+p.y).join(' ')+'" fill="none" stroke="'+colour+'" stroke-width="0.45"/>'+arrow+'<text x="'+(pts[0].x+1)+'" y="'+(pts[0].y-1)+'" font-size="2.2" fill="'+colour+'">'+safe(item.properties.tag)+resultLabel+'</text>';
      }
      return '<circle cx="'+pts[0].x+'" cy="'+pts[0].y+'" r="1.5" fill="none" stroke="'+colour+'" stroke-width="0.35"/><text x="'+(pts[0].x+2)+'" y="'+(pts[0].y-2)+'" font-size="2.5" fill="'+colour+'">'+safe(item.properties.tag)+resultLabel+'</text>';
    }).join('');
    const annotations=drafting.annotations.filter(item=>allowed.has(item.layer)).map(item=>{
      const color=plotColor(layer(item.layer)?.color||'#111111');
      if(item.kind==='text'){const p=mapPoint({x:item.at.x/metresPerUnit,y:item.at.y/metresPerUnit}),rotation=item.rotationDeg?' transform="rotate('+item.rotationDeg+' '+p.x+' '+p.y+')"':'';return '<text x="'+p.x+'" y="'+p.y+'"'+rotation+' font-size="'+item.heightMm+'" fill="'+color+'">'+safe(item.text)+'</text>';}
      if(item.kind==='radial'){
        const resolved=resolveAssociativeRadialDimension(item,shapes,calibratedMetresPerUnit||1),center=mapPoint({x:resolved.center.x/metresPerUnit,y:resolved.center.y/metresPerUnit}),radius=resolved.radiusM*1000/drawingScaleDenominator;
        const edge={x:center.x+Math.cos(item.leaderAngleRad)*radius,y:center.y-Math.sin(item.leaderAngleRad)*radius},opposite={x:center.x-Math.cos(item.leaderAngleRad)*radius,y:center.y+Math.sin(item.leaderAngleRad)*radius},value=item.dimensionType==='radius'?resolved.radiusM:resolved.radiusM*2,label=(item.dimensionType==='radius'?'R ':'Ø ')+formatStyledDimension(value,dimensionStyle);
        const dimensionLine=item.dimensionType==='diameter'?'<line x1="'+opposite.x+'" y1="'+opposite.y+'" x2="'+edge.x+'" y2="'+edge.y+'" stroke="'+color+'" stroke-width="0.18"/>':'<line x1="'+center.x+'" y1="'+center.y+'" x2="'+edge.x+'" y2="'+edge.y+'" stroke="'+color+'" stroke-width="0.18"/>';
        return dimensionLine+'<text x="'+(edge.x+1)+'" y="'+(edge.y-1)+'" font-size="2.5" fill="'+color+'">'+safe(label)+'</text>';
      }
      if(item.kind==='angular'){
        const resolved=resolveAssociativeAngularDimension(item,shapes,calibratedMetresPerUnit||1),g=calculateAngularDimension(resolved.vertex,resolved.rayA,resolved.rayB,item.offsetM),pts=Array.from({length:25},(_,i)=>{const a=g.arc.startAngleRad+(g.arc.endAngleRad-g.arc.startAngleRad)*i/24;return mapPoint({x:(g.arc.center.x+Math.cos(a)*g.arc.radius)/metresPerUnit,y:(g.arc.center.y+Math.sin(a)*g.arc.radius)/metresPerUnit});}),at=mapPoint({x:g.labelPoint.x/metresPerUnit,y:g.labelPoint.y/metresPerUnit}),label=(measureAngularDimension(resolved)*180/Math.PI).toFixed(item.precision)+'°';
        const vertex=mapPoint({x:resolved.vertex.x/metresPerUnit,y:resolved.vertex.y/metresPerUnit}),rayA=mapPoint({x:resolved.rayA.x/metresPerUnit,y:resolved.rayA.y/metresPerUnit}),rayB=mapPoint({x:resolved.rayB.x/metresPerUnit,y:resolved.rayB.y/metresPerUnit});
        return '<line x1="'+vertex.x+'" y1="'+vertex.y+'" x2="'+rayA.x+'" y2="'+rayA.y+'" stroke="'+color+'" stroke-width="0.18"/><line x1="'+vertex.x+'" y1="'+vertex.y+'" x2="'+rayB.x+'" y2="'+rayB.y+'" stroke="'+color+'" stroke-width="0.18"/><polyline points="'+pts.map(p=>p.x+','+p.y).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="0.18"/><text x="'+at.x+'" y="'+at.y+'" font-size="2.5" fill="'+color+'">'+safe(label)+'</text>';
      }
      if(item.kind==='leader'){const pts=item.points.map(p=>mapPoint({x:p.x/metresPerUnit,y:p.y/metresPerUnit})),first=pts[0],next=pts[1],last=pts[pts.length-1],angle=Math.atan2(next.y-first.y,next.x-first.x),size=item.arrowSizeMm??2.5,wing=size*0.45,base={x:first.x+Math.cos(angle)*size,y:first.y+Math.sin(angle)*size},left={x:base.x+Math.cos(angle+Math.PI/2)*wing,y:base.y+Math.sin(angle+Math.PI/2)*wing},right={x:base.x+Math.cos(angle-Math.PI/2)*wing,y:base.y+Math.sin(angle-Math.PI/2)*wing};return '<polyline points="'+pts.map(p=>p.x+','+p.y).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="0.18"/><polygon points="'+first.x+','+first.y+' '+left.x+','+left.y+' '+right.x+','+right.y+'" fill="'+color+'"/><text x="'+(last.x+1)+'" y="'+(last.y-1)+'" font-size="'+item.textHeightMm+'" fill="'+color+'">'+safe(item.text)+'</text>';}
      const resolved=resolveAssociativeDimension(item,shapes,calibratedMetresPerUnit||1),a=mapPoint({x:resolved.a.x/metresPerUnit,y:resolved.a.y/metresPerUnit}),b=mapPoint({x:resolved.b.x/metresPerUnit,y:resolved.b.y/metresPerUnit});
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len,off=item.offsetM*1000/drawingScaleDenominator;
      const p1={x:a.x+nx*off,y:a.y+ny*off},p2={x:b.x+nx*off,y:b.y+ny*off};
      const label=item.association?formatStyledDimension(measureDimension(resolved),dimensionStyle):item.textOverride||formatDimension(measureDimension(resolved),item.precision,sheet.units),mid={x:(p1.x+p2.x)/2,y:(p1.y+p2.y)/2},arrow=dimensionStyle.arrowSizeMm,extOffset=dimensionStyle.extensionOffsetMm,extBeyond=dimensionStyle.extensionBeyondMm,e1={x:a.x+nx*extOffset,y:a.y+ny*extOffset},e2={x:b.x+nx*extOffset,y:b.y+ny*extOffset},e1End={x:p1.x+nx*extBeyond,y:p1.y+ny*extBeyond},e2End={x:p2.x+nx*extBeyond,y:p2.y+ny*extBeyond};
      return '<line x1="'+e1.x+'" y1="'+e1.y+'" x2="'+e1End.x+'" y2="'+e1End.y+'" stroke="'+color+'" stroke-width="0.18"/><line x1="'+e2.x+'" y1="'+e2.y+'" x2="'+e2End.x+'" y2="'+e2End.y+'" stroke="'+color+'" stroke-width="0.18"/><line x1="'+p1.x+'" y1="'+p1.y+'" x2="'+p2.x+'" y2="'+p2.y+'" stroke="'+color+'" stroke-width="0.18"/><path d="M '+p1.x+' '+p1.y+' l '+(dx/len*arrow+nx*arrow*0.5)+' '+(dy/len*arrow+ny*arrow*0.5)+' M '+p1.x+' '+p1.y+' l '+(dx/len*arrow-nx*arrow*0.5)+' '+(dy/len*arrow-ny*arrow*0.5)+' M '+p2.x+' '+p2.y+' l '+(-dx/len*arrow+nx*arrow*0.5)+' '+(-dy/len*arrow+ny*arrow*0.5)+' M '+p2.x+' '+p2.y+' l '+(-dx/len*arrow-nx*arrow*0.5)+' '+(-dy/len*arrow-ny*arrow*0.5)+'" stroke="'+color+'" fill="none" stroke-width="0.18"/><text x="'+mid.x+'" y="'+(mid.y-dimensionStyle.textGapMm)+'" text-anchor="middle" font-size="'+dimensionStyle.textHeightMm+'" fill="'+color+'">'+safe(label)+'</text>';
    }).join('');
    const titleX=widthMm-170,titleY=heightMm-42;
    const sheetIndex=Math.max(0,drafting.sheets.findIndex(item=>item.drawingNumber===sheet.drawingNumber))+1;
    const sheetCount=drafting.sheets.length;
    const titleBlock='<rect x="'+titleX+'" y="'+titleY+'" width="160" height="32" fill="white" stroke="black" stroke-width="0.25"/><line x1="'+titleX+'" y1="'+(titleY+8)+'" x2="'+(titleX+160)+'" y2="'+(titleY+8)+'" stroke="black" stroke-width="0.18"/><line x1="'+titleX+'" y1="'+(titleY+22)+'" x2="'+(titleX+160)+'" y2="'+(titleY+22)+'" stroke="black" stroke-width="0.18"/><line x1="'+(titleX+105)+'" y1="'+titleY+'" x2="'+(titleX+105)+'" y2="'+(titleY+32)+'" stroke="black" stroke-width="0.18"/><text x="'+(titleX+2)+'" y="'+(titleY+5.5)+'" font-size="3.2">'+safe(sheet.company)+'</text><text x="'+(titleX+2)+'" y="'+(titleY+14)+'" font-size="3">'+safe(sheet.title)+'</text><text x="'+(titleX+2)+'" y="'+(titleY+19)+'" font-size="2.5">'+safe(sheet.status)+'</text><text x="'+(titleX+2)+'" y="'+(titleY+27)+'" font-size="2.2">DES: '+safe(sheet.designer)+'</text><text x="'+(titleX+54)+'" y="'+(titleY+27)+'" font-size="2.2">CHK: '+safe(sheet.checker)+'</text><text x="'+(titleX+2)+'" y="'+(titleY+30.5)+'" font-size="2.2">APP: '+safe(sheet.approver)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+5.5)+'" font-size="2.5">DWG '+safe(sheet.drawingNumber)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+11)+'" font-size="2.5">REV '+safe(sheet.revision)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+16)+'" font-size="2.5">SCALE '+safe(viewport ? '1:' + drawingScaleDenominator : sheet.scale)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+21)+'" font-size="2.5">'+safe(sheet.date)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+27)+'" font-size="2.2">UNITS '+safe(sheet.units)+'</text><text x="'+(titleX+107)+'" y="'+(titleY+30.5)+'" font-size="2.2">SHEET '+sheetIndex+' OF '+sheetCount+'</text>';
    const border='<rect x="5" y="5" width="'+(widthMm-10)+'" height="'+(heightMm-10)+'" fill="none" stroke="black" stroke-width="0.5"/>';
    const revisionRows=(drafting.revisionHistory||[]).slice(-5).map((r,i)=>'<text x="15" y="'+(heightMm-58+i*3.5)+'" font-size="2.1">'+safe(r.revision)+' · '+safe(r.date)+' · '+safe(r.description)+'</text>').join('');
    const revisionTable=revisionRows?'<text x="15" y="'+(heightMm-61)+'" font-size="2.4" font-weight="bold">REVISION HISTORY</text>'+revisionRows:'';
    const notes=(sheet.generalNotes||'').split('\n').filter(Boolean).slice(0,8).map((line,i)=>'<text x="15" y="'+(heightMm-24-i*3.2)+'" font-size="2.2">'+safe(line)+'</text>').join('');
    const keyPlan=sheet.keyPlanText?'<text x="15" y="14" font-size="3" font-weight="bold">KEY PLAN · '+safe(sheet.keyPlanText)+'</text>':'';
    const northArrow=sheet.showNorthArrow===false?'':'<g transform="translate('+(widthMm-22)+' 24)"><path d="M 0 9 L 0 -9 M 0 -9 L -3 -3 M 0 -9 L 3 -3" stroke="black" fill="none" stroke-width="0.6"/><text x="0" y="-12" text-anchor="middle" font-size="3">N</text></g>';
    const scaleBarModelM=Math.min(5,50*drawingScaleDenominator/1000),scaleBarLengthMm=scaleBarModelM*1000/denominator;
    const scaleBar=sheet.showScaleBar===false?'':'<g transform="translate(18 '+(heightMm-18)+')"><rect x="0" y="0" width="'+(scaleBarLengthMm/2)+'" height="2" fill="black"/><rect x="'+(scaleBarLengthMm/2)+'" y="0" width="'+(scaleBarLengthMm/2)+'" height="2" fill="white" stroke="black" stroke-width="0.25"/><text x="'+(scaleBarLengthMm/2)+'" y="-2" text-anchor="middle" font-size="2.5">'+scaleBarModelM.toFixed(2)+' m</text><text x="'+(scaleBarLengthMm/2)+'" y="6" text-anchor="middle" font-size="2">GRAPHIC SCALE</text></g>';
    const legendItems=drafting.layers.filter(item=>item.visible&&item.plot&&item.name!=='0').slice(0,10).map((item,i)=>'<line x1="15" y1="'+(25+i*4)+'" x2="24" y2="'+(25+i*4)+'" stroke="'+item.color+'" stroke-width="'+Math.max(0.25,item.lineWeightMm)+'"/><text x="27" y="'+(26+i*4)+'" font-size="2.4">'+safe(item.name)+'</text>').join('');
    const legend=legendItems?'<text x="15" y="22" font-size="2.8" font-weight="bold">LEGEND</text>'+legendItems:'';
    const hydraulicLegend=hydraulicOverlay?'<g><text x="'+(widthMm-88)+'" y="18" font-size="2.6" font-weight="bold">HYDRAULIC '+safe(hydraulicOverlay.metric.toUpperCase())+' · t='+hydraulicOverlay.timeSeconds+' s</text><line x1="'+(widthMm-88)+'" y1="23" x2="'+(widthMm-82)+'" y2="23" stroke="#15936d" stroke-width="1"/><text x="'+(widthMm-80)+'" y="24" font-size="2.2">Within limits</text><line x1="'+(widthMm-88)+'" y1="28" x2="'+(widthMm-82)+'" y2="28" stroke="#8a8f98" stroke-width="1"/><text x="'+(widthMm-80)+'" y="29" font-size="2.2">No result</text><line x1="'+(widthMm-88)+'" y1="33" x2="'+(widthMm-82)+'" y2="33" stroke="#d43b35" stroke-width="1"/><text x="'+(widthMm-80)+'" y="34" font-size="2.2">Outside limits</text></g>':'';
    const viewportClip = viewport ? '<defs><clipPath id="ra-model-viewport"><rect x="'+viewport.xMm+'" y="'+viewport.yMm+'" width="'+viewport.widthMm+'" height="'+viewport.heightMm+'"/></clipPath></defs>' : '';
    const viewportFrame = viewport ? '<rect x="'+viewport.xMm+'" y="'+viewport.yMm+'" width="'+viewport.widthMm+'" height="'+viewport.heightMm+'" fill="none" stroke="#333333" stroke-width="0.25"/>' : '';
    const tableSvg=cadTables.filter(table=>allowed.has(table.layer)).map(table=>{
      const origin=mapPoint({x:table.at.x/metresPerUnit,y:table.at.y/metresPerUnit}),rowHeight=Math.max(4,table.textHeightMm*2.5),columnWidths=table.columnWidths.map(width=>Math.max(12,width)),width=columnWidths.reduce((sum,value)=>sum+value,0),height=rowHeight*table.rows.length;
      let cells='';
      table.rows.forEach((row,ri)=>{let x=origin.x;row.forEach((cell,ci)=>{const w=columnWidths[ci]||30,y=origin.y+ri*rowHeight;cells+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+rowHeight+'" fill="white" stroke="#333333" stroke-width="'+table.borderWeightMm+'"/><text x="'+(x+1)+'" y="'+(y+rowHeight*0.7)+'" font-size="'+table.textHeightMm+'" fill="#111111">'+safe(cell)+'</text>';x+=w;});});
      return '<g data-cad-table="'+safe(table.name)+'">'+cells+'<title>'+safe(table.name)+' · '+width.toFixed(1)+' × '+height.toFixed(1)+' mm</title></g>';
    }).join('');
    const drawingGroup = viewport ? '<g clip-path="url(#ra-model-viewport)">'+drawing+water+annotations+tableSvg+'</g>' : '<g>'+drawing+water+annotations+tableSvg+'</g>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+widthMm+'mm" height="'+heightMm+'mm" viewBox="0 0 '+widthMm+' '+heightMm+'"><rect width="100%" height="100%" fill="white"/>'+border+titleBlock+viewportClip+drawingGroup+viewportFrame+'<g>'+keyPlan+northArrow+legend+hydraulicLegend+revisionTable+notes+scaleBar+'</g></svg>';
    if (batch) return svg;
    downloadWaterFile((sheet.drawingNumber||'drawing')+'.svg',svg,'image/svg+xml');
    if (printToPdf) { const printWindow = window.open('', '_blank'); if (printWindow) { printWindow.document.open(); printWindow.document.write('<!doctype html><html><head><title>'+safe(sheet.drawingNumber)+'</title><style>@page{size:'+widthMm+'mm '+heightMm+'mm;margin:0}html,body{margin:0;padding:0}svg{display:block;width:100%;height:auto}</style></head><body>'+svg+'</body></html>'); printWindow.onload = () => printWindow.print(); printWindow.document.close(); } else setMessage('Print window was blocked. Allow pop-ups for this app, then retry Print / Save as PDF.'); }
    const mapped = viewport ? allPoints.map(mapPoint) : [];
    const fits = viewport ? mapped.every(point => pointInsideViewport(point, viewport)) : (maxX-minX)*factor<=usableWidth&&(maxY-minY)*factor<=usableHeight;
    if (!batch) setMessage(fits?'Drawing sheet SVG exported at '+sheet.scale+'. Review title block and plotted scale before issue.':'Sheet exported, but geometry exceeds the selected sheet at '+sheet.scale+'. Choose a larger sheet or smaller scale.');
  }

  function printAllDrawingSheets() {
    const pages = drafting.sheets.map((sheet, index) => {
      const svg = exportSheetSvg(false, sheet, true);
      const dimensions = sheetDimensionsMm(sheet);
      return { svg: typeof svg === 'string' ? svg : '', index, widthMm: dimensions.widthMm, heightMm: dimensions.heightMm };
    }).filter(page => page.svg);
    if (!pages.length) { setMessage('There are no drawing sheets to print.'); return; }
    const printWindow = window.open('', '_blank');
    if (!printWindow) { setMessage('Print window was blocked. Allow pop-ups, then retry the multi-sheet PDF export.'); return; }
    const pageStyles = pages.map(page => '@page sheet' + page.index + '{size:' + page.widthMm + 'mm ' + page.heightMm + 'mm;margin:0}.sheet-' + page.index + '{page:sheet' + page.index + ';break-after:page;page-break-after:always}').join('');
    const markup = pages.map(page => '<section class="sheet-' + page.index + '">' + page.svg + '</section>').join('');
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html><head><title>RayanAqua drawing set</title><style>' + pageStyles + 'html,body{margin:0;padding:0}.sheet-' + pages.map(page => page.index).join(', .sheet-') + '{margin:0;padding:0}.sheet-' + pages.map(page => page.index).join(' svg,.sheet-') + ' svg{display:block;width:100%;height:auto}</style></head><body>' + markup + '</body></html>');
    printWindow.onload = () => printWindow.print();
    printWindow.document.close();
    setMessage('Prepared ' + pages.length + ' drawing sheets for one multi-page PDF print. Choose Save as PDF in the print dialog.');
  }
  function downloadDxf() {
    const metresPerUnit = calibratedMetresPerUnit || 1;
    const waterDrawing: DxfShape[] = waterCad.components.flatMap((component, index): DxfShape[] => {
      const toDrawingPoints = (points: {x:number;y:number}[]) => points.map(point => ({ x: point.x / metresPerUnit, y: point.y / metresPerUnit }));
      const metadata = waterComponentToDxfShape(component).engineeringData;
      const record = (id:string, points:{x:number;y:number}[], type:'polyline'|'circle'='polyline', radius?:number):DxfShape => ({
        id, type, points:toDrawingPoints(points), ...(radius===undefined?{}:{radius:radius/metresPerUnit}),
        layer:waterLayerName(component.kind), ...(metadata?{engineeringData:metadata}:{})
      });
      if (component.kind === 'pipe') return [record('W-' + component.id, component.geometry)];
      if (component.kind === 'bend') return [record('W-' + component.id, buildBendCentreline(component, 24))];
      if (component.kind === 'reducer') return [record('W-' + component.id, buildReducerCentreline(component))];
      if (component.kind === 'tee') return buildTeeCentreline(component).map((points, branch) => record('W-' + component.id + '-' + branch, points, 'polyline'));
      return [record('W-' + component.id + '-' + index, component.geometry.slice(0, 1), 'circle', 0.15)];
    });
    const occtAnnotations: DraftAnnotation[] = [];
    const drawingScaleDenominator=Number(drafting.sheet.scale.split(':')[1])||100;
    shapes.forEach(shape => {
      const annotation=shape.annotation;
      if(!annotation||!shape.points[0]) return;
      const paperTextHeightMm=annotation.height*1000/drawingScaleDenominator;
      const at=annotation.kind==='leader'?shape.points[shape.points.length-1]:shape.points[0];
      occtAnnotations.push({id:shape.id,kind:'text',layer:shape.layer,at:{...at},text:annotation.text,heightMm:paperTextHeightMm,rotationDeg:(annotation.rotation??0)*180/Math.PI});
    });
    const exportDocument={...drafting,annotations:[...drafting.annotations,...occtAnnotations]};
    const blockInterop=resolveOcctBlockInterop(occtDocumentStoreRef.current,blockDefinitions,blockInstances);
    const dxf = exportDraftingDxf([...shapes, ...waterDrawing], exportDocument, metresPerUnit, { cadBlockDefinitionsJson: JSON.stringify(blockInterop.definitions), cadBlockInstancesJson: JSON.stringify(blockInterop.instances), cadXrefsJson:JSON.stringify(occtDocumentStoreRef.current?.services?.xrefs??[]), cadDimensionStyleJson: JSON.stringify(drafting.dimensionStyle ?? null), cadSheetJson: JSON.stringify(drafting.sheet), cadSheetsJson: JSON.stringify(drafting.sheets), cadDraftingStandard: drafting.standard, cadGisReferenceJson: JSON.stringify(cadGisReference) });
    const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'rayanaqua-drawing.dxf';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const formatLength = (drawingUnits: number) => calibratedMetresPerUnit
    ? ((drawingUnits * calibratedMetresPerUnit) * (units === 'mm' ? 1000 : 1)).toFixed(3) + ' ' + units
    : drawingUnits.toFixed(3) + ' drawing units (unscaled)';
  const selectedMetrics = selectedShape ? (() => {
    if (selectedShape.type === 'circle') return 'Radius: ' + formatLength(selectedShape.radius || 0) + ' · Diameter: ' + formatLength((selectedShape.radius || 0) * 2);
    if (selectedShape.type === 'rect') {
      const a = selectedShape.points[0], b = selectedShape.points[1];
      return 'Width: ' + formatLength(Math.abs(b.x - a.x)) + ' · Height: ' + formatLength(Math.abs(b.y - a.y));
    }
    const points = selectedShape.points;
    let total = 0;
    for (let i = 0; i < points.length-1; i++) {
      const bulge=selectedShape.bulges?.[i]||0;
      const chord=Math.hypot(points[i+1].x-points[i].x,points[i+1].y-points[i].y);
      total += Math.abs(bulge)<1e-12?chord:(chord*(1+bulge*bulge)/(4*Math.abs(bulge)))*Math.abs(4*Math.atan(bulge));
    }
    return (selectedShape.type === 'line' ? 'Length: ' : 'Total path length: ') + formatLength(total);
  })() : '';
  const waterLayerName = (kind: WaterComponentKind) => kind === 'pipe' ? 'WATER_PIPE' : kind === 'valve' ? 'WATER_VALVE' : kind === 'chamber' ? 'WATER_CHAMBER' : ['tank','reservoir','source','hydrant'].includes(kind) ? 'WATER_STRUCTURE' : 'WATER_FITTING';
  const layerNames = Array.from(new Set([...drafting.layers.map(item => item.name), ...shapes.map(shape => shape.layer || '0')])).sort();
  const visibleShapes = shapes.filter(shape => drafting.layers.find(item => item.name === (shape.layer || '0'))?.visible !== false);
  const renderedWaterComponents = waterCad.components.filter(component => drafting.layers.find(item => item.name === waterLayerName(component.kind))?.visible !== false).map(component => {
    const pts = component.geometry.map(point => ({ x: point.x / (calibratedMetresPerUnit || 1), y: point.y / (calibratedMetresPerUnit || 1) }));
    const p = pts[0] || {x:0,y:0};
    const selected = selectedWaterId === component.id;
    const hydraulicItem = hydraulicOverlay?.items.find(item => item.componentId === component.id);
    const stroke = selected ? '#d04d3f' : hydraulicItem?.colour || '#087e83';
    const resultText=hydraulicItem ? ' · '+hydraulicItem.label : '';
    const sw = Math.max(viewBox.width / 700, 1.2);
    const projectPoints = (points: {x:number;y:number}[]) => points.map(point => ({ x: point.x / (calibratedMetresPerUnit || 1), y: point.y / (calibratedMetresPerUnit || 1) }));
    if (component.kind === 'bend') {
      const arc = projectPoints(buildBendCentreline(component, 20));
      return <g key={component.id} data-water-id={component.id}><polyline points={arc.map(q => q.x + ',' + q.y).join(' ')} fill="none" stroke={stroke} strokeWidth={sw * 3} /><text x={p.x + 5} y={p.y - 6} fontSize={Math.max(viewBox.width / 90, 8)} fill={stroke}>{component.properties.tag}{resultText}</text></g>;
    }
    if (component.kind === 'tee') {
      const branches = buildTeeCentreline(component).map(projectPoints);
      return <g key={component.id} data-water-id={component.id} fill="none" stroke={stroke} strokeWidth={sw * 3}><polyline points={branches[0].map(q => q.x + ',' + q.y).join(' ')} /><polyline points={branches[1].map(q => q.x + ',' + q.y).join(' ')} /><circle cx={p.x} cy={p.y} r={sw * 2} fill={stroke} /><text x={p.x + 13 * sw} y={p.y} fill={stroke} stroke="none" fontSize={Math.max(viewBox.width / 90, 8)}>{component.properties.tag}{resultText}</text></g>;
    }
    if (component.kind === 'reducer') {
      const ends = projectPoints(buildReducerCentreline(component));
      const dx = ends[1].x - ends[0].x, dy = ends[1].y - ends[0].y;
      const length = Math.hypot(dx, dy) || 1, nx = -dy / length, ny = dx / length;
      const d1 = (component.properties.nominalDiameterMm ?? 110) / 1000 / (calibratedMetresPerUnit || 1);
      const d2 = (component.properties.outletDiameterMm ?? 90) / 1000 / (calibratedMetresPerUnit || 1);
      const polygon = [[ends[0].x + nx*d1/2, ends[0].y + ny*d1/2], [ends[1].x + nx*d2/2, ends[1].y + ny*d2/2], [ends[1].x - nx*d2/2, ends[1].y - ny*d2/2], [ends[0].x - nx*d1/2, ends[0].y - ny*d1/2]].map(q => q.join(',')).join(' ');
      return <g key={component.id} data-water-id={component.id}><polygon points={polygon} fill="#e4f4f2" stroke={stroke} strokeWidth={sw * 2} /><text x={p.x + 5} y={p.y - 8} fontSize={Math.max(viewBox.width / 90, 8)} fill={stroke}>{component.properties.tag}{resultText}</text></g>;
    }
    if (component.kind === 'pipe' && pts.length > 1) {
      let flowArrow:string|null=null;
      if(hydraulicItem?.direction&&hydraulicItem.direction!=='stagnant'){
        const index=Math.max(0,Math.floor((pts.length-1)/2));
        let a=pts[index],b=pts[Math.min(index+1,pts.length-1)];
        if(hydraulicItem.direction==='reverse'){const swap=a;a=b;b=swap;}
        const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1,ux=dx/length,uy=dy/length,nx=-uy,ny=ux,size=Math.max(viewBox.width/180,6),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2},tip={x:mid.x+ux*size,y:mid.y+uy*size},base={x:mid.x-ux*size*0.65,y:mid.y-uy*size*0.65};
        flowArrow=[tip.x+','+tip.y,(base.x+nx*size*0.55)+','+(base.y+ny*size*0.55),(base.x-nx*size*0.55)+','+(base.y-ny*size*0.55)].join(' ');
      }
      return <g key={component.id} data-water-id={component.id}><polyline points={pts.map(q=>q.x+','+q.y).join(' ')} fill="none" stroke={stroke} strokeWidth={sw*3} />{flowArrow&&<polygon points={flowArrow} fill={stroke}/>}<text x={p.x+5} y={p.y-6} fontSize={Math.max(viewBox.width/90,8)} fill={stroke}>{component.properties.tag}{hydraulicItem ? ' · ' + hydraulicItem.label : ''}</text></g>;
    }
    if (component.kind === 'tank' || component.kind === 'reservoir') return <g key={component.id} data-water-id={component.id}><circle cx={p.x} cy={p.y} r={12*sw} fill="#e4f4f2" stroke={stroke} strokeWidth={sw*2}/><text x={p.x+14*sw} y={p.y} fontSize={Math.max(viewBox.width/90,8)} fill={stroke}>{component.properties.tag}{resultText}</text></g>;
    if (component.kind === 'pump') return <g key={component.id} data-water-id={component.id}><path d={`M ${p.x-10*sw} ${p.y-9*sw} L ${p.x+10*sw} ${p.y} L ${p.x-10*sw} ${p.y+9*sw} Z`} fill="#e4f4f2" stroke={stroke} strokeWidth={sw*2}/><text x={p.x+14*sw} y={p.y} fontSize={Math.max(viewBox.width/90,8)} fill={stroke}>{component.properties.tag}{resultText}</text></g>;
    const symbol = component.kind === 'valve' ? <path d={`M ${p.x-9*sw} ${p.y-8*sw} L ${p.x} ${p.y} L ${p.x-9*sw} ${p.y+8*sw} M ${p.x+9*sw} ${p.y-8*sw} L ${p.x} ${p.y} L ${p.x+9*sw} ${p.y+8*sw}`} /> : <rect x={p.x-8*sw} y={p.y-8*sw} width={16*sw} height={16*sw} />;
    return <g key={component.id} data-water-id={component.id} fill="none" stroke={stroke} strokeWidth={sw*2}>{symbol}<text x={p.x+13*sw} y={p.y} fontSize={Math.max(viewBox.width/90,8)} fill={stroke} stroke="none">{component.properties.tag}{resultText}</text></g>;
  });

  const renderedAnnotations = drafting.annotations.filter(item => annotationsVisible && drafting.layers.find(l => l.name === item.layer)?.visible !== false).map(item => {
    const layerStyle = drafting.layers.find(l => l.name === item.layer);
    const color = layerStyle?.color || '#202020';
    const scale = Number(drafting.sheet.scale.split(':')[1]) || 100;
    const paperHeight = (mm: number) => mm * scale / 1000 / (calibratedMetresPerUnit || 1);
    const toDrawing = (p: Point2D) => ({ x: p.x / (calibratedMetresPerUnit || 1), y: p.y / (calibratedMetresPerUnit || 1) });
    if (item.kind === 'text') { const at = toDrawing(item.at); return <text key={item.id} x={at.x} y={at.y} transform={item.rotationDeg ? `rotate(${item.rotationDeg} ${at.x} ${at.y})` : undefined} fontSize={paperHeight(item.heightMm)} fill={color}>{item.text}</text>; }
    if (item.kind === 'leader') { const pts = item.points.map(toDrawing); const last = pts[pts.length - 1]; return <g key={item.id}><polyline points={pts.map(p => p.x + ',' + p.y).join(' ')} fill='none' stroke={color}/><text x={last.x + paperHeight(1.5)} y={last.y - paperHeight(1)} fontSize={paperHeight(item.textHeightMm)} fill={color}>{item.text}</text></g>; }
    if (item.kind === 'radial') {
      const resolved = resolveAssociativeRadialDimension(item, shapes, calibratedMetresPerUnit || 1), center = toDrawing(resolved.center), radius = resolved.radiusM / (calibratedMetresPerUnit || 1);
      const direction = { x: Math.cos(item.leaderAngleRad), y: Math.sin(item.leaderAngleRad) }, edge = { x: center.x + direction.x * radius, y: center.y + direction.y * radius }, opposite = { x: center.x - direction.x * radius, y: center.y - direction.y * radius };
      const label = (item.dimensionType === 'radius' ? 'R ' : 'Ø ') + formatStyledDimension(item.dimensionType === 'radius' ? resolved.radiusM : resolved.radiusM * 2, dimensionStyle);
      return <g key={item.id} fill='none' stroke={color}>{item.dimensionType === 'diameter' ? <line x1={opposite.x} y1={opposite.y} x2={edge.x} y2={edge.y}/> : <line x1={center.x} y1={center.y} x2={edge.x} y2={edge.y}/>}<line x1={center.x-paperHeight(1.5)} y1={center.y} x2={center.x+paperHeight(1.5)} y2={center.y}/><line x1={center.x} y1={center.y-paperHeight(1.5)} x2={center.x} y2={center.y+paperHeight(1.5)}/><text x={edge.x+paperHeight(2)} y={edge.y-paperHeight(1)} fontSize={paperHeight(dimensionStyle.textHeightMm)} fill={color} stroke='none'>{label}</text></g>;
    }
    if (item.kind === 'angular') {
      const resolved = resolveAssociativeAngularDimension(item, shapes, calibratedMetresPerUnit || 1), g = calculateAngularDimension(resolved.vertex, resolved.rayA, resolved.rayB, item.offsetM);
      const pts = Array.from({length:25},(_,i)=>{const a=g.arc.startAngleRad+(g.arc.endAngleRad-g.arc.startAngleRad)*i/24;return toDrawing({x:g.arc.center.x+Math.cos(a)*g.arc.radius,y:g.arc.center.y+Math.sin(a)*g.arc.radius});});
      const at = toDrawing(g.labelPoint), label = (measureAngularDimension(resolved)*180/Math.PI).toFixed(item.precision)+'°';
      return <g key={item.id} fill='none' stroke={color}><polyline points={pts.map(p=>p.x+','+p.y).join(' ')}/><line x1={resolved.vertex.x/(calibratedMetresPerUnit||1)} y1={resolved.vertex.y/(calibratedMetresPerUnit||1)} x2={resolved.rayA.x/(calibratedMetresPerUnit||1)} y2={resolved.rayA.y/(calibratedMetresPerUnit||1)}/><line x1={resolved.vertex.x/(calibratedMetresPerUnit||1)} y1={resolved.vertex.y/(calibratedMetresPerUnit||1)} x2={resolved.rayB.x/(calibratedMetresPerUnit||1)} y2={resolved.rayB.y/(calibratedMetresPerUnit||1)}/><text x={at.x} y={at.y} fontSize={paperHeight(dimensionStyle.textHeightMm)} fill={color} stroke='none'>{label}</text></g>;
    }
    const resolved = resolveAssociativeDimension(item, shapes, calibratedMetresPerUnit || 1);
    const a = toDrawing(resolved.a), b = toDrawing(resolved.b);
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length, ny = dx / length, off = item.offsetM / (calibratedMetresPerUnit || 1);
    const p1 = { x: a.x + nx * off, y: a.y + ny * off }, p2 = { x: b.x + nx * off, y: b.y + ny * off };
    const label = item.association ? formatStyledDimension(measureDimension(resolved), dimensionStyle) : item.textOverride || formatDimension(measureDimension(resolved), item.precision, drafting.sheet.units);
    const h = paperHeight(dimensionStyle.textHeightMm), mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    return <g key={item.id} fill='none' stroke={color} strokeWidth={Math.max(viewBox.width / 1800, 0.45)}><line x1={a.x} y1={a.y} x2={p1.x} y2={p1.y}/><line x1={b.x} y1={b.y} x2={p2.x} y2={p2.y}/><line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y}/><text x={mid.x} y={mid.y - h * 0.2} transform={item.textRotationDeg ? `rotate(${item.textRotationDeg} ${mid.x} ${mid.y - h * 0.2})` : undefined} textAnchor='middle' fontSize={h} fill={color} stroke='none'>{label}</text></g>;
  });
  const renderedShapes = visibleShapes.map(shape => {
    const layerStyle = drafting.layers.find(item => item.name === (shape.layer || '0'));
    const color = shape.color || layerStyle?.color || '#ffffff';
    const lineWeight = showLineweights ? Math.max(0.7, (shape.lineWeightMm || layerStyle?.lineWeightMm || 0.25) * 5) : 1;
    const lineType=shape.lineType||layerStyle?.lineType;
    const dashArray = lineType === 'DASHED' || lineType === 'HIDDEN' ? '8 5' : lineType === 'CENTER' ? '12 4 2 4' : lineType === 'PHANTOM' ? '12 4 2 4 2 4' : undefined;
    if (shape.type === 'circle') {
      return <circle data-shape-id={shape.id} key={shape.id} cx={shape.points[0].x} cy={shape.points[0].y} r={shape.radius || 12} fill={shape.fill||'none'} fillOpacity={shape.fillOpacity??1} stroke={selectedShapeIds.includes(shape.id) ? '#d04d3f' : color} strokeWidth={selectedShapeIds.includes(shape.id) ? 4 : lineWeight} strokeDasharray={dashArray} />;
    }
    if (shape.type === 'rect') {
      const a = shape.points[0];
      const b = shape.points[1];
      return <rect data-shape-id={shape.id} key={shape.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={shape.fill||'none'} fillOpacity={shape.fillOpacity??1} stroke={selectedShapeIds.includes(shape.id) ? '#d04d3f' : color} strokeWidth={selectedShapeIds.includes(shape.id) ? 4 : lineWeight} strokeDasharray={dashArray} />;
    }
    if (shape.type === 'line') {
      return <line data-shape-id={shape.id} key={shape.id} x1={shape.points[0].x} y1={shape.points[0].y} x2={shape.points[1].x} y2={shape.points[1].y} stroke={selectedShapeIds.includes(shape.id) ? '#d04d3f' : color} strokeWidth={selectedShapeIds.includes(shape.id) ? 5 : lineWeight} strokeDasharray={dashArray} />;
    }
    return <path data-shape-id={shape.id} key={shape.id} d={polylineSvgPath(shape)} fill={shape.fill||'none'} fillOpacity={shape.fillOpacity??1} stroke={selectedShapeIds.includes(shape.id) ? '#d04d3f' : color} strokeWidth={selectedShapeIds.includes(shape.id) ? 5 : lineWeight} strokeDasharray={dashArray} />;
  });

  function executeCadAction(action: CadToolAction, toolLabel = '') {
    // The OCCT viewport owns every model-space and drawing-document command.
    // Host shell handlers are reserved for navigation and explicit document lifecycle.
    if (view === '2d' && isOcct2DCommandAction(action, toolLabel)) {
      const label = toolLabel.trim().toUpperCase().replace(/\s+/g, ' ');
      if (action === 'open-annotate' && label === 'ANNOTATION TOOLS') {
        setRibbonTab('Annotate');
        setMessage('Annotation tools opened. Choose a dimension, text or leader command.');
        return;
      }
      if (action === 'open-modify' && label === 'MODIFY TOOLS') {
        setRibbonTab('Modify');
        setMessage('Modify tools opened. Choose an editing command.');
        return;
      }
      const command = resolveOcctCadCommand(action, toolLabel);
      if (isOcct2DCommandAction(action, toolLabel)) {
        if (!command) {
          setMessage((toolLabel || action) + ' is not currently supported by the active OCCT command engine; no legacy drawing operation was run.');
          return;
        }
        const frame = v3FrameRef.current?.contentWindow;
        if (!frame) { setMessage('AquaCAD OCCT viewport is not ready; command was not started.'); return; }
        const commands=[command];
        if (action === 'draw-circle') {
          const circleOption = label.includes('2-POINT') ? '2P' : label.includes('3-POINT') ? '3P' : label.includes('CENTER DIAMETER') ? 'D' : '';
          if (circleOption) commands.push(circleOption);
        }
        const execute=(frame as Window & {__AQUACAD_OCCT_EXECUTE__?:(value:string)=>void}).__AQUACAD_OCCT_EXECUTE__;
        if(occtViewportReadyRef.current&&typeof execute==='function'){commands.forEach(value=>execute(value));setMessage('OCCT ' + command + ' command activated in the ready viewport.');}
        else {pendingOcctCommandsRef.current.push(...commands);frame.postMessage({type:'AQUACAD_OCCT_READY_REQUEST'},window.location.origin);setMessage('Waiting for the OCCT viewport; '+command+' queued.');}
        
        return;
      }
    }
    switch (action) {
      case 'draw-line': setMode('line'); setDraft([]); setMessage('LINE: specify the first point in the drawing.'); break;
      case 'draw-polyline': setMode('polyline'); setDraft([]); setMessage('PLINE: specify the start point. Enter or use Finish Polyline to commit.'); break;
      case 'draw-polygon': setMode('polygon'); setDraft([]); setMessage('POLYGON: specify the centre, then a vertex. Set the side count before placing.'); break;
      case 'draw-spline': setMode('spline'); setDraft([]); setMessage('SPLINE: pick at least three fit points, then press Enter or double-click to finish.'); break;
      case 'draw-revision-cloud': setMode('revision-cloud'); setDraft([]); setMessage('REVISION CLOUD: specify opposite rectangle corners to generate a scalloped cloud boundary.'); break;
      case 'draw-rectangle': setMode('rect'); setDraft([]); setMessage('RECTANGLE: specify the first corner, then the opposite corner.'); break;
      case 'draw-circle': { const label=toolLabel.toLowerCase(); const method=label.includes('diameter')?'center-diameter':label.includes('2-point')||label.includes('two-point')?'two-point':label.includes('3-point')||label.includes('three-point')?'three-point':'center-radius'; setMode('circle'); setDraft([]); setCircleMethod(method); setMessage('CIRCLE ('+method+'): specify the required construction points in the drawing or command line.'); break; }
      case 'draw-ellipse': setMode('ellipse'); setDraft([]); setEllipseMethod(toolLabel.toLowerCase().includes('axis')?'axis-endpoints':'corner-corner'); setMessage('ELLIPSE: '+(toolLabel.toLowerCase().includes('axis')?'specify major-axis endpoints, then the minor-axis point.':'specify opposite bounding corners.')); break;
      case 'draw-arc': setMode('arc'); setDraft([]); setArcMethod(toolLabel.toLowerCase().includes('center')?'center-start-angle':'three-point'); setMessage('ARC: '+(toolLabel.toLowerCase().includes('center')?'specify centre, start point and sweep angle.':'specify start, point on arc, and end.')); break;
      case 'select': setMode('select'); setDraft([]); setDraftTool('none'); setActiveWaterTool(null); setPanMode(false); setMessage('Selection mode active. Click an entity or drag a window.'); break;
      case 'erase': deleteSelectedShape(); break;
      case 'undo': setHistory(current => undoHistory(current)); setMessage('Undo applied.'); break;
      case 'redo': setHistory(current => redoHistory(current)); setMessage('Redo applied.'); break;
      case 'pan': setPanMode((value: boolean) => !value); setMessage(panMode ? 'Pan mode disabled.' : 'Pan mode enabled. Drag the drawing to pan.'); break;
      case 'zoom-extents': zoomToDrawingExtents(); break;
      case 'toggle-osnap': setSnapEnabled((value: boolean) => !value); setMessage('Object snap toggled.'); break;
      case 'toggle-grid': setGridSnapEnabled((value: boolean) => !value); setMessage('Grid snap toggled.'); break;
      case 'toggle-ortho': setOrthoEnabled((value: boolean) => !value); setMessage('Ortho toggled.'); break;
      case 'toggle-polar': setPolarEnabled((value: boolean) => !value); setMessage('Polar tracking toggled.'); break;
      case 'dimension': {
        const inquiry=toolLabel.trim().toLowerCase();
        if(inquiry==='dimension style'){setRibbonTab('Annotate');setMessage('Dimension Style settings are available in Annotate. New dimensions use the active ISO/BS/ANSI style and precision.');break;}
        if(inquiry==='id point'||inquiry==='measure: point'){
          if(selectedShape?.points[0]){const point=selectedShape.points[0],result=identifyCadPoint(point,shapes as Shape[],0.02);setMessage(result?'ID Point: entity '+result.entityId+' · layer '+result.layer+' · X '+result.nearest.x.toFixed(3)+' · Y '+result.nearest.y.toFixed(3)+' · distance '+result.distance.toFixed(4):'No entity found within the 0.02 drawing-unit inquiry tolerance.');}
          else{setPointInquiryActive(true);setMessage('ID Point: click a point in the drawing to identify its nearest entity, layer and coordinates.');}break;
        }
        if(inquiry==='measure: volume'){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setMessage('3D Volume inquiry requires a valid OpenCascade B-rep solid. Create or import a STEP solid; the inspector reports computed volume in cubic metres.');break;}
        setRibbonTab('Annotate');const label=toolLabel.toLowerCase(),kind=label.includes('linear')?'linear':label.includes('aligned')?'aligned':label.includes('angular')?'angular':label.includes('radius')?'radius':label.includes('diameter')?'diameter':label.includes('ordinate')?'ordinate':label.includes('baseline')?'baseline':label.includes('chain')?'chain':dimensionKind;
        setDimensionKind(kind);setDraftTool('dimension');setAnnotationDraft([]);setMessage((toolLabel||'DIMENSION')+': select the required geometry points for '+kind+' dimensioning.');break;
      }
      case 'text': setRibbonTab('Annotate'); if(toolLabel.trim().toLowerCase().includes('style'))setMessage('Text Style settings are available in Annotate. Existing annotations retain explicit text height.');else{setDraftTool('text');setMessage('TEXT: click the drawing to place a text note.');}break;
      case 'leader': setRibbonTab('Annotate'); if(toolLabel.trim().toLowerCase().includes('style'))setMessage('Multileader Style settings are available in Annotate. New leaders use the active text height and arrow size.');else{setDraftTool('leader');setAnnotationDraft([]);setMessage('LEADER: click the arrow point, then the text landing point.');}break;
      case 'new-drawing': {
        if ((shapes.length || waterCad.components.length) && !window.confirm('Start a new drawing? Current CAD geometry and the linked water network will be cleared from this project drawing.')) break;
        setHistory(createHistory<Shape[]>([]));
        setWaterCad(current => ({ ...current, components: [] }));
        setDrafting(createDraftingDocument());
        setSelectedShapeIds([]); setSelectedShapeId('');
        setDraft([]); setWaterDraft([]); setAnnotationDraft([]);
        setDraftTool('none'); setActiveWaterTool(null); setPreviewShapes(null);
        setMode('select'); setView('2d'); setViewBox({ x: 0, y: 0, width: WIDTH, height: HEIGHT });
        setRibbonTab('Home'); setMessage('New project drawing created. Save when you are ready to persist it.');
        break;
      }
      case 'save': void saveDrawing(); break;
      case 'open-dxf': {
        const operation=toolLabel.trim().toLowerCase();
        if(operation.includes('step')){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setOcctCommandRequest({name:'import-step',token:++occtCommandCounter.current});}
        else if(operation.includes('stl')){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setOcctCommandRequest({name:'import-stl',token:++occtCommandCounter.current});}
        else if(operation.includes('iges')){igesFileRef.current?.click();setMessage('Choose an IGES file. The current importer supports planar line, point and circular-arc wireframe entities; 3D solids/surfaces require TKDEIGES in the OCCT build.');}
        else if(operation.includes('svg')){svgFileRef.current?.click();setMessage('Choose an SVG file. Supported primitives are line, rect, circle, polyline, polygon and straight-segment paths.');}
        else if(operation.includes('pdf')){pdfFileRef.current?.click();setMessage('Choose a PDF to attach as a project reference.');}
        else fileRef.current?.click();
        break;
      }
      case 'water-pipe': addWaterComponent('pipe'); break;
      case 'water-bend': addWaterComponent('bend'); break;
      case 'water-tee': addWaterComponent('tee'); break;
      case 'water-reducer': addWaterComponent('reducer'); break;
      case 'water-valve': addWaterComponent('valve'); break;
      case 'water-pump': addWaterComponent('pump'); break;
      case 'water-tank': addWaterComponent('tank'); break;
      case 'run-epanet': setRibbonTab('Analyze'); void runProjectHydraulics(); break;
      case 'import-epanet': setEpanetImportMode('replace'); epanetFileRef.current?.click(); break;
      case 'export-epanet': downloadEpanetInput(); break;
      case 'export-dxf': {
        const operation=toolLabel.trim().toLowerCase();
        if(operation.includes('pdf'))exportSheetSvg(true);
        else if(operation.includes('svg'))exportSheetSvg(false);
        else if(operation.includes('image')){
          const sheetSvg=exportSheetSvg(false,drafting.sheet,true) as string,url=URL.createObjectURL(new Blob([sheetSvg],{type:'image/svg+xml'})),image=new Image();
          image.onload=()=>{const dimensions=sheetDimensionsMm(drafting.sheet),canvas=document.createElement('canvas');canvas.width=2400;canvas.height=Math.round(2400*dimensions.heightMm/dimensions.widthMm);const context=canvas.getContext('2d');if(!context){URL.revokeObjectURL(url);setMessage('Image export failed: canvas context unavailable.');return;}context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);canvas.toBlob(blob=>{URL.revokeObjectURL(url);if(!blob){setMessage('Image export failed to encode PNG.');return;}const pngUrl=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=pngUrl;anchor.download='rayanaqua-drawing.png';anchor.click();URL.revokeObjectURL(pngUrl);setMessage('Exported the current drawing sheet as a 2400-pixel-wide PNG image.');},'image/png');};image.onerror=()=>{URL.revokeObjectURL(url);setMessage('Image export failed to render the SVG sheet.');};image.src=url;
        } else if(operation.includes('publish')||operation.includes('batch plot')||operation.includes('sheet set publish')){setView('2d');v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_OCCT_COMMAND',text:'PUBLISH'},window.location.origin);setMessage('Publishing the active OCCT paper layout through the PDF plot pipeline.');}
        else if(operation.includes('plot style')||operation.includes('plotter manager')){setView('2d');v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_OCCT_COMMAND',text:'PLOT'},window.location.origin);setMessage('Opening the OCCT plot settings workflow.');}
        else if(operation.includes('imprint')){setView('2d');v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_OCCT_COMMAND',text:'IMPRINT'},window.location.origin);setMessage('Imprinting selected 2D OCCT entities at their shared intersections.');}
        else if(operation.includes('3d print')){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setOcctCommandRequest({name:'export-stl',token:++occtCommandCounter.current});}
        else if(operation.includes('iges')){try{const entities=[...shapes,...waterCad.components.filter(c=>c.geometry.length>1).map(c=>({id:'water-'+c.id,type:'polyline' as const,points:c.geometry.map(p=>({x:p.x,y:p.y})),layer:'WATER_NETWORK'}))];downloadWaterFile('rayanaqua-drawing.igs',exportIgesWireframe(entities),'application/iges');setMessage('Exported planar IGES wireframe geometry. 3D solids, surfaces, elevations and unit metadata are not represented by this lightweight exporter.');}catch(error){setMessage(error instanceof Error?error.message:'IGES export failed.');}}
        else if(operation.includes('dxf'))downloadDxf();
        else if(operation.includes('step')){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setOcctCommandRequest({name:'export-step',token:++occtCommandCounter.current});}
         else if(operation.includes('stl')){setWorkspace('3D Modeling');setRibbonTab('3D Tools');setView('3d');setOcctCommandRequest({name:'export-stl',token:++occtCommandCounter.current});}
        else setMessage(toolLabel+' export is not implemented; no file with a misleading format extension was generated.');
        break;
      }
      case 'export-pid':
        try { downloadWaterFile('RayanAqua-water-PID.svg', exportWaterPidSvg(waterCad, projectId + ' · Water P&ID'), 'image/svg+xml'); setMessage('P&ID SVG exported. Review topology, tags and open-end warnings before issue.'); }
        catch (error) { setMessage(error instanceof Error ? error.message : 'P&ID export failed.'); }
        break;
      case 'export-profile':
        try { downloadWaterFile('rayanaqua-pipeline-profiles.csv', exportWaterProfilesCsv(waterCad, terrainGrid || undefined, terrainProfileSpacingM), 'text/csv'); setMessage('Pipe profiles exported. Blank elevations indicate missing survey/terrain data.'); }
        catch (error) { setMessage(error instanceof Error ? error.message : 'Profile export failed.'); }
        break;
      case 'export-isometric':
        try { downloadWaterFile('rayanaqua-water-isometric.svg', exportWaterIsometricSvg(waterCad, projectId + ' · Water network isometric'), 'image/svg+xml'); setMessage('Water network isometric exported. Components without surveyed Z remain schematic.'); }
        catch (error) { setMessage(error instanceof Error ? error.message : 'Isometric export failed.'); }
        break;
      case 'export-boq': downloadWaterBoq(); break;
      case 'clash-check': if(view==='3d'){setRibbonTab('3D Modeling');setOcctCommandRequest({name:'interfere',token:++occtCommandCounter.current});setMessage('Checking the two loaded OCCT B-rep operands for common volume.');}else{setRibbonTab('Analyze');setOcctCommandRequest({name:'clash',token:++occtCommandCounter.current});setMessage('Running 2D clash detection inside the OCCT drawing engine.');} break;
      case 'drawing-audit': setRibbonTab('Manage'); setView('2d'); setOcctCommandRequest({name:'audit',token:++occtCommandCounter.current}); setMessage('Running the OCCT drawing audit against geometry, layers, annotations and constraints.'); break;
      case 'open-modify': {
        setRibbonTab('Home');
        const operation = toolLabel.trim().toUpperCase();
        if(operation==='POINT'){setMode('point');setDraft([]);setMessage('POINT: click a location to place a drawing point marker.');break;}
        if(operation==='DONUT'){setMode('donut');setDraft([]);setMessage('DONUT: specify centre, outer radius and inner radius.');break;}
        if(operation==='WIPEOUT'){setMode('wipeout');setDraft([]);setMessage('WIPEOUT: specify opposite rectangle corners to create a masking boundary.');break;}
        if(operation==='EDIT POLYLINE'||operation==='EDIT SPLINE'){
          const target=selectedShapes.length===1?selectedShapes[0]:null;
          if(!target||target.type!=='polyline'||target.points.length<2){setMessage(operation+': select exactly one polyline/spline with at least two vertices.');break;}
          setGripIndex(0);setGripTargetPoint(target.points[0]);setRibbonTab('Home');
          setMessage(operation+': vertex grip editing is ready. Change Grip index and target coordinates in the Grip & Preview panel, then Move Grip and Apply Preview.');
          break;
        }
        if(operation==='EDIT HATCH'){
          const targets=selectedShapes.filter(shape=>shape.fill!==undefined);
          if(!targets.length){setMessage('EDIT HATCH: select one or more filled closed boundaries. Apply Hatch or Gradient first if the boundary has no fill.');break;}
          setShapes(current=>current.map(shape=>selectedShapeIds.includes(shape.id)?{...shape,fillOpacity:Math.max(0.1,Math.min(1,(shape.fillOpacity??0.72)-0.1))}:shape));
          setMessage('Edited hatch fill opacity for '+targets.length+' selected boundaries. Repeat Edit Hatch to step opacity down; use Hatch/Gradient to reapply a fill.');
          break;
        }
        if(operation==='HATCH'||operation==='GRADIENT'){
          if(!selectedShapes.length){setMessage(operation+': select a closed boundary, circle or rectangle first.');break;}
          const invalid=selectedShapes.filter(shape=>shape.type==='line'||(shape.type==='polyline'&&!shape.closed));
          if(invalid.length){setMessage(operation+': selected boundaries must be closed polylines, circles or rectangles. No geometry was changed.');break;}
          setShapes(current=>current.map(shape=>selectedShapeIds.includes(shape.id)?{...shape,fill:operation==='GRADIENT'?'url(#cad-gradient)':'#e7c98c',fillOpacity:0.72}:shape));
          setMessage(operation==='HATCH'?'Solid hatch fill applied to selected closed boundaries.':'Gradient fill applied to selected closed boundaries.');break;
        }
        if(operation==='DIVIDE'){
          if(selectedShapes.length!==1||(selectedShapes[0].type!=='line'&&selectedShapes[0].type!=='polyline')){setMessage('DIVIDE requires one selected line or polyline.');break;}
          const target=selectedShapes[0],points=target.points,segments=points.slice(1).map((b,index)=>({a:points[index],b,length:Math.hypot(b.x-points[index].x,b.y-points[index].y)})),total=segments.reduce((sum,item)=>sum+item.length,0),count=Math.max(2,Math.floor(arrayColumns));
          if(total<=0){setMessage('DIVIDE cannot split a zero-length entity.');break;}
          const markers:Shape[]=[];
          for(let index=1;index<count;index++){let remaining=total*index/count,at=segments[segments.length-1].b;for(const segment of segments){if(remaining<=segment.length){const t=segment.length?remaining/segment.length:0;at={x:segment.a.x+(segment.b.x-segment.a.x)*t,y:segment.a.y+(segment.b.y-segment.a.y)*t};break;}remaining-=segment.length;}markers.push({id:makeId(),type:'circle',points:[at],radius:Math.max(1,viewBox.width/1200),layer:target.layer});}
          setShapes(current=>[...current,...markers]);setMessage('DIVIDE placed '+markers.length+' point markers across '+count+' equal segments.');break;
        }
        if (!selectedShapes.length && operation !== 'OVERKILL') {
          setMessage(operation + ': select the required drawing entities first, then repeat the command.');
          break;
        }
        try {
          if (operation === 'MOVE') {
            previewDrawing(shapes.map(shape => selectedShapeIds.includes(shape.id) ? moveEntities([shape], { x: moveDeltaX, y: moveDeltaY })[0] : shape), 'MOVE');
          } else if (operation === 'COPY') {
            previewDrawing([...shapes, ...copyEntities(selectedShapes, { x: moveDeltaX, y: moveDeltaY })], 'COPY');
          } else if (operation === 'ROTATE') {
            const pivot = selectedShapes[0].points[0];
            previewDrawing(shapes.map(shape => selectedShapeIds.includes(shape.id) ? rotateEntities([shape], pivot, commandAngle)[0] : shape), 'ROTATE');
          } else if (operation === 'MIRROR') {
            const axisStart = selectedShapes[0].points[0];
            const axisEnd = { x: axisStart.x, y: axisStart.y + 1 };
            previewDrawing(shapes.map(shape => selectedShapeIds.includes(shape.id) ? mirrorEntities([shape], axisStart, axisEnd)[0] : shape), 'MIRROR');
          } else if (operation === 'SCALE') {
            if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) throw new Error('Scale factor must be greater than zero.');
            const pivot = selectedShapes[0].points[0];
            const transformed = scaleEntities(selectedShapes, pivot, scaleFactor);
            const byId = new Map(transformed.map(item => [item.id, item]));
            previewDrawing(shapes.map(shape => byId.get(shape.id) || shape), 'SCALE');
          } else if (operation === 'RECTANGULAR ARRAY' || operation === 'ARRAY') {
            previewDrawing([...shapes, ...rectangularArray(selectedShapes, arrayRows, arrayColumns, arraySpacing, arraySpacing)], 'ARRAY');
          } else if (operation === 'ARRAY: PATH') {
            if(selectedShapes.length<2||selectedShapes[0].type!=='polyline')throw new Error('PATH ARRAY requires a polyline path selected first, then the objects to copy.');
            const path=selectedShapes[0],objects=selectedShapes.slice(1),segments=path.points.slice(1).map((point,index)=>({a:path.points[index],b:point,length:Math.hypot(point.x-path.points[index].x,point.y-path.points[index].y)})),total=segments.reduce((sum,item)=>sum+item.length,0),count=Math.max(2,arrayColumns),copies:Shape[]=[];
            if(total<=0)throw new Error('The selected array path has zero length.');
            for(let index=1;index<count;index++){let remaining=total*index/count,point=segments[segments.length-1].b;for(const segment of segments){if(remaining<=segment.length){const t=segment.length?remaining/segment.length:0;point={x:segment.a.x+(segment.b.x-segment.a.x)*t,y:segment.a.y+(segment.b.y-segment.a.y)*t};break;}remaining-=segment.length;}const base=objects[0].points[0];copies.push(...copyEntities(objects,{x:point.x-base.x,y:point.y-base.y}));}
            previewDrawing([...shapes,...copies],'PATH ARRAY');
          } else if (operation === 'ARRAY: POLAR') {
            const count = Math.max(2, arrayColumns);
            const pivot = selectedShapes[0].points[0];
            const copies = Array.from({ length: count - 1 }, (_, index) => {
              const copy = copyEntities(selectedShapes, { x: 0, y: 0 });
              return rotateEntities(copy, pivot, (360 / count) * (index + 1));
            }).flat();
            previewDrawing([...shapes, ...copies], 'POLAR ARRAY');
          } else if (operation === 'EXPLODE') {
            const exploded: Shape[] = [];
            selectedShapes.forEach(shape => {
              let points = shape.points;
              if (shape.type === 'rect') { const [a,b]=points; points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a]; }
              if (shape.type === 'circle') {
                const center=shape.points[0],radius=shape.radius||1;
                points=Array.from({length:33},(_,index)=>({x:center.x+Math.cos(index/32*Math.PI*2)*radius,y:center.y+Math.sin(index/32*Math.PI*2)*radius}));
              }
              for(let index=0;index<points.length-1;index++) exploded.push({id:makeId(),type:'line',points:[points[index],points[index+1]],layer:shape.layer});
            });
            previewDrawing([...shapes.filter(shape=>!selectedShapeIds.includes(shape.id)),...exploded],'EXPLODE');
          } else if (operation === 'JOIN') {
            const remaining=selectedShapes.filter(shape=>shape.type==='line'||shape.type==='polyline').slice();
            if(remaining.length<2)throw new Error('JOIN requires at least two connected lines or polylines.');
            const joinedPoints=[...remaining.shift()!.points];
            while(remaining.length){
              const end=joinedPoints[joinedPoints.length-1],index=remaining.findIndex(shape=>{
                const first=shape.points[0],last=shape.points[shape.points.length-1];
                return Math.hypot(first.x-end.x,first.y-end.y)<1e-6||Math.hypot(last.x-end.x,last.y-end.y)<1e-6;
              });
              if(index<0)throw new Error('JOIN found disconnected endpoints. Select entities that touch end-to-end.');
              const next=remaining.splice(index,1)[0],reverse=Math.hypot(next.points[next.points.length-1].x-end.x,next.points[next.points.length-1].y-end.y)<1e-6;
              const pts=reverse?[...next.points].reverse():next.points;
              joinedPoints.push(...pts.slice(1));
            }
            const joined:Shape={id:makeId(),type:'polyline',points:joinedPoints,layer:selectedShapes[0].layer};
            previewDrawing([...shapes.filter(shape=>!selectedShapeIds.includes(shape.id)),joined],'JOIN');
          } else if (operation === 'BREAK' || operation === 'BREAK AT POINT') {
            if(selectedShapes.length!==1||selectedShapes[0].type!=='line')throw new Error('BREAK requires one selected line.');
            const target=selectedShapes[0],a=target.points[0],b=target.points[1],pick=cursorPoint||{x:(a.x+b.x)/2,y:(a.y+b.y)/2},split=nearestPointOnSegment(pick,a,b);
            if(Math.hypot(split.x-a.x,split.y-a.y)<1e-6||Math.hypot(split.x-b.x,split.y-b.y)<1e-6)throw new Error('Move the cursor to an interior break point and repeat BREAK.');
            previewDrawing([...shapes.filter(shape=>shape.id!==target.id),{...target,id:makeId(),points:[a,split]},{...target,id:makeId(),points:[split,b]}],'BREAK');
          } else if (operation === 'LENGTHEN') {
            if(selectedShapes.length!==1||selectedShapes[0].type!=='line')throw new Error('LENGTHEN requires one selected line.');
            if(!Number.isFinite(commandDistance)||commandDistance<=0)throw new Error('Set a positive length increment first.');
            const target=selectedShapes[0],[a,b]=target.points,base=commandEndpoint===0?b:a,tip=commandEndpoint===0?a:b,dx=tip.x-base.x,dy=tip.y-base.y,len=Math.hypot(dx,dy)||1;
            const next={x:tip.x+dx/len*commandDistance,y:tip.y+dy/len*commandDistance};
            previewDrawing(shapes.map(shape=>shape.id===target.id?{...shape,points:commandEndpoint===0?[next,b]:[a,next]}:shape),'LENGTHEN');
          } else if (operation === 'CLOSE POLYLINE') {
            const target=selectedShapes[0];if(target.type!=='polyline'||target.points.length<3)throw new Error('CLOSE POLYLINE requires a polyline with at least three vertices.');
            const first=target.points[0],last=target.points[target.points.length-1],points=Math.hypot(first.x-last.x,first.y-last.y)<1e-6?target.points:[...target.points,first];
            previewDrawing(shapes.map(shape=>shape.id===target.id?{...shape,points}:shape),'CLOSE POLYLINE');
          } else if (operation === 'REVERSE' || operation === 'REVERSE POLYLINE') {
            const target=selectedShapes[0];if(target.type!=='polyline')throw new Error('REVERSE requires a selected polyline.');
            previewDrawing(shapes.map(shape=>shape.id===target.id?{...shape,points:[...shape.points].reverse(),bulges:shape.bulges?[...shape.bulges].reverse():undefined}:shape),'REVERSE');
          } else if (operation.startsWith('DRAW ORDER')) {
            const selected=shapes.filter(shape=>selectedShapeIds.includes(shape.id)),others=shapes.filter(shape=>!selectedShapeIds.includes(shape.id));
            if(!selected.length)throw new Error('DRAW ORDER requires selected entities.');
            if(operation.includes('SEND TO BACK'))previewDrawing([...selected,...others],'DRAW ORDER');
            else if(operation.includes('BRING FORWARD')){const next=[...shapes];selectedShapeIds.forEach(id=>{const index=next.findIndex(shape=>shape.id===id);if(index>=0&&index<next.length-1)[next[index],next[index+1]]=[next[index+1],next[index]];});previewDrawing(next,'DRAW ORDER');}
            else if(operation.includes('SEND BACKWARD')){const next=[...shapes];selectedShapeIds.forEach(id=>{const index=next.findIndex(shape=>shape.id===id);if(index>0)[next[index],next[index-1]]=[next[index-1],next[index]];});previewDrawing(next,'DRAW ORDER');}
            else previewDrawing([...others,...selected],'DRAW ORDER');
          } else if (operation === 'OVERKILL') {
            const targets=selectedShapes.length?selectedShapes:shapes,ids=new Set<string>(),seen=new Set<string>();
            targets.forEach(shape=>{const pts=shape.type==='line'?[...shape.points].sort((a,b)=>a.x-b.x||a.y-b.y):shape.points;const key=shape.type+':'+pts.map(point=>point.x.toFixed(6)+','+point.y.toFixed(6)).join(';');if(seen.has(key))ids.add(shape.id);else seen.add(key);});
            previewDrawing(shapes.filter(shape=>!ids.has(shape.id)),'OVERKILL');
          } else if (operation === 'ALIGN') {
            const pivot=selectedShapes[0].points[0],rotated=rotateEntities(selectedShapes,pivot,commandAngle),moved=moveEntities(rotated,{x:moveDeltaX,y:moveDeltaY}),byId=new Map(moved.map(item=>[item.id,item]));
            previewDrawing(shapes.map(shape=>byId.get(shape.id)||shape),'ALIGN');
          } else if (operation === 'REGION' || operation === 'BOUNDARY') {
            const regions:Shape[]=selectedShapes.map(shape=>{
              let points=shape.points;
              if(shape.type==='rect'){const [a,b]=points;points=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y},a];}
              else if(shape.type==='circle'){const center=shape.points[0],radius=shape.radius||1;points=Array.from({length:49},(_,index)=>({x:center.x+Math.cos(index/48*Math.PI*2)*radius,y:center.y+Math.sin(index/48*Math.PI*2)*radius}));}
              else if(points.length&&Math.hypot(points[0].x-points[points.length-1].x,points[0].y-points[points.length-1].y)>1e-6)points=[...points,points[0]];
              return{id:makeId(),type:'polyline',points,layer:shape.layer};
            });
            previewDrawing([...shapes,...regions],operation);
          } else if (operation.startsWith('HATCH') || operation.startsWith('GRADIENT') || operation === 'SOLID FILL') {
            const baseSpacing=Math.max(0.5,Math.abs(commandDistance)||10),spacing=operation.startsWith('GRADIENT')?baseSpacing/3:operation==='SOLID FILL'?baseSpacing/10:baseSpacing,lines:Shape[]=[];
            selectedShapes.forEach(shape=>{
              let polygon=shape.points;
              if(shape.type==='rect'){const [a,b]=polygon;polygon=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];}
              else if(shape.type==='circle'){const center=shape.points[0],radius=shape.radius||1;polygon=Array.from({length:48},(_,index)=>({x:center.x+Math.cos(index/48*Math.PI*2)*radius,y:center.y+Math.sin(index/48*Math.PI*2)*radius}));}
              if(polygon.length<3)throw new Error(operation+' requires closed boundary geometry.');
              const minY=Math.min(...polygon.map(point=>point.y)),maxY=Math.max(...polygon.map(point=>point.y));
              for(let y=minY+spacing/2;y<maxY;y+=spacing){
                const xs:number[]=[];
                for(let index=0;index<polygon.length;index++){const a=polygon[index],b=polygon[(index+1)%polygon.length];if((a.y<=y&&b.y>y)||(b.y<=y&&a.y>y))xs.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y));}
                xs.sort((a,b)=>a-b);
                for(let index=0;index+1<xs.length;index+=2)lines.push({id:makeId(),type:'line',points:[{x:xs[index],y},{x:xs[index+1],y}],layer:'HATCH'});
              }
            });
            if(!lines.length)throw new Error('No hatch lines were generated. Check that the selected boundary is closed and increase the hatch spacing.');
            previewDrawing([...shapes,...lines],operation);
          } else if (operation === 'OFFSET') {
            if (selectedShapes.length !== 1 || !['line', 'polyline'].includes(selectedShapes[0].type)) throw new Error('OFFSET requires one selected line or polyline.');
            const entity = selectedShapes[0];
            previewDrawing([...shapes, entity.type === 'line' ? offsetLine(entity, commandDistance, offsetSide) : offsetPolyline(entity, commandDistance, offsetSide)], 'OFFSET');
          } else if (operation === 'BLEND') {
            if(selectedShapes.length!==1||selectedShapes[0].type!=='polyline')throw new Error('BLEND requires one selected polyline with an interior corner.');
            const target=selectedShapes[0],blended=blendPolylineVertex(target.points,cornerIndex,commandDistance);
            previewDrawing(shapes.map(shape=>shape.id===target.id?{...shape,points:blended}:shape),'BLEND');
          } else if (operation === 'FILLET' || operation === 'CHAMFER') {
            if (selectedShapes.length !== 1 || selectedShapes[0].type !== 'polyline') throw new Error(operation + ' requires one selected polyline.');
            const target = selectedShapes[0];
            previewDrawing(shapes.map(shape => shape.id === target.id ? (operation === 'FILLET' ? filletPolylineCorner(target, cornerIndex, commandDistance) : chamferPolylineCorner(target, cornerIndex, commandDistance)) : shape), operation);
          } else if (operation === 'TRIM' || operation === 'EXTEND') {
            if (selectedShapes.length !== 2 || !selectedShapes.some(shape => shape.id === selectedShapeId && ['line', 'polyline'].includes(shape.type)) || !selectedShapes.some(shape => shape.id !== selectedShapeId && shape.type === 'line')) {
              throw new Error(operation + ' requires a cutting/boundary line and a selected target line or polyline. Select the target last.');
            }
            const target = selectedShapes.find(shape => shape.id === selectedShapeId)!;
            const boundary = selectedShapes.find(shape => shape.id !== selectedShapeId)!;
            const pick = target.type === 'polyline' ? target.points[Math.min(segmentIndex + (commandEndpoint === 0 ? 0 : 1), target.points.length - 1)] : target.points[commandEndpoint];
            previewDrawing(shapes.map(shape => shape.id === selectedShapeId ? (operation === 'TRIM' ? (shape.type === 'line' ? trimLine(shape, boundary, pick) : trimPolylineSegment(shape, boundary, pick, segmentIndex)) : (shape.type === 'line' ? extendLine(shape, boundary, commandEndpoint) : extendPolylineSegment(shape, boundary, commandEndpoint, segmentIndex))) : shape), operation);
          } else if (operation === 'STRETCH') {
            if (!lastSelectionWindow) throw new Error('STRETCH requires a crossing/window selection before the command.');
            previewDrawing(shapes.map(shape => selectedShapeIds.includes(shape.id) ? stretchEntities([shape], lastSelectionWindow, { x: commandDistance, y: 0 })[0] : shape), 'STRETCH');
          } else {
            setRibbonTab('Home');
            setMessage(operation + ' requires a specific engine operation that is not available in this build. The drawing has not been changed.');
          }
        } catch (error) {
          setMessage(error instanceof Error ? error.message : operation + ' failed; the drawing was not changed.');
        }
        break;
      }
      case 'open-manage': {
        const operation=toolLabel.trim().toLowerCase();
        const targetLayer=selectedShape?.layer || layer;
        if (operation==='make current' || operation==='match layer') {
          if(selectedShape?.layer){setLayer(selectedShape.layer);setMessage('Current layer changed to '+selectedShape.layer+'.');}
          else setMessage('Select an entity to identify its layer, then run '+toolLabel+'.');
        } else if (operation==='off' || operation==='freeze') {
          if(targetLayer==='0'){setMessage('Layer 0 cannot be turned off or frozen.');break;}
          setDrafting(current=>({...current,layers:current.layers.map(item=>item.name===targetLayer?{...item,visible:false}:item)}));
          if(layer===targetLayer)setLayer('0');
          setMessage('Layer '+targetLayer+' hidden. Use Unisolate / Show All in Manage to restore visibility.');
        } else if (operation==='lock' || operation==='unlock') {
          setDrafting(current=>({...current,layers:current.layers.map(item=>item.name===targetLayer?{...item,locked:operation==='lock'}:item)}));
          setMessage('Layer '+targetLayer+' '+(operation==='lock'?'locked against editing.':'unlocked for editing.'));
        } else if(operation.includes('previous')) {
          const previous=previousLayerRef.current;
          if(!drafting.layers.some(item=>item.name===previous)||!drafting.layers.find(item=>item.name===previous)?.visible)setMessage('Previous Layer is not available or is currently hidden.');
          else{const current=layer;currentLayerRef.current=previous;previousLayerRef.current=current;setLayer(previous);setMessage('Restored previous current layer '+previous+'.');}
        } else if (operation==='isolate') {
          isolationSnapshotRef.current=saveLayerState('Auto isolate restore',drafting.layers,layer);
          setDrafting(current=>({...current,layers:current.layers.map(item=>({...item,visible:item.name===targetLayer}))}));
          setMessage('Layer '+targetLayer+' isolated. Unisolate restores exact previous visibility and lock settings.');
        } else if (operation==='unisolate') {
          const snapshot=isolationSnapshotRef.current;
          if(snapshot){const restored=restoreLayerState(snapshot,drafting.layers);setDrafting(current=>({...current,layers:restored.layers}));isolationSnapshotRef.current=null;setMessage('Restored the previous layer visibility and lock state.');}
          else setMessage('No active layer isolation snapshot exists.');
        } else if(operation==='merge'||operation==='layer translator') {
          const source=layerRenameTarget||selectedShape?.layer||targetLayer,target=layerRenameValue||layer;
          if(!source||source===target)setMessage('Choose different source and target layers.');
          else{setShapes(current=>translateLayerEntities(current,source,target));setDrafting(current=>({...current,annotations:current.annotations.map(item=>item.layer===source?{...item,layer:target}:item)}));setMessage('Translated drawing entities and annotations from '+source+' to '+target+'.');}
        } else if(operation==='walk') {
          try{const next=walkLayer(drafting.layers,layer);setLayer(next);setMessage('Layer Walk: now viewing '+next+'.');}catch(error){setMessage(error instanceof Error?error.message:'Layer Walk failed.');}
        } else if(operation==='layer states') {
          const state=saveLayerState(layerStateName,drafting.layers,layer);setLayerStates(current=>[...current.filter(item=>item.name!==state.name),state]);setSelectedLayerStateId(state.id);setMessage('Saved layer state "'+state.name+'" with visibility, lock, plot and current-layer settings.');
        } else if(operation==='restore layer state') {
          const state=layerStates.find(item=>item.id===selectedLayerStateId)||layerStates[layerStates.length-1];if(!state)setMessage('No saved layer states exist in this project.');else{const restored=restoreLayerState(state,drafting.layers);setDrafting(current=>({...current,layers:restored.layers}));setLayer(restored.currentLayer);setMessage('Restored layer state "'+state.name+'".');}
        } else if (operation==='delete') {
          const source=layerRenameTarget||targetLayer,target=layerRenameValue;
          if(!target)deleteDraftLayer(source);
          else try{const migrated=deleteLayerWithMigration(drafting.layers,shapes,source,target);setDrafting(current=>({...current,layers:migrated.layers,annotations:current.annotations.map(item=>item.layer===source?{...item,layer:target}:item)}));setShapes(migrated.entities as Shape[]);if(layer===source)setLayer(target);setMessage('Deleted '+source+' after migrating drawing entities and annotations to '+target+'.');}catch(error){setMessage(error instanceof Error?error.message:'Layer migration failed.');}
        } else {
          setRibbonTab('Manage');
          setMessage((toolLabel||'Layer management')+' has no exact OCCT document operation registered. No unrelated layer action was substituted.');
        }
        break;
      }
      case 'open-water-network': {
        const operation=toolLabel.trim().toLowerCase();
        setWorkspace('Piping & Aqua');setRibbonTab('Aqua');
        if(operation==='spool'){
          try{const rows=generateSpoolTakeoff(waterCad.components);if(!rows.length)throw new Error('No water components exist in this project to generate a spool takeoff.');const header=['Component ID','Tag','Kind','Length (m)','Nominal Diameter (mm)','Material','Quantity'];const csv=[header,...rows.map(row=>[row.componentId,row.tag,row.kind,row.lengthM.toFixed(3),row.nominalDiameterMm,row.material,row.quantity])].map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\\n');downloadWaterFile('rayanaqua-spool-takeoff.csv',csv,'text/csv');setMessage('Generated spool takeoff for '+rows.length+' components using measured pipe lengths and component specifications. Review fitting/weld allowances separately.');}catch(error){setMessage(error instanceof Error?error.message:'Spool takeoff failed.');}
        } else if(operation==='auto-route'||operation==='rack route'){
          const from=waterCad.components.find(item=>item.id===autoRouteFromId),to=waterCad.components.find(item=>item.id===autoRouteToId);
          if(!from||!to||from.id===to.id||!from.geometry[0]||!to.geometry[0])setMessage('Auto-Route: choose two distinct start/end network components in the route controls.');
          else try{const obstacles=waterCad.components.filter(item=>item.id!==from.id&&item.id!==to.id&&item.kind!=='pipe'&&item.geometry[0]).map(item=>({x:item.geometry[0].x,y:item.geometry[0].y,clearanceM:0.5}));const geometry=createOrthogonalRoute(from.geometry[0],to.geometry[0],obstacles);const pipe=createWaterComponent('pipe','P-'+makeId(),geometry[0].x,geometry[0].y);pipe.geometry=geometry;pipe.fromNodeId=from.id;pipe.toNodeId=to.id;pipe.properties={...pipe.properties,tag:'AUTO-'+pipe.properties.tag,description:'Orthogonal auto-routed pipe; check design levels, diameter and hydraulics.',hydraulicLengthM:geometry.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-geometry[i].x,p.y-geometry[i].y),0)};setWaterCad(current=>({...current,components:[...current.components,pipe]}));setSelectedWaterId(pipe.id);setMessage('Auto-Route created a '+geometry.length+'-vertex orthogonal pipe from '+from.properties.tag+' to '+to.properties.tag+'. Validate clearance, terrain profile and hydraulic design before issue.');}catch(error){setMessage(error instanceof Error?error.message:'Auto-Route failed.');}
        } else if(operation==='change spec'){
          if(!selectedWaterId||!selectedCatalogueEntryId)setMessage('Change Spec: select a pipe and a saved pipe catalogue entry first.');
          else try{setWaterCad(current=>applyPipeCatalogueEntry(current,selectedWaterId,selectedCatalogueEntryId));setMessage('Applied the selected manufacturer specification to the selected pipe. Re-run EPANET and design validation.');}catch(error){setMessage(error instanceof Error?error.message:'Specification change failed.');}
        } else if(operation==='port definition'){
          const component=waterCad.components.find(item=>item.id===selectedWaterId);
          if(!component)setMessage('Port Definition: select a water-network component first.');
          else{const diameter=Number(component.properties.nominalDiameterMm)||undefined;const ports=component.geometry.length>1?[{id:component.id+'-in',point:component.geometry[0],role:'inlet' as const,diameterMm:diameter},{id:component.id+'-out',point:component.geometry[component.geometry.length-1],role:'outlet' as const,diameterMm:diameter}]:[{id:component.id+'-node',point:component.geometry[0],role:'node' as const,diameterMm:diameter}];setWaterCad(current=>({...current,components:current.components.map(item=>item.id===component.id?{...item,customPorts:ports}:item)}));setMessage('Defined '+ports.length+' explicit connection port(s) on '+component.properties.tag+'. Port coordinates persist with the water model.');}
        } else setMessage((toolLabel||'Water-network command')+' has no dedicated engineering operation registered. No placeholder editor was opened.');
        break;
      }
      case 'open-view': {
        const operation = toolLabel.trim().toLowerCase();
        const native3DCommand:Record<string,string>={
          'smooth mesh':'smooth-mesh','refine mesh':'refine-mesh','crease':'crease','convert mesh':'convert-mesh',
          'base flange':'base-flange','edge flange':'edge-flange','bend':'sheet-metal-bend','unfold':'unfold','flat pattern':'flat-pattern',
          'insert component':'insert-component','mate':'mate','explode view':'explode-view','motion study':'motion-study','bom':'bom',
        };
        if(native3DCommand[operation]){
          setRibbonTab('3D Modeling');setView('3d');
          setOcctCommandRequest({name:native3DCommand[operation],token:++occtCommandCounter.current});
          setMessage('Running '+toolLabel+' through the active OpenCascade workbench.');
          return;
        }
        const standardView = operation.match(/^(top|bottom|front|back|left|right|isometric)(?: view)?$/);
        if(standardView){
          setRibbonTab('3D Modeling');setView('3d');
          setOcctCommandRequest({name:'view-'+standardView[1],token:++occtCommandCounter.current});
          return;
        }
        if(operation==='zoom extents'||operation==='zoom all'){
          setRibbonTab('3D Modeling');setView('3d');
          setOcctCommandRequest({name:'zoom-extents',token:++occtCommandCounter.current});
          setMessage('Fitted the active OCCT model while preserving the current camera direction.');
          return;
        }
        const primitive = operation.match(/\b(box|cube|cylinder|sphere|cone|torus|ellipsoid|pyramid|wedge)\b/);
        if (primitive) {
          const name=primitive[1]==='cube'?'box':primitive[1];
          if(['box','cylinder','sphere','cone','torus','ellipsoid','pyramid','wedge'].includes(name)) {
            setRibbonTab('3D Modeling'); setView('3d');
            setOcctCommandRequest({name,token:++occtCommandCounter.current});
            setMessage('Creating '+name+' with the OpenCascade B-rep kernel. The model will be saved into this project drawing state.');
          } else {
            setRibbonTab('3D Modeling'); setView('3d');
            setMessage(toolLabel+' is not yet available as a native OpenCascade primitive; no substitute geometry was created.');
          }
        } else if (/union|subtract|intersect/.test(operation)) {
          setRibbonTab('3D Modeling'); setView('3d');
          setOcctCommandRequest({name:operation.includes('union')?'fuse':operation.includes('subtract')?'cut':'common',token:++occtCommandCounter.current});
          setMessage('Running the requested OpenCascade boolean operation on the loaded operand solids.');
        } else if (['extrude','revolve','3d move','3d rotate','3d scale','3d mirror','3d align','section plane','live section','generate section','interfere','interference check','repair','clean','flatshot','insert component','bom','fillet edge','chamfer edge','shell','offset','thicken','draft','loft','sweep','pipe','linear pattern','circular pattern','planar surface','convert to solid','knit','stitch','hole wizard','hole','defeature','delete faces','reverse solid','reverse','simplify','heal','repair','remove degenerate edges','variable fillet','chamfer by angle','presspull','extrude faces','taper faces','offset faces','copy faces','3d array','patch','network','blend surface','helix','thread','mate'].some(command=>operation===command||operation.startsWith(command+' '))) {
          const command=operation.includes('extrude')?'extrude':operation.includes('revolve')?'revolve':operation.includes('move')?'translate':operation.includes('rotate')?'rotate':operation.includes('scale')?'scale':operation.includes('mirror')?'mirror':operation.includes('align')?'align':operation.includes('section')?'section':operation.includes('interfere')?'interfere':operation.includes('interference')?'interfere':operation.includes('flatshot')?'flatshot':operation.includes('insert component')?'insert-component':operation==='bom'?'bom':operation.includes('variable fillet')?'variable-fillet':operation.includes('fillet')?'fillet':operation.includes('chamfer')&&operation.includes('angle')?'chamfer-angle':operation.includes('chamfer')?'chamfer':operation.includes('helix')?'helix':operation.includes('thread')?'thread':operation.includes('mate')?'mate':operation.includes('copy faces')?'copy-faces':operation.includes('presspull')||operation.includes('extrude faces')?'extrude':operation.includes('taper faces')?'draft':operation.includes('offset faces')?'offset':operation.includes('shell')?'shell':operation.includes('offset')?'offset':operation.includes('thicken')?'thicken':operation.includes('draft')?'draft':operation.includes('3d array')?'linear-pattern':operation.includes('patch')?'patch':operation.includes('network')||operation.includes('blend surface')?'loft':operation.includes('defeature')||operation.includes('delete faces')?'defeature':operation.includes('remove degenerate')?'remove-degenerate-edges':operation.includes('reverse')?'reverse':operation.includes('simplify')||operation.includes('clean')?'simplify':operation.includes('heal')||operation.includes('repair')?'heal':operation.includes('loft')?'loft':operation.includes('sweep')||operation.includes('pipe')?'sweep':operation.includes('linear pattern')?'linear-pattern':operation.includes('circular pattern')?'circular-pattern':operation.includes('planar surface')?'planar-surface':operation.includes('convert to solid')?'convert-solid':operation.includes('hole')?'hole':'sew';
          setRibbonTab('3D Modeling'); setView('3d');
          setOcctCommandRequest({name:command,token:++occtCommandCounter.current});
          setMessage('Running '+toolLabel+' with the OpenCascade B-rep feature engine.');
        } else if (/orbit|sweep|loft|solid|surface|mesh|slice|separate|shell|fillet|chamfer|hole|thread|rib|draft|pattern|mirror feature|direct edit|3d/.test(operation)) {
          setRibbonTab('3D Modeling'); setView('3d');
          setMessage((toolLabel || '3D modelling command') + ' has no executable OCCT feature handler. No substitute operation was run.');
        } else {
          setRibbonTab('3D Modeling');
          setView('3d');
          setMessage((toolLabel || 'View command') + ' has no native OCCT view handler yet. No legacy canvas or substitute operation was invoked.');
        }
        break;
      }
      case 'open-output': {
        const operation=toolLabel.trim().toLowerCase();
        setRibbonTab('Output');
        if(operation==='layer walk express'){try{const next=walkLayer(drafting.layers,layer);setLayer(next);setMessage('Layer Walk Express: now viewing '+next+'.');}catch(error){setMessage(error instanceof Error?error.message:'Layer walk failed.');}break;}
        if(operation==='layer isolate express'){const target=selectedShape?.layer||layer;isolationSnapshotRef.current=saveLayerState('Auto isolate restore',drafting.layers,layer);setDrafting(current=>({...current,layers:current.layers.map(item=>({...item,visible:item.name===target}))}));setMessage('Layer Isolate Express: '+target+' isolated. Run Unisolate to restore previous visibility.');break;}
        if(operation==='layer match express'){if(selectedShape?.layer){setLayer(selectedShape.layer);setMessage('Layer Match Express: current layer set to '+selectedShape.layer+'.');}else setMessage('Layer Match Express: select an entity first.');break;}
        if(operation==='rotate by object'){if(!selectedShapes.length){setMessage('Rotate by Object: select entities first.');break;}const pivot=selectedShapes[0].points[0],byId=new Map(rotateEntities(selectedShapes,pivot,commandAngle).map(shape=>[shape.id,shape]));previewDrawing(shapes.map(shape=>byId.get(shape.id)||shape),'ROTATE BY OBJECT');break;}
        if(operation==='move copy rotate'){if(!selectedShapes.length){setMessage('Move Copy Rotate: select entities first.');break;}const copied=copyEntities(selectedShapes,{x:moveDeltaX,y:moveDeltaY}),pivot=copied[0].points[0];previewDrawing([...shapes,...rotateEntities(copied,pivot,commandAngle)],'MOVE COPY ROTATE');break;}
        if(operation==='extended clip'){
          const boundary=selectedShapes.find(shape=>shape.type==='rect'||shape.type==='circle'||(shape.type==='polyline'&&shape.closed)),targets=selectedShapes.filter(shape=>shape!==boundary);
          if(!boundary||!targets.length){setMessage('Extended Clip: select a closed boundary and one or more line/polyline targets.');break;}
          try{const clipped=targets.flatMap(target=>clipLineOutsideBoundary(target as Shape,boundary as Shape));if(!clipped.length)throw new Error('The selected geometry has no segments outside the clipping boundary.');previewDrawing([...shapes.filter(shape=>!targets.some(target=>target.id===shape.id)),...clipped as Shape[]],'EXTENDED CLIP');}catch(error){setMessage(error instanceof Error?error.message:'Extended Clip failed.');}break;
        }
        if(operation==='plot'||operation==='preview'||operation==='print') {
          setMessage('Preparing the active engineering sheet for print / Save as PDF.');
          exportSheetSvg(true);
        } else {
          setMessage((toolLabel||'Drawing output')+' has no native OCCT export handler yet. No placeholder file or legacy export was generated.');
        }
        break;
      }
      case 'open-annotate': {
        setRibbonTab('Annotate');
        const operation=toolLabel.trim().toLowerCase();
        if(operation==='table'){try{const rows=[['Tag','Component','DN (mm)','Material','Length (m)'],...waterCad.components.map(c=>[String(c.properties.tag??c.id),c.kind,String(c.properties.nominalDiameterMm??''),String(c.properties.material??'—'),c.kind==='pipe'?component3dLength(c).toFixed(3):'—'])];const table=createCadTable(tableNameDraft,{x:(viewBox.x+viewBox.width*0.08)*(calibratedMetresPerUnit||1),y:(viewBox.y+viewBox.height*0.08)*(calibratedMetresPerUnit||1)},rows);table.textHeightMm=tableStyle.textHeightMm;table.borderWeightMm=tableStyle.borderWeightMm;setCadTables(current=>[...current,table]);setDrafting(current=>current.layers.some(item=>item.name==='TABLES')?current:{...current,layers:[...current.layers,{name:'TABLES',color:'#202020',lineType:'CONTINUOUS',lineWeightMm:0.18,visible:true,locked:false,plot:true}]});setMessage('Created native editable water schedule "'+table.name+'" with '+rows.length+' rows. It is saved in this project drawing.');}catch(error){setMessage(error instanceof Error?error.message:'Table creation failed.');}}
        else if(operation==='table style'){setCadTables(current=>current.map(table=>({...table,textHeightMm:tableStyle.textHeightMm,borderWeightMm:tableStyle.borderWeightMm})));setMessage('Applied current table text height and border weight to all saved native project tables.');}
        break;
      }
      case 'open-insert': {
        const operation=toolLabel.trim().toLowerCase();
        setRibbonTab('Insert');
        if(operation==='create block'||operation==='block definition'||operation==='write block'){
          try{const definition=createBlockDefinition(blockNameDraft,selectedShapes as Shape[]);if(operation!=='write block'&&blockDefinitions.some(item=>item.name.toLowerCase()===definition.name.toLowerCase()))throw new Error('A block with this name already exists.');setBlockDefinitions(current=>[...current.filter(item=>item.name.toLowerCase()!==definition.name.toLowerCase()),definition]);if(operation==='write block'){const url=URL.createObjectURL(new Blob([JSON.stringify(definition,null,2)],{type:'application/json'})),anchor=document.createElement('a');anchor.href=url;anchor.download=definition.name.replace(/[^a-z0-9_-]+/gi,'_')+'.rayanblock.json';anchor.click();URL.revokeObjectURL(url);}setMessage((operation==='write block'?'Wrote':'Created')+' project block definition "'+definition.name+'" from '+definition.entities.length+' selected entities. Save Drawing to persist it.');}catch(error){setMessage(error instanceof Error?error.message:'Block creation failed.');}break;
        }
        if(operation==='edit block'){
          const definitionId=selectedShapes.find(shape=>shape.blockDefinitionId)?.blockDefinitionId,definition=blockDefinitions.find(item=>item.id===definitionId),instance=blockInstances.find(item=>item.id===selectedShapes.find(shape=>shape.blockInstanceId)?.blockInstanceId);
          if(!definition||!instance)setMessage('Edit Block requires a complete selected inserted block instance.');
          else try{const updated=updateBlockDefinitionFromInstance(definition,instance,selectedShapes as Shape[]),regenerated=instantiateBlock(updated,instance.insertion,instance.rotationDeg,instance.scaleX,instance.scaleY,selectedShapes[0].layer,instance.id);setBlockDefinitions(current=>current.map(item=>item.id===updated.id?updated:item));setBlockInstances(current=>current.map(item=>item.id===instance.id?regenerated.instance:item));setShapes(current=>[...current.filter(shape=>shape.blockInstanceId!==instance.id),...regenerated.entities as Shape[]]);setMessage('Updated block definition '+updated.name+' to revision '+updated.revision+' and regenerated its placed instance.');}catch(error){setMessage(error instanceof Error?error.message:'Block edit failed.');}break;
        }
        if(operation==='insert block'){const definition=blockDefinitions[blockDefinitions.length-1];if(!definition)setMessage('Create a block definition from selected geometry first.');else{const inserted=instantiateBlock(definition,{x:0,y:0},0,1,1,layer);setShapes(current=>[...current,...inserted.entities as Shape[]]);setBlockInstances(current=>[...current,inserted.instance]);setMessage('Inserted '+definition.name+' block instance at drawing origin.');}break;}
        if(operation==='new sheet') { addDrawingSheet(); break; }
        if(operation==='paper layout' || operation==='create paper layout') { createOrRefreshPaperLayout(); break; }
        if(operation==='plot' || operation==='print' || operation==='print / pdf') { exportSheetSvg(true); break; }
        if(operation==='import dxf' || operation==='open' || operation==='attach' || operation==='attach: xref' || operation==='import: dxf') { fileRef.current?.click(); setMessage(toolLabel+' — choose a DXF drawing to import into this project.'); break; }
        if(operation==='gis draft') { importGisDraft(); break; }
        if(operation==='terrain grid') { terrainFileRef.current?.click(); break; }
        if(operation.includes('insert') || operation==='block library') {
          setLibraryPlacementActive(true);
          setMessage('Insert workspace active. Choose an engineering object from the block library, then click the drawing to place it.');
          break;
        }
        setMessage((toolLabel||'Insert command')+' has no exact native OCCT insertion handler. No unrelated insert action was substituted.');
        break;
      }
    }
  }

  function acceptTypedCadPoint(rawPoint: string): boolean {
    const previous = draft.length ? draft[draft.length - 1] : undefined;
    const parsed = parseCadPointInput(rawPoint, previous, calibratedMetresPerUnit ?? undefined);
    if (!parsed.ok) { setMessage(parsed.error); return false; }
    const point = parsed.point;
    try {
      if (mode === 'line') {
        if (!draft.length) { setDraft([point]); setMessage('LINE: first point set. Enter the next point as x,y or @dx,dy.'); }
        else { setShapes(current => [...current, { id: makeId(), type: 'line', points: [draft[0], point], layer }]); setDraft([]); setMode('select'); setMessage('LINE created from typed coordinates.'); }
      } else if (mode === 'polyline') {
        setDraft(current => [...current, point]); setMessage('PLINE vertex accepted. Enter another point or type FINISH/CLOSE.');
      } else if (mode === 'rect') {
        if (!draft.length) { setDraft([point]); setMessage('RECTANGLE first corner set. Enter the opposite corner.'); }
        else { setShapes(current => [...current, { id: makeId(), type: 'rect', points: [draft[0], point], layer }]); setDraft([]); setMode('select'); setMessage('RECTANGLE created from typed coordinates.'); }
      } else if (mode === 'circle') {
        const next = [...draft, point], required = circleMethod === 'three-point' ? 3 : 2;
        if (next.length < required) { setDraft(next); setMessage('CIRCLE point ' + next.length + ' of ' + required + ' accepted.'); }
        else {
          const circle = circleMethod === 'three-point' ? circleFromThreePoints(next[0], next[1], next[2], makeId(), layer)
            : circleMethod === 'two-point' ? circleFromDiameter(next[0], next[1], makeId(), layer)
            : circleMethod === 'center-diameter' ? circleFromCenterDiameter(next[0], next[1], makeId(), layer)
            : circleFromCenterRadius(next[0], next[1], makeId(), layer);
          setShapes(current => [...current, circle]); setDraft([]); setMode('select'); setMessage('CIRCLE created from typed coordinates.');
        }
      } else if (mode === 'ellipse') {
        const next = [...draft, point], required = ellipseMethod === 'axis-endpoints' ? 3 : 2;
        if (next.length < required) { setDraft(next); setMessage('ELLIPSE point ' + next.length + ' of ' + required + ' accepted.'); }
        else {
          const ellipse = ellipseMethod === 'axis-endpoints' ? ellipseFromAxisEndpoints(next[0], next[1], next[2], makeId(), layer) : ellipseFromBounds(next[0], next[1], makeId(), layer);
          setShapes(current => [...current, ellipse]); setDraft([]); setMode('select'); setMessage('ELLIPSE created from typed coordinates.');
        }
      } else if (mode === 'arc') {
        const next = [...draft, point], required = arcMethod === 'three-point' ? 3 : 2;
        if (next.length < required) { setDraft(next); setMessage('ARC point ' + next.length + ' of ' + required + ' accepted.'); }
        else {
          const arc = arcMethod === 'three-point' ? arcFromThreePoints(next[0], next[1], next[2], makeId(), layer) : arcFromCenterStartAngle(next[0], next[1], arcSweepDegrees, makeId(), layer);
          setShapes(current => [...current, arc]); setDraft([]); setMode('select'); setMessage('ARC created from typed coordinates.');
        }
      } else return false;
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'CAD point could not be applied; the drawing was not changed.');
      return false;
    }
  }

  function executeCadCommand(rawCommand: string) {
    const command = rawCommand.trim();
        if (!command) {
      if (mode === 'polyline' && draft.length > 1) finishPolyline(false);
      else if (mode === 'spline' && draft.length >= 3) finishSpline();
      else if (mode !== 'select' && draft.length) { setDraft([]); setMode('select'); setMessage('Active drawing command cancelled.'); }
      return;
    }
    if (mode === 'polyline' && ['FINISH','CLOSE'].includes(command.toUpperCase())) {
      finishPolyline(command.toUpperCase() === 'CLOSE'); setCommandLine(''); return;
    }
    if (mode === 'spline' && ['FINISH','CLOSE'].includes(command.toUpperCase())) { finishSpline(); setCommandLine(''); return; }
    if (mode !== 'select' && (command.includes(',') || command.startsWith('@') || command.startsWith('#') || command.includes('<'))) {
      if (acceptTypedCadPoint(command)) setCommandLine('');
      return;
    }
    const tool = findCadTool(command);
    if (tool) { setCommandLine(''); executeCadAction(tool.action, tool.label); return; }
    const matches = searchCadTools(command, 2);
    if (matches.length === 1) { setCommandLine(''); executeCadAction(matches[0].action, matches[0].label); return; }
    setMessage(matches.length
      ? 'More than one command matches "' + command + '". Choose the intended tool from the suggestions.'
      : 'Unknown command: ' + command + '. Search by tool name, alias or engineering function.');
  }

  return (
    <>
      <div className="aquacad-v3-shell-frame" style={{ width: '100%', height: '78vh', minHeight: 640, maxHeight: '1000px', overflow: 'hidden', border: '1px solid #415062', borderRadius: 4, position: 'relative' }}>
        <iframe ref={v3FrameRef} title="AquaCAD Unified Workspace" src="/aquacad-workspace-shell-v3.html?engine=occt" style={{ width: '100%', height: '100%', display: 'block', border: 0 }} onLoad={() => {
          const frame = v3FrameRef.current;
          const doc = frame?.contentDocument;
          if (doc) setShellViewportElement(doc.getElementById('vp'));
          const target = frame?.contentWindow;
          if (!target) return;
          // Do not rely solely on the shell's READY postMessage: an iframe can
          // finish loading before the host listener is attached. Re-send the
          // authoritative project snapshot from onLoad so the viewport never
          // remains an empty shell after a missed handshake.
          const waterShapes = (waterCad.components || []).map(component => ({
            id: 'water-' + component.id,
            type: 'polyline',
            points: (component.geometry || []).map(point => ({ x: point.x, y: point.y })),
            layer: 'Water Network',
          }));
          target.postMessage({ type: 'AQUACAD_OCCT_MODE' }, window.location.origin);
          target.postMessage({
            type: 'AQUACAD_ENGINE_SYNC',
            shapes: [...shapes, ...waterShapes],
            selectedIds: selectedWaterId ? [...selectedShapeIds, 'water-' + selectedWaterId] : selectedShapeIds,
            currentLayer: layer,
            projectName: projectName || 'Project Drawing',
            projectId,
            commandCount: ALL_CAD_TOOL_REGISTRY.length,
            cadCommands: AQUACAD_COMMANDS.map(({id,label,aliases,description})=>({id,label,aliases,description})),
            blocks: ENGINEERING_BLOCK_LIBRARY.map(block=>({name:block.name,category:block.category,description:block.description})),
            settings: { OSNAP: snapEnabled, GRID: gridVisible, SNAP: gridSnapEnabled, ORTHO: orthoEnabled, POLAR: polarEnabled, ISO: isometricEnabled, ANNO: annotationsVisible, LWT: showLineweights },
            layers: [...drafting.layers.map(item => ({ name: item.name, color: item.color, visible: item.visible, locked: item.locked })), { name: 'Water Network', color: '#38a6a0', visible: true, locked: false }],
          }, window.location.origin);
          target.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message: message || 'Project CAD engine connected.' }, window.location.origin);
        }} />
        
        {cadEngineMode === 'occt' && shellViewportElement && createPortal(
          <Occt2DDraftingViewport
            targetWindow={shellViewportElement.ownerDocument.defaultView!}
            initialShapes={shapes}
            initialDocumentStore={occtDocumentStoreRef.current??initialData?.occtDocumentStore}
            onShapesChange={setShapes}
            onSave={handleOcctSave}
            onCanvasPoint={(point) => {
              if (!activeWaterTool) return false;
              if (activeWaterTool === 'pipe') {
                const last = waterDraft[waterDraft.length - 1];
                if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.01) {
                  setMessage('Route vertex is too close to the previous point. Choose a distinct point.');
                  return true;
                }
                const next = [...waterDraft, { x: point.x, y: point.y }];
                setWaterDraft(next);
                setMessage(next.length === 1 ? 'Pipe route started. Click additional route vertices, then choose Finish pipe route.' : next.length + ' route points set. Continue drawing or finish the route.');
                return true;
              }
              commitWaterPlacement(activeWaterTool, [{ x: point.x, y: point.y }]);
              return true;
            }}
          />,
          shellViewportElement
        )}

        {shellMenu && <div data-aquacad-menu-portal="true" style={{ position: 'absolute', inset: 0, zIndex: 10000, pointerEvents: 'none' }}>
          <div role="menu" aria-label="CAD ribbon menu" style={{ position: 'absolute', left: Math.min(shellMenu.left, Math.max(4, (v3FrameRef.current?.clientWidth || 1000) - 220)), top: Math.min(shellMenu.top, Math.max(4, (v3FrameRef.current?.clientHeight || 640) - 80)), minWidth: 190, maxWidth: 'min(320px, 90vw)', maxHeight: 'min(70vh, 520px)', overflowY: 'auto', padding: 4, background: '#252b33', color: '#f3f5f7', border: '1px solid #687482', borderRadius: 4, boxShadow: '0 8px 24px #0008', pointerEvents: 'auto', font: '13px Arial, sans-serif' }}>
            {shellMenu.items.map((label, index) => <button key={index} type="button" role="menuitem" onClick={() => {
              v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_MENU_PICK', index }, window.location.origin);
              setShellMenu(null);
            }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', border: 0, borderRadius: 3, background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit' }}>{label}</button>)}
          </div>
        </div>}
        {view === '3d' && engineViewport.width > 0 && <div className="aquacad-3d-engine-viewport" data-aquacad-3d-viewport="true" ref={hostRef} style={{ position: 'absolute', left: engineViewport.left, top: engineViewport.top, width: engineViewport.width, height: Math.max(0, engineViewport.height - 90), zIndex: 4, pointerEvents: 'auto', overflow: 'auto', borderRadius: 4, background: '#edf3f1' }}>
          <OcctKernelWorkbench initialModels={occtStepModels} onModelsChange={setOcctStepModels} commandRequest={occtCommandRequest} onCommandHandled={token=>setOcctCommandRequest(current=>current?.token===token?null:current)} waterCad={waterCad}/>
        </div>}
      </div>
    </>
  );
}