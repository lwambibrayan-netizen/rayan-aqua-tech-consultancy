/**
 * M7 identity-safe EPANET ↔ GIS/CAD hydraulic-result integration.
 * Solver values are only joined through stable EPANET/CAD ID mappings.
 */
import type { WaterCadDocument, WaterCadComponent } from './water-cad';
import type { EpanetIdMap } from './water-network-engineering';
import type { HydraulicResults } from './water-epanet-bridge';
import { buildHydraulicOverlay, type HydraulicOverlay, type HydraulicOverlayMetric } from './water-hydraulic-overlays';

export type IntegrationIssue={severity:'error'|'warning';code:string;elementId?:string;message:string};
export type IntegrationValidation={valid:boolean;issues:IntegrationIssue[];mappedNodeCount:number;mappedLinkCount:number};
export type EngineeringOverlayFrame={timeSeconds:number;overlay:HydraulicOverlay};

const componentKind=(component:WaterCadComponent):'node'|'link'|null=>{
 if(['junction','reservoir','source','tank'].includes(component.kind))return 'node';
 if(['pipe','pump','valve'].includes(component.kind))return 'link';
 return null;
};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);

export function validateEpanetCadAlignment(document:WaterCadDocument,idMap:EpanetIdMap[],frames:HydraulicResults[]):IntegrationValidation {
 const issues:IntegrationIssue[]=[];const cadById=new Map(document.components.map(component=>[component.id,component]));
 const epanetIds=new Set<string>();const cadIds=new Set<string>();let mappedNodeCount=0,mappedLinkCount=0;
 idMap.forEach(mapping=>{
  if(epanetIds.has(mapping.epanetId))issues.push({severity:'error',code:'DUPLICATE_EPANET_ID',elementId:mapping.epanetId,message:'EPANET identifier is mapped more than once.'});
  epanetIds.add(mapping.epanetId);
  if(cadIds.has(mapping.cadId))issues.push({severity:'error',code:'DUPLICATE_CAD_ID',elementId:mapping.cadId,message:'CAD component is mapped more than once.'});
  cadIds.add(mapping.cadId);
  const component=cadById.get(mapping.cadId);
  if(!component){issues.push({severity:'error',code:'CAD_COMPONENT_MISSING',elementId:mapping.cadId,message:'Mapped CAD component does not exist.'});return;}
  const kind=componentKind(component);
  if(kind!==mapping.kind){issues.push({severity:'error',code:'COMPONENT_KIND_MISMATCH',elementId:mapping.cadId,message:'EPANET node/link mapping does not match the CAD component type.'});return;}
  if(mapping.kind==='node')mappedNodeCount++;else mappedLinkCount++;
 });
 const seenNodes=new Set(frames.flatMap(frame=>frame.nodes.map(node=>node.id)));
 const seenLinks=new Set(frames.flatMap(frame=>frame.links.map(link=>link.id)));
 seenNodes.forEach(id=>{if(!idMap.some(mapping=>mapping.epanetId===id&&mapping.kind==='node'))issues.push({severity:'warning',code:'UNMAPPED_EPANET_NODE',elementId:id,message:'EPANET node has no CAD/GIS identity mapping; it will not appear in overlays.'});});
 seenLinks.forEach(id=>{if(!idMap.some(mapping=>mapping.epanetId===id&&mapping.kind==='link'))issues.push({severity:'warning',code:'UNMAPPED_EPANET_LINK',elementId:id,message:'EPANET link has no CAD/GIS identity mapping; it will not appear in overlays.'});});
 return {valid:!issues.some(issue=>issue.severity==='error'),issues,mappedNodeCount,mappedLinkCount};
}
export function mapHydraulicResultsToCad(frames:HydraulicResults[],idMap:EpanetIdMap[]):HydraulicResults[] {
 const nodeMap=new Map(idMap.filter(mapping=>mapping.kind==='node').map(mapping=>[mapping.epanetId,mapping.cadId]));
 const linkMap=new Map(idMap.filter(mapping=>mapping.kind==='link').map(mapping=>[mapping.epanetId,mapping.cadId]));
 return frames.map(frame=>({
  timeSeconds:frame.timeSeconds,
  nodes:frame.nodes.flatMap(node=>{const id=nodeMap.get(node.id);return id?[{...node,id}]:[];}),
  links:frame.links.flatMap(link=>{const id=linkMap.get(link.id);return id?[{...link,id}]:[];})
 }));
}
/** Build an overlay timeline for a CAD/GIS document using the same values returned by EPANET. */
export function buildEngineeringOverlayTimeline(
 document:WaterCadDocument,frames:HydraulicResults[],idMap:EpanetIdMap[],metric:HydraulicOverlayMetric,
 limits:{minimum?:number;maximum?:number}={}
):{validation:IntegrationValidation;frames:EngineeringOverlayFrame[]} {
 const validation=validateEpanetCadAlignment(document,idMap,frames);
 const mapped=mapHydraulicResultsToCad(frames,idMap);
 const overlays=mapped.map(frame=>({timeSeconds:frame.timeSeconds,overlay:buildHydraulicOverlay(document,frame,metric,limits)}));
 return {validation,frames:overlays};
}
export function summarizeEngineeringOverlay(timeline:EngineeringOverlayFrame[]):Array<{componentId:string;worstSeverity:'normal'|'warning'|'critical';worstValue:number|null;timeSeconds:number}> {
 const summary=new Map<string,{componentId:string;worstSeverity:'normal'|'warning'|'critical';worstValue:number|null;timeSeconds:number}>();
 const rank={normal:0,warning:1,critical:2};
 timeline.forEach(frame=>frame.overlay.items.forEach(item=>{
  const previous=summary.get(item.componentId);
  if(!previous||rank[item.severity]>rank[previous.worstSeverity])summary.set(item.componentId,{componentId:item.componentId,worstSeverity:item.severity,worstValue:item.value,timeSeconds:frame.timeSeconds});
 }));
 return [...summary.values()].sort((a,b)=>a.componentId.localeCompare(b.componentId));
}
export function validateEngineeringGeometry(document:WaterCadDocument):IntegrationIssue[] {
 return document.components.flatMap(component=>{
  if(!['pipe','pump','valve','junction','reservoir','source','tank'].includes(component.kind))return [];
  const geometry=component.geometry??[];
  if(!geometry.length||geometry.some(point=>!finite(point.x)||!finite(point.y)))return [{severity:'error' as const,code:'INVALID_COMPONENT_GEOMETRY',elementId:component.id,message:'Hydraulic component is missing valid horizontal CAD/GIS geometry.'}];
  return [];
 });
}
