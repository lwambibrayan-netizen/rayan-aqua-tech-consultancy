/**
 * AquaIrrigation construction quantity take-off.
 * Geometry and item counts are explicit design inputs; no pipe routes,
 * trench dimensions, fitting counts or unit prices are inferred.
 */
export type IrrigationPipeRun={id:string;description:string;material:string;nominalDiameterMm:number;lengthM:number;unitRate?:number};
export type IrrigationBoqInput={pipeRuns:IrrigationPipeRun[];trenchWidthM:number;trenchDepthM:number;beddingThicknessM:number;backfillBulkingFactor:number;fittings:Array<{description:string;quantity:number;unit:string;unitRate?:number}>;equipment:Array<{description:string;quantity:number;unit:string;unitRate?:number}>;currency:string};
export type BoqLine={item:string;description:string;unit:string;quantity:number;unitRate?:number;amount?:number;basis:string};
export type IrrigationBoqResult={currency:string;lines:BoqLine[];subtotal?:number;totalPipeLengthM:number;excavationVolumeM3:number;beddingVolumeM3:number;backfillVolumeM3:number;warnings:string[]};
const valid=(n:number)=>Number.isFinite(n)&&n>=0;
export function calculateIrrigationBoq(input:IrrigationBoqInput):IrrigationBoqResult{
 if(!input.currency.trim())throw new Error('Specify the BOQ currency (for example KES).');
 if(!Array.isArray(input.pipeRuns)||!Array.isArray(input.fittings)||!Array.isArray(input.equipment))throw new Error('Pipe runs, fittings and equipment must be supplied as arrays.');
 for(const [k,v] of Object.entries({trenchWidthM:input.trenchWidthM,trenchDepthM:input.trenchDepthM,beddingThicknessM:input.beddingThicknessM,backfillBulkingFactor:input.backfillBulkingFactor}))
  if(!valid(v))throw new RangeError(k+' must be finite and non-negative.');
 if(input.trenchWidthM<=0||input.trenchDepthM<=0||input.beddingThicknessM>input.trenchDepthM)throw new RangeError('Trench dimensions must be positive and bedding thickness cannot exceed trench depth.');
 if(input.backfillBulkingFactor<=0)throw new RangeError('Backfill bulking factor must be greater than zero.');
 const lines:BoqLine[]=[];let totalLength=0,subtotal=0,hasRates=true;
 const add=(line:BoqLine)=>{lines.push(line);if(line.unitRate===undefined){hasRates=false;}else subtotal+=line.unitRate*line.quantity;};
 input.pipeRuns.forEach((p,i)=>{
  if(!p.id.trim()||!p.description.trim()||!p.material.trim())throw new Error('Pipe run '+(i+1)+' requires ID, description and material.');
  if(!valid(p.nominalDiameterMm)||p.nominalDiameterMm<=0||!valid(p.lengthM))throw new RangeError('Pipe run '+p.id+' requires positive diameter and non-negative length.');
  if(p.unitRate!==undefined&&!valid(p.unitRate))throw new RangeError('Pipe run '+p.id+' unit rate must be non-negative.');
  totalLength+=p.lengthM;add({item:'P-'+p.id,description:p.description+' · '+p.material+' · DN '+p.nominalDiameterMm,unit:'m',quantity:p.lengthM,...(p.unitRate===undefined?{}:{unitRate:p.unitRate}),basis:'User-supplied measured route length; confirm fittings, pressure class and material specification.'});
 });
 const excavation=totalLength*input.trenchWidthM*input.trenchDepthM;
 const bedding=totalLength*input.trenchWidthM*input.beddingThicknessM;
 const backfill=Math.max(0,excavation-bedding)* input.backfillBulkingFactor;
 add({item:'CIV-EXC',description:'Pipe trench excavation',unit:'m³',quantity:excavation,basis:'Total pipe length × stated trench width × stated depth.'});
 add({item:'CIV-BED',description:'Pipe bedding material',unit:'m³',quantity:bedding,basis:'Total pipe length × stated trench width × stated bedding thickness.'});
 add({item:'CIV-BF',description:'Indicative backfill volume',unit:'m³',quantity:backfill,basis:'Excavation less bedding × stated bulking factor; excludes pipe displacement and compaction design.'});
 [...input.fittings.map(x=>({...x,prefix:'FIT'})),...input.equipment.map(x=>({...x,prefix:'EQP'}))].forEach((x,i)=>{
  if(!x.description.trim()||!x.unit.trim()||!valid(x.quantity))throw new RangeError('Fitting/equipment line '+(i+1)+' requires description, unit and non-negative quantity.');
  if(x.unitRate!==undefined&&!valid(x.unitRate))throw new RangeError('Fitting/equipment unit rate must be non-negative.');
  add({item:x.prefix+'-'+(i+1),description:x.description,unit:x.unit,quantity:x.quantity,...(x.unitRate===undefined?{}:{unitRate:x.unitRate}),basis:'User-supplied schedule quantity; confirm manufacturer and specification.'});
 });
 return {currency:input.currency,lines,...(hasRates?{subtotal}:{}),totalPipeLengthM:totalLength,excavationVolumeM3:excavation,beddingVolumeM3:bedding,backfillVolumeM3:backfill,
  warnings:['Preliminary quantity take-off only. Confirm route geometry, trench sections, pipe pressure class, thrust restraint, valves, chambers, road crossings, wastage, testing and local measurement rules.',
   ...(hasRates?[]:['One or more unit rates are missing; a priced total is not available.'])]};
}
