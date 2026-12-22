import type {WaterCadComponent,PipeMaterial} from './water-cad';
import type {IrrigationPipeRun} from './irrigation-boq';
export type IrrigationCadPipeInput={id:string;description:string;material:PipeMaterial;nominalDiameterMm:number;pressureClass:string;start:{x:number;y:number;z?:number};end:{x:number;y:number;z?:number};designFlowM3h?:number;designPressureBar?:number};
export function buildIrrigationCadPipe(input:IrrigationCadPipeInput):WaterCadComponent{
 if(!input.id.trim()||!input.description.trim()||!input.pressureClass.trim())throw new Error('Pipe tag, description and pressure class are required.');
 if(!Number.isFinite(input.nominalDiameterMm)||input.nominalDiameterMm<=0)throw new RangeError('Nominal diameter must be positive.');
 for(const [label,p] of [['start',input.start],['end',input.end]] as const){
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||(p.z!==undefined&&!Number.isFinite(p.z)))throw new Error('Pipe '+label+' point requires finite project coordinates in metres.');
 }
 const hasStartZ=input.start.z!==undefined,hasEndZ=input.end.z!==undefined;
 if(hasStartZ!==hasEndZ)throw new Error('Both pipe endpoints must include elevation when a 3D centreline is supplied.');
 const planLength=Math.hypot(input.end.x-input.start.x,input.end.y-input.start.y);
 const length=hasStartZ
  ?Math.hypot(input.end.x-input.start.x,input.end.y-input.start.y,(input.end.z as number)-(input.start.z as number))
  :planLength;
 if(length<=0)throw new Error('Pipe centreline must have non-zero length.');
 if(input.designFlowM3h!==undefined&&(!Number.isFinite(input.designFlowM3h)||input.designFlowM3h<0))throw new RangeError('Design flow must be non-negative.');
 if(input.designPressureBar!==undefined&&(!Number.isFinite(input.designPressureBar)||input.designPressureBar<0))throw new RangeError('Design pressure must be non-negative.');
 return {id:'irrigation-'+input.id,kind:'pipe',geometry:[{...input.start},{...input.end}],properties:{
  tag:input.id,description:input.description,service:'IRRIGATION',lineClass:input.pressureClass,
  material:input.material,nominalDiameterMm:input.nominalDiameterMm,pressureClass:input.pressureClass,
  hydraulicLengthM:length,planLengthM:planLength,...(input.designFlowM3h===undefined?{}:{flowM3h:input.designFlowM3h}),
  ...(input.designPressureBar===undefined?{}:{designPressureBar:input.designPressureBar}),
  notes:'Created from AquaIrrigation. Coordinates are project-local metres supplied by the designer; verify CRS, datum, route survey and fittings.'
 }};
}

/** Replace an existing irrigation pipe with the same tag, preserving all other CAD components. */
export function mergeIrrigationCadPipe(components:WaterCadComponent[],next:WaterCadComponent):WaterCadComponent[]{
 if(!Array.isArray(components))throw new Error('AquaCAD components must be supplied as an array.');
 if(next.kind!=='pipe'||next.properties?.service!=='IRRIGATION'||typeof next.properties?.tag!=='string'||!next.properties.tag.trim())
  throw new Error('Only a tagged AquaIrrigation pipe can be merged into the drawing.');
 const sameTag=(item:WaterCadComponent)=>item.kind==='pipe'&&item.properties?.service==='IRRIGATION'&&item.properties?.tag===next.properties.tag;
 const idConflict=components.find(item=>item.id===next.id&&!sameTag(item));
 if(idConflict)throw new Error('AquaCAD component ID '+next.id+' is already used by a different component; resolve the tag conflict before saving.');
 return [...components.filter(item=>!sameTag(item)),next];
}

/** Build BOQ pipe runs from saved AquaCAD irrigation components without inventing missing dimensions. */
export function extractIrrigationPipeRuns(components:WaterCadComponent[]):{pipeRuns:IrrigationPipeRun[];warnings:string[]}{
 if(!Array.isArray(components))throw new Error('AquaCAD components must be supplied as an array.');
 const pipeRuns:IrrigationPipeRun[]=[],warnings:string[]=[];
 for(const component of components){
  if(component.kind!=='pipe'||component.properties?.service!=='IRRIGATION')continue;
  const p=component.properties;
  if(!p.tag?.trim()||!p.description?.trim()||!p.material||!Number.isFinite(p.nominalDiameterMm)||!(p.nominalDiameterMm!>0)||!Number.isFinite(p.hydraulicLengthM)||!(p.hydraulicLengthM!>0)){
   warnings.push('AquaCAD irrigation pipe '+component.id+' is missing a tag, description, material, nominal diameter or hydraulic length; it was not added to the BOQ.');
   continue;
  }
  pipeRuns.push({id:p.tag,description:p.description,material:p.material,nominalDiameterMm:p.nominalDiameterMm!,lengthM:p.hydraulicLengthM!});
 }
 return {pipeRuns,warnings};
}
