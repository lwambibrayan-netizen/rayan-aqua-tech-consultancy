import { useCallback, useEffect, useRef, useState } from 'react';
import { importDraftingDxf } from './cad-dxf';
import type { DraftAnnotation } from './cad-drafting';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent, MouseEvent as ReactMouseEvent } from 'react';
import { buildOcct2DGeometry, type Occt2DEntity, type Occt2DPoint } from './occt-2d-drafting';
import { getOcctWorker } from './occt-kernel';
import { acceptOcctCommandPoint, beginOcctCommand, finishOcctPolylineCommand, resolveOcctCommand, type OcctCommandSession } from './occt-cad-command-core';
import { resolveAquaCadCommand, beginAquaCadCommand, advanceAquaCadCommand, type AquaCadCommandSession } from './occt-cad-command-system';
import { buildAquaCadCommandGeometry } from './occt-cad-command-geometry';
import { calculateDraftArea, calculateDraftLength, measureDraftPoints } from './occt-cad-inquiry';
import { createRegularPolygon } from './occt-cad-primitives';
import { commitOcct2DEntities, createOcct2DDocumentStore, redoOcct2DDocument, undoOcct2DDocument, restoreOcct2DDocumentStore, type Occt2DDocumentStore } from './occt-2d-document';
import { moveDraftEntities, copyDraftEntities, rotateDraftEntities, mirrorDraftEntities, scaleDraftEntities, rectangularArrayDraftEntities, polarArrayDraftEntities, pathArrayDraftEntities, stretchDraftEntities, joinDraftEntities, explodeDraftEntities, offsetDraftLine, trimDraftLine, extendDraftLine, extendDraftLineToBoundary, lengthenDraftLine, breakDraftLine, alignDraftEntities, divideDraftPath, measureDraftPath, matchDraftProperties, reverseDraftEntities, eraseDraftEntities, type DraftEntity } from './occt-cad-edit-operations';
import { filletPolylineCorner, chamferPolylineCorner } from './cad-editing';
import { cadLayerDashPattern, cadLayerOpacity, cadLayerStrokeWidth } from './occt-cad-layer-rendering';
import { clientToCanvas, adaptiveGrid, canvasToWorld, constrainPoint, findObjectSnap, fitViewToShapes, parseDynamicInput, selectAtCanvasPoint, selectAtPoint, selectByCanvasWindow, selectByFence, selectByLasso, selectByWindow, worldToCanvas, zoomAt, type CanvasShape } from './occt-cad-canvas-core';
import { getEntityGrips, applyEntityGrip, type CadGrip } from './occt-cad-grips';
import { createDefaultCadPaperLayout, renderCadLayoutSvg, renderCadLayoutPdf, type CadPlotEntity } from './occt-cad-plotting';
import { fitViewportScale } from './cad-paper-space';
import { upsertPaperLayout, createPlotSettings, DEFAULT_CAD_DIMENSION_STYLE, DEFAULT_CAD_UNITS_SETTINGS, attachExternalReference, detachExternalReference, setExternalReferenceState, removePaperLayout, solveCadConstraints, type CadConstraint, type CadConstraintPoint, type CadXref } from './occt-cad-document-services';
type Shape = { id: string; type: 'line' | 'polyline' | 'rect' | 'circle'; points: Occt2DPoint[]; radius?: number; bulges?: number[]; ellipse?: {center:Occt2DPoint;majorRadius:number;minorRadius:number;rotationRad:number}; layer: string; closed?: boolean; annotation?: {kind:'text'|'dimension'|'leader';text:string;height:number;rotation?:number}; hatch?:{pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number}; };

type Props = {
  targetWindow: Window;
    initialShapes: Shape[];
  initialDocumentStore?: unknown;
  onShapesChange: (shapes: Shape[]) => void;
  onSave: (documentStore: Occt2DDocumentStore) => void;
};

type LayerStyle={visible:boolean;locked:boolean;color:string;lineType:'CONTINUOUS'|'DASHED'|'CENTER'|'HIDDEN'|'PHANTOM';lineWeightMm:number;transparency:number;plot:boolean;frozen:boolean};
const defaultLayerStyle=():LayerStyle=>({visible:true,locked:false,color:'#152C3A',lineType:'CONTINUOUS',lineWeightMm:0.18,transparency:0,plot:true,frozen:false});
type Tool = 'select' | 'line' | 'circle' | 'rect' | 'arc' | 'polyline';

function asBlockPoint(value: unknown): Occt2DPoint {
  if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value)) throw new Error('Block point is invalid.');
  const point=value as {x:number;y:number};
  if(!Number.isFinite(point.x)||!Number.isFinite(point.y)) throw new Error('Block point must be finite.');
  return {x:point.x,y:point.y};
}
function transformBlockShape(shape:Shape,base:Occt2DPoint,insertion:Occt2DPoint,scale:number,rotationDegrees:number):Shape {
  const angle=rotationDegrees*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
  const transform=(point:Occt2DPoint)=>{const x=(point.x-base.x)*scale,y=(point.y-base.y)*scale;return {x:insertion.x+x*cos-y*sin,y:insertion.y+x*sin+y*cos};};
  return {
    ...shape,
    id:'occt-'+crypto.randomUUID(),
    points:shape.points.map(transform),
    ...(shape.radius!==undefined?{radius:shape.radius*scale}:{}),
    ...(shape.ellipse?{ellipse:{
      ...shape.ellipse,
      center:transform(shape.ellipse.center),
      majorRadius:shape.ellipse.majorRadius*scale,
      minorRadius:shape.ellipse.minorRadius*scale,
      rotationRad:shape.ellipse.rotationRad+angle,
    }}:{}),
    ...(shape.annotation?.rotation!==undefined?{annotation:{...shape.annotation,rotation:shape.annotation.rotation+angle}}:{}),
  };
}



function applyDocumentConstraints(shapes:readonly Shape[],constraints:readonly CadConstraint[]):Shape[]{
 if(!constraints.length)return shapes.map(shape=>({...shape,points:shape.points.map(point=>({...point}))}));
 const points:CadConstraintPoint[]=shapes.flatMap(shape=>shape.points.map((point,index)=>({id:shape.id+':'+index,point,...(shape.type==='circle'&&index===0?{radius:shape.radius??0}:{})})));
 const solved=solveCadConstraints(points,constraints),lookup=new Map(solved.map(item=>[item.id,item.point]));
 return shapes.map(shape=>{const center=lookup.get(shape.id+':0');return {...shape,points:shape.points.map((point,index)=>lookup.get(shape.id+':'+index)??point),...(shape.type==='circle'&&center?.radius!==undefined?{radius:center.radius}:{})};});
}




function cadUnitFactor(unit:'m'|'mm'|'cm'|'ft'):number{return unit==='mm'?0.001:unit==='cm'?0.01:unit==='ft'?0.3048:1;}
function convertCadInputToMetres(raw:string,kind:string,factor:number):string{
 if(factor===1)return raw;
 const numeric='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
 if(kind==='distance'&&new RegExp('^'+numeric+'
 return shapes.filter(shape=>!shape.id.startsWith('water-')).map(shape=>{
  if(shape.annotation)return{id:shape.id,type:'text' as const,points:[shape.points[0]],text:shape.annotation.text,height:shape.annotation.height,rotationDeg:(shape.annotation.rotation??0)*180/Math.PI,layer:shape.layer};
  if(shape.type==='circle')return{id:shape.id,type:'circle' as const,points:[shape.points[0]],radius:shape.radius??0.01,layer:shape.layer};
  if(shape.type==='rect')return{id:shape.id,type:'rect' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  if(shape.type==='line')return{id:shape.id,type:'line' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  return{id:shape.id,type:'polyline' as const,points:shape.points,closed:shape.closed,layer:shape.layer};
 });
}

function xrefAnnotationShapes(annotation:DraftAnnotation):Shape[]{
 const textShape=(id:string,at:Occt2DPoint,text:string,height:number,rotation=0):Shape=>({id,type:'line',points:[at,{x:at.x+0.0001,y:at.y}],layer:annotation.layer,annotation:{kind:'text',text,height,rotation}});
 const line=(id:string,a:Occt2DPoint,b:Occt2DPoint):Shape=>({id,type:'line',points:[a,b],layer:annotation.layer});
 if(annotation.kind==='text')return [textShape(annotation.id,annotation.at,annotation.text,annotation.heightMm*0.1,annotation.rotationDeg*Math.PI/180)];
 if(annotation.kind==='leader')return [{id:annotation.id,type:'polyline',points:annotation.points.map(point=>({...point})),layer:annotation.layer,annotation:{kind:'leader',text:annotation.text,height:annotation.textHeightMm*0.1}}];
 if(annotation.kind==='linear'||annotation.kind==='aligned'){
  const dx=annotation.b.x-annotation.a.x,dy=annotation.b.y-annotation.a.y,length=Math.hypot(dx,dy);
  if(length<=1e-12)return [];
  const nx=-dy/length,ny=dx/length,offset=annotation.offsetM,a={x:annotation.a.x+nx*offset,y:annotation.a.y+ny*offset},b={x:annotation.b.x+nx*offset,y:annotation.b.y+ny*offset},mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const label=annotation.textOverride??length.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':ext-a',annotation.a,a),line(annotation.id+':ext-b',annotation.b,b),line(annotation.id+':dim',a,b),textShape(annotation.id+':label',mid,label,0.16,Math.atan2(dy,dx))];
 }
 if(annotation.kind==='radial'){
  const end={x:annotation.center.x+annotation.radiusM*Math.cos(annotation.leaderAngleRad),y:annotation.center.y+annotation.radiusM*Math.sin(annotation.leaderAngleRad)},label=annotation.dimensionType==='diameter'?'Ø'+(annotation.radiusM*2).toFixed(annotation.precision)+' m':'R'+annotation.radiusM.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':radius',annotation.center,end),textShape(annotation.id+':label',end,label,0.16,annotation.leaderAngleRad)];
 }
 const angleA=Math.atan2(annotation.rayA.y-annotation.vertex.y,annotation.rayA.x-annotation.vertex.x),angleB=Math.atan2(annotation.rayB.y-annotation.vertex.y,annotation.rayB.x-annotation.vertex.x);
 let sweep=angleB-angleA;while(sweep<=-Math.PI)sweep+=Math.PI*2;while(sweep>Math.PI)sweep-=Math.PI*2;
 const radius=Math.max(Math.abs(annotation.offsetM),0.1),arc=Array.from({length:17},(_,index)=>{const angle=angleA+sweep*index/16;return{x:annotation.vertex.x+radius*Math.cos(angle),y:annotation.vertex.y+radius*Math.sin(angle)};});
 const degrees=Math.abs(sweep)*180/Math.PI,midAngle=angleA+sweep/2,at={x:annotation.vertex.x+(radius+0.12)*Math.cos(midAngle),y:annotation.vertex.y+(radius+0.12)*Math.sin(midAngle)};
 return [line(annotation.id+':ray-a',annotation.vertex,annotation.rayA),line(annotation.id+':ray-b',annotation.vertex,annotation.rayB),{id:annotation.id+':arc',type:'polyline',points:arc,layer:annotation.layer},textShape(annotation.id+':label',at,degrees.toFixed(annotation.precision)+'°',0.16,midAngle)];
}

function transformXrefShape(shape:Shape,xref:CadXref):Shape{
 const angle=xref.rotationDeg*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const transform=(p:Occt2DPoint):Occt2DPoint=>{const x=p.x*xref.scale.x,y=p.y*xref.scale.y;return{x:xref.insertion.x+x*cos-y*sin,y:xref.insertion.y+x*sin+y*cos};};
 return {...shape,id:xref.id+':'+shape.id,points:shape.points.map(transform),
  ...(shape.radius!==undefined?{radius:shape.radius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y))}:{}),
  ...(shape.ellipse?{ellipse:{...shape.ellipse,center:transform(shape.ellipse.center),majorRadius:shape.ellipse.majorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),minorRadius:shape.ellipse.minorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),rotationRad:shape.ellipse.rotationRad+angle}}:{}),
  ...(shape.annotation?.rotation!==undefined?{annotation:{...shape.annotation,rotation:shape.annotation.rotation+angle}}:{})};
}

function toOcctEntity(shape: Shape): Occt2DEntity | null {
  if (shape.type === 'circle' && shape.points[0] && shape.radius && shape.radius > 0) {
    return { id: shape.id, type: 'circle', center: shape.points[0], radius: shape.radius };
  }
  if (shape.type === 'line' && shape.points.length >= 2) {
    return { id: shape.id, type: 'line', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'rect' && shape.points.length >= 2) {
    return { id: shape.id, type: 'rect', points: [shape.points[0], shape.points[1]] };
  }
  if(shape.type==='polyline'&&shape.ellipse){return {id:shape.id,type:'ellipse',center:shape.ellipse.center,majorRadius:shape.ellipse.majorRadius,minorRadius:shape.ellipse.minorRadius,rotationRad:shape.ellipse.rotationRad};}
  if (shape.type === 'polyline' && shape.points.length >= 2) {
    return { id: shape.id, type: 'polyline', points: shape.points, closed: shape.closed, bulges: shape.bulges };
  }
  return null;
}

export default function Occt2DDraftingViewport({ targetWindow, initialShapes, initialDocumentStore, onShapesChange, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shapesRef = useRef<Shape[]>(initialShapes);
  const pathsRef = useRef<Occt2DPoint[][]>([]);
  const geometryReleaseRef = useRef<(() => Promise<void>) | null>(null);
  const documentStoreRef = useRef(restoreOcct2DDocumentStore(initialDocumentStore, initialShapes));
  const toolRef = useRef<Tool>('select');
  const commandSessionRef = useRef<OcctCommandSession | null>(null);
  const aquaSessionRef = useRef<AquaCadCommandSession | null>(null);
  const editSessionRef = useRef<{ command:string; stage:number; ids:string[]; base?:Occt2DPoint; axisStart?:Occt2DPoint; distance?:number } | null>(null);
  const panRef = useRef({ x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 });
  const panModeRef = useRef(false);
  const viewRef = useRef({ scale: 48, ox: 0, oy: 0 });
  const cursorWorldRef = useRef<Occt2DPoint | null>(null);
  const snapRef = useRef<{ point: Occt2DPoint; kind: string } | null>(null);
  const selectionDragRef = useRef<{ start: Occt2DPoint; end: Occt2DPoint } | null>(null);
  const gripDragRef = useRef<{shapeId:string;grip:CadGrip;point:Occt2DPoint}|null>(null);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const activeLayerRef = useRef('0');
  const layersRef = useRef<Record<string,LayerStyle>>({'0':defaultLayerStyle()});
  const blocksRef = useRef<Record<string,Shape[]>>(Object.fromEntries(Object.entries(documentStoreRef.current.blocks??{}).map(([name,entities])=>[name,entities.map(entity=>({...entity,points:[...entity.points]})) as Shape[]])));
  const [status, setStatus] = useState('Open CASCADE 2D drafting ready.');
  const [tool, setTool] = useState<Tool>('select');
  const [geometryReady, setGeometryReady] = useState(false);
  const [kernelReady, setKernelReady] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [polarEnabled, setPolarEnabled] = useState(false);
  const [dynamicInputEnabled, setDynamicInputEnabled] = useState(true);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [layerVersion, setLayerVersion] = useState(0);
  const [cursorReadout, setCursorReadout] = useState<Occt2DPoint | null>(null);
  const [dynamicEntry, setDynamicEntry] = useState('');

  const commandPrompt = (command: string, step: number, fallback: string) => {
    const definition = resolveAquaCadCommand(command);
    if (!definition) return fallback;
    if (definition.id === 'rectangle' && step === 1) return 'Specify opposite corner or enter length';
    return definition.steps[step]?.prompt ?? fallback;
  };

  const publish = useCallback((next: Shape[]) => {
    let constrained=next;
    try { constrained=applyDocumentConstraints(next,documentStoreRef.current.services?.constraints??[]); }
    catch(error){setStatus('Geometry change rejected by parametric constraints: '+(error instanceof Error?error.message:String(error)));return;}
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, constrained);
    shapesRef.current = constrained;
    onShapesChange(constrained.filter(shape => !shape.id.startsWith('water-')));
    // The canvas renderer is driven by selectionVersion. Publishing geometry
    // must invalidate that render immediately or new circles/lines can remain
    // in the document model without being painted until an unrelated UI event.
    setSelectionVersion(version => version + 1);
  }, [onShapesChange]);

  const advanceDrawingCommand = useCallback((raw: string) => {
    const session = aquaSessionRef.current;
    if (!session) return false;
    if ((session.command.category==='draw'||session.command.category==='annotate') && layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing or annotating.');
      return true;
    }
    const activeStep=session.command.steps[session.stepIndex];
    const unitSettings=documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS;
    let commandInput=convertCadInputToMetres(raw,activeStep?.kind??'',cadUnitFactor(unitSettings.displayUnits));
    if(activeStep?.kind==='selection'&&(!raw.trim()||/^(ENTER|DONE|FINISH)$/i.test(raw.trim()))){
      const ids=[...selectedIdsRef.current].filter(id=>!id.startsWith('water-'));
      if(!ids.length&&!activeStep.optional){setStatus(session.command.label+': select at least one drawing object, then press Enter.');return true;}
      commandInput=ids.join(',');
    }
    const result = advanceAquaCadCommand(session, commandInput);
    if (result.status === 'prompt') {
      // TRIM's two selection phases are handled by the command interpreter;
      // once its pick-point prompt is reached, hand the final canvas pick to
      // the OCCT edit transaction. This avoids the select-tool pointer path
      // swallowing the trim pick after a selection-stage Enter.
      if (result.session.command.id === 'trim' && result.session.command.steps[result.session.stepIndex]?.key === 'pick') {
        const cutters = result.session.values.cutters;
        const targets = result.session.values.targets;
        const boundaryIds = Array.isArray(cutters) ? cutters as readonly string[] : [];
        // TRIM's second selection stage may still contain the first-stage
        // cutting edges because CAD selection is additive. Exclude cutters
        // from targets before handing the pair to the geometry transaction;
        // otherwise the command trims a boundary against itself and silently
        // leaves the actual target unchanged.
        const targetIdsRaw = Array.isArray(targets) ? targets as readonly string[] : [];
        const targetIds = targetIdsRaw.filter(id=>!boundaryIds.includes(id));
        if (!boundaryIds.length || !targetIds.length) {
          aquaSessionRef.current = result.session;
          setStatus('TRIM requires at least one cutting edge and a different target object.');
          return true;
        }
        aquaSessionRef.current = null;
        selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
        editSessionRef.current = { command:'TRIM', stage:0, ids:[boundaryIds[0],targetIds[0]] };
        setStatus(result.session.prompt + '.');
        return true;
      }
      aquaSessionRef.current = result.session;
      // LINE is continuous in CAD: each accepted endpoint commits the preceding
      // segment immediately while keeping the command active for another segment.
      if (result.session.command.id === 'line') {
        const start = result.session.values.start as { x:number; y:number } | undefined;
        const endpoints = result.session.values.next as readonly { x:number; y:number }[] | undefined;
        if (start && endpoints?.length) {
          const previous = endpoints.length > 1 ? endpoints[endpoints.length - 2] : start;
          const end = endpoints[endpoints.length - 1];
          if (Math.hypot(end.x-previous.x,end.y-previous.y)>1e-12) {
            publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'line',points:[previous,end],layer:activeLayerRef.current}]);
          }
        }
      }
      setStatus(result.session.prompt + '.');
      return true;
    }
    aquaSessionRef.current = null;
    if (result.status === 'cancelled') {
      setStatus('Drawing command cancelled.');
      return true;
    }
    if (result.status === 'error') {
      aquaSessionRef.current = session;
      setStatus(result.message);
      return true;
    }
    if(result.commandId==='matchprop'){
      const sourceIds=Array.isArray(result.values.source)?result.values.source as readonly string[]:[];
      const targetIds=Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
      try{
        if(sourceIds.length!==1)throw new Error('MATCHPROP requires exactly one source object.');
        const locked=shapesRef.current.filter(shape=>targetIds.includes(shape.id)&&(layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
        if(locked.length)throw new Error('MATCHPROP cannot modify locked target objects.');
        publish(matchDraftProperties(shapesRef.current,sourceIds[0],targetIds) as Shape[]);
        setStatus('MATCHPROP copied source properties to '+targetIds.filter(id=>id!==sourceIds[0]).length+' target object(s).');
      }catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if(result.commandId==='fence'||result.commandId==='lasso'){
      const rawPoints=Array.isArray(result.values.points)?result.values.points:[];
      const points=rawPoints.filter((value):value is {x:number;y:number}=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&'x'in value&&'y'in value&&Number.isFinite((value as {x:number;y:number}).x)&&Number.isFinite((value as {x:number;y:number}).y));
      if(points.length<(result.commandId==='fence'?2:3)){setStatus(result.commandId.toUpperCase()+': specify at least '+(result.commandId==='fence'?2:3)+' points.');return true;}
      const ids=result.commandId==='fence'?selectByFence(shapesRef.current as CanvasShape[],points):selectByLasso(shapesRef.current as CanvasShape[],points);
      ids.forEach(id=>selectedIdsRef.current.add(id));
      setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[...selectedIdsRef.current]},window.location.origin);
      setStatus((result.commandId==='fence'?'FENCE':'LASSO')+' selected '+ids.length+' object(s).');
      return true;
    }
    if (['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','matchprop','reverse','erase','join','explode'].includes(result.commandId)) {
      try {
        const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:Array.isArray(result.values.entity)?result.values.entity as readonly string[]:Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
        if(!ids.length) throw new Error(result.commandId.toUpperCase()+': no drawing entities were selected.');
        const selectedShapes=shapesRef.current.filter(shape=>ids.includes(shape.id));
        const cutterIds=[...(Array.isArray(result.values.cutters)?result.values.cutters as readonly string[]:[]),...(Array.isArray(result.values.boundaries)?result.values.boundaries as readonly string[]:[]),...(Array.isArray(result.values.path)?result.values.path as readonly string[]:[])];
        const locked=[...selectedShapes,...shapesRef.current.filter(shape=>cutterIds.includes(shape.id))].filter(shape=>layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')));
        if(locked.length) throw new Error('Cannot modify locked layer(s): '+[...new Set(locked.map(shape=>shape.layer))].join(', '));
        const asPoint=(key:string):Occt2DPoint=>{const value=result.values[key];if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value))throw new Error('Missing '+key+' point.');return {x:value.x,y:value.y};};
        let next:DraftEntity[];
        if(result.commandId==='erase') next=eraseDraftEntities(shapesRef.current,ids);
        else if(result.commandId==='reverse')next=reverseDraftEntities(shapesRef.current,ids);
        
        else if(result.commandId==='divide'||result.commandId==='measurepath'){
          if(ids.length!==1)throw new Error(result.commandId.toUpperCase()+' requires exactly one line or polyline.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('Selected path could not be found.');
          const markers=result.commandId==='divide'?divideDraftPath(source,Number(result.values.segments),()=> 'occt-'+crypto.randomUUID()):measureDraftPath(source,Number(result.values.distance),()=> 'occt-'+crypto.randomUUID());
          next=[...shapesRef.current,...markers];
        }
        else if(result.commandId==='lengthen'){
          if(ids.length!==1)throw new Error('LENGTHEN requires exactly one straight line.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('LENGTHEN could not find the selected line.');
          const changed=lengthenDraftLine(source,Number(result.values.distance));
          next=shapesRef.current.map(shape=>shape.id===source.id?changed as Shape:shape);
        } else if(result.commandId==='break'){
          if(ids.length!==1)throw new Error('BREAK requires exactly one straight line.');
          next=breakDraftLine(shapesRef.current,ids[0],asPoint('first'),asPoint('second'),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='align'){
          next=alignDraftEntities(shapesRef.current,ids,asPoint('sourceA'),asPoint('sourceB'),asPoint('targetA'),asPoint('targetB'),String(result.values.scale).toUpperCase()!=='NO');
        }
        else if(result.commandId==='trim'||result.commandId==='extend'){
          const boundaries=cutterIds;
          if(!boundaries.length||!ids.length) throw new Error(result.commandId.toUpperCase()+': select at least one boundary and one target.');
          const pick=result.commandId==='trim'?asPoint('pick'):undefined;
          let working=[...shapesRef.current];
          for(const targetId of ids){
            let target:DraftEntity|undefined=working.find(shape=>shape.id===targetId);
            if(!target) continue;
            for(const boundaryId of boundaries){
              const boundary=working.find(shape=>shape.id===boundaryId);
              if(!boundary) throw new Error('Cutting boundary no longer exists: '+boundaryId);
              const currentTarget: DraftEntity = target as DraftEntity;
              const changed:DraftEntity|null=result.commandId==='trim'
                ? trimDraftLine(currentTarget,boundary,pick!)
                : extendDraftLineToBoundary(currentTarget,boundary);
              working=working.filter(shape=>shape.id!==targetId);
              if(changed) working.push({...changed,points:[...changed.points]} as Shape);
              target=changed??undefined;
              if(!target) break;
            }
          }
          next=working;
        }
        else if(result.commandId==='fillet'||result.commandId==='chamfer'){
          if(ids.length!==1) throw new Error(result.commandId.toUpperCase()+': select exactly one polyline.');
          const entity=shapesRef.current.find(shape=>shape.id===ids[0]);
          const cornerIndex=Number(result.values.cornerIndex);
          const distance=Number(result.commandId==='fillet'?result.values.radius:result.values.distance);
          if(!entity||entity.type!=='polyline') throw new Error(result.commandId.toUpperCase()+': selected entity must be a polyline.');
          if(!Number.isInteger(cornerIndex)||cornerIndex<1||!Number.isFinite(distance)||distance<=0) throw new Error(result.commandId.toUpperCase()+': enter a valid one-based internal corner index and positive distance.');
          // The command prompt presents human-facing corner numbers starting at 1;
          // the geometry operation indexes the internal vertex array from 0.
          const changed=result.commandId==='fillet'
            ? filletPolylineCorner(entity,cornerIndex-1,distance)
            : chamferPolylineCorner(entity,cornerIndex-1,distance);
          next=shapesRef.current.map(shape=>shape.id===entity.id?{...changed,points:[...changed.points]} as Shape:shape);
        }
        else if(result.commandId==='join') next=joinDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='explode') next=explodeDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='move'||result.commandId==='copy'){
          const base=asPoint('base'),target=asPoint('target'),dx=target.x-base.x,dy=target.y-base.y;
          next=result.commandId==='move'?moveDraftEntities(shapesRef.current,ids,dx,dy):copyDraftEntities(shapesRef.current,ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='rotate') next=rotateDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.angle));
        else if(result.commandId==='scale') next=scaleDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.factor));
        else if(result.commandId==='mirror'){
          const mirrored=mirrorDraftEntities(shapesRef.current,ids,asPoint('axisStart'),asPoint('axisEnd'));
          if(String(result.values.erase).toUpperCase()==='YES') next=mirrored;
          else {
            const copies=mirrored.filter(entity=>ids.includes(entity.id)).map(entity=>({...entity,id:'occt-'+crypto.randomUUID()}));
            next=[...shapesRef.current,...copies];
          }
        } else if(result.commandId==='stretch'){
          const base=asPoint('base'),target=asPoint('target'),points=selectedShapes.flatMap(shape=>shape.points);
          const window={minX:Math.min(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxX:Math.max(...points.map(point=>point.x)),maxY:Math.max(...points.map(point=>point.y))};
          next=stretchDraftEntities(shapesRef.current,ids,window,target.x-base.x,target.y-base.y);
        } else if(result.commandId==='offset') {
          const sourceId=Array.isArray(result.values.entity)?String(result.values.entity[0]??''):String(result.values.entity??'');
          const source=shapesRef.current.find(shape=>shape.id===sourceId);
          if(!source) throw new Error('OFFSET: select one valid source entity.');
          next=[...shapesRef.current,offsetDraftLine(source,Number(result.values.distance),asPoint('side'),()=> 'occt-'+crypto.randomUUID())];
        } else if(result.commandId==='polararray') {
          next=polarArrayDraftEntities(shapesRef.current,ids,asPoint('center'),Number(result.values.count),Number(result.values.angle),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='patharray') {
          next=pathArrayDraftEntities(shapesRef.current,ids,Array.isArray(result.values.path)?String(result.values.path[0]??''):String(result.values.path??''),Number(result.values.count),String(result.values.align).toUpperCase()==='YES',()=> 'occt-'+crypto.randomUUID());
        } else {
          next=rectangularArrayDraftEntities(shapesRef.current,ids,Number(result.values.rows),Number(result.values.columns),Number(result.values.rowSpacing),Number(result.values.columnSpacing),()=> 'occt-'+crypto.randomUUID());
        }
        publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{}),...(entity.ellipse?{ellipse:{...entity.ellipse,center:{...entity.ellipse.center}}}:{})})) as Shape[]);
        setStatus(result.commandId.toUpperCase()+' completed for '+ids.length+' selected object(s).');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (['dimangular','dimradius','dimdiameter'].includes(result.commandId)) {
      const location=result.values.location as {x:number;y:number};
      const chosen=shapesRef.current.filter(shape=>selectedIdsRef.current.has(shape.id));
      const created:Shape[]=[];
      const makeLine=(a:Occt2DPoint,b:Occt2DPoint,annotation?:Shape['annotation']):Shape=>({id:'occt-'+crypto.randomUUID(),type:'line',points:[a,b],layer:activeLayerRef.current,...(annotation?{annotation}:{})});
      try {
        if(result.commandId==='dimangular') {
          const [one,two]=chosen as [Shape,Shape];
          const v1={x:one.points[1].x-one.points[0].x,y:one.points[1].y-one.points[0].y},v2={x:two.points[1].x-two.points[0].x,y:two.points[1].y-two.points[0].y};
          const cross=v1.x*v2.y-v1.y*v2.x;
          if(Math.abs(cross)<=1e-10) throw new Error('Angular dimension lines are parallel.');
          const delta={x:two.points[0].x-one.points[0].x,y:two.points[0].y-one.points[0].y};
          const t=(delta.x*v2.y-delta.y*v2.x)/cross;
          const center={x:one.points[0].x+t*v1.x,y:one.points[0].y+t*v1.y};
          const a1=Math.atan2(one.points[0].y-center.y,one.points[0].x-center.x),a2=Math.atan2(two.points[0].y-center.y,two.points[0].x-center.x);
          let sweep=((a2-a1+Math.PI*3)%(Math.PI*2))-Math.PI;
          if(Math.abs(sweep)<1e-9) throw new Error('The selected lines do not define an angle.');
          const radius=Math.hypot(location.x-center.x,location.y-center.y);
          const arc=Array.from({length:25},(_,i)=>({x:center.x+radius*Math.cos(a1+sweep*i/24),y:center.y+radius*Math.sin(a1+sweep*i/24)}));
          const degrees=Math.abs(sweep)*180/Math.PI,mid={x:center.x+radius*Math.cos(a1+sweep/2),y:center.y+radius*Math.sin(a1+sweep/2)};
          created.push({id:'occt-'+crypto.randomUUID(),type:'polyline',points:arc,layer:activeLayerRef.current});
          created.push(makeLine(mid,{x:mid.x+0.0001,y:mid.y},{kind:'dimension',text:degrees.toFixed(2)+'°',height:0.16}));
        } else {
          const entity=chosen[0];
          let center:Occt2DPoint,radius:number;
          if(entity.type==='circle'){center=entity.points[0];radius=entity.radius??0;}
          else {
            const a=entity.points[0],b=entity.points[1],bulge=entity.bulges?.[0]??0,chord=Math.hypot(b.x-a.x,b.y-a.y);
            if(Math.abs(bulge)<=1e-12||chord<=1e-12) throw new Error('Selected arc is invalid.');
            radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
            const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            center={x:mid.x-(b.y-a.y)/chord*offset,y:mid.y+(b.x-a.x)/chord*offset};
          }
          const angle=Math.atan2(location.y-center.y,location.x-center.x),unit={x:Math.cos(angle),y:Math.sin(angle)};
          const first=result.commandId==='dimdiameter'?{x:center.x-radius*unit.x,y:center.y-radius*unit.y}:center;
          const second=result.commandId==='dimdiameter'?{x:center.x+radius*unit.x,y:center.y+radius*unit.y}:{x:center.x+radius*unit.x,y:center.y+radius*unit.y};
          const labelPoint={x:(first.x+second.x)/2,y:(first.y+second.y)/2};
          const value=result.commandId==='dimdiameter'?2*radius:radius,style=documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
          created.push(makeLine(first,second));
          created.push(makeLine(labelPoint,{x:labelPoint.x+0.0001,y:labelPoint.y},{kind:'dimension',text:(result.commandId==='dimdiameter'?'Ø':'R')+value.toFixed(style.precision)+style.suffix,height:style.textHeight}));
        }
        publish([...shapesRef.current,...created]);setStatus(result.commandId.toUpperCase()+' annotation created.');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (result.commandId === 'block') {
      const name=String(result.values.name??'').trim();
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      const base=asBlockPoint(result.values.base);
      const source=shapesRef.current.filter(shape=>ids.includes(shape.id));
      if(!name||!source.length){setStatus('BLOCK requires a name and at least one selected drawing entity.');return true;}
      const copy=source.map(shape=>transformBlockShape(shape,base,{x:0,y:0},1,0));
      blocksRef.current[name]=copy;
      documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
      targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
      setStatus('Block definition '+name+' created with '+copy.length+' editable entities.');
      return true;
    }
    if (result.commandId === 'insert') {
      const name=String(result.values.name??'').trim(),source=blocksRef.current[name];
      const insertion=asBlockPoint(result.values.insertion),scale=Number(result.values.scale),rotation=Number(result.values.rotation);
      if(!source){
        targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion,scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
        setStatus('Requested saved project block '+name+' for insertion.');return true;
      }
      if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT requires a positive scale and finite rotation.');return true;}
      const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},insertion,scale,rotation));
      publish([...shapesRef.current,...inserted]);
      setStatus('Inserted block '+name+' ('+inserted.length+' entities).');
      return true;
    }
    if (result.commandId === 'line') {
      setStatus('LINE ended. All accepted segments are already committed to the OCCT drawing.');
      return true;
    }
    if (result.commandId === 'layer') {
      const action=String(result.values.action??'').toUpperCase(),name=String(result.values.name??'').trim();
      const current=layersRef.current[name]??defaultLayerStyle();
      if(!name){setStatus('Layer name cannot be empty.');return true;}
      if(action==='NEW'){
        if(layersRef.current[name]) setStatus('Layer already exists: '+name);
        else {layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
      } else if(action==='SET') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Current layer: '+name);}
      } else if(action==='ON'||action==='OFF') {
        layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='LOCK'||action==='UNLOCK') {
        layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='DELETE') {
        if(name==='0') setStatus('The default layer 0 cannot be deleted.');
        else if(shapesRef.current.some(shape=>shape.layer===name)) setStatus('Move or delete entities on '+name+' before deleting the layer.');
        else {delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
      } else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE') {
        const [source,target]=name.split(',').map(value=>value.trim());
        if(!source||!target||!layersRef.current[source]||source==='0') setStatus(action+' format: source-layer,target-layer.');
        else if(action!=='MERGE'&&layersRef.current[target]) setStatus('Target layer already exists: '+target);
        else if(action==='MERGE'&&!layersRef.current[target]) setStatus('Merge target layer does not exist: '+target);
        else {
          if(action!=='MERGE') layersRef.current[target]=layersRef.current[source];
          delete layersRef.current[source];if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape));
          setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
      } else if(action==='WALK') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
      } else if(action==='COLOR') {
        const [layerName,color]=name.split(',').map(value=>value.trim());
        if(!/^#[0-9a-f]{6}$/i.test(color||'')||!layersRef.current[layerName]) setStatus('COLOR layer-name,#RRGGBB is required for a known layer.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],color};setStatus('Layer '+layerName+' colour updated.');}
      } else if(action==='LINETYPE') {
        const [layerName,rawType]=name.split(',').map(value=>value.trim()),lineType=rawType?.toUpperCase();
        if(!layersRef.current[layerName]||!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType||''))setStatus('LINETYPE format: layer-name,CONTINUOUS|DASHED|CENTER|HIDDEN|PHANTOM.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],lineType:lineType as LayerStyle['lineType']};setStatus('Layer '+layerName+' linetype set to '+lineType+'.');}
      } else if(action==='LINEWEIGHT'||action==='TRANSPARENCY') {
        const [layerName,rawValue]=name.split(',').map(value=>value.trim()),value=Number(rawValue),valid=action==='LINEWEIGHT'?Number.isFinite(value)&&value>=0&&value<=2.11:Number.isFinite(value)&&value>=0&&value<=90;
        if(!layersRef.current[layerName]||!valid)setStatus(action+' format: layer-name,'+(action==='LINEWEIGHT'?'0–2.11 mm.':'0–90%.'));
        else {layersRef.current[layerName]=action==='LINEWEIGHT'?{...layersRef.current[layerName],lineWeightMm:value}:{...layersRef.current[layerName],transparency:value};setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');}
      } else if(action==='FREEZE'||action==='THAW') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],frozen:action==='FREEZE'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
      } else if(action==='PLOT'||action==='NOPLOT') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],plot:action==='PLOT'};setStatus('Layer '+name+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');}
      } else setStatus('Unsupported layer action: '+action);
      setLayerVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([layerName,item])=>({name:layerName,...item})),currentLayer:activeLayerRef.current},window.location.origin);
      return true;
    }
    if (layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing.');
      return true;
    }
    if (result.commandId === 'measure') {
      try {
        const first = result.values.first as { x:number; y:number };
        const second = result.values.second as { x:number; y:number };
        const measured = measureDraftPoints(first, second);
        setStatus('Distance: ' + measured.distance.toFixed(4) + ' m · ΔX ' + measured.deltaX.toFixed(4) + ' m · ΔY ' + measured.deltaY.toFixed(4) + ' m · Angle ' + measured.angleDegrees.toFixed(2) + '°');
      } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if(result.commandId==='hatch'||result.commandId==='unhatch'){
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      if(!ids.length){setStatus(result.commandId.toUpperCase()+': select at least one boundary.');return true;}
      const pattern=String(result.values.pattern||'ANSI31').toUpperCase();
      const scale=Number(result.values.scale??1),angle=Number(result.values.angle??45);
      if(result.commandId==='hatch'&&(!['ANSI31','ANSI32','ANSI33','SOLID'].includes(pattern)||!Number.isFinite(scale)||scale<=0||!Number.isFinite(angle))){
        setStatus('HATCH requires a supported pattern, positive scale and finite angle.');return true;
      }
      let changed=0;
      const next=shapesRef.current.map(shape=>{
        if(!ids.includes(shape.id))return shape;
        if(result.commandId==='unhatch'){if(!shape.hatch)return shape;const copy={...shape};delete copy.hatch;changed++;return copy;}
        if(shape.type!=='circle'&&shape.type!=='rect'&&!(shape.type==='polyline'&&shape.closed)){
          setStatus('HATCH skipped '+shape.id+': boundary must be a circle, rectangle or closed polyline.');return shape;
        }
        changed++;return {...shape,hatch:{pattern:pattern as Shape['hatch'] extends infer H?H extends {pattern:infer P}?P:never:never,scale,angle}};
      });
      publish(next);setStatus((result.commandId==='hatch'?'HATCH applied to ':'HATCH removed from ')+changed+' boundary/boundaries.');return true;
    }
    try {
      const entities = buildAquaCadCommandGeometry(
        result.commandId,
        result.values,
        () => 'occt-' + crypto.randomUUID(),
        activeLayerRef.current,
        documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE,
      );
      publish([...shapesRef.current, ...entities.map(entity => ({
        ...entity,
        points: [...entity.points],
        ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
         ...(entity.ellipse ? { ellipse: { ...entity.ellipse, center: { ...entity.ellipse.center } } } : {}),
      })) as Shape[]]);
      setStatus(result.commandId.toUpperCase() + ': ' + entities.length + ' OCCT drawing entity/entities committed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
    return true;
  }, [publish]);

  const setActiveTool = useCallback((next: Tool) => {
    toolRef.current = next;
    commandSessionRef.current = null;
    if (next === 'select') {
      aquaSessionRef.current = null;
      setStatus('Select objects or enter a CAD command.');
    } else {
      const commandName = next === 'rect' ? 'rectangle' : next;
      const definition = resolveAquaCadCommand(commandName);
      aquaSessionRef.current = definition ? beginAquaCadCommand(definition) : null;
      setStatus((definition?.label ?? next.toUpperCase()) + ': ' + (definition?.steps[0]?.prompt ?? 'Specify first point') + '.');
    }
    editSessionRef.current = null;
    setTool(next);
    setDynamicEntry('');
  }, []);

  const execute = useCallback((raw: string) => {
    const input = raw.trim();
    if (!input) return;
    const [name, ...args] = input.split(/\s+/);
    // While a staged command is active, unrecognised command-line tokens are
    // prompt answers (for example CIRCLE > 2P / 3P), not new commands.
    // A recognised command still cancels/replaces the current session.
    const activeDrawingSession = aquaSessionRef.current;
    if (activeDrawingSession && !resolveAquaCadCommand(name) && !/^(ESC|CANCEL)$/i.test(name)) {
      advanceDrawingCommand(input);
      return;
    }
    const definition = resolveAquaCadCommand(name);
    // A recognized command replaces the previous command atomically. Never
    // leave the interpreter, legacy edit transaction, or drawing-point session
    // active alongside the newly dispatched command.
    if (definition) {
      aquaSessionRef.current = null;
      commandSessionRef.current = null;
      editSessionRef.current = null;
      selectionDragRef.current = null;
    }
    const command = (definition?.id ?? name).toUpperCase();
    const editCommand = command;
    const selected = [...selectedIdsRef.current].filter(id => !id.startsWith('water-'));
    const lockedSelected = shapesRef.current.filter(shape => selected.includes(shape.id) && (layersRef.current[shape.layer]?.locked || (documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
    if (definition?.id === 'dimangular' || definition?.id === 'dimradius' || definition?.id === 'dimdiameter') {
      const needed=definition.id==='dimangular'?2:1;
      const chosen=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(chosen.length!==needed){setStatus(definition.label+': select '+needed+' valid drawing object(s) first.');return;}
      if(definition.id==='dimangular'&&chosen.some(shape=>shape.type!=='line')){setStatus('DIMANGULAR requires two straight line entities.');return;}
      if(definition.id!=='dimangular'&&chosen.some(shape=>shape.type!=='circle'&&!(shape.type==='polyline'&&shape.bulges?.some(value=>Math.abs(value)>1e-12)))){setStatus(definition.label+': select a circle or circular arc.');return;}
      const locationOnly={...definition,steps:[{key:'location',prompt:definition.id==='dimangular'?'Specify angular dimension arc location':'Specify radial dimension line location',kind:'point' as const}]};
      aquaSessionRef.current=beginAquaCadCommand(locationOnly);
      commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus(locationOnly.steps[0].prompt);return;
    }
    if (definition?.id === 'select') {
      commandSessionRef.current = null;
      aquaSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus('Select objects by clicking, window or crossing selection.');
      render();
      return;
    }
    if (definition?.id === 'deselect') {
      selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[]},window.location.origin);
      setStatus('Selection cleared.');return;
    }
    if(definition?.id==='fence'||definition?.id==='lasso'){
      aquaSessionRef.current=beginAquaCadCommand(definition);
      commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      setStatus(definition.steps[0].prompt+' — press Enter to finish.');
      return;
    }
    if (definition?.id === 'measure' && args.length === 0) {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0].prompt);
      return;
    }
    if (definition?.id === 'layer') {
      if (args.length >= 2) {
        const action=args[0].toUpperCase(),name=args.slice(1).join(' ');
        const current=layersRef.current[name]??defaultLayerStyle();
        if(action==='NEW'){if(layersRef.current[name]){setStatus('Layer already exists: '+name);return;}layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
        else if(action==='SET'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Current layer: '+name);}
        else if(action==='ON'||action==='OFF'){layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='LOCK'||action==='UNLOCK'){layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='DELETE'){if(name==='0'){setStatus('The default layer 0 cannot be deleted.');return;}if(shapesRef.current.some(shape=>shape.layer===name)){setStatus('Move or delete entities on '+name+' before deleting the layer.');return;}delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
        else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE'){
          const [source,target]=name.split(',').map(value=>value.trim());
          if(!source||!target||!layersRef.current[source]||source==='0'){setStatus(action+' format: source-layer,target-layer (source must exist and cannot be 0).');return;}
          if(action!=='MERGE'&&layersRef.current[target]){setStatus('Target layer already exists: '+target);return;}
          if(!layersRef.current[target]&&action==='MERGE'){setStatus('Merge target layer does not exist: '+target);return;}
          const moved=shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape);
          if(action==='RENAME'||action==='TRANSLATE') {layersRef.current[target]=layersRef.current[source];delete layersRef.current[source];}
          else delete layersRef.current[source];
          if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(moved);setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
        else if(action==='WALK'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
        else if(action==='COLOR'){
          const [layerName,color]=args.slice(1).join(' ').split(',').map(value=>value.trim());
          if(!layerName||!/^#[0-9a-f]{6}$/i.test(color||'')){setStatus('LAYER COLOR format: LAYER COLOR layer-name,#RRGGBB.');return;}
          const layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,color};setStatus('Layer '+layerName+' colour updated.');
        }
        else if(['LINETYPE','LINEWEIGHT','TRANSPARENCY'].includes(action)){
          const [layerName,rawValue]=args.slice(1).join(' ').split(',').map(value=>value.trim()),layer=layersRef.current[layerName],value=Number(rawValue);
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          if(action==='LINETYPE'){
            const lineType=String(rawValue||'').toUpperCase();
            if(!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType)){setStatus('Unsupported linetype: '+lineType);return;}
            layersRef.current[layerName]={...layer,lineType:lineType as LayerStyle['lineType']};
          }else if(action==='LINEWEIGHT'){
            if(!Number.isFinite(value)||value<0||value>2.11){setStatus('LINEWEIGHT must be between 0 and 2.11 mm.');return;}
            layersRef.current[layerName]={...layer,lineWeightMm:value};
          }else{
            if(!Number.isFinite(value)||value<0||value>90){setStatus('TRANSPARENCY must be between 0 and 90%.');return;}
            layersRef.current[layerName]={...layer,transparency:value};
          }
          setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');
        }
        else if(action==='FREEZE'||action==='THAW'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,frozen:action==='FREEZE'};setStatus('Layer '+layerName+' '+action.toLowerCase()+'.');
        }
        else if(action==='PLOT'||action==='NOPLOT'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,plot:action==='PLOT'};setStatus('Layer '+layerName+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');
        }
        else setStatus('Layer action must be NEW, SET, ON, OFF, LOCK, UNLOCK, COLOR, LINETYPE, LINEWEIGHT, TRANSPARENCY, FREEZE, THAW, PLOT, NOPLOT or DELETE.');
        setLayerVersion(value=>value+1);
        targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([name,item])=>({name,...item})),currentLayer:activeLayerRef.current},window.location.origin);
        render();return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('LAYER: enter action and layer name.');return;
    }




    if(definition?.id==='osnap'){setObjectSnapEnabled(value=>!value);setStatus('Object snap mode toggled.');return;}
    if(definition?.id==='ortho'){setOrthoEnabled(value=>!value);setStatus('Ortho mode toggled.');return;}
    if(definition?.id==='polar'){setPolarEnabled(value=>!value);setStatus('Polar tracking toggled.');return;}
    if(definition?.id==='grid'){setGridVisible(value=>!value);setStatus('Grid display toggled.');return;}
    if(definition?.id==='snap'){setGridSnapEnabled(value=>!value);setStatus('Grid snap toggled.');return;}
    if(definition?.id==='dynmode'){setDynamicInputEnabled(value=>!value);setStatus('Dynamic input mode toggled.');return;}



    if(definition?.id==='units'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]},current=services.units??DEFAULT_CAD_UNITS_SETTINGS;
      if(action==='LIST'){setStatus('UNITS: '+current.displayUnits.toUpperCase()+' · linear precision '+current.linearPrecision+' · angular precision '+current.angularPrecision+'. Model storage remains metres.');return;}
      const unit=action.toLowerCase();
      if(!['m','mm','cm','ft'].includes(unit)){setStatus('UNITS format: UNITS M|MM|CM|FT [linear-precision] [angular-precision].');return;}
      const linear=args[1]===undefined?current.linearPrecision:Number(args[1]),angular=args[2]===undefined?current.angularPrecision:Number(args[2]);
      if(!Number.isInteger(linear)||linear<0||linear>8||!Number.isInteger(angular)||angular<0||angular>6){setStatus('UNITS precision values are out of range.');return;}
      const next={displayUnits:unit as 'm'|'mm'|'cm'|'ft',linearPrecision:linear,angularPrecision:angular};
      const dimensionStyle=services.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
      documentStoreRef.current={...documentStoreRef.current,services:{...services,units:next,dimensionStyle:{...dimensionStyle,suffix:unit==='m'?' m':unit==='mm'?' mm':unit==='cm'?' cm':' ft'}}};
      onSave(documentStoreRef.current);setStatus('Drawing units set to '+unit.toUpperCase()+'; internal geometry remains metres.');return;
    }

    if(definition?.id==='dimstyle'){
      const action=(args[0]||'LIST').toUpperCase(),value=args.slice(1).join(' ').trim(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]},style=services.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
      if(action==='LIST'){setStatus('DIMSTYLE: text '+style.textHeight+' m · arrows '+style.arrowSize+' m · precision '+style.precision+' · suffix "'+style.suffix+'".');return;}
      const number=Number(value);
      let nextStyle=style;
      if(action==='TEXTHEIGHT'&&Number.isFinite(number)&&number>0)nextStyle={...style,textHeight:number};
      else if(action==='ARROWSIZE'&&Number.isFinite(number)&&number>0)nextStyle={...style,arrowSize:number};
      else if(action==='PRECISION'&&Number.isInteger(number)&&number>=0&&number<=8)nextStyle={...style,precision:number};
      else if(action==='SUFFIX'&&value.length<=16)nextStyle={...style,suffix:value};
      else {setStatus('DIMSTYLE actions: LIST, TEXTHEIGHT positive-metres, ARROWSIZE positive-metres, PRECISION 0–8, SUFFIX text.');return;}
      documentStoreRef.current={...documentStoreRef.current,services:{...services,dimensionStyle:nextStyle}};
      onSave(documentStoreRef.current);setStatus('Dimension style '+action.toLowerCase()+' updated.');return;
    }

    if(definition?.id==='constraint'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      if(action==='LIST'){
        setStatus(services.constraints.length?services.constraints.map(item=>item.id+' '+item.kind.toUpperCase()).join(' · '):'No geometric constraints are defined.');
        return;
      }
      if(action==='CLEAR'){
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:[]}};
        onSave(documentStoreRef.current);setStatus('All parametric constraints cleared.');return;
      }
      if(action==='DELETE'){
        const id=args[1];if(!id||!services.constraints.some(item=>item.id===id)){setStatus('CONSTRAINT DELETE: constraint ID not found.');return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:services.constraints.filter(item=>item.id!==id)}};
        onSave(documentStoreRef.current);setStatus('Constraint '+id+' deleted.');return;
      }
      if(action==='SOLVE'){
        try{const next=applyDocumentConstraints(shapesRef.current,services.constraints);publish(next);setStatus('Parametric constraint solve completed ('+services.constraints.length+' constraints).');}
        catch(error){setStatus('Constraint solve failed: '+(error instanceof Error?error.message:String(error)));}
        return;
      }
      if(action!=='ADD'){setStatus('CONSTRAINT actions: ADD, LIST, DELETE, SOLVE, CLEAR.');return;}
      const kind=(args[1]||'').toUpperCase(),values=args.slice(2),id='constraint-'+crypto.randomUUID();
      const parsePointRef=(value:string)=>{if(!/^.+:\d+$/.test(value))throw new Error('Point references use entity-id:index, e.g. occt-id:0.');return value;};
      const unitFactor=cadUnitFactor((services.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits);
      const parseXY=(value:string)=>{const pair=value.split(',').map(Number);if(pair.length!==2||pair.some(n=>!Number.isFinite(n)))throw new Error('Fixed point coordinates must be x,y.');return{x:pair[0]*unitFactor,y:pair[1]*unitFactor};};
      let constraint:CadConstraint;
      try{
        if(['COINCIDENT','CONCENTRIC','HORIZONTAL','VERTICAL'].includes(kind)){
          if(values.length!==2)throw new Error(kind+' requires two point references.');
          constraint={id,kind:(kind==='CONCENTRIC'?'coincident':kind.toLowerCase()) as 'coincident'|'horizontal'|'vertical',a:parsePointRef(values[0]),b:parsePointRef(values[1])};
        }else if(kind==='FIXED'){
          if(values.length!==2)throw new Error('FIXED requires point-reference and x,y.');
          constraint={id,kind:'fixed',a:parsePointRef(values[0]),point:parseXY(values[1])};
        }else if(kind==='TANGENT'){
          if(values.length!==3)throw new Error('TANGENT requires circle-centre, line-start and line-end point references.');
          constraint={id,kind:'tangent',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2])};
        }else if(kind==='RADIUS'||kind==='DIAMETER'){
          if(values.length!==2)throw new Error(kind+' requires a circle centre reference and a value.');
          const amount=Number(values[1])*unitFactor;if(!Number.isFinite(amount)||amount<=0)throw new Error(kind+' must be positive.');
          constraint={id,kind:'radius',a:parsePointRef(values[0]),value:kind==='DIAMETER'?amount/2:amount};
        }else if(kind==='DISTANCE'||kind==='ANGLE'){
          if(values.length!==3)throw new Error(kind+' requires two point references and a value.');
          const value=Number(values[2]);if(!Number.isFinite(value)||(kind==='DISTANCE'&&value<0))throw new Error(kind+' value must be finite and valid.');
          constraint=kind==='DISTANCE'?{id,kind:'distance',a:parsePointRef(values[0]),b:parsePointRef(values[1]),value:value*unitFactor}:{id,kind:'angle',a:parsePointRef(values[0]),b:parsePointRef(values[1]),degrees:value};
        }else if(['PARALLEL','PERPENDICULAR','EQUAL'].includes(kind)){
          if(values.length!==4)throw new Error(kind+' requires four point references defining two segments.');
          constraint={id,kind:kind.toLowerCase() as 'parallel'|'perpendicular'|'equal',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2]),d:parsePointRef(values[3])};
        }else throw new Error('Supported constraints: COINCIDENT, CONCENTRIC, HORIZONTAL, VERTICAL, FIXED, DISTANCE, RADIUS, DIAMETER, ANGLE, PARALLEL, PERPENDICULAR, EQUAL, TANGENT.');
        const nextConstraints=[...services.constraints,constraint];
        applyDocumentConstraints(shapesRef.current,nextConstraints);
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:nextConstraints}};
        publish(shapesRef.current);
        setStatus(kind+' constraint applied and saved as '+id+'.');
      }catch(error){setStatus('CONSTRAINT '+kind+': '+(error instanceof Error?error.message:String(error)));}
      return;
    }

    if(definition?.id==='layout'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const name=args.slice(1).join(' ').trim();
      if(action==='LIST'){
        setStatus(services.layouts.length?services.layouts.map(item=>(item.id===services.activeLayoutId?'* ':'')+item.name+' ('+item.sheet+' '+item.orientation+')').join(' · '):'No paper layouts. Use LAYOUT NEW name [A4|A3|A2|A1|A0].');
        return;
      }
      if(action==='NEW'){
        const sheetToken=(args.find(value=>/^A[0-4]$/i.test(value))||'A3').toUpperCase() as 'A4'|'A3'|'A2'|'A1'|'A0';
        const layoutName=args.slice(1).filter(value=>!/^A[0-4]$/i.test(value)).join(' ').trim()||'Layout '+(services.layouts.length+1);
        const id='layout-'+crypto.randomUUID(),layout=createDefaultCadPaperLayout(id,layoutName,sheetToken);
        const next=upsertPaperLayout(services,layout);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:id}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+layoutName+' created on '+sheetToken+' sheet.');return;
      }
      const target=services.layouts.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      if(action==='SET'){
        if(!target){setStatus('LAYOUT SET: layout not found: '+name);return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,activeLayoutId:target.id}};
        onSave(documentStoreRef.current);setStatus('Active paper layout: '+target.name+'.');return;
      }
      if(action==='DELETE'){
        if(!target){setStatus('LAYOUT DELETE: layout not found: '+name);return;}
        const next=removePaperLayout(services,target.id);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:services.activeLayoutId===target.id?(next.layouts[0]?.id):services.activeLayoutId}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+target.name+' deleted.');return;
      }
      if(action==='ADDVIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT ADDVIEWPORT format: ADDVIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,scale.');return;}
        const viewport={id:'viewport-'+crypto.randomUUID(),name:'Viewport '+(layout.viewports.length+1),xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],center:{x:0,y:0},scale:values[4],rotationDeg:0,locked:true,visible:true};
        const next=upsertPaperLayout(services,{...layout,viewports:[...layout.viewports,viewport]});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport '+viewport.name+' added to '+layout.name+'.');return;
      }
      if(action==='DELETEVIEWPORT'){
        const [layoutName,viewportId]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT DELETEVIEWPORT requires a valid layout name and viewport ID.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.filter(item=>item.id!==viewportId)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport removed from '+layout.name+'.');return;
      }
      if(action==='VIEWPORTSCALE'){
        const [layoutName,viewportId,rawScale]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),scale=Number(rawScale);
        if(!layout||!Number.isFinite(scale)||scale<=0||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT VIEWPORTSCALE format: VIEWPORTSCALE layout-name|viewport-id|positive-scale.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.map(item=>item.id===viewportId?{...item,scale}:item)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Viewport scale updated.');return;
      }
      if(action==='PREVIEW'){
        const requested=args.slice(1).join(' ').trim(),layout=services.layouts.find(item=>item.id===requested||item.name.toLowerCase()===requested.toLowerCase())??services.layouts.find(item=>item.id===services.activeLayoutId)??services.layouts[0];
        if(!layout){setStatus('LAYOUT PREVIEW: create a paper layout first.');return;}
        const entities=toCadPlotEntities(shapesRef.current),all=entities.flatMap(entity=>entity.points),minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10,minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
        const radius=entities.reduce((value,entity)=>Math.max(value,entity.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
        const previewLayout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
        const styles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        const svg=renderCadLayoutSvg(previewLayout,entities,createPlotSettings(previewLayout,'SVG',{fitToPage:true}),styles),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        const popup=targetWindow.open(url,'_blank');
        if(!popup){URL.revokeObjectURL(url);setStatus('LAYOUT PREVIEW was blocked by the browser. Allow pop-ups for this workspace and retry.');return;}
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),60000);setStatus('Paper-space preview opened for '+layout.name+'.');return;
      }
      if(action==='TITLE'){
        const [layoutName,title,project,drawnBy,drawingNumber,revision]=args.slice(1).join(' ').split('|').map(value=>value.trim());
        const layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!title||!project){setStatus('LAYOUT TITLE format: TITLE layout-name|title|project|drawn-by|drawing-number|revision.');return;}
        const updated={...layout,titleBlock:{title,project,drawnBy:drawnBy??'',drawingNumber:drawingNumber??'',revision:revision??'A'}};
        const next=upsertPaperLayout(services,updated);documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Title block saved for '+layout.name+'.');return;
      }
      if(action==='VIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        const values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT VIEWPORT format: VIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,model-units-per-paper-mm.');return;}
        const viewport=layout.viewports[0];
        if(!viewport){setStatus('Selected layout has no viewport to edit.');return;}
        const updated={...layout,viewports:[{...viewport,xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],scale:values[4]}]};
        const next=upsertPaperLayout(services,updated);
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Viewport geometry and scale updated for '+layout.name+'.');return;
      }
      setStatus('LAYOUT actions: LIST, NEW, SET, DELETE, VIEWPORT, ADDVIEWPORT, DELETEVIEWPORT, VIEWPORTSCALE, TITLE, PREVIEW.');return;
    }

    if(definition?.id==='xref'){
      const action=(args[0]||'').toUpperCase(),name=args.slice(1).join(' ').trim();
      const services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const existing=services.xrefs.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      const persistBlocks=()=>{documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([key,entities])=>[key,entities.map(entity=>({...entity,points:entity.points.map(point=>({...point}))}))]))};};
      const openDxfPicker=(replace?:CadXref,transform?:{insertion:Occt2DPoint;scale:number;rotationDeg:number})=>{
        const picker=targetWindow.document.createElement('input');picker.type='file';picker.accept='.dxf,.DXF,application/dxf,text/plain';picker.style.display='none';
        picker.onchange=async()=>{
          const file=picker.files?.[0];picker.remove();if(!file)return;
          try{
            const imported=importDraftingDxf(await file.text());
            if(!imported.shapes.length)throw new Error('The selected DXF contains no supported model-space geometry.');
            const xref:CadXref=replace?{...replace,source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,...(transform?{insertion:transform.insertion,scale:{x:transform.scale,y:transform.scale},rotationDeg:transform.rotationDeg}:{})}:{id:'xref-'+crypto.randomUUID(),name:file.name.replace(/\.dxf$/i,''),source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,visible:true,locked:false,insertion:transform?.insertion??{x:0,y:0},scale:{x:transform?.scale??1,y:transform?.scale??1},rotationDeg:transform?.rotationDeg??0};
            const metresPerUnit=imported.metresPerDrawingUnit??1;
            const sourceShapes=imported.shapes.map(shape=>({...shape,points:shape.points.map(point=>({x:point.x*metresPerUnit,y:point.y*metresPerUnit})),...(shape.radius!==undefined?{radius:shape.radius*metresPerUnit}:{}),...(shape.ellipse?{ellipse:{...shape.ellipse,center:{x:shape.ellipse.center.x*metresPerUnit,y:shape.ellipse.center.y*metresPerUnit},majorRadius:shape.ellipse.majorRadius*metresPerUnit,minorRadius:shape.ellipse.minorRadius*metresPerUnit}}:{})})) as Shape[];
            sourceShapes.push(...imported.annotations.flatMap(annotation=>xrefAnnotationShapes(annotation)));
            blocksRef.current['__XREF__'+xref.id]=sourceShapes;
            const transformed=sourceShapes.map(shape=>transformXrefShape(shape,xref));
            const nextServices=attachExternalReference({...services,xrefs:services.xrefs.filter(item=>item.id!==xref.id)},xref);
            documentStoreRef.current={...documentStoreRef.current,services:nextServices};
            persistBlocks();
            publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(xref.id+':')),...transformed]);
            for(const layer of imported.layers)if(!layersRef.current[layer.name])layersRef.current[layer.name]={...defaultLayerStyle(),color:layer.color,lineType:layer.lineType as LayerStyle['lineType'],lineWeightMm:layer.lineWeightMm,visible:layer.visible,locked:layer.locked,plot:layer.plot};
            setLayerVersion(value=>value+1);onSave(documentStoreRef.current);
            setStatus('XREF '+(replace?'reloaded':'attached')+': '+xref.name+' · '+transformed.length+' entities'+(imported.warnings.length?' · '+imported.warnings.length+' DXF warning(s)':'')+'.');
          }catch(error){setStatus('XREF attach/reload failed: '+(error instanceof Error?error.message:String(error)));}
        };
        targetWindow.document.body.appendChild(picker);picker.click();
      };
      if(action==='ATTACH'){
        const rawPosition=args[1]??'0,0',position=rawPosition.split(',').map(Number),scale=Number(args[2]??1),rotationDeg=Number(args[3]??0);
        if(position.length!==2||position.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotationDeg)){setStatus('XREF ATTACH format: ATTACH [x,y] [positive-scale] [rotation-degrees].');return;}
        openDxfPicker(undefined,{insertion:{x:position[0]*cadUnitFactor((services.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits),y:position[1]*cadUnitFactor((services.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits)},scale,rotationDeg});return;
      }
      if(action==='RELOAD'){
        if(!existing){setStatus('XREF RELOAD: reference not found.');return;}
        openDxfPicker(existing);return;
      }
      if(action==='LIST'){
        setStatus(services.xrefs.length?services.xrefs.map(item=>item.name+' ['+item.status+'] '+(item.visible?'visible':'hidden')+' '+(item.locked?'locked':'unlocked')).join(' · '):'No external references attached.');
        return;
      }
      if(!existing){setStatus('XREF: specify ATTACH, RELOAD, LIST, SHOW, HIDE, LOCK, UNLOCK, UNLOAD or DETACH and a reference name.');return;}
      if(action==='UNLOAD'||action==='HIDE'){
        const next=setExternalReferenceState(services,existing.id,{visible:false});
        documentStoreRef.current={...documentStoreRef.current,services:next};
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' hidden from model space.');return;
      }
      if(action==='SHOW'){
        const source=blocksRef.current['__XREF__'+existing.id]??[];
        if(!source.length){setStatus('XREF source geometry is unavailable; use XREF RELOAD.');return;}
        const visible=setExternalReferenceState(services,existing.id,{visible:true});
        documentStoreRef.current={...documentStoreRef.current,services:visible};
        publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')),...source.map(shape=>transformXrefShape(shape,existing))]);
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' shown.');return;
      }
      if(action==='LOCK'||action==='UNLOCK'){
        documentStoreRef.current={...documentStoreRef.current,services:setExternalReferenceState(services,existing.id,{locked:action==='LOCK'})};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' '+(action==='LOCK'?'locked':'unlocked')+'.');return;
      }
      if(action==='DETACH'){
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        delete blocksRef.current['__XREF__'+existing.id];persistBlocks();
        documentStoreRef.current={...documentStoreRef.current,services:detachExternalReference(services,existing.id)};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' detached.');return;
      }
      setStatus('XREF action not supported: '+action+'.');return;
    }

    if (definition?.id === 'block') {
      if(args.length){
        const name=args.join(' ').trim();
        if(!name||!selected.length){setStatus('BLOCK: select geometry, then enter BLOCK name.');return;}
        blocksRef.current[name]=shapesRef.current.filter(shape=>selected.includes(shape.id)).map(shape=>({...shape,points:shape.points.map(point=>({...point}))}));
        documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
        targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
        setStatus('Project block definition requested: '+name+' ('+blocksRef.current[name].length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    if (definition?.id === 'insert') {
      if(args.length){
        const name=args[0],coord=(args[1]||'').split(',').map(Number),scale=Number(args[2]??1),rotation=Number(args[3]??0);
        if(coord.length!==2||coord.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT format: name x,y [scale] [rotation-degrees].');return;}
        const source=blocksRef.current[name];
        if(!source){
          targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion:{x:coord[0],y:coord[1]},scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
          setStatus('Requested saved project block '+name+' for insertion.');return;
        }
        const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},{x:coord[0],y:coord[1]},scale,rotation));
        publish([...shapesRef.current,...inserted]);setStatus('Inserted block '+name+' ('+inserted.length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    // All modify commands use the same staged interpreter and command-session
    // lifecycle. TRIM transfers only its final geometry pick to the edit executor
    // after the interpreter has completed both selection stages.
    const interpreterEdits=['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','erase','join','explode'];
    if(definition&&interpreterEdits.includes(definition.id)){
      if(lockedSelected.length){setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', '));return;}
      // Seed the preselected objects exactly once. The same session owns
      // the subsequent point prompts and final OCCT geometry transaction.
      let session=beginAquaCadCommand(definition);
      let seededComplete=false;
      if(selected.length&&definition.steps[0]?.kind==='selection'){
        const seedIds=definition.id==='trim'||definition.id==='extend'?selected.slice(0,1):selected;
        const seeded=advanceAquaCadCommand(session,seedIds.join(','));
        if(seeded.status==='prompt')session=seeded.session;
        else if(seeded.status==='complete')seededComplete=true;
        else if(seeded.status==='error'){setStatus(seeded.message);return;}
      }
      aquaSessionRef.current=session;commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      if(seededComplete){advanceDrawingCommand('ENTER');return;}
      setStatus(session.prompt+(session.command.steps[session.stepIndex]?.kind==='selection'?' — select objects, then press Enter':'.'));
      return;
    }
    if (definition?.category === 'draw' || definition?.category === 'annotate') {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0]?.prompt ?? definition.description);
      return;
    }
    if (definition?.id === 'select') { panModeRef.current=false; aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('SELECT: click an object or drag a window/crossing selection.');return; }
    if (definition?.id === 'pan') { panModeRef.current=true; toolRef.current='select';setTool('select');setStatus('PAN active: drag with the left mouse button or touch. Press Escape to exit.');return; }
    if (editCommand === 'JOIN' || editCommand === 'EXPLODE' || editCommand === 'J' || editCommand === 'X') {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (editCommand === 'JOIN' || editCommand === 'J') {
        try { if(selected.length<2) throw new Error('JOIN requires at least two selected connected lines or polylines.'); const next=joinDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('JOIN completed: selected curves combined into one polyline.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      } else {
        try { if(!selected.length) throw new Error('EXPLODE requires selected drawing entities.'); const next=explodeDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('EXPLODE completed: compound entities separated into editable components.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      }
      render();return;
    }
    if (editCommand === 'ERASE' || editCommand === 'DELETE' || editCommand === 'E') {
      if (lockedSelected.length) { setStatus('Cannot erase entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus('ERASE: select drawing objects first.'); return; }
      publish(eraseDraftEntities(shapesRef.current, selected).map(entity => ({...entity,points:[...entity.points]})) as Shape[]);
      selectedIdsRef.current.clear(); setSelectionVersion(value=>value+1); setStatus('Erased '+selected.length+' drawing object(s).'); return;
    }
    if (['MOVE','M','COPY','CO','ROTATE','RO','MIRROR','MI','SCALE','SC','OFFSET','O','TRIM','TR','EXTEND','EX','ARRAY','ARRAYRECT','POLARARRAY','PATHARRAY','FILLET','CHAMFER','STRETCH','S'].includes(editCommand)) {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus(editCommand+': select drawing objects first, then run the command.'); return; }
      const operation = ({M:'MOVE',CO:'COPY',RO:'ROTATE',MI:'MIRROR',SC:'SCALE',O:'OFFSET',TR:'TRIM',EX:'EXTEND',ARRAYRECT:'ARRAY',S:'STRETCH'} as Record<string,string>)[editCommand] || editCommand;
      if (operation === 'TRIM' || operation === 'EXTEND') {
        if (selected.length < 2) { setStatus(operation+': select a boundary and a target entity first.'); return; }
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': click the portion of the target to '+(operation==='TRIM'?'remove':'extend')+'.');
      } else if (operation === 'OFFSET') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('OFFSET: enter a positive distance in the dynamic input field.');
      } else if (operation === 'ARRAY') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.');
      } else {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': specify '+(operation==='MIRROR'?'first point of mirror axis':'base point')+'.');
      }
      setDynamicEntry('');
      return;
    }
    const spec = resolveOcctCommand(input);
    if (spec) { setActiveTool(spec.id === 'rectangle' ? 'rect' : spec.id); return; }
    if (command === 'U' || command === 'UNDO') {
      const nextStore = undoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Undo completed.');
      } else setStatus('Nothing to undo.');
      return;
    }
    if (command === 'REDO') {
      const nextStore = redoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Redo completed.');
      } else setStatus('Nothing to redo.');
      return;
    }
    if (command === 'PLOT') {
      const device=(args[0]||'PDF').toUpperCase();
      if(device!=='PDF'&&device!=='SVG'){setStatus('PLOT: choose PDF or SVG.');return;}
      try {
        const currentServices=documentStoreRef.current.services;
        const savedLayout=currentServices?(currentServices.layouts.find(item=>item.id===currentServices.activeLayoutId)??currentServices.layouts[0]):undefined;
        let layout=savedLayout??createDefaultCadPaperLayout();
        if(!savedLayout){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
          const all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(p=>p.x)):0,maxX=all.length?Math.max(...all.map(p=>p.x)):10;
          const minY=all.length?Math.min(...all.map(p=>p.y)):0,maxY=all.length?Math.max(...all.map(p=>p.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0);
          const width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          const viewport=layout.viewports[0];
          const scale=fitViewportScale(width,height,viewport.widthMm,viewport.heightMm);
          layout={...layout,viewports:[{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale}]};
        }
        const entities=toCadPlotEntities(shapesRef.current);
        const layerStyles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        let services=currentServices??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
        if(!savedLayout)services=upsertPaperLayout(services,layout);
        const savedSettings=services.plotSettings.find(item=>item.layoutId===layout.id);
        const options=args.slice(1).map(value=>value.toUpperCase());
        const settingsBase=savedSettings?{...savedSettings,device:device as 'PDF'|'SVG'}:createPlotSettings(layout,device as 'PDF'|'SVG');
        const settings={...settingsBase,monochrome:options.includes('MONOCHROME')?true:settingsBase.monochrome,lineweights:options.includes('NOLINEWEIGHTS')?false:settingsBase.lineweights,fitToPage:options.includes('FIT')?true:settingsBase.fitToPage};
        if(settings.fitToPage){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-')),all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10;
          const minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          layout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
          services=upsertPaperLayout(services,layout);
        }
        services={...services,plotSettings:[...services.plotSettings.filter(item=>item.layoutId!==layout.id),settings]};
        documentStoreRef.current={...documentStoreRef.current,services};
        const bytes=device==='PDF'?renderCadLayoutPdf(layout,entities,settings,layerStyles):new TextEncoder().encode(renderCadLayoutSvg(layout,entities,settings,layerStyles));
        const mime=device==='PDF'?'application/pdf':'image/svg+xml';
        const blob=new Blob([bytes],{type:mime});
        const url=URL.createObjectURL(blob);
        const link=targetWindow.document.createElement('a');
        link.href=url;link.download='aquacad-'+layout.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+device.toLowerCase();
        targetWindow.document.body.appendChild(link);link.click();link.remove();
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),1500);
        onSave(documentStoreRef.current);
        setStatus('PLOT: '+device+' sheet exported at paper scale 1:1 ('+entities.length+' model entities).');
      } catch(error){setStatus('PLOT failed: '+(error instanceof Error?error.message:String(error)));}
      return;
    }
    if (command === 'QSAVE' || command === 'SAVE') { onSave(documentStoreRef.current); setStatus('Project save requested with OCCT document and edit history.'); return; }
    if (command === 'NEW') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('New drawing started; linked water-network geometry retained.'); return;
    }
    if (command === 'ERASE' || command === 'DELETE') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('Drawing entities cleared.'); return;
    }
    if ((command === 'ZOOM' || command === 'ZOOMEXTENTS') && ['E', 'A'].includes((args[0] || 'E').toUpperCase())) {
      const canvas = canvasRef.current;
      viewRef.current = fitViewToShapes(shapesRef.current as CanvasShape[], canvas?.clientWidth || 800, canvas?.clientHeight || 600);
      setStatus('Zoom extents applied.'); setSelectionVersion(value => value + 1); return;
    }
    if (command === 'POLYGON') {
      const sides=Number(args[0]);
      const centerMatch=(args[1]||'').match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
      const unitFactor=cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits);
      const radius=Number(args[2])*unitFactor;
      const mode=(args[3]||'INSCRIBED').toUpperCase();
      if(!centerMatch||!['INSCRIBED','CIRCUMSCRIBED'].includes(mode)){
        setStatus('POLYGON: enter sides centre-x,centre-y radius [INSCRIBED|CIRCUMSCRIBED].');return;
      }
      try {
        const polygon=createRegularPolygon({x:Number(centerMatch[1])*unitFactor,y:Number(centerMatch[2])*unitFactor},radius,sides,mode.toLowerCase() as 'inscribed'|'circumscribed');
        publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'polyline',points:[...polygon.points],layer:activeLayerRef.current,closed:true}]);
        setStatus('Regular '+sides+'-sided '+mode.toLowerCase()+' polygon created in the active layer.');
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      return;
    }
    if (command === 'MEASURE' || command === 'DIST') {
      const parsePoint = (value: string): Occt2DPoint | null => {
        const match = value.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (!match) return null;
        const point = { x: Number(match[1]), y: Number(match[2]) };
        return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
      };
      const unitFactor=cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits),rawA=parsePoint(args[0]||''),rawB=parsePoint(args[1]||''),a=rawA?{x:rawA.x*unitFactor,y:rawA.y*unitFactor}:null,b=rawB?{x:rawB.x*unitFactor,y:rawB.y*unitFactor}:null,unit=(documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS);
      if(!a||!b){setStatus('MEASURE: enter two points as x,y x,y ('+unit.displayUnits.toUpperCase()+').');return;}
      const result=measureDraftPoints(a,b),factor=1/unitFactor;
      setStatus('Distance: '+(result.distance*factor).toFixed(unit.linearPrecision)+' '+unit.displayUnits+' · ΔX '+(result.deltaX*factor).toFixed(unit.linearPrecision)+' '+unit.displayUnits+' · ΔY '+(result.deltaY*factor).toFixed(unit.linearPrecision)+' '+unit.displayUnits+' · Angle '+result.angleDegrees.toFixed(unit.angularPrecision)+'°');
      return;
    }
    if (command === 'AREA') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('AREA: select a closed rectangle, circle or closed polyline first.');return;}
      const areas=entities.map(entity=>calculateDraftArea(entity));
      if(areas.some(area=>area===null)){setStatus('AREA: selection contains an open or unsupported boundary.');return;}
      const total=(areas as number[]).reduce((sum,area)=>sum+area,0);
      const unitFactor=cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits),unit=(documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS);
      setStatus('Area: '+(total/(unitFactor*unitFactor)).toFixed(unit.linearPrecision)+' '+unit.displayUnits+'² · '+entities.length+' closed object(s).');
      return;
    }
    if (command === 'LIST') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('LIST: select drawing objects first.');return;}
      const unitFactor=cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits),unit=(documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS);
      setStatus(entities.map(entity=>entity.type.toUpperCase()+' · layer '+entity.layer+' · '+entity.points.length+' point(s) · '+(calculateDraftLength(entity)/unitFactor).toFixed(unit.linearPrecision)+' '+unit.displayUnits).join(' | '));
      return;
    }
    setStatus(definition
      ? definition.label + ': registered command workflow; OCCT operation is not implemented yet.'
      : 'Unknown command: ' + name);
  }, [onSave, onShapesChange, publish, setActiveTool]);

  useEffect(() => {
    let cancelled = false;
    setStatus('Initializing Open CASCADE WebAssembly kernel…');
    void getOcctWorker().then(() => {
      if (!cancelled) {
        setKernelReady(true);
        setStatus('OCCT kernel ready; 2D drafting commands are available.');
      }
    }).catch(error => {
      if (!cancelled) setStatus('OCCT worker initialization failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const handleShortcut=(event:KeyboardEvent,syncParent:boolean)=>{
      if(event.target instanceof HTMLCanvasElement) return;
      if(event.key==='F8'){
        event.preventDefault();event.stopPropagation();
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else if(event.key==='F10'){
        event.preventDefault();event.stopPropagation();
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
    };
    const inViewport=(event:KeyboardEvent)=>handleShortcut(event,true);
    const inHostPage=(event:KeyboardEvent)=>handleShortcut(event,false);
    targetWindow.addEventListener('keydown',inViewport,true);
    if(targetWindow!==window) window.addEventListener('keydown',inHostPage,true);
    return ()=>{
      targetWindow.removeEventListener('keydown',inViewport,true);
      if(targetWindow!==window) window.removeEventListener('keydown',inHostPage,true);
    };
  },[targetWindow,orthoEnabled,polarEnabled]);

  useEffect(() => {
    const host=targetWindow as Window & {
      __AQUACAD_OCCT_EXECUTE__?: (command:string)=>void;
      __AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void;
    };
    const executeFromHost=(command:string)=>execute(command);
    const pointerFromHost=(phase:string,x:number,y:number,button=0,deltaY=0,modifiers:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean}={})=>{
      const canvas=canvasRef.current;if(!canvas)return;
      const rect=canvas.getBoundingClientRect();
      const event={
        clientX:rect.left+Math.max(0,Math.min(1,x))*rect.width,
        clientY:rect.top+Math.max(0,Math.min(1,y))*rect.height,
        button,pointerId:1,currentTarget:canvas,deltaY,shiftKey:Boolean(modifiers.shiftKey),ctrlKey:Boolean(modifiers.ctrlKey),altKey:Boolean(modifiers.altKey),metaKey:Boolean(modifiers.metaKey),
        preventDefault:()=>{},stopPropagation:()=>{},
      };
      if(phase==='pointerdown') nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointermove') nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
      else if(phase==='pointerup') nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointercancel') nativeCanvasHandlersRef.current.pointerCancel();
      else if(phase==='wheel') nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    };
    host.__AQUACAD_OCCT_EXECUTE__=executeFromHost;
    host.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const parentHost=targetWindow.parent as Window & {__AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void};
    parentHost.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const listener = (event: MessageEvent) => {
      if (event.origin !== targetWindow.location.origin) return;
      const data = event.data;
      if (data?.type === 'AQUACAD_CADCRAFT_COMMAND') { const commandText=String(data.text||''); execute(commandText); }
      if (data?.type === 'AQUACAD_ENGINE_SYNC' && Array.isArray(data.shapes)) {
        const incoming = data.shapes as Shape[];
        // The parent broadcasts after every viewport edit. Do not reset the
        // transaction history when the incoming document is byte-for-byte the
        // same drawing; doing so would silently disable Undo/Redo after save sync.
        const stableDocumentKey=(items:Shape[])=>JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)));
        const currentDrawing=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
        const incomingDrawing=incoming.filter(shape=>!shape.id.startsWith('water-'));
        const documentChanged=stableDocumentKey(incoming)!==stableDocumentKey(shapesRef.current);
        const drawingChanged=stableDocumentKey(incomingDrawing)!==stableDocumentKey(currentDrawing);
        if (documentChanged) {
          shapesRef.current = incoming;
          documentStoreRef.current = createOcct2DDocumentStore(incoming);
        }
        if (typeof data.currentLayer === 'string' && data.currentLayer.trim()) activeLayerRef.current = data.currentLayer;
        if (Array.isArray(data.layers)) {
          const nextLayers:Record<string,LayerStyle>={};
          for (const item of data.layers as Array<{name?:string;visible?:boolean;locked?:boolean;color?:string;lineType?:string;lineWeightMm?:number;transparency?:number;plot?:boolean;frozen?:boolean}>) {
            const name=String(item.name||'').trim(); if(!name) continue;
            const base=defaultLayerStyle();
            const lineTypes=['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'];
            const lineType=lineTypes.includes(String(item.lineType||'').toUpperCase())?String(item.lineType).toUpperCase() as LayerStyle['lineType']:'CONTINUOUS';
            nextLayers[name]={visible:item.visible!==false,locked:Boolean(item.locked),color:/^#[0-9a-f]{6}$/i.test(String(item.color||''))?String(item.color):base.color,lineType,lineWeightMm:Number.isFinite(item.lineWeightMm)?Math.max(0,Math.min(2.11,Number(item.lineWeightMm))):base.lineWeightMm,transparency:Number.isFinite(item.transparency)?Math.max(0,Math.min(90,Number(item.transparency))):0,plot:item.plot!==false,frozen:Boolean(item.frozen)};
          }
          layersRef.current={...nextLayers,'0':nextLayers['0']??defaultLayerStyle()};
          setLayerVersion(value=>value+1);
        }
        if (Array.isArray(data.selectedIds)) {
          selectedIdsRef.current = new Set(data.selectedIds.filter((id: unknown): id is string => typeof id === 'string'));
          setSelectionVersion(value => value + 1);
        }
        const settings = data.settings || {};
        if (typeof settings.GRID === 'boolean') setGridVisible(settings.GRID);
        if (typeof settings.OSNAP === 'boolean') setObjectSnapEnabled(settings.OSNAP);
        if (typeof settings.SNAP === 'boolean') setGridSnapEnabled(settings.SNAP);
        if (typeof settings.ORTHO === 'boolean') setOrthoEnabled(settings.ORTHO);
        if (typeof settings.POLAR === 'boolean') setPolarEnabled(settings.POLAR);
        // Parent-to-viewport synchronization is often repeated after parent renders.
        // Only publish back when the actual user drawing changed; otherwise this
        // callback creates a new parent array, retriggers AQUACAD_ENGINE_SYNC and
        // can enter a React update-depth loop that blocks command dispatch.
        if (drawingChanged) onShapesChange(incomingDrawing);
      }
      if (data?.type === 'AQUACAD_SETTING') {
        if (data.key === 'GRID') { setGridVisible(Boolean(data.value)); setStatus(data.value ? 'Grid enabled.' : 'Grid hidden.'); }
        if (data.key === 'OSNAP') setObjectSnapEnabled(Boolean(data.value));
        if (data.key === 'SNAP') setGridSnapEnabled(Boolean(data.value));
        if (data.key === 'ORTHO') setOrthoEnabled(Boolean(data.value));
        if (data.key === 'POLAR') setPolarEnabled(Boolean(data.value));
        if (data.key === 'DYNINPUT') setDynamicInputEnabled(Boolean(data.value));
      }
    };
    targetWindow.addEventListener('message', listener);
    // Listener registration must not reset the active command prompt/status.
    return () => { targetWindow.removeEventListener('message', listener); if(host.__AQUACAD_OCCT_EXECUTE__===executeFromHost) delete host.__AQUACAD_OCCT_EXECUTE__; if(host.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete host.__AQUACAD_OCCT_POINTER__; if(parentHost.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete parentHost.__AQUACAD_OCCT_POINTER__; };
  }, [execute, onShapesChange, targetWindow]);

  // Keep the OCCT model/document in sync when the host imports or replaces
  // drawing entities (for example, from DXF), while avoiding duplicate history
  // entries for changes already committed by this viewport.
  useEffect(() => {
    const current = shapesRef.current.filter(shape => !shape.id.startsWith('water-'));
    if (JSON.stringify(current) === JSON.stringify(initialShapes)) return;
    const waterEntities = shapesRef.current.filter(shape => shape.id.startsWith('water-'));
    const next = [...waterEntities, ...initialShapes];
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, initialShapes);
    shapesRef.current = next;
    selectedIdsRef.current = new Set([...selectedIdsRef.current].filter(id => next.some(shape => shape.id === id)));
    setSelectionVersion(value => value + 1);
    render();
  }, [initialShapes]);

  useEffect(() => {
    let cancelled = false;
    let nextRelease: (() => Promise<void>) | null = null;
    const entities = shapesRef.current.filter(shape => layersRef.current[shape.layer]?.visible !== false).map(toOcctEntity).filter((item): item is Occt2DEntity => item !== null);
    if (!entities.length) {
      pathsRef.current = [];
      setGeometryReady(true);
      void geometryReleaseRef.current?.();
      geometryReleaseRef.current = null;
      return;
    }
    setGeometryReady(false);
    void buildOcct2DGeometry(entities).then(async geometry => {
      if (cancelled) { await geometry.release(); return; }
      nextRelease = geometry.release;
      const previous = geometryReleaseRef.current;
      geometryReleaseRef.current = geometry.release;
      pathsRef.current = geometry.edgePaths.map(path => [...path]);
      setGeometryReady(true);
      if (previous) await previous();
      // A geometry rebuild can finish after a user command. Do not overwrite
      // the command's completion/prompt status with this background diagnostic.
    }).catch(error => {
      if (!cancelled) setStatus('OCCT geometry error: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; void nextRelease; };
  }, [initialShapes, layerVersion]);

  const worldToScreen = (point: Occt2DPoint, width: number, height: number) => worldToCanvas(point, width, height, viewRef.current);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#85898D'; ctx.fillRect(0, 0, width, height);
    const topLeft = canvasToWorld({ x: 0, y: 0 }, width, height, viewRef.current);
    const bottomRight = canvasToWorld({ x: width, y: height }, width, height, viewRef.current);
    const lowerX = Math.min(topLeft.x, bottomRight.x), upperX = Math.max(topLeft.x, bottomRight.x);
    const lowerY = Math.min(topLeft.y, bottomRight.y), upperY = Math.max(topLeft.y, bottomRight.y);
    const grid = adaptiveGrid(viewRef.current.scale);
    const drawGrid = (step: number, color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      const startX = Math.floor(lowerX / step) * step, endX = Math.ceil(upperX / step) * step;
      const startY = Math.floor(lowerY / step) * step, endY = Math.ceil(upperY / step) * step;
      for (let x = startX, count = 0; x <= endX && count < 600; x += step, count++) {
        const sx = worldToScreen({ x, y: 0 }, width, height).x; ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
      }
      for (let y = startY, count = 0; y <= endY && count < 600; y += step, count++) {
        const sy = worldToScreen({ x: 0, y }, width, height).y; ctx.moveTo(0, sy); ctx.lineTo(width, sy);
      }
      ctx.stroke();
    };
    if (gridVisible) {
      drawGrid(grid.minor, '#AEB6BC', 0.55);
      drawGrid(grid.major, '#D5D9DC', 1);
    }
    const origin = worldToScreen({ x: 0, y: 0 }, width, height);
    ctx.strokeStyle = '#D65A5A'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(width, origin.y); ctx.stroke();
    ctx.strokeStyle = '#4A9B74'; ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, height); ctx.stroke();
    ctx.strokeStyle = '#152C3A'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    for (const path of pathsRef.current) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(path[0], width, height); ctx.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) { const point = worldToScreen(path[i], width, height); ctx.lineTo(point.x, point.y); }
      ctx.stroke();
    }
    for (const shape of shapesRef.current) {
      const layerStyle=layersRef.current[shape.layer];
      if (layerStyle?.visible === false || layerStyle?.frozen) continue;
      const selected = selectedIdsRef.current.has(shape.id);
      ctx.save();
      ctx.strokeStyle = selected ? '#FFB000' : (layersRef.current[shape.layer]?.color || '#152C3A');
      ctx.lineWidth = selected ? 2.6 : cadLayerStrokeWidth(layerStyle?.lineWeightMm ?? 0.18);
      ctx.globalAlpha = selected ? 1 : cadLayerOpacity(layerStyle?.transparency ?? 0);
      ctx.setLineDash(selected ? [] : cadLayerDashPattern(layerStyle?.lineType ?? 'CONTINUOUS',viewRef.current.scale));
      ctx.beginPath();
      if (shape.type === 'circle' && shape.points[0] && Number.isFinite(shape.radius) && (shape.radius ?? 0) > 0) {
        const center = worldToScreen(shape.points[0], width, height);
        ctx.arc(center.x, center.y, (shape.radius ?? 0) * viewRef.current.scale, 0, Math.PI * 2);
      } else if (shape.type === 'polyline' && shape.ellipse) {
        const center = worldToScreen(shape.ellipse.center, width, height);
        ctx.ellipse(center.x, center.y,
          shape.ellipse.majorRadius * viewRef.current.scale,
          shape.ellipse.minorRadius * viewRef.current.scale,
          -shape.ellipse.rotationRad, 0, Math.PI * 2);
      } else {
        const points = shape.type === 'rect' && shape.points.length >= 2
          ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }, shape.points[0]]
          : shape.points;
        points.forEach((point, index) => {
          const screen = worldToScreen(point, width, height);
          if (index === 0) ctx.moveTo(screen.x, screen.y);
          else ctx.lineTo(screen.x, screen.y);
        });
        if (shape.type === 'polyline' && shape.closed && points.length > 2) ctx.closePath();
      }
      ctx.stroke();
      if(shape.hatch&&(shape.type==='circle'||shape.type==='rect'||(shape.type==='polyline'&&shape.closed))){
        ctx.save();ctx.clip();
        if(shape.hatch.pattern==='SOLID'){ctx.fillStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.28;ctx.fill();}
        else{
          const spacing=Math.max(3,Math.min(200,shape.hatch.scale*12*viewRef.current.scale));
          const diagonal=Math.hypot(width,height),centerX=width/2,centerY=height/2;
          ctx.translate(centerX,centerY);ctx.rotate(-shape.hatch.angle*Math.PI/180);
          ctx.strokeStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.75;ctx.lineWidth=0.8;ctx.setLineDash([]);
          const families=shape.hatch.pattern==='ANSI32'?2:shape.hatch.pattern==='ANSI33'?3:1;
          for(let family=0;family<families;family++){
            const offset=family*spacing/families;
            for(let y=-diagonal;y<=diagonal;y+=spacing){ctx.beginPath();ctx.moveTo(-diagonal,y+offset);ctx.lineTo(diagonal,y+offset);ctx.stroke();}
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // Selected entities expose AutoCAD-style square grips. These are screen-space
    // controls; geometry remains in drawing units and is committed through publish().
    for(const shape of shapesRef.current){
      if(!selectedIdsRef.current.has(shape.id))continue;
      for(const grip of getEntityGrips(shape as CanvasShape)){
        const p=grip.point,screen=worldToScreen(p,width,height);
        ctx.save();ctx.fillStyle=gripDragRef.current?.shapeId===shape.id&&gripDragRef.current.grip.id===grip.id?'#FFB000':'#FFFFFF';
        ctx.strokeStyle='#1769AA';ctx.lineWidth=1.25;ctx.fillRect(screen.x-4,screen.y-4,8,8);ctx.strokeRect(screen.x-4,screen.y-4,8,8);ctx.restore();
      }
    }
    const selection = selectionDragRef.current;
    if (selection) {
      const a = worldToScreen(selection.start, width, height), b = worldToScreen(selection.end, width, height);
      const leftToRight = selection.end.x >= selection.start.x;
      ctx.save(); ctx.fillStyle = leftToRight ? '#4A90E222' : '#20A07022';
      ctx.strokeStyle = leftToRight ? '#4A90E2' : '#20A070'; ctx.lineWidth = 1; ctx.setLineDash([5, 3]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    const snap = snapRef.current;
    if (snap) {
      const p = worldToScreen(snap.point, width, height);
      ctx.save(); ctx.strokeStyle = '#E33E32'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y); ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9); ctx.stroke(); ctx.restore();
    }
    const commandSession = commandSessionRef.current;
    const aquaSession = aquaSessionRef.current;
    const cursor = cursorWorldRef.current;
    if (aquaSession && cursor) {
      const values = aquaSession.values;
      const accepted = Object.values(values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const preview = [...accepted, cursor];
      const first = accepted[0];
      const activePrompt=aquaSession.command.steps[aquaSession.stepIndex];
      const rectangleDistancePrompt=aquaSession.command.id==='rectangle'&&activePrompt?.kind==='distance'&&(aquaSession.stepIndex===1||aquaSession.stepIndex===2);
      if (first && (activePrompt?.kind === 'point' || (activePrompt?.kind === 'distance' && ['circle','rectangle','polygon','ellipse','text','insert','scale'].includes(aquaSession.command.id)) || (activePrompt?.kind === 'text' && ['text','leader'].includes(aquaSession.command.id)))) {
        const a = worldToScreen(first, width, height);
        const rawB = worldToScreen(cursor, width, height);
        const rectangleLength=Number(aquaSession.values.length);
        const b = aquaSession.command.id==='rectangle'&&aquaSession.stepIndex===2&&Number.isFinite(rectangleLength)
          ? worldToScreen({x:first.x+rectangleLength,y:first.y+Math.abs(cursor.y-first.y)},width,height)
          : rawB;
        ctx.save();
        ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
        if (['line','polyline','spline','fence','lasso'].includes(aquaSession.command.id)) {
          preview.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
        } else if (aquaSession.command.id === 'rectangle') {
          ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
        } else if (aquaSession.command.id === 'circle') {
          ctx.arc(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),0,Math.PI*2);
        } else if (aquaSession.command.id === 'ellipse') {
          const axisStart=aquaSession.values.axisStart as {x:number;y:number}|undefined;
          const axisEnd=aquaSession.values.axisEnd as {x:number;y:number}|undefined;
          if(axisStart&&axisEnd){
            const center={x:(axisStart.x+axisEnd.x)/2,y:(axisStart.y+axisEnd.y)/2};
            const major=Math.hypot(axisEnd.x-axisStart.x,axisEnd.y-axisStart.y)/2;
            const minor=Math.hypot(cursor.x-center.x,cursor.y-center.y);
            const cp=worldToScreen(center,width,height);
            ctx.ellipse(cp.x,cp.y,major*viewRef.current.scale,minor*viewRef.current.scale,-Math.atan2(axisEnd.y-axisStart.y,axisEnd.x-axisStart.x),0,Math.PI*2);
          } else {
            ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);
          }
        } else if (aquaSession.command.id === 'polygon') {
          const sides=Number(aquaSession.values.sides);
          const radius=Math.hypot(cursor.x-first.x,cursor.y-first.y);
          if(Number.isInteger(sides)&&sides>=3&&sides<=1000&&radius>0){
            const mode=String(aquaSession.values.mode??'INSCRIBED').toUpperCase();
            const vertexRadius=mode==='CIRCUMSCRIBED'?radius/Math.cos(Math.PI/sides):radius;
            const offset=mode==='CIRCUMSCRIBED'?-Math.PI/sides:0;
            for(let index=0;index<sides;index++){
              const angle=offset+index*2*Math.PI/sides;
              const p=worldToScreen({x:first.x+vertexRadius*Math.cos(angle),y:first.y+vertexRadius*Math.sin(angle)},width,height);
              if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
            }
            ctx.closePath();
          }
        } else if (aquaSession.command.id === 'arc') {
          const start=aquaSession.values.start as {x:number;y:number}|undefined;
          const through=aquaSession.values.through as {x:number;y:number}|undefined;
          if(start&&through){
            const determinant=2*(start.x*(through.y-cursor.y)+through.x*(cursor.y-start.y)+cursor.x*(start.y-through.y));
            if(Math.abs(determinant)>1e-10){
              const aa=start.x*start.x+start.y*start.y,bb=through.x*through.x+through.y*through.y,cc=cursor.x*cursor.x+cursor.y*cursor.y;
              const center={x:(aa*(through.y-cursor.y)+bb*(cursor.y-start.y)+cc*(start.y-through.y))/determinant,y:(aa*(cursor.x-through.x)+bb*(start.x-cursor.x)+cc*(through.x-start.x))/determinant};
              const radius=Math.hypot(start.x-center.x,start.y-center.y);
              const a0=Math.atan2(start.y-center.y,start.x-center.x),am=Math.atan2(through.y-center.y,through.x-center.x),a1=Math.atan2(cursor.y-center.y,cursor.x-center.x);
              const ccw=(from:number,to:number)=>(to-from+Math.PI*2)%(Math.PI*2);
              const total=ccw(a0,a1),throughSweep=ccw(a0,am),direction=throughSweep<=total?1:-1,sweep=direction===1?total:ccw(a1,a0);
              for(let index=0;index<=32;index++){
                const angle=a0+direction*sweep*index/32,p=worldToScreen({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)},width,height);
                if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
              }
            } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
          } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'leader') {
          const arrow=aquaSession.values.arrow as {x:number;y:number}|undefined;
          if(arrow){const p=worldToScreen(arrow,width,height);ctx.moveTo(p.x,p.y);ctx.lineTo(rawB.x,rawB.y);}
          else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'point') {
          ctx.moveTo(a.x-5,a.y);ctx.lineTo(a.x+5,a.y);ctx.moveTo(a.x,a.y-5);ctx.lineTo(a.x,a.y+5);
        } else if (aquaSession.command.id === 'dimlinear' || aquaSession.command.id === 'dimaligned') {
          const firstPoint=aquaSession.values.first as {x:number;y:number}|undefined;
          const secondPoint=aquaSession.values.second as {x:number;y:number}|undefined;
          if(firstPoint&&secondPoint){const p1=worldToScreen(firstPoint,width,height),p2=worldToScreen(secondPoint,width,height);ctx.moveTo(p1.x,p1.y);ctx.lineTo(rawB.x,rawB.y);ctx.moveTo(p2.x,p2.y);ctx.lineTo(rawB.x,rawB.y);}
        }
        ctx.stroke();
        if(aquaSession.command.id==='text'){
          const location=aquaSession.values.location as {x:number;y:number}|undefined;
          const textHeight=Number(aquaSession.values.height);
          if(location&&textHeight>0){const p=worldToScreen(location,width,height);ctx.setLineDash([]);ctx.font=Math.max(10,textHeight*viewRef.current.scale)+'px Arial';ctx.fillStyle='#F5A623';ctx.fillText('Text',p.x,p.y);}
        }
        ctx.restore();
      }

      // Ghost geometry for cursor-driven edit stages. Source entities remain
      // untouched until the confirming click advances and commits the command.
      const editId=aquaSession.command.id;
      const editStep=aquaSession.command.steps[aquaSession.stepIndex];
      const selectedValue=aquaSession.values.selection;
      const selectedIds=Array.isArray(selectedValue)?selectedValue as readonly string[]:[];
      const baseValue=aquaSession.values.base as {x:number;y:number}|undefined;
      const axisValue=aquaSession.values.axisStart as {x:number;y:number}|undefined;
      const pointStage=editStep?.kind==='point';
      const distanceStage=editStep?.kind==='distance';
      const angleStage=editStep?.kind==='angle';
      const selectedShapes=shapesRef.current.filter(shape=>selectedIds.includes(shape.id));
      let ghostShapes:Shape[]=[];
      if(selectedShapes.length&&['move','copy','rotate','scale','stretch','mirror'].includes(editId)){
        if((editId==='move'||editId==='copy'||editId==='stretch')&&pointStage&&baseValue){
          const dx=cursor.x-baseValue.x,dy=cursor.y-baseValue.y;
          if(editId==='stretch'){
            const all=selectedShapes.flatMap(shape=>shape.points);
            if(all.length){
              const bounds={minX:Math.min(...all.map(p=>p.x)),minY:Math.min(...all.map(p=>p.y)),maxX:Math.max(...all.map(p=>p.x)),maxY:Math.max(...all.map(p=>p.y))};
              ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>p.x>=bounds.minX&&p.x<=bounds.maxX&&p.y>=bounds.minY&&p.y<=bounds.maxY?{x:p.x+dx,y:p.y+dy}:p)}));
            }
          } else ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:p.x+dx,y:p.y+dy}))}));
        } else if(editId==='rotate'&&angleStage&&baseValue){
          const angle=Math.atan2(cursor.y-baseValue.y,cursor.x-baseValue.x),cos=Math.cos(angle),sin=Math.sin(angle);
          ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-baseValue.x,y=p.y-baseValue.y;return{x:baseValue.x+x*cos-y*sin,y:baseValue.y+x*sin+y*cos};})}));
        } else if(editId==='scale'&&distanceStage&&baseValue){
          const factor=Math.hypot(cursor.x-baseValue.x,cursor.y-baseValue.y);
          if(factor>1e-9)ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:baseValue.x+(p.x-baseValue.x)*factor,y:baseValue.y+(p.y-baseValue.y)*factor})),...(shape.radius!==undefined?{radius:shape.radius*factor}:{})}));
        } else if(editId==='mirror'&&pointStage&&axisValue){
          const dx=cursor.x-axisValue.x,dy=cursor.y-axisValue.y,len=Math.hypot(dx,dy);
          if(len>1e-9){const ux=dx/len,uy=dy/len;ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-axisValue.x,y=p.y-axisValue.y,dot=x*ux+y*uy;return{x:axisValue.x+2*dot*ux-x,y:axisValue.y+2*dot*uy-y};})}));}
        }
      }
      if(ghostShapes.length){
        ctx.save();ctx.strokeStyle='#F5A623';ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
        for(const shape of ghostShapes){
          ctx.beginPath();
          if(shape.type==='circle'&&shape.points[0]&&(shape.radius??0)>0){
            const center=worldToScreen(shape.points[0],width,height);ctx.arc(center.x,center.y,(shape.radius??0)*viewRef.current.scale,0,Math.PI*2);
          }else if(shape.type==='polyline'&&shape.ellipse){
            const center=worldToScreen(shape.ellipse.center,width,height);
            ctx.ellipse(center.x,center.y,shape.ellipse.majorRadius*viewRef.current.scale,shape.ellipse.minorRadius*viewRef.current.scale,-shape.ellipse.rotationRad,0,Math.PI*2);
          }else{
            const points=shape.type==='rect'&&shape.points.length>=2?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points;
            points.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
            if(shape.type==='polyline'&&shape.closed)ctx.closePath();
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (commandSession && cursor && commandSession.points.length > 0 && commandSession.command !== 'select') {
      const first = commandSession.points[0];
      const a = worldToScreen(first, width, height);
      const b = worldToScreen(cursor, width, height);
      ctx.save();
      ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      if (commandSession.command === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      else if (commandSession.command === 'rectangle') { ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); }
      else if (commandSession.command === 'circle') { ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2); }
      ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = '#1B2832'; ctx.font = '12px Arial'; ctx.fillText(geometryReady ? 'OCCT geometry ready' : 'Building OCCT geometry…', 12, height - 12);
  }, [geometryReady, gridVisible, selectionVersion, layerVersion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [render]);

  useEffect(() => () => { void geometryReleaseRef.current?.(); }, []);

  const screenToWorld = (x: number, y: number): Occt2DPoint => {
    const canvas = canvasRef.current!;
    return canvasToWorld({ x, y }, canvas.clientWidth, canvas.clientHeight, viewRef.current);
  };

  const pointerCanvasPoint = (event: { clientX:number; clientY:number }): Occt2DPoint => {
    const canvas=canvasRef.current!; return clientToCanvas(event.clientX,event.clientY,canvas.getBoundingClientRect());
  };

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button === 1 || event.button === 2 || (event.button === 0 && panModeRef.current)) {
      panRef.current = { x: viewRef.current.ox, y: viewRef.current.oy, dragging: true, lastX: event.clientX, lastY: event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic shell-forwarded pointers do not own a browser pointer capture. */ } return;
    }
    if (event.button !== 0) return;
    if(!aquaSessionRef.current&&!editSessionRef.current&&toolRef.current==='select'){
      const canvasPoint=pointerCanvasPoint(event),scale=viewRef.current.scale;
      let nearest:{shapeId:string;grip:CadGrip;point:Occt2DPoint;distance:number}|null=null;
      for(const shape of shapesRef.current){
        if(!selectedIdsRef.current.has(shape.id))continue;
        if((documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')))continue;
        for(const grip of getEntityGrips(shape as CanvasShape)){
          const screen=worldToCanvas(grip.point,canvasRef.current!.clientWidth,canvasRef.current!.clientHeight,viewRef.current);
          const d=Math.hypot(screen.x-canvasPoint.x,screen.y-canvasPoint.y);
          if(d<=9&&(!nearest||d<nearest.distance))nearest={shapeId:shape.id,grip,point:grip.point,distance:d};
        }
      }
      if(nearest){
        gripDragRef.current={shapeId:nearest.shapeId,grip:nearest.grip,point:nearest.point};
        try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* forwarded pointer */}
        setStatus('Grip: drag the selected geometry handle to edit it.');
        render();return;
      }
    }
    // A command-owned click must not leave a prior selection gesture pending.
    // pointerUp consumes selectionDragRef unconditionally, so stale state here
    // can overwrite MOVE/TRIM command completion with a SELECT result.
    selectionDragRef.current = null;
    canvasRef.current?.focus();
    const canvasPoint = pointerCanvasPoint(event);
    let point = screenToWorld(canvasPoint.x, canvasPoint.y);
    cursorWorldRef.current = point; setCursorReadout(point);
    const drawingSession = aquaSessionRef.current;
    const stepDefinition = drawingSession?.command.steps[drawingSession.stepIndex];
    // Selection stages must use the normal pick/window-selection path. Once
    // the interpreter advances to a point/distance stage, its active command
    // owns the canvas click even when its category is "select" (e.g. MOVE,
    // COPY and TRIM). Routing by category here silently drops those picks.
    if (drawingSession && stepDefinition?.kind !== 'selection') {
      const pointValues = Object.values(drawingSession.values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const previous = pointValues[pointValues.length - 1];
      const distanceOrigin = (() => {
        if (stepDefinition?.kind !== 'distance') return null;
        const values = drawingSession.values;
        if (drawingSession.command.id === 'circle' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'rectangle' && (stepDefinition.key === 'length' || stepDefinition.key === 'width')) return values.corner as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'polygon' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'text' && stepDefinition.key === 'height') return values.location as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'insert' && stepDefinition.key === 'scale') return values.insertion as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'scale' && stepDefinition.key === 'factor') return values.base as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'ellipse' && stepDefinition.key === 'otherAxis') {
          const a = values.axisStart as {x:number;y:number} | undefined;
          const b = values.axisEnd as {x:number;y:number} | undefined;
          return a && b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2} : null;
        }
        return null;
      })();
      const angleOrigin = stepDefinition?.kind === 'angle'
        ? drawingSession.command.id === 'rotate'
          ? drawingSession.values.base as {x:number;y:number} | undefined
          : drawingSession.command.id === 'insert'
            ? drawingSession.values.insertion as {x:number;y:number} | undefined
            : null
        : null;
      if (stepDefinition?.kind === 'point' || (stepDefinition?.kind === 'distance' && distanceOrigin) || (stepDefinition?.kind === 'angle' && angleOrigin)) {
        const tracked = previous ? constrainPoint(previous, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(tracked, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, previous) : null;
        if (nearest) point = nearest.point;
        else {
          if (gridSnapEnabled && stepDefinition.kind === 'point') {
            const step = adaptiveGrid(viewRef.current.scale).minor;
            point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
          }
          if (previous && stepDefinition.kind === 'point') point = constrainPoint(previous, point, orthoEnabled, polarEnabled);
        }
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
        cursorWorldRef.current = point;
        setCursorReadout(point);
        if (stepDefinition.kind === 'distance') {
          const origin = distanceOrigin as { x:number; y:number } | null;
          if (!origin) { setStatus('Specify the reference point before selecting a distance.'); return; }
          // A click supplies the measured distance for anchored prompts; numeric
          // input remains available for exact values and distance-first commands.
          const measured = drawingSession.command.id === 'rectangle' && stepDefinition.key === 'width'
            ? Math.abs(point.y-origin.y)
            : Math.hypot(point.x-origin.x,point.y-origin.y);
          advanceDrawingCommand(String(measured));
        } else if (stepDefinition.kind === 'angle') {
          const origin = angleOrigin as {x:number;y:number};
          const angle = Math.atan2(point.y-origin.y,point.x-origin.x) * 180 / Math.PI;
          advanceDrawingCommand(String(angle));
        } else {
          advanceDrawingCommand(point.x + ',' + point.y);
        }
        render();
        return;
      }
    }
    const edit = editSessionRef.current;
    if (edit) {
      if (edit.command==='RECTANGLE-WIDTH') { setStatus('RECTANGLE: enter the width in the dynamic input field.'); render(); return; }
      if (edit.command === 'TRIM' || edit.command === 'EXTEND') {
        const boundary = shapesRef.current.find(shape=>shape.id===edit.ids[0]);
        const target = shapesRef.current.find(shape=>shape.id===edit.ids[1]);
        if (!boundary || !target) { editSessionRef.current=null; setStatus('Edit selection changed; command cancelled.'); return; }
        try {
          const changed = edit.command==='TRIM' ? trimDraftLine(target,boundary,point) : extendDraftLineToBoundary(target,boundary);
          const next = shapesRef.current.filter(shape=>shape.id!==target.id);
          if (changed) next.push({...changed,points:[...changed.points]} as Shape);
          publish(next); editSessionRef.current=null; setStatus(edit.command+' completed through OCCT drawing edit transaction.');
        } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
        render(); return;
      }
      if (edit.command === 'OFFSET') {
        if (edit.stage===1) {
          const source=shapesRef.current.find(shape=>shape.id===edit.ids[0]);
          if (!source) {editSessionRef.current=null;setStatus('Offset source no longer exists.');return;}
          try { const created=offsetDraftLine(source,edit.distance??0,point,()=> 'occt-'+crypto.randomUUID()); publish([...shapesRef.current,{...created,points:[...created.points]} as Shape]); editSessionRef.current=null;setStatus('OFFSET completed.'); }
          catch(error){setStatus(error instanceof Error?error.message:String(error));}
          render();return;
        }
      } else if (edit.command === 'ARRAY') {
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.'); render(); return;
      } else if (edit.command==='MOVE'||edit.command==='COPY'||edit.command==='MIRROR'||edit.command==='STRETCH') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point,axisStart:point}; setStatus(edit.command+': specify destination point.'); render(); return; }
        try {
          const dx=point.x-(edit.base?.x??0),dy=point.y-(edit.base?.y??0);
          const selectedEntities=shapesRef.current.filter(shape=>edit.ids.includes(shape.id));
          const allPoints=selectedEntities.flatMap(shape=>shape.points);
          const window=allPoints.length?{minX:Math.min(...allPoints.map(p=>p.x)),minY:Math.min(...allPoints.map(p=>p.y)),maxX:Math.max(...allPoints.map(p=>p.x)),maxY:Math.max(...allPoints.map(p=>p.y))}:{minX:0,minY:0,maxX:0,maxY:0};
          const next = edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : edit.command==='COPY'
              ? copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID())
              : edit.command==='STRETCH'
                ? stretchDraftEntities(shapesRef.current,edit.ids,window,dx,dy)
                : mirrorDraftEntities(shapesRef.current,edit.ids,edit.axisStart??edit.base??point,point);
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      } else if (edit.command==='ROTATE'||edit.command==='SCALE') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point}; setStatus(edit.command+': enter '+(edit.command==='ROTATE'?'rotation angle in degrees':'scale factor')+'.'); render(); return; }
        setStatus(edit.command+': enter the numeric value in the dynamic input field.'); render(); return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) { setStatus('OFFSET: enter distance before selecting the side.'); render(); return; }
    }
    if (toolRef.current === 'select') {
      snapRef.current = null;
      selectionDragRef.current = { start: point, end: point };
      render();
      return;
    }
    const activeSession = commandSessionRef.current;
    const startPoint = activeSession?.points[activeSession.points.length - 1];
    const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
    const snapShapes = shapesRef.current as CanvasShape[];
    const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, snapShapes, viewRef.current.scale, 12, startPoint) : null;
    if (nearest) {
      point = nearest.point; snapRef.current = { point, kind: nearest.kind };
    } else {
      snapRef.current = null;
      if (gridSnapEnabled) { const step = adaptiveGrid(viewRef.current.scale).minor; point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step }; }
      if (startPoint) point = constrainPoint(startPoint, point, orthoEnabled, polarEnabled);
    }
    cursorWorldRef.current = point; setCursorReadout(point);
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
    if (result.status === 'prompt') {
      commandSessionRef.current = result.session;
      setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      render();
      return;
    }
    if (result.status !== 'complete') return;
    commandSessionRef.current = result.entity.type === 'line'
      ? { ...beginOcctCommand('line'), step:1, points:[result.entity.points[1]], prompt:'Specify next point or press Enter to finish' }
      : beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const entity = result.entity;
    const nextShape: Shape = entity.type === 'arc'
      ? (() => {
          const center = entity.points[0];
          const startAngle = entity.startAngle ?? 0;
          const endAngle = entity.endAngle ?? startAngle;
          const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
          return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
        })()
      : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
    publish([...shapesRef.current, nextShape]);
    setStatus('Entity committed to the drawing document; OCCT rebuild queued.');
    render();

  };

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if(gripDragRef.current){
      const canvasPoint=pointerCanvasPoint(event),point=screenToWorld(canvasPoint.x,canvasPoint.y);
      gripDragRef.current={...gripDragRef.current,point};
      cursorWorldRef.current=point;setCursorReadout(point);render();return;
    }
    if (panRef.current.dragging) {
      viewRef.current.ox += event.clientX - panRef.current.lastX;
      viewRef.current.oy += event.clientY - panRef.current.lastY;
      panRef.current.lastX = event.clientX; panRef.current.lastY = event.clientY;
    } else {
      const canvasPoint = pointerCanvasPoint(event);
      const point = screenToWorld(canvasPoint.x, canvasPoint.y);
      if (selectionDragRef.current) {
        cursorWorldRef.current = point; setCursorReadout(point);
        selectionDragRef.current = { ...selectionDragRef.current, end: point };
      } else if ((aquaSessionRef.current && aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind !== 'selection') || toolRef.current !== 'select') {
        const aqua = aquaSessionRef.current;
        const accepted = aqua ? Object.values(aqua.values).flatMap(value => Array.isArray(value) ? value : [value])
          .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value) : [];
        const session = commandSessionRef.current;
        const startPoint = aqua ? accepted[accepted.length - 1] : session?.points[session.points.length - 1];
        const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, startPoint) : null;
        const snapStep = adaptiveGrid(viewRef.current.scale).minor;
        const gridPoint = gridSnapEnabled ? { x: Math.round(point.x / snapStep) * snapStep, y: Math.round(point.y / snapStep) * snapStep } : point;
        const trackedPoint = nearest?.point ?? (startPoint ? constrainPoint(startPoint, gridPoint, orthoEnabled, polarEnabled) : gridPoint);
        cursorWorldRef.current = trackedPoint; setCursorReadout(trackedPoint);
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
      } else {
        cursorWorldRef.current = point; setCursorReadout(point);
      }
    }
    render();
  };
  const pointerUp = (event: ReactPointerEvent<HTMLCanvasElement> | ReactMouseEvent<HTMLCanvasElement>) => {
    panRef.current.dragging = false;
    if(gripDragRef.current){
      const drag=gripDragRef.current;gripDragRef.current=null;
      const next=shapesRef.current.map(shape=>shape.id===drag.shapeId?applyEntityGrip(shape as CanvasShape,drag.grip,drag.point) as Shape:shape);
      publish(next);setStatus('Grip edit committed to OCCT drawing geometry.');render();return;
    }
    if (selectionDragRef.current) {
      const canvasPoint = pointerCanvasPoint(event);
      const drag = { ...selectionDragRef.current, end: screenToWorld(canvasPoint.x, canvasPoint.y) };
      const dx = Math.abs(canvasPoint.x - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).x);
      const dy = Math.abs(canvasPoint.y - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).y);
      const clickSelection = dx + dy < 6;
      const visibleShapes = (shapesRef.current as CanvasShape[]).filter(shape => layersRef.current[(shape as Shape).layer]?.visible !== false);
      const canvasWidth=canvasRef.current!.clientWidth, canvasHeight=canvasRef.current!.clientHeight;
      const screenPick=(screenPoint:Occt2DPoint)=>selectAtCanvasPoint(visibleShapes,screenPoint,canvasWidth,canvasHeight,viewRef.current,16);
      if (clickSelection) {
        // Single-click selection follows CAD pick semantics: choose only the
        // nearest entity inside the pick aperture. Shift-click adds/removes one
        // entity without replacing the existing selection.
        const picked=screenPick(canvasPoint);
        const nearest=picked[0] ?? selectAtPoint(visibleShapes, drag.end, viewRef.current.scale, 16)[0];
        if (event.shiftKey) {
          const next=new Set(selectedIdsRef.current);
          if (nearest) { if(next.has(nearest)) next.delete(nearest); else next.add(nearest); }
          selectedIdsRef.current=next;
        } else {
          selectedIdsRef.current=new Set(nearest?[nearest]:[]);
        }
      } else {
        const windowSelection = selectByCanvasWindow(visibleShapes, worldToScreen(drag.start,canvasWidth,canvasHeight), canvasPoint, canvasWidth, canvasHeight, viewRef.current);
        // A drag is a window/crossing selection, never a fuzzy point pick.
        // Falling back to the drag centre caused near-miss empty windows to
        // select geometry outside the window, which violates CAD pick semantics.
        selectedIdsRef.current = new Set(windowSelection);
      }
      selectionDragRef.current = null; setSelectionVersion(value => value + 1);
      targetWindow.parent.postMessage({ type: 'AQUACAD_SELECTION_SYNC', selectedIds: [...selectedIdsRef.current] }, window.location.origin);
      setStatus(selectedIdsRef.current.size + ' object(s) selected.');
    }
    render();
  };
  const pointerCancel = () => {
    panRef.current.dragging = false;
    gripDragRef.current=null;
    selectionDragRef.current = null;
    render();
  };
  const wheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = canvasRef.current!;
    const canvasPoint = pointerCanvasPoint(event);
    viewRef.current = zoomAt(viewRef.current, canvasPoint, canvas.clientWidth, canvas.clientHeight, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    render();
  };
  const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if(event.key==='F8'||event.key==='F10'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='F8'){
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else {
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
      render();return;
    }
    if (event.key === 'Enter' && aquaSessionRef.current && (toolRef.current !== 'select' || aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind === 'selection')) {
      event.preventDefault();
      advanceDrawingCommand('ENTER');
      setDynamicEntry('');
      render();
      return;
    }
    if (event.key === 'Escape' && panModeRef.current) {
      event.preventDefault();panModeRef.current=false;panRef.current.dragging=false;setStatus('PAN ended.');render();return;
    }
    if (event.key === 'Escape' && aquaSessionRef.current) {
      event.preventDefault();
      aquaSessionRef.current = null;
      setDynamicEntry('');
      setStatus('Drawing command cancelled.');
      render();
      return;
    }
    if (event.key === 'Enter' && commandSessionRef.current?.command === 'polyline') {
      event.preventDefault();
      try {
        const result=finishOcctPolylineCommand(commandSessionRef.current,()=> 'occt-'+crypto.randomUUID(),activeLayerRef.current,false);
        if(result.status==='complete'){const entity=result.entity;publish([...shapesRef.current,{id:entity.id,type:'polyline',points:[...entity.points],layer:entity.layer,closed:false}]);setStatus('Polyline committed to OCCT drawing document.');}
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      commandSessionRef.current=null;toolRef.current='select';setTool('select');setDynamicEntry('');render();return;
    }
    if (event.key === 'Enter' && commandSessionRef.current) { event.preventDefault(); commandSessionRef.current = null; editSessionRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command ended.'); render(); }
    if (event.key === 'Escape') { commandSessionRef.current = null; editSessionRef.current = null; selectionDragRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command cancelled.'); render(); }
  };

  // The OCCT viewport is portalled into the V3 shell's same-origin iframe.
  // Attach native listeners to that iframe document's canvas so input is not
  // dependent on React's parent-document event delegation.
  const nativeCanvasHandlersRef = useRef({ pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown });
  nativeCanvasHandlersRef.current = { pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown };
  useEffect(() => {
    const canvas=canvasRef.current;
    if(!canvas) return;
    // Pointer Events already generate compatibility mouse events. Register
    // exactly one input family so a slow OCCT commit can never turn the same
    // physical click into a second command/selection click.
    const supportsPointerEvents='PointerEvent' in targetWindow;
    const onPointerDown=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerMove=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onPointerUp=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerCancel=()=>nativeCanvasHandlersRef.current.pointerCancel();
    const onMouseDown=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onMouseMove=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onMouseUp=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onWheel=(event:WheelEvent)=>nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    const onKeyDown=(event:KeyboardEvent)=>nativeCanvasHandlersRef.current.keyDown(event as unknown as React.KeyboardEvent<HTMLCanvasElement>);
    const onContextMenu=(event:MouseEvent)=>event.preventDefault();
    if(supportsPointerEvents){
      canvas.addEventListener('pointerdown',onPointerDown);
      canvas.addEventListener('pointermove',onPointerMove);
      canvas.addEventListener('pointerup',onPointerUp);
      canvas.addEventListener('pointercancel',onPointerCancel);
    }else{
      canvas.addEventListener('mousedown',onMouseDown);
      canvas.addEventListener('mousemove',onMouseMove);
      canvas.addEventListener('mouseup',onMouseUp);
    }
    canvas.addEventListener('wheel',onWheel,{passive:false});
    canvas.addEventListener('keydown',onKeyDown);
    canvas.addEventListener('contextmenu',onContextMenu);
    return ()=>{
      if(supportsPointerEvents){
        canvas.removeEventListener('pointerdown',onPointerDown);
        canvas.removeEventListener('pointermove',onPointerMove);
        canvas.removeEventListener('pointerup',onPointerUp);
        canvas.removeEventListener('pointercancel',onPointerCancel);
      }else{
        canvas.removeEventListener('mousedown',onMouseDown);
        canvas.removeEventListener('mousemove',onMouseMove);
        canvas.removeEventListener('mouseup',onMouseUp);
      }
      canvas.removeEventListener('wheel',onWheel);
      canvas.removeEventListener('keydown',onKeyDown);
      canvas.removeEventListener('contextmenu',onContextMenu);
    };
  }, []);

  const submitDynamicEntry = (submittedValue?:string) => {
    const raw = (submittedValue ?? dynamicEntry).trim();
    if (aquaSessionRef.current) {
      if (raw) advanceDrawingCommand(raw);
      setDynamicEntry('');
      render();
      return;
    }
    const edit = editSessionRef.current;
    if (edit) {
      const rawParts = raw.split(',').map(value => value.trim());
      const values = rawParts.map(value=>Number(value));
      if (edit.command==='RECTANGLE-WIDTH') {
        const width=Number(raw), length=edit.distance??0, base=edit.base;
        if(!base||!Number.isFinite(width)||width<=0){setStatus('Rectangle width must be greater than zero.');return;}
        const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'rect',points:[base,{x:base.x+length,y:base.y+width}],layer:activeLayerRef.current,closed:true};
        publish([...shapesRef.current,entity]);editSessionRef.current=null;commandSessionRef.current=beginOcctCommand('rectangle');setDynamicEntry('');setStatus('Rectangle created from length and width.');render();return;
      }
      if (edit.command === 'POLARARRAY') {
        const center = values.length === 4 ? { x: values[0], y: values[1] } : null;
        const count = Number(values[2]), angle = Number(values[3]);
        if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
          setStatus('POLAR ARRAY format: centre-x,centre-y,item-count,total-angle.');
          return;
        }
        try {
          const next = polarArrayDraftEntities(shapesRef.current, edit.ids, center, count, angle, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Polar array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'PATHARRAY') {
        const pathId = rawParts[0] || '';
        const count = Number(rawParts[1]);
        const align = /^(ALIGN|YES|TRUE)$/i.test(rawParts[2] || '');
        try {
          const next = pathArrayDraftEntities(shapesRef.current, edit.ids, pathId, count, align, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Path array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'FILLET' || edit.command === 'CHAMFER') {
        const cornerIndex = Number(values[0]);
        const distance = Number(values[1]);
        const source = shapesRef.current.find(shape => shape.id === edit.ids[0]);
        if (!source || source.type !== 'polyline' || !Number.isInteger(cornerIndex) || cornerIndex < 1 || !Number.isFinite(distance) || distance <= 0) {
          setStatus(edit.command + ': enter a valid internal corner index and positive distance, e.g. 2,0.25.');
          return;
        }
        try {
          const editable = { ...source, points: [...source.points], ...(source.bulges ? { bulges: [...source.bulges] } : {}) };
          const changed = edit.command === 'FILLET'
            ? filletPolylineCorner(editable, cornerIndex - 1, distance)
            : chamferPolylineCorner(editable, cornerIndex - 1, distance);
          publish(shapesRef.current.map(shape => shape.id === source.id ? { ...changed, points: [...changed.points], ...(changed.bulges ? { bulges: [...changed.bulges] } : {}) } as Shape : shape));
          editSessionRef.current = null;
          setDynamicEntry('');
          setStatus(edit.command + ' completed on polyline corner ' + cornerIndex + '.');
        } catch (error) {
          setStatus(error instanceof Error ? error.message : String(error));
        }
        render();
        return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) {
        const distance=Number(raw);
        if (!Number.isFinite(distance)||distance<=0) {setStatus('OFFSET distance must be greater than zero.');return;}
        editSessionRef.current={...edit,stage:1,distance};setDynamicEntry('');setStatus('OFFSET: click the side where the parallel entity should be created.');return;
      }
      if (edit.command==='ROTATE'||edit.command==='SCALE') {
        const amount=Number(raw);
        if (!Number.isFinite(amount)||(edit.command==='SCALE'&&amount<=0)) {setStatus('Enter a valid '+(edit.command==='ROTATE'?'angle':'positive scale factor')+'.');return;}
        try {
          const next=edit.command==='ROTATE'
            ? rotateDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount)
            : scaleDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount);
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus(edit.command+' completed.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='MOVE'||edit.command==='COPY') {
        const point=parseDynamicInput(raw,edit.stage===1?edit.base:undefined);
        if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)){
          setStatus(edit.command+': enter a point as X,Y or @X,Y.');
          return;
        }
        if(edit.stage===0){
          editSessionRef.current={...edit,stage:1,base:point};
          setDynamicEntry('');
          setStatus(edit.command+': Specify destination point.');
          render();
          return;
        }
        try {
          const base=edit.base??{x:0,y:0};
          const dx=point.x-base.x,dy=point.y-base.y;
          const next=edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='ARRAY') {
        if(values.length!==4||values.some(value=>!Number.isFinite(value))) {setStatus('ARRAY format: rows,columns,row-spacing,column-spacing.');return;}
        try {
          const next=rectangularArrayDraftEntities(shapesRef.current,edit.ids,values[0],values[1],values[2],values[3],()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus('Rectangular array created.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
    }
    if (!raw || toolRef.current === 'select') return;
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const previous = session.points[session.points.length - 1];
    if (session.command==='circle' && session.points.length===1) {
      const radius=Number(raw);
      if(!Number.isFinite(radius)||radius<=0){setStatus('Circle radius must be greater than zero.');return;}
      const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'circle',points:[session.points[0]],radius,layer:activeLayerRef.current};
      publish([...shapesRef.current,entity]);commandSessionRef.current=beginOcctCommand('circle');setDynamicEntry('');setStatus('Circle created from centre and numeric radius.');render();return;
    }
    if (session.command==='rectangle' && session.points.length===1) {
      const length=Number(raw);
      if(!Number.isFinite(length)||length<=0){setStatus('Rectangle length must be greater than zero.');return;}
      editSessionRef.current={command:'RECTANGLE-WIDTH',stage:1,ids:[],base:session.points[0],distance:length};
      commandSessionRef.current=null;setDynamicEntry('');setStatus('RECTANGLE: enter the width.');return;
    }
    const point = parseDynamicInput(raw, previous);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      setStatus('Dynamic input: enter X,Y or @distance<angle from the previous point.');
      return;
    }
    try {
      const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
      if (result.status === 'prompt') {
        commandSessionRef.current = result.session;
        setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      } else if (result.status === 'complete') {
        const entity = result.entity;
        const nextShape: Shape = entity.type === 'arc'
          ? (() => {
              const center = entity.points[0], startAngle = entity.startAngle ?? 0, endAngle = entity.endAngle ?? startAngle;
              const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
              return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
            })()
          : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
        publish([...shapesRef.current, nextShape]);
        commandSessionRef.current = beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
        setStatus('Entity committed from dynamic input; OCCT rebuild queued.');
      }
      cursorWorldRef.current = point; setCursorReadout(point); setDynamicEntry(''); render();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const nativeDynamicInputHandlerRef=useRef({
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{},
  });
  nativeDynamicInputHandlerRef.current={
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{
      if(event.key==='Enter'){
        event.preventDefault();event.stopPropagation();
        const raw=input.value.trim(),active=aquaSessionRef.current;
        const repeatPoints=active?.command.id==='line'?active.values.next:active?.command.id==='polyline'?active.values.vertex:null;
        if(!raw&&active&&(active.command.id==='line'||active.command.id==='polyline')){
          if(Array.isArray(repeatPoints)&&repeatPoints.length) advanceDrawingCommand('ENTER');
          else setStatus(active.command.label+': specify at least one segment before finishing.');
        } else if(!raw&&active&&active.command.steps[active.stepIndex]?.kind==='selection'){
          advanceDrawingCommand('ENTER');
        } else if(raw) submitDynamicEntry(raw);
        input.value='';setDynamicEntry('');render();
      } else if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        input.value='';setDynamicEntry('');aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;
        toolRef.current='select';setTool('select');setStatus('Command cancelled.');render();
      }
    },
  };
  useEffect(()=>{
    const doc=targetWindow.document;
    const onInput=(event:Event)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.input(input.value);
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.keyDown(event,input);
    };
    doc.addEventListener('input',onInput,true);doc.addEventListener('keydown',onKeyDown,true);
    return ()=>{doc.removeEventListener('input',onInput,true);doc.removeEventListener('keydown',onKeyDown,true);};
  },[targetWindow]);

  return <div data-aquacad-occt-viewport="true" style={{ position: 'absolute', inset: 0, background: '#85898D', overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-label="Open CASCADE 2D model space" tabIndex={0} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: panRef.current.dragging ? 'grabbing' : 'crosshair', outline: 'none' }} />
    <div style={{ position: 'absolute', left: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{status}</div>
    {dynamicInputEnabled && cursorReadout && <div aria-label="Drawing coordinate readout" style={{ position: 'absolute', left: 12, top: 10, padding: '5px 8px', background: '#f4f6f8e8', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace', pointerEvents: 'none' }}>X {(cursorReadout.x/cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits)).toFixed((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).linearPrecision)} {(documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits.toUpperCase()}  Y {(cursorReadout.y/cadUnitFactor((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits)).toFixed((documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).linearPrecision)} {(documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS).displayUnits.toUpperCase()}{commandSessionRef.current?.points.length ? (() => { const start = commandSessionRef.current!.points[commandSessionRef.current!.points.length - 1]; const current = cursorReadout; const units=documentStoreRef.current.services?.units??DEFAULT_CAD_UNITS_SETTINGS,factor=cadUnitFactor(units.displayUnits);return '  L ' + (Math.hypot(current.x - start.x, current.y - start.y)/factor).toFixed(units.linearPrecision) + ' '+units.displayUnits.toUpperCase()+'  A ' + (Math.atan2(current.y - start.y, current.x - start.x) * 180 / Math.PI).toFixed(units.angularPrecision) + '°'; })() : ''}{snapRef.current ? '  ' + snapRef.current.kind.toUpperCase() : ''}</div>}
    {dynamicInputEnabled && (tool !== 'select' || Boolean(editSessionRef.current) || Boolean(aquaSessionRef.current)) && <input aria-label="Dynamic coordinate or polar input" value={dynamicEntry} placeholder={editSessionRef.current ? (editSessionRef.current.command==="ARRAY" ? "rows,cols,row-gap,col-gap" : "Distance / angle / factor") : "X,Y or @distance<angle"} style={{ position: 'absolute', left: 12, top: 42, width: 210, padding: '5px 7px', background: '#f4f6f8ee', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace' }} />}
    <div style={{ position: 'absolute', right: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{tool.toUpperCase()} · {shapesRef.current.length} entities · {selectedIdsRef.current.size} selected · {objectSnapEnabled ? 'OSNAP' : 'OSNAP off'} · {orthoEnabled ? 'ORTHO ON' : 'ORTHO OFF'} · {polarEnabled ? 'POLAR ON' : 'POLAR OFF'} · {!kernelReady ? 'OCCT initializing' : geometryReady ? 'OCCT ready' : 'OCCT ready · geometry rebuilding'}</div>
  </div>;
}
).test(raw.trim()))return String(Number(raw)*factor);
 if(kind==='point'){
  const cartesian=new RegExp('^(@?)('+numeric+'),('+numeric+')
 return shapes.filter(shape=>!shape.id.startsWith('water-')).map(shape=>{
  if(shape.annotation)return{id:shape.id,type:'text' as const,points:[shape.points[0]],text:shape.annotation.text,height:shape.annotation.height,rotationDeg:(shape.annotation.rotation??0)*180/Math.PI,layer:shape.layer};
  if(shape.type==='circle')return{id:shape.id,type:'circle' as const,points:[shape.points[0]],radius:shape.radius??0.01,layer:shape.layer};
  if(shape.type==='rect')return{id:shape.id,type:'rect' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  if(shape.type==='line')return{id:shape.id,type:'line' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  return{id:shape.id,type:'polyline' as const,points:shape.points,closed:shape.closed,layer:shape.layer};
 });
}

function xrefAnnotationShapes(annotation:DraftAnnotation):Shape[]{
 const textShape=(id:string,at:Occt2DPoint,text:string,height:number,rotation=0):Shape=>({id,type:'line',points:[at,{x:at.x+0.0001,y:at.y}],layer:annotation.layer,annotation:{kind:'text',text,height,rotation}});
 const line=(id:string,a:Occt2DPoint,b:Occt2DPoint):Shape=>({id,type:'line',points:[a,b],layer:annotation.layer});
 if(annotation.kind==='text')return [textShape(annotation.id,annotation.at,annotation.text,annotation.heightMm*0.1,annotation.rotationDeg*Math.PI/180)];
 if(annotation.kind==='leader')return [{id:annotation.id,type:'polyline',points:annotation.points.map(point=>({...point})),layer:annotation.layer,annotation:{kind:'leader',text:annotation.text,height:annotation.textHeightMm*0.1}}];
 if(annotation.kind==='linear'||annotation.kind==='aligned'){
  const dx=annotation.b.x-annotation.a.x,dy=annotation.b.y-annotation.a.y,length=Math.hypot(dx,dy);
  if(length<=1e-12)return [];
  const nx=-dy/length,ny=dx/length,offset=annotation.offsetM,a={x:annotation.a.x+nx*offset,y:annotation.a.y+ny*offset},b={x:annotation.b.x+nx*offset,y:annotation.b.y+ny*offset},mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const label=annotation.textOverride??length.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':ext-a',annotation.a,a),line(annotation.id+':ext-b',annotation.b,b),line(annotation.id+':dim',a,b),textShape(annotation.id+':label',mid,label,0.16,Math.atan2(dy,dx))];
 }
 if(annotation.kind==='radial'){
  const end={x:annotation.center.x+annotation.radiusM*Math.cos(annotation.leaderAngleRad),y:annotation.center.y+annotation.radiusM*Math.sin(annotation.leaderAngleRad)},label=annotation.dimensionType==='diameter'?'Ø'+(annotation.radiusM*2).toFixed(annotation.precision)+' m':'R'+annotation.radiusM.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':radius',annotation.center,end),textShape(annotation.id+':label',end,label,0.16,annotation.leaderAngleRad)];
 }
 const angleA=Math.atan2(annotation.rayA.y-annotation.vertex.y,annotation.rayA.x-annotation.vertex.x),angleB=Math.atan2(annotation.rayB.y-annotation.vertex.y,annotation.rayB.x-annotation.vertex.x);
 let sweep=angleB-angleA;while(sweep<=-Math.PI)sweep+=Math.PI*2;while(sweep>Math.PI)sweep-=Math.PI*2;
 const radius=Math.max(Math.abs(annotation.offsetM),0.1),arc=Array.from({length:17},(_,index)=>{const angle=angleA+sweep*index/16;return{x:annotation.vertex.x+radius*Math.cos(angle),y:annotation.vertex.y+radius*Math.sin(angle)};});
 const degrees=Math.abs(sweep)*180/Math.PI,midAngle=angleA+sweep/2,at={x:annotation.vertex.x+(radius+0.12)*Math.cos(midAngle),y:annotation.vertex.y+(radius+0.12)*Math.sin(midAngle)};
 return [line(annotation.id+':ray-a',annotation.vertex,annotation.rayA),line(annotation.id+':ray-b',annotation.vertex,annotation.rayB),{id:annotation.id+':arc',type:'polyline',points:arc,layer:annotation.layer},textShape(annotation.id+':label',at,degrees.toFixed(annotation.precision)+'°',0.16,midAngle)];
}

function transformXrefShape(shape:Shape,xref:CadXref):Shape{
 const angle=xref.rotationDeg*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const transform=(p:Occt2DPoint):Occt2DPoint=>{const x=p.x*xref.scale.x,y=p.y*xref.scale.y;return{x:xref.insertion.x+x*cos-y*sin,y:xref.insertion.y+x*sin+y*cos};};
 return {...shape,id:xref.id+':'+shape.id,points:shape.points.map(transform),
  ...(shape.radius!==undefined?{radius:shape.radius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y))}:{}),
  ...(shape.ellipse?{ellipse:{...shape.ellipse,center:transform(shape.ellipse.center),majorRadius:shape.ellipse.majorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),minorRadius:shape.ellipse.minorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),rotationRad:shape.ellipse.rotationRad+angle}}:{}),
  ...(shape.annotation?.rotation!==undefined?{annotation:{...shape.annotation,rotation:shape.annotation.rotation+angle}}:{})};
}

function toOcctEntity(shape: Shape): Occt2DEntity | null {
  if (shape.type === 'circle' && shape.points[0] && shape.radius && shape.radius > 0) {
    return { id: shape.id, type: 'circle', center: shape.points[0], radius: shape.radius };
  }
  if (shape.type === 'line' && shape.points.length >= 2) {
    return { id: shape.id, type: 'line', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'rect' && shape.points.length >= 2) {
    return { id: shape.id, type: 'rect', points: [shape.points[0], shape.points[1]] };
  }
  if(shape.type==='polyline'&&shape.ellipse){return {id:shape.id,type:'ellipse',center:shape.ellipse.center,majorRadius:shape.ellipse.majorRadius,minorRadius:shape.ellipse.minorRadius,rotationRad:shape.ellipse.rotationRad};}
  if (shape.type === 'polyline' && shape.points.length >= 2) {
    return { id: shape.id, type: 'polyline', points: shape.points, closed: shape.closed, bulges: shape.bulges };
  }
  return null;
}

export default function Occt2DDraftingViewport({ targetWindow, initialShapes, initialDocumentStore, onShapesChange, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shapesRef = useRef<Shape[]>(initialShapes);
  const pathsRef = useRef<Occt2DPoint[][]>([]);
  const geometryReleaseRef = useRef<(() => Promise<void>) | null>(null);
  const documentStoreRef = useRef(restoreOcct2DDocumentStore(initialDocumentStore, initialShapes));
  const toolRef = useRef<Tool>('select');
  const commandSessionRef = useRef<OcctCommandSession | null>(null);
  const aquaSessionRef = useRef<AquaCadCommandSession | null>(null);
  const editSessionRef = useRef<{ command:string; stage:number; ids:string[]; base?:Occt2DPoint; axisStart?:Occt2DPoint; distance?:number } | null>(null);
  const panRef = useRef({ x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 });
  const panModeRef = useRef(false);
  const viewRef = useRef({ scale: 48, ox: 0, oy: 0 });
  const cursorWorldRef = useRef<Occt2DPoint | null>(null);
  const snapRef = useRef<{ point: Occt2DPoint; kind: string } | null>(null);
  const selectionDragRef = useRef<{ start: Occt2DPoint; end: Occt2DPoint } | null>(null);
  const gripDragRef = useRef<{shapeId:string;grip:CadGrip;point:Occt2DPoint}|null>(null);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const activeLayerRef = useRef('0');
  const layersRef = useRef<Record<string,LayerStyle>>({'0':defaultLayerStyle()});
  const blocksRef = useRef<Record<string,Shape[]>>(Object.fromEntries(Object.entries(documentStoreRef.current.blocks??{}).map(([name,entities])=>[name,entities.map(entity=>({...entity,points:[...entity.points]})) as Shape[]])));
  const [status, setStatus] = useState('Open CASCADE 2D drafting ready.');
  const [tool, setTool] = useState<Tool>('select');
  const [geometryReady, setGeometryReady] = useState(false);
  const [kernelReady, setKernelReady] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [polarEnabled, setPolarEnabled] = useState(false);
  const [dynamicInputEnabled, setDynamicInputEnabled] = useState(true);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [layerVersion, setLayerVersion] = useState(0);
  const [cursorReadout, setCursorReadout] = useState<Occt2DPoint | null>(null);
  const [dynamicEntry, setDynamicEntry] = useState('');

  const commandPrompt = (command: string, step: number, fallback: string) => {
    const definition = resolveAquaCadCommand(command);
    if (!definition) return fallback;
    if (definition.id === 'rectangle' && step === 1) return 'Specify opposite corner or enter length';
    return definition.steps[step]?.prompt ?? fallback;
  };

  const publish = useCallback((next: Shape[]) => {
    let constrained=next;
    try { constrained=applyDocumentConstraints(next,documentStoreRef.current.services?.constraints??[]); }
    catch(error){setStatus('Geometry change rejected by parametric constraints: '+(error instanceof Error?error.message:String(error)));return;}
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, constrained);
    shapesRef.current = constrained;
    onShapesChange(constrained.filter(shape => !shape.id.startsWith('water-')));
    // The canvas renderer is driven by selectionVersion. Publishing geometry
    // must invalidate that render immediately or new circles/lines can remain
    // in the document model without being painted until an unrelated UI event.
    setSelectionVersion(version => version + 1);
  }, [onShapesChange]);

  const advanceDrawingCommand = useCallback((raw: string) => {
    const session = aquaSessionRef.current;
    if (!session) return false;
    if ((session.command.category==='draw'||session.command.category==='annotate') && layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing or annotating.');
      return true;
    }
    const activeStep=session.command.steps[session.stepIndex];
    let commandInput=raw;
    if(activeStep?.kind==='selection'&&(!raw.trim()||/^(ENTER|DONE|FINISH)$/i.test(raw.trim()))){
      const ids=[...selectedIdsRef.current].filter(id=>!id.startsWith('water-'));
      if(!ids.length&&!activeStep.optional){setStatus(session.command.label+': select at least one drawing object, then press Enter.');return true;}
      commandInput=ids.join(',');
    }
    const result = advanceAquaCadCommand(session, commandInput);
    if (result.status === 'prompt') {
      // TRIM's two selection phases are handled by the command interpreter;
      // once its pick-point prompt is reached, hand the final canvas pick to
      // the OCCT edit transaction. This avoids the select-tool pointer path
      // swallowing the trim pick after a selection-stage Enter.
      if (result.session.command.id === 'trim' && result.session.command.steps[result.session.stepIndex]?.key === 'pick') {
        const cutters = result.session.values.cutters;
        const targets = result.session.values.targets;
        const boundaryIds = Array.isArray(cutters) ? cutters as readonly string[] : [];
        // TRIM's second selection stage may still contain the first-stage
        // cutting edges because CAD selection is additive. Exclude cutters
        // from targets before handing the pair to the geometry transaction;
        // otherwise the command trims a boundary against itself and silently
        // leaves the actual target unchanged.
        const targetIdsRaw = Array.isArray(targets) ? targets as readonly string[] : [];
        const targetIds = targetIdsRaw.filter(id=>!boundaryIds.includes(id));
        if (!boundaryIds.length || !targetIds.length) {
          aquaSessionRef.current = result.session;
          setStatus('TRIM requires at least one cutting edge and a different target object.');
          return true;
        }
        aquaSessionRef.current = null;
        selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
        editSessionRef.current = { command:'TRIM', stage:0, ids:[boundaryIds[0],targetIds[0]] };
        setStatus(result.session.prompt + '.');
        return true;
      }
      aquaSessionRef.current = result.session;
      // LINE is continuous in CAD: each accepted endpoint commits the preceding
      // segment immediately while keeping the command active for another segment.
      if (result.session.command.id === 'line') {
        const start = result.session.values.start as { x:number; y:number } | undefined;
        const endpoints = result.session.values.next as readonly { x:number; y:number }[] | undefined;
        if (start && endpoints?.length) {
          const previous = endpoints.length > 1 ? endpoints[endpoints.length - 2] : start;
          const end = endpoints[endpoints.length - 1];
          if (Math.hypot(end.x-previous.x,end.y-previous.y)>1e-12) {
            publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'line',points:[previous,end],layer:activeLayerRef.current}]);
          }
        }
      }
      setStatus(result.session.prompt + '.');
      return true;
    }
    aquaSessionRef.current = null;
    if (result.status === 'cancelled') {
      setStatus('Drawing command cancelled.');
      return true;
    }
    if (result.status === 'error') {
      aquaSessionRef.current = session;
      setStatus(result.message);
      return true;
    }
    if(result.commandId==='matchprop'){
      const sourceIds=Array.isArray(result.values.source)?result.values.source as readonly string[]:[];
      const targetIds=Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
      try{
        if(sourceIds.length!==1)throw new Error('MATCHPROP requires exactly one source object.');
        const locked=shapesRef.current.filter(shape=>targetIds.includes(shape.id)&&(layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
        if(locked.length)throw new Error('MATCHPROP cannot modify locked target objects.');
        publish(matchDraftProperties(shapesRef.current,sourceIds[0],targetIds) as Shape[]);
        setStatus('MATCHPROP copied source properties to '+targetIds.filter(id=>id!==sourceIds[0]).length+' target object(s).');
      }catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if(result.commandId==='fence'||result.commandId==='lasso'){
      const rawPoints=Array.isArray(result.values.points)?result.values.points:[];
      const points=rawPoints.filter((value):value is {x:number;y:number}=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&'x'in value&&'y'in value&&Number.isFinite((value as {x:number;y:number}).x)&&Number.isFinite((value as {x:number;y:number}).y));
      if(points.length<(result.commandId==='fence'?2:3)){setStatus(result.commandId.toUpperCase()+': specify at least '+(result.commandId==='fence'?2:3)+' points.');return true;}
      const ids=result.commandId==='fence'?selectByFence(shapesRef.current as CanvasShape[],points):selectByLasso(shapesRef.current as CanvasShape[],points);
      ids.forEach(id=>selectedIdsRef.current.add(id));
      setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[...selectedIdsRef.current]},window.location.origin);
      setStatus((result.commandId==='fence'?'FENCE':'LASSO')+' selected '+ids.length+' object(s).');
      return true;
    }
    if (['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','matchprop','reverse','erase','join','explode'].includes(result.commandId)) {
      try {
        const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:Array.isArray(result.values.entity)?result.values.entity as readonly string[]:Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
        if(!ids.length) throw new Error(result.commandId.toUpperCase()+': no drawing entities were selected.');
        const selectedShapes=shapesRef.current.filter(shape=>ids.includes(shape.id));
        const cutterIds=[...(Array.isArray(result.values.cutters)?result.values.cutters as readonly string[]:[]),...(Array.isArray(result.values.boundaries)?result.values.boundaries as readonly string[]:[]),...(Array.isArray(result.values.path)?result.values.path as readonly string[]:[])];
        const locked=[...selectedShapes,...shapesRef.current.filter(shape=>cutterIds.includes(shape.id))].filter(shape=>layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')));
        if(locked.length) throw new Error('Cannot modify locked layer(s): '+[...new Set(locked.map(shape=>shape.layer))].join(', '));
        const asPoint=(key:string):Occt2DPoint=>{const value=result.values[key];if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value))throw new Error('Missing '+key+' point.');return {x:value.x,y:value.y};};
        let next:DraftEntity[];
        if(result.commandId==='erase') next=eraseDraftEntities(shapesRef.current,ids);
        else if(result.commandId==='reverse')next=reverseDraftEntities(shapesRef.current,ids);
        
        else if(result.commandId==='divide'||result.commandId==='measurepath'){
          if(ids.length!==1)throw new Error(result.commandId.toUpperCase()+' requires exactly one line or polyline.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('Selected path could not be found.');
          const markers=result.commandId==='divide'?divideDraftPath(source,Number(result.values.segments),()=> 'occt-'+crypto.randomUUID()):measureDraftPath(source,Number(result.values.distance),()=> 'occt-'+crypto.randomUUID());
          next=[...shapesRef.current,...markers];
        }
        else if(result.commandId==='lengthen'){
          if(ids.length!==1)throw new Error('LENGTHEN requires exactly one straight line.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('LENGTHEN could not find the selected line.');
          const changed=lengthenDraftLine(source,Number(result.values.distance));
          next=shapesRef.current.map(shape=>shape.id===source.id?changed as Shape:shape);
        } else if(result.commandId==='break'){
          if(ids.length!==1)throw new Error('BREAK requires exactly one straight line.');
          next=breakDraftLine(shapesRef.current,ids[0],asPoint('first'),asPoint('second'),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='align'){
          next=alignDraftEntities(shapesRef.current,ids,asPoint('sourceA'),asPoint('sourceB'),asPoint('targetA'),asPoint('targetB'),String(result.values.scale).toUpperCase()!=='NO');
        }
        else if(result.commandId==='trim'||result.commandId==='extend'){
          const boundaries=cutterIds;
          if(!boundaries.length||!ids.length) throw new Error(result.commandId.toUpperCase()+': select at least one boundary and one target.');
          const pick=result.commandId==='trim'?asPoint('pick'):undefined;
          let working=[...shapesRef.current];
          for(const targetId of ids){
            let target:DraftEntity|undefined=working.find(shape=>shape.id===targetId);
            if(!target) continue;
            for(const boundaryId of boundaries){
              const boundary=working.find(shape=>shape.id===boundaryId);
              if(!boundary) throw new Error('Cutting boundary no longer exists: '+boundaryId);
              const currentTarget: DraftEntity = target as DraftEntity;
              const changed:DraftEntity|null=result.commandId==='trim'
                ? trimDraftLine(currentTarget,boundary,pick!)
                : extendDraftLineToBoundary(currentTarget,boundary);
              working=working.filter(shape=>shape.id!==targetId);
              if(changed) working.push({...changed,points:[...changed.points]} as Shape);
              target=changed??undefined;
              if(!target) break;
            }
          }
          next=working;
        }
        else if(result.commandId==='fillet'||result.commandId==='chamfer'){
          if(ids.length!==1) throw new Error(result.commandId.toUpperCase()+': select exactly one polyline.');
          const entity=shapesRef.current.find(shape=>shape.id===ids[0]);
          const cornerIndex=Number(result.values.cornerIndex);
          const distance=Number(result.commandId==='fillet'?result.values.radius:result.values.distance);
          if(!entity||entity.type!=='polyline') throw new Error(result.commandId.toUpperCase()+': selected entity must be a polyline.');
          if(!Number.isInteger(cornerIndex)||cornerIndex<1||!Number.isFinite(distance)||distance<=0) throw new Error(result.commandId.toUpperCase()+': enter a valid one-based internal corner index and positive distance.');
          // The command prompt presents human-facing corner numbers starting at 1;
          // the geometry operation indexes the internal vertex array from 0.
          const changed=result.commandId==='fillet'
            ? filletPolylineCorner(entity,cornerIndex-1,distance)
            : chamferPolylineCorner(entity,cornerIndex-1,distance);
          next=shapesRef.current.map(shape=>shape.id===entity.id?{...changed,points:[...changed.points]} as Shape:shape);
        }
        else if(result.commandId==='join') next=joinDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='explode') next=explodeDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='move'||result.commandId==='copy'){
          const base=asPoint('base'),target=asPoint('target'),dx=target.x-base.x,dy=target.y-base.y;
          next=result.commandId==='move'?moveDraftEntities(shapesRef.current,ids,dx,dy):copyDraftEntities(shapesRef.current,ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='rotate') next=rotateDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.angle));
        else if(result.commandId==='scale') next=scaleDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.factor));
        else if(result.commandId==='mirror'){
          const mirrored=mirrorDraftEntities(shapesRef.current,ids,asPoint('axisStart'),asPoint('axisEnd'));
          if(String(result.values.erase).toUpperCase()==='YES') next=mirrored;
          else {
            const copies=mirrored.filter(entity=>ids.includes(entity.id)).map(entity=>({...entity,id:'occt-'+crypto.randomUUID()}));
            next=[...shapesRef.current,...copies];
          }
        } else if(result.commandId==='stretch'){
          const base=asPoint('base'),target=asPoint('target'),points=selectedShapes.flatMap(shape=>shape.points);
          const window={minX:Math.min(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxX:Math.max(...points.map(point=>point.x)),maxY:Math.max(...points.map(point=>point.y))};
          next=stretchDraftEntities(shapesRef.current,ids,window,target.x-base.x,target.y-base.y);
        } else if(result.commandId==='offset') {
          const sourceId=Array.isArray(result.values.entity)?String(result.values.entity[0]??''):String(result.values.entity??'');
          const source=shapesRef.current.find(shape=>shape.id===sourceId);
          if(!source) throw new Error('OFFSET: select one valid source entity.');
          next=[...shapesRef.current,offsetDraftLine(source,Number(result.values.distance),asPoint('side'),()=> 'occt-'+crypto.randomUUID())];
        } else if(result.commandId==='polararray') {
          next=polarArrayDraftEntities(shapesRef.current,ids,asPoint('center'),Number(result.values.count),Number(result.values.angle),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='patharray') {
          next=pathArrayDraftEntities(shapesRef.current,ids,Array.isArray(result.values.path)?String(result.values.path[0]??''):String(result.values.path??''),Number(result.values.count),String(result.values.align).toUpperCase()==='YES',()=> 'occt-'+crypto.randomUUID());
        } else {
          next=rectangularArrayDraftEntities(shapesRef.current,ids,Number(result.values.rows),Number(result.values.columns),Number(result.values.rowSpacing),Number(result.values.columnSpacing),()=> 'occt-'+crypto.randomUUID());
        }
        publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{}),...(entity.ellipse?{ellipse:{...entity.ellipse,center:{...entity.ellipse.center}}}:{})})) as Shape[]);
        setStatus(result.commandId.toUpperCase()+' completed for '+ids.length+' selected object(s).');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (['dimangular','dimradius','dimdiameter'].includes(result.commandId)) {
      const location=result.values.location as {x:number;y:number};
      const chosen=shapesRef.current.filter(shape=>selectedIdsRef.current.has(shape.id));
      const created:Shape[]=[];
      const makeLine=(a:Occt2DPoint,b:Occt2DPoint,annotation?:Shape['annotation']):Shape=>({id:'occt-'+crypto.randomUUID(),type:'line',points:[a,b],layer:activeLayerRef.current,...(annotation?{annotation}:{})});
      try {
        if(result.commandId==='dimangular') {
          const [one,two]=chosen as [Shape,Shape];
          const v1={x:one.points[1].x-one.points[0].x,y:one.points[1].y-one.points[0].y},v2={x:two.points[1].x-two.points[0].x,y:two.points[1].y-two.points[0].y};
          const cross=v1.x*v2.y-v1.y*v2.x;
          if(Math.abs(cross)<=1e-10) throw new Error('Angular dimension lines are parallel.');
          const delta={x:two.points[0].x-one.points[0].x,y:two.points[0].y-one.points[0].y};
          const t=(delta.x*v2.y-delta.y*v2.x)/cross;
          const center={x:one.points[0].x+t*v1.x,y:one.points[0].y+t*v1.y};
          const a1=Math.atan2(one.points[0].y-center.y,one.points[0].x-center.x),a2=Math.atan2(two.points[0].y-center.y,two.points[0].x-center.x);
          let sweep=((a2-a1+Math.PI*3)%(Math.PI*2))-Math.PI;
          if(Math.abs(sweep)<1e-9) throw new Error('The selected lines do not define an angle.');
          const radius=Math.hypot(location.x-center.x,location.y-center.y);
          const arc=Array.from({length:25},(_,i)=>({x:center.x+radius*Math.cos(a1+sweep*i/24),y:center.y+radius*Math.sin(a1+sweep*i/24)}));
          const degrees=Math.abs(sweep)*180/Math.PI,mid={x:center.x+radius*Math.cos(a1+sweep/2),y:center.y+radius*Math.sin(a1+sweep/2)};
          created.push({id:'occt-'+crypto.randomUUID(),type:'polyline',points:arc,layer:activeLayerRef.current});
          created.push(makeLine(mid,{x:mid.x+0.0001,y:mid.y},{kind:'dimension',text:degrees.toFixed(2)+'°',height:0.16}));
        } else {
          const entity=chosen[0];
          let center:Occt2DPoint,radius:number;
          if(entity.type==='circle'){center=entity.points[0];radius=entity.radius??0;}
          else {
            const a=entity.points[0],b=entity.points[1],bulge=entity.bulges?.[0]??0,chord=Math.hypot(b.x-a.x,b.y-a.y);
            if(Math.abs(bulge)<=1e-12||chord<=1e-12) throw new Error('Selected arc is invalid.');
            radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
            const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            center={x:mid.x-(b.y-a.y)/chord*offset,y:mid.y+(b.x-a.x)/chord*offset};
          }
          const angle=Math.atan2(location.y-center.y,location.x-center.x),unit={x:Math.cos(angle),y:Math.sin(angle)};
          const first=result.commandId==='dimdiameter'?{x:center.x-radius*unit.x,y:center.y-radius*unit.y}:center;
          const second=result.commandId==='dimdiameter'?{x:center.x+radius*unit.x,y:center.y+radius*unit.y}:{x:center.x+radius*unit.x,y:center.y+radius*unit.y};
          const labelPoint={x:(first.x+second.x)/2,y:(first.y+second.y)/2};
          const value=result.commandId==='dimdiameter'?2*radius:radius,style=documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
          created.push(makeLine(first,second));
          created.push(makeLine(labelPoint,{x:labelPoint.x+0.0001,y:labelPoint.y},{kind:'dimension',text:(result.commandId==='dimdiameter'?'Ø':'R')+value.toFixed(style.precision)+style.suffix,height:style.textHeight}));
        }
        publish([...shapesRef.current,...created]);setStatus(result.commandId.toUpperCase()+' annotation created.');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (result.commandId === 'block') {
      const name=String(result.values.name??'').trim();
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      const base=asBlockPoint(result.values.base);
      const source=shapesRef.current.filter(shape=>ids.includes(shape.id));
      if(!name||!source.length){setStatus('BLOCK requires a name and at least one selected drawing entity.');return true;}
      const copy=source.map(shape=>transformBlockShape(shape,base,{x:0,y:0},1,0));
      blocksRef.current[name]=copy;
      documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
      targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
      setStatus('Block definition '+name+' created with '+copy.length+' editable entities.');
      return true;
    }
    if (result.commandId === 'insert') {
      const name=String(result.values.name??'').trim(),source=blocksRef.current[name];
      const insertion=asBlockPoint(result.values.insertion),scale=Number(result.values.scale),rotation=Number(result.values.rotation);
      if(!source){
        targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion,scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
        setStatus('Requested saved project block '+name+' for insertion.');return true;
      }
      if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT requires a positive scale and finite rotation.');return true;}
      const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},insertion,scale,rotation));
      publish([...shapesRef.current,...inserted]);
      setStatus('Inserted block '+name+' ('+inserted.length+' entities).');
      return true;
    }
    if (result.commandId === 'line') {
      setStatus('LINE ended. All accepted segments are already committed to the OCCT drawing.');
      return true;
    }
    if (result.commandId === 'layer') {
      const action=String(result.values.action??'').toUpperCase(),name=String(result.values.name??'').trim();
      const current=layersRef.current[name]??defaultLayerStyle();
      if(!name){setStatus('Layer name cannot be empty.');return true;}
      if(action==='NEW'){
        if(layersRef.current[name]) setStatus('Layer already exists: '+name);
        else {layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
      } else if(action==='SET') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Current layer: '+name);}
      } else if(action==='ON'||action==='OFF') {
        layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='LOCK'||action==='UNLOCK') {
        layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='DELETE') {
        if(name==='0') setStatus('The default layer 0 cannot be deleted.');
        else if(shapesRef.current.some(shape=>shape.layer===name)) setStatus('Move or delete entities on '+name+' before deleting the layer.');
        else {delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
      } else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE') {
        const [source,target]=name.split(',').map(value=>value.trim());
        if(!source||!target||!layersRef.current[source]||source==='0') setStatus(action+' format: source-layer,target-layer.');
        else if(action!=='MERGE'&&layersRef.current[target]) setStatus('Target layer already exists: '+target);
        else if(action==='MERGE'&&!layersRef.current[target]) setStatus('Merge target layer does not exist: '+target);
        else {
          if(action!=='MERGE') layersRef.current[target]=layersRef.current[source];
          delete layersRef.current[source];if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape));
          setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
      } else if(action==='WALK') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
      } else if(action==='COLOR') {
        const [layerName,color]=name.split(',').map(value=>value.trim());
        if(!/^#[0-9a-f]{6}$/i.test(color||'')||!layersRef.current[layerName]) setStatus('COLOR layer-name,#RRGGBB is required for a known layer.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],color};setStatus('Layer '+layerName+' colour updated.');}
      } else if(action==='LINETYPE') {
        const [layerName,rawType]=name.split(',').map(value=>value.trim()),lineType=rawType?.toUpperCase();
        if(!layersRef.current[layerName]||!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType||''))setStatus('LINETYPE format: layer-name,CONTINUOUS|DASHED|CENTER|HIDDEN|PHANTOM.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],lineType:lineType as LayerStyle['lineType']};setStatus('Layer '+layerName+' linetype set to '+lineType+'.');}
      } else if(action==='LINEWEIGHT'||action==='TRANSPARENCY') {
        const [layerName,rawValue]=name.split(',').map(value=>value.trim()),value=Number(rawValue),valid=action==='LINEWEIGHT'?Number.isFinite(value)&&value>=0&&value<=2.11:Number.isFinite(value)&&value>=0&&value<=90;
        if(!layersRef.current[layerName]||!valid)setStatus(action+' format: layer-name,'+(action==='LINEWEIGHT'?'0–2.11 mm.':'0–90%.'));
        else {layersRef.current[layerName]=action==='LINEWEIGHT'?{...layersRef.current[layerName],lineWeightMm:value}:{...layersRef.current[layerName],transparency:value};setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');}
      } else if(action==='FREEZE'||action==='THAW') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],frozen:action==='FREEZE'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
      } else if(action==='PLOT'||action==='NOPLOT') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],plot:action==='PLOT'};setStatus('Layer '+name+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');}
      } else setStatus('Unsupported layer action: '+action);
      setLayerVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([layerName,item])=>({name:layerName,...item})),currentLayer:activeLayerRef.current},window.location.origin);
      return true;
    }
    if (layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing.');
      return true;
    }
    if (result.commandId === 'measure') {
      try {
        const first = result.values.first as { x:number; y:number };
        const second = result.values.second as { x:number; y:number };
        const measured = measureDraftPoints(first, second);
        setStatus('Distance: ' + measured.distance.toFixed(4) + ' m · ΔX ' + measured.deltaX.toFixed(4) + ' m · ΔY ' + measured.deltaY.toFixed(4) + ' m · Angle ' + measured.angleDegrees.toFixed(2) + '°');
      } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if(result.commandId==='hatch'||result.commandId==='unhatch'){
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      if(!ids.length){setStatus(result.commandId.toUpperCase()+': select at least one boundary.');return true;}
      const pattern=String(result.values.pattern||'ANSI31').toUpperCase();
      const scale=Number(result.values.scale??1),angle=Number(result.values.angle??45);
      if(result.commandId==='hatch'&&(!['ANSI31','ANSI32','ANSI33','SOLID'].includes(pattern)||!Number.isFinite(scale)||scale<=0||!Number.isFinite(angle))){
        setStatus('HATCH requires a supported pattern, positive scale and finite angle.');return true;
      }
      let changed=0;
      const next=shapesRef.current.map(shape=>{
        if(!ids.includes(shape.id))return shape;
        if(result.commandId==='unhatch'){if(!shape.hatch)return shape;const copy={...shape};delete copy.hatch;changed++;return copy;}
        if(shape.type!=='circle'&&shape.type!=='rect'&&!(shape.type==='polyline'&&shape.closed)){
          setStatus('HATCH skipped '+shape.id+': boundary must be a circle, rectangle or closed polyline.');return shape;
        }
        changed++;return {...shape,hatch:{pattern:pattern as Shape['hatch'] extends infer H?H extends {pattern:infer P}?P:never:never,scale,angle}};
      });
      publish(next);setStatus((result.commandId==='hatch'?'HATCH applied to ':'HATCH removed from ')+changed+' boundary/boundaries.');return true;
    }
    try {
      const entities = buildAquaCadCommandGeometry(
        result.commandId,
        result.values,
        () => 'occt-' + crypto.randomUUID(),
        activeLayerRef.current,
        documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE,
      );
      publish([...shapesRef.current, ...entities.map(entity => ({
        ...entity,
        points: [...entity.points],
        ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
         ...(entity.ellipse ? { ellipse: { ...entity.ellipse, center: { ...entity.ellipse.center } } } : {}),
      })) as Shape[]]);
      setStatus(result.commandId.toUpperCase() + ': ' + entities.length + ' OCCT drawing entity/entities committed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
    return true;
  }, [publish]);

  const setActiveTool = useCallback((next: Tool) => {
    toolRef.current = next;
    commandSessionRef.current = null;
    if (next === 'select') {
      aquaSessionRef.current = null;
      setStatus('Select objects or enter a CAD command.');
    } else {
      const commandName = next === 'rect' ? 'rectangle' : next;
      const definition = resolveAquaCadCommand(commandName);
      aquaSessionRef.current = definition ? beginAquaCadCommand(definition) : null;
      setStatus((definition?.label ?? next.toUpperCase()) + ': ' + (definition?.steps[0]?.prompt ?? 'Specify first point') + '.');
    }
    editSessionRef.current = null;
    setTool(next);
    setDynamicEntry('');
  }, []);

  const execute = useCallback((raw: string) => {
    const input = raw.trim();
    if (!input) return;
    const [name, ...args] = input.split(/\s+/);
    // While a staged command is active, unrecognised command-line tokens are
    // prompt answers (for example CIRCLE > 2P / 3P), not new commands.
    // A recognised command still cancels/replaces the current session.
    const activeDrawingSession = aquaSessionRef.current;
    if (activeDrawingSession && !resolveAquaCadCommand(name) && !/^(ESC|CANCEL)$/i.test(name)) {
      advanceDrawingCommand(input);
      return;
    }
    const definition = resolveAquaCadCommand(name);
    // A recognized command replaces the previous command atomically. Never
    // leave the interpreter, legacy edit transaction, or drawing-point session
    // active alongside the newly dispatched command.
    if (definition) {
      aquaSessionRef.current = null;
      commandSessionRef.current = null;
      editSessionRef.current = null;
      selectionDragRef.current = null;
    }
    const command = (definition?.id ?? name).toUpperCase();
    const editCommand = command;
    const selected = [...selectedIdsRef.current].filter(id => !id.startsWith('water-'));
    const lockedSelected = shapesRef.current.filter(shape => selected.includes(shape.id) && (layersRef.current[shape.layer]?.locked || (documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
    if (definition?.id === 'dimangular' || definition?.id === 'dimradius' || definition?.id === 'dimdiameter') {
      const needed=definition.id==='dimangular'?2:1;
      const chosen=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(chosen.length!==needed){setStatus(definition.label+': select '+needed+' valid drawing object(s) first.');return;}
      if(definition.id==='dimangular'&&chosen.some(shape=>shape.type!=='line')){setStatus('DIMANGULAR requires two straight line entities.');return;}
      if(definition.id!=='dimangular'&&chosen.some(shape=>shape.type!=='circle'&&!(shape.type==='polyline'&&shape.bulges?.some(value=>Math.abs(value)>1e-12)))){setStatus(definition.label+': select a circle or circular arc.');return;}
      const locationOnly={...definition,steps:[{key:'location',prompt:definition.id==='dimangular'?'Specify angular dimension arc location':'Specify radial dimension line location',kind:'point' as const}]};
      aquaSessionRef.current=beginAquaCadCommand(locationOnly);
      commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus(locationOnly.steps[0].prompt);return;
    }
    if (definition?.id === 'select') {
      commandSessionRef.current = null;
      aquaSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus('Select objects by clicking, window or crossing selection.');
      render();
      return;
    }
    if (definition?.id === 'deselect') {
      selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[]},window.location.origin);
      setStatus('Selection cleared.');return;
    }
    if(definition?.id==='fence'||definition?.id==='lasso'){
      aquaSessionRef.current=beginAquaCadCommand(definition);
      commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      setStatus(definition.steps[0].prompt+' — press Enter to finish.');
      return;
    }
    if (definition?.id === 'measure' && args.length === 0) {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0].prompt);
      return;
    }
    if (definition?.id === 'layer') {
      if (args.length >= 2) {
        const action=args[0].toUpperCase(),name=args.slice(1).join(' ');
        const current=layersRef.current[name]??defaultLayerStyle();
        if(action==='NEW'){if(layersRef.current[name]){setStatus('Layer already exists: '+name);return;}layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
        else if(action==='SET'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Current layer: '+name);}
        else if(action==='ON'||action==='OFF'){layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='LOCK'||action==='UNLOCK'){layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='DELETE'){if(name==='0'){setStatus('The default layer 0 cannot be deleted.');return;}if(shapesRef.current.some(shape=>shape.layer===name)){setStatus('Move or delete entities on '+name+' before deleting the layer.');return;}delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
        else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE'){
          const [source,target]=name.split(',').map(value=>value.trim());
          if(!source||!target||!layersRef.current[source]||source==='0'){setStatus(action+' format: source-layer,target-layer (source must exist and cannot be 0).');return;}
          if(action!=='MERGE'&&layersRef.current[target]){setStatus('Target layer already exists: '+target);return;}
          if(!layersRef.current[target]&&action==='MERGE'){setStatus('Merge target layer does not exist: '+target);return;}
          const moved=shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape);
          if(action==='RENAME'||action==='TRANSLATE') {layersRef.current[target]=layersRef.current[source];delete layersRef.current[source];}
          else delete layersRef.current[source];
          if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(moved);setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
        else if(action==='WALK'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
        else if(action==='COLOR'){
          const [layerName,color]=args.slice(1).join(' ').split(',').map(value=>value.trim());
          if(!layerName||!/^#[0-9a-f]{6}$/i.test(color||'')){setStatus('LAYER COLOR format: LAYER COLOR layer-name,#RRGGBB.');return;}
          const layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,color};setStatus('Layer '+layerName+' colour updated.');
        }
        else if(['LINETYPE','LINEWEIGHT','TRANSPARENCY'].includes(action)){
          const [layerName,rawValue]=args.slice(1).join(' ').split(',').map(value=>value.trim()),layer=layersRef.current[layerName],value=Number(rawValue);
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          if(action==='LINETYPE'){
            const lineType=String(rawValue||'').toUpperCase();
            if(!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType)){setStatus('Unsupported linetype: '+lineType);return;}
            layersRef.current[layerName]={...layer,lineType:lineType as LayerStyle['lineType']};
          }else if(action==='LINEWEIGHT'){
            if(!Number.isFinite(value)||value<0||value>2.11){setStatus('LINEWEIGHT must be between 0 and 2.11 mm.');return;}
            layersRef.current[layerName]={...layer,lineWeightMm:value};
          }else{
            if(!Number.isFinite(value)||value<0||value>90){setStatus('TRANSPARENCY must be between 0 and 90%.');return;}
            layersRef.current[layerName]={...layer,transparency:value};
          }
          setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');
        }
        else if(action==='FREEZE'||action==='THAW'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,frozen:action==='FREEZE'};setStatus('Layer '+layerName+' '+action.toLowerCase()+'.');
        }
        else if(action==='PLOT'||action==='NOPLOT'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,plot:action==='PLOT'};setStatus('Layer '+layerName+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');
        }
        else setStatus('Layer action must be NEW, SET, ON, OFF, LOCK, UNLOCK, COLOR, LINETYPE, LINEWEIGHT, TRANSPARENCY, FREEZE, THAW, PLOT, NOPLOT or DELETE.');
        setLayerVersion(value=>value+1);
        targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([name,item])=>({name,...item})),currentLayer:activeLayerRef.current},window.location.origin);
        render();return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('LAYER: enter action and layer name.');return;
    }




    if(definition?.id==='osnap'){setObjectSnapEnabled(value=>!value);setStatus('Object snap mode toggled.');return;}
    if(definition?.id==='ortho'){setOrthoEnabled(value=>!value);setStatus('Ortho mode toggled.');return;}
    if(definition?.id==='polar'){setPolarEnabled(value=>!value);setStatus('Polar tracking toggled.');return;}
    if(definition?.id==='grid'){setGridVisible(value=>!value);setStatus('Grid display toggled.');return;}
    if(definition?.id==='snap'){setGridSnapEnabled(value=>!value);setStatus('Grid snap toggled.');return;}
    if(definition?.id==='dynmode'){setDynamicInputEnabled(value=>!value);setStatus('Dynamic input mode toggled.');return;}


    if(definition?.id==='dimstyle'){
      const action=(args[0]||'LIST').toUpperCase(),value=args.slice(1).join(' ').trim(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]},style=services.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
      if(action==='LIST'){setStatus('DIMSTYLE: text '+style.textHeight+' m · arrows '+style.arrowSize+' m · precision '+style.precision+' · suffix "'+style.suffix+'".');return;}
      const number=Number(value);
      let nextStyle=style;
      if(action==='TEXTHEIGHT'&&Number.isFinite(number)&&number>0)nextStyle={...style,textHeight:number};
      else if(action==='ARROWSIZE'&&Number.isFinite(number)&&number>0)nextStyle={...style,arrowSize:number};
      else if(action==='PRECISION'&&Number.isInteger(number)&&number>=0&&number<=8)nextStyle={...style,precision:number};
      else if(action==='SUFFIX'&&value.length<=16)nextStyle={...style,suffix:value};
      else {setStatus('DIMSTYLE actions: LIST, TEXTHEIGHT positive-metres, ARROWSIZE positive-metres, PRECISION 0–8, SUFFIX text.');return;}
      documentStoreRef.current={...documentStoreRef.current,services:{...services,dimensionStyle:nextStyle}};
      onSave(documentStoreRef.current);setStatus('Dimension style '+action.toLowerCase()+' updated.');return;
    }

    if(definition?.id==='constraint'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      if(action==='LIST'){
        setStatus(services.constraints.length?services.constraints.map(item=>item.id+' '+item.kind.toUpperCase()).join(' · '):'No geometric constraints are defined.');
        return;
      }
      if(action==='CLEAR'){
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:[]}};
        onSave(documentStoreRef.current);setStatus('All parametric constraints cleared.');return;
      }
      if(action==='DELETE'){
        const id=args[1];if(!id||!services.constraints.some(item=>item.id===id)){setStatus('CONSTRAINT DELETE: constraint ID not found.');return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:services.constraints.filter(item=>item.id!==id)}};
        onSave(documentStoreRef.current);setStatus('Constraint '+id+' deleted.');return;
      }
      if(action==='SOLVE'){
        try{const next=applyDocumentConstraints(shapesRef.current,services.constraints);publish(next);setStatus('Parametric constraint solve completed ('+services.constraints.length+' constraints).');}
        catch(error){setStatus('Constraint solve failed: '+(error instanceof Error?error.message:String(error)));}
        return;
      }
      if(action!=='ADD'){setStatus('CONSTRAINT actions: ADD, LIST, DELETE, SOLVE, CLEAR.');return;}
      const kind=(args[1]||'').toUpperCase(),values=args.slice(2),id='constraint-'+crypto.randomUUID();
      const parsePointRef=(value:string)=>{if(!/^.+:\d+$/.test(value))throw new Error('Point references use entity-id:index, e.g. occt-id:0.');return value;};
      const parseXY=(value:string)=>{const pair=value.split(',').map(Number);if(pair.length!==2||pair.some(n=>!Number.isFinite(n)))throw new Error('Fixed point coordinates must be x,y.');return{x:pair[0],y:pair[1]};};
      let constraint:CadConstraint;
      try{
        if(['COINCIDENT','CONCENTRIC','HORIZONTAL','VERTICAL'].includes(kind)){
          if(values.length!==2)throw new Error(kind+' requires two point references.');
          constraint={id,kind:(kind==='CONCENTRIC'?'coincident':kind.toLowerCase()) as 'coincident'|'horizontal'|'vertical',a:parsePointRef(values[0]),b:parsePointRef(values[1])};
        }else if(kind==='FIXED'){
          if(values.length!==2)throw new Error('FIXED requires point-reference and x,y.');
          constraint={id,kind:'fixed',a:parsePointRef(values[0]),point:parseXY(values[1])};
        }else if(kind==='TANGENT'){
          if(values.length!==3)throw new Error('TANGENT requires circle-centre, line-start and line-end point references.');
          constraint={id,kind:'tangent',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2])};
        }else if(kind==='RADIUS'||kind==='DIAMETER'){
          if(values.length!==2)throw new Error(kind+' requires a circle centre reference and a value.');
          const amount=Number(values[1]);if(!Number.isFinite(amount)||amount<=0)throw new Error(kind+' must be positive.');
          constraint={id,kind:'radius',a:parsePointRef(values[0]),value:kind==='DIAMETER'?amount/2:amount};
        }else if(kind==='DISTANCE'||kind==='ANGLE'){
          if(values.length!==3)throw new Error(kind+' requires two point references and a value.');
          const value=Number(values[2]);if(!Number.isFinite(value)||(kind==='DISTANCE'&&value<0))throw new Error(kind+' value must be finite and valid.');
          constraint=kind==='DISTANCE'?{id,kind:'distance',a:parsePointRef(values[0]),b:parsePointRef(values[1]),value}:{id,kind:'angle',a:parsePointRef(values[0]),b:parsePointRef(values[1]),degrees:value};
        }else if(['PARALLEL','PERPENDICULAR','EQUAL'].includes(kind)){
          if(values.length!==4)throw new Error(kind+' requires four point references defining two segments.');
          constraint={id,kind:kind.toLowerCase() as 'parallel'|'perpendicular'|'equal',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2]),d:parsePointRef(values[3])};
        }else throw new Error('Supported constraints: COINCIDENT, CONCENTRIC, HORIZONTAL, VERTICAL, FIXED, DISTANCE, RADIUS, DIAMETER, ANGLE, PARALLEL, PERPENDICULAR, EQUAL, TANGENT.');
        const nextConstraints=[...services.constraints,constraint];
        applyDocumentConstraints(shapesRef.current,nextConstraints);
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:nextConstraints}};
        publish(shapesRef.current);
        setStatus(kind+' constraint applied and saved as '+id+'.');
      }catch(error){setStatus('CONSTRAINT '+kind+': '+(error instanceof Error?error.message:String(error)));}
      return;
    }

    if(definition?.id==='layout'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const name=args.slice(1).join(' ').trim();
      if(action==='LIST'){
        setStatus(services.layouts.length?services.layouts.map(item=>(item.id===services.activeLayoutId?'* ':'')+item.name+' ('+item.sheet+' '+item.orientation+')').join(' · '):'No paper layouts. Use LAYOUT NEW name [A4|A3|A2|A1|A0].');
        return;
      }
      if(action==='NEW'){
        const sheetToken=(args.find(value=>/^A[0-4]$/i.test(value))||'A3').toUpperCase() as 'A4'|'A3'|'A2'|'A1'|'A0';
        const layoutName=args.slice(1).filter(value=>!/^A[0-4]$/i.test(value)).join(' ').trim()||'Layout '+(services.layouts.length+1);
        const id='layout-'+crypto.randomUUID(),layout=createDefaultCadPaperLayout(id,layoutName,sheetToken);
        const next=upsertPaperLayout(services,layout);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:id}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+layoutName+' created on '+sheetToken+' sheet.');return;
      }
      const target=services.layouts.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      if(action==='SET'){
        if(!target){setStatus('LAYOUT SET: layout not found: '+name);return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,activeLayoutId:target.id}};
        onSave(documentStoreRef.current);setStatus('Active paper layout: '+target.name+'.');return;
      }
      if(action==='DELETE'){
        if(!target){setStatus('LAYOUT DELETE: layout not found: '+name);return;}
        const next=removePaperLayout(services,target.id);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:services.activeLayoutId===target.id?(next.layouts[0]?.id):services.activeLayoutId}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+target.name+' deleted.');return;
      }
      if(action==='ADDVIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT ADDVIEWPORT format: ADDVIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,scale.');return;}
        const viewport={id:'viewport-'+crypto.randomUUID(),name:'Viewport '+(layout.viewports.length+1),xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],center:{x:0,y:0},scale:values[4],rotationDeg:0,locked:true,visible:true};
        const next=upsertPaperLayout(services,{...layout,viewports:[...layout.viewports,viewport]});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport '+viewport.name+' added to '+layout.name+'.');return;
      }
      if(action==='DELETEVIEWPORT'){
        const [layoutName,viewportId]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT DELETEVIEWPORT requires a valid layout name and viewport ID.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.filter(item=>item.id!==viewportId)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport removed from '+layout.name+'.');return;
      }
      if(action==='VIEWPORTSCALE'){
        const [layoutName,viewportId,rawScale]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),scale=Number(rawScale);
        if(!layout||!Number.isFinite(scale)||scale<=0||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT VIEWPORTSCALE format: VIEWPORTSCALE layout-name|viewport-id|positive-scale.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.map(item=>item.id===viewportId?{...item,scale}:item)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Viewport scale updated.');return;
      }
      if(action==='PREVIEW'){
        const requested=args.slice(1).join(' ').trim(),layout=services.layouts.find(item=>item.id===requested||item.name.toLowerCase()===requested.toLowerCase())??services.layouts.find(item=>item.id===services.activeLayoutId)??services.layouts[0];
        if(!layout){setStatus('LAYOUT PREVIEW: create a paper layout first.');return;}
        const entities=toCadPlotEntities(shapesRef.current),all=entities.flatMap(entity=>entity.points),minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10,minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
        const radius=entities.reduce((value,entity)=>Math.max(value,entity.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
        const previewLayout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
        const styles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        const svg=renderCadLayoutSvg(previewLayout,entities,createPlotSettings(previewLayout,'SVG',{fitToPage:true}),styles),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        const popup=targetWindow.open(url,'_blank');
        if(!popup){URL.revokeObjectURL(url);setStatus('LAYOUT PREVIEW was blocked by the browser. Allow pop-ups for this workspace and retry.');return;}
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),60000);setStatus('Paper-space preview opened for '+layout.name+'.');return;
      }
      if(action==='TITLE'){
        const [layoutName,title,project,drawnBy,drawingNumber,revision]=args.slice(1).join(' ').split('|').map(value=>value.trim());
        const layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!title||!project){setStatus('LAYOUT TITLE format: TITLE layout-name|title|project|drawn-by|drawing-number|revision.');return;}
        const updated={...layout,titleBlock:{title,project,drawnBy:drawnBy??'',drawingNumber:drawingNumber??'',revision:revision??'A'}};
        const next=upsertPaperLayout(services,updated);documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Title block saved for '+layout.name+'.');return;
      }
      if(action==='VIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        const values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT VIEWPORT format: VIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,model-units-per-paper-mm.');return;}
        const viewport=layout.viewports[0];
        if(!viewport){setStatus('Selected layout has no viewport to edit.');return;}
        const updated={...layout,viewports:[{...viewport,xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],scale:values[4]}]};
        const next=upsertPaperLayout(services,updated);
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Viewport geometry and scale updated for '+layout.name+'.');return;
      }
      setStatus('LAYOUT actions: LIST, NEW, SET, DELETE, VIEWPORT, ADDVIEWPORT, DELETEVIEWPORT, VIEWPORTSCALE, TITLE, PREVIEW.');return;
    }

    if(definition?.id==='xref'){
      const action=(args[0]||'').toUpperCase(),name=args.slice(1).join(' ').trim();
      const services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const existing=services.xrefs.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      const persistBlocks=()=>{documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([key,entities])=>[key,entities.map(entity=>({...entity,points:entity.points.map(point=>({...point}))}))]))};};
      const openDxfPicker=(replace?:CadXref,transform?:{insertion:Occt2DPoint;scale:number;rotationDeg:number})=>{
        const picker=targetWindow.document.createElement('input');picker.type='file';picker.accept='.dxf,.DXF,application/dxf,text/plain';picker.style.display='none';
        picker.onchange=async()=>{
          const file=picker.files?.[0];picker.remove();if(!file)return;
          try{
            const imported=importDraftingDxf(await file.text());
            if(!imported.shapes.length)throw new Error('The selected DXF contains no supported model-space geometry.');
            const xref:CadXref=replace?{...replace,source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,...(transform?{insertion:transform.insertion,scale:{x:transform.scale,y:transform.scale},rotationDeg:transform.rotationDeg}:{})}:{id:'xref-'+crypto.randomUUID(),name:file.name.replace(/\.dxf$/i,''),source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,visible:true,locked:false,insertion:transform?.insertion??{x:0,y:0},scale:{x:transform?.scale??1,y:transform?.scale??1},rotationDeg:transform?.rotationDeg??0};
            const metresPerUnit=imported.metresPerDrawingUnit??1;
            const sourceShapes=imported.shapes.map(shape=>({...shape,points:shape.points.map(point=>({x:point.x*metresPerUnit,y:point.y*metresPerUnit})),...(shape.radius!==undefined?{radius:shape.radius*metresPerUnit}:{}),...(shape.ellipse?{ellipse:{...shape.ellipse,center:{x:shape.ellipse.center.x*metresPerUnit,y:shape.ellipse.center.y*metresPerUnit},majorRadius:shape.ellipse.majorRadius*metresPerUnit,minorRadius:shape.ellipse.minorRadius*metresPerUnit}}:{})})) as Shape[];
            sourceShapes.push(...imported.annotations.flatMap(annotation=>xrefAnnotationShapes(annotation)));
            blocksRef.current['__XREF__'+xref.id]=sourceShapes;
            const transformed=sourceShapes.map(shape=>transformXrefShape(shape,xref));
            const nextServices=attachExternalReference({...services,xrefs:services.xrefs.filter(item=>item.id!==xref.id)},xref);
            documentStoreRef.current={...documentStoreRef.current,services:nextServices};
            persistBlocks();
            publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(xref.id+':')),...transformed]);
            for(const layer of imported.layers)if(!layersRef.current[layer.name])layersRef.current[layer.name]={...defaultLayerStyle(),color:layer.color,lineType:layer.lineType as LayerStyle['lineType'],lineWeightMm:layer.lineWeightMm,visible:layer.visible,locked:layer.locked,plot:layer.plot};
            setLayerVersion(value=>value+1);onSave(documentStoreRef.current);
            setStatus('XREF '+(replace?'reloaded':'attached')+': '+xref.name+' · '+transformed.length+' entities'+(imported.warnings.length?' · '+imported.warnings.length+' DXF warning(s)':'')+'.');
          }catch(error){setStatus('XREF attach/reload failed: '+(error instanceof Error?error.message:String(error)));}
        };
        targetWindow.document.body.appendChild(picker);picker.click();
      };
      if(action==='ATTACH'){
        const rawPosition=args[1]??'0,0',position=rawPosition.split(',').map(Number),scale=Number(args[2]??1),rotationDeg=Number(args[3]??0);
        if(position.length!==2||position.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotationDeg)){setStatus('XREF ATTACH format: ATTACH [x,y] [positive-scale] [rotation-degrees].');return;}
        openDxfPicker(undefined,{insertion:{x:position[0],y:position[1]},scale,rotationDeg});return;
      }
      if(action==='RELOAD'){
        if(!existing){setStatus('XREF RELOAD: reference not found.');return;}
        openDxfPicker(existing);return;
      }
      if(action==='LIST'){
        setStatus(services.xrefs.length?services.xrefs.map(item=>item.name+' ['+item.status+'] '+(item.visible?'visible':'hidden')+' '+(item.locked?'locked':'unlocked')).join(' · '):'No external references attached.');
        return;
      }
      if(!existing){setStatus('XREF: specify ATTACH, RELOAD, LIST, SHOW, HIDE, LOCK, UNLOCK, UNLOAD or DETACH and a reference name.');return;}
      if(action==='UNLOAD'||action==='HIDE'){
        const next=setExternalReferenceState(services,existing.id,{visible:false});
        documentStoreRef.current={...documentStoreRef.current,services:next};
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' hidden from model space.');return;
      }
      if(action==='SHOW'){
        const source=blocksRef.current['__XREF__'+existing.id]??[];
        if(!source.length){setStatus('XREF source geometry is unavailable; use XREF RELOAD.');return;}
        const visible=setExternalReferenceState(services,existing.id,{visible:true});
        documentStoreRef.current={...documentStoreRef.current,services:visible};
        publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')),...source.map(shape=>transformXrefShape(shape,existing))]);
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' shown.');return;
      }
      if(action==='LOCK'||action==='UNLOCK'){
        documentStoreRef.current={...documentStoreRef.current,services:setExternalReferenceState(services,existing.id,{locked:action==='LOCK'})};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' '+(action==='LOCK'?'locked':'unlocked')+'.');return;
      }
      if(action==='DETACH'){
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        delete blocksRef.current['__XREF__'+existing.id];persistBlocks();
        documentStoreRef.current={...documentStoreRef.current,services:detachExternalReference(services,existing.id)};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' detached.');return;
      }
      setStatus('XREF action not supported: '+action+'.');return;
    }

    if (definition?.id === 'block') {
      if(args.length){
        const name=args.join(' ').trim();
        if(!name||!selected.length){setStatus('BLOCK: select geometry, then enter BLOCK name.');return;}
        blocksRef.current[name]=shapesRef.current.filter(shape=>selected.includes(shape.id)).map(shape=>({...shape,points:shape.points.map(point=>({...point}))}));
        documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
        targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
        setStatus('Project block definition requested: '+name+' ('+blocksRef.current[name].length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    if (definition?.id === 'insert') {
      if(args.length){
        const name=args[0],coord=(args[1]||'').split(',').map(Number),scale=Number(args[2]??1),rotation=Number(args[3]??0);
        if(coord.length!==2||coord.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT format: name x,y [scale] [rotation-degrees].');return;}
        const source=blocksRef.current[name];
        if(!source){
          targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion:{x:coord[0],y:coord[1]},scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
          setStatus('Requested saved project block '+name+' for insertion.');return;
        }
        const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},{x:coord[0],y:coord[1]},scale,rotation));
        publish([...shapesRef.current,...inserted]);setStatus('Inserted block '+name+' ('+inserted.length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    // All modify commands use the same staged interpreter and command-session
    // lifecycle. TRIM transfers only its final geometry pick to the edit executor
    // after the interpreter has completed both selection stages.
    const interpreterEdits=['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','erase','join','explode'];
    if(definition&&interpreterEdits.includes(definition.id)){
      if(lockedSelected.length){setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', '));return;}
      // Seed the preselected objects exactly once. The same session owns
      // the subsequent point prompts and final OCCT geometry transaction.
      let session=beginAquaCadCommand(definition);
      let seededComplete=false;
      if(selected.length&&definition.steps[0]?.kind==='selection'){
        const seedIds=definition.id==='trim'||definition.id==='extend'?selected.slice(0,1):selected;
        const seeded=advanceAquaCadCommand(session,seedIds.join(','));
        if(seeded.status==='prompt')session=seeded.session;
        else if(seeded.status==='complete')seededComplete=true;
        else if(seeded.status==='error'){setStatus(seeded.message);return;}
      }
      aquaSessionRef.current=session;commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      if(seededComplete){advanceDrawingCommand('ENTER');return;}
      setStatus(session.prompt+(session.command.steps[session.stepIndex]?.kind==='selection'?' — select objects, then press Enter':'.'));
      return;
    }
    if (definition?.category === 'draw' || definition?.category === 'annotate') {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0]?.prompt ?? definition.description);
      return;
    }
    if (definition?.id === 'select') { panModeRef.current=false; aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('SELECT: click an object or drag a window/crossing selection.');return; }
    if (definition?.id === 'pan') { panModeRef.current=true; toolRef.current='select';setTool('select');setStatus('PAN active: drag with the left mouse button or touch. Press Escape to exit.');return; }
    if (editCommand === 'JOIN' || editCommand === 'EXPLODE' || editCommand === 'J' || editCommand === 'X') {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (editCommand === 'JOIN' || editCommand === 'J') {
        try { if(selected.length<2) throw new Error('JOIN requires at least two selected connected lines or polylines.'); const next=joinDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('JOIN completed: selected curves combined into one polyline.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      } else {
        try { if(!selected.length) throw new Error('EXPLODE requires selected drawing entities.'); const next=explodeDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('EXPLODE completed: compound entities separated into editable components.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      }
      render();return;
    }
    if (editCommand === 'ERASE' || editCommand === 'DELETE' || editCommand === 'E') {
      if (lockedSelected.length) { setStatus('Cannot erase entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus('ERASE: select drawing objects first.'); return; }
      publish(eraseDraftEntities(shapesRef.current, selected).map(entity => ({...entity,points:[...entity.points]})) as Shape[]);
      selectedIdsRef.current.clear(); setSelectionVersion(value=>value+1); setStatus('Erased '+selected.length+' drawing object(s).'); return;
    }
    if (['MOVE','M','COPY','CO','ROTATE','RO','MIRROR','MI','SCALE','SC','OFFSET','O','TRIM','TR','EXTEND','EX','ARRAY','ARRAYRECT','POLARARRAY','PATHARRAY','FILLET','CHAMFER','STRETCH','S'].includes(editCommand)) {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus(editCommand+': select drawing objects first, then run the command.'); return; }
      const operation = ({M:'MOVE',CO:'COPY',RO:'ROTATE',MI:'MIRROR',SC:'SCALE',O:'OFFSET',TR:'TRIM',EX:'EXTEND',ARRAYRECT:'ARRAY',S:'STRETCH'} as Record<string,string>)[editCommand] || editCommand;
      if (operation === 'TRIM' || operation === 'EXTEND') {
        if (selected.length < 2) { setStatus(operation+': select a boundary and a target entity first.'); return; }
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': click the portion of the target to '+(operation==='TRIM'?'remove':'extend')+'.');
      } else if (operation === 'OFFSET') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('OFFSET: enter a positive distance in the dynamic input field.');
      } else if (operation === 'ARRAY') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.');
      } else {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': specify '+(operation==='MIRROR'?'first point of mirror axis':'base point')+'.');
      }
      setDynamicEntry('');
      return;
    }
    const spec = resolveOcctCommand(input);
    if (spec) { setActiveTool(spec.id === 'rectangle' ? 'rect' : spec.id); return; }
    if (command === 'U' || command === 'UNDO') {
      const nextStore = undoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Undo completed.');
      } else setStatus('Nothing to undo.');
      return;
    }
    if (command === 'REDO') {
      const nextStore = redoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Redo completed.');
      } else setStatus('Nothing to redo.');
      return;
    }
    if (command === 'PLOT') {
      const device=(args[0]||'PDF').toUpperCase();
      if(device!=='PDF'&&device!=='SVG'){setStatus('PLOT: choose PDF or SVG.');return;}
      try {
        const currentServices=documentStoreRef.current.services;
        const savedLayout=currentServices?(currentServices.layouts.find(item=>item.id===currentServices.activeLayoutId)??currentServices.layouts[0]):undefined;
        let layout=savedLayout??createDefaultCadPaperLayout();
        if(!savedLayout){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
          const all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(p=>p.x)):0,maxX=all.length?Math.max(...all.map(p=>p.x)):10;
          const minY=all.length?Math.min(...all.map(p=>p.y)):0,maxY=all.length?Math.max(...all.map(p=>p.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0);
          const width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          const viewport=layout.viewports[0];
          const scale=fitViewportScale(width,height,viewport.widthMm,viewport.heightMm);
          layout={...layout,viewports:[{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale}]};
        }
        const entities=toCadPlotEntities(shapesRef.current);
        const layerStyles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        let services=currentServices??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
        if(!savedLayout)services=upsertPaperLayout(services,layout);
        const savedSettings=services.plotSettings.find(item=>item.layoutId===layout.id);
        const options=args.slice(1).map(value=>value.toUpperCase());
        const settingsBase=savedSettings?{...savedSettings,device:device as 'PDF'|'SVG'}:createPlotSettings(layout,device as 'PDF'|'SVG');
        const settings={...settingsBase,monochrome:options.includes('MONOCHROME')?true:settingsBase.monochrome,lineweights:options.includes('NOLINEWEIGHTS')?false:settingsBase.lineweights,fitToPage:options.includes('FIT')?true:settingsBase.fitToPage};
        if(settings.fitToPage){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-')),all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10;
          const minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          layout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
          services=upsertPaperLayout(services,layout);
        }
        services={...services,plotSettings:[...services.plotSettings.filter(item=>item.layoutId!==layout.id),settings]};
        documentStoreRef.current={...documentStoreRef.current,services};
        const bytes=device==='PDF'?renderCadLayoutPdf(layout,entities,settings,layerStyles):new TextEncoder().encode(renderCadLayoutSvg(layout,entities,settings,layerStyles));
        const mime=device==='PDF'?'application/pdf':'image/svg+xml';
        const blob=new Blob([bytes],{type:mime});
        const url=URL.createObjectURL(blob);
        const link=targetWindow.document.createElement('a');
        link.href=url;link.download='aquacad-'+layout.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+device.toLowerCase();
        targetWindow.document.body.appendChild(link);link.click();link.remove();
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),1500);
        onSave(documentStoreRef.current);
        setStatus('PLOT: '+device+' sheet exported at paper scale 1:1 ('+entities.length+' model entities).');
      } catch(error){setStatus('PLOT failed: '+(error instanceof Error?error.message:String(error)));}
      return;
    }
    if (command === 'QSAVE' || command === 'SAVE') { onSave(documentStoreRef.current); setStatus('Project save requested with OCCT document and edit history.'); return; }
    if (command === 'NEW') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('New drawing started; linked water-network geometry retained.'); return;
    }
    if (command === 'ERASE' || command === 'DELETE') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('Drawing entities cleared.'); return;
    }
    if ((command === 'ZOOM' || command === 'ZOOMEXTENTS') && ['E', 'A'].includes((args[0] || 'E').toUpperCase())) {
      const canvas = canvasRef.current;
      viewRef.current = fitViewToShapes(shapesRef.current as CanvasShape[], canvas?.clientWidth || 800, canvas?.clientHeight || 600);
      setStatus('Zoom extents applied.'); setSelectionVersion(value => value + 1); return;
    }
    if (command === 'POLYGON') {
      const sides=Number(args[0]);
      const centerMatch=(args[1]||'').match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
      const radius=Number(args[2]);
      const mode=(args[3]||'INSCRIBED').toUpperCase();
      if(!centerMatch||!['INSCRIBED','CIRCUMSCRIBED'].includes(mode)){
        setStatus('POLYGON: enter sides centre-x,centre-y radius [INSCRIBED|CIRCUMSCRIBED].');return;
      }
      try {
        const polygon=createRegularPolygon({x:Number(centerMatch[1]),y:Number(centerMatch[2])},radius,sides,mode.toLowerCase() as 'inscribed'|'circumscribed');
        publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'polyline',points:[...polygon.points],layer:activeLayerRef.current,closed:true}]);
        setStatus('Regular '+sides+'-sided '+mode.toLowerCase()+' polygon created in the active layer.');
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      return;
    }
    if (command === 'MEASURE' || command === 'DIST') {
      const parsePoint = (value: string): Occt2DPoint | null => {
        const match = value.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (!match) return null;
        const point = { x: Number(match[1]), y: Number(match[2]) };
        return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
      };
      const a=parsePoint(args[0]||''),b=parsePoint(args[1]||'');
      if(!a||!b){setStatus('MEASURE: enter two points as x,y x,y (metres).');return;}
      const result=measureDraftPoints(a,b);
      setStatus('Distance: '+result.distance.toFixed(4)+' m · ΔX '+result.deltaX.toFixed(4)+' m · ΔY '+result.deltaY.toFixed(4)+' m · Angle '+result.angleDegrees.toFixed(2)+'°');
      return;
    }
    if (command === 'AREA') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('AREA: select a closed rectangle, circle or closed polyline first.');return;}
      const areas=entities.map(entity=>calculateDraftArea(entity));
      if(areas.some(area=>area===null)){setStatus('AREA: selection contains an open or unsupported boundary.');return;}
      const total=(areas as number[]).reduce((sum,area)=>sum+area,0);
      setStatus('Area: '+total.toFixed(4)+' m² · '+entities.length+' closed object(s).');
      return;
    }
    if (command === 'LIST') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('LIST: select drawing objects first.');return;}
      setStatus(entities.map(entity=>entity.type.toUpperCase()+' · layer '+entity.layer+' · '+entity.points.length+' point(s) · '+calculateDraftLength(entity).toFixed(3)+' m').join(' | '));
      return;
    }
    setStatus(definition
      ? definition.label + ': registered command workflow; OCCT operation is not implemented yet.'
      : 'Unknown command: ' + name);
  }, [onSave, onShapesChange, publish, setActiveTool]);

  useEffect(() => {
    let cancelled = false;
    setStatus('Initializing Open CASCADE WebAssembly kernel…');
    void getOcctWorker().then(() => {
      if (!cancelled) {
        setKernelReady(true);
        setStatus('OCCT kernel ready; 2D drafting commands are available.');
      }
    }).catch(error => {
      if (!cancelled) setStatus('OCCT worker initialization failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const handleShortcut=(event:KeyboardEvent,syncParent:boolean)=>{
      if(event.target instanceof HTMLCanvasElement) return;
      if(event.key==='F8'){
        event.preventDefault();event.stopPropagation();
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else if(event.key==='F10'){
        event.preventDefault();event.stopPropagation();
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
    };
    const inViewport=(event:KeyboardEvent)=>handleShortcut(event,true);
    const inHostPage=(event:KeyboardEvent)=>handleShortcut(event,false);
    targetWindow.addEventListener('keydown',inViewport,true);
    if(targetWindow!==window) window.addEventListener('keydown',inHostPage,true);
    return ()=>{
      targetWindow.removeEventListener('keydown',inViewport,true);
      if(targetWindow!==window) window.removeEventListener('keydown',inHostPage,true);
    };
  },[targetWindow,orthoEnabled,polarEnabled]);

  useEffect(() => {
    const host=targetWindow as Window & {
      __AQUACAD_OCCT_EXECUTE__?: (command:string)=>void;
      __AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void;
    };
    const executeFromHost=(command:string)=>execute(command);
    const pointerFromHost=(phase:string,x:number,y:number,button=0,deltaY=0,modifiers:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean}={})=>{
      const canvas=canvasRef.current;if(!canvas)return;
      const rect=canvas.getBoundingClientRect();
      const event={
        clientX:rect.left+Math.max(0,Math.min(1,x))*rect.width,
        clientY:rect.top+Math.max(0,Math.min(1,y))*rect.height,
        button,pointerId:1,currentTarget:canvas,deltaY,shiftKey:Boolean(modifiers.shiftKey),ctrlKey:Boolean(modifiers.ctrlKey),altKey:Boolean(modifiers.altKey),metaKey:Boolean(modifiers.metaKey),
        preventDefault:()=>{},stopPropagation:()=>{},
      };
      if(phase==='pointerdown') nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointermove') nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
      else if(phase==='pointerup') nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointercancel') nativeCanvasHandlersRef.current.pointerCancel();
      else if(phase==='wheel') nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    };
    host.__AQUACAD_OCCT_EXECUTE__=executeFromHost;
    host.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const parentHost=targetWindow.parent as Window & {__AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void};
    parentHost.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const listener = (event: MessageEvent) => {
      if (event.origin !== targetWindow.location.origin) return;
      const data = event.data;
      if (data?.type === 'AQUACAD_CADCRAFT_COMMAND') { const commandText=String(data.text||''); execute(commandText); }
      if (data?.type === 'AQUACAD_ENGINE_SYNC' && Array.isArray(data.shapes)) {
        const incoming = data.shapes as Shape[];
        // The parent broadcasts after every viewport edit. Do not reset the
        // transaction history when the incoming document is byte-for-byte the
        // same drawing; doing so would silently disable Undo/Redo after save sync.
        const stableDocumentKey=(items:Shape[])=>JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)));
        const currentDrawing=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
        const incomingDrawing=incoming.filter(shape=>!shape.id.startsWith('water-'));
        const documentChanged=stableDocumentKey(incoming)!==stableDocumentKey(shapesRef.current);
        const drawingChanged=stableDocumentKey(incomingDrawing)!==stableDocumentKey(currentDrawing);
        if (documentChanged) {
          shapesRef.current = incoming;
          documentStoreRef.current = createOcct2DDocumentStore(incoming);
        }
        if (typeof data.currentLayer === 'string' && data.currentLayer.trim()) activeLayerRef.current = data.currentLayer;
        if (Array.isArray(data.layers)) {
          const nextLayers:Record<string,LayerStyle>={};
          for (const item of data.layers as Array<{name?:string;visible?:boolean;locked?:boolean;color?:string;lineType?:string;lineWeightMm?:number;transparency?:number;plot?:boolean;frozen?:boolean}>) {
            const name=String(item.name||'').trim(); if(!name) continue;
            const base=defaultLayerStyle();
            const lineTypes=['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'];
            const lineType=lineTypes.includes(String(item.lineType||'').toUpperCase())?String(item.lineType).toUpperCase() as LayerStyle['lineType']:'CONTINUOUS';
            nextLayers[name]={visible:item.visible!==false,locked:Boolean(item.locked),color:/^#[0-9a-f]{6}$/i.test(String(item.color||''))?String(item.color):base.color,lineType,lineWeightMm:Number.isFinite(item.lineWeightMm)?Math.max(0,Math.min(2.11,Number(item.lineWeightMm))):base.lineWeightMm,transparency:Number.isFinite(item.transparency)?Math.max(0,Math.min(90,Number(item.transparency))):0,plot:item.plot!==false,frozen:Boolean(item.frozen)};
          }
          layersRef.current={...nextLayers,'0':nextLayers['0']??defaultLayerStyle()};
          setLayerVersion(value=>value+1);
        }
        if (Array.isArray(data.selectedIds)) {
          selectedIdsRef.current = new Set(data.selectedIds.filter((id: unknown): id is string => typeof id === 'string'));
          setSelectionVersion(value => value + 1);
        }
        const settings = data.settings || {};
        if (typeof settings.GRID === 'boolean') setGridVisible(settings.GRID);
        if (typeof settings.OSNAP === 'boolean') setObjectSnapEnabled(settings.OSNAP);
        if (typeof settings.SNAP === 'boolean') setGridSnapEnabled(settings.SNAP);
        if (typeof settings.ORTHO === 'boolean') setOrthoEnabled(settings.ORTHO);
        if (typeof settings.POLAR === 'boolean') setPolarEnabled(settings.POLAR);
        // Parent-to-viewport synchronization is often repeated after parent renders.
        // Only publish back when the actual user drawing changed; otherwise this
        // callback creates a new parent array, retriggers AQUACAD_ENGINE_SYNC and
        // can enter a React update-depth loop that blocks command dispatch.
        if (drawingChanged) onShapesChange(incomingDrawing);
      }
      if (data?.type === 'AQUACAD_SETTING') {
        if (data.key === 'GRID') { setGridVisible(Boolean(data.value)); setStatus(data.value ? 'Grid enabled.' : 'Grid hidden.'); }
        if (data.key === 'OSNAP') setObjectSnapEnabled(Boolean(data.value));
        if (data.key === 'SNAP') setGridSnapEnabled(Boolean(data.value));
        if (data.key === 'ORTHO') setOrthoEnabled(Boolean(data.value));
        if (data.key === 'POLAR') setPolarEnabled(Boolean(data.value));
        if (data.key === 'DYNINPUT') setDynamicInputEnabled(Boolean(data.value));
      }
    };
    targetWindow.addEventListener('message', listener);
    // Listener registration must not reset the active command prompt/status.
    return () => { targetWindow.removeEventListener('message', listener); if(host.__AQUACAD_OCCT_EXECUTE__===executeFromHost) delete host.__AQUACAD_OCCT_EXECUTE__; if(host.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete host.__AQUACAD_OCCT_POINTER__; if(parentHost.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete parentHost.__AQUACAD_OCCT_POINTER__; };
  }, [execute, onShapesChange, targetWindow]);

  // Keep the OCCT model/document in sync when the host imports or replaces
  // drawing entities (for example, from DXF), while avoiding duplicate history
  // entries for changes already committed by this viewport.
  useEffect(() => {
    const current = shapesRef.current.filter(shape => !shape.id.startsWith('water-'));
    if (JSON.stringify(current) === JSON.stringify(initialShapes)) return;
    const waterEntities = shapesRef.current.filter(shape => shape.id.startsWith('water-'));
    const next = [...waterEntities, ...initialShapes];
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, initialShapes);
    shapesRef.current = next;
    selectedIdsRef.current = new Set([...selectedIdsRef.current].filter(id => next.some(shape => shape.id === id)));
    setSelectionVersion(value => value + 1);
    render();
  }, [initialShapes]);

  useEffect(() => {
    let cancelled = false;
    let nextRelease: (() => Promise<void>) | null = null;
    const entities = shapesRef.current.filter(shape => layersRef.current[shape.layer]?.visible !== false).map(toOcctEntity).filter((item): item is Occt2DEntity => item !== null);
    if (!entities.length) {
      pathsRef.current = [];
      setGeometryReady(true);
      void geometryReleaseRef.current?.();
      geometryReleaseRef.current = null;
      return;
    }
    setGeometryReady(false);
    void buildOcct2DGeometry(entities).then(async geometry => {
      if (cancelled) { await geometry.release(); return; }
      nextRelease = geometry.release;
      const previous = geometryReleaseRef.current;
      geometryReleaseRef.current = geometry.release;
      pathsRef.current = geometry.edgePaths.map(path => [...path]);
      setGeometryReady(true);
      if (previous) await previous();
      // A geometry rebuild can finish after a user command. Do not overwrite
      // the command's completion/prompt status with this background diagnostic.
    }).catch(error => {
      if (!cancelled) setStatus('OCCT geometry error: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; void nextRelease; };
  }, [initialShapes, layerVersion]);

  const worldToScreen = (point: Occt2DPoint, width: number, height: number) => worldToCanvas(point, width, height, viewRef.current);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#85898D'; ctx.fillRect(0, 0, width, height);
    const topLeft = canvasToWorld({ x: 0, y: 0 }, width, height, viewRef.current);
    const bottomRight = canvasToWorld({ x: width, y: height }, width, height, viewRef.current);
    const lowerX = Math.min(topLeft.x, bottomRight.x), upperX = Math.max(topLeft.x, bottomRight.x);
    const lowerY = Math.min(topLeft.y, bottomRight.y), upperY = Math.max(topLeft.y, bottomRight.y);
    const grid = adaptiveGrid(viewRef.current.scale);
    const drawGrid = (step: number, color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      const startX = Math.floor(lowerX / step) * step, endX = Math.ceil(upperX / step) * step;
      const startY = Math.floor(lowerY / step) * step, endY = Math.ceil(upperY / step) * step;
      for (let x = startX, count = 0; x <= endX && count < 600; x += step, count++) {
        const sx = worldToScreen({ x, y: 0 }, width, height).x; ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
      }
      for (let y = startY, count = 0; y <= endY && count < 600; y += step, count++) {
        const sy = worldToScreen({ x: 0, y }, width, height).y; ctx.moveTo(0, sy); ctx.lineTo(width, sy);
      }
      ctx.stroke();
    };
    if (gridVisible) {
      drawGrid(grid.minor, '#AEB6BC', 0.55);
      drawGrid(grid.major, '#D5D9DC', 1);
    }
    const origin = worldToScreen({ x: 0, y: 0 }, width, height);
    ctx.strokeStyle = '#D65A5A'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(width, origin.y); ctx.stroke();
    ctx.strokeStyle = '#4A9B74'; ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, height); ctx.stroke();
    ctx.strokeStyle = '#152C3A'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    for (const path of pathsRef.current) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(path[0], width, height); ctx.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) { const point = worldToScreen(path[i], width, height); ctx.lineTo(point.x, point.y); }
      ctx.stroke();
    }
    for (const shape of shapesRef.current) {
      const layerStyle=layersRef.current[shape.layer];
      if (layerStyle?.visible === false || layerStyle?.frozen) continue;
      const selected = selectedIdsRef.current.has(shape.id);
      ctx.save();
      ctx.strokeStyle = selected ? '#FFB000' : (layersRef.current[shape.layer]?.color || '#152C3A');
      ctx.lineWidth = selected ? 2.6 : cadLayerStrokeWidth(layerStyle?.lineWeightMm ?? 0.18);
      ctx.globalAlpha = selected ? 1 : cadLayerOpacity(layerStyle?.transparency ?? 0);
      ctx.setLineDash(selected ? [] : cadLayerDashPattern(layerStyle?.lineType ?? 'CONTINUOUS',viewRef.current.scale));
      ctx.beginPath();
      if (shape.type === 'circle' && shape.points[0] && Number.isFinite(shape.radius) && (shape.radius ?? 0) > 0) {
        const center = worldToScreen(shape.points[0], width, height);
        ctx.arc(center.x, center.y, (shape.radius ?? 0) * viewRef.current.scale, 0, Math.PI * 2);
      } else if (shape.type === 'polyline' && shape.ellipse) {
        const center = worldToScreen(shape.ellipse.center, width, height);
        ctx.ellipse(center.x, center.y,
          shape.ellipse.majorRadius * viewRef.current.scale,
          shape.ellipse.minorRadius * viewRef.current.scale,
          -shape.ellipse.rotationRad, 0, Math.PI * 2);
      } else {
        const points = shape.type === 'rect' && shape.points.length >= 2
          ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }, shape.points[0]]
          : shape.points;
        points.forEach((point, index) => {
          const screen = worldToScreen(point, width, height);
          if (index === 0) ctx.moveTo(screen.x, screen.y);
          else ctx.lineTo(screen.x, screen.y);
        });
        if (shape.type === 'polyline' && shape.closed && points.length > 2) ctx.closePath();
      }
      ctx.stroke();
      if(shape.hatch&&(shape.type==='circle'||shape.type==='rect'||(shape.type==='polyline'&&shape.closed))){
        ctx.save();ctx.clip();
        if(shape.hatch.pattern==='SOLID'){ctx.fillStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.28;ctx.fill();}
        else{
          const spacing=Math.max(3,Math.min(200,shape.hatch.scale*12*viewRef.current.scale));
          const diagonal=Math.hypot(width,height),centerX=width/2,centerY=height/2;
          ctx.translate(centerX,centerY);ctx.rotate(-shape.hatch.angle*Math.PI/180);
          ctx.strokeStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.75;ctx.lineWidth=0.8;ctx.setLineDash([]);
          const families=shape.hatch.pattern==='ANSI32'?2:shape.hatch.pattern==='ANSI33'?3:1;
          for(let family=0;family<families;family++){
            const offset=family*spacing/families;
            for(let y=-diagonal;y<=diagonal;y+=spacing){ctx.beginPath();ctx.moveTo(-diagonal,y+offset);ctx.lineTo(diagonal,y+offset);ctx.stroke();}
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // Selected entities expose AutoCAD-style square grips. These are screen-space
    // controls; geometry remains in drawing units and is committed through publish().
    for(const shape of shapesRef.current){
      if(!selectedIdsRef.current.has(shape.id))continue;
      for(const grip of getEntityGrips(shape as CanvasShape)){
        const p=grip.point,screen=worldToScreen(p,width,height);
        ctx.save();ctx.fillStyle=gripDragRef.current?.shapeId===shape.id&&gripDragRef.current.grip.id===grip.id?'#FFB000':'#FFFFFF';
        ctx.strokeStyle='#1769AA';ctx.lineWidth=1.25;ctx.fillRect(screen.x-4,screen.y-4,8,8);ctx.strokeRect(screen.x-4,screen.y-4,8,8);ctx.restore();
      }
    }
    const selection = selectionDragRef.current;
    if (selection) {
      const a = worldToScreen(selection.start, width, height), b = worldToScreen(selection.end, width, height);
      const leftToRight = selection.end.x >= selection.start.x;
      ctx.save(); ctx.fillStyle = leftToRight ? '#4A90E222' : '#20A07022';
      ctx.strokeStyle = leftToRight ? '#4A90E2' : '#20A070'; ctx.lineWidth = 1; ctx.setLineDash([5, 3]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    const snap = snapRef.current;
    if (snap) {
      const p = worldToScreen(snap.point, width, height);
      ctx.save(); ctx.strokeStyle = '#E33E32'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y); ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9); ctx.stroke(); ctx.restore();
    }
    const commandSession = commandSessionRef.current;
    const aquaSession = aquaSessionRef.current;
    const cursor = cursorWorldRef.current;
    if (aquaSession && cursor) {
      const values = aquaSession.values;
      const accepted = Object.values(values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const preview = [...accepted, cursor];
      const first = accepted[0];
      const activePrompt=aquaSession.command.steps[aquaSession.stepIndex];
      const rectangleDistancePrompt=aquaSession.command.id==='rectangle'&&activePrompt?.kind==='distance'&&(aquaSession.stepIndex===1||aquaSession.stepIndex===2);
      if (first && (activePrompt?.kind === 'point' || (activePrompt?.kind === 'distance' && ['circle','rectangle','polygon','ellipse','text','insert','scale'].includes(aquaSession.command.id)) || (activePrompt?.kind === 'text' && ['text','leader'].includes(aquaSession.command.id)))) {
        const a = worldToScreen(first, width, height);
        const rawB = worldToScreen(cursor, width, height);
        const rectangleLength=Number(aquaSession.values.length);
        const b = aquaSession.command.id==='rectangle'&&aquaSession.stepIndex===2&&Number.isFinite(rectangleLength)
          ? worldToScreen({x:first.x+rectangleLength,y:first.y+Math.abs(cursor.y-first.y)},width,height)
          : rawB;
        ctx.save();
        ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
        if (['line','polyline','spline','fence','lasso'].includes(aquaSession.command.id)) {
          preview.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
        } else if (aquaSession.command.id === 'rectangle') {
          ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
        } else if (aquaSession.command.id === 'circle') {
          ctx.arc(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),0,Math.PI*2);
        } else if (aquaSession.command.id === 'ellipse') {
          const axisStart=aquaSession.values.axisStart as {x:number;y:number}|undefined;
          const axisEnd=aquaSession.values.axisEnd as {x:number;y:number}|undefined;
          if(axisStart&&axisEnd){
            const center={x:(axisStart.x+axisEnd.x)/2,y:(axisStart.y+axisEnd.y)/2};
            const major=Math.hypot(axisEnd.x-axisStart.x,axisEnd.y-axisStart.y)/2;
            const minor=Math.hypot(cursor.x-center.x,cursor.y-center.y);
            const cp=worldToScreen(center,width,height);
            ctx.ellipse(cp.x,cp.y,major*viewRef.current.scale,minor*viewRef.current.scale,-Math.atan2(axisEnd.y-axisStart.y,axisEnd.x-axisStart.x),0,Math.PI*2);
          } else {
            ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);
          }
        } else if (aquaSession.command.id === 'polygon') {
          const sides=Number(aquaSession.values.sides);
          const radius=Math.hypot(cursor.x-first.x,cursor.y-first.y);
          if(Number.isInteger(sides)&&sides>=3&&sides<=1000&&radius>0){
            const mode=String(aquaSession.values.mode??'INSCRIBED').toUpperCase();
            const vertexRadius=mode==='CIRCUMSCRIBED'?radius/Math.cos(Math.PI/sides):radius;
            const offset=mode==='CIRCUMSCRIBED'?-Math.PI/sides:0;
            for(let index=0;index<sides;index++){
              const angle=offset+index*2*Math.PI/sides;
              const p=worldToScreen({x:first.x+vertexRadius*Math.cos(angle),y:first.y+vertexRadius*Math.sin(angle)},width,height);
              if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
            }
            ctx.closePath();
          }
        } else if (aquaSession.command.id === 'arc') {
          const start=aquaSession.values.start as {x:number;y:number}|undefined;
          const through=aquaSession.values.through as {x:number;y:number}|undefined;
          if(start&&through){
            const determinant=2*(start.x*(through.y-cursor.y)+through.x*(cursor.y-start.y)+cursor.x*(start.y-through.y));
            if(Math.abs(determinant)>1e-10){
              const aa=start.x*start.x+start.y*start.y,bb=through.x*through.x+through.y*through.y,cc=cursor.x*cursor.x+cursor.y*cursor.y;
              const center={x:(aa*(through.y-cursor.y)+bb*(cursor.y-start.y)+cc*(start.y-through.y))/determinant,y:(aa*(cursor.x-through.x)+bb*(start.x-cursor.x)+cc*(through.x-start.x))/determinant};
              const radius=Math.hypot(start.x-center.x,start.y-center.y);
              const a0=Math.atan2(start.y-center.y,start.x-center.x),am=Math.atan2(through.y-center.y,through.x-center.x),a1=Math.atan2(cursor.y-center.y,cursor.x-center.x);
              const ccw=(from:number,to:number)=>(to-from+Math.PI*2)%(Math.PI*2);
              const total=ccw(a0,a1),throughSweep=ccw(a0,am),direction=throughSweep<=total?1:-1,sweep=direction===1?total:ccw(a1,a0);
              for(let index=0;index<=32;index++){
                const angle=a0+direction*sweep*index/32,p=worldToScreen({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)},width,height);
                if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
              }
            } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
          } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'leader') {
          const arrow=aquaSession.values.arrow as {x:number;y:number}|undefined;
          if(arrow){const p=worldToScreen(arrow,width,height);ctx.moveTo(p.x,p.y);ctx.lineTo(rawB.x,rawB.y);}
          else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'point') {
          ctx.moveTo(a.x-5,a.y);ctx.lineTo(a.x+5,a.y);ctx.moveTo(a.x,a.y-5);ctx.lineTo(a.x,a.y+5);
        } else if (aquaSession.command.id === 'dimlinear' || aquaSession.command.id === 'dimaligned') {
          const firstPoint=aquaSession.values.first as {x:number;y:number}|undefined;
          const secondPoint=aquaSession.values.second as {x:number;y:number}|undefined;
          if(firstPoint&&secondPoint){const p1=worldToScreen(firstPoint,width,height),p2=worldToScreen(secondPoint,width,height);ctx.moveTo(p1.x,p1.y);ctx.lineTo(rawB.x,rawB.y);ctx.moveTo(p2.x,p2.y);ctx.lineTo(rawB.x,rawB.y);}
        }
        ctx.stroke();
        if(aquaSession.command.id==='text'){
          const location=aquaSession.values.location as {x:number;y:number}|undefined;
          const textHeight=Number(aquaSession.values.height);
          if(location&&textHeight>0){const p=worldToScreen(location,width,height);ctx.setLineDash([]);ctx.font=Math.max(10,textHeight*viewRef.current.scale)+'px Arial';ctx.fillStyle='#F5A623';ctx.fillText('Text',p.x,p.y);}
        }
        ctx.restore();
      }

      // Ghost geometry for cursor-driven edit stages. Source entities remain
      // untouched until the confirming click advances and commits the command.
      const editId=aquaSession.command.id;
      const editStep=aquaSession.command.steps[aquaSession.stepIndex];
      const selectedValue=aquaSession.values.selection;
      const selectedIds=Array.isArray(selectedValue)?selectedValue as readonly string[]:[];
      const baseValue=aquaSession.values.base as {x:number;y:number}|undefined;
      const axisValue=aquaSession.values.axisStart as {x:number;y:number}|undefined;
      const pointStage=editStep?.kind==='point';
      const distanceStage=editStep?.kind==='distance';
      const angleStage=editStep?.kind==='angle';
      const selectedShapes=shapesRef.current.filter(shape=>selectedIds.includes(shape.id));
      let ghostShapes:Shape[]=[];
      if(selectedShapes.length&&['move','copy','rotate','scale','stretch','mirror'].includes(editId)){
        if((editId==='move'||editId==='copy'||editId==='stretch')&&pointStage&&baseValue){
          const dx=cursor.x-baseValue.x,dy=cursor.y-baseValue.y;
          if(editId==='stretch'){
            const all=selectedShapes.flatMap(shape=>shape.points);
            if(all.length){
              const bounds={minX:Math.min(...all.map(p=>p.x)),minY:Math.min(...all.map(p=>p.y)),maxX:Math.max(...all.map(p=>p.x)),maxY:Math.max(...all.map(p=>p.y))};
              ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>p.x>=bounds.minX&&p.x<=bounds.maxX&&p.y>=bounds.minY&&p.y<=bounds.maxY?{x:p.x+dx,y:p.y+dy}:p)}));
            }
          } else ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:p.x+dx,y:p.y+dy}))}));
        } else if(editId==='rotate'&&angleStage&&baseValue){
          const angle=Math.atan2(cursor.y-baseValue.y,cursor.x-baseValue.x),cos=Math.cos(angle),sin=Math.sin(angle);
          ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-baseValue.x,y=p.y-baseValue.y;return{x:baseValue.x+x*cos-y*sin,y:baseValue.y+x*sin+y*cos};})}));
        } else if(editId==='scale'&&distanceStage&&baseValue){
          const factor=Math.hypot(cursor.x-baseValue.x,cursor.y-baseValue.y);
          if(factor>1e-9)ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:baseValue.x+(p.x-baseValue.x)*factor,y:baseValue.y+(p.y-baseValue.y)*factor})),...(shape.radius!==undefined?{radius:shape.radius*factor}:{})}));
        } else if(editId==='mirror'&&pointStage&&axisValue){
          const dx=cursor.x-axisValue.x,dy=cursor.y-axisValue.y,len=Math.hypot(dx,dy);
          if(len>1e-9){const ux=dx/len,uy=dy/len;ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-axisValue.x,y=p.y-axisValue.y,dot=x*ux+y*uy;return{x:axisValue.x+2*dot*ux-x,y:axisValue.y+2*dot*uy-y};})}));}
        }
      }
      if(ghostShapes.length){
        ctx.save();ctx.strokeStyle='#F5A623';ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
        for(const shape of ghostShapes){
          ctx.beginPath();
          if(shape.type==='circle'&&shape.points[0]&&(shape.radius??0)>0){
            const center=worldToScreen(shape.points[0],width,height);ctx.arc(center.x,center.y,(shape.radius??0)*viewRef.current.scale,0,Math.PI*2);
          }else if(shape.type==='polyline'&&shape.ellipse){
            const center=worldToScreen(shape.ellipse.center,width,height);
            ctx.ellipse(center.x,center.y,shape.ellipse.majorRadius*viewRef.current.scale,shape.ellipse.minorRadius*viewRef.current.scale,-shape.ellipse.rotationRad,0,Math.PI*2);
          }else{
            const points=shape.type==='rect'&&shape.points.length>=2?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points;
            points.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
            if(shape.type==='polyline'&&shape.closed)ctx.closePath();
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (commandSession && cursor && commandSession.points.length > 0 && commandSession.command !== 'select') {
      const first = commandSession.points[0];
      const a = worldToScreen(first, width, height);
      const b = worldToScreen(cursor, width, height);
      ctx.save();
      ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      if (commandSession.command === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      else if (commandSession.command === 'rectangle') { ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); }
      else if (commandSession.command === 'circle') { ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2); }
      ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = '#1B2832'; ctx.font = '12px Arial'; ctx.fillText(geometryReady ? 'OCCT geometry ready' : 'Building OCCT geometry…', 12, height - 12);
  }, [geometryReady, gridVisible, selectionVersion, layerVersion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [render]);

  useEffect(() => () => { void geometryReleaseRef.current?.(); }, []);

  const screenToWorld = (x: number, y: number): Occt2DPoint => {
    const canvas = canvasRef.current!;
    return canvasToWorld({ x, y }, canvas.clientWidth, canvas.clientHeight, viewRef.current);
  };

  const pointerCanvasPoint = (event: { clientX:number; clientY:number }): Occt2DPoint => {
    const canvas=canvasRef.current!; return clientToCanvas(event.clientX,event.clientY,canvas.getBoundingClientRect());
  };

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button === 1 || event.button === 2 || (event.button === 0 && panModeRef.current)) {
      panRef.current = { x: viewRef.current.ox, y: viewRef.current.oy, dragging: true, lastX: event.clientX, lastY: event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic shell-forwarded pointers do not own a browser pointer capture. */ } return;
    }
    if (event.button !== 0) return;
    if(!aquaSessionRef.current&&!editSessionRef.current&&toolRef.current==='select'){
      const canvasPoint=pointerCanvasPoint(event),scale=viewRef.current.scale;
      let nearest:{shapeId:string;grip:CadGrip;point:Occt2DPoint;distance:number}|null=null;
      for(const shape of shapesRef.current){
        if(!selectedIdsRef.current.has(shape.id))continue;
        if((documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')))continue;
        for(const grip of getEntityGrips(shape as CanvasShape)){
          const screen=worldToCanvas(grip.point,canvasRef.current!.clientWidth,canvasRef.current!.clientHeight,viewRef.current);
          const d=Math.hypot(screen.x-canvasPoint.x,screen.y-canvasPoint.y);
          if(d<=9&&(!nearest||d<nearest.distance))nearest={shapeId:shape.id,grip,point:grip.point,distance:d};
        }
      }
      if(nearest){
        gripDragRef.current={shapeId:nearest.shapeId,grip:nearest.grip,point:nearest.point};
        try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* forwarded pointer */}
        setStatus('Grip: drag the selected geometry handle to edit it.');
        render();return;
      }
    }
    // A command-owned click must not leave a prior selection gesture pending.
    // pointerUp consumes selectionDragRef unconditionally, so stale state here
    // can overwrite MOVE/TRIM command completion with a SELECT result.
    selectionDragRef.current = null;
    canvasRef.current?.focus();
    const canvasPoint = pointerCanvasPoint(event);
    let point = screenToWorld(canvasPoint.x, canvasPoint.y);
    cursorWorldRef.current = point; setCursorReadout(point);
    const drawingSession = aquaSessionRef.current;
    const stepDefinition = drawingSession?.command.steps[drawingSession.stepIndex];
    // Selection stages must use the normal pick/window-selection path. Once
    // the interpreter advances to a point/distance stage, its active command
    // owns the canvas click even when its category is "select" (e.g. MOVE,
    // COPY and TRIM). Routing by category here silently drops those picks.
    if (drawingSession && stepDefinition?.kind !== 'selection') {
      const pointValues = Object.values(drawingSession.values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const previous = pointValues[pointValues.length - 1];
      const distanceOrigin = (() => {
        if (stepDefinition?.kind !== 'distance') return null;
        const values = drawingSession.values;
        if (drawingSession.command.id === 'circle' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'rectangle' && (stepDefinition.key === 'length' || stepDefinition.key === 'width')) return values.corner as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'polygon' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'text' && stepDefinition.key === 'height') return values.location as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'insert' && stepDefinition.key === 'scale') return values.insertion as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'scale' && stepDefinition.key === 'factor') return values.base as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'ellipse' && stepDefinition.key === 'otherAxis') {
          const a = values.axisStart as {x:number;y:number} | undefined;
          const b = values.axisEnd as {x:number;y:number} | undefined;
          return a && b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2} : null;
        }
        return null;
      })();
      const angleOrigin = stepDefinition?.kind === 'angle'
        ? drawingSession.command.id === 'rotate'
          ? drawingSession.values.base as {x:number;y:number} | undefined
          : drawingSession.command.id === 'insert'
            ? drawingSession.values.insertion as {x:number;y:number} | undefined
            : null
        : null;
      if (stepDefinition?.kind === 'point' || (stepDefinition?.kind === 'distance' && distanceOrigin) || (stepDefinition?.kind === 'angle' && angleOrigin)) {
        const tracked = previous ? constrainPoint(previous, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(tracked, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, previous) : null;
        if (nearest) point = nearest.point;
        else {
          if (gridSnapEnabled && stepDefinition.kind === 'point') {
            const step = adaptiveGrid(viewRef.current.scale).minor;
            point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
          }
          if (previous && stepDefinition.kind === 'point') point = constrainPoint(previous, point, orthoEnabled, polarEnabled);
        }
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
        cursorWorldRef.current = point;
        setCursorReadout(point);
        if (stepDefinition.kind === 'distance') {
          const origin = distanceOrigin as { x:number; y:number } | null;
          if (!origin) { setStatus('Specify the reference point before selecting a distance.'); return; }
          // A click supplies the measured distance for anchored prompts; numeric
          // input remains available for exact values and distance-first commands.
          const measured = drawingSession.command.id === 'rectangle' && stepDefinition.key === 'width'
            ? Math.abs(point.y-origin.y)
            : Math.hypot(point.x-origin.x,point.y-origin.y);
          advanceDrawingCommand(String(measured));
        } else if (stepDefinition.kind === 'angle') {
          const origin = angleOrigin as {x:number;y:number};
          const angle = Math.atan2(point.y-origin.y,point.x-origin.x) * 180 / Math.PI;
          advanceDrawingCommand(String(angle));
        } else {
          advanceDrawingCommand(point.x + ',' + point.y);
        }
        render();
        return;
      }
    }
    const edit = editSessionRef.current;
    if (edit) {
      if (edit.command==='RECTANGLE-WIDTH') { setStatus('RECTANGLE: enter the width in the dynamic input field.'); render(); return; }
      if (edit.command === 'TRIM' || edit.command === 'EXTEND') {
        const boundary = shapesRef.current.find(shape=>shape.id===edit.ids[0]);
        const target = shapesRef.current.find(shape=>shape.id===edit.ids[1]);
        if (!boundary || !target) { editSessionRef.current=null; setStatus('Edit selection changed; command cancelled.'); return; }
        try {
          const changed = edit.command==='TRIM' ? trimDraftLine(target,boundary,point) : extendDraftLineToBoundary(target,boundary);
          const next = shapesRef.current.filter(shape=>shape.id!==target.id);
          if (changed) next.push({...changed,points:[...changed.points]} as Shape);
          publish(next); editSessionRef.current=null; setStatus(edit.command+' completed through OCCT drawing edit transaction.');
        } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
        render(); return;
      }
      if (edit.command === 'OFFSET') {
        if (edit.stage===1) {
          const source=shapesRef.current.find(shape=>shape.id===edit.ids[0]);
          if (!source) {editSessionRef.current=null;setStatus('Offset source no longer exists.');return;}
          try { const created=offsetDraftLine(source,edit.distance??0,point,()=> 'occt-'+crypto.randomUUID()); publish([...shapesRef.current,{...created,points:[...created.points]} as Shape]); editSessionRef.current=null;setStatus('OFFSET completed.'); }
          catch(error){setStatus(error instanceof Error?error.message:String(error));}
          render();return;
        }
      } else if (edit.command === 'ARRAY') {
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.'); render(); return;
      } else if (edit.command==='MOVE'||edit.command==='COPY'||edit.command==='MIRROR'||edit.command==='STRETCH') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point,axisStart:point}; setStatus(edit.command+': specify destination point.'); render(); return; }
        try {
          const dx=point.x-(edit.base?.x??0),dy=point.y-(edit.base?.y??0);
          const selectedEntities=shapesRef.current.filter(shape=>edit.ids.includes(shape.id));
          const allPoints=selectedEntities.flatMap(shape=>shape.points);
          const window=allPoints.length?{minX:Math.min(...allPoints.map(p=>p.x)),minY:Math.min(...allPoints.map(p=>p.y)),maxX:Math.max(...allPoints.map(p=>p.x)),maxY:Math.max(...allPoints.map(p=>p.y))}:{minX:0,minY:0,maxX:0,maxY:0};
          const next = edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : edit.command==='COPY'
              ? copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID())
              : edit.command==='STRETCH'
                ? stretchDraftEntities(shapesRef.current,edit.ids,window,dx,dy)
                : mirrorDraftEntities(shapesRef.current,edit.ids,edit.axisStart??edit.base??point,point);
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      } else if (edit.command==='ROTATE'||edit.command==='SCALE') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point}; setStatus(edit.command+': enter '+(edit.command==='ROTATE'?'rotation angle in degrees':'scale factor')+'.'); render(); return; }
        setStatus(edit.command+': enter the numeric value in the dynamic input field.'); render(); return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) { setStatus('OFFSET: enter distance before selecting the side.'); render(); return; }
    }
    if (toolRef.current === 'select') {
      snapRef.current = null;
      selectionDragRef.current = { start: point, end: point };
      render();
      return;
    }
    const activeSession = commandSessionRef.current;
    const startPoint = activeSession?.points[activeSession.points.length - 1];
    const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
    const snapShapes = shapesRef.current as CanvasShape[];
    const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, snapShapes, viewRef.current.scale, 12, startPoint) : null;
    if (nearest) {
      point = nearest.point; snapRef.current = { point, kind: nearest.kind };
    } else {
      snapRef.current = null;
      if (gridSnapEnabled) { const step = adaptiveGrid(viewRef.current.scale).minor; point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step }; }
      if (startPoint) point = constrainPoint(startPoint, point, orthoEnabled, polarEnabled);
    }
    cursorWorldRef.current = point; setCursorReadout(point);
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
    if (result.status === 'prompt') {
      commandSessionRef.current = result.session;
      setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      render();
      return;
    }
    if (result.status !== 'complete') return;
    commandSessionRef.current = result.entity.type === 'line'
      ? { ...beginOcctCommand('line'), step:1, points:[result.entity.points[1]], prompt:'Specify next point or press Enter to finish' }
      : beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const entity = result.entity;
    const nextShape: Shape = entity.type === 'arc'
      ? (() => {
          const center = entity.points[0];
          const startAngle = entity.startAngle ?? 0;
          const endAngle = entity.endAngle ?? startAngle;
          const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
          return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
        })()
      : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
    publish([...shapesRef.current, nextShape]);
    setStatus('Entity committed to the drawing document; OCCT rebuild queued.');
    render();

  };

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if(gripDragRef.current){
      const canvasPoint=pointerCanvasPoint(event),point=screenToWorld(canvasPoint.x,canvasPoint.y);
      gripDragRef.current={...gripDragRef.current,point};
      cursorWorldRef.current=point;setCursorReadout(point);render();return;
    }
    if (panRef.current.dragging) {
      viewRef.current.ox += event.clientX - panRef.current.lastX;
      viewRef.current.oy += event.clientY - panRef.current.lastY;
      panRef.current.lastX = event.clientX; panRef.current.lastY = event.clientY;
    } else {
      const canvasPoint = pointerCanvasPoint(event);
      const point = screenToWorld(canvasPoint.x, canvasPoint.y);
      if (selectionDragRef.current) {
        cursorWorldRef.current = point; setCursorReadout(point);
        selectionDragRef.current = { ...selectionDragRef.current, end: point };
      } else if ((aquaSessionRef.current && aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind !== 'selection') || toolRef.current !== 'select') {
        const aqua = aquaSessionRef.current;
        const accepted = aqua ? Object.values(aqua.values).flatMap(value => Array.isArray(value) ? value : [value])
          .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value) : [];
        const session = commandSessionRef.current;
        const startPoint = aqua ? accepted[accepted.length - 1] : session?.points[session.points.length - 1];
        const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, startPoint) : null;
        const snapStep = adaptiveGrid(viewRef.current.scale).minor;
        const gridPoint = gridSnapEnabled ? { x: Math.round(point.x / snapStep) * snapStep, y: Math.round(point.y / snapStep) * snapStep } : point;
        const trackedPoint = nearest?.point ?? (startPoint ? constrainPoint(startPoint, gridPoint, orthoEnabled, polarEnabled) : gridPoint);
        cursorWorldRef.current = trackedPoint; setCursorReadout(trackedPoint);
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
      } else {
        cursorWorldRef.current = point; setCursorReadout(point);
      }
    }
    render();
  };
  const pointerUp = (event: ReactPointerEvent<HTMLCanvasElement> | ReactMouseEvent<HTMLCanvasElement>) => {
    panRef.current.dragging = false;
    if(gripDragRef.current){
      const drag=gripDragRef.current;gripDragRef.current=null;
      const next=shapesRef.current.map(shape=>shape.id===drag.shapeId?applyEntityGrip(shape as CanvasShape,drag.grip,drag.point) as Shape:shape);
      publish(next);setStatus('Grip edit committed to OCCT drawing geometry.');render();return;
    }
    if (selectionDragRef.current) {
      const canvasPoint = pointerCanvasPoint(event);
      const drag = { ...selectionDragRef.current, end: screenToWorld(canvasPoint.x, canvasPoint.y) };
      const dx = Math.abs(canvasPoint.x - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).x);
      const dy = Math.abs(canvasPoint.y - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).y);
      const clickSelection = dx + dy < 6;
      const visibleShapes = (shapesRef.current as CanvasShape[]).filter(shape => layersRef.current[(shape as Shape).layer]?.visible !== false);
      const canvasWidth=canvasRef.current!.clientWidth, canvasHeight=canvasRef.current!.clientHeight;
      const screenPick=(screenPoint:Occt2DPoint)=>selectAtCanvasPoint(visibleShapes,screenPoint,canvasWidth,canvasHeight,viewRef.current,16);
      if (clickSelection) {
        // Single-click selection follows CAD pick semantics: choose only the
        // nearest entity inside the pick aperture. Shift-click adds/removes one
        // entity without replacing the existing selection.
        const picked=screenPick(canvasPoint);
        const nearest=picked[0] ?? selectAtPoint(visibleShapes, drag.end, viewRef.current.scale, 16)[0];
        if (event.shiftKey) {
          const next=new Set(selectedIdsRef.current);
          if (nearest) { if(next.has(nearest)) next.delete(nearest); else next.add(nearest); }
          selectedIdsRef.current=next;
        } else {
          selectedIdsRef.current=new Set(nearest?[nearest]:[]);
        }
      } else {
        const windowSelection = selectByCanvasWindow(visibleShapes, worldToScreen(drag.start,canvasWidth,canvasHeight), canvasPoint, canvasWidth, canvasHeight, viewRef.current);
        // A drag is a window/crossing selection, never a fuzzy point pick.
        // Falling back to the drag centre caused near-miss empty windows to
        // select geometry outside the window, which violates CAD pick semantics.
        selectedIdsRef.current = new Set(windowSelection);
      }
      selectionDragRef.current = null; setSelectionVersion(value => value + 1);
      targetWindow.parent.postMessage({ type: 'AQUACAD_SELECTION_SYNC', selectedIds: [...selectedIdsRef.current] }, window.location.origin);
      setStatus(selectedIdsRef.current.size + ' object(s) selected.');
    }
    render();
  };
  const pointerCancel = () => {
    panRef.current.dragging = false;
    gripDragRef.current=null;
    selectionDragRef.current = null;
    render();
  };
  const wheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = canvasRef.current!;
    const canvasPoint = pointerCanvasPoint(event);
    viewRef.current = zoomAt(viewRef.current, canvasPoint, canvas.clientWidth, canvas.clientHeight, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    render();
  };
  const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if(event.key==='F8'||event.key==='F10'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='F8'){
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else {
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
      render();return;
    }
    if (event.key === 'Enter' && aquaSessionRef.current && (toolRef.current !== 'select' || aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind === 'selection')) {
      event.preventDefault();
      advanceDrawingCommand('ENTER');
      setDynamicEntry('');
      render();
      return;
    }
    if (event.key === 'Escape' && panModeRef.current) {
      event.preventDefault();panModeRef.current=false;panRef.current.dragging=false;setStatus('PAN ended.');render();return;
    }
    if (event.key === 'Escape' && aquaSessionRef.current) {
      event.preventDefault();
      aquaSessionRef.current = null;
      setDynamicEntry('');
      setStatus('Drawing command cancelled.');
      render();
      return;
    }
    if (event.key === 'Enter' && commandSessionRef.current?.command === 'polyline') {
      event.preventDefault();
      try {
        const result=finishOcctPolylineCommand(commandSessionRef.current,()=> 'occt-'+crypto.randomUUID(),activeLayerRef.current,false);
        if(result.status==='complete'){const entity=result.entity;publish([...shapesRef.current,{id:entity.id,type:'polyline',points:[...entity.points],layer:entity.layer,closed:false}]);setStatus('Polyline committed to OCCT drawing document.');}
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      commandSessionRef.current=null;toolRef.current='select';setTool('select');setDynamicEntry('');render();return;
    }
    if (event.key === 'Enter' && commandSessionRef.current) { event.preventDefault(); commandSessionRef.current = null; editSessionRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command ended.'); render(); }
    if (event.key === 'Escape') { commandSessionRef.current = null; editSessionRef.current = null; selectionDragRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command cancelled.'); render(); }
  };

  // The OCCT viewport is portalled into the V3 shell's same-origin iframe.
  // Attach native listeners to that iframe document's canvas so input is not
  // dependent on React's parent-document event delegation.
  const nativeCanvasHandlersRef = useRef({ pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown });
  nativeCanvasHandlersRef.current = { pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown };
  useEffect(() => {
    const canvas=canvasRef.current;
    if(!canvas) return;
    // Pointer Events already generate compatibility mouse events. Register
    // exactly one input family so a slow OCCT commit can never turn the same
    // physical click into a second command/selection click.
    const supportsPointerEvents='PointerEvent' in targetWindow;
    const onPointerDown=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerMove=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onPointerUp=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerCancel=()=>nativeCanvasHandlersRef.current.pointerCancel();
    const onMouseDown=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onMouseMove=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onMouseUp=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onWheel=(event:WheelEvent)=>nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    const onKeyDown=(event:KeyboardEvent)=>nativeCanvasHandlersRef.current.keyDown(event as unknown as React.KeyboardEvent<HTMLCanvasElement>);
    const onContextMenu=(event:MouseEvent)=>event.preventDefault();
    if(supportsPointerEvents){
      canvas.addEventListener('pointerdown',onPointerDown);
      canvas.addEventListener('pointermove',onPointerMove);
      canvas.addEventListener('pointerup',onPointerUp);
      canvas.addEventListener('pointercancel',onPointerCancel);
    }else{
      canvas.addEventListener('mousedown',onMouseDown);
      canvas.addEventListener('mousemove',onMouseMove);
      canvas.addEventListener('mouseup',onMouseUp);
    }
    canvas.addEventListener('wheel',onWheel,{passive:false});
    canvas.addEventListener('keydown',onKeyDown);
    canvas.addEventListener('contextmenu',onContextMenu);
    return ()=>{
      if(supportsPointerEvents){
        canvas.removeEventListener('pointerdown',onPointerDown);
        canvas.removeEventListener('pointermove',onPointerMove);
        canvas.removeEventListener('pointerup',onPointerUp);
        canvas.removeEventListener('pointercancel',onPointerCancel);
      }else{
        canvas.removeEventListener('mousedown',onMouseDown);
        canvas.removeEventListener('mousemove',onMouseMove);
        canvas.removeEventListener('mouseup',onMouseUp);
      }
      canvas.removeEventListener('wheel',onWheel);
      canvas.removeEventListener('keydown',onKeyDown);
      canvas.removeEventListener('contextmenu',onContextMenu);
    };
  }, []);

  const submitDynamicEntry = (submittedValue?:string) => {
    const raw = (submittedValue ?? dynamicEntry).trim();
    if (aquaSessionRef.current) {
      if (raw) advanceDrawingCommand(raw);
      setDynamicEntry('');
      render();
      return;
    }
    const edit = editSessionRef.current;
    if (edit) {
      const rawParts = raw.split(',').map(value => value.trim());
      const values = rawParts.map(value=>Number(value));
      if (edit.command==='RECTANGLE-WIDTH') {
        const width=Number(raw), length=edit.distance??0, base=edit.base;
        if(!base||!Number.isFinite(width)||width<=0){setStatus('Rectangle width must be greater than zero.');return;}
        const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'rect',points:[base,{x:base.x+length,y:base.y+width}],layer:activeLayerRef.current,closed:true};
        publish([...shapesRef.current,entity]);editSessionRef.current=null;commandSessionRef.current=beginOcctCommand('rectangle');setDynamicEntry('');setStatus('Rectangle created from length and width.');render();return;
      }
      if (edit.command === 'POLARARRAY') {
        const center = values.length === 4 ? { x: values[0], y: values[1] } : null;
        const count = Number(values[2]), angle = Number(values[3]);
        if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
          setStatus('POLAR ARRAY format: centre-x,centre-y,item-count,total-angle.');
          return;
        }
        try {
          const next = polarArrayDraftEntities(shapesRef.current, edit.ids, center, count, angle, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Polar array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'PATHARRAY') {
        const pathId = rawParts[0] || '';
        const count = Number(rawParts[1]);
        const align = /^(ALIGN|YES|TRUE)$/i.test(rawParts[2] || '');
        try {
          const next = pathArrayDraftEntities(shapesRef.current, edit.ids, pathId, count, align, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Path array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'FILLET' || edit.command === 'CHAMFER') {
        const cornerIndex = Number(values[0]);
        const distance = Number(values[1]);
        const source = shapesRef.current.find(shape => shape.id === edit.ids[0]);
        if (!source || source.type !== 'polyline' || !Number.isInteger(cornerIndex) || cornerIndex < 1 || !Number.isFinite(distance) || distance <= 0) {
          setStatus(edit.command + ': enter a valid internal corner index and positive distance, e.g. 2,0.25.');
          return;
        }
        try {
          const editable = { ...source, points: [...source.points], ...(source.bulges ? { bulges: [...source.bulges] } : {}) };
          const changed = edit.command === 'FILLET'
            ? filletPolylineCorner(editable, cornerIndex - 1, distance)
            : chamferPolylineCorner(editable, cornerIndex - 1, distance);
          publish(shapesRef.current.map(shape => shape.id === source.id ? { ...changed, points: [...changed.points], ...(changed.bulges ? { bulges: [...changed.bulges] } : {}) } as Shape : shape));
          editSessionRef.current = null;
          setDynamicEntry('');
          setStatus(edit.command + ' completed on polyline corner ' + cornerIndex + '.');
        } catch (error) {
          setStatus(error instanceof Error ? error.message : String(error));
        }
        render();
        return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) {
        const distance=Number(raw);
        if (!Number.isFinite(distance)||distance<=0) {setStatus('OFFSET distance must be greater than zero.');return;}
        editSessionRef.current={...edit,stage:1,distance};setDynamicEntry('');setStatus('OFFSET: click the side where the parallel entity should be created.');return;
      }
      if (edit.command==='ROTATE'||edit.command==='SCALE') {
        const amount=Number(raw);
        if (!Number.isFinite(amount)||(edit.command==='SCALE'&&amount<=0)) {setStatus('Enter a valid '+(edit.command==='ROTATE'?'angle':'positive scale factor')+'.');return;}
        try {
          const next=edit.command==='ROTATE'
            ? rotateDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount)
            : scaleDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount);
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus(edit.command+' completed.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='MOVE'||edit.command==='COPY') {
        const point=parseDynamicInput(raw,edit.stage===1?edit.base:undefined);
        if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)){
          setStatus(edit.command+': enter a point as X,Y or @X,Y.');
          return;
        }
        if(edit.stage===0){
          editSessionRef.current={...edit,stage:1,base:point};
          setDynamicEntry('');
          setStatus(edit.command+': Specify destination point.');
          render();
          return;
        }
        try {
          const base=edit.base??{x:0,y:0};
          const dx=point.x-base.x,dy=point.y-base.y;
          const next=edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='ARRAY') {
        if(values.length!==4||values.some(value=>!Number.isFinite(value))) {setStatus('ARRAY format: rows,columns,row-spacing,column-spacing.');return;}
        try {
          const next=rectangularArrayDraftEntities(shapesRef.current,edit.ids,values[0],values[1],values[2],values[3],()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus('Rectangular array created.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
    }
    if (!raw || toolRef.current === 'select') return;
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const previous = session.points[session.points.length - 1];
    if (session.command==='circle' && session.points.length===1) {
      const radius=Number(raw);
      if(!Number.isFinite(radius)||radius<=0){setStatus('Circle radius must be greater than zero.');return;}
      const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'circle',points:[session.points[0]],radius,layer:activeLayerRef.current};
      publish([...shapesRef.current,entity]);commandSessionRef.current=beginOcctCommand('circle');setDynamicEntry('');setStatus('Circle created from centre and numeric radius.');render();return;
    }
    if (session.command==='rectangle' && session.points.length===1) {
      const length=Number(raw);
      if(!Number.isFinite(length)||length<=0){setStatus('Rectangle length must be greater than zero.');return;}
      editSessionRef.current={command:'RECTANGLE-WIDTH',stage:1,ids:[],base:session.points[0],distance:length};
      commandSessionRef.current=null;setDynamicEntry('');setStatus('RECTANGLE: enter the width.');return;
    }
    const point = parseDynamicInput(raw, previous);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      setStatus('Dynamic input: enter X,Y or @distance<angle from the previous point.');
      return;
    }
    try {
      const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
      if (result.status === 'prompt') {
        commandSessionRef.current = result.session;
        setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      } else if (result.status === 'complete') {
        const entity = result.entity;
        const nextShape: Shape = entity.type === 'arc'
          ? (() => {
              const center = entity.points[0], startAngle = entity.startAngle ?? 0, endAngle = entity.endAngle ?? startAngle;
              const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
              return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
            })()
          : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
        publish([...shapesRef.current, nextShape]);
        commandSessionRef.current = beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
        setStatus('Entity committed from dynamic input; OCCT rebuild queued.');
      }
      cursorWorldRef.current = point; setCursorReadout(point); setDynamicEntry(''); render();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const nativeDynamicInputHandlerRef=useRef({
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{},
  });
  nativeDynamicInputHandlerRef.current={
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{
      if(event.key==='Enter'){
        event.preventDefault();event.stopPropagation();
        const raw=input.value.trim(),active=aquaSessionRef.current;
        const repeatPoints=active?.command.id==='line'?active.values.next:active?.command.id==='polyline'?active.values.vertex:null;
        if(!raw&&active&&(active.command.id==='line'||active.command.id==='polyline')){
          if(Array.isArray(repeatPoints)&&repeatPoints.length) advanceDrawingCommand('ENTER');
          else setStatus(active.command.label+': specify at least one segment before finishing.');
        } else if(!raw&&active&&active.command.steps[active.stepIndex]?.kind==='selection'){
          advanceDrawingCommand('ENTER');
        } else if(raw) submitDynamicEntry(raw);
        input.value='';setDynamicEntry('');render();
      } else if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        input.value='';setDynamicEntry('');aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;
        toolRef.current='select';setTool('select');setStatus('Command cancelled.');render();
      }
    },
  };
  useEffect(()=>{
    const doc=targetWindow.document;
    const onInput=(event:Event)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.input(input.value);
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.keyDown(event,input);
    };
    doc.addEventListener('input',onInput,true);doc.addEventListener('keydown',onKeyDown,true);
    return ()=>{doc.removeEventListener('input',onInput,true);doc.removeEventListener('keydown',onKeyDown,true);};
  },[targetWindow]);

  return <div data-aquacad-occt-viewport="true" style={{ position: 'absolute', inset: 0, background: '#85898D', overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-label="Open CASCADE 2D model space" tabIndex={0} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: panRef.current.dragging ? 'grabbing' : 'crosshair', outline: 'none' }} />
    <div style={{ position: 'absolute', left: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{status}</div>
    {dynamicInputEnabled && cursorReadout && <div aria-label="Drawing coordinate readout" style={{ position: 'absolute', left: 12, top: 10, padding: '5px 8px', background: '#f4f6f8e8', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace', pointerEvents: 'none' }}>X {cursorReadout.x.toFixed(3)} m  Y {cursorReadout.y.toFixed(3)} m{commandSessionRef.current?.points.length ? (() => { const start = commandSessionRef.current!.points[commandSessionRef.current!.points.length - 1]; const current = cursorReadout; return '  L ' + Math.hypot(current.x - start.x, current.y - start.y).toFixed(3) + ' m  A ' + (Math.atan2(current.y - start.y, current.x - start.x) * 180 / Math.PI).toFixed(1) + '°'; })() : ''}{snapRef.current ? '  ' + snapRef.current.kind.toUpperCase() : ''}</div>}
    {dynamicInputEnabled && (tool !== 'select' || Boolean(editSessionRef.current) || Boolean(aquaSessionRef.current)) && <input aria-label="Dynamic coordinate or polar input" value={dynamicEntry} placeholder={editSessionRef.current ? (editSessionRef.current.command==="ARRAY" ? "rows,cols,row-gap,col-gap" : "Distance / angle / factor") : "X,Y or @distance<angle"} style={{ position: 'absolute', left: 12, top: 42, width: 210, padding: '5px 7px', background: '#f4f6f8ee', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace' }} />}
    <div style={{ position: 'absolute', right: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{tool.toUpperCase()} · {shapesRef.current.length} entities · {selectedIdsRef.current.size} selected · {objectSnapEnabled ? 'OSNAP' : 'OSNAP off'} · {orthoEnabled ? 'ORTHO ON' : 'ORTHO OFF'} · {polarEnabled ? 'POLAR ON' : 'POLAR OFF'} · {!kernelReady ? 'OCCT initializing' : geometryReady ? 'OCCT ready' : 'OCCT ready · geometry rebuilding'}</div>
  </div>;
}
).exec(raw.trim());
  if(cartesian)return (cartesian[1]??'')+(Number(cartesian[2])*factor)+','+(Number(cartesian[3])*factor);
  const polar=new RegExp('^@('+numeric+')<('+numeric+')
 return shapes.filter(shape=>!shape.id.startsWith('water-')).map(shape=>{
  if(shape.annotation)return{id:shape.id,type:'text' as const,points:[shape.points[0]],text:shape.annotation.text,height:shape.annotation.height,rotationDeg:(shape.annotation.rotation??0)*180/Math.PI,layer:shape.layer};
  if(shape.type==='circle')return{id:shape.id,type:'circle' as const,points:[shape.points[0]],radius:shape.radius??0.01,layer:shape.layer};
  if(shape.type==='rect')return{id:shape.id,type:'rect' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  if(shape.type==='line')return{id:shape.id,type:'line' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  return{id:shape.id,type:'polyline' as const,points:shape.points,closed:shape.closed,layer:shape.layer};
 });
}

function xrefAnnotationShapes(annotation:DraftAnnotation):Shape[]{
 const textShape=(id:string,at:Occt2DPoint,text:string,height:number,rotation=0):Shape=>({id,type:'line',points:[at,{x:at.x+0.0001,y:at.y}],layer:annotation.layer,annotation:{kind:'text',text,height,rotation}});
 const line=(id:string,a:Occt2DPoint,b:Occt2DPoint):Shape=>({id,type:'line',points:[a,b],layer:annotation.layer});
 if(annotation.kind==='text')return [textShape(annotation.id,annotation.at,annotation.text,annotation.heightMm*0.1,annotation.rotationDeg*Math.PI/180)];
 if(annotation.kind==='leader')return [{id:annotation.id,type:'polyline',points:annotation.points.map(point=>({...point})),layer:annotation.layer,annotation:{kind:'leader',text:annotation.text,height:annotation.textHeightMm*0.1}}];
 if(annotation.kind==='linear'||annotation.kind==='aligned'){
  const dx=annotation.b.x-annotation.a.x,dy=annotation.b.y-annotation.a.y,length=Math.hypot(dx,dy);
  if(length<=1e-12)return [];
  const nx=-dy/length,ny=dx/length,offset=annotation.offsetM,a={x:annotation.a.x+nx*offset,y:annotation.a.y+ny*offset},b={x:annotation.b.x+nx*offset,y:annotation.b.y+ny*offset},mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const label=annotation.textOverride??length.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':ext-a',annotation.a,a),line(annotation.id+':ext-b',annotation.b,b),line(annotation.id+':dim',a,b),textShape(annotation.id+':label',mid,label,0.16,Math.atan2(dy,dx))];
 }
 if(annotation.kind==='radial'){
  const end={x:annotation.center.x+annotation.radiusM*Math.cos(annotation.leaderAngleRad),y:annotation.center.y+annotation.radiusM*Math.sin(annotation.leaderAngleRad)},label=annotation.dimensionType==='diameter'?'Ø'+(annotation.radiusM*2).toFixed(annotation.precision)+' m':'R'+annotation.radiusM.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':radius',annotation.center,end),textShape(annotation.id+':label',end,label,0.16,annotation.leaderAngleRad)];
 }
 const angleA=Math.atan2(annotation.rayA.y-annotation.vertex.y,annotation.rayA.x-annotation.vertex.x),angleB=Math.atan2(annotation.rayB.y-annotation.vertex.y,annotation.rayB.x-annotation.vertex.x);
 let sweep=angleB-angleA;while(sweep<=-Math.PI)sweep+=Math.PI*2;while(sweep>Math.PI)sweep-=Math.PI*2;
 const radius=Math.max(Math.abs(annotation.offsetM),0.1),arc=Array.from({length:17},(_,index)=>{const angle=angleA+sweep*index/16;return{x:annotation.vertex.x+radius*Math.cos(angle),y:annotation.vertex.y+radius*Math.sin(angle)};});
 const degrees=Math.abs(sweep)*180/Math.PI,midAngle=angleA+sweep/2,at={x:annotation.vertex.x+(radius+0.12)*Math.cos(midAngle),y:annotation.vertex.y+(radius+0.12)*Math.sin(midAngle)};
 return [line(annotation.id+':ray-a',annotation.vertex,annotation.rayA),line(annotation.id+':ray-b',annotation.vertex,annotation.rayB),{id:annotation.id+':arc',type:'polyline',points:arc,layer:annotation.layer},textShape(annotation.id+':label',at,degrees.toFixed(annotation.precision)+'°',0.16,midAngle)];
}

function transformXrefShape(shape:Shape,xref:CadXref):Shape{
 const angle=xref.rotationDeg*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const transform=(p:Occt2DPoint):Occt2DPoint=>{const x=p.x*xref.scale.x,y=p.y*xref.scale.y;return{x:xref.insertion.x+x*cos-y*sin,y:xref.insertion.y+x*sin+y*cos};};
 return {...shape,id:xref.id+':'+shape.id,points:shape.points.map(transform),
  ...(shape.radius!==undefined?{radius:shape.radius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y))}:{}),
  ...(shape.ellipse?{ellipse:{...shape.ellipse,center:transform(shape.ellipse.center),majorRadius:shape.ellipse.majorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),minorRadius:shape.ellipse.minorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),rotationRad:shape.ellipse.rotationRad+angle}}:{}),
  ...(shape.annotation?.rotation!==undefined?{annotation:{...shape.annotation,rotation:shape.annotation.rotation+angle}}:{})};
}

function toOcctEntity(shape: Shape): Occt2DEntity | null {
  if (shape.type === 'circle' && shape.points[0] && shape.radius && shape.radius > 0) {
    return { id: shape.id, type: 'circle', center: shape.points[0], radius: shape.radius };
  }
  if (shape.type === 'line' && shape.points.length >= 2) {
    return { id: shape.id, type: 'line', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'rect' && shape.points.length >= 2) {
    return { id: shape.id, type: 'rect', points: [shape.points[0], shape.points[1]] };
  }
  if(shape.type==='polyline'&&shape.ellipse){return {id:shape.id,type:'ellipse',center:shape.ellipse.center,majorRadius:shape.ellipse.majorRadius,minorRadius:shape.ellipse.minorRadius,rotationRad:shape.ellipse.rotationRad};}
  if (shape.type === 'polyline' && shape.points.length >= 2) {
    return { id: shape.id, type: 'polyline', points: shape.points, closed: shape.closed, bulges: shape.bulges };
  }
  return null;
}

export default function Occt2DDraftingViewport({ targetWindow, initialShapes, initialDocumentStore, onShapesChange, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shapesRef = useRef<Shape[]>(initialShapes);
  const pathsRef = useRef<Occt2DPoint[][]>([]);
  const geometryReleaseRef = useRef<(() => Promise<void>) | null>(null);
  const documentStoreRef = useRef(restoreOcct2DDocumentStore(initialDocumentStore, initialShapes));
  const toolRef = useRef<Tool>('select');
  const commandSessionRef = useRef<OcctCommandSession | null>(null);
  const aquaSessionRef = useRef<AquaCadCommandSession | null>(null);
  const editSessionRef = useRef<{ command:string; stage:number; ids:string[]; base?:Occt2DPoint; axisStart?:Occt2DPoint; distance?:number } | null>(null);
  const panRef = useRef({ x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 });
  const panModeRef = useRef(false);
  const viewRef = useRef({ scale: 48, ox: 0, oy: 0 });
  const cursorWorldRef = useRef<Occt2DPoint | null>(null);
  const snapRef = useRef<{ point: Occt2DPoint; kind: string } | null>(null);
  const selectionDragRef = useRef<{ start: Occt2DPoint; end: Occt2DPoint } | null>(null);
  const gripDragRef = useRef<{shapeId:string;grip:CadGrip;point:Occt2DPoint}|null>(null);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const activeLayerRef = useRef('0');
  const layersRef = useRef<Record<string,LayerStyle>>({'0':defaultLayerStyle()});
  const blocksRef = useRef<Record<string,Shape[]>>(Object.fromEntries(Object.entries(documentStoreRef.current.blocks??{}).map(([name,entities])=>[name,entities.map(entity=>({...entity,points:[...entity.points]})) as Shape[]])));
  const [status, setStatus] = useState('Open CASCADE 2D drafting ready.');
  const [tool, setTool] = useState<Tool>('select');
  const [geometryReady, setGeometryReady] = useState(false);
  const [kernelReady, setKernelReady] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [polarEnabled, setPolarEnabled] = useState(false);
  const [dynamicInputEnabled, setDynamicInputEnabled] = useState(true);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [layerVersion, setLayerVersion] = useState(0);
  const [cursorReadout, setCursorReadout] = useState<Occt2DPoint | null>(null);
  const [dynamicEntry, setDynamicEntry] = useState('');

  const commandPrompt = (command: string, step: number, fallback: string) => {
    const definition = resolveAquaCadCommand(command);
    if (!definition) return fallback;
    if (definition.id === 'rectangle' && step === 1) return 'Specify opposite corner or enter length';
    return definition.steps[step]?.prompt ?? fallback;
  };

  const publish = useCallback((next: Shape[]) => {
    let constrained=next;
    try { constrained=applyDocumentConstraints(next,documentStoreRef.current.services?.constraints??[]); }
    catch(error){setStatus('Geometry change rejected by parametric constraints: '+(error instanceof Error?error.message:String(error)));return;}
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, constrained);
    shapesRef.current = constrained;
    onShapesChange(constrained.filter(shape => !shape.id.startsWith('water-')));
    // The canvas renderer is driven by selectionVersion. Publishing geometry
    // must invalidate that render immediately or new circles/lines can remain
    // in the document model without being painted until an unrelated UI event.
    setSelectionVersion(version => version + 1);
  }, [onShapesChange]);

  const advanceDrawingCommand = useCallback((raw: string) => {
    const session = aquaSessionRef.current;
    if (!session) return false;
    if ((session.command.category==='draw'||session.command.category==='annotate') && layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing or annotating.');
      return true;
    }
    const activeStep=session.command.steps[session.stepIndex];
    let commandInput=raw;
    if(activeStep?.kind==='selection'&&(!raw.trim()||/^(ENTER|DONE|FINISH)$/i.test(raw.trim()))){
      const ids=[...selectedIdsRef.current].filter(id=>!id.startsWith('water-'));
      if(!ids.length&&!activeStep.optional){setStatus(session.command.label+': select at least one drawing object, then press Enter.');return true;}
      commandInput=ids.join(',');
    }
    const result = advanceAquaCadCommand(session, commandInput);
    if (result.status === 'prompt') {
      // TRIM's two selection phases are handled by the command interpreter;
      // once its pick-point prompt is reached, hand the final canvas pick to
      // the OCCT edit transaction. This avoids the select-tool pointer path
      // swallowing the trim pick after a selection-stage Enter.
      if (result.session.command.id === 'trim' && result.session.command.steps[result.session.stepIndex]?.key === 'pick') {
        const cutters = result.session.values.cutters;
        const targets = result.session.values.targets;
        const boundaryIds = Array.isArray(cutters) ? cutters as readonly string[] : [];
        // TRIM's second selection stage may still contain the first-stage
        // cutting edges because CAD selection is additive. Exclude cutters
        // from targets before handing the pair to the geometry transaction;
        // otherwise the command trims a boundary against itself and silently
        // leaves the actual target unchanged.
        const targetIdsRaw = Array.isArray(targets) ? targets as readonly string[] : [];
        const targetIds = targetIdsRaw.filter(id=>!boundaryIds.includes(id));
        if (!boundaryIds.length || !targetIds.length) {
          aquaSessionRef.current = result.session;
          setStatus('TRIM requires at least one cutting edge and a different target object.');
          return true;
        }
        aquaSessionRef.current = null;
        selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
        editSessionRef.current = { command:'TRIM', stage:0, ids:[boundaryIds[0],targetIds[0]] };
        setStatus(result.session.prompt + '.');
        return true;
      }
      aquaSessionRef.current = result.session;
      // LINE is continuous in CAD: each accepted endpoint commits the preceding
      // segment immediately while keeping the command active for another segment.
      if (result.session.command.id === 'line') {
        const start = result.session.values.start as { x:number; y:number } | undefined;
        const endpoints = result.session.values.next as readonly { x:number; y:number }[] | undefined;
        if (start && endpoints?.length) {
          const previous = endpoints.length > 1 ? endpoints[endpoints.length - 2] : start;
          const end = endpoints[endpoints.length - 1];
          if (Math.hypot(end.x-previous.x,end.y-previous.y)>1e-12) {
            publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'line',points:[previous,end],layer:activeLayerRef.current}]);
          }
        }
      }
      setStatus(result.session.prompt + '.');
      return true;
    }
    aquaSessionRef.current = null;
    if (result.status === 'cancelled') {
      setStatus('Drawing command cancelled.');
      return true;
    }
    if (result.status === 'error') {
      aquaSessionRef.current = session;
      setStatus(result.message);
      return true;
    }
    if(result.commandId==='matchprop'){
      const sourceIds=Array.isArray(result.values.source)?result.values.source as readonly string[]:[];
      const targetIds=Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
      try{
        if(sourceIds.length!==1)throw new Error('MATCHPROP requires exactly one source object.');
        const locked=shapesRef.current.filter(shape=>targetIds.includes(shape.id)&&(layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
        if(locked.length)throw new Error('MATCHPROP cannot modify locked target objects.');
        publish(matchDraftProperties(shapesRef.current,sourceIds[0],targetIds) as Shape[]);
        setStatus('MATCHPROP copied source properties to '+targetIds.filter(id=>id!==sourceIds[0]).length+' target object(s).');
      }catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if(result.commandId==='fence'||result.commandId==='lasso'){
      const rawPoints=Array.isArray(result.values.points)?result.values.points:[];
      const points=rawPoints.filter((value):value is {x:number;y:number}=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&'x'in value&&'y'in value&&Number.isFinite((value as {x:number;y:number}).x)&&Number.isFinite((value as {x:number;y:number}).y));
      if(points.length<(result.commandId==='fence'?2:3)){setStatus(result.commandId.toUpperCase()+': specify at least '+(result.commandId==='fence'?2:3)+' points.');return true;}
      const ids=result.commandId==='fence'?selectByFence(shapesRef.current as CanvasShape[],points):selectByLasso(shapesRef.current as CanvasShape[],points);
      ids.forEach(id=>selectedIdsRef.current.add(id));
      setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[...selectedIdsRef.current]},window.location.origin);
      setStatus((result.commandId==='fence'?'FENCE':'LASSO')+' selected '+ids.length+' object(s).');
      return true;
    }
    if (['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','matchprop','reverse','erase','join','explode'].includes(result.commandId)) {
      try {
        const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:Array.isArray(result.values.entity)?result.values.entity as readonly string[]:Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
        if(!ids.length) throw new Error(result.commandId.toUpperCase()+': no drawing entities were selected.');
        const selectedShapes=shapesRef.current.filter(shape=>ids.includes(shape.id));
        const cutterIds=[...(Array.isArray(result.values.cutters)?result.values.cutters as readonly string[]:[]),...(Array.isArray(result.values.boundaries)?result.values.boundaries as readonly string[]:[]),...(Array.isArray(result.values.path)?result.values.path as readonly string[]:[])];
        const locked=[...selectedShapes,...shapesRef.current.filter(shape=>cutterIds.includes(shape.id))].filter(shape=>layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')));
        if(locked.length) throw new Error('Cannot modify locked layer(s): '+[...new Set(locked.map(shape=>shape.layer))].join(', '));
        const asPoint=(key:string):Occt2DPoint=>{const value=result.values[key];if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value))throw new Error('Missing '+key+' point.');return {x:value.x,y:value.y};};
        let next:DraftEntity[];
        if(result.commandId==='erase') next=eraseDraftEntities(shapesRef.current,ids);
        else if(result.commandId==='reverse')next=reverseDraftEntities(shapesRef.current,ids);
        
        else if(result.commandId==='divide'||result.commandId==='measurepath'){
          if(ids.length!==1)throw new Error(result.commandId.toUpperCase()+' requires exactly one line or polyline.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('Selected path could not be found.');
          const markers=result.commandId==='divide'?divideDraftPath(source,Number(result.values.segments),()=> 'occt-'+crypto.randomUUID()):measureDraftPath(source,Number(result.values.distance),()=> 'occt-'+crypto.randomUUID());
          next=[...shapesRef.current,...markers];
        }
        else if(result.commandId==='lengthen'){
          if(ids.length!==1)throw new Error('LENGTHEN requires exactly one straight line.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('LENGTHEN could not find the selected line.');
          const changed=lengthenDraftLine(source,Number(result.values.distance));
          next=shapesRef.current.map(shape=>shape.id===source.id?changed as Shape:shape);
        } else if(result.commandId==='break'){
          if(ids.length!==1)throw new Error('BREAK requires exactly one straight line.');
          next=breakDraftLine(shapesRef.current,ids[0],asPoint('first'),asPoint('second'),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='align'){
          next=alignDraftEntities(shapesRef.current,ids,asPoint('sourceA'),asPoint('sourceB'),asPoint('targetA'),asPoint('targetB'),String(result.values.scale).toUpperCase()!=='NO');
        }
        else if(result.commandId==='trim'||result.commandId==='extend'){
          const boundaries=cutterIds;
          if(!boundaries.length||!ids.length) throw new Error(result.commandId.toUpperCase()+': select at least one boundary and one target.');
          const pick=result.commandId==='trim'?asPoint('pick'):undefined;
          let working=[...shapesRef.current];
          for(const targetId of ids){
            let target:DraftEntity|undefined=working.find(shape=>shape.id===targetId);
            if(!target) continue;
            for(const boundaryId of boundaries){
              const boundary=working.find(shape=>shape.id===boundaryId);
              if(!boundary) throw new Error('Cutting boundary no longer exists: '+boundaryId);
              const currentTarget: DraftEntity = target as DraftEntity;
              const changed:DraftEntity|null=result.commandId==='trim'
                ? trimDraftLine(currentTarget,boundary,pick!)
                : extendDraftLineToBoundary(currentTarget,boundary);
              working=working.filter(shape=>shape.id!==targetId);
              if(changed) working.push({...changed,points:[...changed.points]} as Shape);
              target=changed??undefined;
              if(!target) break;
            }
          }
          next=working;
        }
        else if(result.commandId==='fillet'||result.commandId==='chamfer'){
          if(ids.length!==1) throw new Error(result.commandId.toUpperCase()+': select exactly one polyline.');
          const entity=shapesRef.current.find(shape=>shape.id===ids[0]);
          const cornerIndex=Number(result.values.cornerIndex);
          const distance=Number(result.commandId==='fillet'?result.values.radius:result.values.distance);
          if(!entity||entity.type!=='polyline') throw new Error(result.commandId.toUpperCase()+': selected entity must be a polyline.');
          if(!Number.isInteger(cornerIndex)||cornerIndex<1||!Number.isFinite(distance)||distance<=0) throw new Error(result.commandId.toUpperCase()+': enter a valid one-based internal corner index and positive distance.');
          // The command prompt presents human-facing corner numbers starting at 1;
          // the geometry operation indexes the internal vertex array from 0.
          const changed=result.commandId==='fillet'
            ? filletPolylineCorner(entity,cornerIndex-1,distance)
            : chamferPolylineCorner(entity,cornerIndex-1,distance);
          next=shapesRef.current.map(shape=>shape.id===entity.id?{...changed,points:[...changed.points]} as Shape:shape);
        }
        else if(result.commandId==='join') next=joinDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='explode') next=explodeDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='move'||result.commandId==='copy'){
          const base=asPoint('base'),target=asPoint('target'),dx=target.x-base.x,dy=target.y-base.y;
          next=result.commandId==='move'?moveDraftEntities(shapesRef.current,ids,dx,dy):copyDraftEntities(shapesRef.current,ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='rotate') next=rotateDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.angle));
        else if(result.commandId==='scale') next=scaleDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.factor));
        else if(result.commandId==='mirror'){
          const mirrored=mirrorDraftEntities(shapesRef.current,ids,asPoint('axisStart'),asPoint('axisEnd'));
          if(String(result.values.erase).toUpperCase()==='YES') next=mirrored;
          else {
            const copies=mirrored.filter(entity=>ids.includes(entity.id)).map(entity=>({...entity,id:'occt-'+crypto.randomUUID()}));
            next=[...shapesRef.current,...copies];
          }
        } else if(result.commandId==='stretch'){
          const base=asPoint('base'),target=asPoint('target'),points=selectedShapes.flatMap(shape=>shape.points);
          const window={minX:Math.min(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxX:Math.max(...points.map(point=>point.x)),maxY:Math.max(...points.map(point=>point.y))};
          next=stretchDraftEntities(shapesRef.current,ids,window,target.x-base.x,target.y-base.y);
        } else if(result.commandId==='offset') {
          const sourceId=Array.isArray(result.values.entity)?String(result.values.entity[0]??''):String(result.values.entity??'');
          const source=shapesRef.current.find(shape=>shape.id===sourceId);
          if(!source) throw new Error('OFFSET: select one valid source entity.');
          next=[...shapesRef.current,offsetDraftLine(source,Number(result.values.distance),asPoint('side'),()=> 'occt-'+crypto.randomUUID())];
        } else if(result.commandId==='polararray') {
          next=polarArrayDraftEntities(shapesRef.current,ids,asPoint('center'),Number(result.values.count),Number(result.values.angle),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='patharray') {
          next=pathArrayDraftEntities(shapesRef.current,ids,Array.isArray(result.values.path)?String(result.values.path[0]??''):String(result.values.path??''),Number(result.values.count),String(result.values.align).toUpperCase()==='YES',()=> 'occt-'+crypto.randomUUID());
        } else {
          next=rectangularArrayDraftEntities(shapesRef.current,ids,Number(result.values.rows),Number(result.values.columns),Number(result.values.rowSpacing),Number(result.values.columnSpacing),()=> 'occt-'+crypto.randomUUID());
        }
        publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{}),...(entity.ellipse?{ellipse:{...entity.ellipse,center:{...entity.ellipse.center}}}:{})})) as Shape[]);
        setStatus(result.commandId.toUpperCase()+' completed for '+ids.length+' selected object(s).');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (['dimangular','dimradius','dimdiameter'].includes(result.commandId)) {
      const location=result.values.location as {x:number;y:number};
      const chosen=shapesRef.current.filter(shape=>selectedIdsRef.current.has(shape.id));
      const created:Shape[]=[];
      const makeLine=(a:Occt2DPoint,b:Occt2DPoint,annotation?:Shape['annotation']):Shape=>({id:'occt-'+crypto.randomUUID(),type:'line',points:[a,b],layer:activeLayerRef.current,...(annotation?{annotation}:{})});
      try {
        if(result.commandId==='dimangular') {
          const [one,two]=chosen as [Shape,Shape];
          const v1={x:one.points[1].x-one.points[0].x,y:one.points[1].y-one.points[0].y},v2={x:two.points[1].x-two.points[0].x,y:two.points[1].y-two.points[0].y};
          const cross=v1.x*v2.y-v1.y*v2.x;
          if(Math.abs(cross)<=1e-10) throw new Error('Angular dimension lines are parallel.');
          const delta={x:two.points[0].x-one.points[0].x,y:two.points[0].y-one.points[0].y};
          const t=(delta.x*v2.y-delta.y*v2.x)/cross;
          const center={x:one.points[0].x+t*v1.x,y:one.points[0].y+t*v1.y};
          const a1=Math.atan2(one.points[0].y-center.y,one.points[0].x-center.x),a2=Math.atan2(two.points[0].y-center.y,two.points[0].x-center.x);
          let sweep=((a2-a1+Math.PI*3)%(Math.PI*2))-Math.PI;
          if(Math.abs(sweep)<1e-9) throw new Error('The selected lines do not define an angle.');
          const radius=Math.hypot(location.x-center.x,location.y-center.y);
          const arc=Array.from({length:25},(_,i)=>({x:center.x+radius*Math.cos(a1+sweep*i/24),y:center.y+radius*Math.sin(a1+sweep*i/24)}));
          const degrees=Math.abs(sweep)*180/Math.PI,mid={x:center.x+radius*Math.cos(a1+sweep/2),y:center.y+radius*Math.sin(a1+sweep/2)};
          created.push({id:'occt-'+crypto.randomUUID(),type:'polyline',points:arc,layer:activeLayerRef.current});
          created.push(makeLine(mid,{x:mid.x+0.0001,y:mid.y},{kind:'dimension',text:degrees.toFixed(2)+'°',height:0.16}));
        } else {
          const entity=chosen[0];
          let center:Occt2DPoint,radius:number;
          if(entity.type==='circle'){center=entity.points[0];radius=entity.radius??0;}
          else {
            const a=entity.points[0],b=entity.points[1],bulge=entity.bulges?.[0]??0,chord=Math.hypot(b.x-a.x,b.y-a.y);
            if(Math.abs(bulge)<=1e-12||chord<=1e-12) throw new Error('Selected arc is invalid.');
            radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
            const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            center={x:mid.x-(b.y-a.y)/chord*offset,y:mid.y+(b.x-a.x)/chord*offset};
          }
          const angle=Math.atan2(location.y-center.y,location.x-center.x),unit={x:Math.cos(angle),y:Math.sin(angle)};
          const first=result.commandId==='dimdiameter'?{x:center.x-radius*unit.x,y:center.y-radius*unit.y}:center;
          const second=result.commandId==='dimdiameter'?{x:center.x+radius*unit.x,y:center.y+radius*unit.y}:{x:center.x+radius*unit.x,y:center.y+radius*unit.y};
          const labelPoint={x:(first.x+second.x)/2,y:(first.y+second.y)/2};
          const value=result.commandId==='dimdiameter'?2*radius:radius,style=documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
          created.push(makeLine(first,second));
          created.push(makeLine(labelPoint,{x:labelPoint.x+0.0001,y:labelPoint.y},{kind:'dimension',text:(result.commandId==='dimdiameter'?'Ø':'R')+value.toFixed(style.precision)+style.suffix,height:style.textHeight}));
        }
        publish([...shapesRef.current,...created]);setStatus(result.commandId.toUpperCase()+' annotation created.');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (result.commandId === 'block') {
      const name=String(result.values.name??'').trim();
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      const base=asBlockPoint(result.values.base);
      const source=shapesRef.current.filter(shape=>ids.includes(shape.id));
      if(!name||!source.length){setStatus('BLOCK requires a name and at least one selected drawing entity.');return true;}
      const copy=source.map(shape=>transformBlockShape(shape,base,{x:0,y:0},1,0));
      blocksRef.current[name]=copy;
      documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
      targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
      setStatus('Block definition '+name+' created with '+copy.length+' editable entities.');
      return true;
    }
    if (result.commandId === 'insert') {
      const name=String(result.values.name??'').trim(),source=blocksRef.current[name];
      const insertion=asBlockPoint(result.values.insertion),scale=Number(result.values.scale),rotation=Number(result.values.rotation);
      if(!source){
        targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion,scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
        setStatus('Requested saved project block '+name+' for insertion.');return true;
      }
      if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT requires a positive scale and finite rotation.');return true;}
      const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},insertion,scale,rotation));
      publish([...shapesRef.current,...inserted]);
      setStatus('Inserted block '+name+' ('+inserted.length+' entities).');
      return true;
    }
    if (result.commandId === 'line') {
      setStatus('LINE ended. All accepted segments are already committed to the OCCT drawing.');
      return true;
    }
    if (result.commandId === 'layer') {
      const action=String(result.values.action??'').toUpperCase(),name=String(result.values.name??'').trim();
      const current=layersRef.current[name]??defaultLayerStyle();
      if(!name){setStatus('Layer name cannot be empty.');return true;}
      if(action==='NEW'){
        if(layersRef.current[name]) setStatus('Layer already exists: '+name);
        else {layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
      } else if(action==='SET') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Current layer: '+name);}
      } else if(action==='ON'||action==='OFF') {
        layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='LOCK'||action==='UNLOCK') {
        layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='DELETE') {
        if(name==='0') setStatus('The default layer 0 cannot be deleted.');
        else if(shapesRef.current.some(shape=>shape.layer===name)) setStatus('Move or delete entities on '+name+' before deleting the layer.');
        else {delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
      } else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE') {
        const [source,target]=name.split(',').map(value=>value.trim());
        if(!source||!target||!layersRef.current[source]||source==='0') setStatus(action+' format: source-layer,target-layer.');
        else if(action!=='MERGE'&&layersRef.current[target]) setStatus('Target layer already exists: '+target);
        else if(action==='MERGE'&&!layersRef.current[target]) setStatus('Merge target layer does not exist: '+target);
        else {
          if(action!=='MERGE') layersRef.current[target]=layersRef.current[source];
          delete layersRef.current[source];if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape));
          setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
      } else if(action==='WALK') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
      } else if(action==='COLOR') {
        const [layerName,color]=name.split(',').map(value=>value.trim());
        if(!/^#[0-9a-f]{6}$/i.test(color||'')||!layersRef.current[layerName]) setStatus('COLOR layer-name,#RRGGBB is required for a known layer.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],color};setStatus('Layer '+layerName+' colour updated.');}
      } else if(action==='LINETYPE') {
        const [layerName,rawType]=name.split(',').map(value=>value.trim()),lineType=rawType?.toUpperCase();
        if(!layersRef.current[layerName]||!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType||''))setStatus('LINETYPE format: layer-name,CONTINUOUS|DASHED|CENTER|HIDDEN|PHANTOM.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],lineType:lineType as LayerStyle['lineType']};setStatus('Layer '+layerName+' linetype set to '+lineType+'.');}
      } else if(action==='LINEWEIGHT'||action==='TRANSPARENCY') {
        const [layerName,rawValue]=name.split(',').map(value=>value.trim()),value=Number(rawValue),valid=action==='LINEWEIGHT'?Number.isFinite(value)&&value>=0&&value<=2.11:Number.isFinite(value)&&value>=0&&value<=90;
        if(!layersRef.current[layerName]||!valid)setStatus(action+' format: layer-name,'+(action==='LINEWEIGHT'?'0–2.11 mm.':'0–90%.'));
        else {layersRef.current[layerName]=action==='LINEWEIGHT'?{...layersRef.current[layerName],lineWeightMm:value}:{...layersRef.current[layerName],transparency:value};setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');}
      } else if(action==='FREEZE'||action==='THAW') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],frozen:action==='FREEZE'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
      } else if(action==='PLOT'||action==='NOPLOT') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],plot:action==='PLOT'};setStatus('Layer '+name+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');}
      } else setStatus('Unsupported layer action: '+action);
      setLayerVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([layerName,item])=>({name:layerName,...item})),currentLayer:activeLayerRef.current},window.location.origin);
      return true;
    }
    if (layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing.');
      return true;
    }
    if (result.commandId === 'measure') {
      try {
        const first = result.values.first as { x:number; y:number };
        const second = result.values.second as { x:number; y:number };
        const measured = measureDraftPoints(first, second);
        setStatus('Distance: ' + measured.distance.toFixed(4) + ' m · ΔX ' + measured.deltaX.toFixed(4) + ' m · ΔY ' + measured.deltaY.toFixed(4) + ' m · Angle ' + measured.angleDegrees.toFixed(2) + '°');
      } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if(result.commandId==='hatch'||result.commandId==='unhatch'){
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      if(!ids.length){setStatus(result.commandId.toUpperCase()+': select at least one boundary.');return true;}
      const pattern=String(result.values.pattern||'ANSI31').toUpperCase();
      const scale=Number(result.values.scale??1),angle=Number(result.values.angle??45);
      if(result.commandId==='hatch'&&(!['ANSI31','ANSI32','ANSI33','SOLID'].includes(pattern)||!Number.isFinite(scale)||scale<=0||!Number.isFinite(angle))){
        setStatus('HATCH requires a supported pattern, positive scale and finite angle.');return true;
      }
      let changed=0;
      const next=shapesRef.current.map(shape=>{
        if(!ids.includes(shape.id))return shape;
        if(result.commandId==='unhatch'){if(!shape.hatch)return shape;const copy={...shape};delete copy.hatch;changed++;return copy;}
        if(shape.type!=='circle'&&shape.type!=='rect'&&!(shape.type==='polyline'&&shape.closed)){
          setStatus('HATCH skipped '+shape.id+': boundary must be a circle, rectangle or closed polyline.');return shape;
        }
        changed++;return {...shape,hatch:{pattern:pattern as Shape['hatch'] extends infer H?H extends {pattern:infer P}?P:never:never,scale,angle}};
      });
      publish(next);setStatus((result.commandId==='hatch'?'HATCH applied to ':'HATCH removed from ')+changed+' boundary/boundaries.');return true;
    }
    try {
      const entities = buildAquaCadCommandGeometry(
        result.commandId,
        result.values,
        () => 'occt-' + crypto.randomUUID(),
        activeLayerRef.current,
        documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE,
      );
      publish([...shapesRef.current, ...entities.map(entity => ({
        ...entity,
        points: [...entity.points],
        ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
         ...(entity.ellipse ? { ellipse: { ...entity.ellipse, center: { ...entity.ellipse.center } } } : {}),
      })) as Shape[]]);
      setStatus(result.commandId.toUpperCase() + ': ' + entities.length + ' OCCT drawing entity/entities committed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
    return true;
  }, [publish]);

  const setActiveTool = useCallback((next: Tool) => {
    toolRef.current = next;
    commandSessionRef.current = null;
    if (next === 'select') {
      aquaSessionRef.current = null;
      setStatus('Select objects or enter a CAD command.');
    } else {
      const commandName = next === 'rect' ? 'rectangle' : next;
      const definition = resolveAquaCadCommand(commandName);
      aquaSessionRef.current = definition ? beginAquaCadCommand(definition) : null;
      setStatus((definition?.label ?? next.toUpperCase()) + ': ' + (definition?.steps[0]?.prompt ?? 'Specify first point') + '.');
    }
    editSessionRef.current = null;
    setTool(next);
    setDynamicEntry('');
  }, []);

  const execute = useCallback((raw: string) => {
    const input = raw.trim();
    if (!input) return;
    const [name, ...args] = input.split(/\s+/);
    // While a staged command is active, unrecognised command-line tokens are
    // prompt answers (for example CIRCLE > 2P / 3P), not new commands.
    // A recognised command still cancels/replaces the current session.
    const activeDrawingSession = aquaSessionRef.current;
    if (activeDrawingSession && !resolveAquaCadCommand(name) && !/^(ESC|CANCEL)$/i.test(name)) {
      advanceDrawingCommand(input);
      return;
    }
    const definition = resolveAquaCadCommand(name);
    // A recognized command replaces the previous command atomically. Never
    // leave the interpreter, legacy edit transaction, or drawing-point session
    // active alongside the newly dispatched command.
    if (definition) {
      aquaSessionRef.current = null;
      commandSessionRef.current = null;
      editSessionRef.current = null;
      selectionDragRef.current = null;
    }
    const command = (definition?.id ?? name).toUpperCase();
    const editCommand = command;
    const selected = [...selectedIdsRef.current].filter(id => !id.startsWith('water-'));
    const lockedSelected = shapesRef.current.filter(shape => selected.includes(shape.id) && (layersRef.current[shape.layer]?.locked || (documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
    if (definition?.id === 'dimangular' || definition?.id === 'dimradius' || definition?.id === 'dimdiameter') {
      const needed=definition.id==='dimangular'?2:1;
      const chosen=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(chosen.length!==needed){setStatus(definition.label+': select '+needed+' valid drawing object(s) first.');return;}
      if(definition.id==='dimangular'&&chosen.some(shape=>shape.type!=='line')){setStatus('DIMANGULAR requires two straight line entities.');return;}
      if(definition.id!=='dimangular'&&chosen.some(shape=>shape.type!=='circle'&&!(shape.type==='polyline'&&shape.bulges?.some(value=>Math.abs(value)>1e-12)))){setStatus(definition.label+': select a circle or circular arc.');return;}
      const locationOnly={...definition,steps:[{key:'location',prompt:definition.id==='dimangular'?'Specify angular dimension arc location':'Specify radial dimension line location',kind:'point' as const}]};
      aquaSessionRef.current=beginAquaCadCommand(locationOnly);
      commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus(locationOnly.steps[0].prompt);return;
    }
    if (definition?.id === 'select') {
      commandSessionRef.current = null;
      aquaSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus('Select objects by clicking, window or crossing selection.');
      render();
      return;
    }
    if (definition?.id === 'deselect') {
      selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[]},window.location.origin);
      setStatus('Selection cleared.');return;
    }
    if(definition?.id==='fence'||definition?.id==='lasso'){
      aquaSessionRef.current=beginAquaCadCommand(definition);
      commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      setStatus(definition.steps[0].prompt+' — press Enter to finish.');
      return;
    }
    if (definition?.id === 'measure' && args.length === 0) {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0].prompt);
      return;
    }
    if (definition?.id === 'layer') {
      if (args.length >= 2) {
        const action=args[0].toUpperCase(),name=args.slice(1).join(' ');
        const current=layersRef.current[name]??defaultLayerStyle();
        if(action==='NEW'){if(layersRef.current[name]){setStatus('Layer already exists: '+name);return;}layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
        else if(action==='SET'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Current layer: '+name);}
        else if(action==='ON'||action==='OFF'){layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='LOCK'||action==='UNLOCK'){layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='DELETE'){if(name==='0'){setStatus('The default layer 0 cannot be deleted.');return;}if(shapesRef.current.some(shape=>shape.layer===name)){setStatus('Move or delete entities on '+name+' before deleting the layer.');return;}delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
        else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE'){
          const [source,target]=name.split(',').map(value=>value.trim());
          if(!source||!target||!layersRef.current[source]||source==='0'){setStatus(action+' format: source-layer,target-layer (source must exist and cannot be 0).');return;}
          if(action!=='MERGE'&&layersRef.current[target]){setStatus('Target layer already exists: '+target);return;}
          if(!layersRef.current[target]&&action==='MERGE'){setStatus('Merge target layer does not exist: '+target);return;}
          const moved=shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape);
          if(action==='RENAME'||action==='TRANSLATE') {layersRef.current[target]=layersRef.current[source];delete layersRef.current[source];}
          else delete layersRef.current[source];
          if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(moved);setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
        else if(action==='WALK'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
        else if(action==='COLOR'){
          const [layerName,color]=args.slice(1).join(' ').split(',').map(value=>value.trim());
          if(!layerName||!/^#[0-9a-f]{6}$/i.test(color||'')){setStatus('LAYER COLOR format: LAYER COLOR layer-name,#RRGGBB.');return;}
          const layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,color};setStatus('Layer '+layerName+' colour updated.');
        }
        else if(['LINETYPE','LINEWEIGHT','TRANSPARENCY'].includes(action)){
          const [layerName,rawValue]=args.slice(1).join(' ').split(',').map(value=>value.trim()),layer=layersRef.current[layerName],value=Number(rawValue);
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          if(action==='LINETYPE'){
            const lineType=String(rawValue||'').toUpperCase();
            if(!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType)){setStatus('Unsupported linetype: '+lineType);return;}
            layersRef.current[layerName]={...layer,lineType:lineType as LayerStyle['lineType']};
          }else if(action==='LINEWEIGHT'){
            if(!Number.isFinite(value)||value<0||value>2.11){setStatus('LINEWEIGHT must be between 0 and 2.11 mm.');return;}
            layersRef.current[layerName]={...layer,lineWeightMm:value};
          }else{
            if(!Number.isFinite(value)||value<0||value>90){setStatus('TRANSPARENCY must be between 0 and 90%.');return;}
            layersRef.current[layerName]={...layer,transparency:value};
          }
          setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');
        }
        else if(action==='FREEZE'||action==='THAW'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,frozen:action==='FREEZE'};setStatus('Layer '+layerName+' '+action.toLowerCase()+'.');
        }
        else if(action==='PLOT'||action==='NOPLOT'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,plot:action==='PLOT'};setStatus('Layer '+layerName+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');
        }
        else setStatus('Layer action must be NEW, SET, ON, OFF, LOCK, UNLOCK, COLOR, LINETYPE, LINEWEIGHT, TRANSPARENCY, FREEZE, THAW, PLOT, NOPLOT or DELETE.');
        setLayerVersion(value=>value+1);
        targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([name,item])=>({name,...item})),currentLayer:activeLayerRef.current},window.location.origin);
        render();return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('LAYER: enter action and layer name.');return;
    }




    if(definition?.id==='osnap'){setObjectSnapEnabled(value=>!value);setStatus('Object snap mode toggled.');return;}
    if(definition?.id==='ortho'){setOrthoEnabled(value=>!value);setStatus('Ortho mode toggled.');return;}
    if(definition?.id==='polar'){setPolarEnabled(value=>!value);setStatus('Polar tracking toggled.');return;}
    if(definition?.id==='grid'){setGridVisible(value=>!value);setStatus('Grid display toggled.');return;}
    if(definition?.id==='snap'){setGridSnapEnabled(value=>!value);setStatus('Grid snap toggled.');return;}
    if(definition?.id==='dynmode'){setDynamicInputEnabled(value=>!value);setStatus('Dynamic input mode toggled.');return;}


    if(definition?.id==='dimstyle'){
      const action=(args[0]||'LIST').toUpperCase(),value=args.slice(1).join(' ').trim(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]},style=services.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
      if(action==='LIST'){setStatus('DIMSTYLE: text '+style.textHeight+' m · arrows '+style.arrowSize+' m · precision '+style.precision+' · suffix "'+style.suffix+'".');return;}
      const number=Number(value);
      let nextStyle=style;
      if(action==='TEXTHEIGHT'&&Number.isFinite(number)&&number>0)nextStyle={...style,textHeight:number};
      else if(action==='ARROWSIZE'&&Number.isFinite(number)&&number>0)nextStyle={...style,arrowSize:number};
      else if(action==='PRECISION'&&Number.isInteger(number)&&number>=0&&number<=8)nextStyle={...style,precision:number};
      else if(action==='SUFFIX'&&value.length<=16)nextStyle={...style,suffix:value};
      else {setStatus('DIMSTYLE actions: LIST, TEXTHEIGHT positive-metres, ARROWSIZE positive-metres, PRECISION 0–8, SUFFIX text.');return;}
      documentStoreRef.current={...documentStoreRef.current,services:{...services,dimensionStyle:nextStyle}};
      onSave(documentStoreRef.current);setStatus('Dimension style '+action.toLowerCase()+' updated.');return;
    }

    if(definition?.id==='constraint'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      if(action==='LIST'){
        setStatus(services.constraints.length?services.constraints.map(item=>item.id+' '+item.kind.toUpperCase()).join(' · '):'No geometric constraints are defined.');
        return;
      }
      if(action==='CLEAR'){
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:[]}};
        onSave(documentStoreRef.current);setStatus('All parametric constraints cleared.');return;
      }
      if(action==='DELETE'){
        const id=args[1];if(!id||!services.constraints.some(item=>item.id===id)){setStatus('CONSTRAINT DELETE: constraint ID not found.');return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:services.constraints.filter(item=>item.id!==id)}};
        onSave(documentStoreRef.current);setStatus('Constraint '+id+' deleted.');return;
      }
      if(action==='SOLVE'){
        try{const next=applyDocumentConstraints(shapesRef.current,services.constraints);publish(next);setStatus('Parametric constraint solve completed ('+services.constraints.length+' constraints).');}
        catch(error){setStatus('Constraint solve failed: '+(error instanceof Error?error.message:String(error)));}
        return;
      }
      if(action!=='ADD'){setStatus('CONSTRAINT actions: ADD, LIST, DELETE, SOLVE, CLEAR.');return;}
      const kind=(args[1]||'').toUpperCase(),values=args.slice(2),id='constraint-'+crypto.randomUUID();
      const parsePointRef=(value:string)=>{if(!/^.+:\d+$/.test(value))throw new Error('Point references use entity-id:index, e.g. occt-id:0.');return value;};
      const parseXY=(value:string)=>{const pair=value.split(',').map(Number);if(pair.length!==2||pair.some(n=>!Number.isFinite(n)))throw new Error('Fixed point coordinates must be x,y.');return{x:pair[0],y:pair[1]};};
      let constraint:CadConstraint;
      try{
        if(['COINCIDENT','CONCENTRIC','HORIZONTAL','VERTICAL'].includes(kind)){
          if(values.length!==2)throw new Error(kind+' requires two point references.');
          constraint={id,kind:(kind==='CONCENTRIC'?'coincident':kind.toLowerCase()) as 'coincident'|'horizontal'|'vertical',a:parsePointRef(values[0]),b:parsePointRef(values[1])};
        }else if(kind==='FIXED'){
          if(values.length!==2)throw new Error('FIXED requires point-reference and x,y.');
          constraint={id,kind:'fixed',a:parsePointRef(values[0]),point:parseXY(values[1])};
        }else if(kind==='TANGENT'){
          if(values.length!==3)throw new Error('TANGENT requires circle-centre, line-start and line-end point references.');
          constraint={id,kind:'tangent',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2])};
        }else if(kind==='RADIUS'||kind==='DIAMETER'){
          if(values.length!==2)throw new Error(kind+' requires a circle centre reference and a value.');
          const amount=Number(values[1]);if(!Number.isFinite(amount)||amount<=0)throw new Error(kind+' must be positive.');
          constraint={id,kind:'radius',a:parsePointRef(values[0]),value:kind==='DIAMETER'?amount/2:amount};
        }else if(kind==='DISTANCE'||kind==='ANGLE'){
          if(values.length!==3)throw new Error(kind+' requires two point references and a value.');
          const value=Number(values[2]);if(!Number.isFinite(value)||(kind==='DISTANCE'&&value<0))throw new Error(kind+' value must be finite and valid.');
          constraint=kind==='DISTANCE'?{id,kind:'distance',a:parsePointRef(values[0]),b:parsePointRef(values[1]),value}:{id,kind:'angle',a:parsePointRef(values[0]),b:parsePointRef(values[1]),degrees:value};
        }else if(['PARALLEL','PERPENDICULAR','EQUAL'].includes(kind)){
          if(values.length!==4)throw new Error(kind+' requires four point references defining two segments.');
          constraint={id,kind:kind.toLowerCase() as 'parallel'|'perpendicular'|'equal',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2]),d:parsePointRef(values[3])};
        }else throw new Error('Supported constraints: COINCIDENT, CONCENTRIC, HORIZONTAL, VERTICAL, FIXED, DISTANCE, RADIUS, DIAMETER, ANGLE, PARALLEL, PERPENDICULAR, EQUAL, TANGENT.');
        const nextConstraints=[...services.constraints,constraint];
        applyDocumentConstraints(shapesRef.current,nextConstraints);
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:nextConstraints}};
        publish(shapesRef.current);
        setStatus(kind+' constraint applied and saved as '+id+'.');
      }catch(error){setStatus('CONSTRAINT '+kind+': '+(error instanceof Error?error.message:String(error)));}
      return;
    }

    if(definition?.id==='layout'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const name=args.slice(1).join(' ').trim();
      if(action==='LIST'){
        setStatus(services.layouts.length?services.layouts.map(item=>(item.id===services.activeLayoutId?'* ':'')+item.name+' ('+item.sheet+' '+item.orientation+')').join(' · '):'No paper layouts. Use LAYOUT NEW name [A4|A3|A2|A1|A0].');
        return;
      }
      if(action==='NEW'){
        const sheetToken=(args.find(value=>/^A[0-4]$/i.test(value))||'A3').toUpperCase() as 'A4'|'A3'|'A2'|'A1'|'A0';
        const layoutName=args.slice(1).filter(value=>!/^A[0-4]$/i.test(value)).join(' ').trim()||'Layout '+(services.layouts.length+1);
        const id='layout-'+crypto.randomUUID(),layout=createDefaultCadPaperLayout(id,layoutName,sheetToken);
        const next=upsertPaperLayout(services,layout);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:id}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+layoutName+' created on '+sheetToken+' sheet.');return;
      }
      const target=services.layouts.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      if(action==='SET'){
        if(!target){setStatus('LAYOUT SET: layout not found: '+name);return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,activeLayoutId:target.id}};
        onSave(documentStoreRef.current);setStatus('Active paper layout: '+target.name+'.');return;
      }
      if(action==='DELETE'){
        if(!target){setStatus('LAYOUT DELETE: layout not found: '+name);return;}
        const next=removePaperLayout(services,target.id);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:services.activeLayoutId===target.id?(next.layouts[0]?.id):services.activeLayoutId}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+target.name+' deleted.');return;
      }
      if(action==='ADDVIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT ADDVIEWPORT format: ADDVIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,scale.');return;}
        const viewport={id:'viewport-'+crypto.randomUUID(),name:'Viewport '+(layout.viewports.length+1),xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],center:{x:0,y:0},scale:values[4],rotationDeg:0,locked:true,visible:true};
        const next=upsertPaperLayout(services,{...layout,viewports:[...layout.viewports,viewport]});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport '+viewport.name+' added to '+layout.name+'.');return;
      }
      if(action==='DELETEVIEWPORT'){
        const [layoutName,viewportId]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT DELETEVIEWPORT requires a valid layout name and viewport ID.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.filter(item=>item.id!==viewportId)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport removed from '+layout.name+'.');return;
      }
      if(action==='VIEWPORTSCALE'){
        const [layoutName,viewportId,rawScale]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),scale=Number(rawScale);
        if(!layout||!Number.isFinite(scale)||scale<=0||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT VIEWPORTSCALE format: VIEWPORTSCALE layout-name|viewport-id|positive-scale.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.map(item=>item.id===viewportId?{...item,scale}:item)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Viewport scale updated.');return;
      }
      if(action==='PREVIEW'){
        const requested=args.slice(1).join(' ').trim(),layout=services.layouts.find(item=>item.id===requested||item.name.toLowerCase()===requested.toLowerCase())??services.layouts.find(item=>item.id===services.activeLayoutId)??services.layouts[0];
        if(!layout){setStatus('LAYOUT PREVIEW: create a paper layout first.');return;}
        const entities=toCadPlotEntities(shapesRef.current),all=entities.flatMap(entity=>entity.points),minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10,minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
        const radius=entities.reduce((value,entity)=>Math.max(value,entity.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
        const previewLayout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
        const styles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        const svg=renderCadLayoutSvg(previewLayout,entities,createPlotSettings(previewLayout,'SVG',{fitToPage:true}),styles),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        const popup=targetWindow.open(url,'_blank');
        if(!popup){URL.revokeObjectURL(url);setStatus('LAYOUT PREVIEW was blocked by the browser. Allow pop-ups for this workspace and retry.');return;}
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),60000);setStatus('Paper-space preview opened for '+layout.name+'.');return;
      }
      if(action==='TITLE'){
        const [layoutName,title,project,drawnBy,drawingNumber,revision]=args.slice(1).join(' ').split('|').map(value=>value.trim());
        const layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!title||!project){setStatus('LAYOUT TITLE format: TITLE layout-name|title|project|drawn-by|drawing-number|revision.');return;}
        const updated={...layout,titleBlock:{title,project,drawnBy:drawnBy??'',drawingNumber:drawingNumber??'',revision:revision??'A'}};
        const next=upsertPaperLayout(services,updated);documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Title block saved for '+layout.name+'.');return;
      }
      if(action==='VIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        const values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT VIEWPORT format: VIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,model-units-per-paper-mm.');return;}
        const viewport=layout.viewports[0];
        if(!viewport){setStatus('Selected layout has no viewport to edit.');return;}
        const updated={...layout,viewports:[{...viewport,xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],scale:values[4]}]};
        const next=upsertPaperLayout(services,updated);
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Viewport geometry and scale updated for '+layout.name+'.');return;
      }
      setStatus('LAYOUT actions: LIST, NEW, SET, DELETE, VIEWPORT, ADDVIEWPORT, DELETEVIEWPORT, VIEWPORTSCALE, TITLE, PREVIEW.');return;
    }

    if(definition?.id==='xref'){
      const action=(args[0]||'').toUpperCase(),name=args.slice(1).join(' ').trim();
      const services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const existing=services.xrefs.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      const persistBlocks=()=>{documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([key,entities])=>[key,entities.map(entity=>({...entity,points:entity.points.map(point=>({...point}))}))]))};};
      const openDxfPicker=(replace?:CadXref,transform?:{insertion:Occt2DPoint;scale:number;rotationDeg:number})=>{
        const picker=targetWindow.document.createElement('input');picker.type='file';picker.accept='.dxf,.DXF,application/dxf,text/plain';picker.style.display='none';
        picker.onchange=async()=>{
          const file=picker.files?.[0];picker.remove();if(!file)return;
          try{
            const imported=importDraftingDxf(await file.text());
            if(!imported.shapes.length)throw new Error('The selected DXF contains no supported model-space geometry.');
            const xref:CadXref=replace?{...replace,source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,...(transform?{insertion:transform.insertion,scale:{x:transform.scale,y:transform.scale},rotationDeg:transform.rotationDeg}:{})}:{id:'xref-'+crypto.randomUUID(),name:file.name.replace(/\.dxf$/i,''),source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,visible:true,locked:false,insertion:transform?.insertion??{x:0,y:0},scale:{x:transform?.scale??1,y:transform?.scale??1},rotationDeg:transform?.rotationDeg??0};
            const metresPerUnit=imported.metresPerDrawingUnit??1;
            const sourceShapes=imported.shapes.map(shape=>({...shape,points:shape.points.map(point=>({x:point.x*metresPerUnit,y:point.y*metresPerUnit})),...(shape.radius!==undefined?{radius:shape.radius*metresPerUnit}:{}),...(shape.ellipse?{ellipse:{...shape.ellipse,center:{x:shape.ellipse.center.x*metresPerUnit,y:shape.ellipse.center.y*metresPerUnit},majorRadius:shape.ellipse.majorRadius*metresPerUnit,minorRadius:shape.ellipse.minorRadius*metresPerUnit}}:{})})) as Shape[];
            sourceShapes.push(...imported.annotations.flatMap(annotation=>xrefAnnotationShapes(annotation)));
            blocksRef.current['__XREF__'+xref.id]=sourceShapes;
            const transformed=sourceShapes.map(shape=>transformXrefShape(shape,xref));
            const nextServices=attachExternalReference({...services,xrefs:services.xrefs.filter(item=>item.id!==xref.id)},xref);
            documentStoreRef.current={...documentStoreRef.current,services:nextServices};
            persistBlocks();
            publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(xref.id+':')),...transformed]);
            for(const layer of imported.layers)if(!layersRef.current[layer.name])layersRef.current[layer.name]={...defaultLayerStyle(),color:layer.color,lineType:layer.lineType as LayerStyle['lineType'],lineWeightMm:layer.lineWeightMm,visible:layer.visible,locked:layer.locked,plot:layer.plot};
            setLayerVersion(value=>value+1);onSave(documentStoreRef.current);
            setStatus('XREF '+(replace?'reloaded':'attached')+': '+xref.name+' · '+transformed.length+' entities'+(imported.warnings.length?' · '+imported.warnings.length+' DXF warning(s)':'')+'.');
          }catch(error){setStatus('XREF attach/reload failed: '+(error instanceof Error?error.message:String(error)));}
        };
        targetWindow.document.body.appendChild(picker);picker.click();
      };
      if(action==='ATTACH'){
        const rawPosition=args[1]??'0,0',position=rawPosition.split(',').map(Number),scale=Number(args[2]??1),rotationDeg=Number(args[3]??0);
        if(position.length!==2||position.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotationDeg)){setStatus('XREF ATTACH format: ATTACH [x,y] [positive-scale] [rotation-degrees].');return;}
        openDxfPicker(undefined,{insertion:{x:position[0],y:position[1]},scale,rotationDeg});return;
      }
      if(action==='RELOAD'){
        if(!existing){setStatus('XREF RELOAD: reference not found.');return;}
        openDxfPicker(existing);return;
      }
      if(action==='LIST'){
        setStatus(services.xrefs.length?services.xrefs.map(item=>item.name+' ['+item.status+'] '+(item.visible?'visible':'hidden')+' '+(item.locked?'locked':'unlocked')).join(' · '):'No external references attached.');
        return;
      }
      if(!existing){setStatus('XREF: specify ATTACH, RELOAD, LIST, SHOW, HIDE, LOCK, UNLOCK, UNLOAD or DETACH and a reference name.');return;}
      if(action==='UNLOAD'||action==='HIDE'){
        const next=setExternalReferenceState(services,existing.id,{visible:false});
        documentStoreRef.current={...documentStoreRef.current,services:next};
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' hidden from model space.');return;
      }
      if(action==='SHOW'){
        const source=blocksRef.current['__XREF__'+existing.id]??[];
        if(!source.length){setStatus('XREF source geometry is unavailable; use XREF RELOAD.');return;}
        const visible=setExternalReferenceState(services,existing.id,{visible:true});
        documentStoreRef.current={...documentStoreRef.current,services:visible};
        publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')),...source.map(shape=>transformXrefShape(shape,existing))]);
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' shown.');return;
      }
      if(action==='LOCK'||action==='UNLOCK'){
        documentStoreRef.current={...documentStoreRef.current,services:setExternalReferenceState(services,existing.id,{locked:action==='LOCK'})};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' '+(action==='LOCK'?'locked':'unlocked')+'.');return;
      }
      if(action==='DETACH'){
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        delete blocksRef.current['__XREF__'+existing.id];persistBlocks();
        documentStoreRef.current={...documentStoreRef.current,services:detachExternalReference(services,existing.id)};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' detached.');return;
      }
      setStatus('XREF action not supported: '+action+'.');return;
    }

    if (definition?.id === 'block') {
      if(args.length){
        const name=args.join(' ').trim();
        if(!name||!selected.length){setStatus('BLOCK: select geometry, then enter BLOCK name.');return;}
        blocksRef.current[name]=shapesRef.current.filter(shape=>selected.includes(shape.id)).map(shape=>({...shape,points:shape.points.map(point=>({...point}))}));
        documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
        targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
        setStatus('Project block definition requested: '+name+' ('+blocksRef.current[name].length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    if (definition?.id === 'insert') {
      if(args.length){
        const name=args[0],coord=(args[1]||'').split(',').map(Number),scale=Number(args[2]??1),rotation=Number(args[3]??0);
        if(coord.length!==2||coord.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT format: name x,y [scale] [rotation-degrees].');return;}
        const source=blocksRef.current[name];
        if(!source){
          targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion:{x:coord[0],y:coord[1]},scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
          setStatus('Requested saved project block '+name+' for insertion.');return;
        }
        const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},{x:coord[0],y:coord[1]},scale,rotation));
        publish([...shapesRef.current,...inserted]);setStatus('Inserted block '+name+' ('+inserted.length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    // All modify commands use the same staged interpreter and command-session
    // lifecycle. TRIM transfers only its final geometry pick to the edit executor
    // after the interpreter has completed both selection stages.
    const interpreterEdits=['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','erase','join','explode'];
    if(definition&&interpreterEdits.includes(definition.id)){
      if(lockedSelected.length){setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', '));return;}
      // Seed the preselected objects exactly once. The same session owns
      // the subsequent point prompts and final OCCT geometry transaction.
      let session=beginAquaCadCommand(definition);
      let seededComplete=false;
      if(selected.length&&definition.steps[0]?.kind==='selection'){
        const seedIds=definition.id==='trim'||definition.id==='extend'?selected.slice(0,1):selected;
        const seeded=advanceAquaCadCommand(session,seedIds.join(','));
        if(seeded.status==='prompt')session=seeded.session;
        else if(seeded.status==='complete')seededComplete=true;
        else if(seeded.status==='error'){setStatus(seeded.message);return;}
      }
      aquaSessionRef.current=session;commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      if(seededComplete){advanceDrawingCommand('ENTER');return;}
      setStatus(session.prompt+(session.command.steps[session.stepIndex]?.kind==='selection'?' — select objects, then press Enter':'.'));
      return;
    }
    if (definition?.category === 'draw' || definition?.category === 'annotate') {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0]?.prompt ?? definition.description);
      return;
    }
    if (definition?.id === 'select') { panModeRef.current=false; aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('SELECT: click an object or drag a window/crossing selection.');return; }
    if (definition?.id === 'pan') { panModeRef.current=true; toolRef.current='select';setTool('select');setStatus('PAN active: drag with the left mouse button or touch. Press Escape to exit.');return; }
    if (editCommand === 'JOIN' || editCommand === 'EXPLODE' || editCommand === 'J' || editCommand === 'X') {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (editCommand === 'JOIN' || editCommand === 'J') {
        try { if(selected.length<2) throw new Error('JOIN requires at least two selected connected lines or polylines.'); const next=joinDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('JOIN completed: selected curves combined into one polyline.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      } else {
        try { if(!selected.length) throw new Error('EXPLODE requires selected drawing entities.'); const next=explodeDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('EXPLODE completed: compound entities separated into editable components.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      }
      render();return;
    }
    if (editCommand === 'ERASE' || editCommand === 'DELETE' || editCommand === 'E') {
      if (lockedSelected.length) { setStatus('Cannot erase entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus('ERASE: select drawing objects first.'); return; }
      publish(eraseDraftEntities(shapesRef.current, selected).map(entity => ({...entity,points:[...entity.points]})) as Shape[]);
      selectedIdsRef.current.clear(); setSelectionVersion(value=>value+1); setStatus('Erased '+selected.length+' drawing object(s).'); return;
    }
    if (['MOVE','M','COPY','CO','ROTATE','RO','MIRROR','MI','SCALE','SC','OFFSET','O','TRIM','TR','EXTEND','EX','ARRAY','ARRAYRECT','POLARARRAY','PATHARRAY','FILLET','CHAMFER','STRETCH','S'].includes(editCommand)) {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus(editCommand+': select drawing objects first, then run the command.'); return; }
      const operation = ({M:'MOVE',CO:'COPY',RO:'ROTATE',MI:'MIRROR',SC:'SCALE',O:'OFFSET',TR:'TRIM',EX:'EXTEND',ARRAYRECT:'ARRAY',S:'STRETCH'} as Record<string,string>)[editCommand] || editCommand;
      if (operation === 'TRIM' || operation === 'EXTEND') {
        if (selected.length < 2) { setStatus(operation+': select a boundary and a target entity first.'); return; }
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': click the portion of the target to '+(operation==='TRIM'?'remove':'extend')+'.');
      } else if (operation === 'OFFSET') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('OFFSET: enter a positive distance in the dynamic input field.');
      } else if (operation === 'ARRAY') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.');
      } else {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': specify '+(operation==='MIRROR'?'first point of mirror axis':'base point')+'.');
      }
      setDynamicEntry('');
      return;
    }
    const spec = resolveOcctCommand(input);
    if (spec) { setActiveTool(spec.id === 'rectangle' ? 'rect' : spec.id); return; }
    if (command === 'U' || command === 'UNDO') {
      const nextStore = undoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Undo completed.');
      } else setStatus('Nothing to undo.');
      return;
    }
    if (command === 'REDO') {
      const nextStore = redoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Redo completed.');
      } else setStatus('Nothing to redo.');
      return;
    }
    if (command === 'PLOT') {
      const device=(args[0]||'PDF').toUpperCase();
      if(device!=='PDF'&&device!=='SVG'){setStatus('PLOT: choose PDF or SVG.');return;}
      try {
        const currentServices=documentStoreRef.current.services;
        const savedLayout=currentServices?(currentServices.layouts.find(item=>item.id===currentServices.activeLayoutId)??currentServices.layouts[0]):undefined;
        let layout=savedLayout??createDefaultCadPaperLayout();
        if(!savedLayout){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
          const all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(p=>p.x)):0,maxX=all.length?Math.max(...all.map(p=>p.x)):10;
          const minY=all.length?Math.min(...all.map(p=>p.y)):0,maxY=all.length?Math.max(...all.map(p=>p.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0);
          const width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          const viewport=layout.viewports[0];
          const scale=fitViewportScale(width,height,viewport.widthMm,viewport.heightMm);
          layout={...layout,viewports:[{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale}]};
        }
        const entities=toCadPlotEntities(shapesRef.current);
        const layerStyles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        let services=currentServices??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
        if(!savedLayout)services=upsertPaperLayout(services,layout);
        const savedSettings=services.plotSettings.find(item=>item.layoutId===layout.id);
        const options=args.slice(1).map(value=>value.toUpperCase());
        const settingsBase=savedSettings?{...savedSettings,device:device as 'PDF'|'SVG'}:createPlotSettings(layout,device as 'PDF'|'SVG');
        const settings={...settingsBase,monochrome:options.includes('MONOCHROME')?true:settingsBase.monochrome,lineweights:options.includes('NOLINEWEIGHTS')?false:settingsBase.lineweights,fitToPage:options.includes('FIT')?true:settingsBase.fitToPage};
        if(settings.fitToPage){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-')),all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10;
          const minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          layout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
          services=upsertPaperLayout(services,layout);
        }
        services={...services,plotSettings:[...services.plotSettings.filter(item=>item.layoutId!==layout.id),settings]};
        documentStoreRef.current={...documentStoreRef.current,services};
        const bytes=device==='PDF'?renderCadLayoutPdf(layout,entities,settings,layerStyles):new TextEncoder().encode(renderCadLayoutSvg(layout,entities,settings,layerStyles));
        const mime=device==='PDF'?'application/pdf':'image/svg+xml';
        const blob=new Blob([bytes],{type:mime});
        const url=URL.createObjectURL(blob);
        const link=targetWindow.document.createElement('a');
        link.href=url;link.download='aquacad-'+layout.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+device.toLowerCase();
        targetWindow.document.body.appendChild(link);link.click();link.remove();
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),1500);
        onSave(documentStoreRef.current);
        setStatus('PLOT: '+device+' sheet exported at paper scale 1:1 ('+entities.length+' model entities).');
      } catch(error){setStatus('PLOT failed: '+(error instanceof Error?error.message:String(error)));}
      return;
    }
    if (command === 'QSAVE' || command === 'SAVE') { onSave(documentStoreRef.current); setStatus('Project save requested with OCCT document and edit history.'); return; }
    if (command === 'NEW') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('New drawing started; linked water-network geometry retained.'); return;
    }
    if (command === 'ERASE' || command === 'DELETE') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('Drawing entities cleared.'); return;
    }
    if ((command === 'ZOOM' || command === 'ZOOMEXTENTS') && ['E', 'A'].includes((args[0] || 'E').toUpperCase())) {
      const canvas = canvasRef.current;
      viewRef.current = fitViewToShapes(shapesRef.current as CanvasShape[], canvas?.clientWidth || 800, canvas?.clientHeight || 600);
      setStatus('Zoom extents applied.'); setSelectionVersion(value => value + 1); return;
    }
    if (command === 'POLYGON') {
      const sides=Number(args[0]);
      const centerMatch=(args[1]||'').match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
      const radius=Number(args[2]);
      const mode=(args[3]||'INSCRIBED').toUpperCase();
      if(!centerMatch||!['INSCRIBED','CIRCUMSCRIBED'].includes(mode)){
        setStatus('POLYGON: enter sides centre-x,centre-y radius [INSCRIBED|CIRCUMSCRIBED].');return;
      }
      try {
        const polygon=createRegularPolygon({x:Number(centerMatch[1]),y:Number(centerMatch[2])},radius,sides,mode.toLowerCase() as 'inscribed'|'circumscribed');
        publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'polyline',points:[...polygon.points],layer:activeLayerRef.current,closed:true}]);
        setStatus('Regular '+sides+'-sided '+mode.toLowerCase()+' polygon created in the active layer.');
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      return;
    }
    if (command === 'MEASURE' || command === 'DIST') {
      const parsePoint = (value: string): Occt2DPoint | null => {
        const match = value.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (!match) return null;
        const point = { x: Number(match[1]), y: Number(match[2]) };
        return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
      };
      const a=parsePoint(args[0]||''),b=parsePoint(args[1]||'');
      if(!a||!b){setStatus('MEASURE: enter two points as x,y x,y (metres).');return;}
      const result=measureDraftPoints(a,b);
      setStatus('Distance: '+result.distance.toFixed(4)+' m · ΔX '+result.deltaX.toFixed(4)+' m · ΔY '+result.deltaY.toFixed(4)+' m · Angle '+result.angleDegrees.toFixed(2)+'°');
      return;
    }
    if (command === 'AREA') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('AREA: select a closed rectangle, circle or closed polyline first.');return;}
      const areas=entities.map(entity=>calculateDraftArea(entity));
      if(areas.some(area=>area===null)){setStatus('AREA: selection contains an open or unsupported boundary.');return;}
      const total=(areas as number[]).reduce((sum,area)=>sum+area,0);
      setStatus('Area: '+total.toFixed(4)+' m² · '+entities.length+' closed object(s).');
      return;
    }
    if (command === 'LIST') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('LIST: select drawing objects first.');return;}
      setStatus(entities.map(entity=>entity.type.toUpperCase()+' · layer '+entity.layer+' · '+entity.points.length+' point(s) · '+calculateDraftLength(entity).toFixed(3)+' m').join(' | '));
      return;
    }
    setStatus(definition
      ? definition.label + ': registered command workflow; OCCT operation is not implemented yet.'
      : 'Unknown command: ' + name);
  }, [onSave, onShapesChange, publish, setActiveTool]);

  useEffect(() => {
    let cancelled = false;
    setStatus('Initializing Open CASCADE WebAssembly kernel…');
    void getOcctWorker().then(() => {
      if (!cancelled) {
        setKernelReady(true);
        setStatus('OCCT kernel ready; 2D drafting commands are available.');
      }
    }).catch(error => {
      if (!cancelled) setStatus('OCCT worker initialization failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const handleShortcut=(event:KeyboardEvent,syncParent:boolean)=>{
      if(event.target instanceof HTMLCanvasElement) return;
      if(event.key==='F8'){
        event.preventDefault();event.stopPropagation();
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else if(event.key==='F10'){
        event.preventDefault();event.stopPropagation();
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
    };
    const inViewport=(event:KeyboardEvent)=>handleShortcut(event,true);
    const inHostPage=(event:KeyboardEvent)=>handleShortcut(event,false);
    targetWindow.addEventListener('keydown',inViewport,true);
    if(targetWindow!==window) window.addEventListener('keydown',inHostPage,true);
    return ()=>{
      targetWindow.removeEventListener('keydown',inViewport,true);
      if(targetWindow!==window) window.removeEventListener('keydown',inHostPage,true);
    };
  },[targetWindow,orthoEnabled,polarEnabled]);

  useEffect(() => {
    const host=targetWindow as Window & {
      __AQUACAD_OCCT_EXECUTE__?: (command:string)=>void;
      __AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void;
    };
    const executeFromHost=(command:string)=>execute(command);
    const pointerFromHost=(phase:string,x:number,y:number,button=0,deltaY=0,modifiers:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean}={})=>{
      const canvas=canvasRef.current;if(!canvas)return;
      const rect=canvas.getBoundingClientRect();
      const event={
        clientX:rect.left+Math.max(0,Math.min(1,x))*rect.width,
        clientY:rect.top+Math.max(0,Math.min(1,y))*rect.height,
        button,pointerId:1,currentTarget:canvas,deltaY,shiftKey:Boolean(modifiers.shiftKey),ctrlKey:Boolean(modifiers.ctrlKey),altKey:Boolean(modifiers.altKey),metaKey:Boolean(modifiers.metaKey),
        preventDefault:()=>{},stopPropagation:()=>{},
      };
      if(phase==='pointerdown') nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointermove') nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
      else if(phase==='pointerup') nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointercancel') nativeCanvasHandlersRef.current.pointerCancel();
      else if(phase==='wheel') nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    };
    host.__AQUACAD_OCCT_EXECUTE__=executeFromHost;
    host.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const parentHost=targetWindow.parent as Window & {__AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void};
    parentHost.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const listener = (event: MessageEvent) => {
      if (event.origin !== targetWindow.location.origin) return;
      const data = event.data;
      if (data?.type === 'AQUACAD_CADCRAFT_COMMAND') { const commandText=String(data.text||''); execute(commandText); }
      if (data?.type === 'AQUACAD_ENGINE_SYNC' && Array.isArray(data.shapes)) {
        const incoming = data.shapes as Shape[];
        // The parent broadcasts after every viewport edit. Do not reset the
        // transaction history when the incoming document is byte-for-byte the
        // same drawing; doing so would silently disable Undo/Redo after save sync.
        const stableDocumentKey=(items:Shape[])=>JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)));
        const currentDrawing=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
        const incomingDrawing=incoming.filter(shape=>!shape.id.startsWith('water-'));
        const documentChanged=stableDocumentKey(incoming)!==stableDocumentKey(shapesRef.current);
        const drawingChanged=stableDocumentKey(incomingDrawing)!==stableDocumentKey(currentDrawing);
        if (documentChanged) {
          shapesRef.current = incoming;
          documentStoreRef.current = createOcct2DDocumentStore(incoming);
        }
        if (typeof data.currentLayer === 'string' && data.currentLayer.trim()) activeLayerRef.current = data.currentLayer;
        if (Array.isArray(data.layers)) {
          const nextLayers:Record<string,LayerStyle>={};
          for (const item of data.layers as Array<{name?:string;visible?:boolean;locked?:boolean;color?:string;lineType?:string;lineWeightMm?:number;transparency?:number;plot?:boolean;frozen?:boolean}>) {
            const name=String(item.name||'').trim(); if(!name) continue;
            const base=defaultLayerStyle();
            const lineTypes=['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'];
            const lineType=lineTypes.includes(String(item.lineType||'').toUpperCase())?String(item.lineType).toUpperCase() as LayerStyle['lineType']:'CONTINUOUS';
            nextLayers[name]={visible:item.visible!==false,locked:Boolean(item.locked),color:/^#[0-9a-f]{6}$/i.test(String(item.color||''))?String(item.color):base.color,lineType,lineWeightMm:Number.isFinite(item.lineWeightMm)?Math.max(0,Math.min(2.11,Number(item.lineWeightMm))):base.lineWeightMm,transparency:Number.isFinite(item.transparency)?Math.max(0,Math.min(90,Number(item.transparency))):0,plot:item.plot!==false,frozen:Boolean(item.frozen)};
          }
          layersRef.current={...nextLayers,'0':nextLayers['0']??defaultLayerStyle()};
          setLayerVersion(value=>value+1);
        }
        if (Array.isArray(data.selectedIds)) {
          selectedIdsRef.current = new Set(data.selectedIds.filter((id: unknown): id is string => typeof id === 'string'));
          setSelectionVersion(value => value + 1);
        }
        const settings = data.settings || {};
        if (typeof settings.GRID === 'boolean') setGridVisible(settings.GRID);
        if (typeof settings.OSNAP === 'boolean') setObjectSnapEnabled(settings.OSNAP);
        if (typeof settings.SNAP === 'boolean') setGridSnapEnabled(settings.SNAP);
        if (typeof settings.ORTHO === 'boolean') setOrthoEnabled(settings.ORTHO);
        if (typeof settings.POLAR === 'boolean') setPolarEnabled(settings.POLAR);
        // Parent-to-viewport synchronization is often repeated after parent renders.
        // Only publish back when the actual user drawing changed; otherwise this
        // callback creates a new parent array, retriggers AQUACAD_ENGINE_SYNC and
        // can enter a React update-depth loop that blocks command dispatch.
        if (drawingChanged) onShapesChange(incomingDrawing);
      }
      if (data?.type === 'AQUACAD_SETTING') {
        if (data.key === 'GRID') { setGridVisible(Boolean(data.value)); setStatus(data.value ? 'Grid enabled.' : 'Grid hidden.'); }
        if (data.key === 'OSNAP') setObjectSnapEnabled(Boolean(data.value));
        if (data.key === 'SNAP') setGridSnapEnabled(Boolean(data.value));
        if (data.key === 'ORTHO') setOrthoEnabled(Boolean(data.value));
        if (data.key === 'POLAR') setPolarEnabled(Boolean(data.value));
        if (data.key === 'DYNINPUT') setDynamicInputEnabled(Boolean(data.value));
      }
    };
    targetWindow.addEventListener('message', listener);
    // Listener registration must not reset the active command prompt/status.
    return () => { targetWindow.removeEventListener('message', listener); if(host.__AQUACAD_OCCT_EXECUTE__===executeFromHost) delete host.__AQUACAD_OCCT_EXECUTE__; if(host.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete host.__AQUACAD_OCCT_POINTER__; if(parentHost.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete parentHost.__AQUACAD_OCCT_POINTER__; };
  }, [execute, onShapesChange, targetWindow]);

  // Keep the OCCT model/document in sync when the host imports or replaces
  // drawing entities (for example, from DXF), while avoiding duplicate history
  // entries for changes already committed by this viewport.
  useEffect(() => {
    const current = shapesRef.current.filter(shape => !shape.id.startsWith('water-'));
    if (JSON.stringify(current) === JSON.stringify(initialShapes)) return;
    const waterEntities = shapesRef.current.filter(shape => shape.id.startsWith('water-'));
    const next = [...waterEntities, ...initialShapes];
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, initialShapes);
    shapesRef.current = next;
    selectedIdsRef.current = new Set([...selectedIdsRef.current].filter(id => next.some(shape => shape.id === id)));
    setSelectionVersion(value => value + 1);
    render();
  }, [initialShapes]);

  useEffect(() => {
    let cancelled = false;
    let nextRelease: (() => Promise<void>) | null = null;
    const entities = shapesRef.current.filter(shape => layersRef.current[shape.layer]?.visible !== false).map(toOcctEntity).filter((item): item is Occt2DEntity => item !== null);
    if (!entities.length) {
      pathsRef.current = [];
      setGeometryReady(true);
      void geometryReleaseRef.current?.();
      geometryReleaseRef.current = null;
      return;
    }
    setGeometryReady(false);
    void buildOcct2DGeometry(entities).then(async geometry => {
      if (cancelled) { await geometry.release(); return; }
      nextRelease = geometry.release;
      const previous = geometryReleaseRef.current;
      geometryReleaseRef.current = geometry.release;
      pathsRef.current = geometry.edgePaths.map(path => [...path]);
      setGeometryReady(true);
      if (previous) await previous();
      // A geometry rebuild can finish after a user command. Do not overwrite
      // the command's completion/prompt status with this background diagnostic.
    }).catch(error => {
      if (!cancelled) setStatus('OCCT geometry error: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; void nextRelease; };
  }, [initialShapes, layerVersion]);

  const worldToScreen = (point: Occt2DPoint, width: number, height: number) => worldToCanvas(point, width, height, viewRef.current);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#85898D'; ctx.fillRect(0, 0, width, height);
    const topLeft = canvasToWorld({ x: 0, y: 0 }, width, height, viewRef.current);
    const bottomRight = canvasToWorld({ x: width, y: height }, width, height, viewRef.current);
    const lowerX = Math.min(topLeft.x, bottomRight.x), upperX = Math.max(topLeft.x, bottomRight.x);
    const lowerY = Math.min(topLeft.y, bottomRight.y), upperY = Math.max(topLeft.y, bottomRight.y);
    const grid = adaptiveGrid(viewRef.current.scale);
    const drawGrid = (step: number, color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      const startX = Math.floor(lowerX / step) * step, endX = Math.ceil(upperX / step) * step;
      const startY = Math.floor(lowerY / step) * step, endY = Math.ceil(upperY / step) * step;
      for (let x = startX, count = 0; x <= endX && count < 600; x += step, count++) {
        const sx = worldToScreen({ x, y: 0 }, width, height).x; ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
      }
      for (let y = startY, count = 0; y <= endY && count < 600; y += step, count++) {
        const sy = worldToScreen({ x: 0, y }, width, height).y; ctx.moveTo(0, sy); ctx.lineTo(width, sy);
      }
      ctx.stroke();
    };
    if (gridVisible) {
      drawGrid(grid.minor, '#AEB6BC', 0.55);
      drawGrid(grid.major, '#D5D9DC', 1);
    }
    const origin = worldToScreen({ x: 0, y: 0 }, width, height);
    ctx.strokeStyle = '#D65A5A'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(width, origin.y); ctx.stroke();
    ctx.strokeStyle = '#4A9B74'; ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, height); ctx.stroke();
    ctx.strokeStyle = '#152C3A'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    for (const path of pathsRef.current) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(path[0], width, height); ctx.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) { const point = worldToScreen(path[i], width, height); ctx.lineTo(point.x, point.y); }
      ctx.stroke();
    }
    for (const shape of shapesRef.current) {
      const layerStyle=layersRef.current[shape.layer];
      if (layerStyle?.visible === false || layerStyle?.frozen) continue;
      const selected = selectedIdsRef.current.has(shape.id);
      ctx.save();
      ctx.strokeStyle = selected ? '#FFB000' : (layersRef.current[shape.layer]?.color || '#152C3A');
      ctx.lineWidth = selected ? 2.6 : cadLayerStrokeWidth(layerStyle?.lineWeightMm ?? 0.18);
      ctx.globalAlpha = selected ? 1 : cadLayerOpacity(layerStyle?.transparency ?? 0);
      ctx.setLineDash(selected ? [] : cadLayerDashPattern(layerStyle?.lineType ?? 'CONTINUOUS',viewRef.current.scale));
      ctx.beginPath();
      if (shape.type === 'circle' && shape.points[0] && Number.isFinite(shape.radius) && (shape.radius ?? 0) > 0) {
        const center = worldToScreen(shape.points[0], width, height);
        ctx.arc(center.x, center.y, (shape.radius ?? 0) * viewRef.current.scale, 0, Math.PI * 2);
      } else if (shape.type === 'polyline' && shape.ellipse) {
        const center = worldToScreen(shape.ellipse.center, width, height);
        ctx.ellipse(center.x, center.y,
          shape.ellipse.majorRadius * viewRef.current.scale,
          shape.ellipse.minorRadius * viewRef.current.scale,
          -shape.ellipse.rotationRad, 0, Math.PI * 2);
      } else {
        const points = shape.type === 'rect' && shape.points.length >= 2
          ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }, shape.points[0]]
          : shape.points;
        points.forEach((point, index) => {
          const screen = worldToScreen(point, width, height);
          if (index === 0) ctx.moveTo(screen.x, screen.y);
          else ctx.lineTo(screen.x, screen.y);
        });
        if (shape.type === 'polyline' && shape.closed && points.length > 2) ctx.closePath();
      }
      ctx.stroke();
      if(shape.hatch&&(shape.type==='circle'||shape.type==='rect'||(shape.type==='polyline'&&shape.closed))){
        ctx.save();ctx.clip();
        if(shape.hatch.pattern==='SOLID'){ctx.fillStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.28;ctx.fill();}
        else{
          const spacing=Math.max(3,Math.min(200,shape.hatch.scale*12*viewRef.current.scale));
          const diagonal=Math.hypot(width,height),centerX=width/2,centerY=height/2;
          ctx.translate(centerX,centerY);ctx.rotate(-shape.hatch.angle*Math.PI/180);
          ctx.strokeStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.75;ctx.lineWidth=0.8;ctx.setLineDash([]);
          const families=shape.hatch.pattern==='ANSI32'?2:shape.hatch.pattern==='ANSI33'?3:1;
          for(let family=0;family<families;family++){
            const offset=family*spacing/families;
            for(let y=-diagonal;y<=diagonal;y+=spacing){ctx.beginPath();ctx.moveTo(-diagonal,y+offset);ctx.lineTo(diagonal,y+offset);ctx.stroke();}
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // Selected entities expose AutoCAD-style square grips. These are screen-space
    // controls; geometry remains in drawing units and is committed through publish().
    for(const shape of shapesRef.current){
      if(!selectedIdsRef.current.has(shape.id))continue;
      for(const grip of getEntityGrips(shape as CanvasShape)){
        const p=grip.point,screen=worldToScreen(p,width,height);
        ctx.save();ctx.fillStyle=gripDragRef.current?.shapeId===shape.id&&gripDragRef.current.grip.id===grip.id?'#FFB000':'#FFFFFF';
        ctx.strokeStyle='#1769AA';ctx.lineWidth=1.25;ctx.fillRect(screen.x-4,screen.y-4,8,8);ctx.strokeRect(screen.x-4,screen.y-4,8,8);ctx.restore();
      }
    }
    const selection = selectionDragRef.current;
    if (selection) {
      const a = worldToScreen(selection.start, width, height), b = worldToScreen(selection.end, width, height);
      const leftToRight = selection.end.x >= selection.start.x;
      ctx.save(); ctx.fillStyle = leftToRight ? '#4A90E222' : '#20A07022';
      ctx.strokeStyle = leftToRight ? '#4A90E2' : '#20A070'; ctx.lineWidth = 1; ctx.setLineDash([5, 3]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    const snap = snapRef.current;
    if (snap) {
      const p = worldToScreen(snap.point, width, height);
      ctx.save(); ctx.strokeStyle = '#E33E32'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y); ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9); ctx.stroke(); ctx.restore();
    }
    const commandSession = commandSessionRef.current;
    const aquaSession = aquaSessionRef.current;
    const cursor = cursorWorldRef.current;
    if (aquaSession && cursor) {
      const values = aquaSession.values;
      const accepted = Object.values(values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const preview = [...accepted, cursor];
      const first = accepted[0];
      const activePrompt=aquaSession.command.steps[aquaSession.stepIndex];
      const rectangleDistancePrompt=aquaSession.command.id==='rectangle'&&activePrompt?.kind==='distance'&&(aquaSession.stepIndex===1||aquaSession.stepIndex===2);
      if (first && (activePrompt?.kind === 'point' || (activePrompt?.kind === 'distance' && ['circle','rectangle','polygon','ellipse','text','insert','scale'].includes(aquaSession.command.id)) || (activePrompt?.kind === 'text' && ['text','leader'].includes(aquaSession.command.id)))) {
        const a = worldToScreen(first, width, height);
        const rawB = worldToScreen(cursor, width, height);
        const rectangleLength=Number(aquaSession.values.length);
        const b = aquaSession.command.id==='rectangle'&&aquaSession.stepIndex===2&&Number.isFinite(rectangleLength)
          ? worldToScreen({x:first.x+rectangleLength,y:first.y+Math.abs(cursor.y-first.y)},width,height)
          : rawB;
        ctx.save();
        ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
        if (['line','polyline','spline','fence','lasso'].includes(aquaSession.command.id)) {
          preview.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
        } else if (aquaSession.command.id === 'rectangle') {
          ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
        } else if (aquaSession.command.id === 'circle') {
          ctx.arc(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),0,Math.PI*2);
        } else if (aquaSession.command.id === 'ellipse') {
          const axisStart=aquaSession.values.axisStart as {x:number;y:number}|undefined;
          const axisEnd=aquaSession.values.axisEnd as {x:number;y:number}|undefined;
          if(axisStart&&axisEnd){
            const center={x:(axisStart.x+axisEnd.x)/2,y:(axisStart.y+axisEnd.y)/2};
            const major=Math.hypot(axisEnd.x-axisStart.x,axisEnd.y-axisStart.y)/2;
            const minor=Math.hypot(cursor.x-center.x,cursor.y-center.y);
            const cp=worldToScreen(center,width,height);
            ctx.ellipse(cp.x,cp.y,major*viewRef.current.scale,minor*viewRef.current.scale,-Math.atan2(axisEnd.y-axisStart.y,axisEnd.x-axisStart.x),0,Math.PI*2);
          } else {
            ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);
          }
        } else if (aquaSession.command.id === 'polygon') {
          const sides=Number(aquaSession.values.sides);
          const radius=Math.hypot(cursor.x-first.x,cursor.y-first.y);
          if(Number.isInteger(sides)&&sides>=3&&sides<=1000&&radius>0){
            const mode=String(aquaSession.values.mode??'INSCRIBED').toUpperCase();
            const vertexRadius=mode==='CIRCUMSCRIBED'?radius/Math.cos(Math.PI/sides):radius;
            const offset=mode==='CIRCUMSCRIBED'?-Math.PI/sides:0;
            for(let index=0;index<sides;index++){
              const angle=offset+index*2*Math.PI/sides;
              const p=worldToScreen({x:first.x+vertexRadius*Math.cos(angle),y:first.y+vertexRadius*Math.sin(angle)},width,height);
              if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
            }
            ctx.closePath();
          }
        } else if (aquaSession.command.id === 'arc') {
          const start=aquaSession.values.start as {x:number;y:number}|undefined;
          const through=aquaSession.values.through as {x:number;y:number}|undefined;
          if(start&&through){
            const determinant=2*(start.x*(through.y-cursor.y)+through.x*(cursor.y-start.y)+cursor.x*(start.y-through.y));
            if(Math.abs(determinant)>1e-10){
              const aa=start.x*start.x+start.y*start.y,bb=through.x*through.x+through.y*through.y,cc=cursor.x*cursor.x+cursor.y*cursor.y;
              const center={x:(aa*(through.y-cursor.y)+bb*(cursor.y-start.y)+cc*(start.y-through.y))/determinant,y:(aa*(cursor.x-through.x)+bb*(start.x-cursor.x)+cc*(through.x-start.x))/determinant};
              const radius=Math.hypot(start.x-center.x,start.y-center.y);
              const a0=Math.atan2(start.y-center.y,start.x-center.x),am=Math.atan2(through.y-center.y,through.x-center.x),a1=Math.atan2(cursor.y-center.y,cursor.x-center.x);
              const ccw=(from:number,to:number)=>(to-from+Math.PI*2)%(Math.PI*2);
              const total=ccw(a0,a1),throughSweep=ccw(a0,am),direction=throughSweep<=total?1:-1,sweep=direction===1?total:ccw(a1,a0);
              for(let index=0;index<=32;index++){
                const angle=a0+direction*sweep*index/32,p=worldToScreen({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)},width,height);
                if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
              }
            } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
          } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'leader') {
          const arrow=aquaSession.values.arrow as {x:number;y:number}|undefined;
          if(arrow){const p=worldToScreen(arrow,width,height);ctx.moveTo(p.x,p.y);ctx.lineTo(rawB.x,rawB.y);}
          else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'point') {
          ctx.moveTo(a.x-5,a.y);ctx.lineTo(a.x+5,a.y);ctx.moveTo(a.x,a.y-5);ctx.lineTo(a.x,a.y+5);
        } else if (aquaSession.command.id === 'dimlinear' || aquaSession.command.id === 'dimaligned') {
          const firstPoint=aquaSession.values.first as {x:number;y:number}|undefined;
          const secondPoint=aquaSession.values.second as {x:number;y:number}|undefined;
          if(firstPoint&&secondPoint){const p1=worldToScreen(firstPoint,width,height),p2=worldToScreen(secondPoint,width,height);ctx.moveTo(p1.x,p1.y);ctx.lineTo(rawB.x,rawB.y);ctx.moveTo(p2.x,p2.y);ctx.lineTo(rawB.x,rawB.y);}
        }
        ctx.stroke();
        if(aquaSession.command.id==='text'){
          const location=aquaSession.values.location as {x:number;y:number}|undefined;
          const textHeight=Number(aquaSession.values.height);
          if(location&&textHeight>0){const p=worldToScreen(location,width,height);ctx.setLineDash([]);ctx.font=Math.max(10,textHeight*viewRef.current.scale)+'px Arial';ctx.fillStyle='#F5A623';ctx.fillText('Text',p.x,p.y);}
        }
        ctx.restore();
      }

      // Ghost geometry for cursor-driven edit stages. Source entities remain
      // untouched until the confirming click advances and commits the command.
      const editId=aquaSession.command.id;
      const editStep=aquaSession.command.steps[aquaSession.stepIndex];
      const selectedValue=aquaSession.values.selection;
      const selectedIds=Array.isArray(selectedValue)?selectedValue as readonly string[]:[];
      const baseValue=aquaSession.values.base as {x:number;y:number}|undefined;
      const axisValue=aquaSession.values.axisStart as {x:number;y:number}|undefined;
      const pointStage=editStep?.kind==='point';
      const distanceStage=editStep?.kind==='distance';
      const angleStage=editStep?.kind==='angle';
      const selectedShapes=shapesRef.current.filter(shape=>selectedIds.includes(shape.id));
      let ghostShapes:Shape[]=[];
      if(selectedShapes.length&&['move','copy','rotate','scale','stretch','mirror'].includes(editId)){
        if((editId==='move'||editId==='copy'||editId==='stretch')&&pointStage&&baseValue){
          const dx=cursor.x-baseValue.x,dy=cursor.y-baseValue.y;
          if(editId==='stretch'){
            const all=selectedShapes.flatMap(shape=>shape.points);
            if(all.length){
              const bounds={minX:Math.min(...all.map(p=>p.x)),minY:Math.min(...all.map(p=>p.y)),maxX:Math.max(...all.map(p=>p.x)),maxY:Math.max(...all.map(p=>p.y))};
              ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>p.x>=bounds.minX&&p.x<=bounds.maxX&&p.y>=bounds.minY&&p.y<=bounds.maxY?{x:p.x+dx,y:p.y+dy}:p)}));
            }
          } else ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:p.x+dx,y:p.y+dy}))}));
        } else if(editId==='rotate'&&angleStage&&baseValue){
          const angle=Math.atan2(cursor.y-baseValue.y,cursor.x-baseValue.x),cos=Math.cos(angle),sin=Math.sin(angle);
          ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-baseValue.x,y=p.y-baseValue.y;return{x:baseValue.x+x*cos-y*sin,y:baseValue.y+x*sin+y*cos};})}));
        } else if(editId==='scale'&&distanceStage&&baseValue){
          const factor=Math.hypot(cursor.x-baseValue.x,cursor.y-baseValue.y);
          if(factor>1e-9)ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:baseValue.x+(p.x-baseValue.x)*factor,y:baseValue.y+(p.y-baseValue.y)*factor})),...(shape.radius!==undefined?{radius:shape.radius*factor}:{})}));
        } else if(editId==='mirror'&&pointStage&&axisValue){
          const dx=cursor.x-axisValue.x,dy=cursor.y-axisValue.y,len=Math.hypot(dx,dy);
          if(len>1e-9){const ux=dx/len,uy=dy/len;ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-axisValue.x,y=p.y-axisValue.y,dot=x*ux+y*uy;return{x:axisValue.x+2*dot*ux-x,y:axisValue.y+2*dot*uy-y};})}));}
        }
      }
      if(ghostShapes.length){
        ctx.save();ctx.strokeStyle='#F5A623';ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
        for(const shape of ghostShapes){
          ctx.beginPath();
          if(shape.type==='circle'&&shape.points[0]&&(shape.radius??0)>0){
            const center=worldToScreen(shape.points[0],width,height);ctx.arc(center.x,center.y,(shape.radius??0)*viewRef.current.scale,0,Math.PI*2);
          }else if(shape.type==='polyline'&&shape.ellipse){
            const center=worldToScreen(shape.ellipse.center,width,height);
            ctx.ellipse(center.x,center.y,shape.ellipse.majorRadius*viewRef.current.scale,shape.ellipse.minorRadius*viewRef.current.scale,-shape.ellipse.rotationRad,0,Math.PI*2);
          }else{
            const points=shape.type==='rect'&&shape.points.length>=2?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points;
            points.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
            if(shape.type==='polyline'&&shape.closed)ctx.closePath();
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (commandSession && cursor && commandSession.points.length > 0 && commandSession.command !== 'select') {
      const first = commandSession.points[0];
      const a = worldToScreen(first, width, height);
      const b = worldToScreen(cursor, width, height);
      ctx.save();
      ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      if (commandSession.command === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      else if (commandSession.command === 'rectangle') { ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); }
      else if (commandSession.command === 'circle') { ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2); }
      ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = '#1B2832'; ctx.font = '12px Arial'; ctx.fillText(geometryReady ? 'OCCT geometry ready' : 'Building OCCT geometry…', 12, height - 12);
  }, [geometryReady, gridVisible, selectionVersion, layerVersion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [render]);

  useEffect(() => () => { void geometryReleaseRef.current?.(); }, []);

  const screenToWorld = (x: number, y: number): Occt2DPoint => {
    const canvas = canvasRef.current!;
    return canvasToWorld({ x, y }, canvas.clientWidth, canvas.clientHeight, viewRef.current);
  };

  const pointerCanvasPoint = (event: { clientX:number; clientY:number }): Occt2DPoint => {
    const canvas=canvasRef.current!; return clientToCanvas(event.clientX,event.clientY,canvas.getBoundingClientRect());
  };

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button === 1 || event.button === 2 || (event.button === 0 && panModeRef.current)) {
      panRef.current = { x: viewRef.current.ox, y: viewRef.current.oy, dragging: true, lastX: event.clientX, lastY: event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic shell-forwarded pointers do not own a browser pointer capture. */ } return;
    }
    if (event.button !== 0) return;
    if(!aquaSessionRef.current&&!editSessionRef.current&&toolRef.current==='select'){
      const canvasPoint=pointerCanvasPoint(event),scale=viewRef.current.scale;
      let nearest:{shapeId:string;grip:CadGrip;point:Occt2DPoint;distance:number}|null=null;
      for(const shape of shapesRef.current){
        if(!selectedIdsRef.current.has(shape.id))continue;
        if((documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')))continue;
        for(const grip of getEntityGrips(shape as CanvasShape)){
          const screen=worldToCanvas(grip.point,canvasRef.current!.clientWidth,canvasRef.current!.clientHeight,viewRef.current);
          const d=Math.hypot(screen.x-canvasPoint.x,screen.y-canvasPoint.y);
          if(d<=9&&(!nearest||d<nearest.distance))nearest={shapeId:shape.id,grip,point:grip.point,distance:d};
        }
      }
      if(nearest){
        gripDragRef.current={shapeId:nearest.shapeId,grip:nearest.grip,point:nearest.point};
        try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* forwarded pointer */}
        setStatus('Grip: drag the selected geometry handle to edit it.');
        render();return;
      }
    }
    // A command-owned click must not leave a prior selection gesture pending.
    // pointerUp consumes selectionDragRef unconditionally, so stale state here
    // can overwrite MOVE/TRIM command completion with a SELECT result.
    selectionDragRef.current = null;
    canvasRef.current?.focus();
    const canvasPoint = pointerCanvasPoint(event);
    let point = screenToWorld(canvasPoint.x, canvasPoint.y);
    cursorWorldRef.current = point; setCursorReadout(point);
    const drawingSession = aquaSessionRef.current;
    const stepDefinition = drawingSession?.command.steps[drawingSession.stepIndex];
    // Selection stages must use the normal pick/window-selection path. Once
    // the interpreter advances to a point/distance stage, its active command
    // owns the canvas click even when its category is "select" (e.g. MOVE,
    // COPY and TRIM). Routing by category here silently drops those picks.
    if (drawingSession && stepDefinition?.kind !== 'selection') {
      const pointValues = Object.values(drawingSession.values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const previous = pointValues[pointValues.length - 1];
      const distanceOrigin = (() => {
        if (stepDefinition?.kind !== 'distance') return null;
        const values = drawingSession.values;
        if (drawingSession.command.id === 'circle' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'rectangle' && (stepDefinition.key === 'length' || stepDefinition.key === 'width')) return values.corner as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'polygon' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'text' && stepDefinition.key === 'height') return values.location as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'insert' && stepDefinition.key === 'scale') return values.insertion as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'scale' && stepDefinition.key === 'factor') return values.base as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'ellipse' && stepDefinition.key === 'otherAxis') {
          const a = values.axisStart as {x:number;y:number} | undefined;
          const b = values.axisEnd as {x:number;y:number} | undefined;
          return a && b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2} : null;
        }
        return null;
      })();
      const angleOrigin = stepDefinition?.kind === 'angle'
        ? drawingSession.command.id === 'rotate'
          ? drawingSession.values.base as {x:number;y:number} | undefined
          : drawingSession.command.id === 'insert'
            ? drawingSession.values.insertion as {x:number;y:number} | undefined
            : null
        : null;
      if (stepDefinition?.kind === 'point' || (stepDefinition?.kind === 'distance' && distanceOrigin) || (stepDefinition?.kind === 'angle' && angleOrigin)) {
        const tracked = previous ? constrainPoint(previous, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(tracked, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, previous) : null;
        if (nearest) point = nearest.point;
        else {
          if (gridSnapEnabled && stepDefinition.kind === 'point') {
            const step = adaptiveGrid(viewRef.current.scale).minor;
            point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
          }
          if (previous && stepDefinition.kind === 'point') point = constrainPoint(previous, point, orthoEnabled, polarEnabled);
        }
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
        cursorWorldRef.current = point;
        setCursorReadout(point);
        if (stepDefinition.kind === 'distance') {
          const origin = distanceOrigin as { x:number; y:number } | null;
          if (!origin) { setStatus('Specify the reference point before selecting a distance.'); return; }
          // A click supplies the measured distance for anchored prompts; numeric
          // input remains available for exact values and distance-first commands.
          const measured = drawingSession.command.id === 'rectangle' && stepDefinition.key === 'width'
            ? Math.abs(point.y-origin.y)
            : Math.hypot(point.x-origin.x,point.y-origin.y);
          advanceDrawingCommand(String(measured));
        } else if (stepDefinition.kind === 'angle') {
          const origin = angleOrigin as {x:number;y:number};
          const angle = Math.atan2(point.y-origin.y,point.x-origin.x) * 180 / Math.PI;
          advanceDrawingCommand(String(angle));
        } else {
          advanceDrawingCommand(point.x + ',' + point.y);
        }
        render();
        return;
      }
    }
    const edit = editSessionRef.current;
    if (edit) {
      if (edit.command==='RECTANGLE-WIDTH') { setStatus('RECTANGLE: enter the width in the dynamic input field.'); render(); return; }
      if (edit.command === 'TRIM' || edit.command === 'EXTEND') {
        const boundary = shapesRef.current.find(shape=>shape.id===edit.ids[0]);
        const target = shapesRef.current.find(shape=>shape.id===edit.ids[1]);
        if (!boundary || !target) { editSessionRef.current=null; setStatus('Edit selection changed; command cancelled.'); return; }
        try {
          const changed = edit.command==='TRIM' ? trimDraftLine(target,boundary,point) : extendDraftLineToBoundary(target,boundary);
          const next = shapesRef.current.filter(shape=>shape.id!==target.id);
          if (changed) next.push({...changed,points:[...changed.points]} as Shape);
          publish(next); editSessionRef.current=null; setStatus(edit.command+' completed through OCCT drawing edit transaction.');
        } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
        render(); return;
      }
      if (edit.command === 'OFFSET') {
        if (edit.stage===1) {
          const source=shapesRef.current.find(shape=>shape.id===edit.ids[0]);
          if (!source) {editSessionRef.current=null;setStatus('Offset source no longer exists.');return;}
          try { const created=offsetDraftLine(source,edit.distance??0,point,()=> 'occt-'+crypto.randomUUID()); publish([...shapesRef.current,{...created,points:[...created.points]} as Shape]); editSessionRef.current=null;setStatus('OFFSET completed.'); }
          catch(error){setStatus(error instanceof Error?error.message:String(error));}
          render();return;
        }
      } else if (edit.command === 'ARRAY') {
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.'); render(); return;
      } else if (edit.command==='MOVE'||edit.command==='COPY'||edit.command==='MIRROR'||edit.command==='STRETCH') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point,axisStart:point}; setStatus(edit.command+': specify destination point.'); render(); return; }
        try {
          const dx=point.x-(edit.base?.x??0),dy=point.y-(edit.base?.y??0);
          const selectedEntities=shapesRef.current.filter(shape=>edit.ids.includes(shape.id));
          const allPoints=selectedEntities.flatMap(shape=>shape.points);
          const window=allPoints.length?{minX:Math.min(...allPoints.map(p=>p.x)),minY:Math.min(...allPoints.map(p=>p.y)),maxX:Math.max(...allPoints.map(p=>p.x)),maxY:Math.max(...allPoints.map(p=>p.y))}:{minX:0,minY:0,maxX:0,maxY:0};
          const next = edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : edit.command==='COPY'
              ? copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID())
              : edit.command==='STRETCH'
                ? stretchDraftEntities(shapesRef.current,edit.ids,window,dx,dy)
                : mirrorDraftEntities(shapesRef.current,edit.ids,edit.axisStart??edit.base??point,point);
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      } else if (edit.command==='ROTATE'||edit.command==='SCALE') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point}; setStatus(edit.command+': enter '+(edit.command==='ROTATE'?'rotation angle in degrees':'scale factor')+'.'); render(); return; }
        setStatus(edit.command+': enter the numeric value in the dynamic input field.'); render(); return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) { setStatus('OFFSET: enter distance before selecting the side.'); render(); return; }
    }
    if (toolRef.current === 'select') {
      snapRef.current = null;
      selectionDragRef.current = { start: point, end: point };
      render();
      return;
    }
    const activeSession = commandSessionRef.current;
    const startPoint = activeSession?.points[activeSession.points.length - 1];
    const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
    const snapShapes = shapesRef.current as CanvasShape[];
    const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, snapShapes, viewRef.current.scale, 12, startPoint) : null;
    if (nearest) {
      point = nearest.point; snapRef.current = { point, kind: nearest.kind };
    } else {
      snapRef.current = null;
      if (gridSnapEnabled) { const step = adaptiveGrid(viewRef.current.scale).minor; point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step }; }
      if (startPoint) point = constrainPoint(startPoint, point, orthoEnabled, polarEnabled);
    }
    cursorWorldRef.current = point; setCursorReadout(point);
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
    if (result.status === 'prompt') {
      commandSessionRef.current = result.session;
      setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      render();
      return;
    }
    if (result.status !== 'complete') return;
    commandSessionRef.current = result.entity.type === 'line'
      ? { ...beginOcctCommand('line'), step:1, points:[result.entity.points[1]], prompt:'Specify next point or press Enter to finish' }
      : beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const entity = result.entity;
    const nextShape: Shape = entity.type === 'arc'
      ? (() => {
          const center = entity.points[0];
          const startAngle = entity.startAngle ?? 0;
          const endAngle = entity.endAngle ?? startAngle;
          const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
          return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
        })()
      : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
    publish([...shapesRef.current, nextShape]);
    setStatus('Entity committed to the drawing document; OCCT rebuild queued.');
    render();

  };

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if(gripDragRef.current){
      const canvasPoint=pointerCanvasPoint(event),point=screenToWorld(canvasPoint.x,canvasPoint.y);
      gripDragRef.current={...gripDragRef.current,point};
      cursorWorldRef.current=point;setCursorReadout(point);render();return;
    }
    if (panRef.current.dragging) {
      viewRef.current.ox += event.clientX - panRef.current.lastX;
      viewRef.current.oy += event.clientY - panRef.current.lastY;
      panRef.current.lastX = event.clientX; panRef.current.lastY = event.clientY;
    } else {
      const canvasPoint = pointerCanvasPoint(event);
      const point = screenToWorld(canvasPoint.x, canvasPoint.y);
      if (selectionDragRef.current) {
        cursorWorldRef.current = point; setCursorReadout(point);
        selectionDragRef.current = { ...selectionDragRef.current, end: point };
      } else if ((aquaSessionRef.current && aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind !== 'selection') || toolRef.current !== 'select') {
        const aqua = aquaSessionRef.current;
        const accepted = aqua ? Object.values(aqua.values).flatMap(value => Array.isArray(value) ? value : [value])
          .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value) : [];
        const session = commandSessionRef.current;
        const startPoint = aqua ? accepted[accepted.length - 1] : session?.points[session.points.length - 1];
        const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, startPoint) : null;
        const snapStep = adaptiveGrid(viewRef.current.scale).minor;
        const gridPoint = gridSnapEnabled ? { x: Math.round(point.x / snapStep) * snapStep, y: Math.round(point.y / snapStep) * snapStep } : point;
        const trackedPoint = nearest?.point ?? (startPoint ? constrainPoint(startPoint, gridPoint, orthoEnabled, polarEnabled) : gridPoint);
        cursorWorldRef.current = trackedPoint; setCursorReadout(trackedPoint);
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
      } else {
        cursorWorldRef.current = point; setCursorReadout(point);
      }
    }
    render();
  };
  const pointerUp = (event: ReactPointerEvent<HTMLCanvasElement> | ReactMouseEvent<HTMLCanvasElement>) => {
    panRef.current.dragging = false;
    if(gripDragRef.current){
      const drag=gripDragRef.current;gripDragRef.current=null;
      const next=shapesRef.current.map(shape=>shape.id===drag.shapeId?applyEntityGrip(shape as CanvasShape,drag.grip,drag.point) as Shape:shape);
      publish(next);setStatus('Grip edit committed to OCCT drawing geometry.');render();return;
    }
    if (selectionDragRef.current) {
      const canvasPoint = pointerCanvasPoint(event);
      const drag = { ...selectionDragRef.current, end: screenToWorld(canvasPoint.x, canvasPoint.y) };
      const dx = Math.abs(canvasPoint.x - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).x);
      const dy = Math.abs(canvasPoint.y - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).y);
      const clickSelection = dx + dy < 6;
      const visibleShapes = (shapesRef.current as CanvasShape[]).filter(shape => layersRef.current[(shape as Shape).layer]?.visible !== false);
      const canvasWidth=canvasRef.current!.clientWidth, canvasHeight=canvasRef.current!.clientHeight;
      const screenPick=(screenPoint:Occt2DPoint)=>selectAtCanvasPoint(visibleShapes,screenPoint,canvasWidth,canvasHeight,viewRef.current,16);
      if (clickSelection) {
        // Single-click selection follows CAD pick semantics: choose only the
        // nearest entity inside the pick aperture. Shift-click adds/removes one
        // entity without replacing the existing selection.
        const picked=screenPick(canvasPoint);
        const nearest=picked[0] ?? selectAtPoint(visibleShapes, drag.end, viewRef.current.scale, 16)[0];
        if (event.shiftKey) {
          const next=new Set(selectedIdsRef.current);
          if (nearest) { if(next.has(nearest)) next.delete(nearest); else next.add(nearest); }
          selectedIdsRef.current=next;
        } else {
          selectedIdsRef.current=new Set(nearest?[nearest]:[]);
        }
      } else {
        const windowSelection = selectByCanvasWindow(visibleShapes, worldToScreen(drag.start,canvasWidth,canvasHeight), canvasPoint, canvasWidth, canvasHeight, viewRef.current);
        // A drag is a window/crossing selection, never a fuzzy point pick.
        // Falling back to the drag centre caused near-miss empty windows to
        // select geometry outside the window, which violates CAD pick semantics.
        selectedIdsRef.current = new Set(windowSelection);
      }
      selectionDragRef.current = null; setSelectionVersion(value => value + 1);
      targetWindow.parent.postMessage({ type: 'AQUACAD_SELECTION_SYNC', selectedIds: [...selectedIdsRef.current] }, window.location.origin);
      setStatus(selectedIdsRef.current.size + ' object(s) selected.');
    }
    render();
  };
  const pointerCancel = () => {
    panRef.current.dragging = false;
    gripDragRef.current=null;
    selectionDragRef.current = null;
    render();
  };
  const wheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = canvasRef.current!;
    const canvasPoint = pointerCanvasPoint(event);
    viewRef.current = zoomAt(viewRef.current, canvasPoint, canvas.clientWidth, canvas.clientHeight, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    render();
  };
  const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if(event.key==='F8'||event.key==='F10'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='F8'){
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else {
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
      render();return;
    }
    if (event.key === 'Enter' && aquaSessionRef.current && (toolRef.current !== 'select' || aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind === 'selection')) {
      event.preventDefault();
      advanceDrawingCommand('ENTER');
      setDynamicEntry('');
      render();
      return;
    }
    if (event.key === 'Escape' && panModeRef.current) {
      event.preventDefault();panModeRef.current=false;panRef.current.dragging=false;setStatus('PAN ended.');render();return;
    }
    if (event.key === 'Escape' && aquaSessionRef.current) {
      event.preventDefault();
      aquaSessionRef.current = null;
      setDynamicEntry('');
      setStatus('Drawing command cancelled.');
      render();
      return;
    }
    if (event.key === 'Enter' && commandSessionRef.current?.command === 'polyline') {
      event.preventDefault();
      try {
        const result=finishOcctPolylineCommand(commandSessionRef.current,()=> 'occt-'+crypto.randomUUID(),activeLayerRef.current,false);
        if(result.status==='complete'){const entity=result.entity;publish([...shapesRef.current,{id:entity.id,type:'polyline',points:[...entity.points],layer:entity.layer,closed:false}]);setStatus('Polyline committed to OCCT drawing document.');}
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      commandSessionRef.current=null;toolRef.current='select';setTool('select');setDynamicEntry('');render();return;
    }
    if (event.key === 'Enter' && commandSessionRef.current) { event.preventDefault(); commandSessionRef.current = null; editSessionRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command ended.'); render(); }
    if (event.key === 'Escape') { commandSessionRef.current = null; editSessionRef.current = null; selectionDragRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command cancelled.'); render(); }
  };

  // The OCCT viewport is portalled into the V3 shell's same-origin iframe.
  // Attach native listeners to that iframe document's canvas so input is not
  // dependent on React's parent-document event delegation.
  const nativeCanvasHandlersRef = useRef({ pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown });
  nativeCanvasHandlersRef.current = { pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown };
  useEffect(() => {
    const canvas=canvasRef.current;
    if(!canvas) return;
    // Pointer Events already generate compatibility mouse events. Register
    // exactly one input family so a slow OCCT commit can never turn the same
    // physical click into a second command/selection click.
    const supportsPointerEvents='PointerEvent' in targetWindow;
    const onPointerDown=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerMove=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onPointerUp=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerCancel=()=>nativeCanvasHandlersRef.current.pointerCancel();
    const onMouseDown=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onMouseMove=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onMouseUp=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onWheel=(event:WheelEvent)=>nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    const onKeyDown=(event:KeyboardEvent)=>nativeCanvasHandlersRef.current.keyDown(event as unknown as React.KeyboardEvent<HTMLCanvasElement>);
    const onContextMenu=(event:MouseEvent)=>event.preventDefault();
    if(supportsPointerEvents){
      canvas.addEventListener('pointerdown',onPointerDown);
      canvas.addEventListener('pointermove',onPointerMove);
      canvas.addEventListener('pointerup',onPointerUp);
      canvas.addEventListener('pointercancel',onPointerCancel);
    }else{
      canvas.addEventListener('mousedown',onMouseDown);
      canvas.addEventListener('mousemove',onMouseMove);
      canvas.addEventListener('mouseup',onMouseUp);
    }
    canvas.addEventListener('wheel',onWheel,{passive:false});
    canvas.addEventListener('keydown',onKeyDown);
    canvas.addEventListener('contextmenu',onContextMenu);
    return ()=>{
      if(supportsPointerEvents){
        canvas.removeEventListener('pointerdown',onPointerDown);
        canvas.removeEventListener('pointermove',onPointerMove);
        canvas.removeEventListener('pointerup',onPointerUp);
        canvas.removeEventListener('pointercancel',onPointerCancel);
      }else{
        canvas.removeEventListener('mousedown',onMouseDown);
        canvas.removeEventListener('mousemove',onMouseMove);
        canvas.removeEventListener('mouseup',onMouseUp);
      }
      canvas.removeEventListener('wheel',onWheel);
      canvas.removeEventListener('keydown',onKeyDown);
      canvas.removeEventListener('contextmenu',onContextMenu);
    };
  }, []);

  const submitDynamicEntry = (submittedValue?:string) => {
    const raw = (submittedValue ?? dynamicEntry).trim();
    if (aquaSessionRef.current) {
      if (raw) advanceDrawingCommand(raw);
      setDynamicEntry('');
      render();
      return;
    }
    const edit = editSessionRef.current;
    if (edit) {
      const rawParts = raw.split(',').map(value => value.trim());
      const values = rawParts.map(value=>Number(value));
      if (edit.command==='RECTANGLE-WIDTH') {
        const width=Number(raw), length=edit.distance??0, base=edit.base;
        if(!base||!Number.isFinite(width)||width<=0){setStatus('Rectangle width must be greater than zero.');return;}
        const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'rect',points:[base,{x:base.x+length,y:base.y+width}],layer:activeLayerRef.current,closed:true};
        publish([...shapesRef.current,entity]);editSessionRef.current=null;commandSessionRef.current=beginOcctCommand('rectangle');setDynamicEntry('');setStatus('Rectangle created from length and width.');render();return;
      }
      if (edit.command === 'POLARARRAY') {
        const center = values.length === 4 ? { x: values[0], y: values[1] } : null;
        const count = Number(values[2]), angle = Number(values[3]);
        if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
          setStatus('POLAR ARRAY format: centre-x,centre-y,item-count,total-angle.');
          return;
        }
        try {
          const next = polarArrayDraftEntities(shapesRef.current, edit.ids, center, count, angle, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Polar array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'PATHARRAY') {
        const pathId = rawParts[0] || '';
        const count = Number(rawParts[1]);
        const align = /^(ALIGN|YES|TRUE)$/i.test(rawParts[2] || '');
        try {
          const next = pathArrayDraftEntities(shapesRef.current, edit.ids, pathId, count, align, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Path array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'FILLET' || edit.command === 'CHAMFER') {
        const cornerIndex = Number(values[0]);
        const distance = Number(values[1]);
        const source = shapesRef.current.find(shape => shape.id === edit.ids[0]);
        if (!source || source.type !== 'polyline' || !Number.isInteger(cornerIndex) || cornerIndex < 1 || !Number.isFinite(distance) || distance <= 0) {
          setStatus(edit.command + ': enter a valid internal corner index and positive distance, e.g. 2,0.25.');
          return;
        }
        try {
          const editable = { ...source, points: [...source.points], ...(source.bulges ? { bulges: [...source.bulges] } : {}) };
          const changed = edit.command === 'FILLET'
            ? filletPolylineCorner(editable, cornerIndex - 1, distance)
            : chamferPolylineCorner(editable, cornerIndex - 1, distance);
          publish(shapesRef.current.map(shape => shape.id === source.id ? { ...changed, points: [...changed.points], ...(changed.bulges ? { bulges: [...changed.bulges] } : {}) } as Shape : shape));
          editSessionRef.current = null;
          setDynamicEntry('');
          setStatus(edit.command + ' completed on polyline corner ' + cornerIndex + '.');
        } catch (error) {
          setStatus(error instanceof Error ? error.message : String(error));
        }
        render();
        return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) {
        const distance=Number(raw);
        if (!Number.isFinite(distance)||distance<=0) {setStatus('OFFSET distance must be greater than zero.');return;}
        editSessionRef.current={...edit,stage:1,distance};setDynamicEntry('');setStatus('OFFSET: click the side where the parallel entity should be created.');return;
      }
      if (edit.command==='ROTATE'||edit.command==='SCALE') {
        const amount=Number(raw);
        if (!Number.isFinite(amount)||(edit.command==='SCALE'&&amount<=0)) {setStatus('Enter a valid '+(edit.command==='ROTATE'?'angle':'positive scale factor')+'.');return;}
        try {
          const next=edit.command==='ROTATE'
            ? rotateDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount)
            : scaleDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount);
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus(edit.command+' completed.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='MOVE'||edit.command==='COPY') {
        const point=parseDynamicInput(raw,edit.stage===1?edit.base:undefined);
        if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)){
          setStatus(edit.command+': enter a point as X,Y or @X,Y.');
          return;
        }
        if(edit.stage===0){
          editSessionRef.current={...edit,stage:1,base:point};
          setDynamicEntry('');
          setStatus(edit.command+': Specify destination point.');
          render();
          return;
        }
        try {
          const base=edit.base??{x:0,y:0};
          const dx=point.x-base.x,dy=point.y-base.y;
          const next=edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='ARRAY') {
        if(values.length!==4||values.some(value=>!Number.isFinite(value))) {setStatus('ARRAY format: rows,columns,row-spacing,column-spacing.');return;}
        try {
          const next=rectangularArrayDraftEntities(shapesRef.current,edit.ids,values[0],values[1],values[2],values[3],()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus('Rectangular array created.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
    }
    if (!raw || toolRef.current === 'select') return;
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const previous = session.points[session.points.length - 1];
    if (session.command==='circle' && session.points.length===1) {
      const radius=Number(raw);
      if(!Number.isFinite(radius)||radius<=0){setStatus('Circle radius must be greater than zero.');return;}
      const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'circle',points:[session.points[0]],radius,layer:activeLayerRef.current};
      publish([...shapesRef.current,entity]);commandSessionRef.current=beginOcctCommand('circle');setDynamicEntry('');setStatus('Circle created from centre and numeric radius.');render();return;
    }
    if (session.command==='rectangle' && session.points.length===1) {
      const length=Number(raw);
      if(!Number.isFinite(length)||length<=0){setStatus('Rectangle length must be greater than zero.');return;}
      editSessionRef.current={command:'RECTANGLE-WIDTH',stage:1,ids:[],base:session.points[0],distance:length};
      commandSessionRef.current=null;setDynamicEntry('');setStatus('RECTANGLE: enter the width.');return;
    }
    const point = parseDynamicInput(raw, previous);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      setStatus('Dynamic input: enter X,Y or @distance<angle from the previous point.');
      return;
    }
    try {
      const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
      if (result.status === 'prompt') {
        commandSessionRef.current = result.session;
        setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      } else if (result.status === 'complete') {
        const entity = result.entity;
        const nextShape: Shape = entity.type === 'arc'
          ? (() => {
              const center = entity.points[0], startAngle = entity.startAngle ?? 0, endAngle = entity.endAngle ?? startAngle;
              const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
              return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
            })()
          : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
        publish([...shapesRef.current, nextShape]);
        commandSessionRef.current = beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
        setStatus('Entity committed from dynamic input; OCCT rebuild queued.');
      }
      cursorWorldRef.current = point; setCursorReadout(point); setDynamicEntry(''); render();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const nativeDynamicInputHandlerRef=useRef({
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{},
  });
  nativeDynamicInputHandlerRef.current={
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{
      if(event.key==='Enter'){
        event.preventDefault();event.stopPropagation();
        const raw=input.value.trim(),active=aquaSessionRef.current;
        const repeatPoints=active?.command.id==='line'?active.values.next:active?.command.id==='polyline'?active.values.vertex:null;
        if(!raw&&active&&(active.command.id==='line'||active.command.id==='polyline')){
          if(Array.isArray(repeatPoints)&&repeatPoints.length) advanceDrawingCommand('ENTER');
          else setStatus(active.command.label+': specify at least one segment before finishing.');
        } else if(!raw&&active&&active.command.steps[active.stepIndex]?.kind==='selection'){
          advanceDrawingCommand('ENTER');
        } else if(raw) submitDynamicEntry(raw);
        input.value='';setDynamicEntry('');render();
      } else if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        input.value='';setDynamicEntry('');aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;
        toolRef.current='select';setTool('select');setStatus('Command cancelled.');render();
      }
    },
  };
  useEffect(()=>{
    const doc=targetWindow.document;
    const onInput=(event:Event)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.input(input.value);
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.keyDown(event,input);
    };
    doc.addEventListener('input',onInput,true);doc.addEventListener('keydown',onKeyDown,true);
    return ()=>{doc.removeEventListener('input',onInput,true);doc.removeEventListener('keydown',onKeyDown,true);};
  },[targetWindow]);

  return <div data-aquacad-occt-viewport="true" style={{ position: 'absolute', inset: 0, background: '#85898D', overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-label="Open CASCADE 2D model space" tabIndex={0} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: panRef.current.dragging ? 'grabbing' : 'crosshair', outline: 'none' }} />
    <div style={{ position: 'absolute', left: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{status}</div>
    {dynamicInputEnabled && cursorReadout && <div aria-label="Drawing coordinate readout" style={{ position: 'absolute', left: 12, top: 10, padding: '5px 8px', background: '#f4f6f8e8', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace', pointerEvents: 'none' }}>X {cursorReadout.x.toFixed(3)} m  Y {cursorReadout.y.toFixed(3)} m{commandSessionRef.current?.points.length ? (() => { const start = commandSessionRef.current!.points[commandSessionRef.current!.points.length - 1]; const current = cursorReadout; return '  L ' + Math.hypot(current.x - start.x, current.y - start.y).toFixed(3) + ' m  A ' + (Math.atan2(current.y - start.y, current.x - start.x) * 180 / Math.PI).toFixed(1) + '°'; })() : ''}{snapRef.current ? '  ' + snapRef.current.kind.toUpperCase() : ''}</div>}
    {dynamicInputEnabled && (tool !== 'select' || Boolean(editSessionRef.current) || Boolean(aquaSessionRef.current)) && <input aria-label="Dynamic coordinate or polar input" value={dynamicEntry} placeholder={editSessionRef.current ? (editSessionRef.current.command==="ARRAY" ? "rows,cols,row-gap,col-gap" : "Distance / angle / factor") : "X,Y or @distance<angle"} style={{ position: 'absolute', left: 12, top: 42, width: 210, padding: '5px 7px', background: '#f4f6f8ee', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace' }} />}
    <div style={{ position: 'absolute', right: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{tool.toUpperCase()} · {shapesRef.current.length} entities · {selectedIdsRef.current.size} selected · {objectSnapEnabled ? 'OSNAP' : 'OSNAP off'} · {orthoEnabled ? 'ORTHO ON' : 'ORTHO OFF'} · {polarEnabled ? 'POLAR ON' : 'POLAR OFF'} · {!kernelReady ? 'OCCT initializing' : geometryReady ? 'OCCT ready' : 'OCCT ready · geometry rebuilding'}</div>
  </div>;
}
).exec(raw.trim());
  if(polar)return '@'+(Number(polar[1])*factor)+'<'+polar[2];
 }
 return raw;
}

function toCadPlotEntities(shapes:readonly Shape[]):CadPlotEntity[]{
 return shapes.filter(shape=>!shape.id.startsWith('water-')).map(shape=>{
  if(shape.annotation)return{id:shape.id,type:'text' as const,points:[shape.points[0]],text:shape.annotation.text,height:shape.annotation.height,rotationDeg:(shape.annotation.rotation??0)*180/Math.PI,layer:shape.layer};
  if(shape.type==='circle')return{id:shape.id,type:'circle' as const,points:[shape.points[0]],radius:shape.radius??0.01,layer:shape.layer};
  if(shape.type==='rect')return{id:shape.id,type:'rect' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  if(shape.type==='line')return{id:shape.id,type:'line' as const,points:[shape.points[0],shape.points[1]] as const,layer:shape.layer};
  return{id:shape.id,type:'polyline' as const,points:shape.points,closed:shape.closed,layer:shape.layer};
 });
}

function xrefAnnotationShapes(annotation:DraftAnnotation):Shape[]{
 const textShape=(id:string,at:Occt2DPoint,text:string,height:number,rotation=0):Shape=>({id,type:'line',points:[at,{x:at.x+0.0001,y:at.y}],layer:annotation.layer,annotation:{kind:'text',text,height,rotation}});
 const line=(id:string,a:Occt2DPoint,b:Occt2DPoint):Shape=>({id,type:'line',points:[a,b],layer:annotation.layer});
 if(annotation.kind==='text')return [textShape(annotation.id,annotation.at,annotation.text,annotation.heightMm*0.1,annotation.rotationDeg*Math.PI/180)];
 if(annotation.kind==='leader')return [{id:annotation.id,type:'polyline',points:annotation.points.map(point=>({...point})),layer:annotation.layer,annotation:{kind:'leader',text:annotation.text,height:annotation.textHeightMm*0.1}}];
 if(annotation.kind==='linear'||annotation.kind==='aligned'){
  const dx=annotation.b.x-annotation.a.x,dy=annotation.b.y-annotation.a.y,length=Math.hypot(dx,dy);
  if(length<=1e-12)return [];
  const nx=-dy/length,ny=dx/length,offset=annotation.offsetM,a={x:annotation.a.x+nx*offset,y:annotation.a.y+ny*offset},b={x:annotation.b.x+nx*offset,y:annotation.b.y+ny*offset},mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const label=annotation.textOverride??length.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':ext-a',annotation.a,a),line(annotation.id+':ext-b',annotation.b,b),line(annotation.id+':dim',a,b),textShape(annotation.id+':label',mid,label,0.16,Math.atan2(dy,dx))];
 }
 if(annotation.kind==='radial'){
  const end={x:annotation.center.x+annotation.radiusM*Math.cos(annotation.leaderAngleRad),y:annotation.center.y+annotation.radiusM*Math.sin(annotation.leaderAngleRad)},label=annotation.dimensionType==='diameter'?'Ø'+(annotation.radiusM*2).toFixed(annotation.precision)+' m':'R'+annotation.radiusM.toFixed(annotation.precision)+' m';
  return [line(annotation.id+':radius',annotation.center,end),textShape(annotation.id+':label',end,label,0.16,annotation.leaderAngleRad)];
 }
 const angleA=Math.atan2(annotation.rayA.y-annotation.vertex.y,annotation.rayA.x-annotation.vertex.x),angleB=Math.atan2(annotation.rayB.y-annotation.vertex.y,annotation.rayB.x-annotation.vertex.x);
 let sweep=angleB-angleA;while(sweep<=-Math.PI)sweep+=Math.PI*2;while(sweep>Math.PI)sweep-=Math.PI*2;
 const radius=Math.max(Math.abs(annotation.offsetM),0.1),arc=Array.from({length:17},(_,index)=>{const angle=angleA+sweep*index/16;return{x:annotation.vertex.x+radius*Math.cos(angle),y:annotation.vertex.y+radius*Math.sin(angle)};});
 const degrees=Math.abs(sweep)*180/Math.PI,midAngle=angleA+sweep/2,at={x:annotation.vertex.x+(radius+0.12)*Math.cos(midAngle),y:annotation.vertex.y+(radius+0.12)*Math.sin(midAngle)};
 return [line(annotation.id+':ray-a',annotation.vertex,annotation.rayA),line(annotation.id+':ray-b',annotation.vertex,annotation.rayB),{id:annotation.id+':arc',type:'polyline',points:arc,layer:annotation.layer},textShape(annotation.id+':label',at,degrees.toFixed(annotation.precision)+'°',0.16,midAngle)];
}

function transformXrefShape(shape:Shape,xref:CadXref):Shape{
 const angle=xref.rotationDeg*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const transform=(p:Occt2DPoint):Occt2DPoint=>{const x=p.x*xref.scale.x,y=p.y*xref.scale.y;return{x:xref.insertion.x+x*cos-y*sin,y:xref.insertion.y+x*sin+y*cos};};
 return {...shape,id:xref.id+':'+shape.id,points:shape.points.map(transform),
  ...(shape.radius!==undefined?{radius:shape.radius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y))}:{}),
  ...(shape.ellipse?{ellipse:{...shape.ellipse,center:transform(shape.ellipse.center),majorRadius:shape.ellipse.majorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),minorRadius:shape.ellipse.minorRadius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y)),rotationRad:shape.ellipse.rotationRad+angle}}:{}),
  ...(shape.annotation?.rotation!==undefined?{annotation:{...shape.annotation,rotation:shape.annotation.rotation+angle}}:{})};
}

function toOcctEntity(shape: Shape): Occt2DEntity | null {
  if (shape.type === 'circle' && shape.points[0] && shape.radius && shape.radius > 0) {
    return { id: shape.id, type: 'circle', center: shape.points[0], radius: shape.radius };
  }
  if (shape.type === 'line' && shape.points.length >= 2) {
    return { id: shape.id, type: 'line', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'rect' && shape.points.length >= 2) {
    return { id: shape.id, type: 'rect', points: [shape.points[0], shape.points[1]] };
  }
  if(shape.type==='polyline'&&shape.ellipse){return {id:shape.id,type:'ellipse',center:shape.ellipse.center,majorRadius:shape.ellipse.majorRadius,minorRadius:shape.ellipse.minorRadius,rotationRad:shape.ellipse.rotationRad};}
  if (shape.type === 'polyline' && shape.points.length >= 2) {
    return { id: shape.id, type: 'polyline', points: shape.points, closed: shape.closed, bulges: shape.bulges };
  }
  return null;
}

export default function Occt2DDraftingViewport({ targetWindow, initialShapes, initialDocumentStore, onShapesChange, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shapesRef = useRef<Shape[]>(initialShapes);
  const pathsRef = useRef<Occt2DPoint[][]>([]);
  const geometryReleaseRef = useRef<(() => Promise<void>) | null>(null);
  const documentStoreRef = useRef(restoreOcct2DDocumentStore(initialDocumentStore, initialShapes));
  const toolRef = useRef<Tool>('select');
  const commandSessionRef = useRef<OcctCommandSession | null>(null);
  const aquaSessionRef = useRef<AquaCadCommandSession | null>(null);
  const editSessionRef = useRef<{ command:string; stage:number; ids:string[]; base?:Occt2DPoint; axisStart?:Occt2DPoint; distance?:number } | null>(null);
  const panRef = useRef({ x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 });
  const panModeRef = useRef(false);
  const viewRef = useRef({ scale: 48, ox: 0, oy: 0 });
  const cursorWorldRef = useRef<Occt2DPoint | null>(null);
  const snapRef = useRef<{ point: Occt2DPoint; kind: string } | null>(null);
  const selectionDragRef = useRef<{ start: Occt2DPoint; end: Occt2DPoint } | null>(null);
  const gripDragRef = useRef<{shapeId:string;grip:CadGrip;point:Occt2DPoint}|null>(null);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const activeLayerRef = useRef('0');
  const layersRef = useRef<Record<string,LayerStyle>>({'0':defaultLayerStyle()});
  const blocksRef = useRef<Record<string,Shape[]>>(Object.fromEntries(Object.entries(documentStoreRef.current.blocks??{}).map(([name,entities])=>[name,entities.map(entity=>({...entity,points:[...entity.points]})) as Shape[]])));
  const [status, setStatus] = useState('Open CASCADE 2D drafting ready.');
  const [tool, setTool] = useState<Tool>('select');
  const [geometryReady, setGeometryReady] = useState(false);
  const [kernelReady, setKernelReady] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [polarEnabled, setPolarEnabled] = useState(false);
  const [dynamicInputEnabled, setDynamicInputEnabled] = useState(true);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [layerVersion, setLayerVersion] = useState(0);
  const [cursorReadout, setCursorReadout] = useState<Occt2DPoint | null>(null);
  const [dynamicEntry, setDynamicEntry] = useState('');

  const commandPrompt = (command: string, step: number, fallback: string) => {
    const definition = resolveAquaCadCommand(command);
    if (!definition) return fallback;
    if (definition.id === 'rectangle' && step === 1) return 'Specify opposite corner or enter length';
    return definition.steps[step]?.prompt ?? fallback;
  };

  const publish = useCallback((next: Shape[]) => {
    let constrained=next;
    try { constrained=applyDocumentConstraints(next,documentStoreRef.current.services?.constraints??[]); }
    catch(error){setStatus('Geometry change rejected by parametric constraints: '+(error instanceof Error?error.message:String(error)));return;}
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, constrained);
    shapesRef.current = constrained;
    onShapesChange(constrained.filter(shape => !shape.id.startsWith('water-')));
    // The canvas renderer is driven by selectionVersion. Publishing geometry
    // must invalidate that render immediately or new circles/lines can remain
    // in the document model without being painted until an unrelated UI event.
    setSelectionVersion(version => version + 1);
  }, [onShapesChange]);

  const advanceDrawingCommand = useCallback((raw: string) => {
    const session = aquaSessionRef.current;
    if (!session) return false;
    if ((session.command.category==='draw'||session.command.category==='annotate') && layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing or annotating.');
      return true;
    }
    const activeStep=session.command.steps[session.stepIndex];
    let commandInput=raw;
    if(activeStep?.kind==='selection'&&(!raw.trim()||/^(ENTER|DONE|FINISH)$/i.test(raw.trim()))){
      const ids=[...selectedIdsRef.current].filter(id=>!id.startsWith('water-'));
      if(!ids.length&&!activeStep.optional){setStatus(session.command.label+': select at least one drawing object, then press Enter.');return true;}
      commandInput=ids.join(',');
    }
    const result = advanceAquaCadCommand(session, commandInput);
    if (result.status === 'prompt') {
      // TRIM's two selection phases are handled by the command interpreter;
      // once its pick-point prompt is reached, hand the final canvas pick to
      // the OCCT edit transaction. This avoids the select-tool pointer path
      // swallowing the trim pick after a selection-stage Enter.
      if (result.session.command.id === 'trim' && result.session.command.steps[result.session.stepIndex]?.key === 'pick') {
        const cutters = result.session.values.cutters;
        const targets = result.session.values.targets;
        const boundaryIds = Array.isArray(cutters) ? cutters as readonly string[] : [];
        // TRIM's second selection stage may still contain the first-stage
        // cutting edges because CAD selection is additive. Exclude cutters
        // from targets before handing the pair to the geometry transaction;
        // otherwise the command trims a boundary against itself and silently
        // leaves the actual target unchanged.
        const targetIdsRaw = Array.isArray(targets) ? targets as readonly string[] : [];
        const targetIds = targetIdsRaw.filter(id=>!boundaryIds.includes(id));
        if (!boundaryIds.length || !targetIds.length) {
          aquaSessionRef.current = result.session;
          setStatus('TRIM requires at least one cutting edge and a different target object.');
          return true;
        }
        aquaSessionRef.current = null;
        selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
        editSessionRef.current = { command:'TRIM', stage:0, ids:[boundaryIds[0],targetIds[0]] };
        setStatus(result.session.prompt + '.');
        return true;
      }
      aquaSessionRef.current = result.session;
      // LINE is continuous in CAD: each accepted endpoint commits the preceding
      // segment immediately while keeping the command active for another segment.
      if (result.session.command.id === 'line') {
        const start = result.session.values.start as { x:number; y:number } | undefined;
        const endpoints = result.session.values.next as readonly { x:number; y:number }[] | undefined;
        if (start && endpoints?.length) {
          const previous = endpoints.length > 1 ? endpoints[endpoints.length - 2] : start;
          const end = endpoints[endpoints.length - 1];
          if (Math.hypot(end.x-previous.x,end.y-previous.y)>1e-12) {
            publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'line',points:[previous,end],layer:activeLayerRef.current}]);
          }
        }
      }
      setStatus(result.session.prompt + '.');
      return true;
    }
    aquaSessionRef.current = null;
    if (result.status === 'cancelled') {
      setStatus('Drawing command cancelled.');
      return true;
    }
    if (result.status === 'error') {
      aquaSessionRef.current = session;
      setStatus(result.message);
      return true;
    }
    if(result.commandId==='matchprop'){
      const sourceIds=Array.isArray(result.values.source)?result.values.source as readonly string[]:[];
      const targetIds=Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
      try{
        if(sourceIds.length!==1)throw new Error('MATCHPROP requires exactly one source object.');
        const locked=shapesRef.current.filter(shape=>targetIds.includes(shape.id)&&(layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
        if(locked.length)throw new Error('MATCHPROP cannot modify locked target objects.');
        publish(matchDraftProperties(shapesRef.current,sourceIds[0],targetIds) as Shape[]);
        setStatus('MATCHPROP copied source properties to '+targetIds.filter(id=>id!==sourceIds[0]).length+' target object(s).');
      }catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if(result.commandId==='fence'||result.commandId==='lasso'){
      const rawPoints=Array.isArray(result.values.points)?result.values.points:[];
      const points=rawPoints.filter((value):value is {x:number;y:number}=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&'x'in value&&'y'in value&&Number.isFinite((value as {x:number;y:number}).x)&&Number.isFinite((value as {x:number;y:number}).y));
      if(points.length<(result.commandId==='fence'?2:3)){setStatus(result.commandId.toUpperCase()+': specify at least '+(result.commandId==='fence'?2:3)+' points.');return true;}
      const ids=result.commandId==='fence'?selectByFence(shapesRef.current as CanvasShape[],points):selectByLasso(shapesRef.current as CanvasShape[],points);
      ids.forEach(id=>selectedIdsRef.current.add(id));
      setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[...selectedIdsRef.current]},window.location.origin);
      setStatus((result.commandId==='fence'?'FENCE':'LASSO')+' selected '+ids.length+' object(s).');
      return true;
    }
    if (['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','matchprop','reverse','erase','join','explode'].includes(result.commandId)) {
      try {
        const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:Array.isArray(result.values.entity)?result.values.entity as readonly string[]:Array.isArray(result.values.targets)?result.values.targets as readonly string[]:[];
        if(!ids.length) throw new Error(result.commandId.toUpperCase()+': no drawing entities were selected.');
        const selectedShapes=shapesRef.current.filter(shape=>ids.includes(shape.id));
        const cutterIds=[...(Array.isArray(result.values.cutters)?result.values.cutters as readonly string[]:[]),...(Array.isArray(result.values.boundaries)?result.values.boundaries as readonly string[]:[]),...(Array.isArray(result.values.path)?result.values.path as readonly string[]:[])];
        const locked=[...selectedShapes,...shapesRef.current.filter(shape=>cutterIds.includes(shape.id))].filter(shape=>layersRef.current[shape.layer]?.locked||(documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')));
        if(locked.length) throw new Error('Cannot modify locked layer(s): '+[...new Set(locked.map(shape=>shape.layer))].join(', '));
        const asPoint=(key:string):Occt2DPoint=>{const value=result.values[key];if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value))throw new Error('Missing '+key+' point.');return {x:value.x,y:value.y};};
        let next:DraftEntity[];
        if(result.commandId==='erase') next=eraseDraftEntities(shapesRef.current,ids);
        else if(result.commandId==='reverse')next=reverseDraftEntities(shapesRef.current,ids);
        
        else if(result.commandId==='divide'||result.commandId==='measurepath'){
          if(ids.length!==1)throw new Error(result.commandId.toUpperCase()+' requires exactly one line or polyline.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('Selected path could not be found.');
          const markers=result.commandId==='divide'?divideDraftPath(source,Number(result.values.segments),()=> 'occt-'+crypto.randomUUID()):measureDraftPath(source,Number(result.values.distance),()=> 'occt-'+crypto.randomUUID());
          next=[...shapesRef.current,...markers];
        }
        else if(result.commandId==='lengthen'){
          if(ids.length!==1)throw new Error('LENGTHEN requires exactly one straight line.');
          const source=shapesRef.current.find(shape=>shape.id===ids[0]);
          if(!source)throw new Error('LENGTHEN could not find the selected line.');
          const changed=lengthenDraftLine(source,Number(result.values.distance));
          next=shapesRef.current.map(shape=>shape.id===source.id?changed as Shape:shape);
        } else if(result.commandId==='break'){
          if(ids.length!==1)throw new Error('BREAK requires exactly one straight line.');
          next=breakDraftLine(shapesRef.current,ids[0],asPoint('first'),asPoint('second'),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='align'){
          next=alignDraftEntities(shapesRef.current,ids,asPoint('sourceA'),asPoint('sourceB'),asPoint('targetA'),asPoint('targetB'),String(result.values.scale).toUpperCase()!=='NO');
        }
        else if(result.commandId==='trim'||result.commandId==='extend'){
          const boundaries=cutterIds;
          if(!boundaries.length||!ids.length) throw new Error(result.commandId.toUpperCase()+': select at least one boundary and one target.');
          const pick=result.commandId==='trim'?asPoint('pick'):undefined;
          let working=[...shapesRef.current];
          for(const targetId of ids){
            let target:DraftEntity|undefined=working.find(shape=>shape.id===targetId);
            if(!target) continue;
            for(const boundaryId of boundaries){
              const boundary=working.find(shape=>shape.id===boundaryId);
              if(!boundary) throw new Error('Cutting boundary no longer exists: '+boundaryId);
              const currentTarget: DraftEntity = target as DraftEntity;
              const changed:DraftEntity|null=result.commandId==='trim'
                ? trimDraftLine(currentTarget,boundary,pick!)
                : extendDraftLineToBoundary(currentTarget,boundary);
              working=working.filter(shape=>shape.id!==targetId);
              if(changed) working.push({...changed,points:[...changed.points]} as Shape);
              target=changed??undefined;
              if(!target) break;
            }
          }
          next=working;
        }
        else if(result.commandId==='fillet'||result.commandId==='chamfer'){
          if(ids.length!==1) throw new Error(result.commandId.toUpperCase()+': select exactly one polyline.');
          const entity=shapesRef.current.find(shape=>shape.id===ids[0]);
          const cornerIndex=Number(result.values.cornerIndex);
          const distance=Number(result.commandId==='fillet'?result.values.radius:result.values.distance);
          if(!entity||entity.type!=='polyline') throw new Error(result.commandId.toUpperCase()+': selected entity must be a polyline.');
          if(!Number.isInteger(cornerIndex)||cornerIndex<1||!Number.isFinite(distance)||distance<=0) throw new Error(result.commandId.toUpperCase()+': enter a valid one-based internal corner index and positive distance.');
          // The command prompt presents human-facing corner numbers starting at 1;
          // the geometry operation indexes the internal vertex array from 0.
          const changed=result.commandId==='fillet'
            ? filletPolylineCorner(entity,cornerIndex-1,distance)
            : chamferPolylineCorner(entity,cornerIndex-1,distance);
          next=shapesRef.current.map(shape=>shape.id===entity.id?{...changed,points:[...changed.points]} as Shape:shape);
        }
        else if(result.commandId==='join') next=joinDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='explode') next=explodeDraftEntities(shapesRef.current,ids,()=> 'occt-'+crypto.randomUUID());
        else if(result.commandId==='move'||result.commandId==='copy'){
          const base=asPoint('base'),target=asPoint('target'),dx=target.x-base.x,dy=target.y-base.y;
          next=result.commandId==='move'?moveDraftEntities(shapesRef.current,ids,dx,dy):copyDraftEntities(shapesRef.current,ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='rotate') next=rotateDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.angle));
        else if(result.commandId==='scale') next=scaleDraftEntities(shapesRef.current,ids,asPoint('base'),Number(result.values.factor));
        else if(result.commandId==='mirror'){
          const mirrored=mirrorDraftEntities(shapesRef.current,ids,asPoint('axisStart'),asPoint('axisEnd'));
          if(String(result.values.erase).toUpperCase()==='YES') next=mirrored;
          else {
            const copies=mirrored.filter(entity=>ids.includes(entity.id)).map(entity=>({...entity,id:'occt-'+crypto.randomUUID()}));
            next=[...shapesRef.current,...copies];
          }
        } else if(result.commandId==='stretch'){
          const base=asPoint('base'),target=asPoint('target'),points=selectedShapes.flatMap(shape=>shape.points);
          const window={minX:Math.min(...points.map(point=>point.x)),minY:Math.min(...points.map(point=>point.y)),maxX:Math.max(...points.map(point=>point.x)),maxY:Math.max(...points.map(point=>point.y))};
          next=stretchDraftEntities(shapesRef.current,ids,window,target.x-base.x,target.y-base.y);
        } else if(result.commandId==='offset') {
          const sourceId=Array.isArray(result.values.entity)?String(result.values.entity[0]??''):String(result.values.entity??'');
          const source=shapesRef.current.find(shape=>shape.id===sourceId);
          if(!source) throw new Error('OFFSET: select one valid source entity.');
          next=[...shapesRef.current,offsetDraftLine(source,Number(result.values.distance),asPoint('side'),()=> 'occt-'+crypto.randomUUID())];
        } else if(result.commandId==='polararray') {
          next=polarArrayDraftEntities(shapesRef.current,ids,asPoint('center'),Number(result.values.count),Number(result.values.angle),()=> 'occt-'+crypto.randomUUID());
        } else if(result.commandId==='patharray') {
          next=pathArrayDraftEntities(shapesRef.current,ids,Array.isArray(result.values.path)?String(result.values.path[0]??''):String(result.values.path??''),Number(result.values.count),String(result.values.align).toUpperCase()==='YES',()=> 'occt-'+crypto.randomUUID());
        } else {
          next=rectangularArrayDraftEntities(shapesRef.current,ids,Number(result.values.rows),Number(result.values.columns),Number(result.values.rowSpacing),Number(result.values.columnSpacing),()=> 'occt-'+crypto.randomUUID());
        }
        publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{}),...(entity.ellipse?{ellipse:{...entity.ellipse,center:{...entity.ellipse.center}}}:{})})) as Shape[]);
        setStatus(result.commandId.toUpperCase()+' completed for '+ids.length+' selected object(s).');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (['dimangular','dimradius','dimdiameter'].includes(result.commandId)) {
      const location=result.values.location as {x:number;y:number};
      const chosen=shapesRef.current.filter(shape=>selectedIdsRef.current.has(shape.id));
      const created:Shape[]=[];
      const makeLine=(a:Occt2DPoint,b:Occt2DPoint,annotation?:Shape['annotation']):Shape=>({id:'occt-'+crypto.randomUUID(),type:'line',points:[a,b],layer:activeLayerRef.current,...(annotation?{annotation}:{})});
      try {
        if(result.commandId==='dimangular') {
          const [one,two]=chosen as [Shape,Shape];
          const v1={x:one.points[1].x-one.points[0].x,y:one.points[1].y-one.points[0].y},v2={x:two.points[1].x-two.points[0].x,y:two.points[1].y-two.points[0].y};
          const cross=v1.x*v2.y-v1.y*v2.x;
          if(Math.abs(cross)<=1e-10) throw new Error('Angular dimension lines are parallel.');
          const delta={x:two.points[0].x-one.points[0].x,y:two.points[0].y-one.points[0].y};
          const t=(delta.x*v2.y-delta.y*v2.x)/cross;
          const center={x:one.points[0].x+t*v1.x,y:one.points[0].y+t*v1.y};
          const a1=Math.atan2(one.points[0].y-center.y,one.points[0].x-center.x),a2=Math.atan2(two.points[0].y-center.y,two.points[0].x-center.x);
          let sweep=((a2-a1+Math.PI*3)%(Math.PI*2))-Math.PI;
          if(Math.abs(sweep)<1e-9) throw new Error('The selected lines do not define an angle.');
          const radius=Math.hypot(location.x-center.x,location.y-center.y);
          const arc=Array.from({length:25},(_,i)=>({x:center.x+radius*Math.cos(a1+sweep*i/24),y:center.y+radius*Math.sin(a1+sweep*i/24)}));
          const degrees=Math.abs(sweep)*180/Math.PI,mid={x:center.x+radius*Math.cos(a1+sweep/2),y:center.y+radius*Math.sin(a1+sweep/2)};
          created.push({id:'occt-'+crypto.randomUUID(),type:'polyline',points:arc,layer:activeLayerRef.current});
          created.push(makeLine(mid,{x:mid.x+0.0001,y:mid.y},{kind:'dimension',text:degrees.toFixed(2)+'°',height:0.16}));
        } else {
          const entity=chosen[0];
          let center:Occt2DPoint,radius:number;
          if(entity.type==='circle'){center=entity.points[0];radius=entity.radius??0;}
          else {
            const a=entity.points[0],b=entity.points[1],bulge=entity.bulges?.[0]??0,chord=Math.hypot(b.x-a.x,b.y-a.y);
            if(Math.abs(bulge)<=1e-12||chord<=1e-12) throw new Error('Selected arc is invalid.');
            radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
            const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            center={x:mid.x-(b.y-a.y)/chord*offset,y:mid.y+(b.x-a.x)/chord*offset};
          }
          const angle=Math.atan2(location.y-center.y,location.x-center.x),unit={x:Math.cos(angle),y:Math.sin(angle)};
          const first=result.commandId==='dimdiameter'?{x:center.x-radius*unit.x,y:center.y-radius*unit.y}:center;
          const second=result.commandId==='dimdiameter'?{x:center.x+radius*unit.x,y:center.y+radius*unit.y}:{x:center.x+radius*unit.x,y:center.y+radius*unit.y};
          const labelPoint={x:(first.x+second.x)/2,y:(first.y+second.y)/2};
          const value=result.commandId==='dimdiameter'?2*radius:radius,style=documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
          created.push(makeLine(first,second));
          created.push(makeLine(labelPoint,{x:labelPoint.x+0.0001,y:labelPoint.y},{kind:'dimension',text:(result.commandId==='dimdiameter'?'Ø':'R')+value.toFixed(style.precision)+style.suffix,height:style.textHeight}));
        }
        publish([...shapesRef.current,...created]);setStatus(result.commandId.toUpperCase()+' annotation created.');
      } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      return true;
    }
    if (result.commandId === 'block') {
      const name=String(result.values.name??'').trim();
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      const base=asBlockPoint(result.values.base);
      const source=shapesRef.current.filter(shape=>ids.includes(shape.id));
      if(!name||!source.length){setStatus('BLOCK requires a name and at least one selected drawing entity.');return true;}
      const copy=source.map(shape=>transformBlockShape(shape,base,{x:0,y:0},1,0));
      blocksRef.current[name]=copy;
      documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
      targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
      setStatus('Block definition '+name+' created with '+copy.length+' editable entities.');
      return true;
    }
    if (result.commandId === 'insert') {
      const name=String(result.values.name??'').trim(),source=blocksRef.current[name];
      const insertion=asBlockPoint(result.values.insertion),scale=Number(result.values.scale),rotation=Number(result.values.rotation);
      if(!source){
        targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion,scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
        setStatus('Requested saved project block '+name+' for insertion.');return true;
      }
      if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT requires a positive scale and finite rotation.');return true;}
      const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},insertion,scale,rotation));
      publish([...shapesRef.current,...inserted]);
      setStatus('Inserted block '+name+' ('+inserted.length+' entities).');
      return true;
    }
    if (result.commandId === 'line') {
      setStatus('LINE ended. All accepted segments are already committed to the OCCT drawing.');
      return true;
    }
    if (result.commandId === 'layer') {
      const action=String(result.values.action??'').toUpperCase(),name=String(result.values.name??'').trim();
      const current=layersRef.current[name]??defaultLayerStyle();
      if(!name){setStatus('Layer name cannot be empty.');return true;}
      if(action==='NEW'){
        if(layersRef.current[name]) setStatus('Layer already exists: '+name);
        else {layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
      } else if(action==='SET') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Current layer: '+name);}
      } else if(action==='ON'||action==='OFF') {
        layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='LOCK'||action==='UNLOCK') {
        layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');
      } else if(action==='DELETE') {
        if(name==='0') setStatus('The default layer 0 cannot be deleted.');
        else if(shapesRef.current.some(shape=>shape.layer===name)) setStatus('Move or delete entities on '+name+' before deleting the layer.');
        else {delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
      } else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE') {
        const [source,target]=name.split(',').map(value=>value.trim());
        if(!source||!target||!layersRef.current[source]||source==='0') setStatus(action+' format: source-layer,target-layer.');
        else if(action!=='MERGE'&&layersRef.current[target]) setStatus('Target layer already exists: '+target);
        else if(action==='MERGE'&&!layersRef.current[target]) setStatus('Merge target layer does not exist: '+target);
        else {
          if(action!=='MERGE') layersRef.current[target]=layersRef.current[source];
          delete layersRef.current[source];if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape));
          setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
      } else if(action==='WALK') {
        if(!layersRef.current[name]) setStatus('Unknown layer: '+name);
        else {activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
      } else if(action==='COLOR') {
        const [layerName,color]=name.split(',').map(value=>value.trim());
        if(!/^#[0-9a-f]{6}$/i.test(color||'')||!layersRef.current[layerName]) setStatus('COLOR layer-name,#RRGGBB is required for a known layer.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],color};setStatus('Layer '+layerName+' colour updated.');}
      } else if(action==='LINETYPE') {
        const [layerName,rawType]=name.split(',').map(value=>value.trim()),lineType=rawType?.toUpperCase();
        if(!layersRef.current[layerName]||!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType||''))setStatus('LINETYPE format: layer-name,CONTINUOUS|DASHED|CENTER|HIDDEN|PHANTOM.');
        else {layersRef.current[layerName]={...layersRef.current[layerName],lineType:lineType as LayerStyle['lineType']};setStatus('Layer '+layerName+' linetype set to '+lineType+'.');}
      } else if(action==='LINEWEIGHT'||action==='TRANSPARENCY') {
        const [layerName,rawValue]=name.split(',').map(value=>value.trim()),value=Number(rawValue),valid=action==='LINEWEIGHT'?Number.isFinite(value)&&value>=0&&value<=2.11:Number.isFinite(value)&&value>=0&&value<=90;
        if(!layersRef.current[layerName]||!valid)setStatus(action+' format: layer-name,'+(action==='LINEWEIGHT'?'0–2.11 mm.':'0–90%.'));
        else {layersRef.current[layerName]=action==='LINEWEIGHT'?{...layersRef.current[layerName],lineWeightMm:value}:{...layersRef.current[layerName],transparency:value};setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');}
      } else if(action==='FREEZE'||action==='THAW') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],frozen:action==='FREEZE'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
      } else if(action==='PLOT'||action==='NOPLOT') {
        if(!layersRef.current[name])setStatus('Unknown layer: '+name);
        else {layersRef.current[name]={...layersRef.current[name],plot:action==='PLOT'};setStatus('Layer '+name+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');}
      } else setStatus('Unsupported layer action: '+action);
      setLayerVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([layerName,item])=>({name:layerName,...item})),currentLayer:activeLayerRef.current},window.location.origin);
      return true;
    }
    if (layersRef.current[activeLayerRef.current]?.locked) {
      setStatus('The current layer "'+activeLayerRef.current+'" is locked. Set another current layer before drawing.');
      return true;
    }
    if (result.commandId === 'measure') {
      try {
        const first = result.values.first as { x:number; y:number };
        const second = result.values.second as { x:number; y:number };
        const measured = measureDraftPoints(first, second);
        setStatus('Distance: ' + measured.distance.toFixed(4) + ' m · ΔX ' + measured.deltaX.toFixed(4) + ' m · ΔY ' + measured.deltaY.toFixed(4) + ' m · Angle ' + measured.angleDegrees.toFixed(2) + '°');
      } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if(result.commandId==='hatch'||result.commandId==='unhatch'){
      const ids=Array.isArray(result.values.selection)?result.values.selection as readonly string[]:[];
      if(!ids.length){setStatus(result.commandId.toUpperCase()+': select at least one boundary.');return true;}
      const pattern=String(result.values.pattern||'ANSI31').toUpperCase();
      const scale=Number(result.values.scale??1),angle=Number(result.values.angle??45);
      if(result.commandId==='hatch'&&(!['ANSI31','ANSI32','ANSI33','SOLID'].includes(pattern)||!Number.isFinite(scale)||scale<=0||!Number.isFinite(angle))){
        setStatus('HATCH requires a supported pattern, positive scale and finite angle.');return true;
      }
      let changed=0;
      const next=shapesRef.current.map(shape=>{
        if(!ids.includes(shape.id))return shape;
        if(result.commandId==='unhatch'){if(!shape.hatch)return shape;const copy={...shape};delete copy.hatch;changed++;return copy;}
        if(shape.type!=='circle'&&shape.type!=='rect'&&!(shape.type==='polyline'&&shape.closed)){
          setStatus('HATCH skipped '+shape.id+': boundary must be a circle, rectangle or closed polyline.');return shape;
        }
        changed++;return {...shape,hatch:{pattern:pattern as Shape['hatch'] extends infer H?H extends {pattern:infer P}?P:never:never,scale,angle}};
      });
      publish(next);setStatus((result.commandId==='hatch'?'HATCH applied to ':'HATCH removed from ')+changed+' boundary/boundaries.');return true;
    }
    try {
      const entities = buildAquaCadCommandGeometry(
        result.commandId,
        result.values,
        () => 'occt-' + crypto.randomUUID(),
        activeLayerRef.current,
        documentStoreRef.current.services?.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE,
      );
      publish([...shapesRef.current, ...entities.map(entity => ({
        ...entity,
        points: [...entity.points],
        ...(entity.bulges ? { bulges: [...entity.bulges] } : {}),
         ...(entity.ellipse ? { ellipse: { ...entity.ellipse, center: { ...entity.ellipse.center } } } : {}),
      })) as Shape[]]);
      setStatus(result.commandId.toUpperCase() + ': ' + entities.length + ' OCCT drawing entity/entities committed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
    return true;
  }, [publish]);

  const setActiveTool = useCallback((next: Tool) => {
    toolRef.current = next;
    commandSessionRef.current = null;
    if (next === 'select') {
      aquaSessionRef.current = null;
      setStatus('Select objects or enter a CAD command.');
    } else {
      const commandName = next === 'rect' ? 'rectangle' : next;
      const definition = resolveAquaCadCommand(commandName);
      aquaSessionRef.current = definition ? beginAquaCadCommand(definition) : null;
      setStatus((definition?.label ?? next.toUpperCase()) + ': ' + (definition?.steps[0]?.prompt ?? 'Specify first point') + '.');
    }
    editSessionRef.current = null;
    setTool(next);
    setDynamicEntry('');
  }, []);

  const execute = useCallback((raw: string) => {
    const input = raw.trim();
    if (!input) return;
    const [name, ...args] = input.split(/\s+/);
    // While a staged command is active, unrecognised command-line tokens are
    // prompt answers (for example CIRCLE > 2P / 3P), not new commands.
    // A recognised command still cancels/replaces the current session.
    const activeDrawingSession = aquaSessionRef.current;
    if (activeDrawingSession && !resolveAquaCadCommand(name) && !/^(ESC|CANCEL)$/i.test(name)) {
      advanceDrawingCommand(input);
      return;
    }
    const definition = resolveAquaCadCommand(name);
    // A recognized command replaces the previous command atomically. Never
    // leave the interpreter, legacy edit transaction, or drawing-point session
    // active alongside the newly dispatched command.
    if (definition) {
      aquaSessionRef.current = null;
      commandSessionRef.current = null;
      editSessionRef.current = null;
      selectionDragRef.current = null;
    }
    const command = (definition?.id ?? name).toUpperCase();
    const editCommand = command;
    const selected = [...selectedIdsRef.current].filter(id => !id.startsWith('water-'));
    const lockedSelected = shapesRef.current.filter(shape => selected.includes(shape.id) && (layersRef.current[shape.layer]?.locked || (documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':'))));
    if (definition?.id === 'dimangular' || definition?.id === 'dimradius' || definition?.id === 'dimdiameter') {
      const needed=definition.id==='dimangular'?2:1;
      const chosen=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(chosen.length!==needed){setStatus(definition.label+': select '+needed+' valid drawing object(s) first.');return;}
      if(definition.id==='dimangular'&&chosen.some(shape=>shape.type!=='line')){setStatus('DIMANGULAR requires two straight line entities.');return;}
      if(definition.id!=='dimangular'&&chosen.some(shape=>shape.type!=='circle'&&!(shape.type==='polyline'&&shape.bulges?.some(value=>Math.abs(value)>1e-12)))){setStatus(definition.label+': select a circle or circular arc.');return;}
      const locationOnly={...definition,steps:[{key:'location',prompt:definition.id==='dimangular'?'Specify angular dimension arc location':'Specify radial dimension line location',kind:'point' as const}]};
      aquaSessionRef.current=beginAquaCadCommand(locationOnly);
      commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus(locationOnly.steps[0].prompt);return;
    }
    if (definition?.id === 'select') {
      commandSessionRef.current = null;
      aquaSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus('Select objects by clicking, window or crossing selection.');
      render();
      return;
    }
    if (definition?.id === 'deselect') {
      selectedIdsRef.current.clear();setSelectionVersion(value=>value+1);
      targetWindow.parent.postMessage({type:'AQUACAD_SELECTION_SYNC',selectedIds:[]},window.location.origin);
      setStatus('Selection cleared.');return;
    }
    if(definition?.id==='fence'||definition?.id==='lasso'){
      aquaSessionRef.current=beginAquaCadCommand(definition);
      commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      setStatus(definition.steps[0].prompt+' — press Enter to finish.');
      return;
    }
    if (definition?.id === 'measure' && args.length === 0) {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0].prompt);
      return;
    }
    if (definition?.id === 'layer') {
      if (args.length >= 2) {
        const action=args[0].toUpperCase(),name=args.slice(1).join(' ');
        const current=layersRef.current[name]??defaultLayerStyle();
        if(action==='NEW'){if(layersRef.current[name]){setStatus('Layer already exists: '+name);return;}layersRef.current[name]=defaultLayerStyle();setStatus('Layer created: '+name);}
        else if(action==='SET'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Current layer: '+name);}
        else if(action==='ON'||action==='OFF'){layersRef.current[name]={...current,visible:action==='ON'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='LOCK'||action==='UNLOCK'){layersRef.current[name]={...current,locked:action==='LOCK'};setStatus('Layer '+name+' '+action.toLowerCase()+'.');}
        else if(action==='DELETE'){if(name==='0'){setStatus('The default layer 0 cannot be deleted.');return;}if(shapesRef.current.some(shape=>shape.layer===name)){setStatus('Move or delete entities on '+name+' before deleting the layer.');return;}delete layersRef.current[name];if(activeLayerRef.current===name)activeLayerRef.current='0';setStatus('Layer deleted: '+name);}
        else if(action==='RENAME'||action==='TRANSLATE'||action==='MERGE'){
          const [source,target]=name.split(',').map(value=>value.trim());
          if(!source||!target||!layersRef.current[source]||source==='0'){setStatus(action+' format: source-layer,target-layer (source must exist and cannot be 0).');return;}
          if(action!=='MERGE'&&layersRef.current[target]){setStatus('Target layer already exists: '+target);return;}
          if(!layersRef.current[target]&&action==='MERGE'){setStatus('Merge target layer does not exist: '+target);return;}
          const moved=shapesRef.current.map(shape=>shape.layer===source?{...shape,layer:target}:shape);
          if(action==='RENAME'||action==='TRANSLATE') {layersRef.current[target]=layersRef.current[source];delete layersRef.current[source];}
          else delete layersRef.current[source];
          if(activeLayerRef.current===source)activeLayerRef.current=target;
          publish(moved);setStatus('Layer '+source+' '+(action==='MERGE'?'merged into ':'renamed to ')+target+'.');
        }
        else if(action==='WALK'){if(!layersRef.current[name]){setStatus('Unknown layer: '+name);return;}activeLayerRef.current=name;setStatus('Layer Walk: current layer is '+name+'.');}
        else if(action==='COLOR'){
          const [layerName,color]=args.slice(1).join(' ').split(',').map(value=>value.trim());
          if(!layerName||!/^#[0-9a-f]{6}$/i.test(color||'')){setStatus('LAYER COLOR format: LAYER COLOR layer-name,#RRGGBB.');return;}
          const layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,color};setStatus('Layer '+layerName+' colour updated.');
        }
        else if(['LINETYPE','LINEWEIGHT','TRANSPARENCY'].includes(action)){
          const [layerName,rawValue]=args.slice(1).join(' ').split(',').map(value=>value.trim()),layer=layersRef.current[layerName],value=Number(rawValue);
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          if(action==='LINETYPE'){
            const lineType=String(rawValue||'').toUpperCase();
            if(!['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'].includes(lineType)){setStatus('Unsupported linetype: '+lineType);return;}
            layersRef.current[layerName]={...layer,lineType:lineType as LayerStyle['lineType']};
          }else if(action==='LINEWEIGHT'){
            if(!Number.isFinite(value)||value<0||value>2.11){setStatus('LINEWEIGHT must be between 0 and 2.11 mm.');return;}
            layersRef.current[layerName]={...layer,lineWeightMm:value};
          }else{
            if(!Number.isFinite(value)||value<0||value>90){setStatus('TRANSPARENCY must be between 0 and 90%.');return;}
            layersRef.current[layerName]={...layer,transparency:value};
          }
          setStatus('Layer '+layerName+' '+action.toLowerCase()+' updated.');
        }
        else if(action==='FREEZE'||action==='THAW'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,frozen:action==='FREEZE'};setStatus('Layer '+layerName+' '+action.toLowerCase()+'.');
        }
        else if(action==='PLOT'||action==='NOPLOT'){
          const layerName=args.slice(1).join(' ').trim(),layer=layersRef.current[layerName];
          if(!layer){setStatus('Unknown layer: '+layerName);return;}
          layersRef.current[layerName]={...layer,plot:action==='PLOT'};setStatus('Layer '+layerName+' plot '+(action==='PLOT'?'enabled':'disabled')+'.');
        }
        else setStatus('Layer action must be NEW, SET, ON, OFF, LOCK, UNLOCK, COLOR, LINETYPE, LINEWEIGHT, TRANSPARENCY, FREEZE, THAW, PLOT, NOPLOT or DELETE.');
        setLayerVersion(value=>value+1);
        targetWindow.parent.postMessage({type:'AQUACAD_LAYERS_SYNC',layers:Object.entries(layersRef.current).map(([name,item])=>({name,...item})),currentLayer:activeLayerRef.current},window.location.origin);
        render();return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('LAYER: enter action and layer name.');return;
    }




    if(definition?.id==='osnap'){setObjectSnapEnabled(value=>!value);setStatus('Object snap mode toggled.');return;}
    if(definition?.id==='ortho'){setOrthoEnabled(value=>!value);setStatus('Ortho mode toggled.');return;}
    if(definition?.id==='polar'){setPolarEnabled(value=>!value);setStatus('Polar tracking toggled.');return;}
    if(definition?.id==='grid'){setGridVisible(value=>!value);setStatus('Grid display toggled.');return;}
    if(definition?.id==='snap'){setGridSnapEnabled(value=>!value);setStatus('Grid snap toggled.');return;}
    if(definition?.id==='dynmode'){setDynamicInputEnabled(value=>!value);setStatus('Dynamic input mode toggled.');return;}


    if(definition?.id==='dimstyle'){
      const action=(args[0]||'LIST').toUpperCase(),value=args.slice(1).join(' ').trim(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]},style=services.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
      if(action==='LIST'){setStatus('DIMSTYLE: text '+style.textHeight+' m · arrows '+style.arrowSize+' m · precision '+style.precision+' · suffix "'+style.suffix+'".');return;}
      const number=Number(value);
      let nextStyle=style;
      if(action==='TEXTHEIGHT'&&Number.isFinite(number)&&number>0)nextStyle={...style,textHeight:number};
      else if(action==='ARROWSIZE'&&Number.isFinite(number)&&number>0)nextStyle={...style,arrowSize:number};
      else if(action==='PRECISION'&&Number.isInteger(number)&&number>=0&&number<=8)nextStyle={...style,precision:number};
      else if(action==='SUFFIX'&&value.length<=16)nextStyle={...style,suffix:value};
      else {setStatus('DIMSTYLE actions: LIST, TEXTHEIGHT positive-metres, ARROWSIZE positive-metres, PRECISION 0–8, SUFFIX text.');return;}
      documentStoreRef.current={...documentStoreRef.current,services:{...services,dimensionStyle:nextStyle}};
      onSave(documentStoreRef.current);setStatus('Dimension style '+action.toLowerCase()+' updated.');return;
    }

    if(definition?.id==='constraint'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      if(action==='LIST'){
        setStatus(services.constraints.length?services.constraints.map(item=>item.id+' '+item.kind.toUpperCase()).join(' · '):'No geometric constraints are defined.');
        return;
      }
      if(action==='CLEAR'){
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:[]}};
        onSave(documentStoreRef.current);setStatus('All parametric constraints cleared.');return;
      }
      if(action==='DELETE'){
        const id=args[1];if(!id||!services.constraints.some(item=>item.id===id)){setStatus('CONSTRAINT DELETE: constraint ID not found.');return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:services.constraints.filter(item=>item.id!==id)}};
        onSave(documentStoreRef.current);setStatus('Constraint '+id+' deleted.');return;
      }
      if(action==='SOLVE'){
        try{const next=applyDocumentConstraints(shapesRef.current,services.constraints);publish(next);setStatus('Parametric constraint solve completed ('+services.constraints.length+' constraints).');}
        catch(error){setStatus('Constraint solve failed: '+(error instanceof Error?error.message:String(error)));}
        return;
      }
      if(action!=='ADD'){setStatus('CONSTRAINT actions: ADD, LIST, DELETE, SOLVE, CLEAR.');return;}
      const kind=(args[1]||'').toUpperCase(),values=args.slice(2),id='constraint-'+crypto.randomUUID();
      const parsePointRef=(value:string)=>{if(!/^.+:\d+$/.test(value))throw new Error('Point references use entity-id:index, e.g. occt-id:0.');return value;};
      const parseXY=(value:string)=>{const pair=value.split(',').map(Number);if(pair.length!==2||pair.some(n=>!Number.isFinite(n)))throw new Error('Fixed point coordinates must be x,y.');return{x:pair[0],y:pair[1]};};
      let constraint:CadConstraint;
      try{
        if(['COINCIDENT','CONCENTRIC','HORIZONTAL','VERTICAL'].includes(kind)){
          if(values.length!==2)throw new Error(kind+' requires two point references.');
          constraint={id,kind:(kind==='CONCENTRIC'?'coincident':kind.toLowerCase()) as 'coincident'|'horizontal'|'vertical',a:parsePointRef(values[0]),b:parsePointRef(values[1])};
        }else if(kind==='FIXED'){
          if(values.length!==2)throw new Error('FIXED requires point-reference and x,y.');
          constraint={id,kind:'fixed',a:parsePointRef(values[0]),point:parseXY(values[1])};
        }else if(kind==='TANGENT'){
          if(values.length!==3)throw new Error('TANGENT requires circle-centre, line-start and line-end point references.');
          constraint={id,kind:'tangent',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2])};
        }else if(kind==='RADIUS'||kind==='DIAMETER'){
          if(values.length!==2)throw new Error(kind+' requires a circle centre reference and a value.');
          const amount=Number(values[1]);if(!Number.isFinite(amount)||amount<=0)throw new Error(kind+' must be positive.');
          constraint={id,kind:'radius',a:parsePointRef(values[0]),value:kind==='DIAMETER'?amount/2:amount};
        }else if(kind==='DISTANCE'||kind==='ANGLE'){
          if(values.length!==3)throw new Error(kind+' requires two point references and a value.');
          const value=Number(values[2]);if(!Number.isFinite(value)||(kind==='DISTANCE'&&value<0))throw new Error(kind+' value must be finite and valid.');
          constraint=kind==='DISTANCE'?{id,kind:'distance',a:parsePointRef(values[0]),b:parsePointRef(values[1]),value}:{id,kind:'angle',a:parsePointRef(values[0]),b:parsePointRef(values[1]),degrees:value};
        }else if(['PARALLEL','PERPENDICULAR','EQUAL'].includes(kind)){
          if(values.length!==4)throw new Error(kind+' requires four point references defining two segments.');
          constraint={id,kind:kind.toLowerCase() as 'parallel'|'perpendicular'|'equal',a:parsePointRef(values[0]),b:parsePointRef(values[1]),c:parsePointRef(values[2]),d:parsePointRef(values[3])};
        }else throw new Error('Supported constraints: COINCIDENT, CONCENTRIC, HORIZONTAL, VERTICAL, FIXED, DISTANCE, RADIUS, DIAMETER, ANGLE, PARALLEL, PERPENDICULAR, EQUAL, TANGENT.');
        const nextConstraints=[...services.constraints,constraint];
        applyDocumentConstraints(shapesRef.current,nextConstraints);
        documentStoreRef.current={...documentStoreRef.current,services:{...services,constraints:nextConstraints}};
        publish(shapesRef.current);
        setStatus(kind+' constraint applied and saved as '+id+'.');
      }catch(error){setStatus('CONSTRAINT '+kind+': '+(error instanceof Error?error.message:String(error)));}
      return;
    }

    if(definition?.id==='layout'){
      const action=(args[0]||'LIST').toUpperCase(),services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const name=args.slice(1).join(' ').trim();
      if(action==='LIST'){
        setStatus(services.layouts.length?services.layouts.map(item=>(item.id===services.activeLayoutId?'* ':'')+item.name+' ('+item.sheet+' '+item.orientation+')').join(' · '):'No paper layouts. Use LAYOUT NEW name [A4|A3|A2|A1|A0].');
        return;
      }
      if(action==='NEW'){
        const sheetToken=(args.find(value=>/^A[0-4]$/i.test(value))||'A3').toUpperCase() as 'A4'|'A3'|'A2'|'A1'|'A0';
        const layoutName=args.slice(1).filter(value=>!/^A[0-4]$/i.test(value)).join(' ').trim()||'Layout '+(services.layouts.length+1);
        const id='layout-'+crypto.randomUUID(),layout=createDefaultCadPaperLayout(id,layoutName,sheetToken);
        const next=upsertPaperLayout(services,layout);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:id}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+layoutName+' created on '+sheetToken+' sheet.');return;
      }
      const target=services.layouts.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      if(action==='SET'){
        if(!target){setStatus('LAYOUT SET: layout not found: '+name);return;}
        documentStoreRef.current={...documentStoreRef.current,services:{...services,activeLayoutId:target.id}};
        onSave(documentStoreRef.current);setStatus('Active paper layout: '+target.name+'.');return;
      }
      if(action==='DELETE'){
        if(!target){setStatus('LAYOUT DELETE: layout not found: '+name);return;}
        const next=removePaperLayout(services,target.id);
        documentStoreRef.current={...documentStoreRef.current,services:{...next,activeLayoutId:services.activeLayoutId===target.id?(next.layouts[0]?.id):services.activeLayoutId}};
        onSave(documentStoreRef.current);setStatus('Paper layout '+target.name+' deleted.');return;
      }
      if(action==='ADDVIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT ADDVIEWPORT format: ADDVIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,scale.');return;}
        const viewport={id:'viewport-'+crypto.randomUUID(),name:'Viewport '+(layout.viewports.length+1),xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],center:{x:0,y:0},scale:values[4],rotationDeg:0,locked:true,visible:true};
        const next=upsertPaperLayout(services,{...layout,viewports:[...layout.viewports,viewport]});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport '+viewport.name+' added to '+layout.name+'.');return;
      }
      if(action==='DELETEVIEWPORT'){
        const [layoutName,viewportId]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT DELETEVIEWPORT requires a valid layout name and viewport ID.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.filter(item=>item.id!==viewportId)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Paper viewport removed from '+layout.name+'.');return;
      }
      if(action==='VIEWPORTSCALE'){
        const [layoutName,viewportId,rawScale]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase()),scale=Number(rawScale);
        if(!layout||!Number.isFinite(scale)||scale<=0||!layout.viewports.some(item=>item.id===viewportId)){setStatus('LAYOUT VIEWPORTSCALE format: VIEWPORTSCALE layout-name|viewport-id|positive-scale.');return;}
        const next=upsertPaperLayout(services,{...layout,viewports:layout.viewports.map(item=>item.id===viewportId?{...item,scale}:item)});
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);setStatus('Viewport scale updated.');return;
      }
      if(action==='PREVIEW'){
        const requested=args.slice(1).join(' ').trim(),layout=services.layouts.find(item=>item.id===requested||item.name.toLowerCase()===requested.toLowerCase())??services.layouts.find(item=>item.id===services.activeLayoutId)??services.layouts[0];
        if(!layout){setStatus('LAYOUT PREVIEW: create a paper layout first.');return;}
        const entities=toCadPlotEntities(shapesRef.current),all=entities.flatMap(entity=>entity.points),minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10,minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
        const radius=entities.reduce((value,entity)=>Math.max(value,entity.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
        const previewLayout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
        const styles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        const svg=renderCadLayoutSvg(previewLayout,entities,createPlotSettings(previewLayout,'SVG',{fitToPage:true}),styles),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        const popup=targetWindow.open(url,'_blank');
        if(!popup){URL.revokeObjectURL(url);setStatus('LAYOUT PREVIEW was blocked by the browser. Allow pop-ups for this workspace and retry.');return;}
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),60000);setStatus('Paper-space preview opened for '+layout.name+'.');return;
      }
      if(action==='TITLE'){
        const [layoutName,title,project,drawnBy,drawingNumber,revision]=args.slice(1).join(' ').split('|').map(value=>value.trim());
        const layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        if(!layout||!title||!project){setStatus('LAYOUT TITLE format: TITLE layout-name|title|project|drawn-by|drawing-number|revision.');return;}
        const updated={...layout,titleBlock:{title,project,drawnBy:drawnBy??'',drawingNumber:drawingNumber??'',revision:revision??'A'}};
        const next=upsertPaperLayout(services,updated);documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Title block saved for '+layout.name+'.');return;
      }
      if(action==='VIEWPORT'){
        const [layoutName,raw]=args.slice(1).join(' ').split('|'),layout=services.layouts.find(item=>item.id===layoutName||item.name.toLowerCase()===layoutName?.toLowerCase());
        const values=(raw||'').split(',').map(Number);
        if(!layout||values.length!==5||values.some(value=>!Number.isFinite(value))||values[2]<=0||values[3]<=0||values[4]<=0){setStatus('LAYOUT VIEWPORT format: VIEWPORT layout-name|x-mm,y-mm,width-mm,height-mm,model-units-per-paper-mm.');return;}
        const viewport=layout.viewports[0];
        if(!viewport){setStatus('Selected layout has no viewport to edit.');return;}
        const updated={...layout,viewports:[{...viewport,xMm:values[0],yMm:values[1],widthMm:values[2],heightMm:values[3],scale:values[4]}]};
        const next=upsertPaperLayout(services,updated);
        documentStoreRef.current={...documentStoreRef.current,services:next};onSave(documentStoreRef.current);
        setStatus('Viewport geometry and scale updated for '+layout.name+'.');return;
      }
      setStatus('LAYOUT actions: LIST, NEW, SET, DELETE, VIEWPORT, ADDVIEWPORT, DELETEVIEWPORT, VIEWPORTSCALE, TITLE, PREVIEW.');return;
    }

    if(definition?.id==='xref'){
      const action=(args[0]||'').toUpperCase(),name=args.slice(1).join(' ').trim();
      const services=documentStoreRef.current.services??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
      const existing=services.xrefs.find(item=>item.id===name||item.name.toLowerCase()===name.toLowerCase());
      const persistBlocks=()=>{documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([key,entities])=>[key,entities.map(entity=>({...entity,points:entity.points.map(point=>({...point}))}))]))};};
      const openDxfPicker=(replace?:CadXref,transform?:{insertion:Occt2DPoint;scale:number;rotationDeg:number})=>{
        const picker=targetWindow.document.createElement('input');picker.type='file';picker.accept='.dxf,.DXF,application/dxf,text/plain';picker.style.display='none';
        picker.onchange=async()=>{
          const file=picker.files?.[0];picker.remove();if(!file)return;
          try{
            const imported=importDraftingDxf(await file.text());
            if(!imported.shapes.length)throw new Error('The selected DXF contains no supported model-space geometry.');
            const xref:CadXref=replace?{...replace,source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,...(transform?{insertion:transform.insertion,scale:{x:transform.scale,y:transform.scale},rotationDeg:transform.rotationDeg}:{})}:{id:'xref-'+crypto.randomUUID(),name:file.name.replace(/\.dxf$/i,''),source:file.name,status:'resolved',revision:file.size+'-'+file.lastModified,visible:true,locked:false,insertion:transform?.insertion??{x:0,y:0},scale:{x:transform?.scale??1,y:transform?.scale??1},rotationDeg:transform?.rotationDeg??0};
            const metresPerUnit=imported.metresPerDrawingUnit??1;
            const sourceShapes=imported.shapes.map(shape=>({...shape,points:shape.points.map(point=>({x:point.x*metresPerUnit,y:point.y*metresPerUnit})),...(shape.radius!==undefined?{radius:shape.radius*metresPerUnit}:{}),...(shape.ellipse?{ellipse:{...shape.ellipse,center:{x:shape.ellipse.center.x*metresPerUnit,y:shape.ellipse.center.y*metresPerUnit},majorRadius:shape.ellipse.majorRadius*metresPerUnit,minorRadius:shape.ellipse.minorRadius*metresPerUnit}}:{})})) as Shape[];
            sourceShapes.push(...imported.annotations.flatMap(annotation=>xrefAnnotationShapes(annotation)));
            blocksRef.current['__XREF__'+xref.id]=sourceShapes;
            const transformed=sourceShapes.map(shape=>transformXrefShape(shape,xref));
            const nextServices=attachExternalReference({...services,xrefs:services.xrefs.filter(item=>item.id!==xref.id)},xref);
            documentStoreRef.current={...documentStoreRef.current,services:nextServices};
            persistBlocks();
            publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(xref.id+':')),...transformed]);
            for(const layer of imported.layers)if(!layersRef.current[layer.name])layersRef.current[layer.name]={...defaultLayerStyle(),color:layer.color,lineType:layer.lineType as LayerStyle['lineType'],lineWeightMm:layer.lineWeightMm,visible:layer.visible,locked:layer.locked,plot:layer.plot};
            setLayerVersion(value=>value+1);onSave(documentStoreRef.current);
            setStatus('XREF '+(replace?'reloaded':'attached')+': '+xref.name+' · '+transformed.length+' entities'+(imported.warnings.length?' · '+imported.warnings.length+' DXF warning(s)':'')+'.');
          }catch(error){setStatus('XREF attach/reload failed: '+(error instanceof Error?error.message:String(error)));}
        };
        targetWindow.document.body.appendChild(picker);picker.click();
      };
      if(action==='ATTACH'){
        const rawPosition=args[1]??'0,0',position=rawPosition.split(',').map(Number),scale=Number(args[2]??1),rotationDeg=Number(args[3]??0);
        if(position.length!==2||position.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotationDeg)){setStatus('XREF ATTACH format: ATTACH [x,y] [positive-scale] [rotation-degrees].');return;}
        openDxfPicker(undefined,{insertion:{x:position[0],y:position[1]},scale,rotationDeg});return;
      }
      if(action==='RELOAD'){
        if(!existing){setStatus('XREF RELOAD: reference not found.');return;}
        openDxfPicker(existing);return;
      }
      if(action==='LIST'){
        setStatus(services.xrefs.length?services.xrefs.map(item=>item.name+' ['+item.status+'] '+(item.visible?'visible':'hidden')+' '+(item.locked?'locked':'unlocked')).join(' · '):'No external references attached.');
        return;
      }
      if(!existing){setStatus('XREF: specify ATTACH, RELOAD, LIST, SHOW, HIDE, LOCK, UNLOCK, UNLOAD or DETACH and a reference name.');return;}
      if(action==='UNLOAD'||action==='HIDE'){
        const next=setExternalReferenceState(services,existing.id,{visible:false});
        documentStoreRef.current={...documentStoreRef.current,services:next};
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' hidden from model space.');return;
      }
      if(action==='SHOW'){
        const source=blocksRef.current['__XREF__'+existing.id]??[];
        if(!source.length){setStatus('XREF source geometry is unavailable; use XREF RELOAD.');return;}
        const visible=setExternalReferenceState(services,existing.id,{visible:true});
        documentStoreRef.current={...documentStoreRef.current,services:visible};
        publish([...shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')),...source.map(shape=>transformXrefShape(shape,existing))]);
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' shown.');return;
      }
      if(action==='LOCK'||action==='UNLOCK'){
        documentStoreRef.current={...documentStoreRef.current,services:setExternalReferenceState(services,existing.id,{locked:action==='LOCK'})};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' '+(action==='LOCK'?'locked':'unlocked')+'.');return;
      }
      if(action==='DETACH'){
        publish(shapesRef.current.filter(shape=>!shape.id.startsWith(existing.id+':')));
        delete blocksRef.current['__XREF__'+existing.id];persistBlocks();
        documentStoreRef.current={...documentStoreRef.current,services:detachExternalReference(services,existing.id)};
        onSave(documentStoreRef.current);setStatus('XREF '+existing.name+' detached.');return;
      }
      setStatus('XREF action not supported: '+action+'.');return;
    }

    if (definition?.id === 'block') {
      if(args.length){
        const name=args.join(' ').trim();
        if(!name||!selected.length){setStatus('BLOCK: select geometry, then enter BLOCK name.');return;}
        blocksRef.current[name]=shapesRef.current.filter(shape=>selected.includes(shape.id)).map(shape=>({...shape,points:shape.points.map(point=>({...point}))}));
        documentStoreRef.current={...documentStoreRef.current,blocks:Object.fromEntries(Object.entries(blocksRef.current).map(([blockName,entities])=>[blockName,entities.map(entity=>({...entity,points:[...entity.points]}))]))};
        targetWindow.parent.postMessage({type:'AQUACAD_BLOCK_CREATE',name},window.location.origin);
        setStatus('Project block definition requested: '+name+' ('+blocksRef.current[name].length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    if (definition?.id === 'insert') {
      if(args.length){
        const name=args[0],coord=(args[1]||'').split(',').map(Number),scale=Number(args[2]??1),rotation=Number(args[3]??0);
        if(coord.length!==2||coord.some(value=>!Number.isFinite(value))||!Number.isFinite(scale)||scale<=0||!Number.isFinite(rotation)){setStatus('INSERT format: name x,y [scale] [rotation-degrees].');return;}
        const source=blocksRef.current[name];
        if(!source){
          targetWindow.parent.postMessage({type:'AQUACAD_PROJECT_BLOCK_INSERT',name,insertion:{x:coord[0],y:coord[1]},scale,rotationDeg:rotation,layer:activeLayerRef.current},window.location.origin);
          setStatus('Requested saved project block '+name+' for insertion.');return;
        }
        const inserted=source.map(shape=>transformBlockShape(shape,{x:0,y:0},{x:coord[0],y:coord[1]},scale,rotation));
        publish([...shapesRef.current,...inserted]);setStatus('Inserted block '+name+' ('+inserted.length+' entities).');return;
      }
      aquaSessionRef.current=beginAquaCadCommand(definition);commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setStatus(definition.steps[0].prompt);return;
    }
    // All modify commands use the same staged interpreter and command-session
    // lifecycle. TRIM transfers only its final geometry pick to the edit executor
    // after the interpreter has completed both selection stages.
    const interpreterEdits=['move','copy','rotate','mirror','scale','stretch','array','polararray','patharray','offset','trim','extend','fillet','chamfer','lengthen','break','align','divide','measurepath','erase','join','explode'];
    if(definition&&interpreterEdits.includes(definition.id)){
      if(lockedSelected.length){setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', '));return;}
      // Seed the preselected objects exactly once. The same session owns
      // the subsequent point prompts and final OCCT geometry transaction.
      let session=beginAquaCadCommand(definition);
      let seededComplete=false;
      if(selected.length&&definition.steps[0]?.kind==='selection'){
        const seedIds=definition.id==='trim'||definition.id==='extend'?selected.slice(0,1):selected;
        const seeded=advanceAquaCadCommand(session,seedIds.join(','));
        if(seeded.status==='prompt')session=seeded.session;
        else if(seeded.status==='complete')seededComplete=true;
        else if(seeded.status==='error'){setStatus(seeded.message);return;}
      }
      aquaSessionRef.current=session;commandSessionRef.current=null;editSessionRef.current=null;
      toolRef.current='select';setTool('select');setDynamicEntry('');
      if(seededComplete){advanceDrawingCommand('ENTER');return;}
      setStatus(session.prompt+(session.command.steps[session.stepIndex]?.kind==='selection'?' — select objects, then press Enter':'.'));
      return;
    }
    if (definition?.category === 'draw' || definition?.category === 'annotate') {
      aquaSessionRef.current = beginAquaCadCommand(definition);
      commandSessionRef.current = null;
      editSessionRef.current = null;
      toolRef.current = 'select';
      setTool('select');
      setDynamicEntry('');
      setStatus(definition.steps[0]?.prompt ?? definition.description);
      return;
    }
    if (definition?.id === 'select') { panModeRef.current=false; aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;toolRef.current='select';setTool('select');setStatus('SELECT: click an object or drag a window/crossing selection.');return; }
    if (definition?.id === 'pan') { panModeRef.current=true; toolRef.current='select';setTool('select');setStatus('PAN active: drag with the left mouse button or touch. Press Escape to exit.');return; }
    if (editCommand === 'JOIN' || editCommand === 'EXPLODE' || editCommand === 'J' || editCommand === 'X') {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (editCommand === 'JOIN' || editCommand === 'J') {
        try { if(selected.length<2) throw new Error('JOIN requires at least two selected connected lines or polylines.'); const next=joinDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('JOIN completed: selected curves combined into one polyline.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      } else {
        try { if(!selected.length) throw new Error('EXPLODE requires selected drawing entities.'); const next=explodeDraftEntities(shapesRef.current,selected,()=> 'occt-'+crypto.randomUUID());publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);setStatus('EXPLODE completed: compound entities separated into editable components.'); }
        catch(error){setStatus(error instanceof Error?error.message:String(error));}
      }
      render();return;
    }
    if (editCommand === 'ERASE' || editCommand === 'DELETE' || editCommand === 'E') {
      if (lockedSelected.length) { setStatus('Cannot erase entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus('ERASE: select drawing objects first.'); return; }
      publish(eraseDraftEntities(shapesRef.current, selected).map(entity => ({...entity,points:[...entity.points]})) as Shape[]);
      selectedIdsRef.current.clear(); setSelectionVersion(value=>value+1); setStatus('Erased '+selected.length+' drawing object(s).'); return;
    }
    if (['MOVE','M','COPY','CO','ROTATE','RO','MIRROR','MI','SCALE','SC','OFFSET','O','TRIM','TR','EXTEND','EX','ARRAY','ARRAYRECT','POLARARRAY','PATHARRAY','FILLET','CHAMFER','STRETCH','S'].includes(editCommand)) {
      if (lockedSelected.length) { setStatus('Cannot modify entities on locked layer(s): '+[...new Set(lockedSelected.map(shape=>shape.layer))].join(', ')); return; }
      if (!selected.length) { setStatus(editCommand+': select drawing objects first, then run the command.'); return; }
      const operation = ({M:'MOVE',CO:'COPY',RO:'ROTATE',MI:'MIRROR',SC:'SCALE',O:'OFFSET',TR:'TRIM',EX:'EXTEND',ARRAYRECT:'ARRAY',S:'STRETCH'} as Record<string,string>)[editCommand] || editCommand;
      if (operation === 'TRIM' || operation === 'EXTEND') {
        if (selected.length < 2) { setStatus(operation+': select a boundary and a target entity first.'); return; }
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': click the portion of the target to '+(operation==='TRIM'?'remove':'extend')+'.');
      } else if (operation === 'OFFSET') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('OFFSET: enter a positive distance in the dynamic input field.');
      } else if (operation === 'ARRAY') {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.');
      } else {
        editSessionRef.current = {command:operation,stage:0,ids:selected};
        setStatus(operation+': specify '+(operation==='MIRROR'?'first point of mirror axis':'base point')+'.');
      }
      setDynamicEntry('');
      return;
    }
    const spec = resolveOcctCommand(input);
    if (spec) { setActiveTool(spec.id === 'rectangle' ? 'rect' : spec.id); return; }
    if (command === 'U' || command === 'UNDO') {
      const nextStore = undoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Undo completed.');
      } else setStatus('Nothing to undo.');
      return;
    }
    if (command === 'REDO') {
      const nextStore = redoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setSelectionVersion(value => value + 1);
        setStatus('Redo completed.');
      } else setStatus('Nothing to redo.');
      return;
    }
    if (command === 'PLOT') {
      const device=(args[0]||'PDF').toUpperCase();
      if(device!=='PDF'&&device!=='SVG'){setStatus('PLOT: choose PDF or SVG.');return;}
      try {
        const currentServices=documentStoreRef.current.services;
        const savedLayout=currentServices?(currentServices.layouts.find(item=>item.id===currentServices.activeLayoutId)??currentServices.layouts[0]):undefined;
        let layout=savedLayout??createDefaultCadPaperLayout();
        if(!savedLayout){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
          const all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(p=>p.x)):0,maxX=all.length?Math.max(...all.map(p=>p.x)):10;
          const minY=all.length?Math.min(...all.map(p=>p.y)):0,maxY=all.length?Math.max(...all.map(p=>p.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0);
          const width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          const viewport=layout.viewports[0];
          const scale=fitViewportScale(width,height,viewport.widthMm,viewport.heightMm);
          layout={...layout,viewports:[{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale}]};
        }
        const entities=toCadPlotEntities(shapesRef.current);
        const layerStyles=Object.fromEntries(Object.entries(layersRef.current).map(([name,style])=>[name,{visible:style.visible&&!style.frozen,plot:style.plot,color:style.color,lineWeightMm:style.lineWeightMm}]));
        let services=currentServices??{layouts:[],plotSettings:[],constraints:[],xrefs:[]};
        if(!savedLayout)services=upsertPaperLayout(services,layout);
        const savedSettings=services.plotSettings.find(item=>item.layoutId===layout.id);
        const options=args.slice(1).map(value=>value.toUpperCase());
        const settingsBase=savedSettings?{...savedSettings,device:device as 'PDF'|'SVG'}:createPlotSettings(layout,device as 'PDF'|'SVG');
        const settings={...settingsBase,monochrome:options.includes('MONOCHROME')?true:settingsBase.monochrome,lineweights:options.includes('NOLINEWEIGHTS')?false:settingsBase.lineweights,fitToPage:options.includes('FIT')?true:settingsBase.fitToPage};
        if(settings.fitToPage){
          const model=shapesRef.current.filter(shape=>!shape.id.startsWith('water-')),all=model.flatMap(shape=>shape.points);
          const minX=all.length?Math.min(...all.map(point=>point.x)):0,maxX=all.length?Math.max(...all.map(point=>point.x)):10;
          const minY=all.length?Math.min(...all.map(point=>point.y)):0,maxY=all.length?Math.max(...all.map(point=>point.y)):10;
          const radius=model.reduce((value,shape)=>Math.max(value,shape.radius??0),0),width=Math.max(maxX-minX+2*radius,0.1),height=Math.max(maxY-minY+2*radius,0.1);
          layout={...layout,viewports:layout.viewports.map((viewport,index)=>index===0?{...viewport,center:{x:(minX+maxX)/2,y:(minY+maxY)/2},scale:fitViewportScale(width,height,viewport.widthMm,viewport.heightMm)}:viewport)};
          services=upsertPaperLayout(services,layout);
        }
        services={...services,plotSettings:[...services.plotSettings.filter(item=>item.layoutId!==layout.id),settings]};
        documentStoreRef.current={...documentStoreRef.current,services};
        const bytes=device==='PDF'?renderCadLayoutPdf(layout,entities,settings,layerStyles):new TextEncoder().encode(renderCadLayoutSvg(layout,entities,settings,layerStyles));
        const mime=device==='PDF'?'application/pdf':'image/svg+xml';
        const blob=new Blob([bytes],{type:mime});
        const url=URL.createObjectURL(blob);
        const link=targetWindow.document.createElement('a');
        link.href=url;link.download='aquacad-'+layout.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+device.toLowerCase();
        targetWindow.document.body.appendChild(link);link.click();link.remove();
        targetWindow.setTimeout(()=>URL.revokeObjectURL(url),1500);
        onSave(documentStoreRef.current);
        setStatus('PLOT: '+device+' sheet exported at paper scale 1:1 ('+entities.length+' model entities).');
      } catch(error){setStatus('PLOT failed: '+(error instanceof Error?error.message:String(error)));}
      return;
    }
    if (command === 'QSAVE' || command === 'SAVE') { onSave(documentStoreRef.current); setStatus('Project save requested with OCCT document and edit history.'); return; }
    if (command === 'NEW') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('New drawing started; linked water-network geometry retained.'); return;
    }
    if (command === 'ERASE' || command === 'DELETE') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('Drawing entities cleared.'); return;
    }
    if ((command === 'ZOOM' || command === 'ZOOMEXTENTS') && ['E', 'A'].includes((args[0] || 'E').toUpperCase())) {
      const canvas = canvasRef.current;
      viewRef.current = fitViewToShapes(shapesRef.current as CanvasShape[], canvas?.clientWidth || 800, canvas?.clientHeight || 600);
      setStatus('Zoom extents applied.'); setSelectionVersion(value => value + 1); return;
    }
    if (command === 'POLYGON') {
      const sides=Number(args[0]);
      const centerMatch=(args[1]||'').match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
      const radius=Number(args[2]);
      const mode=(args[3]||'INSCRIBED').toUpperCase();
      if(!centerMatch||!['INSCRIBED','CIRCUMSCRIBED'].includes(mode)){
        setStatus('POLYGON: enter sides centre-x,centre-y radius [INSCRIBED|CIRCUMSCRIBED].');return;
      }
      try {
        const polygon=createRegularPolygon({x:Number(centerMatch[1]),y:Number(centerMatch[2])},radius,sides,mode.toLowerCase() as 'inscribed'|'circumscribed');
        publish([...shapesRef.current,{id:'occt-'+crypto.randomUUID(),type:'polyline',points:[...polygon.points],layer:activeLayerRef.current,closed:true}]);
        setStatus('Regular '+sides+'-sided '+mode.toLowerCase()+' polygon created in the active layer.');
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      return;
    }
    if (command === 'MEASURE' || command === 'DIST') {
      const parsePoint = (value: string): Occt2DPoint | null => {
        const match = value.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (!match) return null;
        const point = { x: Number(match[1]), y: Number(match[2]) };
        return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
      };
      const a=parsePoint(args[0]||''),b=parsePoint(args[1]||'');
      if(!a||!b){setStatus('MEASURE: enter two points as x,y x,y (metres).');return;}
      const result=measureDraftPoints(a,b);
      setStatus('Distance: '+result.distance.toFixed(4)+' m · ΔX '+result.deltaX.toFixed(4)+' m · ΔY '+result.deltaY.toFixed(4)+' m · Angle '+result.angleDegrees.toFixed(2)+'°');
      return;
    }
    if (command === 'AREA') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('AREA: select a closed rectangle, circle or closed polyline first.');return;}
      const areas=entities.map(entity=>calculateDraftArea(entity));
      if(areas.some(area=>area===null)){setStatus('AREA: selection contains an open or unsupported boundary.');return;}
      const total=(areas as number[]).reduce((sum,area)=>sum+area,0);
      setStatus('Area: '+total.toFixed(4)+' m² · '+entities.length+' closed object(s).');
      return;
    }
    if (command === 'LIST') {
      const entities=shapesRef.current.filter(shape=>selected.includes(shape.id));
      if(!entities.length){setStatus('LIST: select drawing objects first.');return;}
      setStatus(entities.map(entity=>entity.type.toUpperCase()+' · layer '+entity.layer+' · '+entity.points.length+' point(s) · '+calculateDraftLength(entity).toFixed(3)+' m').join(' | '));
      return;
    }
    setStatus(definition
      ? definition.label + ': registered command workflow; OCCT operation is not implemented yet.'
      : 'Unknown command: ' + name);
  }, [onSave, onShapesChange, publish, setActiveTool]);

  useEffect(() => {
    let cancelled = false;
    setStatus('Initializing Open CASCADE WebAssembly kernel…');
    void getOcctWorker().then(() => {
      if (!cancelled) {
        setKernelReady(true);
        setStatus('OCCT kernel ready; 2D drafting commands are available.');
      }
    }).catch(error => {
      if (!cancelled) setStatus('OCCT worker initialization failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const handleShortcut=(event:KeyboardEvent,syncParent:boolean)=>{
      if(event.target instanceof HTMLCanvasElement) return;
      if(event.key==='F8'){
        event.preventDefault();event.stopPropagation();
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else if(event.key==='F10'){
        event.preventDefault();event.stopPropagation();
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        if(syncParent) targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
    };
    const inViewport=(event:KeyboardEvent)=>handleShortcut(event,true);
    const inHostPage=(event:KeyboardEvent)=>handleShortcut(event,false);
    targetWindow.addEventListener('keydown',inViewport,true);
    if(targetWindow!==window) window.addEventListener('keydown',inHostPage,true);
    return ()=>{
      targetWindow.removeEventListener('keydown',inViewport,true);
      if(targetWindow!==window) window.removeEventListener('keydown',inHostPage,true);
    };
  },[targetWindow,orthoEnabled,polarEnabled]);

  useEffect(() => {
    const host=targetWindow as Window & {
      __AQUACAD_OCCT_EXECUTE__?: (command:string)=>void;
      __AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void;
    };
    const executeFromHost=(command:string)=>execute(command);
    const pointerFromHost=(phase:string,x:number,y:number,button=0,deltaY=0,modifiers:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean}={})=>{
      const canvas=canvasRef.current;if(!canvas)return;
      const rect=canvas.getBoundingClientRect();
      const event={
        clientX:rect.left+Math.max(0,Math.min(1,x))*rect.width,
        clientY:rect.top+Math.max(0,Math.min(1,y))*rect.height,
        button,pointerId:1,currentTarget:canvas,deltaY,shiftKey:Boolean(modifiers.shiftKey),ctrlKey:Boolean(modifiers.ctrlKey),altKey:Boolean(modifiers.altKey),metaKey:Boolean(modifiers.metaKey),
        preventDefault:()=>{},stopPropagation:()=>{},
      };
      if(phase==='pointerdown') nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointermove') nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
      else if(phase==='pointerup') nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
      else if(phase==='pointercancel') nativeCanvasHandlersRef.current.pointerCancel();
      else if(phase==='wheel') nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    };
    host.__AQUACAD_OCCT_EXECUTE__=executeFromHost;
    host.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const parentHost=targetWindow.parent as Window & {__AQUACAD_OCCT_POINTER__?: (phase:string,x:number,y:number,button?:number,deltaY?:number,modifiers?:{shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean})=>void};
    parentHost.__AQUACAD_OCCT_POINTER__=pointerFromHost;
    const listener = (event: MessageEvent) => {
      if (event.origin !== targetWindow.location.origin) return;
      const data = event.data;
      if (data?.type === 'AQUACAD_CADCRAFT_COMMAND') { const commandText=String(data.text||''); execute(commandText); }
      if (data?.type === 'AQUACAD_ENGINE_SYNC' && Array.isArray(data.shapes)) {
        const incoming = data.shapes as Shape[];
        // The parent broadcasts after every viewport edit. Do not reset the
        // transaction history when the incoming document is byte-for-byte the
        // same drawing; doing so would silently disable Undo/Redo after save sync.
        const stableDocumentKey=(items:Shape[])=>JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)));
        const currentDrawing=shapesRef.current.filter(shape=>!shape.id.startsWith('water-'));
        const incomingDrawing=incoming.filter(shape=>!shape.id.startsWith('water-'));
        const documentChanged=stableDocumentKey(incoming)!==stableDocumentKey(shapesRef.current);
        const drawingChanged=stableDocumentKey(incomingDrawing)!==stableDocumentKey(currentDrawing);
        if (documentChanged) {
          shapesRef.current = incoming;
          documentStoreRef.current = createOcct2DDocumentStore(incoming);
        }
        if (typeof data.currentLayer === 'string' && data.currentLayer.trim()) activeLayerRef.current = data.currentLayer;
        if (Array.isArray(data.layers)) {
          const nextLayers:Record<string,LayerStyle>={};
          for (const item of data.layers as Array<{name?:string;visible?:boolean;locked?:boolean;color?:string;lineType?:string;lineWeightMm?:number;transparency?:number;plot?:boolean;frozen?:boolean}>) {
            const name=String(item.name||'').trim(); if(!name) continue;
            const base=defaultLayerStyle();
            const lineTypes=['CONTINUOUS','DASHED','CENTER','HIDDEN','PHANTOM'];
            const lineType=lineTypes.includes(String(item.lineType||'').toUpperCase())?String(item.lineType).toUpperCase() as LayerStyle['lineType']:'CONTINUOUS';
            nextLayers[name]={visible:item.visible!==false,locked:Boolean(item.locked),color:/^#[0-9a-f]{6}$/i.test(String(item.color||''))?String(item.color):base.color,lineType,lineWeightMm:Number.isFinite(item.lineWeightMm)?Math.max(0,Math.min(2.11,Number(item.lineWeightMm))):base.lineWeightMm,transparency:Number.isFinite(item.transparency)?Math.max(0,Math.min(90,Number(item.transparency))):0,plot:item.plot!==false,frozen:Boolean(item.frozen)};
          }
          layersRef.current={...nextLayers,'0':nextLayers['0']??defaultLayerStyle()};
          setLayerVersion(value=>value+1);
        }
        if (Array.isArray(data.selectedIds)) {
          selectedIdsRef.current = new Set(data.selectedIds.filter((id: unknown): id is string => typeof id === 'string'));
          setSelectionVersion(value => value + 1);
        }
        const settings = data.settings || {};
        if (typeof settings.GRID === 'boolean') setGridVisible(settings.GRID);
        if (typeof settings.OSNAP === 'boolean') setObjectSnapEnabled(settings.OSNAP);
        if (typeof settings.SNAP === 'boolean') setGridSnapEnabled(settings.SNAP);
        if (typeof settings.ORTHO === 'boolean') setOrthoEnabled(settings.ORTHO);
        if (typeof settings.POLAR === 'boolean') setPolarEnabled(settings.POLAR);
        // Parent-to-viewport synchronization is often repeated after parent renders.
        // Only publish back when the actual user drawing changed; otherwise this
        // callback creates a new parent array, retriggers AQUACAD_ENGINE_SYNC and
        // can enter a React update-depth loop that blocks command dispatch.
        if (drawingChanged) onShapesChange(incomingDrawing);
      }
      if (data?.type === 'AQUACAD_SETTING') {
        if (data.key === 'GRID') { setGridVisible(Boolean(data.value)); setStatus(data.value ? 'Grid enabled.' : 'Grid hidden.'); }
        if (data.key === 'OSNAP') setObjectSnapEnabled(Boolean(data.value));
        if (data.key === 'SNAP') setGridSnapEnabled(Boolean(data.value));
        if (data.key === 'ORTHO') setOrthoEnabled(Boolean(data.value));
        if (data.key === 'POLAR') setPolarEnabled(Boolean(data.value));
        if (data.key === 'DYNINPUT') setDynamicInputEnabled(Boolean(data.value));
      }
    };
    targetWindow.addEventListener('message', listener);
    // Listener registration must not reset the active command prompt/status.
    return () => { targetWindow.removeEventListener('message', listener); if(host.__AQUACAD_OCCT_EXECUTE__===executeFromHost) delete host.__AQUACAD_OCCT_EXECUTE__; if(host.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete host.__AQUACAD_OCCT_POINTER__; if(parentHost.__AQUACAD_OCCT_POINTER__===pointerFromHost) delete parentHost.__AQUACAD_OCCT_POINTER__; };
  }, [execute, onShapesChange, targetWindow]);

  // Keep the OCCT model/document in sync when the host imports or replaces
  // drawing entities (for example, from DXF), while avoiding duplicate history
  // entries for changes already committed by this viewport.
  useEffect(() => {
    const current = shapesRef.current.filter(shape => !shape.id.startsWith('water-'));
    if (JSON.stringify(current) === JSON.stringify(initialShapes)) return;
    const waterEntities = shapesRef.current.filter(shape => shape.id.startsWith('water-'));
    const next = [...waterEntities, ...initialShapes];
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, initialShapes);
    shapesRef.current = next;
    selectedIdsRef.current = new Set([...selectedIdsRef.current].filter(id => next.some(shape => shape.id === id)));
    setSelectionVersion(value => value + 1);
    render();
  }, [initialShapes]);

  useEffect(() => {
    let cancelled = false;
    let nextRelease: (() => Promise<void>) | null = null;
    const entities = shapesRef.current.filter(shape => layersRef.current[shape.layer]?.visible !== false).map(toOcctEntity).filter((item): item is Occt2DEntity => item !== null);
    if (!entities.length) {
      pathsRef.current = [];
      setGeometryReady(true);
      void geometryReleaseRef.current?.();
      geometryReleaseRef.current = null;
      return;
    }
    setGeometryReady(false);
    void buildOcct2DGeometry(entities).then(async geometry => {
      if (cancelled) { await geometry.release(); return; }
      nextRelease = geometry.release;
      const previous = geometryReleaseRef.current;
      geometryReleaseRef.current = geometry.release;
      pathsRef.current = geometry.edgePaths.map(path => [...path]);
      setGeometryReady(true);
      if (previous) await previous();
      // A geometry rebuild can finish after a user command. Do not overwrite
      // the command's completion/prompt status with this background diagnostic.
    }).catch(error => {
      if (!cancelled) setStatus('OCCT geometry error: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; void nextRelease; };
  }, [initialShapes, layerVersion]);

  const worldToScreen = (point: Occt2DPoint, width: number, height: number) => worldToCanvas(point, width, height, viewRef.current);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#85898D'; ctx.fillRect(0, 0, width, height);
    const topLeft = canvasToWorld({ x: 0, y: 0 }, width, height, viewRef.current);
    const bottomRight = canvasToWorld({ x: width, y: height }, width, height, viewRef.current);
    const lowerX = Math.min(topLeft.x, bottomRight.x), upperX = Math.max(topLeft.x, bottomRight.x);
    const lowerY = Math.min(topLeft.y, bottomRight.y), upperY = Math.max(topLeft.y, bottomRight.y);
    const grid = adaptiveGrid(viewRef.current.scale);
    const drawGrid = (step: number, color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      const startX = Math.floor(lowerX / step) * step, endX = Math.ceil(upperX / step) * step;
      const startY = Math.floor(lowerY / step) * step, endY = Math.ceil(upperY / step) * step;
      for (let x = startX, count = 0; x <= endX && count < 600; x += step, count++) {
        const sx = worldToScreen({ x, y: 0 }, width, height).x; ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
      }
      for (let y = startY, count = 0; y <= endY && count < 600; y += step, count++) {
        const sy = worldToScreen({ x: 0, y }, width, height).y; ctx.moveTo(0, sy); ctx.lineTo(width, sy);
      }
      ctx.stroke();
    };
    if (gridVisible) {
      drawGrid(grid.minor, '#AEB6BC', 0.55);
      drawGrid(grid.major, '#D5D9DC', 1);
    }
    const origin = worldToScreen({ x: 0, y: 0 }, width, height);
    ctx.strokeStyle = '#D65A5A'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(width, origin.y); ctx.stroke();
    ctx.strokeStyle = '#4A9B74'; ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, height); ctx.stroke();
    ctx.strokeStyle = '#152C3A'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    for (const path of pathsRef.current) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(path[0], width, height); ctx.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) { const point = worldToScreen(path[i], width, height); ctx.lineTo(point.x, point.y); }
      ctx.stroke();
    }
    for (const shape of shapesRef.current) {
      const layerStyle=layersRef.current[shape.layer];
      if (layerStyle?.visible === false || layerStyle?.frozen) continue;
      const selected = selectedIdsRef.current.has(shape.id);
      ctx.save();
      ctx.strokeStyle = selected ? '#FFB000' : (layersRef.current[shape.layer]?.color || '#152C3A');
      ctx.lineWidth = selected ? 2.6 : cadLayerStrokeWidth(layerStyle?.lineWeightMm ?? 0.18);
      ctx.globalAlpha = selected ? 1 : cadLayerOpacity(layerStyle?.transparency ?? 0);
      ctx.setLineDash(selected ? [] : cadLayerDashPattern(layerStyle?.lineType ?? 'CONTINUOUS',viewRef.current.scale));
      ctx.beginPath();
      if (shape.type === 'circle' && shape.points[0] && Number.isFinite(shape.radius) && (shape.radius ?? 0) > 0) {
        const center = worldToScreen(shape.points[0], width, height);
        ctx.arc(center.x, center.y, (shape.radius ?? 0) * viewRef.current.scale, 0, Math.PI * 2);
      } else if (shape.type === 'polyline' && shape.ellipse) {
        const center = worldToScreen(shape.ellipse.center, width, height);
        ctx.ellipse(center.x, center.y,
          shape.ellipse.majorRadius * viewRef.current.scale,
          shape.ellipse.minorRadius * viewRef.current.scale,
          -shape.ellipse.rotationRad, 0, Math.PI * 2);
      } else {
        const points = shape.type === 'rect' && shape.points.length >= 2
          ? [shape.points[0], { x: shape.points[1].x, y: shape.points[0].y }, shape.points[1], { x: shape.points[0].x, y: shape.points[1].y }, shape.points[0]]
          : shape.points;
        points.forEach((point, index) => {
          const screen = worldToScreen(point, width, height);
          if (index === 0) ctx.moveTo(screen.x, screen.y);
          else ctx.lineTo(screen.x, screen.y);
        });
        if (shape.type === 'polyline' && shape.closed && points.length > 2) ctx.closePath();
      }
      ctx.stroke();
      if(shape.hatch&&(shape.type==='circle'||shape.type==='rect'||(shape.type==='polyline'&&shape.closed))){
        ctx.save();ctx.clip();
        if(shape.hatch.pattern==='SOLID'){ctx.fillStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.28;ctx.fill();}
        else{
          const spacing=Math.max(3,Math.min(200,shape.hatch.scale*12*viewRef.current.scale));
          const diagonal=Math.hypot(width,height),centerX=width/2,centerY=height/2;
          ctx.translate(centerX,centerY);ctx.rotate(-shape.hatch.angle*Math.PI/180);
          ctx.strokeStyle=layerStyle?.color??'#152C3A';ctx.globalAlpha=cadLayerOpacity(layerStyle?.transparency??0)*0.75;ctx.lineWidth=0.8;ctx.setLineDash([]);
          const families=shape.hatch.pattern==='ANSI32'?2:shape.hatch.pattern==='ANSI33'?3:1;
          for(let family=0;family<families;family++){
            const offset=family*spacing/families;
            for(let y=-diagonal;y<=diagonal;y+=spacing){ctx.beginPath();ctx.moveTo(-diagonal,y+offset);ctx.lineTo(diagonal,y+offset);ctx.stroke();}
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    // Selected entities expose AutoCAD-style square grips. These are screen-space
    // controls; geometry remains in drawing units and is committed through publish().
    for(const shape of shapesRef.current){
      if(!selectedIdsRef.current.has(shape.id))continue;
      for(const grip of getEntityGrips(shape as CanvasShape)){
        const p=grip.point,screen=worldToScreen(p,width,height);
        ctx.save();ctx.fillStyle=gripDragRef.current?.shapeId===shape.id&&gripDragRef.current.grip.id===grip.id?'#FFB000':'#FFFFFF';
        ctx.strokeStyle='#1769AA';ctx.lineWidth=1.25;ctx.fillRect(screen.x-4,screen.y-4,8,8);ctx.strokeRect(screen.x-4,screen.y-4,8,8);ctx.restore();
      }
    }
    const selection = selectionDragRef.current;
    if (selection) {
      const a = worldToScreen(selection.start, width, height), b = worldToScreen(selection.end, width, height);
      const leftToRight = selection.end.x >= selection.start.x;
      ctx.save(); ctx.fillStyle = leftToRight ? '#4A90E222' : '#20A07022';
      ctx.strokeStyle = leftToRight ? '#4A90E2' : '#20A070'; ctx.lineWidth = 1; ctx.setLineDash([5, 3]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
    }
    const snap = snapRef.current;
    if (snap) {
      const p = worldToScreen(snap.point, width, height);
      ctx.save(); ctx.strokeStyle = '#E33E32'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y); ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9); ctx.stroke(); ctx.restore();
    }
    const commandSession = commandSessionRef.current;
    const aquaSession = aquaSessionRef.current;
    const cursor = cursorWorldRef.current;
    if (aquaSession && cursor) {
      const values = aquaSession.values;
      const accepted = Object.values(values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const preview = [...accepted, cursor];
      const first = accepted[0];
      const activePrompt=aquaSession.command.steps[aquaSession.stepIndex];
      const rectangleDistancePrompt=aquaSession.command.id==='rectangle'&&activePrompt?.kind==='distance'&&(aquaSession.stepIndex===1||aquaSession.stepIndex===2);
      if (first && (activePrompt?.kind === 'point' || (activePrompt?.kind === 'distance' && ['circle','rectangle','polygon','ellipse','text','insert','scale'].includes(aquaSession.command.id)) || (activePrompt?.kind === 'text' && ['text','leader'].includes(aquaSession.command.id)))) {
        const a = worldToScreen(first, width, height);
        const rawB = worldToScreen(cursor, width, height);
        const rectangleLength=Number(aquaSession.values.length);
        const b = aquaSession.command.id==='rectangle'&&aquaSession.stepIndex===2&&Number.isFinite(rectangleLength)
          ? worldToScreen({x:first.x+rectangleLength,y:first.y+Math.abs(cursor.y-first.y)},width,height)
          : rawB;
        ctx.save();
        ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
        if (['line','polyline','spline','fence','lasso'].includes(aquaSession.command.id)) {
          preview.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
        } else if (aquaSession.command.id === 'rectangle') {
          ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
        } else if (aquaSession.command.id === 'circle') {
          ctx.arc(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),0,Math.PI*2);
        } else if (aquaSession.command.id === 'ellipse') {
          const axisStart=aquaSession.values.axisStart as {x:number;y:number}|undefined;
          const axisEnd=aquaSession.values.axisEnd as {x:number;y:number}|undefined;
          if(axisStart&&axisEnd){
            const center={x:(axisStart.x+axisEnd.x)/2,y:(axisStart.y+axisEnd.y)/2};
            const major=Math.hypot(axisEnd.x-axisStart.x,axisEnd.y-axisStart.y)/2;
            const minor=Math.hypot(cursor.x-center.x,cursor.y-center.y);
            const cp=worldToScreen(center,width,height);
            ctx.ellipse(cp.x,cp.y,major*viewRef.current.scale,minor*viewRef.current.scale,-Math.atan2(axisEnd.y-axisStart.y,axisEnd.x-axisStart.x),0,Math.PI*2);
          } else {
            ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);
          }
        } else if (aquaSession.command.id === 'polygon') {
          const sides=Number(aquaSession.values.sides);
          const radius=Math.hypot(cursor.x-first.x,cursor.y-first.y);
          if(Number.isInteger(sides)&&sides>=3&&sides<=1000&&radius>0){
            const mode=String(aquaSession.values.mode??'INSCRIBED').toUpperCase();
            const vertexRadius=mode==='CIRCUMSCRIBED'?radius/Math.cos(Math.PI/sides):radius;
            const offset=mode==='CIRCUMSCRIBED'?-Math.PI/sides:0;
            for(let index=0;index<sides;index++){
              const angle=offset+index*2*Math.PI/sides;
              const p=worldToScreen({x:first.x+vertexRadius*Math.cos(angle),y:first.y+vertexRadius*Math.sin(angle)},width,height);
              if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
            }
            ctx.closePath();
          }
        } else if (aquaSession.command.id === 'arc') {
          const start=aquaSession.values.start as {x:number;y:number}|undefined;
          const through=aquaSession.values.through as {x:number;y:number}|undefined;
          if(start&&through){
            const determinant=2*(start.x*(through.y-cursor.y)+through.x*(cursor.y-start.y)+cursor.x*(start.y-through.y));
            if(Math.abs(determinant)>1e-10){
              const aa=start.x*start.x+start.y*start.y,bb=through.x*through.x+through.y*through.y,cc=cursor.x*cursor.x+cursor.y*cursor.y;
              const center={x:(aa*(through.y-cursor.y)+bb*(cursor.y-start.y)+cc*(start.y-through.y))/determinant,y:(aa*(cursor.x-through.x)+bb*(start.x-cursor.x)+cc*(through.x-start.x))/determinant};
              const radius=Math.hypot(start.x-center.x,start.y-center.y);
              const a0=Math.atan2(start.y-center.y,start.x-center.x),am=Math.atan2(through.y-center.y,through.x-center.x),a1=Math.atan2(cursor.y-center.y,cursor.x-center.x);
              const ccw=(from:number,to:number)=>(to-from+Math.PI*2)%(Math.PI*2);
              const total=ccw(a0,a1),throughSweep=ccw(a0,am),direction=throughSweep<=total?1:-1,sweep=direction===1?total:ccw(a1,a0);
              for(let index=0;index<=32;index++){
                const angle=a0+direction*sweep*index/32,p=worldToScreen({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)},width,height);
                if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
              }
            } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
          } else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'leader') {
          const arrow=aquaSession.values.arrow as {x:number;y:number}|undefined;
          if(arrow){const p=worldToScreen(arrow,width,height);ctx.moveTo(p.x,p.y);ctx.lineTo(rawB.x,rawB.y);}
          else {ctx.moveTo(a.x,a.y);ctx.lineTo(rawB.x,rawB.y);}
        } else if (aquaSession.command.id === 'point') {
          ctx.moveTo(a.x-5,a.y);ctx.lineTo(a.x+5,a.y);ctx.moveTo(a.x,a.y-5);ctx.lineTo(a.x,a.y+5);
        } else if (aquaSession.command.id === 'dimlinear' || aquaSession.command.id === 'dimaligned') {
          const firstPoint=aquaSession.values.first as {x:number;y:number}|undefined;
          const secondPoint=aquaSession.values.second as {x:number;y:number}|undefined;
          if(firstPoint&&secondPoint){const p1=worldToScreen(firstPoint,width,height),p2=worldToScreen(secondPoint,width,height);ctx.moveTo(p1.x,p1.y);ctx.lineTo(rawB.x,rawB.y);ctx.moveTo(p2.x,p2.y);ctx.lineTo(rawB.x,rawB.y);}
        }
        ctx.stroke();
        if(aquaSession.command.id==='text'){
          const location=aquaSession.values.location as {x:number;y:number}|undefined;
          const textHeight=Number(aquaSession.values.height);
          if(location&&textHeight>0){const p=worldToScreen(location,width,height);ctx.setLineDash([]);ctx.font=Math.max(10,textHeight*viewRef.current.scale)+'px Arial';ctx.fillStyle='#F5A623';ctx.fillText('Text',p.x,p.y);}
        }
        ctx.restore();
      }

      // Ghost geometry for cursor-driven edit stages. Source entities remain
      // untouched until the confirming click advances and commits the command.
      const editId=aquaSession.command.id;
      const editStep=aquaSession.command.steps[aquaSession.stepIndex];
      const selectedValue=aquaSession.values.selection;
      const selectedIds=Array.isArray(selectedValue)?selectedValue as readonly string[]:[];
      const baseValue=aquaSession.values.base as {x:number;y:number}|undefined;
      const axisValue=aquaSession.values.axisStart as {x:number;y:number}|undefined;
      const pointStage=editStep?.kind==='point';
      const distanceStage=editStep?.kind==='distance';
      const angleStage=editStep?.kind==='angle';
      const selectedShapes=shapesRef.current.filter(shape=>selectedIds.includes(shape.id));
      let ghostShapes:Shape[]=[];
      if(selectedShapes.length&&['move','copy','rotate','scale','stretch','mirror'].includes(editId)){
        if((editId==='move'||editId==='copy'||editId==='stretch')&&pointStage&&baseValue){
          const dx=cursor.x-baseValue.x,dy=cursor.y-baseValue.y;
          if(editId==='stretch'){
            const all=selectedShapes.flatMap(shape=>shape.points);
            if(all.length){
              const bounds={minX:Math.min(...all.map(p=>p.x)),minY:Math.min(...all.map(p=>p.y)),maxX:Math.max(...all.map(p=>p.x)),maxY:Math.max(...all.map(p=>p.y))};
              ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>p.x>=bounds.minX&&p.x<=bounds.maxX&&p.y>=bounds.minY&&p.y<=bounds.maxY?{x:p.x+dx,y:p.y+dy}:p)}));
            }
          } else ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:p.x+dx,y:p.y+dy}))}));
        } else if(editId==='rotate'&&angleStage&&baseValue){
          const angle=Math.atan2(cursor.y-baseValue.y,cursor.x-baseValue.x),cos=Math.cos(angle),sin=Math.sin(angle);
          ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-baseValue.x,y=p.y-baseValue.y;return{x:baseValue.x+x*cos-y*sin,y:baseValue.y+x*sin+y*cos};})}));
        } else if(editId==='scale'&&distanceStage&&baseValue){
          const factor=Math.hypot(cursor.x-baseValue.x,cursor.y-baseValue.y);
          if(factor>1e-9)ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>({x:baseValue.x+(p.x-baseValue.x)*factor,y:baseValue.y+(p.y-baseValue.y)*factor})),...(shape.radius!==undefined?{radius:shape.radius*factor}:{})}));
        } else if(editId==='mirror'&&pointStage&&axisValue){
          const dx=cursor.x-axisValue.x,dy=cursor.y-axisValue.y,len=Math.hypot(dx,dy);
          if(len>1e-9){const ux=dx/len,uy=dy/len;ghostShapes=selectedShapes.map(shape=>({...shape,points:shape.points.map(p=>{const x=p.x-axisValue.x,y=p.y-axisValue.y,dot=x*ux+y*uy;return{x:axisValue.x+2*dot*ux-x,y:axisValue.y+2*dot*uy-y};})}));}
        }
      }
      if(ghostShapes.length){
        ctx.save();ctx.strokeStyle='#F5A623';ctx.lineWidth=1.6;ctx.setLineDash([5,4]);
        for(const shape of ghostShapes){
          ctx.beginPath();
          if(shape.type==='circle'&&shape.points[0]&&(shape.radius??0)>0){
            const center=worldToScreen(shape.points[0],width,height);ctx.arc(center.x,center.y,(shape.radius??0)*viewRef.current.scale,0,Math.PI*2);
          }else if(shape.type==='polyline'&&shape.ellipse){
            const center=worldToScreen(shape.ellipse.center,width,height);
            ctx.ellipse(center.x,center.y,shape.ellipse.majorRadius*viewRef.current.scale,shape.ellipse.minorRadius*viewRef.current.scale,-shape.ellipse.rotationRad,0,Math.PI*2);
          }else{
            const points=shape.type==='rect'&&shape.points.length>=2?[shape.points[0],{x:shape.points[1].x,y:shape.points[0].y},shape.points[1],{x:shape.points[0].x,y:shape.points[1].y},shape.points[0]]:shape.points;
            points.forEach((point,index)=>{const p=worldToScreen(point,width,height);if(index===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
            if(shape.type==='polyline'&&shape.closed)ctx.closePath();
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (commandSession && cursor && commandSession.points.length > 0 && commandSession.command !== 'select') {
      const first = commandSession.points[0];
      const a = worldToScreen(first, width, height);
      const b = worldToScreen(cursor, width, height);
      ctx.save();
      ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      if (commandSession.command === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      else if (commandSession.command === 'rectangle') { ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); }
      else if (commandSession.command === 'circle') { ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2); }
      ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = '#1B2832'; ctx.font = '12px Arial'; ctx.fillText(geometryReady ? 'OCCT geometry ready' : 'Building OCCT geometry…', 12, height - 12);
  }, [geometryReady, gridVisible, selectionVersion, layerVersion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [render]);

  useEffect(() => () => { void geometryReleaseRef.current?.(); }, []);

  const screenToWorld = (x: number, y: number): Occt2DPoint => {
    const canvas = canvasRef.current!;
    return canvasToWorld({ x, y }, canvas.clientWidth, canvas.clientHeight, viewRef.current);
  };

  const pointerCanvasPoint = (event: { clientX:number; clientY:number }): Occt2DPoint => {
    const canvas=canvasRef.current!; return clientToCanvas(event.clientX,event.clientY,canvas.getBoundingClientRect());
  };

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button === 1 || event.button === 2 || (event.button === 0 && panModeRef.current)) {
      panRef.current = { x: viewRef.current.ox, y: viewRef.current.oy, dragging: true, lastX: event.clientX, lastY: event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic shell-forwarded pointers do not own a browser pointer capture. */ } return;
    }
    if (event.button !== 0) return;
    if(!aquaSessionRef.current&&!editSessionRef.current&&toolRef.current==='select'){
      const canvasPoint=pointerCanvasPoint(event),scale=viewRef.current.scale;
      let nearest:{shapeId:string;grip:CadGrip;point:Occt2DPoint;distance:number}|null=null;
      for(const shape of shapesRef.current){
        if(!selectedIdsRef.current.has(shape.id))continue;
        if((documentStoreRef.current.services?.xrefs??[]).some(xref=>xref.locked&&shape.id.startsWith(xref.id+':')))continue;
        for(const grip of getEntityGrips(shape as CanvasShape)){
          const screen=worldToCanvas(grip.point,canvasRef.current!.clientWidth,canvasRef.current!.clientHeight,viewRef.current);
          const d=Math.hypot(screen.x-canvasPoint.x,screen.y-canvasPoint.y);
          if(d<=9&&(!nearest||d<nearest.distance))nearest={shapeId:shape.id,grip,point:grip.point,distance:d};
        }
      }
      if(nearest){
        gripDragRef.current={shapeId:nearest.shapeId,grip:nearest.grip,point:nearest.point};
        try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* forwarded pointer */}
        setStatus('Grip: drag the selected geometry handle to edit it.');
        render();return;
      }
    }
    // A command-owned click must not leave a prior selection gesture pending.
    // pointerUp consumes selectionDragRef unconditionally, so stale state here
    // can overwrite MOVE/TRIM command completion with a SELECT result.
    selectionDragRef.current = null;
    canvasRef.current?.focus();
    const canvasPoint = pointerCanvasPoint(event);
    let point = screenToWorld(canvasPoint.x, canvasPoint.y);
    cursorWorldRef.current = point; setCursorReadout(point);
    const drawingSession = aquaSessionRef.current;
    const stepDefinition = drawingSession?.command.steps[drawingSession.stepIndex];
    // Selection stages must use the normal pick/window-selection path. Once
    // the interpreter advances to a point/distance stage, its active command
    // owns the canvas click even when its category is "select" (e.g. MOVE,
    // COPY and TRIM). Routing by category here silently drops those picks.
    if (drawingSession && stepDefinition?.kind !== 'selection') {
      const pointValues = Object.values(drawingSession.values).flatMap(value => Array.isArray(value) ? value : [value])
        .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value);
      const previous = pointValues[pointValues.length - 1];
      const distanceOrigin = (() => {
        if (stepDefinition?.kind !== 'distance') return null;
        const values = drawingSession.values;
        if (drawingSession.command.id === 'circle' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'rectangle' && (stepDefinition.key === 'length' || stepDefinition.key === 'width')) return values.corner as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'polygon' && stepDefinition.key === 'radius') return values.center as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'text' && stepDefinition.key === 'height') return values.location as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'insert' && stepDefinition.key === 'scale') return values.insertion as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'scale' && stepDefinition.key === 'factor') return values.base as {x:number;y:number} | undefined;
        if (drawingSession.command.id === 'ellipse' && stepDefinition.key === 'otherAxis') {
          const a = values.axisStart as {x:number;y:number} | undefined;
          const b = values.axisEnd as {x:number;y:number} | undefined;
          return a && b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2} : null;
        }
        return null;
      })();
      const angleOrigin = stepDefinition?.kind === 'angle'
        ? drawingSession.command.id === 'rotate'
          ? drawingSession.values.base as {x:number;y:number} | undefined
          : drawingSession.command.id === 'insert'
            ? drawingSession.values.insertion as {x:number;y:number} | undefined
            : null
        : null;
      if (stepDefinition?.kind === 'point' || (stepDefinition?.kind === 'distance' && distanceOrigin) || (stepDefinition?.kind === 'angle' && angleOrigin)) {
        const tracked = previous ? constrainPoint(previous, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(tracked, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, previous) : null;
        if (nearest) point = nearest.point;
        else {
          if (gridSnapEnabled && stepDefinition.kind === 'point') {
            const step = adaptiveGrid(viewRef.current.scale).minor;
            point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step };
          }
          if (previous && stepDefinition.kind === 'point') point = constrainPoint(previous, point, orthoEnabled, polarEnabled);
        }
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
        cursorWorldRef.current = point;
        setCursorReadout(point);
        if (stepDefinition.kind === 'distance') {
          const origin = distanceOrigin as { x:number; y:number } | null;
          if (!origin) { setStatus('Specify the reference point before selecting a distance.'); return; }
          // A click supplies the measured distance for anchored prompts; numeric
          // input remains available for exact values and distance-first commands.
          const measured = drawingSession.command.id === 'rectangle' && stepDefinition.key === 'width'
            ? Math.abs(point.y-origin.y)
            : Math.hypot(point.x-origin.x,point.y-origin.y);
          advanceDrawingCommand(String(measured));
        } else if (stepDefinition.kind === 'angle') {
          const origin = angleOrigin as {x:number;y:number};
          const angle = Math.atan2(point.y-origin.y,point.x-origin.x) * 180 / Math.PI;
          advanceDrawingCommand(String(angle));
        } else {
          advanceDrawingCommand(point.x + ',' + point.y);
        }
        render();
        return;
      }
    }
    const edit = editSessionRef.current;
    if (edit) {
      if (edit.command==='RECTANGLE-WIDTH') { setStatus('RECTANGLE: enter the width in the dynamic input field.'); render(); return; }
      if (edit.command === 'TRIM' || edit.command === 'EXTEND') {
        const boundary = shapesRef.current.find(shape=>shape.id===edit.ids[0]);
        const target = shapesRef.current.find(shape=>shape.id===edit.ids[1]);
        if (!boundary || !target) { editSessionRef.current=null; setStatus('Edit selection changed; command cancelled.'); return; }
        try {
          const changed = edit.command==='TRIM' ? trimDraftLine(target,boundary,point) : extendDraftLineToBoundary(target,boundary);
          const next = shapesRef.current.filter(shape=>shape.id!==target.id);
          if (changed) next.push({...changed,points:[...changed.points]} as Shape);
          publish(next); editSessionRef.current=null; setStatus(edit.command+' completed through OCCT drawing edit transaction.');
        } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
        render(); return;
      }
      if (edit.command === 'OFFSET') {
        if (edit.stage===1) {
          const source=shapesRef.current.find(shape=>shape.id===edit.ids[0]);
          if (!source) {editSessionRef.current=null;setStatus('Offset source no longer exists.');return;}
          try { const created=offsetDraftLine(source,edit.distance??0,point,()=> 'occt-'+crypto.randomUUID()); publish([...shapesRef.current,{...created,points:[...created.points]} as Shape]); editSessionRef.current=null;setStatus('OFFSET completed.'); }
          catch(error){setStatus(error instanceof Error?error.message:String(error));}
          render();return;
        }
      } else if (edit.command === 'ARRAY') {
        setStatus('ARRAY: enter rows,columns,row-spacing,column-spacing in the dynamic input field.'); render(); return;
      } else if (edit.command==='MOVE'||edit.command==='COPY'||edit.command==='MIRROR'||edit.command==='STRETCH') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point,axisStart:point}; setStatus(edit.command+': specify destination point.'); render(); return; }
        try {
          const dx=point.x-(edit.base?.x??0),dy=point.y-(edit.base?.y??0);
          const selectedEntities=shapesRef.current.filter(shape=>edit.ids.includes(shape.id));
          const allPoints=selectedEntities.flatMap(shape=>shape.points);
          const window=allPoints.length?{minX:Math.min(...allPoints.map(p=>p.x)),minY:Math.min(...allPoints.map(p=>p.y)),maxX:Math.max(...allPoints.map(p=>p.x)),maxY:Math.max(...allPoints.map(p=>p.y))}:{minX:0,minY:0,maxX:0,maxY:0};
          const next = edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : edit.command==='COPY'
              ? copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID())
              : edit.command==='STRETCH'
                ? stretchDraftEntities(shapesRef.current,edit.ids,window,dx,dy)
                : mirrorDraftEntities(shapesRef.current,edit.ids,edit.axisStart??edit.base??point,point);
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      } else if (edit.command==='ROTATE'||edit.command==='SCALE') {
        if (edit.stage===0) { editSessionRef.current={...edit,stage:1,base:point}; setStatus(edit.command+': enter '+(edit.command==='ROTATE'?'rotation angle in degrees':'scale factor')+'.'); render(); return; }
        setStatus(edit.command+': enter the numeric value in the dynamic input field.'); render(); return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) { setStatus('OFFSET: enter distance before selecting the side.'); render(); return; }
    }
    if (toolRef.current === 'select') {
      snapRef.current = null;
      selectionDragRef.current = { start: point, end: point };
      render();
      return;
    }
    const activeSession = commandSessionRef.current;
    const startPoint = activeSession?.points[activeSession.points.length - 1];
    const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
    const snapShapes = shapesRef.current as CanvasShape[];
    const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, snapShapes, viewRef.current.scale, 12, startPoint) : null;
    if (nearest) {
      point = nearest.point; snapRef.current = { point, kind: nearest.kind };
    } else {
      snapRef.current = null;
      if (gridSnapEnabled) { const step = adaptiveGrid(viewRef.current.scale).minor; point = { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step }; }
      if (startPoint) point = constrainPoint(startPoint, point, orthoEnabled, polarEnabled);
    }
    cursorWorldRef.current = point; setCursorReadout(point);
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
    if (result.status === 'prompt') {
      commandSessionRef.current = result.session;
      setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      render();
      return;
    }
    if (result.status !== 'complete') return;
    commandSessionRef.current = result.entity.type === 'line'
      ? { ...beginOcctCommand('line'), step:1, points:[result.entity.points[1]], prompt:'Specify next point or press Enter to finish' }
      : beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const entity = result.entity;
    const nextShape: Shape = entity.type === 'arc'
      ? (() => {
          const center = entity.points[0];
          const startAngle = entity.startAngle ?? 0;
          const endAngle = entity.endAngle ?? startAngle;
          const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
          return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
        })()
      : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
    publish([...shapesRef.current, nextShape]);
    setStatus('Entity committed to the drawing document; OCCT rebuild queued.');
    render();

  };

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if(gripDragRef.current){
      const canvasPoint=pointerCanvasPoint(event),point=screenToWorld(canvasPoint.x,canvasPoint.y);
      gripDragRef.current={...gripDragRef.current,point};
      cursorWorldRef.current=point;setCursorReadout(point);render();return;
    }
    if (panRef.current.dragging) {
      viewRef.current.ox += event.clientX - panRef.current.lastX;
      viewRef.current.oy += event.clientY - panRef.current.lastY;
      panRef.current.lastX = event.clientX; panRef.current.lastY = event.clientY;
    } else {
      const canvasPoint = pointerCanvasPoint(event);
      const point = screenToWorld(canvasPoint.x, canvasPoint.y);
      if (selectionDragRef.current) {
        cursorWorldRef.current = point; setCursorReadout(point);
        selectionDragRef.current = { ...selectionDragRef.current, end: point };
      } else if ((aquaSessionRef.current && aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind !== 'selection') || toolRef.current !== 'select') {
        const aqua = aquaSessionRef.current;
        const accepted = aqua ? Object.values(aqua.values).flatMap(value => Array.isArray(value) ? value : [value])
          .filter((value): value is { x:number; y:number } => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && 'x' in value && 'y' in value) : [];
        const session = commandSessionRef.current;
        const startPoint = aqua ? accepted[accepted.length - 1] : session?.points[session.points.length - 1];
        const trackedRaw = startPoint ? constrainPoint(startPoint, point, orthoEnabled, polarEnabled) : point;
        const nearest = objectSnapEnabled ? findObjectSnap(trackedRaw, shapesRef.current as CanvasShape[], viewRef.current.scale, 12, startPoint) : null;
        const snapStep = adaptiveGrid(viewRef.current.scale).minor;
        const gridPoint = gridSnapEnabled ? { x: Math.round(point.x / snapStep) * snapStep, y: Math.round(point.y / snapStep) * snapStep } : point;
        const trackedPoint = nearest?.point ?? (startPoint ? constrainPoint(startPoint, gridPoint, orthoEnabled, polarEnabled) : gridPoint);
        cursorWorldRef.current = trackedPoint; setCursorReadout(trackedPoint);
        snapRef.current = nearest ? { point: nearest.point, kind: nearest.kind } : null;
      } else {
        cursorWorldRef.current = point; setCursorReadout(point);
      }
    }
    render();
  };
  const pointerUp = (event: ReactPointerEvent<HTMLCanvasElement> | ReactMouseEvent<HTMLCanvasElement>) => {
    panRef.current.dragging = false;
    if(gripDragRef.current){
      const drag=gripDragRef.current;gripDragRef.current=null;
      const next=shapesRef.current.map(shape=>shape.id===drag.shapeId?applyEntityGrip(shape as CanvasShape,drag.grip,drag.point) as Shape:shape);
      publish(next);setStatus('Grip edit committed to OCCT drawing geometry.');render();return;
    }
    if (selectionDragRef.current) {
      const canvasPoint = pointerCanvasPoint(event);
      const drag = { ...selectionDragRef.current, end: screenToWorld(canvasPoint.x, canvasPoint.y) };
      const dx = Math.abs(canvasPoint.x - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).x);
      const dy = Math.abs(canvasPoint.y - worldToScreen(drag.start, canvasRef.current!.clientWidth, canvasRef.current!.clientHeight).y);
      const clickSelection = dx + dy < 6;
      const visibleShapes = (shapesRef.current as CanvasShape[]).filter(shape => layersRef.current[(shape as Shape).layer]?.visible !== false);
      const canvasWidth=canvasRef.current!.clientWidth, canvasHeight=canvasRef.current!.clientHeight;
      const screenPick=(screenPoint:Occt2DPoint)=>selectAtCanvasPoint(visibleShapes,screenPoint,canvasWidth,canvasHeight,viewRef.current,16);
      if (clickSelection) {
        // Single-click selection follows CAD pick semantics: choose only the
        // nearest entity inside the pick aperture. Shift-click adds/removes one
        // entity without replacing the existing selection.
        const picked=screenPick(canvasPoint);
        const nearest=picked[0] ?? selectAtPoint(visibleShapes, drag.end, viewRef.current.scale, 16)[0];
        if (event.shiftKey) {
          const next=new Set(selectedIdsRef.current);
          if (nearest) { if(next.has(nearest)) next.delete(nearest); else next.add(nearest); }
          selectedIdsRef.current=next;
        } else {
          selectedIdsRef.current=new Set(nearest?[nearest]:[]);
        }
      } else {
        const windowSelection = selectByCanvasWindow(visibleShapes, worldToScreen(drag.start,canvasWidth,canvasHeight), canvasPoint, canvasWidth, canvasHeight, viewRef.current);
        // A drag is a window/crossing selection, never a fuzzy point pick.
        // Falling back to the drag centre caused near-miss empty windows to
        // select geometry outside the window, which violates CAD pick semantics.
        selectedIdsRef.current = new Set(windowSelection);
      }
      selectionDragRef.current = null; setSelectionVersion(value => value + 1);
      targetWindow.parent.postMessage({ type: 'AQUACAD_SELECTION_SYNC', selectedIds: [...selectedIdsRef.current] }, window.location.origin);
      setStatus(selectedIdsRef.current.size + ' object(s) selected.');
    }
    render();
  };
  const pointerCancel = () => {
    panRef.current.dragging = false;
    gripDragRef.current=null;
    selectionDragRef.current = null;
    render();
  };
  const wheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = canvasRef.current!;
    const canvasPoint = pointerCanvasPoint(event);
    viewRef.current = zoomAt(viewRef.current, canvasPoint, canvas.clientWidth, canvas.clientHeight, event.deltaY < 0 ? 1.15 : 1 / 1.15);
    render();
  };
  const keyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if(event.key==='F8'||event.key==='F10'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='F8'){
        const enabled=!orthoEnabled;setOrthoEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'ORTHO',value:enabled},window.location.origin);
      } else {
        const enabled=!polarEnabled;setPolarEnabled(enabled);
        targetWindow.parent.postMessage({type:'AQUACAD_SETTING',key:'POLAR',value:enabled},window.location.origin);
      }
      render();return;
    }
    if (event.key === 'Enter' && aquaSessionRef.current && (toolRef.current !== 'select' || aquaSessionRef.current.command.steps[aquaSessionRef.current.stepIndex]?.kind === 'selection')) {
      event.preventDefault();
      advanceDrawingCommand('ENTER');
      setDynamicEntry('');
      render();
      return;
    }
    if (event.key === 'Escape' && panModeRef.current) {
      event.preventDefault();panModeRef.current=false;panRef.current.dragging=false;setStatus('PAN ended.');render();return;
    }
    if (event.key === 'Escape' && aquaSessionRef.current) {
      event.preventDefault();
      aquaSessionRef.current = null;
      setDynamicEntry('');
      setStatus('Drawing command cancelled.');
      render();
      return;
    }
    if (event.key === 'Enter' && commandSessionRef.current?.command === 'polyline') {
      event.preventDefault();
      try {
        const result=finishOcctPolylineCommand(commandSessionRef.current,()=> 'occt-'+crypto.randomUUID(),activeLayerRef.current,false);
        if(result.status==='complete'){const entity=result.entity;publish([...shapesRef.current,{id:entity.id,type:'polyline',points:[...entity.points],layer:entity.layer,closed:false}]);setStatus('Polyline committed to OCCT drawing document.');}
      } catch(error) { setStatus(error instanceof Error?error.message:String(error)); }
      commandSessionRef.current=null;toolRef.current='select';setTool('select');setDynamicEntry('');render();return;
    }
    if (event.key === 'Enter' && commandSessionRef.current) { event.preventDefault(); commandSessionRef.current = null; editSessionRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command ended.'); render(); }
    if (event.key === 'Escape') { commandSessionRef.current = null; editSessionRef.current = null; selectionDragRef.current = null; toolRef.current='select'; setTool('select'); setStatus('Command cancelled.'); render(); }
  };

  // The OCCT viewport is portalled into the V3 shell's same-origin iframe.
  // Attach native listeners to that iframe document's canvas so input is not
  // dependent on React's parent-document event delegation.
  const nativeCanvasHandlersRef = useRef({ pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown });
  nativeCanvasHandlersRef.current = { pointerDown, pointerMove, pointerUp, pointerCancel, wheel, keyDown };
  useEffect(() => {
    const canvas=canvasRef.current;
    if(!canvas) return;
    // Pointer Events already generate compatibility mouse events. Register
    // exactly one input family so a slow OCCT commit can never turn the same
    // physical click into a second command/selection click.
    const supportsPointerEvents='PointerEvent' in targetWindow;
    const onPointerDown=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerMove=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onPointerUp=(event:PointerEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onPointerCancel=()=>nativeCanvasHandlersRef.current.pointerCancel();
    const onMouseDown=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerDown(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onMouseMove=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>);
    const onMouseUp=(event:MouseEvent)=>nativeCanvasHandlersRef.current.pointerUp(event as unknown as ReactPointerEvent<HTMLCanvasElement>);
    const onWheel=(event:WheelEvent)=>nativeCanvasHandlersRef.current.wheel(event as unknown as ReactWheelEvent<HTMLCanvasElement>);
    const onKeyDown=(event:KeyboardEvent)=>nativeCanvasHandlersRef.current.keyDown(event as unknown as React.KeyboardEvent<HTMLCanvasElement>);
    const onContextMenu=(event:MouseEvent)=>event.preventDefault();
    if(supportsPointerEvents){
      canvas.addEventListener('pointerdown',onPointerDown);
      canvas.addEventListener('pointermove',onPointerMove);
      canvas.addEventListener('pointerup',onPointerUp);
      canvas.addEventListener('pointercancel',onPointerCancel);
    }else{
      canvas.addEventListener('mousedown',onMouseDown);
      canvas.addEventListener('mousemove',onMouseMove);
      canvas.addEventListener('mouseup',onMouseUp);
    }
    canvas.addEventListener('wheel',onWheel,{passive:false});
    canvas.addEventListener('keydown',onKeyDown);
    canvas.addEventListener('contextmenu',onContextMenu);
    return ()=>{
      if(supportsPointerEvents){
        canvas.removeEventListener('pointerdown',onPointerDown);
        canvas.removeEventListener('pointermove',onPointerMove);
        canvas.removeEventListener('pointerup',onPointerUp);
        canvas.removeEventListener('pointercancel',onPointerCancel);
      }else{
        canvas.removeEventListener('mousedown',onMouseDown);
        canvas.removeEventListener('mousemove',onMouseMove);
        canvas.removeEventListener('mouseup',onMouseUp);
      }
      canvas.removeEventListener('wheel',onWheel);
      canvas.removeEventListener('keydown',onKeyDown);
      canvas.removeEventListener('contextmenu',onContextMenu);
    };
  }, []);

  const submitDynamicEntry = (submittedValue?:string) => {
    const raw = (submittedValue ?? dynamicEntry).trim();
    if (aquaSessionRef.current) {
      if (raw) advanceDrawingCommand(raw);
      setDynamicEntry('');
      render();
      return;
    }
    const edit = editSessionRef.current;
    if (edit) {
      const rawParts = raw.split(',').map(value => value.trim());
      const values = rawParts.map(value=>Number(value));
      if (edit.command==='RECTANGLE-WIDTH') {
        const width=Number(raw), length=edit.distance??0, base=edit.base;
        if(!base||!Number.isFinite(width)||width<=0){setStatus('Rectangle width must be greater than zero.');return;}
        const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'rect',points:[base,{x:base.x+length,y:base.y+width}],layer:activeLayerRef.current,closed:true};
        publish([...shapesRef.current,entity]);editSessionRef.current=null;commandSessionRef.current=beginOcctCommand('rectangle');setDynamicEntry('');setStatus('Rectangle created from length and width.');render();return;
      }
      if (edit.command === 'POLARARRAY') {
        const center = values.length === 4 ? { x: values[0], y: values[1] } : null;
        const count = Number(values[2]), angle = Number(values[3]);
        if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) {
          setStatus('POLAR ARRAY format: centre-x,centre-y,item-count,total-angle.');
          return;
        }
        try {
          const next = polarArrayDraftEntities(shapesRef.current, edit.ids, center, count, angle, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Polar array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'PATHARRAY') {
        const pathId = rawParts[0] || '';
        const count = Number(rawParts[1]);
        const align = /^(ALIGN|YES|TRUE)$/i.test(rawParts[2] || '');
        try {
          const next = pathArrayDraftEntities(shapesRef.current, edit.ids, pathId, count, align, () => 'occt-' + crypto.randomUUID());
          publish(next.map(entity => ({ ...entity, points: [...entity.points], ...(entity.bulges ? { bulges: [...entity.bulges] } : {}) })) as Shape[]);
          editSessionRef.current = null; setDynamicEntry(''); setStatus('Path array created with ' + count + ' items.');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        render(); return;
      }
      if (edit.command === 'FILLET' || edit.command === 'CHAMFER') {
        const cornerIndex = Number(values[0]);
        const distance = Number(values[1]);
        const source = shapesRef.current.find(shape => shape.id === edit.ids[0]);
        if (!source || source.type !== 'polyline' || !Number.isInteger(cornerIndex) || cornerIndex < 1 || !Number.isFinite(distance) || distance <= 0) {
          setStatus(edit.command + ': enter a valid internal corner index and positive distance, e.g. 2,0.25.');
          return;
        }
        try {
          const editable = { ...source, points: [...source.points], ...(source.bulges ? { bulges: [...source.bulges] } : {}) };
          const changed = edit.command === 'FILLET'
            ? filletPolylineCorner(editable, cornerIndex - 1, distance)
            : chamferPolylineCorner(editable, cornerIndex - 1, distance);
          publish(shapesRef.current.map(shape => shape.id === source.id ? { ...changed, points: [...changed.points], ...(changed.bulges ? { bulges: [...changed.bulges] } : {}) } as Shape : shape));
          editSessionRef.current = null;
          setDynamicEntry('');
          setStatus(edit.command + ' completed on polyline corner ' + cornerIndex + '.');
        } catch (error) {
          setStatus(error instanceof Error ? error.message : String(error));
        }
        render();
        return;
      }
      if (edit.command==='OFFSET' && edit.stage===0) {
        const distance=Number(raw);
        if (!Number.isFinite(distance)||distance<=0) {setStatus('OFFSET distance must be greater than zero.');return;}
        editSessionRef.current={...edit,stage:1,distance};setDynamicEntry('');setStatus('OFFSET: click the side where the parallel entity should be created.');return;
      }
      if (edit.command==='ROTATE'||edit.command==='SCALE') {
        const amount=Number(raw);
        if (!Number.isFinite(amount)||(edit.command==='SCALE'&&amount<=0)) {setStatus('Enter a valid '+(edit.command==='ROTATE'?'angle':'positive scale factor')+'.');return;}
        try {
          const next=edit.command==='ROTATE'
            ? rotateDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount)
            : scaleDraftEntities(shapesRef.current,edit.ids,edit.base??{x:0,y:0},amount);
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus(edit.command+' completed.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='MOVE'||edit.command==='COPY') {
        const point=parseDynamicInput(raw,edit.stage===1?edit.base:undefined);
        if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)){
          setStatus(edit.command+': enter a point as X,Y or @X,Y.');
          return;
        }
        if(edit.stage===0){
          editSessionRef.current={...edit,stage:1,base:point};
          setDynamicEntry('');
          setStatus(edit.command+': Specify destination point.');
          render();
          return;
        }
        try {
          const base=edit.base??{x:0,y:0};
          const dx=point.x-base.x,dy=point.y-base.y;
          const next=edit.command==='MOVE'
            ? moveDraftEntities(shapesRef.current,edit.ids,dx,dy)
            : copyDraftEntities(shapesRef.current,edit.ids,dx,dy,()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points],...(entity.bulges?{bulges:[...entity.bulges]}:{})})) as Shape[]);
          editSessionRef.current=null;
          setDynamicEntry('');
          setStatus(edit.command+' completed for '+edit.ids.length+' selected object(s).');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
      if (edit.command==='ARRAY') {
        if(values.length!==4||values.some(value=>!Number.isFinite(value))) {setStatus('ARRAY format: rows,columns,row-spacing,column-spacing.');return;}
        try {
          const next=rectangularArrayDraftEntities(shapesRef.current,edit.ids,values[0],values[1],values[2],values[3],()=> 'occt-'+crypto.randomUUID());
          publish(next.map(entity=>({...entity,points:[...entity.points]})) as Shape[]);editSessionRef.current=null;setDynamicEntry('');setStatus('Rectangular array created.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
        render();return;
      }
    }
    if (!raw || toolRef.current === 'select') return;
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const previous = session.points[session.points.length - 1];
    if (session.command==='circle' && session.points.length===1) {
      const radius=Number(raw);
      if(!Number.isFinite(radius)||radius<=0){setStatus('Circle radius must be greater than zero.');return;}
      const entity:Shape={id:'occt-'+crypto.randomUUID(),type:'circle',points:[session.points[0]],radius,layer:activeLayerRef.current};
      publish([...shapesRef.current,entity]);commandSessionRef.current=beginOcctCommand('circle');setDynamicEntry('');setStatus('Circle created from centre and numeric radius.');render();return;
    }
    if (session.command==='rectangle' && session.points.length===1) {
      const length=Number(raw);
      if(!Number.isFinite(length)||length<=0){setStatus('Rectangle length must be greater than zero.');return;}
      editSessionRef.current={command:'RECTANGLE-WIDTH',stage:1,ids:[],base:session.points[0],distance:length};
      commandSessionRef.current=null;setDynamicEntry('');setStatus('RECTANGLE: enter the width.');return;
    }
    const point = parseDynamicInput(raw, previous);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      setStatus('Dynamic input: enter X,Y or @distance<angle from the previous point.');
      return;
    }
    try {
      const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID(), activeLayerRef.current);
      if (result.status === 'prompt') {
        commandSessionRef.current = result.session;
        setStatus(toolRef.current.toUpperCase() + ': ' + commandPrompt(result.session.command, result.session.step, result.session.prompt) + '.');
      } else if (result.status === 'complete') {
        const entity = result.entity;
        const nextShape: Shape = entity.type === 'arc'
          ? (() => {
              const center = entity.points[0], startAngle = entity.startAngle ?? 0, endAngle = entity.endAngle ?? startAngle;
              const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
              return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
            })()
          : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
        publish([...shapesRef.current, nextShape]);
        commandSessionRef.current = beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
        setStatus('Entity committed from dynamic input; OCCT rebuild queued.');
      }
      cursorWorldRef.current = point; setCursorReadout(point); setDynamicEntry(''); render();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const nativeDynamicInputHandlerRef=useRef({
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{},
  });
  nativeDynamicInputHandlerRef.current={
    input:(value:string)=>setDynamicEntry(value),
    keyDown:(event:KeyboardEvent,input:HTMLInputElement)=>{
      if(event.key==='Enter'){
        event.preventDefault();event.stopPropagation();
        const raw=input.value.trim(),active=aquaSessionRef.current;
        const repeatPoints=active?.command.id==='line'?active.values.next:active?.command.id==='polyline'?active.values.vertex:null;
        if(!raw&&active&&(active.command.id==='line'||active.command.id==='polyline')){
          if(Array.isArray(repeatPoints)&&repeatPoints.length) advanceDrawingCommand('ENTER');
          else setStatus(active.command.label+': specify at least one segment before finishing.');
        } else if(!raw&&active&&active.command.steps[active.stepIndex]?.kind==='selection'){
          advanceDrawingCommand('ENTER');
        } else if(raw) submitDynamicEntry(raw);
        input.value='';setDynamicEntry('');render();
      } else if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        input.value='';setDynamicEntry('');aquaSessionRef.current=null;commandSessionRef.current=null;editSessionRef.current=null;
        toolRef.current='select';setTool('select');setStatus('Command cancelled.');render();
      }
    },
  };
  useEffect(()=>{
    const doc=targetWindow.document;
    const onInput=(event:Event)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.input(input.value);
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      const input=event.target as HTMLInputElement|null;
      if(input?.getAttribute('aria-label')==='Dynamic coordinate or polar input') nativeDynamicInputHandlerRef.current.keyDown(event,input);
    };
    doc.addEventListener('input',onInput,true);doc.addEventListener('keydown',onKeyDown,true);
    return ()=>{doc.removeEventListener('input',onInput,true);doc.removeEventListener('keydown',onKeyDown,true);};
  },[targetWindow]);

  return <div data-aquacad-occt-viewport="true" style={{ position: 'absolute', inset: 0, background: '#85898D', overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-label="Open CASCADE 2D model space" tabIndex={0} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: panRef.current.dragging ? 'grabbing' : 'crosshair', outline: 'none' }} />
    <div style={{ position: 'absolute', left: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{status}</div>
    {dynamicInputEnabled && cursorReadout && <div aria-label="Drawing coordinate readout" style={{ position: 'absolute', left: 12, top: 10, padding: '5px 8px', background: '#f4f6f8e8', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace', pointerEvents: 'none' }}>X {cursorReadout.x.toFixed(3)} m  Y {cursorReadout.y.toFixed(3)} m{commandSessionRef.current?.points.length ? (() => { const start = commandSessionRef.current!.points[commandSessionRef.current!.points.length - 1]; const current = cursorReadout; return '  L ' + Math.hypot(current.x - start.x, current.y - start.y).toFixed(3) + ' m  A ' + (Math.atan2(current.y - start.y, current.x - start.x) * 180 / Math.PI).toFixed(1) + '°'; })() : ''}{snapRef.current ? '  ' + snapRef.current.kind.toUpperCase() : ''}</div>}
    {dynamicInputEnabled && (tool !== 'select' || Boolean(editSessionRef.current) || Boolean(aquaSessionRef.current)) && <input aria-label="Dynamic coordinate or polar input" value={dynamicEntry} placeholder={editSessionRef.current ? (editSessionRef.current.command==="ARRAY" ? "rows,cols,row-gap,col-gap" : "Distance / angle / factor") : "X,Y or @distance<angle"} style={{ position: 'absolute', left: 12, top: 42, width: 210, padding: '5px 7px', background: '#f4f6f8ee', color: '#17232c', border: '1px solid #65727b', borderRadius: 3, font: '12px ui-monospace, monospace' }} />}
    <div style={{ position: 'absolute', right: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{tool.toUpperCase()} · {shapesRef.current.length} entities · {selectedIdsRef.current.size} selected · {objectSnapEnabled ? 'OSNAP' : 'OSNAP off'} · {orthoEnabled ? 'ORTHO ON' : 'ORTHO OFF'} · {polarEnabled ? 'POLAR ON' : 'POLAR OFF'} · {!kernelReady ? 'OCCT initializing' : geometryReady ? 'OCCT ready' : 'OCCT ready · geometry rebuilding'}</div>
  </div>;
}
