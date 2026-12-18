import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createHistory, pushHistory, undoHistory, redoHistory, objectSnapCandidates, circularArcSnapCandidates, ellipticalCurveSnapCandidates, constrainPointToAngle, DEFAULT_SNAP_PRIORITY } from './cad-geometry';
import { snapToIsometricGrid, constrainToIsoplaneAxis, isoplaneTextRotationDeg, nextIsoPlane, type IsoPlane } from './cad-isometric';
import { moveEntities, copyEntities, rotateEntities, mirrorEntities, stretchEntities, rectangularArray, trimLine, extendLine, offsetLine, offsetPolyline, selectEntitiesInWindow, chamferPolylineCorner, filletPolylineCorner, editEntityGrip, scaleEntities, validateCadEntities, trimPolylineSegment, extendPolylineSegment } from './cad-editing';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Download, FileUp, Layers3, Save, Crosshair, Maximize2, Minimize2, ChevronDown } from 'lucide-react';
import { api } from './client';
import { KJDraw, type KJDrawEditor } from '@kanjieteam/kjdraw/react';
import Occt2DDraftingViewport from './Occt2DDraftingViewport';
import { createOcct2DDocumentStore, type Occt2DDocumentStore } from './occt-2d-document';
import { createKJDrawProjectDocument, openKJDrawProjectDocument, importAquaCadShapes, exportAquaCadShapes, syncWaterCadShapes, waterCadToAquaCadShapes, type KJDrawProjectDocument } from './kjdraw-engine-adapter';
import { isAquaCadNativeCommandInput, executeAquaCadNativeCommandInput } from './kjdraw-native-extensions';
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
import { ALL_CAD_TOOL_REGISTRY, findCadTool, resolveCadTool, searchCadTools, type CadToolAction } from './cad-tool-registry';
import { parseCadPointInput } from './cad-command-input';
import { importIgesWireframe, exportIgesWireframe } from './cad-iges';
import { importSvgWireframe } from './cad-svg';
import { createBlockDefinition, updateBlockDefinitionFromInstance, instantiateBlock, saveLayerState, restoreLayerState, translateLayerEntities, deleteLayerWithMigration, walkLayer, createCadTable, updateCadTableCell, identifyCadPoint, blendPolylineVertex, generateSpoolTakeoff, createOrthogonalRoute, clipLineOutsideBoundary, type CadBlockDefinition, type CadBlockInstance, type CadLayerState, type CadTable } from './cad-advanced-operations';

type Point2D = { x: number; y: number };

function dispatchKJDrawCommandInput(editor: KJDrawEditor, value: string): boolean {
  const input = editor.element.querySelector<HTMLInputElement>('[data-command]');
  if (!input) return false;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return true;
}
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
  projectName?: string;
  initialData?: any;
  gisFeatures?: any[];
  linkedEpanetInp?: string;
  linkedEpanetSimulation?: any;
  linkedEpanetIdMap?: Array<{epanetId:string;cadId:string;kind:'node'|'link'}>;
  linkedEpanetUpdatedAt?: string;
  onSendToEpanet?: (input: string, idMap: Array<{epanetId:string;cadId:string;kind:'node'|'link'}>) => void;
  onSave: (data: any) => Promise<void> | void;
  onExitWorkspace?: () => void;
};
type SnapPoint = { point: Point2D; kind: string; distance: number };
const RUNNING_SNAP_MODES = ['ENDPOINT','MIDPOINT','CENTER','QUADRANT','INTERSECTION','PERPENDICULAR','TANGENT','NEAREST'] as const;
type SelectedShape = Shape | null;

const makeId = () => Math.random().toString(36).slice(2, 10);

// CADCraft's host bridge has shipped save payloads as Uint8Array, ArrayBuffer,
// Blob, UTF-8 DXF strings, and JSON-serialized Buffer objects. Normalize the
// actual "data" field instead of assuming one transport representation.
async function normalizeCadCraftSaveBytes(value: unknown): Promise<Uint8Array> {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return new Uint8Array(await value.arrayBuffer());
  }
  if (typeof value === 'string') {
    const dataUri = value.match(/^data:[^,]*;base64,(.+)$/s);
    if (dataUri) {
      const binary = atob(dataUri[1]);
      return Uint8Array.from(binary, character => character.charCodeAt(0));
    }
    return new TextEncoder().encode(value);
  }
  if (Array.isArray(value) && value.every(item => Number.isInteger(item) && item >= 0 && item <= 255)) {
    return Uint8Array.from(value);
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.type === 'Buffer' && Array.isArray(record.data)) {
      return normalizeCadCraftSaveBytes(record.data);
    }
    if (record.data !== undefined) return normalizeCadCraftSaveBytes(record.data);
    if (record.bytes !== undefined) return normalizeCadCraftSaveBytes(record.bytes);
    if (record.buffer instanceof ArrayBuffer) {
      const offset = Number(record.byteOffset) || 0;
      const length = Number(record.byteLength) || (record.buffer.byteLength - offset);
      return new Uint8Array(record.buffer, offset, length);
    }
  }
  return new Uint8Array();
}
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

