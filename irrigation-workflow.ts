/**
 * Integrated AquaIrrigation calculation workflow.
 * Connects traceable crop coefficients, daily climate, soil-water balance,
 * equipment checks, source/storage reliability and pumping-energy estimates.
 * Missing evidence remains missing: the workflow never manufactures defaults.
 */
import {calculateDailyCropEvapotranspiration,type DailyClimateInput} from './irrigation-climate-engine';
import type {CropProfile} from './irrigation-crop-library';
import {simulateDailySoilWaterBalance,type SoilWaterBalanceConfig,type DailyWaterBalanceInput} from './irrigation-soil-water-balance';
import {designDripLateral,designSprinklerSet,designSubsurfaceDrip,designMicroSprinklerSet,designMechanizedIrrigation,designOpenChannel,designFurrowIrrigation,type DripDesignInput,type SprinklerDesignInput,type SubsurfaceDripInput,type MechanizedIrrigationInput,type OpenChannelDesignInput,type FurrowIrrigationInput} from './irrigation-equipment-design';
import {simulateSourceAndStorage,type SourceDay,type StorageConfig,calculatePumpingEnergy,type PumpEnergyInput} from './irrigation-source-energy';
import {buildIrrigationSchedule} from './irrigation-scheduling';
import {assessIrrigationWaterQuality,type IrrigationWaterQualitySample,type IrrigationWaterQualityCriteria,type IrrigationFiltrationInput} from './irrigation-water-quality';
import {designSolarPumpSystem,type SolarPumpDesignInput,type SolarPumpDesignResult} from './irrigation-solar-energy';

