/**
 * Traceable irrigation-water screening and filtration-capacity checks.
 * Project limits and manufacturer filtration criteria are user supplied;
 * this module does not invent universal water-quality acceptance thresholds.
 */
export type IrrigationWaterQualitySample={
 sampleDate:string;sourceDescription:string;laboratory:string;reportReference:string;
 pH:number;electricalConductivityDsM:number;totalSuspendedSolidsMgL:number;
 ironMgL:number;manganeseMgL:number;bicarbonateMgL:number;hardnessMgLAsCaCO3:number;
};
export type IrrigationWaterQualityCriteria={
 pHMinimum:number;pHMaximum:number;electricalConductivityMaximumDsM:number;
 totalSuspendedSolidsMaximumMgL:number;ironMaximumMgL:number;manganeseMaximumMgL:number;
 bicarbonateMaximumMgL:number;hardnessMaximumMgLAsCaCO3:number;cropSoilSalinityThresholdDsM?:number;
};
export type IrrigationFiltrationInput={
 designFlowM3h:number;allowableFiltrationRateM3hM2:number;providedFilterAreaM2:number;
 emitterPassageMicron:number;filterRatingMicron:number;maximumFilterToPassageRatio:number;
};
export type IrrigationWaterQualityResult={
 sample:IrrigationWaterQualitySample;criteria:IrrigationWaterQualityCriteria;filtration:IrrigationFiltrationInput;
 sampleDate:string;sourceDescription:string;laboratory:string;reportReference:string;
 exceedances:string[];withinProjectCriteria:boolean;
 requiredFilterAreaM2:number;providedFilterAreaM2:number;filtrationCapacityPass:boolean;
 filterToPassageRatio:number;filtrationRatingPass:boolean;leachingRequirementFraction?:number;warnings:string[];
};
const finite=(n:number)=>Number.isFinite(n);
function positive(name:string,value:number,allowZero=false):void{
 if(!finite(value)||(allowZero?value<0:value<=0))throw new RangeError(name+' must be finite and '+(allowZero?'non-negative.':'greater than zero.'));
}
export function assessIrrigationWaterQuality(
 sample:IrrigationWaterQualitySample,criteria:IrrigationWaterQualityCriteria,filtration:IrrigationFiltrationInput,
):IrrigationWaterQualityResult{
 const parsedSampleDate=typeof sample.sampleDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(sample.sampleDate)?Date.parse(sample.sampleDate+'T00:00:00Z'):NaN;
 if(!Number.isFinite(parsedSampleDate)||new Date(parsedSampleDate).toISOString().slice(0,10)!==sample.sampleDate||!sample.sourceDescription.trim()||!sample.laboratory.trim()||!sample.reportReference.trim())
  throw new Error('Water-quality sample requires a real YYYY-MM-DD date, source, laboratory and report reference for traceability.');
 const sampleValues:Record<string,number>={
  pH:sample.pH,electricalConductivityDsM:sample.electricalConductivityDsM,
  totalSuspendedSolidsMgL:sample.totalSuspendedSolidsMgL,ironMgL:sample.ironMgL,
  manganeseMgL:sample.manganeseMgL,bicarbonateMgL:sample.bicarbonateMgL,
  hardnessMgLAsCaCO3:sample.hardnessMgLAsCaCO3,
 };
 for(const [name,value] of Object.entries(sampleValues))positive('Sample '+name,value,true);
 if(sample.pH>14)throw new RangeError('Sample pH must not exceed 14.');
 for(const [name,value] of Object.entries(criteria))positive('Project criterion '+name,value,true);
 if(criteria.pHMinimum>=criteria.pHMaximum)throw new RangeError('Project pH minimum must be below its maximum.');
 for(const [name,value] of Object.entries(filtration))positive('Filtration '+name,value);
 const exceedances:string[]=[];
 const check=(condition:boolean,label:string)=>{if(condition)exceedances.push(label);};
 check(sample.pH<criteria.pHMinimum||sample.pH>criteria.pHMaximum,'Measured pH is outside the project acceptance range.');
 check(sample.electricalConductivityDsM>criteria.electricalConductivityMaximumDsM,'Electrical conductivity exceeds the project limit.');
 check(sample.totalSuspendedSolidsMgL>criteria.totalSuspendedSolidsMaximumMgL,'Total suspended solids exceed the project limit.');
 check(sample.ironMgL>criteria.ironMaximumMgL,'Iron exceeds the project limit; assess oxidation and precipitation risk.');
 check(sample.manganeseMgL>criteria.manganeseMaximumMgL,'Manganese exceeds the project limit; assess precipitation and clogging risk.');
 check(sample.bicarbonateMgL>criteria.bicarbonateMaximumMgL,'Bicarbonate exceeds the project limit; assess scaling and chemical-treatment requirements.');
 check(sample.hardnessMgLAsCaCO3>criteria.hardnessMaximumMgLAsCaCO3,'Hardness exceeds the project limit; assess scaling risk.');
 let leachingRequirementFraction:number|undefined;
 if(criteria.cropSoilSalinityThresholdDsM!==undefined){
  positive('Crop soil salinity threshold ECe',criteria.cropSoilSalinityThresholdDsM);
  const denominator=5*criteria.cropSoilSalinityThresholdDsM-sample.electricalConductivityDsM;
  if(denominator<=0)throw new RangeError('The entered crop-soil salinity threshold is too low for the measured irrigation-water EC; the FAO-29 leaching equation is not valid for these values.');
  leachingRequirementFraction=sample.electricalConductivityDsM/denominator;
  if(!finite(leachingRequirementFraction)||leachingRequirementFraction<0||leachingRequirementFraction>=1)
   throw new RangeError('Calculated leaching requirement must be between zero and one; review irrigation-water EC and crop soil-salinity threshold.');
 }
 const requiredFilterAreaM2=filtration.designFlowM3h/filtration.allowableFiltrationRateM3hM2;
 const providedFilterAreaM2=filtration.providedFilterAreaM2;
 const filterToPassageRatio=filtration.filterRatingMicron/filtration.emitterPassageMicron;
 const filtrationCapacityPass=finite(requiredFilterAreaM2)&&requiredFilterAreaM2>0&&providedFilterAreaM2>=requiredFilterAreaM2;
 const filtrationRatingPass=filterToPassageRatio<=filtration.maximumFilterToPassageRatio;
 const warnings:string[]=[];
 if(exceedances.length)warnings.push('Water quality is outside one or more user-defined project criteria. Obtain a treatment and materials assessment before design approval.');
 if(!filtrationCapacityPass)warnings.push('Provided filter area is below the calculated area required at the user-supplied filtration loading rate.');
 if(!filtrationRatingPass)warnings.push('Filter rating is coarser than the user-defined emitter-passage ratio permits.');
 if(leachingRequirementFraction!==undefined)warnings.push('Leaching requirement uses the FAO-29 approximate ECw/(5×ECe−ECw) relationship and the user-supplied crop ECe threshold. Confirm soil drainage, salinity distribution and local agronomic criteria before applying it.');
 warnings.push('Filter area is a preliminary hydraulic sizing check only. Confirm media type, vessel geometry, backwash flow, pressure loss, redundancy, solids loading and manufacturer data.');
 return {sample:{...sample},criteria:{...criteria},filtration:{...filtration},sampleDate:sample.sampleDate,sourceDescription:sample.sourceDescription,laboratory:sample.laboratory,
  reportReference:sample.reportReference,exceedances,withinProjectCriteria:exceedances.length===0,
  requiredFilterAreaM2,providedFilterAreaM2,filtrationCapacityPass,filterToPassageRatio,filtrationRatingPass,...(leachingRequirementFraction===undefined?{}:{leachingRequirementFraction}),warnings};
}
