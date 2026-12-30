import type {WaterCadComponent,PipeMaterial} from './water-cad';
import type {IrrigationPipeRun} from './irrigation-boq';
export type IrrigationCadPipeInput={id:string;description:string;material:PipeMaterial;nominalDiameterMm:number;internalDiameterMm:number;roughness:number;pressureClass:string;fromNodeId:string;toNodeId:string;start:{x:number;y:number;z?:number};end:{x:number;y:number;z?:number};designFlowM3h?:number;designPressureBar?:number};
export function buildIrrigationCadPipe(input:IrrigationCadPipeInput):WaterCadComponent{
 if(!input.id.trim()||!input.description.trim()||!input.pressureClass.trim())throw new Error('Pipe tag, description and pressure class are required.');
 if(!Number.isFinite(input.nominalDiameterMm)||input.nominalDiameterMm<=0)throw new RangeError('Nominal diameter must be positive.');
 if(!Number.isFinite(input.internalDiameterMm)||input.internalDiameterMm<=0||input.internalDiameterMm>input.nominalDiameterMm)throw new RangeError('Internal diameter must be positive and no greater than nominal diameter.');
 if(!Number.isFinite(input.roughness)||input.roughness<=0)throw new RangeError('EPANET roughness must be positive and finite.');
 if(!input.fromNodeId?.trim()||!input.toNodeId?.trim()||input.fromNodeId===input.toNodeId)throw new Error('Select two different existing AquaCAD hydraulic nodes for the pipe endpoints.');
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
 return {id:'irrigation-'+input.id,kind:'pipe',geometry:[{...input.start},{...input.end}],fromNodeId:input.fromNodeId,toNodeId:input.toNodeId,properties:{
  tag:input.id,description:input.description,service:'IRRIGATION',lineClass:input.pressureClass,
  material:input.material,nominalDiameterMm:input.nominalDiameterMm,internalDiameterMm:input.internalDiameterMm,roughness:input.roughness,pressureClass:input.pressureClass,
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
export function extractIrrigationPipeRuns(components:WaterCadComponent[]):{pipeRuns:IrrigationPipeRun[];fittings:Array<{description:string;quantity:number;unit:string}>;equipment:Array<{description:string;quantity:number;unit:string}>;warnings:string[]}{
 if(!Array.isArray(components))throw new Error('AquaCAD components must be supplied as an array.');
 const pipeRuns:IrrigationPipeRun[]=[],fittings:Array<{description:string;quantity:number;unit:string}>=[],equipment:Array<{description:string;quantity:number;unit:string}>=[],warnings:string[]=[];
 for(const component of components){
  if(component.properties?.service!=='IRRIGATION')continue;
  const p=component.properties;
  if(!p.tag?.trim()||!p.description?.trim()){
   warnings.push('AquaCAD irrigation component '+component.id+' is missing a tag or description; it was not added to the BOQ.');
   continue;
  }
  if(component.kind==='pipe'){
   if(!p.material||!Number.isFinite(p.nominalDiameterMm)||!(p.nominalDiameterMm!>0)){
    warnings.push('AquaCAD irrigation pipe '+component.id+' is missing material or nominal diameter; it was not added to the BOQ.');
    continue;
   }
   let length=Number.isFinite(p.hydraulicLengthM)&&p.hydraulicLengthM!>0?p.hydraulicLengthM!:0;
   if(length===0&&Array.isArray(component.geometry)&&component.geometry.length>=2){
    let geometricLength=0,valid=true,hasCompleteZ=true;
    for(let i=1;i<component.geometry.length;i++){
     const a=component.geometry[i-1],b=component.geometry[i];
     if(!Number.isFinite(a.x)||!Number.isFinite(a.y)||!Number.isFinite(b.x)||!Number.isFinite(b.y)){valid=false;break;}
     const dz=a.z!==undefined&&b.z!==undefined?b.z-a.z:0;
     if((a.z===undefined)!==(b.z===undefined))hasCompleteZ=false;
     geometricLength+=Math.hypot(b.x-a.x,b.y-a.y,dz);
    }
    if(valid)length=geometricLength;
    if(valid&&!hasCompleteZ)warnings.push('AquaCAD irrigation pipe '+p.tag+' has incomplete elevations; its BOQ length uses plan geometry for segments without paired Z values.');
   }
   if(!(length>0)){warnings.push('AquaCAD irrigation pipe '+component.id+' has no usable hydraulic or geometric length; it was not added to the BOQ.');continue;}
   pipeRuns.push({id:p.tag,description:p.description,material:p.material,nominalDiameterMm:p.nominalDiameterMm!,lengthM:length});
  }else if(['bend','tee','reducer','valve','air-valve','washout','hydrant','meter','chamber'].includes(component.kind)){
   const detail=component.kind==='valve'&&p.valveType?' '+p.valveType:p.nominalDiameterMm?' '+p.nominalDiameterMm+' mm':'';
   fittings.push({description:p.tag+' — '+p.description+' ('+component.kind+detail+')',quantity:1,unit:'No.'});
  }else if(['pump','tank','reservoir','source'].includes(component.kind)){
   const detail=component.kind==='pump'&&p.pumpDutyFlowM3h!==undefined?' · '+p.pumpDutyFlowM3h+' m³/h @ '+(p.pumpDutyHeadM??'')+' m':component.kind==='tank'&&p.tankCapacityM3!==undefined?' · '+p.tankCapacityM3+' m³':'';
   equipment.push({description:p.tag+' — '+p.description+' ('+component.kind+detail+')',quantity:1,unit:'No.'});
  }
 }
 return {pipeRuns,fittings,equipment,warnings};
}