export type IrrigationEvidenceStatus='verified'|'provisional'|'user-measured';
export type IrrigationClimateEvidence={source:string;station:string;datasetVersion:string;status:IrrigationEvidenceStatus};
export type IrrigationSoilEvidence={source:string;sampleDate:string;sampleDepthM:number;status:IrrigationEvidenceStatus};
export type IrrigationSourceEvidence={sourceName:string;assessmentReference:string;assessmentDate:string;status:IrrigationEvidenceStatus};
export type IrrigationWorkflowInput={
 crop:CropProfile;
 climateEvidence:IrrigationClimateEvidence;
 soilEvidence:IrrigationSoilEvidence;
 plantingDate:string;
 fieldAreaHa:number;
 fieldAreaBasis:string;
 targetRefillFraction:number;
 terrainEvidence?:{routeId:string;routeName:string;demSource:string;resolutionM:number;crs:string;startElevationM:number;endElevationM:number;minimumElevationM:number;maximumElevationM:number;totalAscentM:number;totalDescentM:number;profileSampleCount:number;routeLengthM:number};
 climate:DailyClimateInput[];
 soil:SoilWaterBalanceConfig;
 rainfallRunoffIrrigation:Omit<DailyWaterBalanceInput,'etcMm'>[];
 equipment:
  | {method:'drip';input:DripDesignInput}
  | {method:'sprinkler';input:SprinklerDesignInput}
  | {method:'micro-sprinkler';input:SprinklerDesignInput}
  | {method:'subsurface-drip';input:SubsurfaceDripInput}
  | {method:'mechanized';input:MechanizedIrrigationInput}
  | {method:'open-channel';input:OpenChannelDesignInput}
  | {method:'furrow';input:FurrowIrrigationInput}
  | {method:'other';designBasis:string};
 source?:{days:SourceDay[];storage:StorageConfig};
 sourceEvidence?:IrrigationSourceEvidence;
 pumping?:PumpEnergyInput;
 solarDesign?:Omit<SolarPumpDesignInput,'dailyEnergyKwh'|'peakElectricalLoadKw'>;
 waterQuality?:{sample:IrrigationWaterQualitySample;criteria:IrrigationWaterQualityCriteria;filtration:IrrigationFiltrationInput};
};
export type IrrigationWorkflowResult={
 cropEt:Array<{date:string;dayAfterPlanting:number;etoMmDay:number;kc:number;etcMmDay:number;kcStageFrom:string;kcStageTo:string;qualityFlags:string[]}>;
 soilWater:ReturnType<typeof simulateDailySoilWaterBalance>;
 schedule:ReturnType<typeof buildIrrigationSchedule>;
 equipment:ReturnType<typeof designDripLateral>|ReturnType<typeof designSprinklerSet>|ReturnType<typeof designSubsurfaceDrip>|ReturnType<typeof designMicroSprinklerSet>|ReturnType<typeof designMechanizedIrrigation>|ReturnType<typeof designOpenChannel>|ReturnType<typeof designFurrowIrrigation>|{method:'other';designBasis:string};
 source?:ReturnType<typeof simulateSourceAndStorage>;
 pumping?:ReturnType<typeof calculatePumpingEnergy>;
 solar?:SolarPumpDesignResult;
 waterQuality?:ReturnType<typeof assessIrrigationWaterQuality>;
 designChecks:string[];
 evidence:{cropStatus:string;cropSource:string;cropSourceVersion:string;climateRecordCount:number;
  climateSource:string;climateStation:string;climateDatasetVersion:string;climateStatus:IrrigationEvidenceStatus;
  soilSource:string;soilSampleDate:string;soilSampleDepthM:number;soilStatus:IrrigationEvidenceStatus;
  fieldAreaHa:number;fieldAreaBasis:string;targetRefillFraction:number;equipmentBasis:string;
  terrainRouteName?:string;terrainDemSource?:string;terrainResolutionM?:number;terrainCrs?:string;
  terrainStartElevationM?:number;terrainEndElevationM?:number;terrainRouteLengthM?:number;
  sourceName?:string;sourceAssessmentReference?:string;sourceAssessmentDate?:string;sourceStatus?:IrrigationEvidenceStatus};
};
function parseDateOnly(value:string,label:string):number {
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(label+' must use YYYY-MM-DD format.');
 const timestamp=Date.parse(value+'T00:00:00Z');
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==value) throw new Error(label+' is not a real calendar date.');
 return timestamp;
}
function dayNumber(plantingDate:string,date:string):number {
 const start=parseDateOnly(plantingDate,'Planting date'),current=parseDateOnly(date,'Climate date');
 const days=Math.round((current-start)/86400000);
 if(days<0) throw new RangeError('Climate record precedes the planting date.');
 return days;
}
function validateContinuousDailySeries(input:IrrigationWorkflowInput):void {
 let previous:number|undefined;
 for(let i=0;i<input.climate.length;i++){
  const climateDate=parseDateOnly(input.climate[i].date,'Climate date at row '+(i+1));
  const waterDate=parseDateOnly(input.rainfallRunoffIrrigation[i].day,'Water-balance date at row '+(i+1));
  if(climateDate!==waterDate) throw new Error('Climate and rainfall/irrigation dates must match at row '+(i+1)+'.');
  if(previous!==undefined&&climateDate-previous!==86400000)
   throw new Error('Daily simulation requires unique, consecutive calendar dates. A missing, duplicate or out-of-order day was found at row '+(i+1)+'. Import a complete daily series before running the continuous soil-water balance.');
  previous=climateDate;
 }
 if(input.source){
  if(!input.sourceEvidence||!input.sourceEvidence.sourceName.trim()||!input.sourceEvidence.assessmentReference.trim()||!['verified','provisional','user-measured'].includes(input.sourceEvidence.status))
   throw new Error('Source reliability requires a named water source, assessment reference and evidence status.');
  parseDateOnly(input.sourceEvidence.assessmentDate,'Water-source assessment date');
  if(input.source.days.length!==input.climate.length)
   throw new Error('Daily source-allocation records must cover exactly the same dates as the climate and soil-water series.');
  input.source.days.forEach((day,i)=>{
   if(parseDateOnly(day.day,'Source-allocation date at row '+(i+1))!==parseDateOnly(input.climate[i].date,'Climate date at row '+(i+1)))
    throw new Error('Source-allocation dates must match climate dates row by row.');
  });
 }
}
export function calculateIrrigationWorkflow(input:IrrigationWorkflowInput):IrrigationWorkflowResult {
 if(!input.climateEvidence||!input.climateEvidence.source.trim()||!input.climateEvidence.station.trim()||!input.climateEvidence.datasetVersion.trim()||!['verified','provisional','user-measured'].includes(input.climateEvidence.status))
  throw new Error('Climate evidence requires source, station, dataset version and a valid evidence status.');
 if(!input.soilEvidence||!input.soilEvidence.source.trim()||!['verified','provisional','user-measured'].includes(input.soilEvidence.status))
  throw new Error('Soil evidence requires a source and valid evidence status.');
 parseDateOnly(input.soilEvidence.sampleDate,'Soil sample date');
 if(!Number.isFinite(input.soilEvidence.sampleDepthM)||input.soilEvidence.sampleDepthM<=0)throw new RangeError('Soil sample depth must be greater than zero.');
 if(!Number.isFinite(input.fieldAreaHa)||input.fieldAreaHa<=0||!input.fieldAreaBasis.trim())
  throw new Error('A positive field area and its measured or surveyed source must be supplied.');
 if(!Number.isFinite(input.targetRefillFraction)||input.targetRefillFraction<0||input.targetRefillFraction>=input.soil.allowableDepletionFraction)
  throw new RangeError('A target refill fraction must be supplied and be lower than the allowable depletion fraction.');
 if(input.terrainEvidence){
  const t=input.terrainEvidence;
  if(!t.routeId.trim()||!t.routeName.trim()||!t.demSource.trim()||!t.crs.trim()||![t.resolutionM,t.startElevationM,t.endElevationM,t.minimumElevationM,t.maximumElevationM,t.totalAscentM,t.totalDescentM,t.routeLengthM,t.profileSampleCount].every(Number.isFinite)||t.resolutionM<=0||!Number.isInteger(t.profileSampleCount)||t.profileSampleCount<2||t.routeLengthM<=0||t.totalAscentM<0||t.totalDescentM<0||t.maximumElevationM<t.minimumElevationM)
   throw new Error('Selected terrain route profile is incomplete or has invalid units/metadata.');
 }
 if(!input.climate.length) throw new Error('At least one climate observation is required.');
 if(input.climate.length!==input.rainfallRunoffIrrigation.length)
  throw new Error('Climate and daily rainfall/irrigation records must have matching lengths.');
 validateContinuousDailySeries(input);
 const cropEt=input.climate.map(c=>{
  const d=dayNumber(input.plantingDate,c.date);
  const r=calculateDailyCropEvapotranspiration(c,input.crop,d);
  return {date:r.date,dayAfterPlanting:d,etoMmDay:r.etoMmDay,kc:r.kc,etcMmDay:r.etcMmDay,
   kcStageFrom:r.kcStageFrom,kcStageTo:r.kcStageTo,qualityFlags:r.qualityFlags};
 });
 const daily=input.rainfallRunoffIrrigation.map((d,i)=>({...d,etcMm:cropEt[i].etcMmDay}));
 const soilWater=simulateDailySoilWaterBalance(input.soil,daily);
 const waterQuality=input.waterQuality?assessIrrigationWaterQuality(input.waterQuality.sample,input.waterQuality.criteria,input.waterQuality.filtration):undefined;
 const schedule=buildIrrigationSchedule({days:cropEt.map((row,i)=>({date:row.date,etcMm:row.etcMmDay,rainfallMm:input.rainfallRunoffIrrigation[i].rainfallMm,runoffMm:input.rainfallRunoffIrrigation[i].runoffMm})),fieldCapacityPct:input.soil.fieldCapacityPct,wiltingPointPct:input.soil.wiltingPointPct,rootDepthM:input.soil.rootDepthM,allowableDepletionFraction:input.soil.allowableDepletionFraction,applicationEfficiencyFraction:input.soil.applicationEfficiencyFraction,initialDepletionMm:input.soil.initialDepletionMm,fieldAreaHa:input.fieldAreaHa,targetRefillFraction:input.targetRefillFraction,leachingRequirementFraction:waterQuality?.leachingRequirementFraction});
 const equipment=input.equipment.method==='drip'
  ?designDripLateral(input.equipment.input)
  :input.equipment.method==='subsurface-drip'
   ?designSubsurfaceDrip(input.equipment.input)
   :input.equipment.method==='sprinkler'
    ?designSprinklerSet(input.equipment.input)
    :input.equipment.method==='micro-sprinkler'
     ?designMicroSprinklerSet(input.equipment.input)
     :input.equipment.method==='mechanized'
    ?designMechanizedIrrigation(input.equipment.input)
    :input.equipment.method==='open-channel'
     ?designOpenChannel(input.equipment.input)
     :input.equipment.method==='furrow'
      ?designFurrowIrrigation(input.equipment.input)
      :{method:'other' as const,designBasis:input.equipment.designBasis};
 if(input.equipment.method==='other'&&!input.equipment.designBasis.trim())
  throw new Error('Describe the design basis for the selected irrigation method.');
 const source=input.source?simulateSourceAndStorage(input.source.days,input.source.storage):undefined;
 const pumping=input.pumping?calculatePumpingEnergy(input.pumping):undefined;
 if(input.solarDesign&&!pumping)throw new Error('Solar pump sizing requires a complete pump duty and energy calculation.');
 const solar=input.solarDesign&&pumping?designSolarPumpSystem({...input.solarDesign,dailyEnergyKwh:pumping.dailyEnergyKwh,peakElectricalLoadKw:pumping.electricalInputKw}):undefined;
 const checks:string[]=[];
 if(input.source){
  const scheduledByDate=new Map(schedule.events.map(event=>[event.date,event.grossVolumeM3]));
  for(const day of input.source.days){
   const scheduled=scheduledByDate.get(day.day)??0;
   const difference=Math.abs(day.irrigationDemandM3-scheduled);
   if(difference>Math.max(.1,scheduled*.05))checks.push('Water-source allocation irrigation demand on '+day.day+' ('+day.irrigationDemandM3.toFixed(2)+' m³) differs from the calculated soil-water schedule ('+scheduled.toFixed(2)+' m³). Reconcile the daily source demand before relying on source reliability.');
  }
 }
 if(pumping)checks.push(...pumping.warnings);
 if(solar)checks.push(...solar.warnings);
 if(input.soilEvidence.sampleDepthM<input.soil.rootDepthM)checks.push('Soil sample depth is shallower than the modelled effective root depth; confirm that the field-capacity and wilting-point values represent the full active root zone.');
 if('applicationEfficiencyPct' in equipment&&input.equipment.method==='furrow'&&Math.abs(equipment.applicationEfficiencyPct/100-input.soil.applicationEfficiencyFraction)>.05)
  checks.push('Calculated furrow application efficiency differs from the root-zone scheduling efficiency by more than five percentage points; reconcile the two before issuing the irrigation schedule.');
 if(input.terrainEvidence&&pumping){
  const terrainRise=input.terrainEvidence.endElevationM-input.terrainEvidence.startElevationM;
  if(terrainRise>0&&input.pumping!.totalDynamicHeadM<terrainRise)checks.push('Entered pump total dynamic head is below the positive terrain-profile elevation rise; include static lift, required delivery pressure and all losses.');
 }
 cropEt.forEach(row=>row.qualityFlags.forEach(flag=>checks.push(row.date+': '+flag)));
 if(soilWater.some(r=>r.stressed)) checks.push('Crop water stress occurs on one or more simulated days.');
 if(soilWater.some(r=>Math.abs(r.waterBalanceResidualMm)>1e-7)) checks.push('Daily soil-water balance residual exceeds numerical tolerance.');
 if('warnings' in equipment) checks.push(...equipment.warnings);
 if(source&&source.totalDeficitM3>1e-6) checks.push('Available source and storage do not meet the full irrigation demand series.');
 if(waterQuality){checks.push(...waterQuality.exceedances,...waterQuality.warnings);}
 checks.push(...schedule.warnings);
 checks.push('Verify crop profile, weather station representativeness, soil sampling depth, infiltration, water rights and equipment manufacturer data before issue for construction.');
 return {cropEt,soilWater,schedule,equipment,source,pumping,solar,waterQuality,designChecks:checks,
  evidence:{cropStatus:input.crop.provenance.status,cropSource:input.crop.provenance.source,
   cropSourceVersion:input.crop.provenance.sourceVersion,climateRecordCount:input.climate.length,
   climateSource:input.climateEvidence.source,climateStation:input.climateEvidence.station,
   climateDatasetVersion:input.climateEvidence.datasetVersion,climateStatus:input.climateEvidence.status,
   soilSource:input.soilEvidence.source,soilSampleDate:input.soilEvidence.sampleDate,
   soilSampleDepthM:input.soilEvidence.sampleDepthM,soilStatus:input.soilEvidence.status,
   fieldAreaHa:input.fieldAreaHa,fieldAreaBasis:input.fieldAreaBasis,targetRefillFraction:input.targetRefillFraction,equipmentBasis:input.equipment.method,
   ...(input.terrainEvidence?{terrainRouteName:input.terrainEvidence.routeName,terrainDemSource:input.terrainEvidence.demSource,terrainResolutionM:input.terrainEvidence.resolutionM,terrainCrs:input.terrainEvidence.crs,terrainStartElevationM:input.terrainEvidence.startElevationM,terrainEndElevationM:input.terrainEvidence.endElevationM,terrainRouteLengthM:input.terrainEvidence.routeLengthM}:{}),
   ...(input.sourceEvidence?{sourceName:input.sourceEvidence.sourceName,sourceAssessmentReference:input.sourceEvidence.assessmentReference,sourceAssessmentDate:input.sourceEvidence.assessmentDate,sourceStatus:input.sourceEvidence.status}:{})}};
}
