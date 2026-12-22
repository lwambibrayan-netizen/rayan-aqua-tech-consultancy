import type {WaterCadComponent,PipeMaterial} from './water-cad';
export type IrrigationCadPipeInput={id:string;description:string;material:PipeMaterial;nominalDiameterMm:number;pressureClass:string;start:{x:number;y:number;z?:number};end:{x:number;y:number;z?:number};designFlowM3h?:number;designPressureBar?:number};
export function buildIrrigationCadPipe(input:IrrigationCadPipeInput):WaterCadComponent{
 if(!input.id.trim()||!input.description.trim()||!input.pressureClass.trim())throw new Error('Pipe tag, description and pressure class are required.');
 if(!Number.isFinite(input.nominalDiameterMm)||input.nominalDiameterMm<=0)throw new RangeError('Nominal diameter must be positive.');
 for(const [label,p] of [['start',input.start],['end',input.end]] as const){
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||(p.z!==undefined&&!Number.isFinite(p.z)))throw new Error('Pipe '+label+' point requires finite project coordinates in metres.');
 }
 const length=Math.hypot(input.end.x-input.start.x,input.end.y-input.start.y);
 if(length<=0)throw new Error('Pipe centreline must have non-zero plan length.');
 if(input.designFlowM3h!==undefined&&(!Number.isFinite(input.designFlowM3h)||input.designFlowM3h<0))throw new RangeError('Design flow must be non-negative.');
 if(input.designPressureBar!==undefined&&(!Number.isFinite(input.designPressureBar)||input.designPressureBar<0))throw new RangeError('Design pressure must be non-negative.');
 return {id:'irrigation-'+input.id,kind:'pipe',geometry:[{...input.start},{...input.end}],properties:{
  tag:input.id,description:input.description,service:'IRRIGATION',lineClass:input.pressureClass,
  material:input.material,nominalDiameterMm:input.nominalDiameterMm,pressureClass:input.pressureClass,
  hydraulicLengthM:length,...(input.designFlowM3h===undefined?{}:{flowM3h:input.designFlowM3h}),
  ...(input.designPressureBar===undefined?{}:{designPressureBar:input.designPressureBar}),
  notes:'Created from AquaIrrigation. Coordinates are project-local metres supplied by the designer; verify CRS, datum, route survey and fittings.'
 }};
}