export default function Cad3DEnginePanel({ projectId, projectName, initialData, gisFeatures = [], linkedEpanetInp = '', linkedEpanetSimulation, linkedEpanetIdMap, linkedEpanetUpdatedAt, onSendToEpanet, onSave, onExitWorkspace }: Props) {
  const requestedCadEngine = new URLSearchParams(window.location.search).get('cadEngine');
  const cadEngineMode = requestedCadEngine === 'cadcraft' ? 'cadcraft' : requestedCadEngine === 'kjdraw' ? 'kjdraw' : 'occt';
  const [cadcraftReady, setCadcraftReady] = useState(false);
  const [cadcraftDrawing, setCadcraftDrawing] = useState<{name:string;bytesBase64:string}|null>(() => initialData?.cadcraftDrawing || null);
  const cadcraftDrawingRef = useRef<{name:string;bytesBase64:string}|null>(initialData?.cadcraftDrawing || null);
  const cadcraftOpenSentRef = useRef(false);
  const saveDrawingRef = useRef<(documentStore?: Occt2DDocumentStore)=>Promise<void>>(async()=>{});
  const handleOcctSave = useCallback((documentStore?: Occt2DDocumentStore) => {
    void saveDrawingRef.current(documentStore);
  }, []);
  const kjdrawEditorRef = useRef<KJDrawEditor | null>(null);
  const waterCadSyncBusyRef = useRef(false);
  const waterCadSyncPendingRef = useRef(false);
  const lastWaterSyncFitProjectRef = useRef<KJDrawProjectDocument | null>(null);
  const [kjdrawProject, setKjdrawProject] = useState<KJDrawProjectDocument | null>(null);
  const [kjdrawStats, setKjdrawStats] = useState({ revision: 0, entityCount: 0 });
  const [kjdrawViewport, setKjdrawViewport] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [shellViewportElement, setShellViewportElement] = useState<HTMLElement | null>(null);

  async function startNewKJDrawDrawing() {
    const next = createKJDrawProjectDocument(projectId, units === 'mm' ? 'millimeter' : 'meter');
    const editor = kjdrawEditorRef.current;
    if (editor) {
      waterCadSyncBusyRef.current = true;
      try { await editor.setDocument(next.document); }
      finally {
        waterCadSyncBusyRef.current = false;
        if (waterCadSyncPendingRef.current) {
          waterCadSyncPendingRef.current = false;
          setWaterCadSyncRevision(revision => revision + 1);
        }
      }
    }
    setKjdrawProject(next);
    setHistory(createHistory<Shape[]>([]));
    setKjdrawStats({ revision: next.document.revision, entityCount: next.document.listEntities().length });
    setSelectedShapeIds([]);
    setSelectedShapeId('');
    setMessage('New blank KJDraw drawing created. Save the project to persist it.');
  }
  const [history, setHistory] = useState(() => createHistory<Shape[]>(initialData?.shapes || []));
  const [waterCad, setWaterCad] = useState<WaterCadDocument>(() => initialData?.waterCad ? { ...initialData.waterCad, horizontalCrs: initialData.waterCad.horizontalCrs ?? 'LOCAL_METRIC', horizontalUnits: initialData.waterCad.horizontalUnits ?? 'm' } : { schemaVersion: 1, units: 'm', verticalDatum: 'Project datum - confirm before design', horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' as const, components: [] });
  const [waterCadSyncRevision, setWaterCadSyncRevision] = useState(0);
  const [terrainGrid, setTerrainGrid] = useState<TerrainGrid | null>(() => initialData?.terrainGrid || null);
  const [occtStepModels, setOcctStepModels] = useState<SavedOcctModels>(() => initialData?.occtStepModels || {a:null,b:null,active:'a'});
  const [occtCommandRequest, setOcctCommandRequest] = useState<{name:string;token:number}|null>(null);
  const occtCommandCounter = useRef(0);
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
    if(Number.isFinite(epanetTime)&&Number.isFinite(drawingTime)&&drawingTime>epanetTime){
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
      setWaterCad(merged);
      setHydraulicReport(typeof linkedEpanetSimulation?.report==='string'?linkedEpanetSimulation.report:'');
      if(frames.length){
        setHydraulicResultSeries(frames);
        setHydraulicTimeIndex(frames.length-1);
        setHydraulicResults(frames[frames.length-1]);
        setHydraulicOverlay(buildHydraulicOverlay(merged,frames[frames.length-1],hydraulicMetric));
      }else{
        setHydraulicResultSeries([]);
        setHydraulicTimeIndex(0);
        setHydraulicResults(null);
        setHydraulicOverlay(null);
      }
      setMessage('Synchronized saved EPANET network into CAD: '+merged.components.length+' network objects'+(frames.length?' and '+frames.length+' hydraulic result timestep(s)':'')+'. CAD-only fittings and matching surveyed geometry are retained where IDs and coordinates match.');
    }catch(error){setMessage(error instanceof Error?'EPANET-to-CAD synchronization failed: '+error.message:'EPANET-to-CAD synchronization failed.');}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[linkedEpanetInp,linkedEpanetUpdatedAt]);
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
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [gridVisible, setGridVisible] = useState(true);
  const gridVisibleRef = useRef(gridVisible);
  const calibratedMetresPerUnitRef = useRef(calibratedMetresPerUnit);
  gridVisibleRef.current = gridVisible;
  calibratedMetresPerUnitRef.current = calibratedMetresPerUnit;
  const [annotationsVisible, setAnnotationsVisible] = useState(true);
  const [showLineweights, setShowLineweights] = useState(true);
  const [snapModes, setSnapModes] = useState<Record<string, boolean>>(() => Object.fromEntries(RUNNING_SNAP_MODES.map(kind => [kind, true])));
  const [snapCycleIndex, setSnapCycleIndex] = useState(0);
  const snapCursorRef = useRef<Point2D | null>(null);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [polarEnabled, setPolarEnabled] = useState(false);
  const [polarIncrement, setPolarIncrement] = useState(15);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(false);
  const [isometricEnabled, setIsometricEnabled] = useState(false);
  const [isoplane, setIsoplane] = useState<IsoPlane>('TOP');
  const [gridSize, setGridSize] = useState(10);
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

  useEffect(() => {
    // CADCraft is the active 2D engine by default. Do not initialize the
    // fallback KJDraw document unless the user explicitly selects KJDraw;
    // starting both engines needlessly competes for CPU and delays readiness.
    if (cadEngineMode !== 'kjdraw') return;
    let active = true;
    const loadKJDraw = async () => {
      try {
        const project = initialData?.kjdrawDocument
          ? openKJDrawProjectDocument(projectId, String(initialData.kjdrawDocument))
          : createKJDrawProjectDocument(projectId, initialData?.units === 'mm' ? 'millimeter' : 'meter');
        if (!initialData?.kjdrawDocument) await importAquaCadShapes(project, initialData?.shapes || []);
        if (!active) return;
        setHistory(createHistory<Shape[]>(exportAquaCadShapes(project.document).filter(shape => !shape.id.startsWith('water-')) as Shape[]));
        setKjdrawStats({ revision: project.document.revision, entityCount: project.document.listEntities().length });
        setKjdrawProject(project);
        if (project.warnings.length) setMessage('KJDraw migration warnings: ' + project.warnings.join(' '));
      } catch (error) {
        if (active) setMessage(error instanceof Error ? 'KJDraw initialization failed: ' + error.message : 'KJDraw initialization failed.');
      }
    };
    void loadKJDraw();
    return () => { active = false; };
  }, [cadEngineMode, projectId, initialData?.kjdrawDocument, initialData?.shapes, initialData?.units]);
  useEffect(() => {
    if (!kjdrawProject) return;
    if (waterCadSyncBusyRef.current) { waterCadSyncPendingRef.current = true; return; }
    let active = true;
    const shouldFitAfterSync = lastWaterSyncFitProjectRef.current !== kjdrawProject;
    waterCadSyncBusyRef.current = true;
    const nativeWaterShapes = waterCadToAquaCadShapes(waterCad, calibratedMetresPerUnit || 1);
    void syncWaterCadShapes(kjdrawProject, nativeWaterShapes).then(() => {
      if (active) {
        setKjdrawStats({ revision: kjdrawProject.document.revision, entityCount: kjdrawProject.document.listEntities().length });
        if (shouldFitAfterSync && nativeWaterShapes.length) {
          const editor = kjdrawEditorRef.current;
          // The V3 shell reports its viewport asynchronously. Fit only after the
          // KJDraw canvas has completed layout, otherwise its initial 1px
          // measurement can leave imported water geometry outside the hit area.
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (active && kjdrawEditorRef.current === editor) editor?.fit();
          }));
        }
        lastWaterSyncFitProjectRef.current = kjdrawProject;
      }
    }).catch(error => {
      if (active) setMessage(error instanceof Error ? 'Water network to KJDraw synchronization failed: ' + error.message : 'Water network to KJDraw synchronization failed.');
    }).finally(() => {
      waterCadSyncBusyRef.current = false;
      if (waterCadSyncPendingRef.current) {
        waterCadSyncPendingRef.current = false;
        setWaterCadSyncRevision(revision => revision + 1);
      }
    });
    return () => { active = false; };
  }, [kjdrawProject, waterCad.components, calibratedMetresPerUnit, waterCadSyncRevision]);
  const useV3Shell = new URLSearchParams(window.location.search).get('cadShell') !== 'react';
  const hostRef = useRef<HTMLDivElement>(null);
  const terrainFileRef = useRef<HTMLInputElement>(null);
  const epanetFileRef = useRef<HTMLInputElement>(null);
  const hydraulicResultsFileRef = useRef<HTMLInputElement>(null);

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
      target.postMessage({
        type: 'AQUACAD_ENGINE_SYNC',
        shapes: [...shapes, ...waterShapes],
        selectedIds: selectedWaterId ? [...selectedShapeIds, 'water-' + selectedWaterId] : selectedShapeIds,
        currentLayer: layer,
        projectName: projectName || 'Project Drawing',
        projectId,
        commandCount: ALL_CAD_TOOL_REGISTRY.length,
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
      if (data.type === 'AQUACAD_CADCRAFT_EVENT') {
        const payload = data.payload || {};
        if (payload.type === 'cadcraft:ready') {
          setCadcraftReady(true);
          if (!cadcraftOpenSentRef.current) {
            cadcraftOpenSentRef.current = true;
            const bytes = cadcraftDrawingRef.current?.bytesBase64
              ? Uint8Array.from(atob(cadcraftDrawingRef.current.bytesBase64), character => character.charCodeAt(0))
              : new TextEncoder().encode(exportDxf([...shapes, ...waterCadToAquaCadShapes(waterCad, calibratedMetresPerUnit || 1)]));
            const name = cadcraftDrawingRef.current?.name || ((projectName || 'Project Drawing') + '.dxf');
            v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_CADCRAFT_FORWARD',message:{type:'cadcraft:open',name,bytes}},window.location.origin);
          }
          return;
        }
        if (payload.type === 'cadcraft:dirty') { setMessage(payload.dirty ? 'CADCraft drawing has unsaved changes.' : 'CADCraft drawing is saved.'); return; }
        if (payload.type === 'cadcraft:save') {
          // The V3 bridge forwards CADCraft's "data" value using structured clone.
          // It may be a Blob; await its bytes before updating the project document.
          const raw = await normalizeCadCraftSaveBytes(payload.bytes ?? payload.data);
          if (!raw.length) { setMessage('CADCraft save returned no drawing bytes (payload keys: ' + Object.keys(payload).join(', ') + '); project was not overwritten.'); return; }
          let binary = '';
          for (let offset=0; offset<raw.length; offset+=0x8000) binary += String.fromCharCode(...raw.subarray(offset,offset+0x8000));
          const next = {name:String(payload.name || ((projectName || 'Project Drawing') + '.dxf')),bytesBase64:btoa(binary)};
          cadcraftDrawingRef.current = next;
          setCadcraftDrawing(next);
          void saveDrawingRef.current();
          return;
        }
        if (payload.type === 'cadcraft:failed') { setMessage('CADCraft failed: ' + String(payload.error || 'unknown startup error')); return; }
        if (payload.type === 'cadcraft:command-result' && payload.result?.error) { setMessage('CADCraft command refused: ' + String(payload.result.error)); return; }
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
        const shellMode = cadEngineMode === 'occt' ? 'AQUACAD_OCCT_MODE' : cadEngineMode === 'cadcraft' ? 'AQUACAD_CADCRAFT_MODE' : 'AQUACAD_KJDRAW_MODE';
        v3FrameRef.current?.contentWindow?.postMessage({ type: shellMode }, window.location.origin);
        const waterShapes = (waterCad.components || []).map(component => ({ id: 'water-' + component.id, type: 'polyline', points: (component.geometry || []).map(point => ({ x: point.x, y: point.y })), layer: 'Water Network' }));
        v3FrameRef.current?.contentWindow?.postMessage({
          type: 'AQUACAD_ENGINE_SYNC',
          shapes: [...shapes, ...waterShapes],
          selectedIds: selectedWaterId ? [...selectedShapeIds, 'water-' + selectedWaterId] : selectedShapeIds,
          currentLayer: layer,
          projectName: projectName || 'Project Drawing',
          projectId,
          commandCount: ALL_CAD_TOOL_REGISTRY.length,
        blocks: ENGINEERING_BLOCK_LIBRARY.map(block=>({name:block.name,category:block.category,description:block.description})),
          settings: { OSNAP: snapEnabled, GRID: gridVisible, SNAP: gridSnapEnabled, ORTHO: orthoEnabled, POLAR: polarEnabled, ISO: isometricEnabled, ANNO: annotationsVisible, LWT: showLineweights },
          layers: [...drafting.layers.map(item => ({ name: item.name, color: item.color, visible: item.visible, locked: item.locked })), { name: 'Water Network', color: '#38a6a0', visible: true, locked: false }],
        }, window.location.origin);
        v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message: message || 'Project CAD engine connected.' }, window.location.origin);
        return;
      }
      if (data.type === 'AQUACAD_SETTING') {
        const enabled=Boolean(data.value);
        switch(String(data.key||'')) {
          case 'OSNAP': setSnapEnabled(enabled); break;
          case 'GRID': setGridVisible(enabled); break;
          case 'SNAP': setGridSnapEnabled(enabled); break;
          case 'ORTHO': setOrthoEnabled(enabled); break;
          case 'POLAR': setPolarEnabled(enabled); break;
          case 'ISO': setIsometricEnabled(enabled); break;
          case 'ANNO': setAnnotationsVisible(enabled); break;
          case 'LWT': setShowLineweights(enabled); break;
          default: setMessage(String(data.key||'Setting')+' is currently a shell display/control option; the project engine does not yet apply it to model geometry.');
        }
        return;
      }
      if (data.type === 'AQUACAD_SELECTION_SYNC') {
        const ids: string[] = Array.isArray(data.selectedIds) ? (data.selectedIds as unknown[]).map(String) : [];
        const editor = kjdrawEditorRef.current;
        if (editor?.document) {
          const nativeIds = new Set(editor.document.listEntities().map(entity => entity.id));
          void editor.setSelection(ids.filter(id => nativeIds.has(id))).catch(error => setMessage(error instanceof Error ? 'KJDraw selection sync failed: ' + error.message : 'KJDraw selection sync failed.'));
        }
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
        const editor = kjdrawEditorRef.current;
        const layerRecord = editor?.document?.listObjects({ type: 'LAYER' }).find(record => record.name === target);
        if (editor && layerRecord) void editor.execute('PROPERTIES', { ids, patch: { payload: { layerId: layerRecord.id } } }).catch(error => setMessage(error instanceof Error ? 'KJDraw layer assignment failed: ' + error.message : 'KJDraw layer assignment failed.'));
        setDrafting(current=>current.layers.some(item=>item.name===target)?current:{...current,layers:[...current.layers,{name:target,color:'#4aa3e0',lineType:'CONTINUOUS',lineWeightMm:0.25,visible:true,locked:false,plot:true}]});
        setMessage('Layer '+target+' assigned to '+ids.length+' selected drawing '+(ids.length===1?'entity.':'entities.')+' in AquaCAD and KJDraw.');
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
        const key = String(data.key || '');
        const value = String(data.value || 'ByLayer');
        const selectedIds = Array.isArray(data.selectedIds) ? data.selectedIds.map(String) : [];
        const colors: Record<string, string> = { Red: '#e53935', Yellow: '#fdd835', Green: '#43a047', Cyan: '#00acc1', Blue: '#1e88e5', Magenta: '#d81b60', White: '#ffffff' };
        const aciColors: Record<string, number> = { ByBlock: 0, Red: 1, Yellow: 2, Green: 3, Cyan: 4, Blue: 5, Magenta: 6, White: 7, ByLayer: 256 };
        const lineTypes: Record<string, number[]> = { CONTINUOUS: [], DASHED: [4, -2], CENTER: [8, -1, 1, -1], HIDDEN: [2, -1], PHANTOM: [8, -1, 1, -1, 1, -1] };
        const editor = kjdrawEditorRef.current;
        const shapePatch: Partial<Shape> = {};
        const nativePayload: Record<string, unknown> = {};
        const nativeLayerPatch: Record<string, unknown> = {};
        if (key === 'color') {
          shapePatch.color = value === 'ByLayer' || value === 'ByBlock' ? undefined : colors[value];
          nativePayload.color = aciColors[value] ?? 256;
          nativePayload.trueColor = null;
          nativeLayerPatch.color = aciColors[value] > 0 && aciColors[value] < 256 ? aciColors[value] : 7;
          nativeLayerPatch.trueColor = null;
        } else if (key === 'lineType') {
          const name = value.toUpperCase();
          shapePatch.lineType = value === 'ByLayer' || value === 'ByBlock' ? undefined : name;
          nativePayload.linetypeName = name;
          nativePayload.linetypeId = null;
        } else if (key === 'lineWeightMm') {
          const match = value.match(/([0-9]+(?:\.[0-9]+)?)/);
          shapePatch.lineWeightMm = match ? Number(match[1]) : undefined;
          const weight = value === 'ByLayer' ? -1 : value === 'ByBlock' ? -2 : value === 'Default' ? -3 : match ? Math.round(Number(match[1]) * 100) : -1;
          nativePayload.lineweight = weight;
          nativeLayerPatch.lineweight = weight >= 0 ? weight : -1;
        } else return;

        const applyNativeProperty = async () => {
          if (!editor?.document) {
            if (selectedIds.length) setShapes(current => current.map(shape => selectedIds.includes(shape.id) ? { ...shape, ...shapePatch } : shape));
            return;
          }
          if (selectedIds.length) {
            if (key === 'lineType' && value !== 'ByLayer' && value !== 'ByBlock') {
              const name = value.toUpperCase();
              let record = editor.document.getTable('linetypes')?.records.find(item => item.name === name);
              if (!record) {
                await editor.execute('LINETYPE', { name, pattern: lineTypes[name] || [4, -2] });
                record = editor.document.getTable('linetypes')?.records.find(item => item.name === name);
              }
              if (record) { nativePayload.linetypeId = record.id; nativePayload.linetypeName = record.name; }
            }
            await editor.execute('PROPERTIES', { ids: selectedIds, patch: { payload: nativePayload } });
          } else {
            const currentLayerName = typeof data.currentLayer === 'string' && data.currentLayer.trim() ? data.currentLayer : layer;
            const record = editor.document.listObjects({ type: 'LAYER' }).find(item => item.name === currentLayerName);
            if (!record) throw new Error('The current KJDraw layer could not be found: ' + currentLayerName);
            if (key === 'lineType') {
              const name = value === 'ByLayer' || value === 'ByBlock' ? 'CONTINUOUS' : value.toUpperCase();
              let lineType = editor.document.getTable('linetypes')?.records.find(item => item.name === name);
              if (!lineType) {
                await editor.execute('LINETYPE', { name, pattern: lineTypes[name] || [4, -2] });
                lineType = editor.document.getTable('linetypes')?.records.find(item => item.name === name);
              }
              if (!lineType) throw new Error('KJDraw could not create the ' + name + ' linetype.');
              nativeLayerPatch.linetypeId = lineType.id;
            }
            await editor.execute('LAYERUPDATE', { id: record.id, patch: nativeLayerPatch });
          }
        };
        void applyNativeProperty().then(() => {
          if (selectedIds.length) setMessage(key + ' applied to ' + selectedIds.length + ' selected drawing ' + (selectedIds.length === 1 ? 'entity.' : 'entities.') + ' in KJDraw.');
          else {
            setDrafting(current => ({ ...current, layers: current.layers.map(item => item.name === (typeof data.currentLayer === 'string' ? data.currentLayer : layer) ? {
              ...item,
              ...(key === 'color' ? { color: shapePatch.color || '#ffffff' } : {}),
              ...(key === 'lineType' ? { lineType: (shapePatch.lineType || 'CONTINUOUS') as 'CONTINUOUS' | 'DASHED' | 'CENTER' | 'HIDDEN' | 'PHANTOM' } : {}),
              ...(key === 'lineWeightMm' ? { lineWeightMm: shapePatch.lineWeightMm || 0.25 } : {}),
            } : item) }));
            setMessage(key + ' set as the current layer default in AquaCAD and KJDraw.');
          }
        }).catch(error => setMessage(error instanceof Error ? 'KJDraw property update failed: ' + error.message : 'KJDraw property update failed.'));
        return;
      }
      if (data.type === 'AQUACAD_LAYERS_SYNC') {
        const incoming=Array.isArray(data.layers)?data.layers:[];
        setDrafting(current=>{
          const existing=new Map(current.layers.map(item=>[item.name,item]));
          const template=current.layers[0];
          const layers=incoming.map((item:{name:string;color?:string;visible?:boolean;locked?:boolean})=>{
            const previous=existing.get(item.name)||template;
            return {...previous,name:item.name,color:item.color||previous.color,visible:item.visible!==false,locked:Boolean(item.locked)};
          });
          return {...current,layers:layers.length?layers:current.layers};
        });
        if(typeof data.currentLayer==='string'&&data.currentLayer.trim())setLayer(data.currentLayer);
        const editor = kjdrawEditorRef.current;
        if (editor?.document) {
          void (async () => {
            for (const item of incoming as Array<{name:string;color?:string;visible?:boolean;locked?:boolean}>) {
              const name = String(item.name || '').trim();
              if (!name) continue;
              const hex = /^#[0-9a-f]{6}$/i.test(String(item.color || '')) ? String(item.color).slice(1) : '4aa3e0';
              const trueColor = Number.parseInt(hex, 16);
              const layerRecord = editor.document?.listObjects({ type: 'LAYER' }).find(record => record.name === name);
              const patch = { color: 7, trueColor, visible: item.visible !== false, locked: Boolean(item.locked) };
              if (layerRecord) await editor.execute('LAYERUPDATE', { id: layerRecord.id, patch });
              else await editor.execute('LAYERNEW', { name, ...patch });
            }
            const currentName = String(data.currentLayer || '').trim();
            const currentRecord = editor.document?.listObjects({ type: 'LAYER' }).find(record => record.name === currentName);
            if (currentRecord) await editor.execute('LAYERCURRENT', { id: currentRecord.id });
          })().catch(error => setMessage(error instanceof Error ? 'KJDraw layer synchronization failed: ' + error.message : 'KJDraw layer synchronization failed.'));
        }
        setMessage('V3 layer palette changes synchronized to the project CAD and KJDraw engines. Save the drawing to persist the changes.');
        return;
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
          // into the parent CAD frame's coordinate space before placing the KJDraw
          // surface; otherwise it can drift upward over the ribbon.
          const frameRect = v3FrameRef.current?.getBoundingClientRect();
          const shellRect = v3FrameRef.current?.parentElement?.getBoundingClientRect();
          const frameOffsetX = frameRect && shellRect ? frameRect.left - shellRect.left : 0;
          const frameOffsetY = frameRect && shellRect ? frameRect.top - shellRect.top : 0;
          setKjdrawViewport({ left: left + frameOffsetX, top: top + frameOffsetY, width, height });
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
        if ((cadEngineMode === 'cadcraft' || cadEngineMode === 'occt') && view === '2d') {
          const commands:Record<string,string> = {
            'aq.draw.line':'LINE','aq.draw.polyline':'PLINE','aq.draw.circle':'CIRCLE','aq.draw.rectangle':'RECTANG',
            'aq.draw.arc':'ARC','aq.draw.ellipse':'ELLIPSE','aq.draw.spline':'SPLINE','aq.draw.text':'MTEXT',
            'aq.ann.text':'MTEXT','aq.ann.single-line-text':'TEXT','aq.mod.move':'MOVE','aq.mod.copy':'COPY',
            'aq.mod.rotate':'ROTATE','aq.mod.mirror':'MIRROR','aq.mod.scale':'SCALE','aq.mod.trim':'TRIM',
            'aq.mod.extend':'EXTEND','aq.mod.fillet':'FILLET','aq.mod.chamfer':'CHAMFER','aq.mod.offset':'OFFSET',
            'aq.mod.array.rectangular':'ARRAYRECT','aq.mod.array.polar':'ARRAYPOLAR','aq.mod.erase':'ERASE',
            'aq.edit.undo':'U','aq.file.undo':'U','aq.edit.redo':'REDO','aq.file.redo':'REDO',
            'aq.file.new':'NEW','aq.file.save':'QSAVE','aq.io.dxf-export':'DXFOUT','aq.nav.zoom.extents':'ZOOM E',
            'aq.nav.zoom.all':'ZOOM A','aq.select':'SELECT'
          };
          const command = id === 'aq.mod.array'
            ? (String(data.label||'').toLowerCase().includes('polar') ? 'ARRAYPOLAR' : 'ARRAYRECT')
            : commands[id];
          if (command !== undefined) {
            if (command) v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_CADCRAFT_COMMAND',text:command},window.location.origin);
            return;
          }
        }
        const editor = kjdrawEditorRef.current;
        if (editor && view === '2d' && id === 'aq.file.new') {
          if (window.confirm('Start a new blank KJDraw drawing? Unsaved 2D changes will be discarded.')) {
            void startNewKJDrawDrawing().catch(error => setMessage(error instanceof Error ? 'Could not create a new KJDraw drawing: ' + error.message : 'Could not create a new KJDraw drawing.'));
          }
          return;
        }
        if (editor && id === 'aq.file.save') { void saveDrawing(); return; }
        if (editor && view === '2d' && id === 'aq.io.dxf-export') {
          void editor.save({ format: 'DXF', download: true })
            .then(() => setMessage('Exported the native KJDraw drawing as DXF. Review the exported file before issuing it for construction.'))
            .catch(error => setMessage(error instanceof Error ? 'KJDraw DXF export failed: ' + error.message : 'KJDraw DXF export failed.'));
          return;
        }
        const nativeCommandById: Record<string, string> = {
          'aq.mod.rotate': 'ROTATE',
          'aq.mod.mirror': 'MIRROR',
          'aq.mod.scale': 'SCALE',
          'aq.mod.trim': 'TRIM',
          'aq.mod.extend': 'EXTEND',
          'aq.mod.fillet': 'FILLET',
          'aq.mod.chamfer': 'CHAMFER',
          'aq.mod.offset': 'OFFSET',
          'aq.mod.array.rectangular': 'ARRAYRECT',
          'aq.mod.array.polar': 'ARRAYPOLAR',
          'aq.mod.explode': 'EXPLODE',
          'aq.mod.break': 'BREAK',
          'aq.mod.break.at.point': 'BREAK',
        };
        const commandLabel = String(data.label || '').toLowerCase();
        const nativeCommand = id === 'aq.mod.array'
          ? commandLabel.includes('polar') ? 'ARRAYPOLAR' : commandLabel.includes('path') ? undefined : 'ARRAYRECT'
          : nativeCommandById[id];
        if (editor && view === '2d' && nativeCommand) {
          if (dispatchKJDrawCommandInput(editor, nativeCommand)) setMessage('KJDraw command active: ' + nativeCommand + '. Follow the prompts in the drawing command line.');
          else setMessage('KJDraw command input is not available for ' + nativeCommand + '.');
          return;
        }
        if (editor && view === '2d' && (id === 'aq.edit.undo' || id === 'aq.file.undo' || id === 'aq.edit.redo' || id === 'aq.file.redo')) {
          void (id === 'aq.edit.undo' || id === 'aq.file.undo' ? editor.undo() : editor.redo());
          return;
        }
        if (editor && view === '2d' && (id === 'aq.nav.zoom.extents' || id === 'aq.nav.zoom.all' || id === 'aq.view.zoom-extents')) {
          editor.fit();
          return;
        }
        if (editor && view === '2d' && id === 'aq.mod.erase') {
          const ids = editor.getSelection();
          if (ids.length) void editor.execute('ERASE', { ids });
          else setMessage('Select one or more KJDraw objects before Erase.');
          return;
        }
        const kjTool = ({
          'aq.draw.line': 'line', 'aq.draw.polyline': 'polyline', 'aq.draw.circle': 'circle',
          'aq.draw.rectangle': 'rectangle', 'aq.draw.arc': 'arc', 'aq.draw.ellipse': 'ellipse',
          'aq.draw.spline': 'spline', 'aq.draw.text': 'text', 'aq.ann.text': 'text',
          'aq.ann.single-line-text': 'text', 'aq.draw.hatch': 'hatch',
          'aq.draw.dimension': 'dimension', 'aq.mod.move': 'move', 'aq.mod.copy': 'copy',
          'aq.select': 'select', 'aq.nav.pan': 'pan', 'aq.view.pan': 'pan', 'aq.inq.measure': 'measure',
          'aq.ann.dimension': 'dimension', 'aq.ann.dimension-linear': 'dimension', 'aq.ann.dimension-aligned': 'dimension',
        } as Record<string, 'line'|'polyline'|'circle'|'rectangle'|'arc'|'ellipse'|'spline'|'text'|'hatch'|'dimension'|'move'|'copy'|'select'|'pan'|'measure'>)[id];
        if (kjTool && editor && view === '2d') {
          editor.setTool(kjTool);
          setMessage('KJDraw 2D engine: ' + String(data.label || kjTool) + ' tool active.');
          return;
        }
        const tool = resolveCadTool(String(data.id || ''), String(data.label || ''));
        const paletteByCommand:Record<string,string>={'aq.lay.layer-properties':'Layers','aq.pal.layers-palette':'Layers','aq.prop.properties':'Properties','aq.pal.properties-palette':'Properties','aq.cont.tool-palettes':'Tool Palettes','aq.pal.tool-palettes':'Tool Palettes','aq.cust.tool-palettes':'Tool Palettes','aq.pal.sheet-set-manager':'Sheet Sets','aq.pal.external-references':'External References','aq.pal.model-explorer':'Model Explorer','aq.cont.content-browser':'Blocks'};
        const paletteName=paletteByCommand[String(data.id||'')];
        if(paletteName){v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_PALETTE_OPEN',name:paletteName},window.location.origin);return;}
        if (tool) executeCadAction(tool.action, String(data.label || tool.label));
        else setMessage('The V3 shell command ' + String(data.id || '') + ' is not registered in the project engine.');
        return;
      }
      if (data.type === 'AQUACAD_INPUT') {
        const value = String(data.value || '').trim();
        if ((cadEngineMode === 'cadcraft' || cadEngineMode === 'occt') && view === '2d') {
          if (value && cadEngineMode === 'occt') {
            // Use the same-origin message bridge for every command. Calling the
            // iframe global directly races the React portal lifecycle: the shell
            // can retain a stale callback while the OCCT viewport is remounted.
            // The viewport owns the message listener and resolves the latest
            // execute callback, so command sessions survive selection/render updates.
            v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_CADCRAFT_COMMAND',text:value},window.location.origin);
          } else if(value) {
            v3FrameRef.current?.contentWindow?.postMessage({type:'AQUACAD_CADCRAFT_COMMAND',text:value},window.location.origin);
          }
          return;
        }
        const command = value.split(/[\\s,]+/)[0]?.toUpperCase();
        if (view === '2d' && kjdrawEditorRef.current && isAquaCadNativeCommandInput(value)) {
          void executeAquaCadNativeCommandInput(kjdrawEditorRef.current, value)
            .then(() => setMessage('KJDraw native extension command completed: ' + command + '.'))
            .catch(error => setMessage(error instanceof Error ? 'KJDraw ' + command + ' failed: ' + error.message : 'KJDraw ' + command + ' failed.'));
          return;
        }
        const commandTools: Record<string, 'line'|'polyline'|'circle'|'rectangle'|'arc'|'ellipse'|'spline'|'text'|'hatch'|'dimension'|'move'|'copy'|'select'|'pan'|'measure'> = {
          LINE: 'line', L: 'line', PLINE: 'polyline', POLYLINE: 'polyline', PL: 'polyline',
          CIRCLE: 'circle', C: 'circle', RECTANGLE: 'rectangle', RECTANG: 'rectangle', REC: 'rectangle',
          ARC: 'arc', A: 'arc', ELLIPSE: 'ellipse', EL: 'ellipse', SPLINE: 'spline', SPL: 'spline',
          TEXT: 'text', MTEXT: 'text', HATCH: 'hatch', H: 'hatch', DIM: 'dimension',
          MOVE: 'move', M: 'move', COPY: 'copy', CO: 'copy', SELECT: 'select', PAN: 'pan', DIST: 'measure', MEASURE: 'measure',
        };
        if (view === '2d' && (command === 'NEW' || command === 'N' || command === 'QNEW') && kjdrawEditorRef.current) {
          if (window.confirm('Start a new blank KJDraw drawing? Unsaved 2D changes will be discarded.')) {
            const next = createKJDrawProjectDocument(projectId, units === 'mm' ? 'millimeter' : 'meter');
            setKjdrawProject(next);
            setHistory(createHistory<Shape[]>([]));
            setKjdrawStats({ revision: next.document.revision, entityCount: 0 });
            setSelectedShapeIds([]);
            setSelectedShapeId('');
            setMessage('New blank KJDraw drawing created. Save the project to persist it.');
          }
        } else if (view === '2d' && (command === 'ERASE' || command === 'E') && kjdrawEditorRef.current) {
          const ids = kjdrawEditorRef.current.getSelection();
          if (ids.length) void kjdrawEditorRef.current.execute('ERASE', { ids });
          else setMessage('Select one or more KJDraw objects before Erase.');
        } else if (view === '2d' && command && kjdrawEditorRef.current && commandTools[command]) {
          kjdrawEditorRef.current.setTool(commandTools[command]);
          setMessage('KJDraw command active: ' + command + '.');
        } else if ((command === 'SAVE' || command === 'QSAVE') && kjdrawEditorRef.current) void saveDrawing();
        else if (view === '2d' && (command === 'UNDO' || command === 'U') && kjdrawEditorRef.current) void kjdrawEditorRef.current.undo();
        else if (view === '2d' && command === 'REDO' && kjdrawEditorRef.current) void kjdrawEditorRef.current.redo();
        else if (value && view === '2d' && kjdrawEditorRef.current) {
          if (dispatchKJDrawCommandInput(kjdrawEditorRef.current, value)) setMessage('KJDraw command input: ' + value);
          else executeCadCommand(value);
        } else if (value) executeCadCommand(value);
        else executeCadCommand('');
        return;
      }
      if (data.type === 'AQUACAD_EXIT') {
        onExitWorkspace?.();
        return;
      }
      if (data.type === 'AQUACAD_POINTER') {
        // In OCCT mode, route the V3 shell's normalized pointer stream to the
        // actual OCCT viewport canvas. The hidden KJDraw/React comparison
        // engines must never consume input intended for the active OCCT model.
        if (cadEngineMode === 'occt') {
          const occtHost=v3FrameRef.current?.contentWindow as (Window & {__AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void}) | null;
          if(occtHost?.__AQUACAD_OCCT_POINTER__){
            occtHost.__AQUACAD_OCCT_POINTER__(String(data.phase||''),Number(data.x)||0,Number(data.y)||0,Number(data.button)||0,Number(data.deltaY)||0,{shiftKey:Boolean(data.shiftKey),ctrlKey:Boolean(data.ctrlKey),altKey:Boolean(data.altKey),metaKey:Boolean(data.metaKey)});
            return;
          }
          const occtCanvas = v3FrameRef.current?.contentWindow?.document.querySelector<HTMLCanvasElement>('[data-aquacad-occt-viewport="true"] canvas[aria-label="Open CASCADE 2D model space"]');
          if (occtCanvas) {
            const rect = occtCanvas.getBoundingClientRect();
            const clientX = rect.left + Math.max(0, Math.min(1, Number(data.x) || 0)) * rect.width;
            const clientY = rect.top + Math.max(0, Math.min(1, Number(data.y) || 0)) * rect.height;
            const init = { bubbles: true, cancelable: true, clientX, clientY, button: Number(data.button) || 0, pointerId: Number(data.pointerId) || 1, pointerType: 'mouse' };
            if (String(data.phase).startsWith('pointer')) occtCanvas.dispatchEvent(new PointerEvent(String(data.phase), init));
            else if (data.phase === 'click') occtCanvas.dispatchEvent(new MouseEvent('click', init));
            else if (data.phase === 'wheel') occtCanvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY, deltaY: Number(data.deltaY) || 0 }));
          }
          return;
        }
        const kjCanvas = kjdrawEditorRef.current?.element.querySelector('canvas');
        if (kjCanvas) {
          const rect = kjCanvas.getBoundingClientRect();
          const clientX = rect.left + Math.max(0, Math.min(1, Number(data.x) || 0)) * rect.width;
          const clientY = rect.top + Math.max(0, Math.min(1, Number(data.y) || 0)) * rect.height;
          const init = { bubbles: true, cancelable: true, clientX, clientY, button: Number(data.button) || 0, pointerId: Number(data.pointerId) || 1, pointerType: 'mouse' };
          if (String(data.phase).startsWith('pointer')) kjCanvas.dispatchEvent(new PointerEvent(String(data.phase), init));
          else if (data.phase === 'click') kjCanvas.dispatchEvent(new MouseEvent('click', init));
          else if (data.phase === 'wheel') kjCanvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY, deltaY: Number(data.deltaY) || 0 }));
          return;
        }
        const svg = svgRef.current;
        if (!svg) return;
        const rect = svg.getBoundingClientRect();
        const clientX = rect.left + Math.max(0, Math.min(1, Number(data.x) || 0)) * rect.width;
        const clientY = rect.top + Math.max(0, Math.min(1, Number(data.y) || 0)) * rect.height;
        const pointerInit = { bubbles: true, cancelable: true, clientX, clientY, button: Number(data.button) || 0, pointerId: Number(data.pointerId) || 1, pointerType: 'mouse' };
        if (String(data.phase).startsWith('pointer')) {
          svg.dispatchEvent(new PointerEvent(String(data.phase), pointerInit));
        } else if (data.phase === 'click') {
          svg.dispatchEvent(new MouseEvent('click', pointerInit));
        } else if (data.phase === 'wheel') {
          svg.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY, deltaY: Number(data.deltaY) || 0 }));
        }
      }
    };
    window.addEventListener('message', onShellMessage);
    return () => window.removeEventListener('message', onShellMessage);
  }, [onExitWorkspace, message, mode, cadEngineMode, shapes, selectedShapeIds, selectedWaterId, layer, drafting.layers, waterCad.components, projectId, units]);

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
    kjdrawEditorRef.current?.setOptions({ grid: gridVisible });
  }, [gridVisible, kjdrawProject]);

  useEffect(() => {
    v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message }, window.location.origin);
  }, [message]);

  useEffect(() => {
    setHistory(createHistory<Shape[]>(initialData?.shapes || []));
    setWaterCad(initialData?.waterCad ? { ...initialData.waterCad, horizontalCrs: initialData.waterCad.horizontalCrs ?? 'LOCAL_METRIC', horizontalUnits: initialData.waterCad.horizontalUnits ?? 'm' } : { schemaVersion: 1, units: 'm', verticalDatum: 'Project datum - confirm before design', horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm' as const, components: [] });
    setTerrainGrid(initialData?.terrainGrid || null);
    setOcctStepModels(initialData?.occtStepModels || {a:null,b:null,active:'a'});
    setHydraulicResults(initialData?.hydraulicResults || null);
    setHydraulicResultSeries(initialData?.hydraulicResultSeries || []);
    setHydraulicReport(initialData?.hydraulicReport || '');
    setHydraulicTimeIndex(0);
    setHydraulicOverlay(initialData?.hydraulicOverlay || null);
    setDrafting(createDraftingDocument(initialData?.drafting));
    setPaperLayouts(initialData?.paperLayouts || []);
    setBlockDefinitions(initialData?.blockDefinitions || []);
    setBlockInstances(initialData?.blockInstances || []);
    setLayerStates(initialData?.layerStates || []);
    setCadTables(initialData?.cadTables || []);
    setTableStyle(initialData?.tableStyle || {textHeightMm:2.5,borderWeightMm:0.18,headerBold:true});
    setAnnotationStyles(initialData?.annotationStyles || {textHeightMm:2.5,leaderTextHeightMm:2.5,leaderArrowSizeMm:2.5});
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
  }, [initialData]);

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
    let sourceFeatures = gisFeatures;
    try {
      const response = await api.get('/api/projects/' + projectId + '/gis-drafts');
      const drafts = response.data.drafts || [];
      const newest = drafts.slice().sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
      const savedFeatures = newest?.data?.featureCollection?.features;
      if (Array.isArray(savedFeatures) && savedFeatures.length) sourceFeatures = savedFeatures;
    } catch (error) {
      setMessage(error instanceof Error ? 'Could not load saved GIS drafts: ' + error.message : 'Could not load saved GIS drafts.');
      return;
    }
    const features = sourceFeatures.filter(feature =>
      ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(feature.geometry?.type)
    );
    if (!features.length) {
      setMessage('No supported saved GIS features were found. Save the GIS draft first, then retry CAD import.');
      return;
    }
    // GeoJSON geometries are nested to different depths. Flatten coordinates only
    // for extents, then preserve each line/ring as its own CAD polyline.
    const coordinatePairs: number[][] = [];
    const collectPairs = (value: unknown): void => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        if (Number.isFinite(value[0]) && Number.isFinite(value[1])) coordinatePairs.push([value[0], value[1]]);
        return;
      }
      value.forEach(collectPairs);
    };
    features.forEach(feature => collectPairs(feature.geometry.coordinates));
    if (!coordinatePairs.length) {
      setMessage('The saved GIS draft contains no valid coordinate pairs to import.');
      return;
    }
    const minX = Math.min(...coordinatePairs.map(point => point[0]));
    const maxX = Math.max(...coordinatePairs.map(point => point[0]));
    const minY = Math.min(...coordinatePairs.map(point => point[1]));
    const maxY = Math.max(...coordinatePairs.map(point => point[1]));
    const span = Math.max(maxX - minX, maxY - minY, 0.0001);
    const convert = (coordinate: number[]) => ({
      x: 80 + ((coordinate[0] - minX) / span) * 800,
      y: 570 - ((coordinate[1] - minY) / span) * 500,
    });
    const added: Shape[] = [];
    const layerFor = (feature: any) => String(feature.properties?.category || 'GIS').toUpperCase();
    const addLine = (coords: unknown, layer: string) => {
      if (!Array.isArray(coords)) return;
      const points = coords.filter((point: any) => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))).map(convert);
      if (points.length >= 2) added.push({ id: makeId(), type: 'polyline', points, layer });
    };
    features.forEach(feature => {
      const geometry = feature.geometry;
      const layer = layerFor(feature);
      if (geometry.type === 'Point') {
        added.push({ id: makeId(), type: 'circle', points: [convert(geometry.coordinates)], radius: 5, layer });
      } else if (geometry.type === 'MultiPoint') {
        geometry.coordinates.forEach((point: number[]) => added.push({ id: makeId(), type: 'circle', points: [convert(point)], radius: 5, layer }));
      } else if (geometry.type === 'LineString') {
        addLine(geometry.coordinates, layer);
      } else if (geometry.type === 'MultiLineString') {
        geometry.coordinates.forEach((line: unknown) => addLine(line, layer));
      } else if (geometry.type === 'Polygon') {
        geometry.coordinates.forEach((ring: unknown) => addLine(ring, layer));
      } else if (geometry.type === 'MultiPolygon') {
        geometry.coordinates.forEach((polygon: unknown) => {
          if (Array.isArray(polygon)) polygon.forEach((ring: unknown) => addLine(ring, layer));
        });
      }
    });
    if (!added.length) {
      setMessage('The saved GIS draft contains no CAD-compatible points or lines.');
      return;
    }
    setShapes(current => [...current, ...added]);
    setMessage('Imported ' + added.length + ' CAD elements from the saved GIS draft. Coordinates are normalized drawing space, not survey-control coordinates.');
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
        shapes, waterCad, terrainGrid: grid, occtStepModels, hydraulicResults, hydraulicResultSeries, hydraulicReport, hydraulicOverlay,
        drafting: { ...drafting, dimensionStyle }, blockDefinitions, blockInstances, layerStates, cadTables, tableStyle, annotationStyles, pdfUnderlay, paperLayouts, units, schemaVersion: 1,
        coordinateSystem: calibratedMetresPerUnit ? 'calibrated-local-grid' : 'legacy-unscaled-drawing-units',
        calibratedMetresPerUnit, viewport: viewBox, kjdrawDocument: kjdrawEditorRef.current?.document?.serialize() ?? kjdrawProject?.document.serialize(), format: 'RayanAqua CAD v3', updatedAt: new Date().toISOString(),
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
    // OCCT owns the default 2D geometry; CADCraft and KJDraw remain explicit comparison modes.
    const liveDocument = cadEngineMode === 'kjdraw' ? (kjdrawEditorRef.current?.document ?? kjdrawProject?.document) : null;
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
    const drawingShapes = liveDocument ? exportAquaCadShapes(liveDocument) as Shape[] : transactionShapes ?? shapes;
    const geometryIssues = validateCadEntities(drawingShapes);
    if (geometryIssues.length) {
      setMessage('Save blocked by CAD geometry validation: ' + geometryIssues.slice(0, 5).join(' '));
      return;
    }
    setBusy(true);
    try {
      setShapes(drawingShapes);
      const persistedOcctDocumentStore = occtDocumentStore ?? createOcct2DDocumentStore(drawingShapes as any);
      await onSave({
        shapes: drawingShapes,
        occtDocument: persistedOcctDocumentStore.document,
        occtDocumentStore: persistedOcctDocumentStore,
        waterCad,
        terrainGrid,
        occtStepModels,
        hydraulicResults,
        hydraulicResultSeries,
        hydraulicReport,
        hydraulicOverlay,
        pipeClashResults,
        drafting: { ...drafting, dimensionStyle },
        blockDefinitions, blockInstances, layerStates, cadTables, tableStyle, annotationStyles, pdfUnderlay,
        paperLayouts,
        units,
        schemaVersion: 1,
        coordinateSystem: calibratedMetresPerUnit ? 'calibrated-local-grid' : 'legacy-unscaled-drawing-units',
        calibratedMetresPerUnit,
        viewport: viewBox,
        kjdrawDocument: cadEngineMode === 'kjdraw' ? kjdrawProject?.document.serialize() : undefined,
        cadcraftDrawing: cadcraftDrawingRef.current || cadcraftDrawing || undefined,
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
    const dxf = exportDraftingDxf([...shapes, ...waterDrawing], exportDocument, metresPerUnit, { cadBlockDefinitionsJson: JSON.stringify(blockDefinitions), cadBlockInstancesJson: JSON.stringify(blockInstances), cadDimensionStyleJson: JSON.stringify(drafting.dimensionStyle ?? null), cadSheetJson: JSON.stringify(drafting.sheet), cadSheetsJson: JSON.stringify(drafting.sheets), cadDraftingStandard: drafting.standard });
    const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'rayanaqua-drawing.dxf';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    if (view !== '3d' || !hostRef.current) return;
    const host = hostRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#edf3f1');
    const camera = new THREE.PerspectiveCamera(45, host.clientWidth / Math.max(host.clientHeight, 1), 0.1, 10000);
    camera.position.set(550, 650, 900);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    host.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x68766f, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(300, 700, 500);
    scene.add(light);
    // Engineering model grid is sized after model extents are calculated.
    // Render the engineering network from project-metre XYZ geometry, not as a flat 2D extrusion.
    const horizontalScale = waterCad.horizontalUnits === 'ft' ? 0.3048 : 1;
    const networkPoints = waterCad.components.flatMap(component => component.geometry);
    const nodeElevations = new Map(waterCad.components.filter(component=>['junction','source','tank','reservoir'].includes(component.kind)).map(component=>[component.id,component.properties.hydraulicElevationM??component.geometry[0]?.z]));
    const portElevations=new Map<string,number>();
    waterCad.components.forEach(component=>{
      getWaterPorts(component).forEach((port,index)=>{
        const endpointId=index===0?component.fromNodeId:index===1?component.toNodeId:undefined;
        const endpointLevel=endpointId?nodeElevations.get(endpointId):undefined;
        const geometryPoint=component.kind==='pipe'?(index===0?component.geometry[0]:component.geometry[component.geometry.length-1]):component.geometry[port.index]??component.geometry[0];
        const level=port.point.z??port.point.invertLevelM??geometryPoint?.z??geometryPoint?.invertLevelM??endpointLevel??component.properties.hydraulicElevationM;
        if(typeof level==='number'&&Number.isFinite(level))portElevations.set(port.id,level);
      });
    });
    const elevationConnections=waterCad.connections??[];
    for(let pass=0;pass<elevationConnections.length;pass++){
      let changed=false;
      elevationConnections.forEach(connection=>{
        const a=portElevations.get(connection.aPortId),b=portElevations.get(connection.bPortId);
        if(a!==undefined&&b===undefined){portElevations.set(connection.bPortId,a);changed=true;}
        else if(b!==undefined&&a===undefined){portElevations.set(connection.aPortId,b);changed=true;}
      });
      if(!changed)break;
    }
    const cadPoints = shapes.flatMap(shape => shape.points.map(point=>({x:point.x*(calibratedMetresPerUnit??1),y:point.y*(calibratedMetresPerUnit??1)})));
    const terrainAligned = !!terrainGrid && waterCad.horizontalUnits === 'm' && waterCad.horizontalCrs === terrainGrid.crs && waterCad.verticalDatum === terrainGrid.verticalDatum;
    const terrainValues = (terrainAligned ? terrainGrid?.elevationsM : undefined)?.filter((value): value is number => typeof value === 'number' && Number.isFinite(value)) ?? [];
    const networkElevations = [
      ...networkPoints.flatMap(point=>[point.z,point.invertLevelM]),
      ...waterCad.components.map(component=>component.properties.hydraulicElevationM),
      ...[...nodeElevations.values()],
    ].filter((value):value is number=>typeof value==='number'&&Number.isFinite(value));
    const verticalBase = terrainValues.length ? terrainValues.reduce((minimum,value)=>Math.min(minimum,value),Infinity) : networkElevations.length ? Math.min(...networkElevations) : 0;
    const allX = [...networkPoints.map(point => point.x*horizontalScale), ...cadPoints.map(point=>point.x), ...(terrainAligned && terrainGrid ? [terrainGrid.originX, terrainGrid.originX + (terrainGrid.width-1)*terrainGrid.cellSizeX] : [])];
    const allY = [...networkPoints.map(point => point.y*horizontalScale), ...cadPoints.map(point=>point.y), ...(terrainAligned && terrainGrid ? [terrainGrid.originY, terrainGrid.originY + (terrainGrid.height-1)*terrainGrid.cellSizeY] : [])];
    const centreX = allX.length ? (Math.min(...allX)+Math.max(...allX))/2 : 0;
    const centreY = allY.length ? (Math.min(...allY)+Math.max(...allY))/2 : 0;
    const span = Math.max(allX.length ? Math.max(...allX)-Math.min(...allX) : 0, allY.length ? Math.max(...allY)-Math.min(...allY) : 0, 10);
    scene.add(new THREE.GridHelper(span*1.5,Math.min(100,Math.max(10,Math.round(span/5)))));
    camera.far=Math.max(10000,span*10);camera.updateProjectionMatrix();
    camera.position.set(span*0.9, span*0.8, span*1.1);
    camera.lookAt(0,0,0);
    shapes.forEach(shape => {
      const material = new THREE.MeshStandardMaterial({ color: '#167b78' });
      if (shape.type === 'circle') {
        const radius = Math.max(shape.radius || 4, 2);
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius*(calibratedMetresPerUnit??1), radius*(calibratedMetresPerUnit??1), 0.1, 24), material);
        mesh.position.set(shape.points[0].x*(calibratedMetresPerUnit??1)-centreX, 0, shape.points[0].y*(calibratedMetresPerUnit??1)-centreY);
        scene.add(mesh);
      } else if (shape.type === 'rect') {
        const a = shape.points[0];
        const b = shape.points[1];
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.1, Math.abs(b.x - a.x)*(calibratedMetresPerUnit??1)), 0.1, Math.max(0.1, Math.abs(b.y - a.y)*(calibratedMetresPerUnit??1))),
          material
        );
        mesh.position.set((a.x + b.x) / 2*(calibratedMetresPerUnit??1)-centreX, 0, (a.y + b.y) / 2*(calibratedMetresPerUnit??1)-centreY);
        scene.add(mesh);
      } else if (shape.points.length > 1) {
        const route=(shape.type==='polyline'?expandedPolylinePoints(shape):shape.points).map(point => new THREE.Vector3(point.x*(calibratedMetresPerUnit??1)-centreX, 0, point.y*(calibratedMetresPerUnit??1)-centreY));
        for(let index=1;index<route.length;index++){
          const segment=new THREE.LineCurve3(route[index-1],route[index]);
          scene.add(new THREE.Mesh(new THREE.TubeGeometry(segment,1,Math.max(0.02,1.8*(calibratedMetresPerUnit??1)),8,false),material));
        }
      }
    });

    if (terrainAligned && terrainGrid) {
      const stride=Math.max(1,Math.ceil(Math.max(terrainGrid.width,terrainGrid.height)/200));
      const cols=Array.from({length:Math.ceil((terrainGrid.width-1)/stride)+1},(_,index)=>Math.min(index*stride,terrainGrid.width-1));
      const rows=Array.from({length:Math.ceil((terrainGrid.height-1)/stride)+1},(_,index)=>Math.min(index*stride,terrainGrid.height-1));
      const positions:number[]=[]; const indices:number[]=[]; const sampled:number[]=[];
      rows.forEach(row=>cols.forEach(col=>{
        const elevation=terrainGrid.elevationsM[row*terrainGrid.width+col];sampled.push(elevation===null?NaN:elevation);
        positions.push(terrainGrid.originX+col*terrainGrid.cellSizeX-centreX,elevation===null?0:elevation-verticalBase,terrainGrid.originY+row*terrainGrid.cellSizeY-centreY);
      }));
      for(let row=0;row<rows.length-1;row++) for(let col=0;col<cols.length-1;col++){
        const a=row*cols.length+col,b=a+1,c=a+cols.length,d=c+1;
        if([sampled[a],sampled[b],sampled[c]].every(Number.isFinite))indices.push(a,c,b);
        if([sampled[b],sampled[c],sampled[d]].every(Number.isFinite))indices.push(b,c,d);
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geometry.setIndex(indices);geometry.computeVertexNormals();
      const material=new THREE.MeshStandardMaterial({color:'#b8c6a5',side:THREE.DoubleSide,transparent:true,opacity:0.55,wireframe:false});
      scene.add(new THREE.Mesh(geometry,material));
    }
    const addPipeTube=(route:THREE.Vector3[],radius:number,colour:string)=>{
      if(route.length<2)return;
      for(let index=1;index<route.length;index++){
        const segment=new THREE.LineCurve3(route[index-1],route[index]);
        const mesh=new THREE.Mesh(new THREE.TubeGeometry(segment,1,radius,12,false),new THREE.MeshStandardMaterial({color:colour}));
        scene.add(mesh);
      }
    };
    waterCad.components.forEach(component=>{
      const fromElevation=component.fromNodeId?nodeElevations.get(component.fromNodeId):undefined;
      const toElevation=component.toNodeId?nodeElevations.get(component.toNodeId):undefined;
      const connectedLevels=getWaterPorts(component).map(port=>portElevations.get(port.id)).filter((level):level is number=>typeof level==='number'&&Number.isFinite(level));
      const connectedMean=connectedLevels.length?connectedLevels.reduce((sum,level)=>sum+level,0)/connectedLevels.length:undefined;
      const baseLevel=component.properties.hydraulicElevationM??fromElevation??toElevation??connectedMean??component.geometry[0]?.z??component.geometry[0]?.invertLevelM??0;
      const routeLengths=[0];
      for(let index=1;index<component.geometry.length;index++){const a=component.geometry[index-1],b=component.geometry[index];routeLengths.push(routeLengths[index-1]+Math.hypot(b.x-a.x,b.y-a.y));}
      const totalRouteLength=routeLengths[routeLengths.length-1]??0;
      const pointElevation=(point:{x:number;y:number;z?:number;invertLevelM?:number},index:number)=>{
        if(typeof point.z==='number'&&Number.isFinite(point.z))return point.z;
        if(typeof point.invertLevelM==='number'&&Number.isFinite(point.invertLevelM))return point.invertLevelM;
        if(component.kind==='pipe'&&terrainAligned&&terrainGrid){const terrainCentreline=samplePipeCentrelineElevation(component,point,terrainGrid,terrainCoverM);if(terrainCentreline!==null)return terrainCentreline;}
        if(fromElevation!==undefined&&toElevation!==undefined&&totalRouteLength>0)return fromElevation+(toElevation-fromElevation)*(routeLengths[index]??0)/totalRouteLength;
        return baseLevel;
      };
      const to3d=(point:{x:number;y:number;z?:number;invertLevelM?:number},index=0)=>new THREE.Vector3(point.x*horizontalScale-centreX,pointElevation(point,index)-verticalBase,point.y*horizontalScale-centreY);
      const points=component.geometry.map((point,index)=>to3d(point,index));
      const overlayItem=hydraulicOverlay?.items.find(item=>item.componentId===component.id);
      const colour=overlayItem?.colour??'#087e83';
      const radius=Math.max((component.properties.externalDiameterMm??component.properties.nominalDiameterMm??100)/2000,0.025);
      if(component.kind==='pipe') {
        addPipeTube(points,radius,colour);
        if(overlayItem?.direction&&overlayItem.direction!=='stagnant'&&points.length>1){
          let from=points[0],to=points[points.length-1];if(overlayItem.direction==='reverse'){const swap=from;from=to;to=swap;}
          const direction=to.clone().sub(from);const arrow=new THREE.Mesh(new THREE.ConeGeometry(Math.max(radius*2,0.08),Math.max(radius*5,0.2),12),new THREE.MeshStandardMaterial({color:colour}));
          arrow.position.copy(from).add(to).multiplyScalar(0.5);arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());scene.add(arrow);
        }
      } else if(component.kind==='bend') {
        const route=buildBendCentreline(component,24).map(point=>to3d({...point,z:point.z??baseLevel}));
        addPipeTube(route,radius,colour);
      } else if(component.kind==='tee') {
        buildTeeCentreline(component).forEach(branch=>addPipeTube(branch.map(point=>to3d({...point,z:point.z??baseLevel})),radius,colour));
      } else if(component.kind==='reducer') {
        const ports=buildReducerCentreline(component).map(point=>to3d({...point,z:point.z??baseLevel}));
        if(ports.length===2){
          const direction=ports[1].clone().sub(ports[0]);const length=direction.length();
          if(length>0){
            const outletRadius=Math.max((component.properties.outletDiameterMm??component.properties.nominalDiameterMm??100)/2000,0.025);
            const mesh=new THREE.Mesh(new THREE.CylinderGeometry(outletRadius,radius,length,16),new THREE.MeshStandardMaterial({color:colour}));
            mesh.position.copy(ports[0]).add(ports[1]).multiplyScalar(0.5);
            mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());scene.add(mesh);
          }
        }
      } else if(component.kind==='pump'||component.kind==='valve'||component.kind==='meter') {
        const ports=getWaterPorts(component).slice(0,2).map((port,index)=>to3d({...port.point,z:(index===0?fromElevation:toElevation)??baseLevel},index));
        if(ports.length===2){
          const direction=ports[1].clone().sub(ports[0]);const length=Math.max(direction.length(),component.properties.fittingLengthM??0.5);
          const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,length,16),new THREE.MeshStandardMaterial({color:colour}));
          mesh.position.copy(ports[0]).add(ports[1]).multiplyScalar(0.5);
          mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.length()>0?direction.normalize():new THREE.Vector3(1,0,0));scene.add(mesh);
        }
      } else if(component.kind==='tank'||component.kind==='reservoir') {
        const height=Math.max(component.properties.tankMaxLevelM??component.properties.tankOperatingLevelM??3,1);
        const tankRadius=Math.max((component.properties.tankDiameterM??7)/2,0.5);
        const mesh=new THREE.Mesh(new THREE.CylinderGeometry(tankRadius,tankRadius,height,24),new THREE.MeshStandardMaterial({color:colour,transparent:true,opacity:0.8}));
        mesh.position.copy(points[0]??new THREE.Vector3()).add(new THREE.Vector3(0,height/2,0));scene.add(mesh);
      } else if(component.kind==='chamber') {
        const mesh=new THREE.Mesh(new THREE.BoxGeometry(component.properties.chamberLengthM??1.2,component.properties.chamberDepthM??1.5,component.properties.chamberWidthM??1),new THREE.MeshStandardMaterial({color:colour,wireframe:true}));
        mesh.position.copy(points[0]??new THREE.Vector3());scene.add(mesh);
      } else if(points.length) {
        const marker=new THREE.Mesh(new THREE.SphereGeometry(Math.max(radius,0.12),16,12),new THREE.MeshStandardMaterial({color:colour}));
        marker.position.copy(points[0]);scene.add(marker);
      }
    });
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      host.replaceChildren();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
          else object.material.dispose();
        }
      });
    };
  }, [view, shapes, waterCad, terrainGrid, hydraulicOverlay, calibratedMetresPerUnit, kjdrawViewport.left, kjdrawViewport.top, kjdrawViewport.width, kjdrawViewport.height]);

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
    // The production 2D engine is OCCT. Route drafting commands into its
    // viewport-owned command interpreter; the legacy React SVG handlers below
    // are not connected to the active OCCT document.
    if (cadEngineMode === 'occt' && view === '2d') {
      const label = toolLabel.trim().toUpperCase().replace(/\\s+/g, ' ');
      const modifyCommands: Record<string,string> = {
        MOVE:'MOVE', COPY:'COPY', ROTATE:'ROTATE', MIRROR:'MIRROR', SCALE:'SCALE',
        STRETCH:'STRETCH', TRIM:'TRIM', EXTEND:'EXTEND', FILLET:'FILLET',
        CHAMFER:'CHAMFER', OFFSET:'OFFSET', 'RECTANGULAR ARRAY':'ARRAY',
        ARRAY:'ARRAY', 'POLAR ARRAY':'POLARARRAY', 'PATH ARRAY':'PATHARRAY',
        BREAK:'BREAK', EXPLODE:'EXPLODE', JOIN:'JOIN', 'EDIT POLYLINE':'PEDIT',
        LENGTHEN:'LENGTHEN', DIVIDE:'DIVIDE', 'MEASURE: LENGTH':'MEASUREPATH',
        'MEASURE: DISTANCE':'MEASURE', 'MEASURE: AREA':'AREA',
      };
      const commands: Partial<Record<CadToolAction,string>> = {
        'draw-line':'LINE','draw-polyline':'PLINE','draw-polygon':'POLYGON',
        'draw-spline':'SPLINE','draw-revision-cloud':'REVISIONCLOUD',
        'draw-rectangle':'RECTANG','draw-circle':'CIRCLE','draw-ellipse':'ELLIPSE',
        'draw-arc':'ARC','select':'SELECT','erase':'ERASE','undo':'U','redo':'REDO',
        'pan':'PAN','zoom-extents':'ZE','toggle-osnap':'OSNAP','toggle-grid':'GRID',
        'toggle-ortho':'ORTHO','toggle-polar':'POLAR','text':'TEXT','leader':'LEADER',
      };
      let command = commands[action];
      if (action === 'dimension') {
        command = label.includes('ALIGNED') ? 'DAL' : label.includes('ANGULAR') ? 'DAN'
          : label.includes('RADIUS') ? 'DRA' : label.includes('DIAMETER') ? 'DDI' : 'DLI';
      }
      if (action === 'open-modify') command = modifyCommands[label];
      if (action === 'open-annotate') command = label.includes('TEXT') ? 'MTEXT'
        : label.includes('LEADER') ? 'LEADER' : label.includes('ANGULAR') ? 'DAN'
        : label.includes('RADIUS') ? 'DRA' : label.includes('DIAMETER') ? 'DDI'
        : label.includes('ALIGNED') ? 'DAL' : 'DLI';
      if (action === 'open-insert') command = 'INSERT';
      if (command) {
        const frame = v3FrameRef.current?.contentWindow;
        if (!frame) { setMessage('AquaCAD OCCT viewport is not ready; command was not started.'); return; }
        frame.postMessage({ type: 'AQUACAD_CADCRAFT_COMMAND', text: command }, window.location.origin);
        setMessage('OCCT ' + command + ' command sent to the active drawing.');
        return;
      }
    }
    // In KJDraw comparison mode, activate the native KJDraw tool/command surface before the
    // legacy AquaCAD SVG handlers. Interactive commands are entered into the
    // mounted KJDraw command line; direct edits use the typed editor API.
    const nativeEditor = view === '2d' ? kjdrawEditorRef.current : null;
    if (nativeEditor && !nativeEditor.disposed) {
      const label = toolLabel.trim().toUpperCase().replace(/\\s+/g, ' ');
      const activateTool = (tool: Parameters<KJDrawEditor['setTool']>[0], message = tool.toUpperCase()) => {
        nativeEditor.setTool(tool);
        setMessage('KJDraw native ' + message + ' tool active.');
      };
      const startCommand = (command: string) => {
        if (dispatchKJDrawCommandInput(nativeEditor, command)) {
          setMessage('KJDraw native ' + command + ' command started. Complete its prompts in the KJDraw command workflow.');
        } else {
          setMessage('KJDraw command input is unavailable; ' + command + ' was not sent to the legacy drawing engine.');
        }
      };

      const drawTools: Partial<Record<CadToolAction, Parameters<KJDrawEditor['setTool']>[0]>> = {
        'draw-line': 'line', 'draw-polyline': 'polyline', 'draw-polygon': 'polygon',
        'draw-spline': 'spline', 'draw-rectangle': 'rectangle', 'draw-circle': 'circle',
        'draw-ellipse': 'ellipse', 'draw-arc': 'arc', 'select': 'select',
        'dimension': 'dimension', 'text': 'text', 'leader': 'leader',
      };
      if (action === 'draw-line' && label === 'RAY') { activateTool('ray', 'RAY'); return; }
      if (action === 'draw-line' && ['XLINE', 'CONSTRUCTION LINE'].includes(label)) { activateTool('xline', 'XLINE'); return; }
      const nativeTool = drawTools[action];
      if (nativeTool) { activateTool(nativeTool); return; }

      if (action === 'erase') {
        const ids = [...nativeEditor.getSelection()];
        if (!ids.length) { setMessage('KJDraw ERASE: select drawing entities first.'); return; }
        void nativeEditor.execute('ERASE', { ids }).then(() => setMessage('KJDraw erased ' + ids.length + ' selected object(s).'))
          .catch(error => setMessage(error instanceof Error ? 'KJDraw ERASE failed: ' + error.message : 'KJDraw ERASE failed.'));
        return;
      }
      if (action === 'undo') { void nativeEditor.undo().then(() => setMessage('KJDraw undo applied.')).catch(error => setMessage(error instanceof Error ? error.message : 'KJDraw undo failed.')); return; }
      if (action === 'redo') { void nativeEditor.redo().then(() => setMessage('KJDraw redo applied.')).catch(error => setMessage(error instanceof Error ? error.message : 'KJDraw redo failed.')); return; }
      if (action === 'zoom-extents') { nativeEditor.fit(); setMessage('KJDraw drawing fitted to viewport.'); return; }
      if (action === 'pan') {
        const currentTool = nativeEditor.workbench.snapshot().tool;
        activateTool(currentTool === 'pan' ? 'select' : 'pan', currentTool === 'pan' ? 'SELECT' : 'PAN');
        return;
      }
      if (action === 'toggle-osnap') {
        const modes = snapEnabled ? [] : RUNNING_SNAP_MODES.map(mode => mode.toLowerCase());
        void nativeEditor.execute('SNAPSETTINGS', { modes, radius: 12 })
          .then(() => setMessage('KJDraw object snaps ' + (snapEnabled ? 'disabled' : 'enabled') + '.'))
          .catch(error => setMessage(error instanceof Error ? error.message : 'KJDraw object snap update failed.'));
        setSnapEnabled(value => !value);
        return;
      }
      if (action === 'toggle-ortho') {
        void nativeEditor.execute('ORTHO', { enabled: !orthoEnabled })
          .then(() => setMessage('KJDraw orthographic mode ' + (!orthoEnabled ? 'enabled' : 'disabled') + '.'))
          .catch(error => setMessage(error instanceof Error ? error.message : 'KJDraw ORTHO update failed.'));
        setOrthoEnabled(value => !value);
        return;
      }
      if (action === 'toggle-polar') {
        void nativeEditor.execute('POLAR', { enabled: !polarEnabled, angleIncrement: 45 })
          .then(() => setMessage('KJDraw polar tracking ' + (!polarEnabled ? 'enabled' : 'disabled') + '.'))
          .catch(error => setMessage(error instanceof Error ? error.message : 'KJDraw POLAR update failed.'));
        setPolarEnabled(value => !value);
        return;
      }
      if (action === 'toggle-grid') {
        setMessage('Grid display is controlled by the KJDraw editor grid option; grid snapping is not changed by this command.');
        return;
      }

      if (action === 'open-modify') {
        const directTools: Record<string, Parameters<KJDrawEditor['setTool']>[0]> = {
          MOVE: 'move', COPY: 'copy', SELECT: 'select', FENCE: 'fence',
          MEASURE: 'measure', POINT: 'point', RAY: 'ray', XLINE: 'xline',
          HATCH: 'hatch', LEADER: 'leader',
        };
        if (directTools[label]) { activateTool(directTools[label], label); return; }
        const commands: Record<string, string> = {
          ROTATE: 'ROTATE', MIRROR: 'MIRROR', SCALE: 'SCALE', STRETCH: 'STRETCH',
          TRIM: 'TRIM', EXTEND: 'EXTEND', FILLET: 'FILLET', CHAMFER: 'CHAMFER',
          OFFSET: 'OFFSET', 'RECTANGULAR ARRAY': 'ARRAYRECT', ARRAY: 'ARRAYRECT',
          'POLAR ARRAY': 'ARRAYPOLAR', 'ARRAY: POLAR': 'ARRAYPOLAR',
          BREAK: 'BREAK', EXPLODE: 'EXPLODE', JOIN: 'JOIN',
          'EDIT POLYLINE': 'PEDIT', 'EDIT HATCH': 'HATCHEDIT',
          'EDIT SPLINE': 'GRIPEDIT', LENGTHEN: 'LENGTHEN',
          'MEASURE: LENGTH': 'LENGTH', 'MEASURE: AREA': 'AREA',
          'MEASURE: DISTANCE': 'DISTANCE', 'MEASURE: ANGLE': 'ANGLE',
          'ID POINT': 'NEAREST',
        };
        if (commands[label]) { startCommand(commands[label]); return; }
        const extensionCommands: Record<string,string> = { 'PATH ARRAY':'ARRAYPATH', 'ARRAY: PATH':'ARRAYPATH', 'DONUT':'DONUT', 'WIPEOUT':'WIPEOUT', 'REVISION CLOUD':'REVISIONCLOUD', 'GRADIENT':'GRADIENT', 'DIVIDE':'DIVIDE', 'OVERKILL':'OVERKILL', 'BLEND':'BLEND' };
        if (extensionCommands[label]) {
          const command = extensionCommands[label];
          setCommandLine(command + ' ');
          const syntax: Record<string,string> = {
            REVISIONCLOUD:'REVISIONCLOUD x1,y1 x2,y2 [scallopRadius]', WIPEOUT:'WIPEOUT x1,y1 x2,y2 x3,y3 [more vertices]',
            DONUT:'DONUT centerX,centerY outerRadius innerRadius', DIVIDE:'DIVIDE segmentCount (select one LINE/LWPOLYLINE first)',
            OVERKILL:'OVERKILL (select objects; exact duplicate geometry only)', ARRAYPATH:'ARRAYPATH pathEntityId totalItems (select source objects and path)',
            BLEND:'BLEND x1,y1 x2,y2 x3,y3 [more fit points]', GRADIENT:'GRADIENT x1,y1 x2,y2 [#startColor #endColor bands]'
          };
          setMessage('Native KJDraw extension ready. Command syntax: ' + syntax[command] + '.');
          return;
        }
      }

      if (action === 'leader') { activateTool('leader', 'LEADER'); return; }
      if (action === 'open-manage') {
        nativeEditor.setOptions({ layers: true });
        setMessage('KJDraw native Layers panel enabled. Manage visibility, lock state and current layer there.');
        return;
      }
      if (action === 'open-insert') { startCommand('BLOCKINSERT'); return; }
      if (action === 'open-annotate') {
        if (label.includes('TEXT STYLE')) startCommand('TEXTSTYLE');
        else if (label.includes('DIMENSION STYLE')) startCommand('DIMSTYLE');
        else if (label.includes('LEADER')) activateTool('leader', 'LEADER');
        else if (label.includes('TEXT')) activateTool('text', 'TEXT');
        else activateTool('dimension', 'DIMENSION');
        return;
      }
      if (action === 'text' && label.includes('STYLE')) { startCommand('TEXTSTYLE'); return; }
      if (action === 'dimension' && label.includes('STYLE')) { startCommand('DIMSTYLE'); return; }
      if (action === 'draw-revision-cloud') {
        setCommandLine('REVISIONCLOUD ');
        setMessage('Native KJDraw revision cloud extension ready. Enter: REVISIONCLOUD x1,y1 x2,y2 [scallopRadius].');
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
      case 'pan': setPanMode(value => !value); setMessage(panMode ? 'Pan mode disabled.' : 'Pan mode enabled. Drag the drawing to pan.'); break;
      case 'zoom-extents': zoomToDrawingExtents(); break;
      case 'toggle-osnap': setSnapEnabled(value => !value); setMessage('Object snap toggled.'); break;
      case 'toggle-grid': setGridSnapEnabled(value => !value); setMessage('Grid snap toggled.'); break;
      case 'toggle-ortho': setOrthoEnabled(value => !value); setMessage('Ortho toggled.'); break;
      case 'toggle-polar': setPolarEnabled(value => !value); setMessage('Polar tracking toggled.'); break;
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
        } else if(operation.includes('iges')){try{const entities=[...shapes,...waterCad.components.filter(c=>c.geometry.length>1).map(c=>({id:'water-'+c.id,type:'polyline' as const,points:c.geometry.map(p=>({x:p.x,y:p.y})),layer:'WATER_NETWORK'}))];downloadWaterFile('rayanaqua-drawing.igs',exportIgesWireframe(entities),'application/iges');setMessage('Exported planar IGES wireframe geometry. 3D solids, surfaces, elevations and unit metadata are not represented by this lightweight exporter.');}catch(error){setMessage(error instanceof Error?error.message:'IGES export failed.');}}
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
      case 'clash-check': setRibbonTab('Aqua'); runPipeClashCheck(); break;
      case 'drawing-audit': setRibbonTab('Manage'); runEngineeringAudit(); break;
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
          setMessage((toolLabel||'Layer and drawing management')+' controls opened. Select a layer or use the Manage panel to apply the operation.');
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
        } else setMessage('Project specification editor opened. Use the pipe/component catalogue editor to add sourced entries; unverified manufacturer data is not marked verified automatically.');
        break;
      }
      case 'open-view': {
        const operation = toolLabel.trim().toLowerCase();
        const primitive = operation.match(/\\b(box|cube|cylinder|sphere|cone|torus|ellipsoid)\\b/);
        if (primitive) {
          const name=primitive[1]==='cube'?'box':primitive[1];
          if(['box','cylinder','sphere','cone','torus','ellipsoid'].includes(name)) {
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
        } else if (/orbit|extrude|revolve|sweep|loft|solid|surface|mesh|slice|interfere|clean|separate|shell|fillet|chamfer|hole|thread|rib|draft|pattern|mirror feature|direct edit|section|flatshot|3d/.test(operation)) {
          setRibbonTab('3D Modeling'); setView('3d');
          setMessage((toolLabel || '3D modelling') + ' opened in the OCCT-backed 3D workspace. Choose a supported operation there.');
        } else {
          setRibbonTab('View');
          setMessage((toolLabel || 'View') + ' controls opened.');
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
          setMessage((toolLabel||'Drawing output')+' tools opened. Choose a configured sheet, export format or engineering report in Output.');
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
        setMessage((toolLabel||'Insert')+' opened in the Insert workspace. Use the available project block library, drawing sheets, GIS draft and terrain import controls.');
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
    if (view === '2d' && kjdrawEditorRef.current && isAquaCadNativeCommandInput(command)) {
      void executeAquaCadNativeCommandInput(kjdrawEditorRef.current, command)
        .then(() => setMessage('KJDraw native extension command completed.'))
        .catch(error => setMessage(error instanceof Error ? 'KJDraw native extension failed: ' + error.message : 'KJDraw native extension failed.'));
      setCommandLine('');
      return;
    }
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

  const ribbonTabs: Array<{ id: string; label: string }> =
    (workspace === 'Drafting & Annotation'
      ? ['Home','Insert','Annotate','Parametric','View','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']
      : workspace === '3D Modeling'
        ? ['Home','3D Tools','Insert','Annotate','View','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']
        : workspace === 'Piping & Aqua'
          ? ['Home','Insert','Annotate','Parametric','View','Piping','P&ID','Aqua','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']
          : ['Home','Insert','Annotate','View','Manage','Output'])
      .map(label => ({ id: label, label }));

  const engineWorkspace = (
    <div className={`aquacad-shell ${isFullscreen ? 'aquacad-fullscreen' : ''}`}>
      <div className="aquacad-titlebar">
        <div className="aquacad-titlelockup"><span className="aquacad-mark">R</span><div><strong>Rayan aquaCAD</strong><small>Drawing1.aqcad</small></div></div>
        <form className="aquacad-shell-search" role="search" onSubmit={event=>{event.preventDefault();executeCadCommand(commandLine);}}><span aria-hidden="true">⌕</span><input value={commandLine} onChange={event=>setCommandLine(event.target.value)} placeholder="Search commands…  (Ctrl+K)" aria-label="Search or enter CAD command" autoComplete="off"/><kbd>↵</kbd>{commandLine.trim()&&commandMatches.length>0&&<div className="aquacad-shell-search-results" role="listbox" aria-label="Matching CAD tools">{commandMatches.slice(0,9).map(tool=><button type="button" role="option" key={tool.id} onClick={()=>{setCommandLine('');executeCadAction(tool.action,tool.label);}}><span>{tool.label}</span><small>{tool.tab} · {tool.group}</small></button>)}</div>}</form>
        <div className="aquacad-title-actions">
          <label className="aquacad-workspace-picker">Workspace
            <select aria-label="CAD workspace" value={workspace} onChange={event=>{const next=event.target.value as typeof workspace;setWorkspace(next);const allowed=next==='Drafting & Annotation'?['Home','Insert','Annotate','Parametric','View','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']:next==='3D Modeling'?['Home','3D Tools','Insert','Annotate','View','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']:next==='Piping & Aqua'?['Home','Insert','Annotate','Parametric','View','Piping','P&ID','Aqua','Manage','Output','Add-ins','Collaborate','Express Tools','Featured Apps']:['Home','Insert','Annotate','View','Manage','Output'];if(!allowed.includes(ribbonTab))setRibbonTab('Home');}}>
              <option>Drafting &amp; Annotation</option><option>3D Modeling</option><option>Piping &amp; Aqua</option><option>Basics</option>
            </select>
          </label>
          {onExitWorkspace && <button className="aquacad-window-button" onClick={onExitWorkspace} title="Return to project workspace">Exit CAD</button>}
          <button className="aquacad-window-button" onClick={toggleCadFullscreen} title={isFullscreen ? 'Exit full screen' : 'Maximize CAD workspace'} aria-label={isFullscreen ? 'Restore drawing area' : 'Maximize drawing area'}>
            {isFullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}<span>{isFullscreen ? 'Restore' : 'Maximize'}</span>
          </button>
        </div>
        <div className="aquacad-shell-reference-actions">
          <details className="aquacad-shell-help"><summary>Wiring help</summary><div>Connected tools use the project CAD engine. Search by command name or alias, choose a ribbon tool, and use the command line for coordinates and numeric input. Escape cancels the active command; Ctrl+Z undoes and Ctrl+Y redoes.</div></details>
          <button type="button" title="Open / import drawing" onClick={()=>fileRef.current?.click()}>Open</button>
          <button type="button" title="Save drawing" onClick={() => { void saveDrawing(); }} disabled={busy}>Save</button>
          <button type="button" onClick={()=>{const payload=JSON.stringify(ALL_CAD_TOOL_REGISTRY,null,2);const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rayanaqua-cad-tool-registry.json';a.click();URL.revokeObjectURL(url);}}>Export registry JSON</button>
          <span className="aquacad-professional-chip">Professional</span>
        </div>
      </div>

      <div className="aquacad-ribbon">
        <div className="aquacad-ribbon-tabs" role="tablist" aria-label="AquaCAD ribbon">
          {ribbonTabs.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={ribbonTab===tab.id} className={ribbonTab===tab.id?'active':''} onClick={()=>setRibbonTab(tab.id as typeof ribbonTab)}>{tab.label}</button>)}
        </div>
        <div className="aquacad-ribbon-content">
          <input ref={fileRef} type="file" accept=".dxf,.json" hidden onChange={event => importFile(event.target.files?.[0])} />
          <input ref={igesFileRef} type="file" accept=".igs,.iges,model/iges" hidden onChange={event=>importIgesFile(event.target.files?.[0])}/>
          <input ref={svgFileRef} type="file" accept=".svg,image/svg+xml" hidden onChange={event=>importSvgFile(event.target.files?.[0])}/>
          <input ref={pdfFileRef} type="file" accept=".pdf,application/pdf" hidden onChange={event=>importPdfUnderlay(event.target.files?.[0])}/>
          <input ref={terrainFileRef} type="file" accept=".json,application/json" hidden onChange={event => importTerrainGridFile(event.target.files?.[0])} />
          <input ref={epanetFileRef} type="file" accept=".inp,.txt,text/plain" hidden onChange={event => importEpanetFile(event.target.files?.[0],epanetImportMode)} />
          <input ref={hydraulicResultsFileRef} type="file" accept=".json,application/json" hidden onChange={event => importHydraulicResultsFile(event.target.files?.[0])} />
          <div className="aquacad-ribbon-groups">
            {ribbonTab==='Home' && <>
              <div className="aquacad-ribbon-group"><strong>Draw</strong><div className="aquacad-tool-grid">
                {([['↖','Select','select'],['╱','Line','line'],['⌁','Polyline','polyline'],['▭','Rectangle','rect'],['○','Circle','circle'],['⬭','Ellipse','ellipse'],['⌒','Arc','arc']] as const).map(([icon,label,tool])=><button key={tool} title={label} className={mode===tool?'selected':''} onClick={()=>{setMode(tool);setDraft([]);if(tool==='select')setPanMode(false);if(view==='2d'&&kjdrawEditorRef.current){const nativeTool=tool==='rect'?'rectangle':tool;kjdrawEditorRef.current.setTool(nativeTool);setMessage('KJDraw editor API: '+label+' tool active. Draw directly on the native KJDraw canvas.');}else{setMessage(label+' tool active. '+(tool==='circle'?'Choose a construction method below.':tool==='ellipse'?'Pick opposite bounding corners.':tool==='arc'?'Choose an arc construction method below.':'Specify points in the drawing.'));}}}><i>{icon}</i><span>{label}</span></button>)}
                <label>Layer <select aria-label="Current drawing layer" value={layer} onChange={e=>setLayer(e.target.value)}>{drafting.layers.map(item=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
                <button title="Create or edit drawing layers" onClick={()=>setRibbonTab('Manage')}><i>＋</i><span>Manage Layers</span></button>
                {mode==='ellipse'&&<label>Ellipse method <select value={ellipseMethod} onChange={e=>{setEllipseMethod(e.target.value as typeof ellipseMethod);setDraft([]);}}><option value="corner-corner">Opposite corners</option><option value="axis-endpoints">Major axis + minor radius (3-point)</option></select></label>}
                {mode==='circle'&&<label>Circle method <select value={circleMethod} onChange={e=>{setCircleMethod(e.target.value as typeof circleMethod);setDraft([]);}}><option value="center-radius">Centre + radius</option><option value="center-diameter">Centre + diameter</option><option value="two-point">2-point diameter</option><option value="three-point">3-point</option></select></label>}
                {mode==='polyline'&&draft.length>1&&<><button onClick={()=>finishPolyline(false)}><i>✓</i><span>Finish Polyline</span></button>{draft.length>2&&<button onClick={()=>finishPolyline(true)}><i>□</i><span>Close Polyline</span></button>}</>}
                {mode==='polygon'&&<label>Sides <input aria-label="Polygon side count" type="number" min="3" max="128" step="1" value={polygonSides} onChange={e=>setPolygonSides(Math.max(3,Math.min(128,Math.round(Number(e.target.value)||3))))}/></label>}
                {mode==='spline'&&draft.length>=3&&<button onClick={finishSpline}><i>✓</i><span>Finish Spline</span></button>}
                {mode==='arc'&&<><label>Arc method <select value={arcMethod} onChange={e=>{setArcMethod(e.target.value as typeof arcMethod);setDraft([]);}}><option value="three-point">3-point arc</option><option value="center-start-angle">Centre + start + angle</option></select></label>{arcMethod==='center-start-angle'&&<label>Sweep ° <input type="number" min="-359.999" max="359.999" step="any" value={arcSweepDegrees} onChange={e=>setArcSweepDegrees(Number(e.target.value))} style={{width:72}}/></label>}</>}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Modify</strong><div className="aquacad-tool-grid">
                <button title="Undo" onClick={()=>setHistory(current=>undoHistory(current))} disabled={!history.past.length}><i>↶</i><span>Undo</span></button>
                <button title="Redo" onClick={()=>setHistory(current=>redoHistory(current))} disabled={!history.future.length}><i>↷</i><span>Redo</span></button>
                <button title="Delete all selected entities" onClick={deleteSelectedShape} disabled={!selectedShapeIds.length}><i>⌫</i><span>Erase</span></button>
                <button title="Clear selection" onClick={()=>setSelectedShapeIds([])}><i>⊡</i><span>Deselect</span></button>
                <button title="Select all visible entities with the same type" onClick={selectSimilarByType} disabled={!selectedShape}><i>▤</i><span>Same Type</span></button>
                <button title="Select all visible entities on the same layer" onClick={selectSimilarByLayer} disabled={!selectedShape}><i>▥</i><span>Same Layer</span></button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Precision</strong><div className="aquacad-tool-grid">
                <button className={snapEnabled?'selected':''} onClick={()=>setSnapEnabled(v=>!v)}><i>✣</i><span>Object Snap</span></button>
                <button className={orthoEnabled?'selected':''} onClick={()=>setOrthoEnabled(v=>!v)}><i>⊥</i><span>Ortho</span></button>
                <button className={gridSnapEnabled?'selected':''} onClick={()=>setGridSnapEnabled(v=>!v)}><i>▦</i><span>Grid Snap</span></button>
                <button className={polarEnabled?'selected':''} onClick={()=>setPolarEnabled(v=>!v)}><i>∠</i><span>Polar</span></button>
                <button className={isometricEnabled?'selected':''} onClick={()=>setIsometricEnabled(v=>!v)} title="Toggle isometric drafting grid"><i>◇</i><span>Isometric</span></button>
              </div>
              <div style={{display:'flex',alignItems:'center',gap:6,marginTop:6}}>
                <label style={{fontSize:11}}>Isoplane <select aria-label="Isoplane" value={isoplane} onChange={event=>setIsoplane(event.target.value as IsoPlane)}><option value="LEFT">Left</option><option value="TOP">Top</option><option value="RIGHT">Right</option></select></label>
                <button type="button" title="Cycle isoplane" onClick={()=>setIsoplane(current=>nextIsoPlane(current))}>F5 · Next</button>
              </div>
              <details className="aquacad-snap-options">
                <summary>Configure running object snaps</summary>
                <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:'6px 10px',padding:'8px 2px'}}>
                  {RUNNING_SNAP_MODES.map(kind=><label key={kind} style={{display:'flex',alignItems:'center',gap:5,fontSize:11}}>
                    <input type="checkbox" checked={Boolean(snapModes[kind])} onChange={event=>setSnapModes(current=>({...current,[kind]:event.target.checked}))}/>{kind}
                  </label>)}
                </div>
              </details>
              </div>
              <div className="aquacad-ribbon-group"><strong>Clipboard & Files</strong><div className="aquacad-tool-grid">
                <button onClick={() => { void saveDrawing(); }} disabled={busy}><i>▣</i><span>Save</span></button>
                <button onClick={()=>fileRef.current?.click()}><i>⇩</i><span>Open / Import</span></button>
                <button onClick={downloadDxf}><i>DXF</i><span>Export DXF</span></button>
                <button onClick={()=>executeCadAction('export-dxf','Export SVG')}><i>SVG</i><span>Export SVG</span></button>
                <button onClick={()=>executeCadAction('export-dxf','Export IGES')}><i>IGES</i><span>Export IGES Wireframe</span></button>
                <button onClick={()=>executeCadAction('open-dxf','SVG Import')}><i>SVG</i><span>Import SVG</span></button>
                <button onClick={()=>executeCadAction('open-dxf','IGES Import')}><i>IGES</i><span>Import IGES</span></button>
                <button onClick={()=>executeCadAction('open-dxf','PDF Import')}><i>PDF</i><span>Attach PDF</span></button>
                {pdfUnderlay&&<button onClick={()=>window.open(pdfUnderlay.dataUrl,'_blank','noopener,noreferrer')}><i>PDF</i><span>Open PDF Reference</span></button>}
                <button onClick={()=>executeCadAction('export-dxf','Export Image')}><i>PNG</i><span>Export PNG</span></button>
              </div></div>
            </>}
            {ribbonTab==='Home' && <>
              <div className="aquacad-ribbon-group"><strong>Transform</strong>
                <div className="aquacad-tool-grid">
                  <label>Distance <input type="number" step="any" value={commandDistance} onChange={e=>setCommandDistance(Number(e.target.value))} style={{width:76}}/></label>
                  <label>Angle ° <input type="number" step="any" value={commandAngle} onChange={e=>setCommandAngle(Number(e.target.value))} style={{width:68}}/></label>
                  <label>Scale × <input type="number" min="0.001" step="any" value={scaleFactor} onChange={e=>setScaleFactor(Number(e.target.value))} style={{width:68}}/></label>
                  <label>ΔX <input type="number" step="any" value={moveDeltaX} onChange={e=>setMoveDeltaX(Number(e.target.value))} style={{width:58}}/></label>
                  <label>ΔY <input type="number" step="any" value={moveDeltaY} onChange={e=>setMoveDeltaY(Number(e.target.value))} style={{width:58}}/></label>
                  <label>Array spacing <input type="number" min="0.001" step="any" value={arraySpacing} onChange={e=>setArraySpacing(Math.max(0.001,Number(e.target.value)||0.001))} style={{width:66}}/></label>
                  <button disabled={!selectedShapes.length} onClick={()=>{try{const pivot=selectedShapes[0].points[0];previewDrawing(shapes.map(x=>selectedShapeIds.includes(x.id)?moveEntities([x],{x:moveDeltaX,y:moveDeltaY})[0]:x),'MOVE');}catch(e){setMessage(e instanceof Error?e.message:'Move failed.')}}}><i>↔</i><span>Move</span></button>
                  <button disabled={!selectedShapes.length} onClick={()=>{try{previewDrawing([...shapes,...copyEntities(selectedShapes,{x:moveDeltaX,y:moveDeltaY})],'COPY');}catch(e){setMessage(e instanceof Error?e.message:'Copy failed.')}}}><i>▣</i><span>Copy</span></button>
                  <button disabled={!selectedShapes.length} onClick={()=>{try{const pivot=selectedShapes[0].points[0];previewDrawing(shapes.map(x=>selectedShapeIds.includes(x.id)?rotateEntities([x],pivot,commandAngle)[0]:x),'ROTATE');}catch(e){setMessage(e instanceof Error?e.message:'Rotate failed.')}}}><i>⟳</i><span>Rotate</span></button>
                  <button disabled={!selectedShapes.length} onClick={()=>{try{const a=selectedShapes[0].points[0],b={x:a.x,y:a.y+1};previewDrawing(shapes.map(x=>selectedShapeIds.includes(x.id)?mirrorEntities([x],a,b)[0]:x),'MIRROR');}catch(e){setMessage(e instanceof Error?e.message:'Mirror failed.')}}}><i>⇋</i><span>Mirror</span></button>
                  <button disabled={!selectedShapes.length||!Number.isFinite(scaleFactor)||scaleFactor<=0} onClick={()=>{try{const base=selectedShapes[0].points[0];const scaled=scaleEntities(selectedShapes,base,scaleFactor);const byId=new Map(scaled.map(item=>[item.id,item]));previewDrawing(shapes.map(x=>byId.get(x.id)||x),'SCALE');}catch(e){setMessage(e instanceof Error?e.message:'Scale failed.')}}}><i>⤢</i><span>Scale</span></button>
                  <button disabled={!selectedShapes.length} onClick={()=>{try{previewDrawing([...shapes,...rectangularArray(selectedShapes,arrayRows,arrayColumns,arraySpacing,arraySpacing)],'ARRAY');}catch(e){setMessage(e instanceof Error?e.message:'Array failed.')}}}><i>▦</i><span>Rectangular Array</span></button>
                  <label>Rows <input type="number" min="1" value={arrayRows} onChange={e=>setArrayRows(Math.max(1,Number(e.target.value)||1))} style={{width:48}}/></label>
                  <label>Columns <input type="number" min="1" value={arrayColumns} onChange={e=>setArrayColumns(Math.max(1,Number(e.target.value)||1))} style={{width:48}}/></label>
                </div>
              </div>
              <div className="aquacad-ribbon-group"><strong>Geometry Editing</strong>
                <div className="aquacad-tool-grid">
                  <label>Segment # <input type="number" min="0" value={segmentIndex} onChange={e=>setSegmentIndex(Math.max(0,Math.floor(Number(e.target.value)||0)))} style={{width:54}}/></label>
                  <label>Endpoint <select value={commandEndpoint} onChange={e=>setCommandEndpoint(Number(e.target.value) as 0|1)}><option value={0}>Start</option><option value={1}>End</option></select></label>
                  <label>Corner # <input type="number" min="1" value={cornerIndex} onChange={e=>setCornerIndex(Math.max(1,Number(e.target.value)||1))} style={{width:48}}/></label>
                  <button title="Select the straight cutting edge first, then Shift-select the target entity last. Set its endpoint or polyline segment above, then preview Trim." disabled={selectedShapes.length!==2||!selectedShapes.some(x=>x.id===selectedShapeId&&['line','polyline'].includes(x.type))||!selectedShapes.some(x=>x.id!==selectedShapeId&&x.type==='line')} onClick={()=>{try{const target=selectedShapes.find(item=>item.id===selectedShapeId)!;const cutter=selectedShapes.find(item=>item.id!==selectedShapeId)!;const pick=target.type==='polyline'?target.points[Math.min(segmentIndex+(commandEndpoint===0?0:1),target.points.length-1)]:target.points[commandEndpoint];previewDrawing(shapes.map(x=>x.id===selectedShapeId?(x.type==='line'?trimLine(x,cutter,pick):trimPolylineSegment(x,cutter,pick,segmentIndex)):x),'TRIM');}catch(e){setMessage(e instanceof Error?e.message:'Trim failed.')}}}><i>✂</i><span>Trim</span></button>
                  <button disabled={selectedShapes.length!==2||!selectedShapes.some(x=>x.id===selectedShapeId&&['line','polyline'].includes(x.type))||!selectedShapes.some(x=>x.id!==selectedShapeId&&x.type==='line')} onClick={()=>{try{const target=selectedShapes.find(item=>item.id===selectedShapeId)!;const boundary=selectedShapes.find(item=>item.id!==selectedShapeId)!;previewDrawing(shapes.map(x=>x.id===selectedShapeId?(x.type==='line'?extendLine(x,boundary,commandEndpoint):extendPolylineSegment(x,boundary,commandEndpoint,segmentIndex)):x),'EXTEND');}catch(e){setMessage(e instanceof Error?e.message:'Extend failed.')}}}><i>↗</i><span>Extend</span></button>
                  <button disabled={selectedShapes.length!==1||selectedShapes[0].type!=='polyline'} onClick={()=>{try{previewDrawing(shapes.map(x=>x.id===selectedShapes[0].id?chamferPolylineCorner(x,cornerIndex,commandDistance):x),'CHAMFER');}catch(e){setMessage(e instanceof Error?e.message:'Chamfer failed.')}}}><i>⌜</i><span>Chamfer</span></button>
                  <button disabled={selectedShapes.length!==1||selectedShapes[0].type!=='polyline'} onClick={()=>{try{previewDrawing(shapes.map(x=>x.id===selectedShapes[0].id?filletPolylineCorner(x,cornerIndex,commandDistance):x),'FILLET');}catch(e){setMessage(e instanceof Error?e.message:'Fillet failed.')}}}><i>⌒</i><span>Fillet</span></button>
                  <button disabled={selectedShapes.length!==1||!['line','polyline'].includes(selectedShapes[0].type)} onClick={()=>{try{const entity=selectedShapes[0];previewDrawing([...shapes,entity.type==='line'?offsetLine(entity,commandDistance,offsetSide):offsetPolyline(entity,commandDistance,offsetSide)],'OFFSET');}catch(e){setMessage(e instanceof Error?e.message:'Offset failed.')}}}><i>⇉</i><span>Offset</span></button>
                  <button onClick={()=>setOffsetSide(value=>value===1?-1:1)}><i>⇄</i><span>Offset: {offsetSide===1?'Left':'Right'}</span></button>
                  <button disabled={!selectedShapes.length||!lastSelectionWindow} onClick={()=>{try{previewDrawing(shapes.map(x=>selectedShapeIds.includes(x.id)?stretchEntities([x],lastSelectionWindow!,{x:commandDistance,y:0})[0]:x),'STRETCH');}catch(e){setMessage(e instanceof Error?e.message:'Stretch failed.')}}}><i>↔</i><span>Stretch</span></button>
                </div>
              </div>
              <div className="aquacad-ribbon-group"><strong>Grip & Preview</strong>
                <div className="aquacad-tool-grid">
                  <label>Grip index <input type="number" min="0" step="1" value={gripIndex} onChange={e=>setGripIndex(Math.max(0,Math.floor(Number(e.target.value)||0)))} style={{width:52}}/></label>
                  <label>Grip X <input aria-label="Grip target X" type="number" step="any" value={gripTargetPoint?.x??0} onChange={e=>setGripTargetPoint(point=>({x:Number(e.target.value),y:point?.y??0}))} style={{width:72}}/></label>
                  <label>Grip Y <input aria-label="Grip target Y" type="number" step="any" value={gripTargetPoint?.y??0} onChange={e=>setGripTargetPoint(point=>({x:point?.x??0,y:Number(e.target.value)}))} style={{width:72}}/></label>
                  <button disabled={selectedShapes.length!==1||!gripTargetPoint||!Number.isFinite(gripTargetPoint.x)||!Number.isFinite(gripTargetPoint.y)} onClick={()=>{try{const target=selectedShapes[0];previewDrawing(shapes.map(x=>x.id===target.id?editEntityGrip(x,gripIndex,gripTargetPoint!):x),'GRIP EDIT');}catch(e){setMessage(e instanceof Error?e.message:'Grip edit failed.')}}}><i>✥</i><span>Move Grip</span></button>
                  <button className="primary" disabled={!previewShapes} onClick={commitPreview}><i>✓</i><span>Apply Preview</span></button>
                  <button disabled={!previewShapes} onClick={()=>{setPreviewShapes(null);setMessage('Preview cancelled.')}}><i>×</i><span>Cancel Preview</span></button>
                  <button disabled={!selectedShapeIds.length} onClick={deleteSelectedShape}><i>⌫</i><span>Erase Selection</span></button>
                </div>
              </div>
            </>}
            {ribbonTab==='Insert' && <>
              <div className="aquacad-ribbon-group"><strong>Blocks & References</strong><div className="aquacad-tool-grid">
                <button onClick={()=>{setLibraryPlacementActive(true);setMessage('Choose a parametric library object below, then click the drawing to place it.')}}><i>▣</i><span>Insert Block</span></button>
                <button onClick={()=>fileRef.current?.click()}><i>⇩</i><span>Import DXF</span></button>
                <button onClick={importGisDraft}><i>⌖</i><span>GIS Draft</span></button>
                <button onClick={()=>terrainFileRef.current?.click()}><i>▤</i><span>Terrain Grid</span></button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Project Blocks</strong><div className="aquacad-tool-grid">
                <label>Block name <input aria-label="Project block name" value={blockNameDraft} onChange={e=>setBlockNameDraft(e.target.value)}/></label>
                <label>Saved project block <select aria-label="Saved project block" value={blockDefinitions[blockDefinitions.length-1]?.id||''} onChange={e=>setBlockNameDraft(blockDefinitions.find(item=>item.id===e.target.value)?.name||blockNameDraft)}><option value="">Select block</option>{blockDefinitions.map(item=><option key={item.id} value={item.id}>{item.name} · r{item.revision}</option>)}</select></label>
                <button onClick={()=>executeCadAction('open-insert','Create Block')}><i>▣</i><span>Create Block</span></button>
                <button onClick={()=>executeCadAction('open-insert','Write Block')}><i>⇧</i><span>Write Block</span></button>
                <button disabled={!blockDefinitions.length} onClick={()=>executeCadAction('open-insert','Insert Block')}><i>＋</i><span>Insert Block</span></button>
                <button disabled={!selectedShapes.some(shape=>shape.blockInstanceId)} onClick={()=>executeCadAction('open-insert','Edit Block')}><i>✎</i><span>Edit Block</span></button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Drawing Sheets</strong><div className="aquacad-tool-grid">
                <button onClick={addDrawingSheet}><i>▧</i><span>New Sheet</span></button>
                <button onClick={createOrRefreshPaperLayout}><i>▤</i><span>Paper Layout</span></button>
                <button onClick={()=>exportSheetSvg(true)}><i>⎙</i><span>Print / PDF</span></button>
              </div></div>
            </>}
            {ribbonTab==='Annotate' && <>
              <div className="aquacad-ribbon-group"><strong>Annotation Styles</strong><div className="aquacad-tool-grid">
                <label>Text height (mm) <input aria-label="Text style height" type="number" min="0.5" step="0.1" value={annotationStyles.textHeightMm} onChange={e=>setAnnotationStyles(v=>({...v,textHeightMm:Number(e.target.value)}))}/></label>
                <label>Leader text height (mm) <input aria-label="Leader text height" type="number" min="0.5" step="0.1" value={annotationStyles.leaderTextHeightMm} onChange={e=>setAnnotationStyles(v=>({...v,leaderTextHeightMm:Number(e.target.value)}))}/></label>
                <label>Leader arrow size (mm) <input aria-label="Leader arrow size" type="number" min="0.5" step="0.1" value={annotationStyles.leaderArrowSizeMm} onChange={e=>setAnnotationStyles(v=>({...v,leaderArrowSizeMm:Number(e.target.value)}))}/></label>
                <button onClick={()=>{setDrafting(current=>({...current,annotations:current.annotations.map(item=>item.kind==='text'?{...item,heightMm:annotationStyles.textHeightMm}:item.kind==='leader'?{...item,textHeightMm:annotationStyles.leaderTextHeightMm,arrowSizeMm:annotationStyles.leaderArrowSizeMm}:item)}));setMessage('Applied text and multileader heights and arrow size to existing annotations.');}}>Apply Styles to Existing Annotations</button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Editable Project Tables</strong><div className="aquacad-tool-grid">
                <label>Table name <input aria-label="Project table name" value={tableNameDraft} onChange={e=>setTableNameDraft(e.target.value)}/></label>
                <label>Text height (mm) <input aria-label="Table text height" type="number" min="0.5" step="0.1" value={tableStyle.textHeightMm} onChange={e=>setTableStyle(v=>({...v,textHeightMm:Number(e.target.value)}))}/></label>
                <label>Border weight (mm) <input aria-label="Table border weight" type="number" min="0.05" step="0.01" value={tableStyle.borderWeightMm} onChange={e=>setTableStyle(v=>({...v,borderWeightMm:Number(e.target.value)}))}/></label>
                <button onClick={()=>executeCadAction('open-annotate','Table')}><i>▦</i><span>Create Water Schedule</span></button>
                <button onClick={()=>executeCadAction('open-annotate','Table Style')}><i>⚙</i><span>Apply Table Style</span></button>
                {cadTables.map(table=><div key={table.id} className="aquacad-table-editor"><strong>{table.name}</strong>{table.rows.map((row,ri)=><div key={ri} className="aquacad-table-row">{row.map((cell,ci)=><input key={ci} aria-label={table.name+' row '+(ri+1)+' column '+(ci+1)} value={cell} onChange={e=>setCadTables(current=>current.map(item=>item.id===table.id?updateCadTableCell(item,ri,ci,e.target.value):item))}/>)}</div>)}</div>)}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Dimensions</strong><div className="aquacad-tool-grid">
                {(['aligned','linear','angular','radius','diameter','ordinate'] as const).map(kind=><button key={kind} className={draftTool==='dimension'&&dimensionKind===kind?'selected':''} onClick={()=>{setDimensionKind(kind);setAnnotationDraft([]);if((kind==='radius'||kind==='diameter')&&placeRadialDimensionFromSelection(kind))return;setDraftTool('dimension');setMessage(kind==='radius'||kind==='diameter'?'Select circle centre, circle edge and leader landing point, or select a circle first for one-click dimensioning.':'Select the required points to place a '+kind+' dimension.')}}><i>↔</i><span>{kind[0].toUpperCase()+kind.slice(1)}</span></button>)}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Text & Leaders</strong><div className="aquacad-tool-grid">
                <button onClick={()=>{setDraftTool('text');setMessage('Click the drawing to place text.')}}><i>A</i><span>Text</span></button>
                <button onClick={()=>{setDraftTool('leader');setAnnotationDraft([]);setMessage('Click leader arrow point, then text landing point.')}}><i>↗</i><span>Leader</span></button>
                <button onClick={()=>setDraftTool('none')}><i>×</i><span>Cancel</span></button>
              </div></div>
            </>}
            {(ribbonTab==='Piping'||ribbonTab==='Aqua') && <>
              <div className="aquacad-ribbon-group"><strong>Pipes & Fittings</strong><div className="aquacad-tool-grid">
                {([['━','Pipe','pipe'],['┐','Bend','bend'],['┬','Tee','tee'],['▷','Reducer','reducer']] as const).map(([icon,label,kind])=><button key={kind} onClick={()=>addWaterComponent(kind)}><i>{icon}</i><span>{label}</span></button>)}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Valves</strong><div className="aquacad-tool-grid">
                {([['⋈','Gate Valve','valve'],['◇','PRV','valve'],['▶','Check Valve','valve']] as const).map(([icon,label,kind])=><button key={label} onClick={()=>addWaterComponent(kind)}><i>{icon}</i><span>{label}</span></button>)}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Equipment</strong><div className="aquacad-tool-grid">
                {(['pump','tank','chamber','hydrant','meter'] as WaterComponentKind[]).map(kind=><button key={kind} onClick={()=>addWaterComponent(kind)}><i>{kind==='pump'?'⚙':kind==='tank'?'▣':kind==='hydrant'?'●':'◉'}</i><span>{kind[0].toUpperCase()+kind.slice(1)}</span></button>)}
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Network Nodes</strong><div className="aquacad-tool-grid">
                <button onClick={()=>addWaterComponent('meter')}><i>◉</i><span>Meter</span></button>
                <button onClick={()=>addWaterComponent('hydrant')}><i>●</i><span>Hydrant</span></button>
                <button onClick={()=>addWaterComponent('chamber')}><i>▯</i><span>Chamber</span></button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Automatic Pipe Routing</strong><div className="aquacad-tool-grid">
                <label>Start component <select aria-label="Auto route start component" value={autoRouteFromId} onChange={e=>setAutoRouteFromId(e.target.value)}><option value="">Select start</option>{waterCad.components.map(item=><option key={item.id} value={item.id}>{item.properties.tag||item.id} · {item.kind}</option>)}</select></label>
                <label>End component <select aria-label="Auto route end component" value={autoRouteToId} onChange={e=>setAutoRouteToId(e.target.value)}><option value="">Select end</option>{waterCad.components.map(item=><option key={item.id} value={item.id}>{item.properties.tag||item.id} · {item.kind}</option>)}</select></label>
                <button disabled={!autoRouteFromId||!autoRouteToId||autoRouteFromId===autoRouteToId} onClick={()=>executeCadAction('open-water-network','Auto-Route')}>Generate Route</button>
                <button disabled={!waterCad.components.some(item=>item.kind==='pipe')} onClick={()=>executeCadAction('open-water-network','Spool')}>Export Spool Takeoff</button>
                <button onClick={()=>executeCadAction('open-water-network','Spec Editor')}>Spec Editor</button>
                <button onClick={()=>executeCadAction('open-water-network','Catalog Builder')}>Catalog Builder</button>
                <button onClick={()=>executeCadAction('open-water-network','Port Definition')}>Port Definition</button>
                <button onClick={()=>executeCadAction('open-water-network','Change Spec')}>Change Spec</button>
              </div></div>
            </>}
            {(ribbonTab==='3D Tools'||ribbonTab==='3D Modeling') && <div className="aquacad-ribbon-group"><strong>3D workspace</strong><div className="aquacad-tool-grid">
              <button className={view==='3d'?'selected':''} onClick={()=>setView('3d')}><i>▣</i><span>3D Model</span></button>
              <button className={view==='2d'?'selected':''} onClick={()=>setView('2d')}><i>▱</i><span>2D Wireframe</span></button>
              <button className={view==='3d'?'selected':''} onClick={()=>setView('3d')}><i>⤢</i><span>Open 3D View</span></button>
              <button onClick={runPipeClashCheck} disabled={!waterCad.components.some(component=>component.kind==='pipe')}><i>⚠</i><span>Check pipe clashes</span></button>
            </div></div>}
            {(ribbonTab==='3D Tools'||ribbonTab==='3D Modeling') && <div className="aquacad-ribbon-group"><strong>Terrain & Elevation</strong><div className="aquacad-tool-grid">
              <button onClick={()=>void fetchTerrainSurfaceFromGis()} disabled={terrainTransferBusy || !gisFeatures.length}><i>▤</i><span>{terrainTransferBusy?'Fetching DEM…':'Fetch DEM from GIS'}</span></button>
              <button onClick={()=>terrainFileRef.current?.click()}><i>⇩</i><span>Import Terrain Grid</span></button>
            </div><small className="muted">{terrainGrid ? 'Terrain loaded · '+terrainGrid.width+' × '+terrainGrid.height+' · '+terrainGrid.crs : 'Fetch a DEM clipped to the saved GIS project features.'}</small></div>}
            {(ribbonTab==='Aqua'||ribbonTab==='Analyze') && <>
              <div className="aquacad-ribbon-group"><strong>3D Pipe Clearance</strong><div className="aquacad-tool-grid">
                <label>Minimum clearance (m)<input aria-label="Minimum pipe clearance metres" type="number" min="0" step="0.01" value={clashClearanceM} onChange={event=>setClashClearanceM(Number(event.target.value))}/></label>
                <button onClick={runPipeClashCheck} disabled={!waterCad.components.some(component=>component.kind==='pipe')}><i>⚠</i><span>Check pipe clashes</span></button>
              </div><small className="muted">Requires verified Z elevations, outside diameters, metre units and declared CRS/datum.</small></div>
              <div className="aquacad-ribbon-group"><strong>Hydraulic Analysis</strong><div className="aquacad-tool-grid">
                <button className="primary" onClick={runProjectHydraulics} disabled={simulationBusy||!waterCad.components.length}><i>▶</i><span>{simulationBusy?'Running…':'Run EPANET'}</span></button>
                <button onClick={()=>{setEpanetImportMode('replace');epanetFileRef.current?.click()}}><i>⇩</i><span>Import INP</span></button>
                <button onClick={downloadEpanetInput}><i>⇧</i><span>Export INP</span></button>
                <button onClick={()=>hydraulicResultsFileRef.current?.click()}><i>▤</i><span>Load Results</span></button>
              </div></div>
              <div className="aquacad-ribbon-group"><strong>Review Results</strong><div className="aquacad-tool-grid">
                <button onClick={()=>setMessage(hydraulicOverlay?'Overlay metric: '+hydraulicOverlay.metric:'Run a simulation to view hydraulic results.')}><i>▥</i><span>Results</span></button>
                <button onClick={()=>{const issues=buildTerrainIssues(waterCad);setMessage(issues.map(x=>x.message).join(' · ')||'No terrain issues found.')}}><i>⚠</i><span>Warnings</span></button>
                <button onClick={runEngineeringAudit}><i>✓</i><span>Drawing Audit</span></button>
              </div></div>
            </>}
            {ribbonTab==='View' && <div className="aquacad-ribbon-group"><strong>Navigate & Display</strong><div className="aquacad-tool-grid">
              <button onClick={()=>setPanMode(v=>!v)} className={panMode?'selected':''}><i>✋</i><span>Pan</span></button>
              <button onClick={zoomToDrawingExtents}><i>⌕</i><span>Zoom Extents</span></button>
              <button onClick={toggleCadFullscreen}><i>⛶</i><span>{isFullscreen?'Restore':'Maximize'}</span></button>

            </div></div>}
            {ribbonTab==='Output' && <>
              <div className="aquacad-ribbon-group"><strong>Plot, Export & Reports</strong><div className="aquacad-tool-grid">
                <button onClick={()=>exportSheetSvg(true)}><i>⎙</i><span>Plot / PDF</span></button>
                <button onClick={downloadDxf}><i>DXF</i><span>Export DXF</span></button>
                <button onClick={()=>executeCadAction('export-dxf','Export IGES')}><i>IGES</i><span>Export IGES Wireframe</span></button>
                <button onClick={()=>executeCadAction('open-dxf','SVG Import')}><i>SVG</i><span>Import SVG</span></button>
                <button onClick={()=>executeCadAction('open-dxf','PDF Import')}><i>PDF</i><span>Attach PDF</span></button>
                <button onClick={downloadEpanetInput}><i>INP</i><span>Export EPANET</span></button>
                <button disabled={!waterCad.components.length} onClick={()=>{try{const svg=exportWaterPidSvg(waterCad,projectId+' · Water P&ID');downloadWaterFile('RayanAqua-water-PID.svg',svg,'image/svg+xml');setMessage('P&ID SVG exported from the current saved-model state. Review open pipe ends and the model register before issue.');}catch(error){setMessage(error instanceof Error?error.message:'P&ID export failed.');}}}><i>PID</i><span>Export P&amp;ID SVG</span></button>
              </div><small className="muted">P&amp;ID is schematic and not to scale. Pipe endpoints without linked nodes are marked open; verify topology and design data before issue.</small></div>
            </>}
            {ribbonTab==='Manage' && <div className="aquacad-ribbon-group"><strong>Drawing Standards & Settings</strong><div className="aquacad-tool-grid">
              <label>Layer <select value={layer} onChange={e=>setLayer(e.target.value)}>{drafting.layers.map(item=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
              <label>Standard <select value={layerTemplate} onChange={e=>setLayerTemplate(e.target.value as LayerStandard)}><option value="WATER_UTILITY">Water utility</option><option value="CIVIL_SITE">Civil / site</option><option value="MECHANICAL">Mechanical</option></select></label>
              <button onClick={applyLayerTemplate}><i>≡</i><span>Apply Standard</span></button>
              <button onClick={runEngineeringAudit}><i>✓</i><span>Audit</span></button>
            </div></div>}
            {ribbonTab==='Manage' && <div className="aquacad-ribbon-group"><strong>Layer States & Translation</strong><div className="aquacad-tool-grid">
              <label>Source layer <select aria-label="Layer source" value={layerRenameTarget} onChange={e=>setLayerRenameTarget(e.target.value)}>{drafting.layers.map(item=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
              <label>Target layer <select aria-label="Layer migration target" value={layerRenameValue} onChange={e=>setLayerRenameValue(e.target.value)}>{drafting.layers.filter(item=>item.name!==layerRenameTarget).map(item=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
              <label>State name <input aria-label="Layer state name" value={layerStateName} onChange={e=>setLayerStateName(e.target.value)}/></label>
              <label>Saved state <select aria-label="Saved layer state" value={selectedLayerStateId} onChange={e=>setSelectedLayerStateId(e.target.value)}><option value="">Latest / select state</option>{layerStates.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <button onClick={()=>executeCadAction('open-manage','Layer States')}>Save State</button>
              <button disabled={!layerStates.length} onClick={()=>executeCadAction('open-manage','Restore Layer State')}>Restore Layer State</button>
              <button onClick={()=>executeCadAction('open-manage','Previous Layer')}>Previous Layer</button>
              <button onClick={()=>executeCadAction('open-manage','Layer Walk')}>Layer Walk</button>
              <button onClick={()=>executeCadAction('open-manage','Layer Isolate Express')}>Layer Isolate Express</button>
              <button onClick={()=>executeCadAction('open-manage','Unisolate')}>Unisolate</button>
              <button onClick={()=>executeCadAction('open-manage','Layer Translator')}>Layer Translator</button>
              <button onClick={()=>executeCadAction('open-manage','Delete')}>Migrate &amp; Delete</button>
            </div></div>}
            {ribbonTab==='Parametric' && <div className="aquacad-ribbon-group"><strong>Constraint-driven editing</strong><div className="aquacad-tool-grid">
              <label>Linear distance <input aria-label="Parametric linear distance" type="number" step="any" value={commandDistance} onChange={e=>setCommandDistance(Number(e.target.value))} style={{width:90}}/></label>
              <label>Rotation angle ° <input aria-label="Parametric rotation angle" type="number" step="any" value={commandAngle} onChange={e=>setCommandAngle(Number(e.target.value))} style={{width:80}}/></label>
              <label>Scale factor <input aria-label="Parametric scale factor" type="number" min="0.001" step="any" value={scaleFactor} onChange={e=>setScaleFactor(Number(e.target.value))} style={{width:80}}/></label>
              <button disabled={!selectedShapes.length} onClick={()=>executeCadAction('open-modify','Move')}><i>↔</i><span>Apply Move</span></button>
              <button disabled={!selectedShapes.length} onClick={()=>executeCadAction('open-modify','Rotate')}><i>⟳</i><span>Apply Rotate</span></button>
              <button disabled={!selectedShapes.length} onClick={()=>executeCadAction('open-modify','Scale')}><i>⤢</i><span>Apply Scale</span></button>
              <button disabled={!previewShapes} onClick={commitPreview}><i>✓</i><span>Commit Preview</span></button>
              <button disabled={!previewShapes} onClick={()=>{setPreviewShapes(null);setMessage('Preview cancelled.')}}><i>×</i><span>Cancel Preview</span></button>
            </div><small className="muted">These controls drive the existing geometry and preview engine. Persistent geometric constraint equations are not yet implemented; this tab does not claim solver-based parametrics.</small></div>}
            {ribbonTab==='Collaborate' && <div className="aquacad-ribbon-group"><strong>Project exchange & review</strong><div className="aquacad-tool-grid">
              <button onClick={() => { void saveDrawing(); }} disabled={busy}><i>▣</i><span>Save project drawing</span></button>
              <button onClick={downloadDxf}><i>DXF</i><span>Export drawing</span></button>
              <button onClick={()=>exportSheetSvg(true)}><i>PDF</i><span>Publish drawing sheet</span></button>
              <button onClick={()=>setMessage('Drawing is saved to the active project. Live co-editing, comments and share links are not enabled in this workspace.') }><i>↗</i><span>Review sharing status</span></button>
            </div><small className="muted">Project save and file publishing are connected. Live co-editing, comments and version comparison are not enabled.</small></div>}
            {ribbonTab==='Add-ins' && <div className="aquacad-ribbon-group"><strong>Extensions & command registry</strong><div className="aquacad-tool-grid">
              <button onClick={()=>{const payload=JSON.stringify(ALL_CAD_TOOL_REGISTRY,null,2);const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rayanaqua-cad-tool-registry.json';a.click();URL.revokeObjectURL(url);setMessage('Current connected CAD command registry exported.');}}><i>⇩</i><span>Export command registry</span></button>
              <button onClick={()=>setMessage(ALL_CAD_TOOL_REGISTRY.length+' registered commands are available. Search by command name or alias to run a connected command.') }><i>⌕</i><span>Inspect connected commands</span></button>
            </div><small className="muted">Third-party plugin loading and script execution are not enabled.</small></div>}
            {(ribbonTab==='Express Tools'||ribbonTab==='Featured Apps') && <div className="aquacad-ribbon-group"><strong>{ribbonTab==='Express Tools'?'Express drafting commands':'Engineering applications'}</strong><div className="aquacad-tool-grid">
              {ALL_CAD_TOOL_REGISTRY.filter(tool => ribbonTab==='Express Tools' ? ['open-modify','draw-polyline','dimension','text','leader'].includes(tool.action) : ['run-epanet','water-pipe','water-valve','water-pump','water-tank','export-pid','export-boq','export-profile','clash-check','drawing-audit'].includes(tool.action)).slice(0,36).map(tool=><button key={tool.id} type="button" title={tool.id} onClick={()=>executeCadAction(tool.action,tool.label)}><i>◇</i><span>{tool.label}</span></button>)}
            </div></div>}
            {ribbonTab==='P&ID' && <div className="aquacad-ribbon-group"><strong>Water P&amp;ID documentation</strong><div className="aquacad-tool-grid">
              <button disabled={!waterCad.components.length} onClick={()=>{try{const svg=exportWaterPidSvg(waterCad,projectId+' · Water P&ID');downloadWaterFile('RayanAqua-water-PID.svg',svg,'image/svg+xml');setMessage('P&ID SVG exported from the active project model. Verify tags, connected endpoints and open-end warnings before issue.');}catch(error){setMessage(error instanceof Error?error.message:'P&ID export failed.');}}}><i>PID</i><span>Export P&amp;ID SVG</span></button>
              <button onClick={runEngineeringAudit}><i>✓</i><span>Validate drawing</span></button>
              <button onClick={() => { void saveDrawing(); }} disabled={busy}><i>▣</i><span>Save project model</span></button>
            </div><small className="muted">Schematic export is connected to the active project network; it is not a scale drawing.</small></div>}

          </div>
        {ribbonTab==='Insert' && <div className="aquacad-ribbon-extra" data-cad-ribbon-panel="blocks">
      <div className="panel" style={{ padding: 14, display: 'grid', gap: 9 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div><strong>Engineering object library</strong><div className="muted" style={{ fontSize: 12 }}>Parametric water symbols with named connection ports and default schedules</div></div>
          <span className="muted" style={{ fontSize: 11 }}>{ENGINEERING_BLOCK_LIBRARY.length} library objects</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Engineering object" value={libraryBlockName} onChange={event => { const name=event.target.value; setLibraryBlockName(name); setLibraryProperties({ ...getEngineeringBlock(name).defaultProperties }); }} style={{ minWidth: 210, padding: 7 }}>
            {ENGINEERING_BLOCK_LIBRARY.map(block => <option key={block.name} value={block.name}>{block.name.replaceAll('_', ' ')} · {block.category}</option>)}
          </select>
          <div aria-label="Engineering object attributes" style={{display:'flex',gap:6,flexWrap:'wrap',maxWidth:520}}>
            {Object.entries(getEngineeringBlock(libraryBlockName).defaultProperties).map(([key,defaultValue])=>{
              const value=libraryProperties[key]??defaultValue;
              return <label key={key} style={{fontSize:11,display:'grid',gap:2}}>{key}
                {typeof defaultValue==='boolean'
                  ? <input aria-label={'Block attribute '+key} type="checkbox" checked={Boolean(value)} onChange={event=>setLibraryProperties(current=>({...current,[key]:event.target.checked}))}/>
                  : <input aria-label={'Block attribute '+key} type={typeof defaultValue==='number'?'number':'text'} value={String(value)} onChange={event=>setLibraryProperties(current=>({...current,[key]:typeof defaultValue==='number'?Number(event.target.value):event.target.value}))} style={{width:110}}/>}
              </label>;
            })}
          </div>
          <label>Rotation (degrees) <input type="number" step="1" value={libraryRotationDeg} onChange={event => setLibraryRotationDeg(Number(event.target.value)||0)} style={{width:75}}/></label>
          <button className={libraryPlacementActive ? "primary-button" : "secondary-button"} onClick={() => { if (!calibratedMetresPerUnit) { setMessage('Calibrate the drawing before placing engineering objects.'); return; } setLibraryPlacementActive(value => !value); setMessage(libraryPlacementActive ? 'Object placement cancelled.' : 'Click a point in the drawing to place the selected engineering object.'); }} disabled={!calibratedMetresPerUnit}>{libraryPlacementActive ? 'Cancel placement' : 'Place object · click drawing'}</button>
          <button className="secondary-button" onClick={() => insertEngineeringBlock()} disabled={!calibratedMetresPerUnit}>Insert at drawing centre</button>
          {!calibratedMetresPerUnit && <span className="muted" style={{ fontSize: 11 }}>Scale calibration required</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="secondary-button" onClick={createOrRefreshPaperLayout} disabled={!calibratedMetresPerUnit}>Create / refresh paper-space layout</button>
          <button className="secondary-button" onClick={runEngineeringAudit}>Run engineering drawing audit</button>
          {engineeringAudit && <strong style={{ fontSize: 12, color: engineeringAudit.status === 'FAIL' ? '#b42318' : engineeringAudit.status === 'PASS_WITH_WARNINGS' ? '#9a6700' : '#16794b' }}>{engineeringAudit.status} · {engineeringAudit.errors} errors · {engineeringAudit.warnings} warnings</strong>}
        </div>
        <div className="muted" style={{ fontSize: 11 }}>{paperLayouts.length} saved paper-space layouts · {paperLayouts.reduce((sum, layout) => sum + layout.viewports.length, 0)} viewports</div>
        {activePaperViewport && <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:8,borderTop:'1px solid #d7dfdc',paddingTop:10}}>
          <strong style={{gridColumn:'1/-1',fontSize:12}}>Paper-space viewport · {activePaperViewport.name}</strong>
          <label><input type="checkbox" checked={activePaperViewport.locked} onChange={e=>updatePaperViewport({locked:e.target.checked})}/> Lock viewport</label>
          <label>Paper X (mm)<input type="number" min="10" step="1" value={activePaperViewport.xMm} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({xMm:Number(e.target.value)})}/></label>
          <label>Paper Y (mm)<input type="number" min="10" step="1" value={activePaperViewport.yMm} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({yMm:Number(e.target.value)})}/></label>
          <label>Width (mm)<input type="number" min="10" step="1" value={activePaperViewport.widthMm} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({widthMm:Number(e.target.value)})}/></label>
          <label>Height (mm)<input type="number" min="10" step="1" value={activePaperViewport.heightMm} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({heightMm:Number(e.target.value)})}/></label>
          <label>Scale denominator<input type="number" min="1" step="1" value={activePaperViewport.scaleDenominator} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({scaleDenominator:Number(e.target.value)})}/></label>
          <label>Rotation (degrees)<input type="number" step="1" value={activePaperViewport.rotationDeg} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({rotationDeg:Number(e.target.value)})}/></label>
          <label>Model centre X (m)<input type="number" step="any" value={activePaperViewport.modelCenter.x} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({modelCenter:{...activePaperViewport.modelCenter,x:Number(e.target.value)}})}/></label>
          <label>Model centre Y (m)<input type="number" step="any" value={activePaperViewport.modelCenter.y} disabled={activePaperViewport.locked} onChange={e=>updatePaperViewport({modelCenter:{...activePaperViewport.modelCenter,y:Number(e.target.value)}})}/></label>
          <span className="muted" style={{fontSize:11,gridColumn:'1/-1'}}>Unlock to edit. Changes are saved with the drawing; run the engineering audit to validate sheet bounds.</span>
        </div>}
        {engineeringAudit && <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>{engineeringAudit.summary.shapeCount} CAD entities · {engineeringAudit.summary.annotationCount} annotations · {engineeringAudit.summary.waterComponentCount} water components · {engineeringAudit.summary.layerCount} layers · {engineeringAudit.summary.sheetCount} sheets</span>
          {engineeringAudit.issues.slice(0, 12).map((issue, index) => <div key={issue.code + '-' + index} style={{ color: issue.severity === 'error' ? '#b42318' : '#9a6700' }}>{issue.severity.toUpperCase()} · {issue.code}: {issue.message}</div>)}
          {engineeringAudit.issues.length > 12 && <span className="muted">Showing first 12 of {engineeringAudit.issues.length} findings.</span>}
        </div>}
      </div>
        </div>}
        {ribbonTab==='Manage' && <div className="aquacad-ribbon-extra" data-cad-ribbon-panel="drafting">
      <div className="panel" style={{ padding: 14 }}>
        <span className="eyebrow muted">PROFESSIONAL DRAFTING</span>
        <h3 style={{ margin: "5px 0" }}>Dimensions, annotations, layers & drawing sheets</h3>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", alignItems: "center" }}>
          <button className={draftTool === "dimension" && dimensionKind === "aligned" ? "primary-button" : "secondary-button"} onClick={() => { setDimensionKind("aligned"); setDraftTool("dimension"); setAnnotationDraft([]); setMessage("Select two points for an aligned dimension."); }}>Aligned dimension</button>
          <button className={draftTool === "dimension" && dimensionKind === "linear" ? "primary-button" : "secondary-button"} onClick={() => { setDimensionKind("linear"); setDraftTool("dimension"); setAnnotationDraft([]); setMessage("Select two points for a horizontal/vertical linear dimension."); }}>Linear dimension</button>
          {(['angular','radius','diameter','ordinate'] as const).map(kind => <button key={kind} className={draftTool === 'dimension' && dimensionKind === kind ? 'primary-button' : 'secondary-button'} onClick={() => { setDimensionKind(kind); setDraftTool('dimension'); setAnnotationDraft([]); setMessage(kind === 'angular' ? 'Select vertex, first ray point and second ray point.' : kind === 'ordinate' ? 'Select datum origin, feature point and offset direction point.' : 'Select circle centre, circle edge and leader landing point.'); }}>{kind[0].toUpperCase()+kind.slice(1)} dimension</button>)}
          {(['baseline','chain'] as const).map(kind => <button key={kind} className={draftTool === 'dimension' && dimensionKind === kind ? 'primary-button' : 'secondary-button'} onClick={() => { setDimensionKind(kind); setDraftTool('dimension'); setAnnotationDraft([]); setMessage(kind === 'baseline' ? 'Select datum origin, two feature points, then offset direction.' : 'Select three chain vertices, then offset direction.'); }}>{kind[0].toUpperCase()+kind.slice(1)} dimension</button>)}
          <button className={draftTool === "text" ? "primary-button" : "secondary-button"} onClick={() => { setDraftTool("text"); setMessage("Click the drawing to place text."); }}>Place text</button>
          <button className={draftTool === "leader" ? "primary-button" : "secondary-button"} onClick={() => { setDraftTool("leader"); setAnnotationDraft([]); setMessage("Click leader arrow point, then text landing point."); }}>Leader</button>
          {draftTool !== "none" && <button className="secondary-button" onClick={() => { setDraftTool("none"); setAnnotationDraft([]); }}>Cancel annotation</button>}
          <label>Text / note <input value={annotationText} onChange={e => setAnnotationText(e.target.value)} style={{ width: 180 }}/></label>
          <label>Dimension offset / angular radius (m) <input type="number" step="any" value={dimensionOffset} onChange={e => setDimensionOffset(Number(e.target.value))} style={{ width: 95 }}/></label>
          <label>Ordinate axis <select value={ordinateAxis} onChange={e => setOrdinateAxis(e.target.value as 'x'|'y')}><option value="x">X</option><option value="y">Y</option></select></label>
          <label>Precision <select value={dimensionPrecision} onChange={e => { const precision = Number(e.target.value); setDimensionPrecision(precision); setDimensionStyle(current => ({ ...current, precision })); }}><option value={0}>0</option><option value={1}>0.0</option><option value={2}>0.00</option><option value={3}>0.000</option><option value={4}>0.0000</option></select></label>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 9, marginTop: 12 }}>
          <label>Standard <select aria-label="Drafting standard" value={drafting.standard} onChange={e => { const standard = e.target.value as DraftingDocument["standard"]; const result = applyDraftingStandardPreset(drafting, standard); setDrafting(result.document); setDimensionStyle(DIMENSION_STYLES[standard]); setMessage(result.report); }}><option value="ISO">ISO / EN</option><option value="BS">BS 8888</option><option value="ANSI">ANSI</option><option value="ASME">ASME</option><option value="DIN">DIN</option><option value="GB">GB/T</option><option value="JIS">JIS</option></select></label>
          <label>Sheet set <select value={drafting.activeSheetIndex} onChange={e => selectDrawingSheet(Number(e.target.value))}>{drafting.sheets.map((sheet,index) => <option key={index} value={index}>{sheet.drawingNumber} · {sheet.title}</option>)}</select></label><button className="secondary-button" onClick={addDrawingSheet}>Add sheet</button>
          <label>Sheet <select value={drafting.sheet.size} onChange={e => updateDrawingSheet({ size: e.target.value as DraftingDocument["sheet"]["size"] })}>{["A0","A1","A2","A3","A4","ANSI_A","ANSI_B","ANSI_C","ANSI_D","ANSI_E","ARCH_A","ARCH_B","ARCH_C","ARCH_D","ARCH_E","CUSTOM"].map(x => <option key={x} value={x}>{x.replace('_',' ')}</option>)}</select></label><label>Template <select aria-label="Drawing sheet template" value={sheetTemplateId} onChange={event=>setSheetTemplateId(event.target.value as SheetTemplateId)}>{DRAWING_SHEET_TEMPLATES.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label><button className="secondary-button" onClick={applySelectedSheetTemplate}>Apply sheet template</button>
          {drafting.sheet.size === "CUSTOM" && <><label>Custom width (mm) <input type="number" min="180" max="5000" value={drafting.sheet.widthMm ?? 297} onChange={e => updateDrawingSheet({ widthMm: Number(e.target.value) })}/></label><label>Custom height (mm) <input type="number" min="120" max="5000" value={drafting.sheet.heightMm ?? 420} onChange={e => updateDrawingSheet({ heightMm: Number(e.target.value) })}/></label></>}
          {drafting.sheet.size !== "CUSTOM" && <label>Orientation <select value={drafting.sheet.orientation} onChange={e => updateDrawingSheet({ orientation: e.target.value as "landscape"|"portrait" })}><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>}
          <label>Plot scale <select value={drafting.sheet.scale} onChange={e => updateDrawingSheet({ scale: e.target.value })}>{["1:20","1:25","1:50","1:75","1:100","1:150","1:200","1:250","1:500","1:750","1:1000","1:1500","1:2000","1:2500","1:5000"].map(x => <option key={x}>{x}</option>)}</select></label><button className="secondary-button" onClick={suggestScaleForDrawing}>Suggest best-fit scale</button>
          <label>Units <select value={drafting.sheet.units} onChange={e => updateDrawingSheet({ units: e.target.value as "m"|"mm" })}><option value="m">metres</option><option value="mm">millimetres</option></select></label>
          <label>Drawing number <input value={drafting.sheet.drawingNumber} onChange={e => updateDrawingSheet({ drawingNumber: e.target.value })}/></label>
          <label>Drawing title <input value={drafting.sheet.title} onChange={e => updateDrawingSheet({ title: e.target.value })}/></label>
          <label>Revision <input value={drafting.sheet.revision} onChange={e => updateDrawingSheet({ revision: e.target.value })}/></label>
          <label>Status <select value={drafting.sheet.status} onChange={e => updateDrawingSheet({ status: e.target.value as DraftingDocument["sheet"]["status"] })}>{["PRELIMINARY","FOR REVIEW","FOR APPROVAL","FOR CONSTRUCTION","AS BUILT"].map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Designer <input value={drafting.sheet.designer} onChange={e => updateDrawingSheet({ designer: e.target.value })}/></label>
          <label>Checker <input value={drafting.sheet.checker} onChange={e => updateDrawingSheet({ checker: e.target.value })}/></label>
          <label>Approver <input value={drafting.sheet.approver} onChange={e => updateDrawingSheet({ approver: e.target.value })}/></label>
          <label>Company <input value={drafting.sheet.company} onChange={e => updateDrawingSheet({ company: e.target.value })}/></label>
          <label>Issue date <input type="date" value={drafting.sheet.date} onChange={e => updateDrawingSheet({ date: e.target.value })}/></label>
          <label>General notes<textarea value={drafting.sheet.generalNotes || ''} onChange={e => updateDrawingSheet({ generalNotes: e.target.value })} rows={2}/></label>
          <label>Key plan / location note<input value={drafting.sheet.keyPlanText || ''} onChange={e => updateDrawingSheet({ keyPlanText: e.target.value })} placeholder="e.g. Voi town distribution zone"/></label>
          <label><input type="checkbox" checked={drafting.sheet.showNorthArrow !== false} onChange={e => updateDrawingSheet({ showNorthArrow: e.target.checked })}/> Show north arrow</label>
          <label><input type="checkbox" checked={drafting.sheet.showScaleBar !== false} onChange={e => updateDrawingSheet({ showScaleBar: e.target.checked })}/> Show scale bar</label>
        </div>
        <details style={{marginTop:10}}>
          <summary>Drawing index · {drafting.sheets.length} sheet(s)</summary>
          <input aria-label="Search drawing index" placeholder="Search drawing number or title" value={sheetSearch} onChange={event=>setSheetSearch(event.target.value)} style={{margin:'8px 0',width:'min(100%,360px)'}}/>
          <table style={{width:'100%',borderCollapse:'collapse',fontSize:12}}>
            <thead><tr><th align="left">Drawing no.</th><th align="left">Title</th><th align="left">Scale</th><th align="left">Revision</th><th align="left">Status</th></tr></thead>
            <tbody>{drafting.sheets.map((sheet,index)=>({sheet,index})).filter(({sheet})=>(sheet.drawingNumber+' '+sheet.title).toLowerCase().includes(sheetSearch.trim().toLowerCase())).map(({sheet,index})=><tr key={sheet.drawingNumber} aria-current={index===drafting.activeSheetIndex?'true':undefined}>
              <td><button className="secondary-button" onClick={()=>selectDrawingSheet(index)}>{sheet.drawingNumber}</button></td><td>{sheet.title}</td><td>{sheet.scale}</td><td>{sheet.revision}</td><td>{sheet.status}</td>
            </tr>)}</tbody>
          </table>
        </details>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <button className="secondary-button" onClick={validateDrafting}>Validate drafting</button>
          <button className="secondary-button" onClick={() => exportSheetSvg()}>Export sheet SVG</button>
          <button className="secondary-button" onClick={() => exportSheetSvg(true)}>Print / Save as PDF</button>
          <button className="secondary-button" onClick={printAllDrawingSheets} disabled={drafting.sheets.length < 2}>Print complete sheet set</button>
          <span className="muted" style={{ fontSize: 12 }}>{sheetDimensionsMm(drafting.sheet).widthMm} × {sheetDimensionsMm(drafting.sheet).heightMm} mm · {drafting.annotations.length} annotations</span>
        </div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
          <label>Layer template <select value={layerTemplate} onChange={e => setLayerTemplate(e.target.value as LayerStandard)}><option value="WATER_UTILITY">Water utility</option><option value="CIVIL_SITE">Civil / site</option><option value="MECHANICAL">Mechanical</option></select></label><button className="secondary-button" onClick={applyLayerTemplate}>Apply / synchronize standards</button>
          <input placeholder="New layer name" aria-label="New layer name" value={newLayerName} onChange={e => setNewLayerName(e.target.value)} style={{ width: 150 }}/><button className="secondary-button" onClick={addDraftLayer}>Add layer</button>
          <input placeholder="Filter layers" aria-label="Filter layers" value={layerFilter} onChange={e => setLayerFilter(e.target.value)} style={{ width: 130 }}/>
          <button className="secondary-button" onClick={() => setAllLayerVisibility(true)}>Show all</button><button className="secondary-button" onClick={() => setAllLayerVisibility(false)}>Hide all</button><button className="secondary-button" onClick={isolateCurrentLayer}>Isolate current</button>
          {drafting.layers.filter(item => item.name.toLowerCase().includes(layerFilter.trim().toLowerCase())).map(item => <span key={item.name} data-layer-name={item.name} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid #ccd5d2", padding: 4, borderRadius: 5, fontSize: 11, flexWrap: "wrap" }}>
            <input type="color" aria-label={item.name + ' color'} value={item.color} onChange={e => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, color: e.target.value } : l) }))} style={{ width: 22, height: 20, padding: 0 }}/>
            <button aria-label={'Toggle visibility ' + item.name} onClick={() => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, visible: !l.visible } : l) }))}>{item.visible ? "●" : "○"} {item.name}</button>
            <label><input aria-label={'Lock ' + item.name} type="checkbox" checked={item.locked} onChange={e => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, locked: e.target.checked } : l) }))}/>Lock</label>
            <label><input aria-label={'Plot ' + item.name} type="checkbox" checked={item.plot} onChange={e => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, plot: e.target.checked } : l) }))}/>Plot</label>
            <select aria-label={'Linetype ' + item.name} value={item.lineType} onChange={e => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, lineType: e.target.value as typeof item.lineType } : l) }))}><option>CONTINUOUS</option><option>DASHED</option><option>CENTER</option><option>HIDDEN</option><option>PHANTOM</option></select>
            <input aria-label={'Lineweight ' + item.name} type="number" min="0" max="2.11" step="0.05" value={item.lineWeightMm} onChange={e => setDrafting(v => ({ ...v, layers: v.layers.map(l => l.name === item.name ? { ...l, lineWeightMm: Number(e.target.value) } : l) }))} style={{ width: 48 }}/>
            <button aria-label={'Rename ' + item.name} disabled={item.name === '0'} onClick={() => { setLayerRenameTarget(item.name); setLayerRenameValue(item.name); }}>Rename</button>
            <button aria-label={'Delete ' + item.name} disabled={item.name === '0'} onClick={() => deleteDraftLayer(item.name)}>Delete</button>
            {layerRenameTarget === item.name && <span style={{display:'inline-flex',gap:4}}><input aria-label="Rename layer to" value={layerRenameValue} onChange={e=>setLayerRenameValue(e.target.value)}/><button onClick={()=>renameDraftLayer(item.name,layerRenameValue)}>Apply</button><button onClick={()=>setLayerRenameTarget('')}>Cancel</button></span>}
          </span>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8, marginTop: 10 }}>
          <label>Dimension text height (mm)<input type="number" min="0.5" step="0.1" value={dimensionStyle.textHeightMm} onChange={e => setDimensionStyle(v => ({ ...v, textHeightMm: Number(e.target.value) }))}/></label>
          <label>Arrow size (mm)<input type="number" min="0.5" step="0.1" value={dimensionStyle.arrowSizeMm} onChange={e => setDimensionStyle(v => ({ ...v, arrowSizeMm: Number(e.target.value) }))}/></label>
          <label>Extension offset (mm)<input type="number" min="0" step="0.1" value={dimensionStyle.extensionOffsetMm} onChange={e => setDimensionStyle(v => ({ ...v, extensionOffsetMm: Number(e.target.value) }))}/></label>
          <label>Extension beyond (mm)<input type="number" min="0.1" step="0.1" value={dimensionStyle.extensionBeyondMm} onChange={e => setDimensionStyle(v => ({ ...v, extensionBeyondMm: Number(e.target.value) }))}/></label>
          <label>Dimension unit<select value={dimensionStyle.unit} onChange={e => setDimensionStyle(v => ({ ...v, unit: e.target.value as "m"|"mm" }))}><option value="m">metres</option><option value="mm">millimetres</option></select></label>
          <label>Zero suppression<select value={dimensionStyle.zeroSuppress} onChange={e => setDimensionStyle(v => ({ ...v, zeroSuppress: e.target.value as DimensionStyle["zeroSuppress"] }))}><option value="none">None</option><option value="leading">Leading</option><option value="trailing">Trailing</option><option value="both">Both</option></select></label>
          <label>Tolerance mode<select value={dimensionStyle.tolerance.mode} onChange={e => setDimensionStyle(v => ({ ...v, tolerance: { ...v.tolerance, mode: e.target.value as DimensionStyle["tolerance"]["mode"] } }))}><option value="none">None</option><option value="symmetric">Symmetric</option><option value="deviation">Deviation</option></select></label>
          <label>Upper / symmetric tolerance<input type="number" min="0" step="any" value={dimensionStyle.tolerance.upper} onChange={e => setDimensionStyle(v => ({ ...v, tolerance: { ...v.tolerance, upper: Number(e.target.value), lower: v.tolerance.mode === "symmetric" ? Number(e.target.value) : v.tolerance.lower } }))}/></label>
          <label>Lower tolerance<input type="number" min="0" step="any" value={dimensionStyle.tolerance.lower} onChange={e => setDimensionStyle(v => ({ ...v, tolerance: { ...v.tolerance, lower: Number(e.target.value) } }))}/></label>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8, marginTop: 12 }}>
          <label>New revision<input value={revisionDraft.revision} onChange={e => setRevisionDraft(v => ({ ...v, revision: e.target.value }))} placeholder="P02 / C01"/></label>
          <label>Revision date<input type="date" value={revisionDraft.date} onChange={e => setRevisionDraft(v => ({ ...v, date: e.target.value }))}/></label>
          <label>Change description<input value={revisionDraft.description} onChange={e => setRevisionDraft(v => ({ ...v, description: e.target.value }))} placeholder="Describe drawing changes"/></label>
          <label>Drawn by<input value={revisionDraft.drawnBy} onChange={e => setRevisionDraft(v => ({ ...v, drawnBy: e.target.value }))}/></label>
          <label>Checked by<input value={revisionDraft.checkedBy} onChange={e => setRevisionDraft(v => ({ ...v, checkedBy: e.target.value }))}/></label>
          <label>Approved by<input value={revisionDraft.approvedBy} onChange={e => setRevisionDraft(v => ({ ...v, approvedBy: e.target.value }))}/></label>
          <button className="secondary-button" onClick={addRevisionEntry}>Add revision record</button>
        </div>
        {drafting.revisionHistory?.length > 0 && <div style={{ overflowX: "auto", marginTop: 8 }}><strong>Revision history</strong><table style={{ width: "100%", fontSize: 11 }}><thead><tr>{["Rev","Date","Description","Drawn","Checked","Approved","Status"].map(x => <th key={x}>{x}</th>)}</tr></thead><tbody>{drafting.revisionHistory.map((r,i) => <tr key={r.revision+i}><td>{r.revision}</td><td>{r.date}</td><td>{r.description}</td><td>{r.drawnBy}</td><td>{r.checkedBy}</td><td>{r.approvedBy}</td><td>{r.status}</td></tr>)}</tbody></table></div>}
        {drafting.annotations.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>{drafting.annotations.map(item => <button key={item.id} className="secondary-button" onClick={() => removeAnnotation(item.id)}>Delete {item.kind} · {item.id.slice(0,6)}</button>)}</div>}
        <div style={{display:'flex',flexWrap:'wrap',gap:7,alignItems:'center',borderTop:'1px solid #d8e1df',paddingTop:9,marginTop:9}}>
          <strong style={{fontSize:12}}>Layer visibility</strong>
          {layerNames.map(name=>{const visible=drafting.layers.find(item=>item.name===name)?.visible!==false;return <button key={name} className={visible?'primary-button':'secondary-button'} onClick={()=>setDrafting(current=>({...current,layers:current.layers.map(item=>item.name===name?{...item,visible:!visible}:item)}))} style={{padding:'6px 9px',fontSize:11}}>{visible?'Hide':'Show'} {name}</button>;})}
        </div>
      </div>
        </div>}
        {(ribbonTab==='Piping'||ribbonTab==='Water Network') && <div className="aquacad-ribbon-extra" data-cad-ribbon-panel="water-network">
      <div className="panel" style={{ padding: 14 }}>
        <span className="eyebrow muted">WATER ENGINEERING OBJECTS</span>
        <h3 style={{ margin: '5px 0' }}>Network component library</h3>
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>Choose Place, then click in the drawing. Pipes need two snapped clicks; fittings and equipment need one. A verified CAD scale is required so plan coordinates are stored in metres. Confirm elevations against the project survey datum.</p>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {(['pipe','bend','tee','reducer','valve','pump','tank','chamber','hydrant','meter','air-valve','washout','reservoir','source','junction'] as WaterComponentKind[]).map(kind => <button key={kind} className={activeWaterTool===kind?'primary-button':'secondary-button'} onClick={() => addWaterComponent(kind)}>Place {kind}</button>)}
          {activeWaterTool === 'pipe' && waterDraft.length >= 2 && <button className="primary-button" onClick={() => commitWaterPlacement('pipe', waterDraft)}>Finish pipe route ({waterDraft.length} points)</button>}
          {activeWaterTool && <button className="secondary-button" onClick={()=>{setActiveWaterTool(null);setWaterDraft([]);setMessage('Water component placement cancelled.');}}>Cancel placement</button>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, 1fr) minmax(180px, 2fr)', gap: 10, marginTop: 12 }}>
          <label style={{ fontSize: 12 }}>Component register
            <select value={selectedWaterId} onChange={event => setSelectedWaterId(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 4 }}>
              <option value="">Select component</option>
              {waterCad.components.map(item => <option key={item.id} value={item.id}>{item.id} · {item.kind}</option>)}
            </select>
            <span className="muted">{waterCad.components.length} water objects in this project</span>
          </label>
          {selectedWaterComponent ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(125px,1fr))', gap: 8 }}>
            <label style={{ fontSize: 12 }}>Tag<input value={selectedWaterComponent.properties.tag} onChange={e => updateWaterProperties({ tag: e.target.value })} style={{ display: 'block', width: '100%' }} /></label>
            <label style={{ fontSize: 12 }}>Nominal diameter (mm)<input type="number" min="1" value={selectedWaterComponent.properties.nominalDiameterMm ?? ''} onChange={e => updateWaterProperties({ nominalDiameterMm: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            {selectedWaterComponent.kind === 'pipe' ? <>
              <label style={{ fontSize: 12 }}>Internal bore (mm)<input type="number" min="1" value={selectedWaterComponent.properties.internalDiameterMm ?? ''} onChange={e => updateWaterProperties({ internalDiameterMm: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Verified outside diameter / OD (mm)<input type="number" min="1" value={selectedWaterComponent.properties.externalDiameterMm ?? ''} onChange={e => updateWaterProperties({ externalDiameterMm: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Material<select value={selectedWaterComponent.properties.material || 'HDPE'} onChange={e => updateWaterProperties({ material: e.target.value as WaterCadComponent['properties']['material'] })} style={{ display: 'block', width: '100%' }}><option>HDPE</option><option>DI</option><option>uPVC</option><option>steel</option><option>concrete</option><option>GRP</option><option>other</option></select></label>
              <label style={{ fontSize: 12 }}>Inlet invert (m)<input type="number" step="any" value={selectedWaterComponent.properties.invertInletM ?? ''} onChange={e => updateWaterProperties({ invertInletM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Outlet invert (m)<input type="number" step="any" value={selectedWaterComponent.properties.invertOutletM ?? ''} onChange={e => updateWaterProperties({ invertOutletM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Flow (m³/h)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.flowM3h ?? ''} onChange={e => updateWaterProperties({ flowM3h: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Hazen-Williams C<input type="number" min="1" step="any" value={selectedWaterComponent.properties.roughness ?? 140} onChange={e => updateWaterProperties({ roughness: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Minor-loss coefficient K<input type="number" min="0" step="any" value={selectedWaterComponent.properties.minorLossCoefficient ?? 0} onChange={e => updateWaterProperties({ minorLossCoefficient: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Pressure class<input value={selectedWaterComponent.properties.pressureClass || ''} onChange={e => updateWaterProperties({ pressureClass: e.target.value })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>P&amp;ID service<input value={selectedWaterComponent.properties.service || ''} onChange={e => updateWaterProperties({ service: e.target.value })} placeholder="e.g. RAW-WATER / POTABLE" style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>P&amp;ID line class<input value={selectedWaterComponent.properties.lineClass || ''} onChange={e => updateWaterProperties({ lineClass: e.target.value })} placeholder="e.g. project-defined line class" style={{ display: 'block', width: '100%' }} /></label>
              <div style={{gridColumn:'1/-1',border:'1px solid #cbd5e1',borderRadius:8,padding:10,display:'grid',gap:7}}>
                <strong style={{fontSize:12}}>Project pipe catalogue</strong>
                <p className="muted" style={{fontSize:11,margin:0}}>Save manufacturer-specific dimensions and hydraulic data with a source reference. Entries are unverified until checked against the actual supplier datasheet or applicable standard.</p>
                <label style={{fontSize:11}}>Catalogue description<input value={catalogueEntryName} onChange={e=>setCatalogueEntryName(e.target.value)} placeholder="e.g. HDPE 110 SDR11 PN16" style={{display:'block',width:'100%'}}/></label>
                <label style={{fontSize:11}}>Manufacturer / supplier<input value={catalogueManufacturer} onChange={e=>setCatalogueManufacturer(e.target.value)} placeholder="Manufacturer name" style={{display:'block',width:'100%'}}/></label>
                <label style={{fontSize:11}}>Datasheet / standard reference<input value={catalogueSourceReference} onChange={e=>setCatalogueSourceReference(e.target.value)} placeholder="Document title, revision or standard clause" style={{display:'block',width:'100%'}}/></label>
                <label style={{fontSize:11,display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={catalogueVerified} onChange={e=>setCatalogueVerified(e.target.checked)}/> I have checked these dimensions and ratings against the cited source</label>
                <button className="secondary-button" onClick={()=>{try{const entry=catalogueEntryFromPipe(selectedWaterComponent,'PIPE-'+makeId(),catalogueEntryName,catalogueSourceReference,catalogueManufacturer);entry.verified=catalogueVerified;setWaterCad(current=>savePipeCatalogueEntry(current,entry));setSelectedCatalogueEntryId(entry.id);setMessage(entry.verified?'Pipe specification saved and marked source-checked by the engineer. Confirm its suitability against the project design basis before issue.':'Pipe specification saved as unverified. Confirm all dimensions and pressure data against the referenced source before design issue.');}catch(error){setMessage(error instanceof Error?error.message:'Catalogue entry could not be saved.');}}} disabled={!catalogueEntryName.trim()||!catalogueSourceReference.trim()}>Save current pipe specification</button>
                <label style={{fontSize:11}}>Apply saved specification<select value={selectedCatalogueEntryId} onChange={e=>setSelectedCatalogueEntryId(e.target.value)} style={{display:'block',width:'100%'}}><option value="">Select catalogue entry</option>{(waterCad.pipeCatalogue||[]).map(entry=><option key={entry.id} value={entry.id}>{entry.name} · {entry.material} DN{entry.nominalDiameterMm} · {entry.verified?'verified':'unverified'}</option>)}</select></label>
                <button className="primary-button" disabled={!selectedCatalogueEntryId} onClick={()=>{try{setWaterCad(current=>applyPipeCatalogueEntry(current,selectedWaterId,selectedCatalogueEntryId));setMessage('Pipe catalogue properties applied. Re-run hydraulic analysis and validation; applying a specification does not certify suitability.');}catch(error){setMessage(error instanceof Error?error.message:'Catalogue application failed.');}}}>Apply catalogue specification</button>
                <button className="secondary-button" disabled={!selectedCatalogueEntryId} onClick={()=>{setWaterCad(current=>({...current,pipeCatalogue:(current.pipeCatalogue||[]).filter(entry=>entry.id!==selectedCatalogueEntryId)}));setSelectedCatalogueEntryId('');setMessage('Pipe catalogue entry deleted from this project.');}}>Delete selected catalogue entry</button>
                <small className="muted">{(waterCad.pipeCatalogue||[]).length} saved pipe specification(s) in this project</small>
              </div>
            </> : null}
            <div style={{ display: 'grid', gap: 7, gridColumn: '1 / -1' }}>
              <strong style={{ fontSize: 12 }}>Survey / route geometry vertices · metres</strong>
              {selectedWaterComponent.geometry.map((point, index) => <div key={index} style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(90px,1fr)) auto', gap: 6, alignItems: 'end' }}>
                <label style={{ fontSize: 11 }}>V{index + 1} X<input type="number" step="any" value={point.x} onChange={e => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.map((vertex, vertexIndex) => vertexIndex === index ? { ...vertex, x: Number(e.target.value) } : vertex) } : item) }))} style={{ display: 'block', width: '100%' }} /></label>
                <label style={{ fontSize: 11 }}>Y<input type="number" step="any" value={point.y} onChange={e => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.map((vertex, vertexIndex) => vertexIndex === index ? { ...vertex, y: Number(e.target.value) } : vertex) } : item) }))} style={{ display: 'block', width: '100%' }} /></label>
                <label style={{ fontSize: 11 }}>Pipe Z (m)<input type="number" step="any" value={point.z ?? ''} onChange={e => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.map((vertex, vertexIndex) => vertexIndex === index ? { ...vertex, z: e.target.value === '' ? undefined : Number(e.target.value) } : vertex) } : item) }))} style={{ display: 'block', width: '100%' }} /></label>
                <label style={{ fontSize: 11 }}>Ground RL<input type="number" step="any" value={point.groundLevelM ?? ''} onChange={e => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.map((vertex, vertexIndex) => vertexIndex === index ? { ...vertex, groundLevelM: e.target.value === '' ? undefined : Number(e.target.value) } : vertex) } : item) }))} style={{ display: 'block', width: '100%' }} /></label>
                <label style={{ fontSize: 11 }}>Invert RL<input type="number" step="any" value={point.invertLevelM ?? ''} onChange={e => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.map((vertex, vertexIndex) => vertexIndex === index ? { ...vertex, invertLevelM: e.target.value === '' ? undefined : Number(e.target.value) } : vertex) } : item) }))} style={{ display: 'block', width: '100%' }} /></label>
                {selectedWaterComponent.kind === 'pipe' && selectedWaterComponent.geometry.length > 2 && index > 0 && index < selectedWaterComponent.geometry.length - 1 ? <button className="secondary-button" onClick={() => setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, geometry: item.geometry.filter((_, vertexIndex) => vertexIndex !== index) } : item) }))}>Remove</button> : <span />}
              </div>)}
              {selectedWaterComponent.kind === 'pipe' ? <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                <span>Plan length: <strong>{componentPlanLength(selectedWaterComponent).toFixed(3)} m</strong></span>
                <span>3D length: <strong>{component3dLength(selectedWaterComponent).toFixed(3)} m</strong></span>
              </div> : null}
            </div>
            {selectedWaterComponent.kind === 'pipe' ? <>
              <label style={{ fontSize: 12 }}>From network node<select value={selectedWaterComponent.fromNodeId || ''} onChange={e => { const to = selectedWaterComponent.toNodeId || ''; if (e.target.value && to) { try { setWaterCad(current => connectPipeEndpoints(current, selectedWaterId, e.target.value, to)); } catch(error) { setMessage(error instanceof Error ? error.message : 'Connection failed.'); } } else setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, fromNodeId: e.target.value || undefined } : item) })); }} style={{ display: 'block', width: '100%' }}><option value="">Unconnected</option>{waterCad.components.filter(item => ['junction','source','tank','reservoir'].includes(item.kind) && item.id !== selectedWaterId).map(item => <option key={item.id} value={item.id}>{item.id} · {item.kind}</option>)}</select></label>
              <label style={{ fontSize: 12 }}>To network node<select value={selectedWaterComponent.toNodeId || ''} onChange={e => { const from = selectedWaterComponent.fromNodeId || ''; if (from && e.target.value) { try { setWaterCad(current => connectPipeEndpoints(current, selectedWaterId, from, e.target.value)); } catch(error) { setMessage(error instanceof Error ? error.message : 'Connection failed.'); } } else setWaterCad(current => ({ ...current, components: current.components.map(item => item.id === selectedWaterId ? { ...item, toNodeId: e.target.value || undefined } : item) })); }} style={{ display: 'block', width: '100%' }}><option value="">Unconnected</option>{waterCad.components.filter(item => ['junction','source','tank','reservoir'].includes(item.kind) && item.id !== selectedWaterId).map(item => <option key={item.id} value={item.id}>{item.id} · {item.kind}</option>)}</select></label>
            </> : null}
            {selectedWaterComponent.kind === 'pipe' ? <>
              <label style={{ fontSize: 12 }}>Ground level at start (m RL)<input type="number" step="any" value={selectedWaterComponent.properties.groundStartM ?? ''} onChange={e => updateWaterProperties({ groundStartM: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Ground level at end (m RL)<input type="number" step="any" value={selectedWaterComponent.properties.groundEndM ?? ''} onChange={e => updateWaterProperties({ groundEndM: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Invert at inlet (m RL)<input type="number" step="any" value={selectedWaterComponent.properties.invertInletM ?? ''} onChange={e => updateWaterProperties({ invertInletM: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Invert at outlet (m RL)<input type="number" step="any" value={selectedWaterComponent.properties.invertOutletM ?? ''} onChange={e => updateWaterProperties({ invertOutletM: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>External diameter (mm)<input type="number" min="1" step="any" value={selectedWaterComponent.properties.externalDiameterMm ?? selectedWaterComponent.properties.nominalDiameterMm ?? ''} onChange={e => updateWaterProperties({ externalDiameterMm: e.target.value === '' ? undefined : Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            {['bend','tee','reducer'].includes(selectedWaterComponent.kind) ? <label style={{ fontSize: 12 }}>Fitting orientation (degrees from +X)<input type="number" step="any" value={selectedWaterComponent.properties.rotationDeg ?? 0} onChange={e => updateWaterProperties({ rotationDeg: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label> : null}
            {selectedWaterComponent.kind === 'bend' ? <>
              <label style={{ fontSize: 12 }}>Bend angle (degrees)<input type="number" min="0.1" max="179.9" step="any" value={selectedWaterComponent.properties.bendAngleDeg ?? 90} onChange={e => updateWaterProperties({ bendAngleDeg: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Bend radius (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.bendRadiusM ?? 0.5} onChange={e => updateWaterProperties({ bendRadiusM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            {selectedWaterComponent.kind === 'tee' ? <label style={{ fontSize: 12 }}>Branch diameter (mm)<input type="number" min="1" value={selectedWaterComponent.properties.branchDiameterMm ?? ''} onChange={e => updateWaterProperties({ branchDiameterMm: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label> : null}
            {selectedWaterComponent.kind === 'reducer' ? <label style={{ fontSize: 12 }}>Outlet diameter (mm)<input type="number" min="1" value={selectedWaterComponent.properties.outletDiameterMm ?? ''} onChange={e => updateWaterProperties({ outletDiameterMm: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label> : null}
            {selectedWaterComponent.kind === 'valve' ? <>
              <label style={{ fontSize: 12 }}>Valve type<select value={selectedWaterComponent.properties.valveType || 'gate'} onChange={e => updateWaterProperties({ valveType: e.target.value as WaterCadComponent['properties']['valveType'] })} style={{ display: 'block', width: '100%' }}><option value="gate">Gate</option><option value="butterfly">Butterfly</option><option value="check">Check / non-return</option><option value="PRV">Pressure reducing (PRV)</option><option value="PSV">Pressure sustaining (PSV)</option><option value="air-release">Air release</option><option value="washout">Washout</option><option value="control">Control valve</option></select></label>
              <label style={{ fontSize: 12 }}>Valve setting<input type="number" step="any" value={selectedWaterComponent.properties.valveSetting ?? 100} onChange={e => updateWaterProperties({ valveSetting: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            {selectedWaterComponent.kind === 'pump' ? <>
              <label style={{ fontSize: 12 }}>Duty flow (m³/h)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.pumpDutyFlowM3h ?? ''} onChange={e => updateWaterProperties({ pumpDutyFlowM3h: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Duty head (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.pumpDutyHeadM ?? ''} onChange={e => updateWaterProperties({ pumpDutyHeadM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Efficiency (%)<input type="number" min="1" max="100" step="any" value={selectedWaterComponent.properties.pumpEfficiencyPct ?? 75} onChange={e => updateWaterProperties({ pumpEfficiencyPct: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            {['tank','reservoir'].includes(selectedWaterComponent.kind) ? <>
              <label style={{ fontSize: 12 }}>Capacity (m³)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.tankCapacityM3 ?? ''} onChange={e => updateWaterProperties({ tankCapacityM3: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Operating level (m)<input type="number" step="any" value={selectedWaterComponent.properties.tankOperatingLevelM ?? ''} onChange={e => updateWaterProperties({ tankOperatingLevelM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Tank diameter (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.tankDiameterM ?? ''} onChange={e => updateWaterProperties({ tankDiameterM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            {selectedWaterComponent.kind === 'chamber' ? <>
              <label style={{ fontSize: 12 }}>Length (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.chamberLengthM ?? ''} onChange={e => updateWaterProperties({ chamberLengthM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Width (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.chamberWidthM ?? ''} onChange={e => updateWaterProperties({ chamberWidthM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
              <label style={{ fontSize: 12 }}>Depth (m)<input type="number" min="0" step="any" value={selectedWaterComponent.properties.chamberDepthM ?? ''} onChange={e => updateWaterProperties({ chamberDepthM: Number(e.target.value) })} style={{ display: 'block', width: '100%' }} /></label>
            </> : null}
            <div style={{gridColumn:'1/-1',border:'1px solid #cbd5e1',borderRadius:8,padding:10,display:'grid',gap:7}}>
              <strong style={{fontSize:12}}>Fittings, valves, pumps, tanks & instrument catalogue</strong>
              <p className="muted" style={{fontSize:11,margin:0}}>Save reusable component specifications and custom connection ports with a source reference. Instance tags and descriptions remain unique when a specification is applied.</p>
              <label style={{fontSize:11}}>Catalogue description<input value={componentCatalogueName} onChange={e=>setComponentCatalogueName(e.target.value)} placeholder={'e.g. '+selectedWaterComponent.kind+' manufacturer model'} style={{display:'block',width:'100%'}}/></label>
              <label style={{fontSize:11}}>Manufacturer / supplier<input value={componentCatalogueManufacturer} onChange={e=>setComponentCatalogueManufacturer(e.target.value)} placeholder="Manufacturer name" style={{display:'block',width:'100%'}}/></label>
              <label style={{fontSize:11}}>Datasheet / standard reference<input value={componentCatalogueSource} onChange={e=>setComponentCatalogueSource(e.target.value)} placeholder="Document title, revision or standard clause" style={{display:'block',width:'100%'}}/></label>
              <label style={{fontSize:11,display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={componentCatalogueVerified} onChange={e=>setComponentCatalogueVerified(e.target.checked)}/> I have checked this component against the cited source</label>
              <button className="secondary-button" disabled={!componentCatalogueName.trim()||!componentCatalogueSource.trim()} onClick={()=>{try{const entry=componentCatalogueEntryFromComponent(selectedWaterComponent,'COMP-'+makeId(),componentCatalogueName,componentCatalogueSource,componentCatalogueManufacturer);entry.verified=componentCatalogueVerified;setWaterCad(current=>saveWaterComponentCatalogueEntry(current,entry));setSelectedComponentCatalogueId(entry.id);setMessage(selectedWaterComponent.kind+' specification saved to this project catalogue. '+(entry.verified?'Marked as source-checked by the engineer.':'Saved as unverified; check the cited manufacturer data before design issue.'));}catch(error){setMessage(error instanceof Error?error.message:'Component catalogue save failed.');}}}>Save component specification</button>
              <label style={{fontSize:11}}>Apply saved specification<select value={selectedComponentCatalogueId} onChange={e=>setSelectedComponentCatalogueId(e.target.value)} style={{display:'block',width:'100%'}}><option value="">Select component specification</option>{(waterCad.componentCatalogue||[]).filter(entry=>entry.kind===selectedWaterComponent.kind).map(entry=><option key={entry.id} value={entry.id}>{entry.name} · {entry.manufacturer||'No manufacturer'} · {entry.verified?'source checked':'unverified'}</option>)}</select></label>
              <button className="primary-button" disabled={!selectedComponentCatalogueId} onClick={()=>{try{setWaterCad(current=>applyWaterComponentCatalogueEntry(current,selectedWaterId,selectedComponentCatalogueId));setMessage('Component catalogue specification applied. Confirm its dimensions, ports and ratings against the project design basis.');}catch(error){setMessage(error instanceof Error?error.message:'Component specification could not be applied.');}}}>Apply component specification</button>
              <button className="secondary-button" disabled={!selectedComponentCatalogueId} onClick={()=>{setWaterCad(current=>({...current,componentCatalogue:(current.componentCatalogue||[]).filter(entry=>entry.id!==selectedComponentCatalogueId)}));setSelectedComponentCatalogueId('');setMessage('Component catalogue entry deleted from this project.');}}>Delete component specification</button>
              <small className="muted">{(waterCad.componentCatalogue||[]).length} component specification(s) saved across this project</small>
            </div>
            <label style={{ fontSize: 12 }}>Notes<input value={selectedWaterComponent.properties.notes || ''} onChange={e => updateWaterProperties({ notes: e.target.value })} style={{ display: 'block', width: '100%' }} /></label>
            <button className="secondary-button" onClick={() => { setWaterCad(current => ({ ...current, components: current.components.filter(item => item.id !== selectedWaterId) })); setSelectedWaterId(''); }}>Delete component</button>
          </div> : <p className="muted" style={{ fontSize: 12 }}>Select an object to edit its engineering schedule. Additional object-specific properties will be added in the next implementation pass.</p>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <button className="secondary-button" onClick={validateWaterTopology} disabled={!waterCad.components.length}>Validate network</button>
          <button className="primary-button" onClick={downloadEpanetInput} disabled={!waterCad.components.length}>Export EPANET INP</button>
          <button className="secondary-button" onClick={downloadWaterBoq} disabled={!waterCad.components.length}>Export preliminary BOQ CSV</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginTop: 12 }}>
          <label style={{ fontSize: 12 }}>Connect port A
            <select value={portA} onChange={e => setPortA(e.target.value)} style={{ display: 'block', width: '100%' }}>
              <option value="">Select port</option>
              {waterCad.components.flatMap(item => getWaterPorts(item)).map(port => <option key={port.id} value={port.id}>{port.id} · {port.role} · DN{port.diameterMm ?? '—'}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>Connect port B
            <select value={portB} onChange={e => setPortB(e.target.value)} style={{ display: 'block', width: '100%' }}>
              <option value="">Select port</option>
              {waterCad.components.flatMap(item => getWaterPorts(item)).map(port => <option key={port.id} value={port.id}>{port.id} · {port.role}</option>)}
            </select>
          </label>
          <button className="secondary-button" style={{ alignSelf: 'end' }} disabled={!portA || !portB} onClick={() => { try { setWaterCad(current => connectWaterPorts(current, portA, portB, 0.05)); setPortA(''); setPortB(''); setMessage('Network ports connected within 0.05 m tolerance.'); } catch(error) { setMessage(error instanceof Error ? error.message : 'Port connection failed.'); } }}>Connect ports</button>
        </div>
        <p className="muted" style={{ fontSize: 11, margin: '5px 0' }}>Direct port connection tolerance: 50 mm. Port coordinates are not moved automatically. Existing connections remain in the project document.</p>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:10}}>
          <button className="secondary-button" disabled={!waterCad.components.some(component=>component.kind==='pipe')} onClick={()=>{try{const csv=exportWaterProfilesCsv(waterCad,terrainGrid||undefined,terrainProfileSpacingM);downloadWaterFile('rayanaqua-pipeline-profiles.csv',csv,'text/csv');setMessage('Longitudinal profiles exported for all pipes. Blank levels indicate missing survey/terrain data; review datum and CRS before issue.');}catch(error){setMessage(error instanceof Error?error.message:'Profile export failed.');}}}>Export all pipe profiles CSV</button>
          <button className="secondary-button" disabled={!waterCad.components.length} onClick={()=>{try{const svg=exportWaterIsometricSvg(waterCad,projectId+' · Water network isometric');downloadWaterFile('rayanaqua-water-isometric.svg',svg,'image/svg+xml');setMessage('Water network isometric exported. Components without surveyed Z are flagged and shown schematically.');}catch(error){setMessage(error instanceof Error?error.message:'Isometric export failed.');}}}>Export water isometric SVG</button>
        </div>
        {selectedWaterComponent?.kind === 'pipe' && <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <strong style={{ fontSize: 13 }}>Longitudinal profile · {selectedWaterComponent.id}</strong>
          <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse', marginTop: 6 }}>
            <thead><tr>{['Chainage (m)','Ground RL (m)','Invert RL (m)','Crown RL (m)','Cover (m)'].map(label => <th key={label} style={{ textAlign: 'right', padding: 5 }}>{label}</th>)}</tr></thead>
            <tbody>{(terrainGrid && waterCad.horizontalCrs===terrainGrid.crs && waterCad.horizontalUnits==='m' ? buildTerrainAwarePipeProfile(selectedWaterComponent,terrainGrid,terrainProfileSpacingM) : buildPipeLongitudinalProfile(selectedWaterComponent)).map((point, index) => <tr key={index}>{[point.chainageM, point.groundLevelM, point.invertLevelM, point.crownLevelM, point.coverDepthM].map((value, i) => <td key={i} style={{ textAlign: 'right', padding: 5 }}>{value === null ? '—' : value.toFixed(3)}</td>)}</tr>)}</tbody>
          </table>
          <p className="muted" style={{ fontSize: 11 }}>{terrainGrid && waterCad.horizontalCrs===terrainGrid.crs && waterCad.horizontalUnits==='m' ? 'Ground RL is sampled from the aligned terrain grid at the selected spacing. Invert levels are interpolated between the specified pipe endpoint inverts.' : 'Without a CRS-aligned terrain grid, ground and invert values use only entered endpoint levels; unsurveyed intermediate ground is not inferred.'}</p>
        </div>}
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <strong style={{ fontSize: 13 }}>Preliminary material and fitting schedule</strong>
          <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse', marginTop: 6 }}>
            <thead><tr><th style={{ textAlign: 'left', padding: 5 }}>Description</th><th style={{ textAlign: 'right', padding: 5 }}>Unit</th><th style={{ textAlign: 'right', padding: 5 }}>Quantity</th></tr></thead>
            <tbody>{buildPreliminaryBoq(waterCad).map((row, index) => <tr key={row.code + index}><td style={{ padding: 5 }}>{row.description}</td><td style={{ textAlign: 'right', padding: 5 }}>{row.unit}</td><td style={{ textAlign: 'right', padding: 5 }}>{row.quantity.toFixed(2)}</td></tr>)}</tbody>
          </table>
          <p className="muted" style={{ fontSize: 11 }}>Excavation is a preliminary rectangular trench estimate using 0.6 m width × 1.2 m depth. It excludes bedding, shoring, fittings allowances, dewatering, reinstatement and wastage.</p>
        </div>
        <div style={{ borderTop: '1px solid #d8e1df', marginTop: 14, paddingTop: 12 }}>
          <span className="eyebrow muted">TERRAIN + EPANET INTEGRATION</span>
          <h4 style={{ margin: '5px 0' }}>Elevation-aware network and hydraulic results</h4>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            <button className="secondary-button" onClick={() => terrainFileRef.current?.click()}>Import terrain grid JSON</button>
            <button className="secondary-button" onClick={() => downloadWaterFile('rayanaqua-terrain-grid-template.json',JSON.stringify({width:3,height:3,originX:0,originY:0,cellSizeX:10,cellSizeY:10,elevationsM:[100,101,102,99,100,101,98,99,100],crs:'LOCAL_METRIC',verticalDatum:'Project datum'},null,2),'application/json')}>Download terrain JSON template</button>
            <button className="secondary-button" onClick={() => {setEpanetImportMode('replace');epanetFileRef.current?.click();}}>Import EPANET INP (replace)</button>
            <button className="secondary-button" onClick={() => {setEpanetImportMode('merge');epanetFileRef.current?.click();}}>Merge EPANET back (preserve CAD)</button>
            <button className="secondary-button" onClick={downloadEpanetInput}>Export CAD → EPANET INP</button>
            <button className="primary-button" onClick={() => {if(!onSendToEpanet){setMessage('Project EPANET handoff is unavailable.');return;}const exported=exportWaterNetworkToEpanet(waterCad);if(exported.warnings.some(w=>w.startsWith('EPANET ID collision')||w.startsWith('EPANET node ID collision'))){setMessage('CAD-to-EPANET transfer blocked: resolve duplicate EPANET IDs first. '+exported.warnings.join(' '));return;}if(exported.warnings.length&&!window.confirm('The CAD network has '+exported.warnings.length+' export warning(s). Some objects may not transfer. Continue to EPANET?\n\n'+exported.warnings.slice(0,8).join('\n')))return;onSendToEpanet(exported.input,exported.idMap);setMessage('CAD network sent to the project EPANET editor. Review the imported network and save it to synchronize hydraulic results back to CAD/GIS.');}}>Send CAD network to EPANET</button>
            <button className="primary-button" onClick={runProjectHydraulics} disabled={simulationBusy || !waterCad.components.length}>{simulationBusy ? 'Running EPANET…' : 'Run EPANET simulation'}</button>
            <button className="secondary-button" onClick={() => hydraulicResultsFileRef.current?.click()}>Import hydraulic results JSON</button>
            <button className="secondary-button" onClick={() => { const issues = buildTerrainIssues(waterCad); setMessage('Terrain check: ' + issues.length + ' issue(s). ' + issues.slice(0,5).map(issue => issue.componentId + ': ' + issue.message).join(' ')); }}>Check terrain cover</button>
          </div>
          <p className="muted" style={{ fontSize: 11, margin: '6px 0' }}>Terrain JSON requires width, height, originX/Y, cellSizeX/Y, row-major elevationsM (origin is the first sample; rows advance +Y), crs and verticalDatum. Values must be metres in the same projected CRS and vertical datum as this water network. {terrainGrid ? 'Terrain loaded · '+terrainGrid.width+' × '+terrainGrid.height+' · '+terrainGrid.crs+' · datum '+terrainGrid.verticalDatum : 'No terrain surface loaded. Import a regular-grid elevation JSON in project metres.'} {hydraulicResults ? ' · Hydraulic results at '+hydraulicResults.timeSeconds+' s' : ' · No hydraulic results loaded.'}</p>
          <p className="muted" style={{fontSize:11}}>{waterCad.components.filter(component=>component.kind==='pipe'&&component.geometry.some(point=>!Number.isFinite(point.z)||!Number.isFinite(point.invertLevelM))).length} pipe(s) still lack full surveyed/terrain-derived centreline and invert levels. They are schematic at baseline in 3D; EPANET node elevations are not substituted for pipe inverts.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
            <label style={{ fontSize: 12 }}>Simulation duration (hours)<input type="number" min="0" step="1" value={(waterCad.epanetTimes?.durationSeconds??0)/3600} onChange={e=>setWaterCad(current=>({...current,epanetTimes:{...current.epanetTimes,durationSeconds:Math.max(0,Number(e.target.value))*3600}}))} style={{display:'block',width:110}} /></label>
            <label style={{ fontSize: 12 }}>Hydraulic step (minutes)<input type="number" min="1" step="1" value={(waterCad.epanetTimes?.hydraulicStepSeconds??3600)/60} onChange={e=>setWaterCad(current=>({...current,epanetTimes:{...current.epanetTimes,hydraulicStepSeconds:Math.max(60,Number(e.target.value)*60)}}))} style={{display:'block',width:110}} /></label>
            <label style={{ fontSize: 12 }}>Headloss formula<select value={waterCad.epanetHeadlossFormula??'H-W'} onChange={e=>setWaterCad(current=>({...current,epanetHeadlossFormula:e.target.value as WaterCadDocument['epanetHeadlossFormula']}))} style={{display:'block'}}><option value="H-W">Hazen-Williams</option><option value="D-W">Darcy-Weisbach</option><option value="C-M">Chezy-Manning</option></select></label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
            <label style={{ fontSize: 12 }}>Target crown cover (m)<input type="number" min="0" step="0.05" value={terrainCoverM} onChange={e => setTerrainCoverM(Number(e.target.value))} style={{ display: 'block', width: 100 }}/></label>
            <label style={{ fontSize: 12 }}>Profile sample spacing (m)<input type="number" min="0.1" step="0.5" value={terrainProfileSpacingM} onChange={e => setTerrainProfileSpacingM(Number(e.target.value))} style={{ display: 'block', width: 100 }}/></label>
            <button className="primary-button" onClick={applyTerrainToSelectedPipe} disabled={!terrainGrid || selectedWaterComponent?.kind !== 'pipe'}>Route selected pipe to cover</button>
            <label style={{ fontSize: 12 }}>Drawing overlay<select value={hydraulicMetric} onChange={e => changeHydraulicMetric(e.target.value as HydraulicOverlayMetric)} style={{ display: 'block' }}><option value="pressureM">Node pressure (m)</option><option value="flowLps">Link flow (L/s)</option><option value="velocityMs">Velocity (m/s)</option><option value="headlossM">Headloss (m)</option></select></label>
          </div>
          {hydraulicReport && <button className="secondary-button" onClick={() => downloadWaterFile('RayanAqua-EPANET-report.rpt',hydraulicReport,'text/plain')}>Download EPANET report</button>}
          {hydraulicResultSeries.length>1 && <label style={{ fontSize: 12, display: 'block', marginTop: 8 }}>Simulation timestep
            <select value={hydraulicTimeIndex} onChange={e=>selectHydraulicTime(Number(e.target.value))} style={{ display: 'block' }}>
              {hydraulicResultSeries.map((result,index)=><option key={result.timeSeconds+'-'+index} value={index}>{result.timeSeconds} seconds</option>)}
            </select>
          </label>}
          {hydraulicOverlay && <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <strong style={{ fontSize: 12 }}>Hydraulic overlay · {hydraulicOverlay.metric} · t={hydraulicOverlay.timeSeconds}s · range {hydraulicOverlay.min?.toFixed(2) ?? '—'} to {hydraulicOverlay.max?.toFixed(2) ?? '—'}</strong>
            <table style={{ width: '100%', fontSize: 11 }}><thead><tr><th align="left">Network ID</th><th align="right">Value</th><th align="left">Status</th></tr></thead><tbody>{hydraulicOverlay.items.map(item => <tr key={item.componentId}><td>{item.componentId}</td><td align="right">{item.label}</td><td style={{ color: item.colour }}>{item.severity}</td></tr>)}</tbody></table>
            <p className="muted" style={{ fontSize: 10 }}>Simulation is run locally by the bundled OWA-EPANET engine. Colours are applied to matching network components in the 2D and 3D drawings. Imported results JSON is also supported.</p>
          </div>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, marginTop: 10 }}>
        <label style={{ display: 'block', fontSize: 12 }}>Project horizontal CRS (declare only if verified)
          <input value={waterCad.horizontalCrs || ''} onChange={e => setWaterCad(current => ({ ...current, horizontalCrs: e.target.value.trim() }))} placeholder="e.g. EPSG:32737 or LOCAL_METRIC" style={{ display: 'block', width: '100%' }} />
          <span className="muted">Do not assign an EPSG code unless the stored coordinates already use it; no CRS transformation is performed here.</span>
        </label>
        <label style={{ display: 'block', fontSize: 12 }}>Horizontal coordinate units
          <select value={waterCad.horizontalUnits || 'unknown'} onChange={e => setWaterCad(current => ({ ...current, horizontalUnits: e.target.value as WaterCadDocument['horizontalUnits'] }))} style={{ display: 'block', width: '100%' }}><option value="m">Metres</option><option value="ft">Feet</option><option value="unknown">Unknown / unreferenced</option></select>
        </label>
        <label style={{ display: 'block', fontSize: 12 }}>Project vertical datum / level reference
          <input value={waterCad.verticalDatum} onChange={e => setWaterCad(current => ({ ...current, verticalDatum: e.target.value }))} style={{ display: 'block', width: '100%' }} />
          <span className="muted">Must match the terrain datum; no vertical datum transformation is performed.</span>
        </label>
        </div>
        {terrainGrid && <p className="muted" style={{fontSize:11}}>Terrain CRS: {terrainGrid.crs}. {waterCad.horizontalCrs===terrainGrid.crs && waterCad.horizontalUnits==='m' && waterCad.verticalDatum===terrainGrid.verticalDatum ? 'Horizontal CRS, metre units and vertical datum match.' : 'CRS, units or vertical datum do not match; terrain routing and co-registered 3D terrain are disabled until coordinates and levels are properly transformed.'}</p>}
      </div>
        </div>}
        </div>

      </div>

      <div className="aquacad-document-tabs" role="tablist" aria-label="Open drawings">
        <button className="aquacad-document-tab active" role="tab" aria-selected="true">▧ {projectId ? 'Current project drawing' : 'Untitled drawing'} <span>×</span></button>
        <button className="aquacad-document-add" type="button" title="New drawing" onClick={()=>{setShapes([]);setSelectedShapeIds([]);setDraft([]);setMessage('New drawing started.');}}>＋</button>
      </div>

      {view === '2d' ? (
        <div className="panel aquacad-canvas-layout" style={{ padding: 12 }}>
          <div className="aquacad-dock aquacad-left-dock">
            <div className="aquacad-dock-heading">Active tool</div>
            <div className="aquacad-property-list">
              <div><span>Command</span><strong>{activeWaterTool ? 'PLACE '+activeWaterTool.toUpperCase() : draftTool !== 'none' ? draftTool.toUpperCase() : mode !== 'select' ? mode.toUpperCase() : 'SELECT'}</strong></div>
              <div><span>Selection</span><strong>{selectedShape ? selectedShape.type.toUpperCase() : selectedWaterComponent ? selectedWaterComponent.kind.toUpperCase() : 'None'}</strong></div>
              <div><span>Layer</span><strong>{selectedShape?.layer || layer}</strong></div>
              {selectedShape && <><div><span>Entity ID</span><strong>{selectedShape.id.slice(0,10)}</strong></div><div><span>Vertices</span><strong>{selectedShape.points.length}</strong></div></>}
              {selectedWaterComponent && <><div><span>Network ID</span><strong>{selectedWaterComponent.id}</strong></div><div><span>Type</span><strong>{selectedWaterComponent.kind}</strong></div></>}
              {!selectedShape && !selectedWaterComponent && <p>Choose a command from the ribbon or command search, then pick points in the drawing.</p>}
            </div>
            {selectedShape && <div className="aquacad-property-editor" style={{display:'grid',gap:7,marginTop:10}}>
              <div className="aquacad-dock-heading">Selected entity · {selectedShape.type.toUpperCase()}</div>
              <button className="secondary-button" onClick={deleteSelectedShape}>Delete selected</button>
              <label>Layer <input value={selectedShape.layer} onChange={e=>updateSelected({layer:e.target.value})}/></label>
              {selectedShape.points.map((point,index)=><div key={index} style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:6}}>
                <label>Point {index+1} X <input type="number" step="any" value={point.x} onChange={e=>updateSelected({points:selectedShape.points.map((p,i)=>i===index?{...p,x:Number(e.target.value)}:p)})}/></label>
                <label>Y <input type="number" step="any" value={point.y} onChange={e=>updateSelected({points:selectedShape.points.map((p,i)=>i===index?{...p,y:Number(e.target.value)}:p)})}/></label>
              </div>)}
              {selectedShape.type==='circle' && <label>Radius <input type="number" min="0.001" step="any" value={selectedShape.radius||1} onChange={e=>updateSelected({radius:Number(e.target.value)})}/></label>}
              <small>{selectedMetrics}</small>
              {selectedShape.type==='line' && <button className="secondary-button" onClick={calibrateSelectedLine}>Calibrate scale from this line</button>}
            </div>}
            <div className="aquacad-dock-heading">Layers</div>
            <div className="aquacad-layer-list">
              {drafting.layers.map(item=><button key={item.name} className={layer===item.name?'active':''} onClick={()=>setLayer(item.name)}><span className="aquacad-layer-swatch" style={{background:item.color}}/>{item.name}<small>{item.locked?'LOCKED':item.visible?'ON':'OFF'}</small></button>)}
            </div>
          </div>
          <div className="aquacad-drawing-stage">
            <div className="aquacad-view-controls" aria-label="Viewport controls">
              <button type="button" onClick={()=>setView('2d')} className={view==='2d'?'active':''}>[−] Top</button>
              <button type="button" onClick={()=>setView('2d')}>2D Wireframe</button>
              <button type="button" onClick={()=>setView('3d')}>3D View</button>
              <button type="button" title={panMode ? 'Exit Pan mode' : 'Pan drawing'} aria-label="Pan drawing" aria-pressed={panMode} className={panMode?'active':''} onClick={()=>setPanMode(value=>!value)}>Pan</button>
              <button type="button" title="Zoom Extents" aria-label="Zoom Extents" onClick={zoomToDrawingExtents}>Zoom Extents</button>
            </div>
            <button type="button" className="aquacad-viewcube" onClick={()=>setView(current=>current==='2d'?'3d':'2d')} aria-label="Toggle 2D and 3D view">ViewCube <small>{view==='2d'?'TOP':'3D'}</small></button>
            <div className="aquacad-ucs-overlay">UCS&nbsp; X→&nbsp; Y↑</div>
<svg
            ref={svgRef}
            tabIndex={0}
            role="application"
            aria-label="AquaCAD drawing canvas. Use Control or Command Z to undo, Shift Control or Command Z to redo, and Escape to cancel the active draft."
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
            onClick={handleCanvasClick}
            onDoubleClick={() => { if (mode === 'polyline' && draft.length > 1) finishPolyline(false); else if(mode==='spline'&&draft.length>=3)finishSpline(); }}
            onKeyDown={event => {
              const target = event.target as HTMLElement;
              if (target.closest('input,textarea,select,button,[contenteditable="true"]')) return;
              const key = event.key.toLowerCase();
              if (key === 'tab' && snapEnabled && snapCursorRef.current) {
                event.preventDefault();
                const nextIndex = snapCycleIndex + 1;
                const resolved = resolveDraftPoint(event.currentTarget as SVGSVGElement, snapCursorRef.current, nextIndex);
                if (resolved.snapped) {
                  setSnapCycleIndex(nextIndex);
                  setCursorPoint(resolved.point);
                  setSnapMarker(resolved.snapped);
                  setMessage('Snap cycled to ' + resolved.snapped.kind + '.');
                }
              } else if (key === 'f5') {
                event.preventDefault();
                setIsometricEnabled(true);
                setIsoplane(current => nextIsoPlane(current));
              } else if ((event.ctrlKey || event.metaKey) && key === 'z') {
                event.preventDefault();
                setHistory(current => event.shiftKey ? redoHistory(current) : undoHistory(current));
              } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
                event.preventDefault();
                setHistory(current => redoHistory(current));
              } else if (key === 'delete' || key === 'backspace') {
                event.preventDefault();
                deleteSelectedShape();
              } else if (key === 'enter' && mode === 'polyline' && draft.length > 1) {
                event.preventDefault();
                finishPolyline(false);
              } else if (key === 'enter' && mode === 'spline' && draft.length >= 3) {
                event.preventDefault();
                finishSpline();
              } else if (key === 'escape') {
                event.preventDefault();
                setDraft([]);
                setWaterDraft([]);
                setAnnotationDraft([]);
                setPreviewShapes(null);
                setDraftTool('none');
                setActiveWaterTool(null);
                setLibraryPlacementActive(false);
                setMode('select');
                setMessage('Active CAD command cancelled.');
              }
            }}
            onWheel={event => {
              event.preventDefault();
              const anchor = toSvgPoint(event.currentTarget, event.clientX, event.clientY);
              const factor = Math.exp(event.deltaY * 0.001);
              setViewBox(current => {
                const nextWidth = Math.max(5, Math.min(20000, current.width * factor));
                const nextHeight = nextWidth * current.height / current.width;
                const rx = (anchor.x - current.x) / current.width;
                const ry = (anchor.y - current.y) / current.height;
                return { x: anchor.x - rx * nextWidth, y: anchor.y - ry * nextHeight, width: nextWidth, height: nextHeight };
              });
            }}
            onPointerDown={event => {
              if (!panMode && mode==='select' && event.button===0 && !(event.target as SVGElement).closest('[data-shape-id]')) {
                const start=toSvgPoint(event.currentTarget,event.clientX,event.clientY);
                selectionRef.current={pointerId:event.pointerId,start,current:start};
                if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
                setSelectionBox({start,end:start});
                return;
              }
              if (panMode || event.button === 1) {
                event.preventDefault();
                if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
                panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, viewBox };
              }
            }}
            onPointerUp={event => {
              if (panRef.current?.pointerId === event.pointerId) {
                panRef.current = null;
                if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
              }
              if (selectionRef.current?.pointerId === event.pointerId) {
                const end = selectionRef.current.current;
                const start = selectionRef.current.start;
                setLastSelectionWindow({minX:Math.min(start.x,end.x),minY:Math.min(start.y,end.y),maxX:Math.max(start.x,end.x),maxY:Math.max(start.y,end.y)});
                if (Math.hypot(end.x-start.x,end.y-start.y)>2) suppressSelectionClick.current=true;
                if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                const left=Math.min(start.x,end.x), right=Math.max(start.x,end.x), top=Math.min(start.y,end.y), bottom=Math.max(start.y,end.y);
                const crossing=end.x<start.x;
                const hits=selectEntitiesInWindow(visibleShapes,{minX:left,minY:top,maxX:right,maxY:bottom},crossing).map(shape=>shape.id);
                setSelectedShapeIds(hits); setSelectedShapeId(hits[0]||''); setMessage(`${hits.length} entities ${crossing?'crossing':'inside'}-selected.`);
                selectionRef.current=null; setSelectionBox(null);
              }
            }}
            onPointerCancel={() => { panRef.current = null; selectionRef.current=null; setSelectionBox(null); }}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            style={{
              width: '100%',
              height: 'min(62vh, 650px)',
              minHeight: 340,
              backgroundColor: '#1e252b',
              border: '1px solid #46515b',
              borderRadius: 8,
              cursor: panMode ? 'grab' : (mode !== 'select' || draftTool !== 'none') ? 'crosshair' : 'default',
              touchAction: 'none',
            }}
          >
            <defs><linearGradient id="cad-gradient" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#7fb8e6"/><stop offset="100%" stopColor="#e9f2fb"/></linearGradient><pattern id="cad-grid" width={gridSize} height={gridSize} patternUnits="userSpaceOnUse"><path d={`M ${gridSize} 0 L 0 0 0 ${gridSize}`} fill="none" stroke="#e7ebf0" strokeWidth={Math.max(viewBox.width / 1000, 0.2)} /></pattern></defs>
            {gridVisible && <rect x={viewBox.x} y={viewBox.y} width={viewBox.width} height={viewBox.height} fill="url(#cad-grid)" pointerEvents="none" />}
            {renderedShapes}
            {selectedShapes.map(shape => <g key={'grips-'+shape.id} pointerEvents="none">
              {shape.type === 'circle' ? <>
                <circle cx={shape.points[0].x} cy={shape.points[0].y} r="4" fill="#ffffff" stroke="#176b9a" strokeWidth="1.5"/>
                <circle cx={shape.points[0].x+(shape.radius||12)} cy={shape.points[0].y} r="4" fill="#ffffff" stroke="#176b9a" strokeWidth="1.5"/>
              </> : shape.type === 'rect' ? (() => { const [a,b]=shape.points; return [a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}].map((point,index)=><rect key={index} x={point.x-3.5} y={point.y-3.5} width="7" height="7" fill="#ffffff" stroke="#176b9a" strokeWidth="1.5"/>); })() : shape.points.map((point,index)=><rect key={index} x={point.x-3.5} y={point.y-3.5} width="7" height="7" fill="#ffffff" stroke="#176b9a" strokeWidth="1.5"/>)}
            </g>)}
            {renderedWaterComponents}
            {renderedAnnotations}
            {waterDraft.length>0 && <polyline points={waterDraft.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#d59b42" strokeWidth="3" strokeDasharray="6 4" pointerEvents="none"/>}
            {selectionBox && <rect x={Math.min(selectionBox.start.x,selectionBox.end.x)} y={Math.min(selectionBox.start.y,selectionBox.end.y)} width={Math.abs(selectionBox.end.x-selectionBox.start.x)} height={Math.abs(selectionBox.end.y-selectionBox.start.y)} fill={selectionBox.end.x<selectionBox.start.x?'rgba(30,130,190,.12)':'rgba(20,150,110,.12)'} stroke={selectionBox.end.x<selectionBox.start.x?'#2684c7':'#15966e'} strokeDasharray="6 4" pointerEvents="none" />}
            {previewShapes && previewShapes.map(shape => shape.type==='circle' ? <circle key={'preview-'+shape.id} cx={shape.points[0].x} cy={shape.points[0].y} r={shape.radius||12} fill="none" stroke="#d59b42" strokeWidth="2" strokeDasharray="5 4" pointerEvents="none"/> : shape.type==='polyline' ? <path key={'preview-'+shape.id} d={polylineSvgPath(shape)} fill="none" stroke="#d59b42" strokeWidth="2" strokeDasharray="5 4" pointerEvents="none"/> : <polyline key={'preview-'+shape.id} points={(shape.type==='rect'?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points).map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="#d59b42" strokeWidth="2" strokeDasharray="5 4" pointerEvents="none"/>)}
            {draft.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="5" fill="#d59b42" />)}
            {draft.length > 1 && <polyline points={draft.map(point => point.x + ',' + point.y).join(' ')} fill="none" stroke="#d59b42" strokeDasharray="7 5" />}
            {cursorPoint && mode !== 'select' && (
              <g pointerEvents="none">
                {snapMarker
                  ? <><circle cx={cursorPoint.x} cy={cursorPoint.y} r="8" fill="none" stroke="#d04d3f" strokeWidth="2" /><path d={`M ${cursorPoint.x - 12} ${cursorPoint.y} L ${cursorPoint.x + 12} ${cursorPoint.y} M ${cursorPoint.x} ${cursorPoint.y - 12} L ${cursorPoint.x} ${cursorPoint.y + 12}`} stroke="#d04d3f" strokeWidth="1.5" /></>
                  : <circle cx={cursorPoint.x} cy={cursorPoint.y} r="3" fill="#d59b42" />}
              </g>
            )}
          </svg>
          </div>


        </div>
      ) : (
        <div className="panel" style={{ padding: 12 }}>
          <strong>Interactive 3D model viewport</strong>
          <span className="muted" style={{ fontSize: 12 }}> Drag to orbit · scroll/pinch to zoom</span>
          <p className="muted" style={{ fontSize: 12 }}>The Three.js engineering viewport is rendered in the visible V3 workspace.</p>
          <OcctKernelWorkbench initialModels={occtStepModels} onModelsChange={setOcctStepModels} commandRequest={occtCommandRequest} />
          <p className="muted" style={{ fontSize: 12 }}>
            {waterCad.horizontalUnits==='unknown'
              ? 'Plan coordinates are unreferenced and their horizontal scale is provisional; terrain alignment is disabled until units and CRS are verified.'
              : terrainGrid && waterCad.horizontalUnits==='m' && waterCad.horizontalCrs===terrainGrid.crs && waterCad.verticalDatum===terrainGrid.verticalDatum
                ? 'Terrain surface is co-registered to the project CRS and vertical datum. Pipe routes use stored Z/invert levels or connected node elevations; EPANET node elevations are not surveyed pipe inverts.'
                : '3D engineering visualization uses the project coordinate units and available Z/invert or hydraulic node elevations. Import and align terrain to generate surveyed ground profiles; unverified elevations must not be used for construction.'}
            {' '}This is not structural analysis or a full BIM model.
          </p>
        </div>
      )}

      <div className="aquacad-layout-tabs" role="tablist" aria-label="Model and drawing sheets">
        <button type="button" role="tab" aria-selected={view==='2d'} className={view==='2d'?'active':''} onClick={()=>setView('2d')}>Model</button>
        {drafting.sheets.slice(0,4).map((sheet,index)=><button type="button" role="tab" key={sheet.drawingNumber+'-'+index} aria-selected={drafting.activeSheetIndex===index} className={drafting.activeSheetIndex===index?'active':''} onClick={()=>{selectDrawingSheet(index);setRibbonTab('Drafting');}}>{sheet.drawingNumber || 'Layout '+(index+1)}</button>)}
        <button type="button" title="Add drawing sheet" onClick={()=>{addDrawingSheet();setRibbonTab('Drafting');}}>＋</button>
      </div>

      {pipeClashResults.length > 0 && <section className="panel" aria-label="3D pipe clearance results" style={{marginTop:12,padding:12}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap',alignItems:'center'}}><strong>3D pipe clearance results</strong><span className="muted">{pipeClashResults.length} flagged segment pair(s) · minimum clearance {clashClearanceM.toFixed(2)} m</span></div>
        <div className="table-wrap"><table><thead><tr><th>Pipe A</th><th>Pipe B</th><th>Finding</th><th>Measured separation</th><th>Required</th></tr></thead><tbody>
          {pipeClashResults.map((result,index)=><tr key={result.componentAId+'-'+result.componentBId+'-'+result.segmentAIndex+'-'+result.segmentBIndex+'-'+index}><td>{result.componentAId} / segment {result.segmentAIndex+1}</td><td>{result.componentBId} / segment {result.segmentBIndex+1}</td><td>{result.status.toUpperCase()}<div className="muted">{result.message}</div></td><td>{result.measuredSeparationM===null?'Not verifiable':result.measuredSeparationM.toFixed(3)+' m'}</td><td>{result.requiredSeparationM.toFixed(3)} m</td></tr>)}
        </tbody></table></div>
        <p className="muted" style={{fontSize:11}}>This is a centreline-segment clearance screen using circular outside-diameter envelopes. It does not replace full clash analysis against structures, fittings, cables, ground or construction tolerances.</p>
      </section>}
      <details className="aquacad-engineering-tools">
        <summary>Water engineering tools &amp; calculators</summary>
        <WaterEngineeringDesignPanel />
      </details>
      {message && <div className="alert">{message}</div>}
      <div className="aquacad-commandbar">
        <div className="aquacad-status-controls">
          <span className="aquacad-status-label">MODEL</span><strong>{view.toUpperCase()}</strong>
          <span className="aquacad-status-separator" />
          <button className={snapEnabled ? 'is-on' : ''} onClick={() => setSnapEnabled(v => !v)} title="Toggle object snaps">OSNAP {snapEnabled ? 'ON' : 'OFF'}</button>
          <button className={gridSnapEnabled ? 'is-on' : ''} onClick={() => setGridSnapEnabled(v => !v)} title="Toggle grid snap">GRID {gridSnapEnabled ? 'ON' : 'OFF'}</button>
          <button className={orthoEnabled ? 'is-on' : ''} onClick={() => setOrthoEnabled(v => !v)} title="Toggle orthographic drawing">ORTHO {orthoEnabled ? 'ON' : 'OFF'}</button>
          <button className={polarEnabled ? 'is-on' : ''} onClick={() => setPolarEnabled(v => !v)} title="Toggle polar tracking">POLAR {polarEnabled ? 'ON' : 'OFF'}</button>
          <label className="aquacad-status-setting">STEP <input type="number" min="0.1" step="any" value={gridSize} onChange={event => setGridSize(Math.max(0.1, Number(event.target.value) || 10))}/></label>
          <label className="aquacad-status-setting">ANGLE <select value={polarIncrement} onChange={event => setPolarIncrement(Number(event.target.value))}><option value={5}>5°</option><option value={10}>10°</option><option value={15}>15°</option><option value={22.5}>22.5°</option><option value={30}>30°</option><option value={45}>45°</option><option value={90}>90°</option></select></label>
          <label className="aquacad-status-setting">UNITS <select value={units} disabled={!calibratedMetresPerUnit} onChange={event => setUnits(event.target.value)}><option value="m">m</option><option value="mm">mm</option></select></label>
          <span className="aquacad-status-count">{shapes.length} ENTITIES</span>
        </div>
        <div className="aquacad-command-history">{message || (snapMarker && mode !== 'select' ? 'Snap: ' + snapMarker.kind : 'Command ready. Select a ribbon tool or enter a command.')}</div>
        <div className="aquacad-command-search">
          <form className="aquacad-command-input" onSubmit={event => { event.preventDefault(); executeCadCommand(commandLine); }}>
            <span>⌕</span><input value={commandLine} onChange={event => setCommandLine(event.target.value)} placeholder="Search commands or enter points (e.g. LINE, 10,20, @5<90, PAN)" aria-label="Search or enter CAD command" aria-autocomplete="list" aria-controls="aquacad-command-suggestions"/>
            <kbd>↵</kbd>
          </form>
          {commandLine.trim() && commandMatches.length > 0 && <div className="aquacad-command-suggestions" id="aquacad-command-suggestions" role="listbox" aria-label="Matching CAD tools">
            {commandMatches.map(tool => <button type="button" role="option" aria-selected="false" key={tool.id} onClick={() => { executeCadAction(tool.action, tool.label); setCommandLine(''); }}>
              <span><strong>{tool.label}</strong><small>{tool.tab} · {tool.group}</small></span><kbd>{tool.aliases[0]}</kbd>
            </button>)}
          </div>}
        </div>
      </div>
    </div>
  );
  if (!useV3Shell) return engineWorkspace;
  return (
    <>
      <div className="aquacad-v3-shell-frame" style={{ width: '100%', height: '78vh', minHeight: 640, maxHeight: '1000px', overflow: 'hidden', border: '1px solid #415062', borderRadius: 4, position: 'relative' }}>
        <iframe ref={v3FrameRef} title="AquaCAD Workspace Shell V3" src="/aquacad-workspace-shell-v3.html" style={{ width: '100%', height: '100%', display: 'block', border: 0 }} onLoad={() => {
          const frame = v3FrameRef.current;
          const doc = frame?.contentDocument;
          if (doc) {
            // KJDraw's package styles are loaded by the parent Vite app. Mirror
            // them into the same-origin shell document before mounting via portal.
            const existing = doc.head.querySelector('style[data-kjdraw-host-styles]');
            if (!existing) {
              const cssText: string[] = [];
              for (const sheet of Array.from(document.styleSheets)) {
                try {
                  const collect = (rules: CSSRuleList): string[] => Array.from(rules).flatMap(rule => {
                    const nested = (rule as CSSGroupingRule).cssRules;
                    if (nested) {
                      const inner = collect(nested);
                      const header = rule.cssText.slice(0, rule.cssText.indexOf('{')).trim();
                      return inner.length ? [`${header} {${inner.join('\n')}}`] : [];
                    }
                    const text = rule.cssText || '';
                    return /\\.kjwb|data-kjdraw|@font-face|:root\\s*\\{/.test(text) ? [text] : [];
                  });
                  cssText.push(...collect(sheet.cssRules));
                } catch { /* Cross-origin stylesheets are not needed by KJDraw. */ }
              }
              const style = doc.createElement('style');
              style.setAttribute('data-kjdraw-host-styles', 'true');
              style.textContent = cssText.join('\n');
              doc.head.appendChild(style);
            }
            setShellViewportElement(doc.getElementById('vp'));
          }
          frame?.contentWindow?.postMessage({ type: 'AQUACAD_ENGINE_STATUS', message: message || 'Project CAD engine connected.' }, window.location.origin);
        }} />
        <style>{`
          .aquacad-kjdraw-viewport,
          .aquacad-kjdraw-viewport > [data-kjdraw-react],
          .aquacad-kjdraw-viewport .kjwb { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; }
          .aquacad-kjdraw-viewport .kjwb .workspace { min-width: 0; min-height: 0; height: 100%; }
          .aquacad-kjdraw-viewport .kjwb .canvas-wrap,
          .aquacad-kjdraw-viewport .kjwb .canvas-wrap canvas { min-width: 0; min-height: 0; }
        `}</style>
        {cadEngineMode === 'occt' && shellViewportElement && createPortal(
          <Occt2DDraftingViewport
            targetWindow={shellViewportElement.ownerDocument.defaultView!}
            initialShapes={shapes}
            initialDocumentStore={initialData?.occtDocumentStore}
            onShapesChange={setShapes}
            onSave={handleOcctSave}
          />,
          shellViewportElement
        )}

        {cadEngineMode === 'kjdraw' && kjdrawProject && shellViewportElement && createPortal(<div className="aquacad-kjdraw-viewport" data-kjdraw-grid-background="#85898D" data-kjdraw-grid-major-step-m="1" data-kjdraw-grid-minor-step-m="0.2" data-kjdraw-grid-subdivisions="5" data-kjdraw-document-id={kjdrawProject.document.id} data-kjdraw-revision={kjdrawStats.revision} data-kjdraw-entity-count={kjdrawStats.entityCount} data-kjdraw-water-entity-count={waterCadToAquaCadShapes(waterCad, calibratedMetresPerUnit || 1).length} data-selected-water-id={selectedWaterId} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 5, pointerEvents: view === '2d' ? 'auto' : 'none', overflow: 'hidden', display: view === '2d' ? 'block' : 'none', background: '#85898D' }}>
          <KJDraw ref={kjdrawEditorRef} sdk={kjdrawProject.sdk} document={kjdrawProject.document} locale="en" theme="light" layout="classic" toolbar={true} layers={true} properties={true} grid={true} title="AquaCAD 2D" style={{ width: '100%', height: '100%', backgroundColor: '#85898D' }}
            onReady={editor => {
              kjdrawEditorRef.current = editor;
              editor.setTool('select');
              // AquaCAD metric model-space grid: 1 m major squares, each split into
              // 5 x 5 cells (0.2 m). Draw during KJDraw's own grid paint pass so
              // the grid remains behind geometry and follows the native camera.
              const renderer = editor.workbench.renderer;
              renderer.setTheme('light');
              renderer.setBackground('#85898D');
              renderer.setGrid(true);
              const canvas = editor.element.querySelector<HTMLCanvasElement>('canvas[data-canvas]');
              // Paint after KJDraw's frame render; do not depend on its private
              // one-pixel grid-dot implementation, which changes between versions.
              const nativeRender = renderer.render.bind(renderer);
              renderer.render = (() => {
                const result = nativeRender();
                if (canvas) canvas.dataset.aquacadGridPaint = gridVisibleRef.current ? 'enabled' : 'disabled';
                if (!gridVisibleRef.current) return result;
                const context = renderer.context;
                const viewWidth = canvas?.clientWidth || editor.element.clientWidth || 1;
                const viewHeight = canvas?.clientHeight || editor.element.clientHeight || 1;
                if (viewWidth <= 1 || viewHeight <= 1) return result;
                const lower = renderer.screenToWorld([0, viewHeight]);
                const upper = renderer.screenToWorld([viewWidth, 0]);
                const metresPerDrawingUnit = Math.max(1e-9, calibratedMetresPerUnitRef.current || 1);
                const minorStep = 0.2 / metresPerDrawingUnit;
                const majorStep = 1 / metresPerDrawingUnit;
                const pixelRatio = canvas ? canvas.width / Math.max(1, viewWidth) : 1;
                context.save();
                context.lineWidth = 1 / Math.max(1, pixelRatio);
                context.strokeStyle = '#B5BBC0';
                context.globalAlpha = 0.58;
                context.beginPath();
                const xStart = Math.ceil(lower[0] / minorStep), xEnd = Math.floor(upper[0] / minorStep);
                const yStart = Math.ceil(lower[1] / minorStep), yEnd = Math.floor(upper[1] / minorStep);
                for (let index = xStart; index <= xEnd && index - xStart < 1800; index++) {
                  if (index % 5 === 0) continue;
                  const x = renderer.worldToScreen([index * minorStep, 0])[0];
                  context.moveTo(x, 0); context.lineTo(x, viewHeight);
                }
                for (let index = yStart; index <= yEnd && index - yStart < 1800; index++) {
                  if (index % 5 === 0) continue;
                  const y = renderer.worldToScreen([0, index * minorStep])[1];
                  context.moveTo(0, y); context.lineTo(viewWidth, y);
                }
                context.stroke();
                context.strokeStyle = '#D5D9DC';
                context.globalAlpha = 0.9;
                context.beginPath();
                const majorXStart = Math.ceil(lower[0] / majorStep), majorYStart = Math.ceil(lower[1] / majorStep);
                for (let index = majorXStart; index <= Math.floor(upper[0] / majorStep) && index - majorXStart < 1800; index++) {
                  const x = renderer.worldToScreen([index * majorStep, 0])[0];
                  context.moveTo(x, 0); context.lineTo(x, viewHeight);
                }
                for (let index = majorYStart; index <= Math.floor(upper[1] / majorStep) && index - majorYStart < 1800; index++) {
                  const y = renderer.worldToScreen([0, index * majorStep])[1];
                  context.moveTo(0, y); context.lineTo(viewWidth, y);
                }
                context.stroke();
                context.restore();
                return result;
              }) as typeof renderer.render;
              if (canvas) {
                // Run after KJDraw's own pointer-up handler. Its native handler can
                // otherwise publish an empty selection after a host-side pick. Use
                // client coordinates converted to canvas-local CSS pixels: renderer
                // selectBox explicitly consumes CSS pixels, not device pixels.
                const pickWaterEntity = (event: PointerEvent) => {
                  if (event.button !== 0) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = event.clientX - rect.left;
                  const y = event.clientY - rect.top;
                  requestAnimationFrame(() => {
                    if (kjdrawEditorRef.current !== editor || editor.disposed) return;
                    const tolerance = 8;
                    const ids = editor.workbench.renderer.selectBox(
                      [x + tolerance, y + tolerance],
                      [x - tolerance, y - tolerance],
                    );
                    if (ids.length) void editor.setSelection(ids);
                  });
                };
                canvas.addEventListener('pointerup', pickWaterEntity, true);
                editor.on('dispose', () => canvas.removeEventListener('pointerup', pickWaterEntity, true));
              }
              // KJDraw may become ready before imported water entities finish syncing.
              // Fit again after the editor has painted its real canvas dimensions so
              // the first imported network is visible and selectable on initial load.
              requestAnimationFrame(() => requestAnimationFrame(() => {
                if (kjdrawEditorRef.current === editor) editor.fit();
              }));
              setKjdrawStats({ revision: editor.document?.revision ?? 0, entityCount: editor.document?.listEntities().length ?? 0 });
            }}
            onChange={event => {
              const allNativeShapes = exportAquaCadShapes(event.document);
              const waterShapes = allNativeShapes.filter(shape => shape.id.startsWith('water-'));
              const nextShapes = allNativeShapes.filter(shape => !shape.id.startsWith('water-')) as Shape[];
              setShapes(nextShapes);
              const metresPerDrawingUnit = calibratedMetresPerUnit || 1;
              const waterById = new Map(waterShapes.map(shape => [shape.id, shape]));
              setWaterCad(current => {
                let changed = false;
                const components = current.components.map(component => {
                  const native = waterById.get('water-' + component.id);
                  if (!native) return component;
                  let geometry = component.geometry;
                  let properties = component.properties;
                  if (component.kind === 'pipe' && native.type === 'polyline' && native.points.length > 1) {
                    geometry = native.points.map((point, index) => ({
                      ...(component.geometry[index] || {}),
                      x: point.x * metresPerDrawingUnit,
                      y: point.y * metresPerDrawingUnit,
                    }));
                  } else if (native.type === 'circle' && native.points[0]) {
                    const center = native.points[0];
                    geometry = [{ ...(component.geometry[0] || {}), x: center.x * metresPerDrawingUnit, y: center.y * metresPerDrawingUnit }];
                    if (component.kind === 'tank' || component.kind === 'reservoir') {
                      properties = { ...properties, tankDiameterM: (native.radius || 0) * 2 * metresPerDrawingUnit };
                    }
                  } else if (native.type === 'rect' && native.points.length >= 2) {
                    const a = native.points[0], b = native.points[1];
                    geometry = [{ ...(component.geometry[0] || {}), x: (a.x + b.x) / 2 * metresPerDrawingUnit, y: (a.y + b.y) / 2 * metresPerDrawingUnit }];
                    properties = { ...properties, chamberLengthM: Math.abs(b.x - a.x) * metresPerDrawingUnit, chamberWidthM: Math.abs(b.y - a.y) * metresPerDrawingUnit };
                  }
                  if (JSON.stringify(geometry) !== JSON.stringify(component.geometry) || JSON.stringify(properties) !== JSON.stringify(component.properties)) {
                    changed = true;
                    return { ...component, geometry, properties };
                  }
                  return component;
                });
                return changed ? { ...current, components } : current;
              });
              if (!waterCadSyncBusyRef.current) {
                const expectedWaterIds = waterCadToAquaCadShapes(waterCad, metresPerDrawingUnit).map(shape => shape.id);
                const presentWaterIds = new Set(waterShapes.map(shape => shape.id));
                if (expectedWaterIds.some(id => !presentWaterIds.has(id))) setWaterCadSyncRevision(revision => revision + 1);
              }
              setKjdrawStats({ revision: event.revision, entityCount: event.entityCount });
              setMessage('KJDraw 2D drawing updated. Save the project to persist the native drawing.');
            }}
            onSelectionChange={event => { const ids = [...event.ids]; const waterId = ids.find(id => id.startsWith('water-')); const drawingIds = ids.filter(id => !id.startsWith('water-')); setSelectedWaterId(waterId ? waterId.slice('water-'.length) : ''); setSelectedShapeIds(drawingIds); setSelectedShapeId(drawingIds[0] || ''); }}
            onError={error => setMessage(error instanceof Error ? 'KJDraw error: ' + error.message : 'KJDraw drawing error.')} />
        </div>, shellViewportElement)}
        {shellMenu && <div data-aquacad-menu-portal="true" style={{ position: 'absolute', inset: 0, zIndex: 10000, pointerEvents: 'none' }}>
          <div role="menu" aria-label="CAD ribbon menu" style={{ position: 'absolute', left: Math.min(shellMenu.left, Math.max(4, (v3FrameRef.current?.clientWidth || 1000) - 220)), top: Math.min(shellMenu.top, Math.max(4, (v3FrameRef.current?.clientHeight || 640) - 80)), minWidth: 190, maxWidth: 'min(320px, 90vw)', maxHeight: 'min(70vh, 520px)', overflowY: 'auto', padding: 4, background: '#252b33', color: '#f3f5f7', border: '1px solid #687482', borderRadius: 4, boxShadow: '0 8px 24px #0008', pointerEvents: 'auto', font: '13px Arial, sans-serif' }}>
            {shellMenu.items.map((label, index) => <button key={index} type="button" role="menuitem" onClick={() => {
              v3FrameRef.current?.contentWindow?.postMessage({ type: 'AQUACAD_MENU_PICK', index }, window.location.origin);
              setShellMenu(null);
            }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', border: 0, borderRadius: 3, background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit' }}>{label}</button>)}
          </div>
        </div>}
        {view === '3d' && kjdrawViewport.width > 0 && <div className="aquacad-3d-engine-viewport" data-aquacad-3d-viewport="true" ref={hostRef} style={{ position: 'absolute', left: kjdrawViewport.left, top: kjdrawViewport.top, width: kjdrawViewport.width, height: Math.max(0, kjdrawViewport.height - 90), zIndex: 4, pointerEvents: 'auto', overflow: 'hidden', borderRadius: 4, background: '#edf3f1' }} />}
      </div>
      <div className="aquacad-engine-bridge" aria-hidden="true" style={{ position: 'fixed', left: -18000, top: 0, width: 1600, height: 1000, opacity: 0, pointerEvents: 'none', zIndex: -1, overflow: 'hidden' }}>
        {engineWorkspace}
      </div>
    </>
  );
}