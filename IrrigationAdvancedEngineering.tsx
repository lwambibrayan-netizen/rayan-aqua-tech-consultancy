import {useEffect,useMemo,useState} from 'react';
import {Activity,CloudSun,FileText,Leaf,MapPin,Play,ShieldCheck,TriangleAlert} from 'lucide-react';
import {calculateIrrigationWorkflow,type IrrigationWorkflowResult} from './irrigation-workflow';
import type {IrrigationWorkflowInput} from './irrigation-workflow';
import {parseIrrigationClimateCsv,IRRIGATION_CLIMATE_CSV_TEMPLATE,IRRIGATION_SOURCE_CLIMATE_CSV_TEMPLATE,type ImportedDailyRecord} from './irrigation-climate-import';
import {irrigationWorkflowCsv} from './irrigation-workflow-export';
import {calculateIrrigationBoq,type IrrigationBoqResult} from './irrigation-boq';
import {buildIrrigationCadPipe,extractIrrigationPipeRuns} from './irrigation-cad-bridge';
import {measureWgs84FieldFeatures} from './irrigation-gis-spatial';
import IrrigationTerrainProfile3D from './IrrigationTerrainProfile3D';
import type {WaterCadComponent,WaterCadDocument} from './water-cad';
import {exportWaterNetworkToEpanet} from './water-network-engineering';
import {IRRIGATION_CROP_CATALOGUE} from './irrigation-crop-catalogue';

const initial:Omit<IrrigationWorkflowInput,'crop'|'climate'|'rainfallRunoffIrrigation'|'climateEvidence'|'soilEvidence'|'soil'|'fieldAreaHa'|'fieldAreaBasis'|'equipment'|'targetRefillFraction'>={
 plantingDate:'',
};
const number=(v:string)=>v===''?0:Number(v);
export default function IrrigationAdvancedEngineering({onSave,onSaveBoq,onSaveCad,onSendCadToEpanet,selectedCrop,initialData,initialBoq,drawingData,gisFeatures=[],terrainResults,onCalculated}:{onSave?:(data:any)=>Promise<void>;onSaveBoq?:(data:any)=>Promise<void>;onSaveCad?:(component:WaterCadComponent)=>Promise<void>;onSendCadToEpanet?:(inp:string,idMap:any[])=>void;selectedCrop?:string;onCalculated?:(result:IrrigationWorkflowResult,input:IrrigationWorkflowInput)=>void;initialData?:any;initialBoq?:any;drawingData?:any;gisFeatures?:any[];terrainResults?:any}) {
 const [cropName,setCropName]=useState(selectedCrop&&selectedCrop!=='Custom / source-backed profile'?selectedCrop:'');const [cropPresetId,setCropPresetId]=useState('');const [region,setRegion]=useState('');const [source,setSource]=useState('');
 const [version,setVersion]=useState('');const [cropStatus,setCropStatus]=useState<'verified'|'provisional'|'user-measured'|''>('');const [cropConfidence,setCropConfidence]=useState<'high'|'medium'|'low'|''>('');const [kcStart,setKcStart]=useState('');const [kcDevelopment,setKcDevelopment]=useState('');const [kcMid,setKcMid]=useState('');const [kcEnd,setKcEnd]=useState('');const [initialDays,setInitialDays]=useState('');const [developmentDays,setDevelopmentDays]=useState('');const [midDays,setMidDays]=useState('');const [lateDays,setLateDays]=useState('');
 const [plantingDate,setPlantingDate]=useState(initial.plantingDate);
 const [fieldAreaHa,setFieldAreaHa]=useState('');const [fieldAreaBasis,setFieldAreaBasis]=useState('');
 const [selectedTerrainRouteId,setSelectedTerrainRouteId]=useState('');const [terrainViewMode,setTerrainViewMode]=useState<'2d'|'3d'|'analytical'>('2d');
 const gisFieldMeasurements=useMemo(()=>measureWgs84FieldFeatures(gisFeatures),[gisFeatures]);
 const terrainRoutes=useMemo(()=>Array.isArray(terrainResults?.routes)?terrainResults.routes:[],[terrainResults]);
 const selectedTerrainRoute=terrainRoutes.find((route:any)=>String(route.id)===selectedTerrainRouteId);
 const terrainProfilePoints=selectedTerrainRoute?.profile_result?.profile??[];
 const terrainProfileSvgPoints=useMemo(()=>{
  if(terrainProfilePoints.length<2)return '';
  const xs=terrainProfilePoints.map((p:any)=>p.chainage_m),ys=terrainProfilePoints.map((p:any)=>p.elevation_m);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  return terrainProfilePoints.map((p:any)=>((p.chainage_m-minX)/Math.max(1,maxX-minX)*660+20).toFixed(1)+','+(180-(p.elevation_m-minY)/Math.max(1,maxY-minY)*140).toFixed(1)).join(' ');
 },[terrainProfilePoints]);
 const selectedTerrainEvidence=useMemo(()=>{
  if(!selectedTerrainRoute)return undefined;
  const profile=selectedTerrainRoute.profile_result?.profile??[];
  if(profile.length<2||profile.some((point:any)=>!Number.isFinite(point.chainage_m)||!Number.isFinite(point.elevation_m)))return undefined;
  const valid=profile;
  const first=valid[0],last=valid[valid.length-1],summary=selectedTerrainRoute.profile_result,dem=terrainResults?.dem??{};
  const evidence={routeId:String(selectedTerrainRoute.id),routeName:String(selectedTerrainRoute.name??selectedTerrainRoute.id),
   demSource:String(dem.source??''),resolutionM:Number(dem.resolution_m),crs:String(dem.crs??''),
   startElevationM:Number(first.elevation_m),endElevationM:Number(last.elevation_m),
   minimumElevationM:Number(summary.minimum_elevation_m),maximumElevationM:Number(summary.maximum_elevation_m),
   totalAscentM:Number(summary.total_ascent_m),totalDescentM:Number(summary.total_descent_m),
   profileSampleCount:valid.length,routeLengthM:Number(summary.length_m)};
  return evidence.demSource&&evidence.crs&&[evidence.resolutionM,evidence.startElevationM,evidence.endElevationM,evidence.minimumElevationM,evidence.maximumElevationM,evidence.totalAscentM,evidence.totalDescentM,evidence.routeLengthM].every(Number.isFinite)&&evidence.resolutionM>0&&evidence.routeLengthM>0?evidence:undefined;
 },[selectedTerrainRoute,terrainResults]);
 const [climateSource,setClimateSource]=useState('');const [climateStation,setClimateStation]=useState('');const [climateVersion,setClimateVersion]=useState('');const [climateStatus,setClimateStatus]=useState<'verified'|'provisional'|'user-measured'|''>('');
 const [soilSource,setSoilSource]=useState('');const [soilSampleDate,setSoilSampleDate]=useState('');const [soilSampleDepth,setSoilSampleDepth]=useState('');const [soilStatus,setSoilStatus]=useState<'verified'|'provisional'|'user-measured'|''>('');
 const [date,setDate]=useState('');const [tmin,setTmin]=useState('');const [tmax,setTmax]=useState('');
 const [rh,setRh]=useState('');const [wind,setWind]=useState('');const [solar,setSolar]=useState('');
 const [ra,setRa]=useState('');const [elevation,setElevation]=useState('');
 const [rain,setRain]=useState('');const [runoff,setRunoff]=useState('');const [irrigation,setIrrigation]=useState('');
 const [fc,setFc]=useState('');const [wp,setWp]=useState('');const [root,setRoot]=useState('');const [initialDepletion,setInitialDepletion]=useState('');const [targetRefill,setTargetRefill]=useState('');
 const [depletion,setDepletion]=useState('');const [efficiency,setEfficiency]=useState('');
 const [result,setResult]=useState<IrrigationWorkflowResult|null>(null);const [lastInput,setLastInput]=useState<IrrigationWorkflowInput|null>(null);const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);const [imported,setImported]=useState<ImportedDailyRecord[]>([]);const [importWarnings,setImportWarnings]=useState<string[]>([]);
 const [equipmentMethod,setEquipmentMethod]=useState<'drip'|'subsurface-drip'|'sprinkler'|'micro-sprinkler'|'mechanized'|'open-channel'|'furrow'|'other'|''>('');const [otherEquipmentBasis,setOtherEquipmentBasis]=useState('');
 const [emitterK,setEmitterK]=useState('');const [emitterX,setEmitterX]=useState('');const [minPressure,setMinPressure]=useState('');const [maxPressure,setMaxPressure]=useState('');
 const [emittersPerPlant,setEmittersPerPlant]=useState('');const [plantSpacing,setPlantSpacing]=useState('');const [lateralLength,setLateralLength]=useState('');const [lateralFlow,setLateralFlow]=useState('');const [targetEu,setTargetEu]=useState('');
 const [subsurfaceDepth,setSubsurfaceDepth]=useState('');const [flushVelocity,setFlushVelocity]=useState('');const [minimumFlushVelocity,setMinimumFlushVelocity]=useState('');
 const [equipmentApplicationEfficiency,setEquipmentApplicationEfficiency]=useState('');const [sprinklerFlow,setSprinklerFlow]=useState('');const [sprinklerSpacing,setSprinklerSpacing]=useState('');const [lateralSpacing,setLateralSpacing]=useState('');const [infiltration,setInfiltration]=useState('');const [setHours,setSetHours]=useState('');
 const [mechanizedType,setMechanizedType]=useState<'centre-pivot'|'linear-move'|''>('');const [mechanizedFlow,setMechanizedFlow]=useState('');const [travelSpeed,setTravelSpeed]=useState('');const [wettedWidth,setWettedWidth]=useState('');const [targetNetDepth,setTargetNetDepth]=useState('');
 const [canalFlow,setCanalFlow]=useState('');const [canalWidth,setCanalWidth]=useState('');const [canalDepth,setCanalDepth]=useState('');const [canalSideSlope,setCanalSideSlope]=useState('');const [canalBedSlope,setCanalBedSlope]=useState('');const [canalManningN,setCanalManningN]=useState('');const [canalFreeboard,setCanalFreeboard]=useState('');const [canalMaxVelocity,setCanalMaxVelocity]=useState('');
 const [furrowLength,setFurrowLength]=useState('');const [furrowSpacing,setFurrowSpacing]=useState('');const [furrowWettedWidth,setFurrowWettedWidth]=useState('');const [furrowInflow,setFurrowInflow]=useState('');const [furrowAdvance,setFurrowAdvance]=useState('');const [furrowCutoff,setFurrowCutoff]=useState('');const [furrowK,setFurrowK]=useState('');const [furrowA,setFurrowA]=useState('');const [furrowBasicInfiltration,setFurrowBasicInfiltration]=useState('');const [furrowTargetDepth,setFurrowTargetDepth]=useState('');
 const [pumpFlow,setPumpFlow]=useState('');const [pumpTdh,setPumpTdh]=useState('');const [pumpEff,setPumpEff]=useState('');const [motorEff,setMotorEff]=useState('');const [pumpHours,setPumpHours]=useState('');const [tariff,setTariff]=useState('');const [npshAvailable,setNpshAvailable]=useState('');const [npshRequired,setNpshRequired]=useState('');const [npshMargin,setNpshMargin]=useState('');const [solarPsh,setSolarPsh]=useState('');const [solarPr,setSolarPr]=useState('');const [solarInverterEfficiency,setSolarInverterEfficiency]=useState('');const [solarReserve,setSolarReserve]=useState('');const [solarAutonomy,setSolarAutonomy]=useState('');const [solarDod,setSolarDod]=useState('');const [solarBatteryEfficiency,setSolarBatteryEfficiency]=useState('');const [solarGridContribution,setSolarGridContribution]=useState('');
 const [storageCapacity,setStorageCapacity]=useState('');const [initialStorage,setInitialStorage]=useState('');const [minimumStorage,setMinimumStorage]=useState('');
 const [waterSourceName,setWaterSourceName]=useState('');const [sourceAssessment,setSourceAssessment]=useState('');const [sourceAssessmentDate,setSourceAssessmentDate]=useState('');const [sourceStatus,setSourceStatus]=useState<'verified'|'provisional'|'user-measured'|''>('');
 const [wqSampleDate,setWqSampleDate]=useState('');const [wqSource,setWqSource]=useState('');const [wqLab,setWqLab]=useState('');const [wqReport,setWqReport]=useState('');
 const [wqPh,setWqPh]=useState('');const [wqEc,setWqEc]=useState('');const [wqTss,setWqTss]=useState('');const [wqIron,setWqIron]=useState('');const [wqManganese,setWqManganese]=useState('');const [wqBicarbonate,setWqBicarbonate]=useState('');const [wqHardness,setWqHardness]=useState('');
 const [wqEce,setWqEce]=useState('');const [wqPhMin,setWqPhMin]=useState('');const [wqPhMax,setWqPhMax]=useState('');const [wqEcMax,setWqEcMax]=useState('');const [wqTssMax,setWqTssMax]=useState('');const [wqIronMax,setWqIronMax]=useState('');const [wqManganeseMax,setWqManganeseMax]=useState('');const [wqBicarbonateMax,setWqBicarbonateMax]=useState('');const [wqHardnessMax,setWqHardnessMax]=useState('');
 const [filterFlow,setFilterFlow]=useState('');const [filterLoading,setFilterLoading]=useState('');const [filterArea,setFilterArea]=useState('');const [emitterPassage,setEmitterPassage]=useState('');const [filterRating,setFilterRating]=useState('');const [filterRatio,setFilterRatio]=useState('');
 const [boqCurrency,setBoqCurrency]=useState('KES');const [boqPipeId,setBoqPipeId]=useState('');const [boqPipeDesc,setBoqPipeDesc]=useState('');const [boqMaterial,setBoqMaterial]=useState('');const [boqDiameter,setBoqDiameter]=useState('');const [boqLength,setBoqLength]=useState('');const [boqRate,setBoqRate]=useState('');
 const [trenchWidth,setTrenchWidth]=useState('');const [trenchDepth,setTrenchDepth]=useState('');const [bedding,setBedding]=useState('');const [backfillFactor,setBackfillFactor]=useState('');const [boqResult,setBoqResult]=useState<IrrigationBoqResult|null>(null);const [boqInput,setBoqInput]=useState<any>(null);
 const cadPipeRuns=useMemo(()=>extractIrrigationPipeRuns(drawingData?.waterCad?.components??[]),[drawingData]);
 const canCalculateBoq=Boolean([trenchWidth,trenchDepth,bedding,backfillFactor].every(v=>v.trim()!=='')&&(cadPipeRuns.pipeRuns.length+cadPipeRuns.fittings.length+cadPipeRuns.equipment.length>0||[boqPipeId,boqPipeDesc,boqMaterial,boqDiameter,boqLength].every(v=>v.trim()!=='')));
 const [cadPressureClass,setCadPressureClass]=useState('');const [cadStartX,setCadStartX]=useState('');const [cadStartY,setCadStartY]=useState('');const [cadEndX,setCadEndX]=useState('');const [cadEndY,setCadEndY]=useState('');const [cadStartZ,setCadStartZ]=useState('');const [cadEndZ,setCadEndZ]=useState('');const [cadFlow,setCadFlow]=useState('');const [cadPressure,setCadPressure]=useState('');const [cadBusy,setCadBusy]=useState(false);
 useEffect(()=>{if(initialData?.input)return;const preset=IRRIGATION_CROP_CATALOGUE.find(item=>item.name===selectedCrop);if(!preset)return;setCropPresetId(preset.id);setCropName(preset.name);setSource(preset.source);setVersion(preset.sourceVersion);setKcStart(String(preset.kcInitial));setKcDevelopment(String(preset.kcDevelopment));setKcMid(String(preset.kcMid));setKcEnd(String(preset.kcLate));setCropStatus('provisional');setCropConfidence('low');},[selectedCrop,initialData?.input?.crop?.id]);
 useEffect(()=>{const saved=initialData;if(saved){
  if(saved.result)setResult(saved.result);if(saved.input)setLastInput(saved.input);if(saved.boq)setBoqResult(saved.boq);
  if(saved.boqInput){const q=saved.boqInput;setBoqInput(q);setBoqCurrency(q.currency??'KES');setBoqPipeId(q.pipeRuns?.[0]?.id??'');setBoqPipeDesc(q.pipeRuns?.[0]?.description??'');setBoqMaterial(q.pipeRuns?.[0]?.material??'');setBoqDiameter(String(q.pipeRuns?.[0]?.nominalDiameterMm??''));setBoqLength(String(q.pipeRuns?.[0]?.lengthM??''));setTrenchWidth(String(q.trenchWidthM??''));setTrenchDepth(String(q.trenchDepthM??''));setBedding(String(q.beddingThicknessM??''));setBackfillFactor(String(q.backfillBulkingFactor??''));}
  const input=saved.input;if(input){
   setPlantingDate(input.plantingDate);setCropName(input.crop.name);setCropPresetId(IRRIGATION_CROP_CATALOGUE.some(item=>item.id===input.crop.id)?input.crop.id:'');setRegion(input.crop.region);setFieldAreaHa(String(input.fieldAreaHa??''));setFieldAreaBasis(input.fieldAreaBasis??'');if(input.terrainEvidence)setSelectedTerrainRouteId(input.terrainEvidence.routeId);
   if(input.climateEvidence){setClimateSource(input.climateEvidence.source);setClimateStation(input.climateEvidence.station);setClimateVersion(input.climateEvidence.datasetVersion);setClimateStatus(input.climateEvidence.status);}
   if(input.soilEvidence){setSoilSource(input.soilEvidence.source);setSoilSampleDate(input.soilEvidence.sampleDate);setSoilSampleDepth(String(input.soilEvidence.sampleDepthM));setSoilStatus(input.soilEvidence.status);}
   setSource(input.crop.provenance.source);setVersion(input.crop.provenance.sourceVersion);setCropStatus(input.crop.provenance.status);setCropConfidence(input.crop.provenance.confidence);
   setKcStart(String(input.crop.stages[0]?.kc??''));setKcDevelopment(String(input.crop.stages[Math.min(2,input.crop.stages.length-1)]?.kc??''));setKcMid(String(input.crop.stages[Math.min(3,input.crop.stages.length-1)]?.kc??''));setKcEnd(String(input.crop.stages[input.crop.stages.length-1]?.kc??''));if(input.crop.stages.length>=6){setInitialDays(String(input.crop.stages[1].day));setDevelopmentDays(String(input.crop.stages[3].day-input.crop.stages[1].day));setMidDays(String(input.crop.stages[4].day-input.crop.stages[3].day));setLateDays(String(input.crop.stages[5].day-input.crop.stages[4].day));}
   setFc(String(input.soil.fieldCapacityPct));setWp(String(input.soil.wiltingPointPct));setRoot(String(input.soil.rootDepthM));setInitialDepletion(String(input.soil.initialDepletionMm??''));setTargetRefill(String(input.targetRefillFraction??''));
   setDepletion(String(input.soil.allowableDepletionFraction));setEfficiency(String(input.soil.applicationEfficiencyFraction));
   if(input.climate.length===1){const d=input.climate[0];setDate(d.date);setTmin(String(d.tminC));setTmax(String(d.tmaxC));setRh(String(d.relativeHumidityMeanPct));setWind(String(d.windSpeed2mMs));setSolar(String(d.solarRadiationMjM2Day));setRa(String(d.extraterrestrialRadiationMjM2Day));setElevation(String(d.elevationM));}
   if(input.climate.length>1){setImported(input.climate.map((climate:any,i:number)=>({climate,water:input.rainfallRunoffIrrigation[i],...(input.source?.days[i]?{source:input.source.days[i]}:{})})));}
   if(input.equipment.method==='drip'){setEquipmentMethod('drip');const d=input.equipment.input;setEmitterK(String(d.emitterCoefficientLphBarX));setEmitterX(String(d.pressureExponent));setMinPressure(String(d.minimumEmitterPressureBar));setMaxPressure(String(d.maximumEmitterPressureBar));setEmittersPerPlant(String(d.emittersPerPlant));setPlantSpacing(String(d.plantSpacingM));setLateralLength(String(d.lateralLengthM));setLateralFlow(String(d.lateralFlowLps));setTargetEu(String(d.targetEmissionUniformityPct));}
   if(input.equipment.method==='subsurface-drip'){setEquipmentMethod('subsurface-drip');const d=input.equipment.input;setEmitterK(String(d.emitterCoefficientLphBarX));setEmitterX(String(d.pressureExponent));setMinPressure(String(d.minimumEmitterPressureBar));setMaxPressure(String(d.maximumEmitterPressureBar));setEmittersPerPlant(String(d.emittersPerPlant));setPlantSpacing(String(d.plantSpacingM));setLateralLength(String(d.lateralLengthM));setLateralFlow(String(d.lateralFlowLps));setTargetEu(String(d.targetEmissionUniformityPct));setSubsurfaceDepth(String(d.installationDepthM));setFlushVelocity(String(d.flushVelocityMs));setMinimumFlushVelocity(String(d.minimumFlushVelocityMs));}
   if(input.equipment.method==='sprinkler'){setEquipmentMethod('sprinkler');const d=input.equipment.input;setEquipmentApplicationEfficiency(String(d.applicationEfficiencyPct));setSprinklerFlow(String(d.sprinklerFlowM3h));setSprinklerSpacing(String(d.sprinklerSpacingAlongM));setLateralSpacing(String(d.lateralSpacingM));setInfiltration(String(d.soilInfiltrationRateMmHour));setSetHours(String(d.operatingHoursPerSet));}
   if(input.equipment.method==='micro-sprinkler'){setEquipmentMethod('micro-sprinkler');const d=input.equipment.input;setEquipmentApplicationEfficiency(String(d.applicationEfficiencyPct));setSprinklerFlow(String(d.sprinklerFlowM3h));setSprinklerSpacing(String(d.sprinklerSpacingAlongM));setLateralSpacing(String(d.lateralSpacingM));setInfiltration(String(d.soilInfiltrationRateMmHour));setSetHours(String(d.operatingHoursPerSet));}
   if(input.equipment.method==='other'){setEquipmentMethod('other');setOtherEquipmentBasis(input.equipment.designBasis);}
   if(input.equipment.method==='mechanized'){setEquipmentMethod('mechanized');setEquipmentApplicationEfficiency(String(input.equipment.input.applicationEfficiencyPct));setMechanizedType(input.equipment.input.method);setMechanizedFlow(String(input.equipment.input.designFlowM3h));setTravelSpeed(String(input.equipment.input.travelSpeedMPerHour));setWettedWidth(String(input.equipment.input.wettedWidthM));setTargetNetDepth(String(input.equipment.input.targetNetDepthMm));setInfiltration(String(input.equipment.input.soilInfiltrationRateMmHour));}
   if(input.equipment.method==='open-channel'){setEquipmentMethod('open-channel');const d=input.equipment.input;setCanalFlow(String(d.requiredFlowM3s));setCanalWidth(String(d.bottomWidthM));setCanalDepth(String(d.waterDepthM));setCanalSideSlope(String(d.sideSlopeHorizontalToVertical));setCanalBedSlope(String(d.bedSlopeFraction));setCanalManningN(String(d.manningN));setCanalFreeboard(String(d.freeboardM));setCanalMaxVelocity(String(d.maximumVelocityMs));}
   if(input.equipment.method==='furrow'){setEquipmentMethod('furrow');const d=input.equipment.input;setFurrowLength(String(d.furrowLengthM));setFurrowSpacing(String(d.furrowSpacingM));setFurrowWettedWidth(String(d.wettedWidthM));setFurrowInflow(String(d.inflowLps));setFurrowAdvance(String(d.advanceTimeMin));setFurrowCutoff(String(d.cutoffTimeMin));setFurrowK(String(d.kostiakovCoefficientMmMinA));setFurrowA(String(d.kostiakovExponent));setFurrowBasicInfiltration(String(d.basicInfiltrationMmMin));setFurrowTargetDepth(String(d.targetNetDepthMm));}
   if(input.pumping){setPumpFlow(String(input.pumping.flowM3h));setPumpTdh(String(input.pumping.totalDynamicHeadM));setPumpEff(String(input.pumping.pumpEfficiencyPct));setMotorEff(String(input.pumping.motorEfficiencyPct));setPumpHours(String(input.pumping.operatingHoursPerDay));setNpshAvailable(String(input.pumping.npshAvailableM??''));setNpshRequired(String(input.pumping.npshRequiredM??''));setNpshMargin(String(input.pumping.minimumNpshMarginM??''));}
   if(input.solarDesign){setSolarPsh(String(input.solarDesign.peakSunHoursPerDay));setSolarPr(String(input.solarDesign.pvPerformanceRatio));setSolarInverterEfficiency(String(input.solarDesign.inverterEfficiencyPct));setSolarReserve(String(input.solarDesign.designReserveFraction));setSolarAutonomy(String(input.solarDesign.batteryAutonomyDays));setSolarDod(String(input.solarDesign.batteryDepthOfDischargePct));setSolarBatteryEfficiency(String(input.solarDesign.batteryRoundTripEfficiencyPct));setSolarGridContribution(String(input.solarDesign.gridContributionFraction));}
   if(input.source){setStorageCapacity(String(input.source.storage.usableCapacityM3));setInitialStorage(String(input.source.storage.initialStorageM3));setMinimumStorage(String(input.source.storage.minimumOperatingStorageM3??''));}
   if(input.sourceEvidence){setWaterSourceName(input.sourceEvidence.sourceName);setSourceAssessment(input.sourceEvidence.assessmentReference);setSourceAssessmentDate(input.sourceEvidence.assessmentDate);setSourceStatus(input.sourceEvidence.status);}
   if(input.waterQuality){const q=input.waterQuality;const s=q.sample,k=q.criteria,f=q.filtration;
    setWqSampleDate(s.sampleDate);setWqSource(s.sourceDescription);setWqLab(s.laboratory);setWqReport(s.reportReference);
    setWqPh(String(s.pH));setWqEc(String(s.electricalConductivityDsM));setWqTss(String(s.totalSuspendedSolidsMgL));setWqIron(String(s.ironMgL));setWqManganese(String(s.manganeseMgL));setWqBicarbonate(String(s.bicarbonateMgL));setWqHardness(String(s.hardnessMgLAsCaCO3));
    setWqEce(String(k.cropSoilSalinityThresholdDsM??''));setWqPhMin(String(k.pHMinimum));setWqPhMax(String(k.pHMaximum));setWqEcMax(String(k.electricalConductivityMaximumDsM));setWqTssMax(String(k.totalSuspendedSolidsMaximumMgL));setWqIronMax(String(k.ironMaximumMgL));setWqManganeseMax(String(k.manganeseMaximumMgL));setWqBicarbonateMax(String(k.bicarbonateMaximumMgL));setWqHardnessMax(String(k.hardnessMaximumMgLAsCaCO3));
    setFilterFlow(String(f.designFlowM3h));setFilterLoading(String(f.allowableFiltrationRateM3hM2));setFilterArea(String(f.providedFilterAreaM2));setEmitterPassage(String(f.emitterPassageMicron));setFilterRating(String(f.filterRatingMicron));setFilterRatio(String(f.maximumFilterToPassageRatio));
   }
  }
  }
 },[initialData]);
 useEffect(()=>{if(initialBoq?.result){setBoqResult(initialBoq.result);if(initialBoq.input){const q=initialBoq.input;setBoqInput(q);setBoqCurrency(q.currency??'KES');setBoqPipeId(q.pipeRuns?.[0]?.id??'');setBoqPipeDesc(q.pipeRuns?.[0]?.description??'');setBoqMaterial(q.pipeRuns?.[0]?.material??'');setBoqDiameter(String(q.pipeRuns?.[0]?.nominalDiameterMm??''));setBoqLength(String(q.pipeRuns?.[0]?.lengthM??''));setTrenchWidth(String(q.trenchWidthM??''));setTrenchDepth(String(q.trenchDepthM??''));setBedding(String(q.beddingThicknessM??''));setBackfillFactor(String(q.backfillBulkingFactor??''));}}},[initialBoq]);
 const canRun=useMemo(()=>{
  const common=Boolean(cropName.trim()&&region.trim()&&source.trim()&&version.trim()&&cropStatus!==''&&cropConfidence!==''&&plantingDate&&kcStart!==''&&kcDevelopment!==''&&kcMid!==''&&kcEnd!==''&&initialDays!==''&&developmentDays!==''&&midDays!==''&&lateDays!==''&&[kcStart,kcDevelopment,kcMid,kcEnd,initialDays,developmentDays,midDays,lateDays].every(v=>Number.isFinite(Number(v))&&Number(v)>=0)&&[initialDays,developmentDays,midDays,lateDays].every(v=>Number(v)>0));
  const climateReady=imported.length>0||(date!==''&&tmin!==''&&tmax!==''&&rh!==''&&wind!==''&&solar!==''&&ra!==''&&elevation!==''&&rain!==''&&runoff!==''&&irrigation!=='');
  const soilReady=[fc,wp,root,depletion,efficiency,initialDepletion,targetRefill].every(v=>v!==''&&Number.isFinite(Number(v)))&&Number(fc)>Number(wp)&&Number(root)>0&&Number(depletion)>0&&Number(depletion)<=1&&Number(efficiency)>0&&Number(efficiency)<=1&&Number(initialDepletion)>=0&&Number(targetRefill)>=0&&Number(targetRefill)<Number(depletion);
  const sourceReady=!imported.some(r=>r.source)||(storageCapacity!==''&&initialStorage!==''&&minimumStorage!==''&&waterSourceName.trim()!==''&&sourceAssessment.trim()!==''&&sourceAssessmentDate!==''&&sourceStatus!=='');
  const terrainReady=!selectedTerrainRouteId||Boolean(selectedTerrainEvidence);
  const evidenceReady=Boolean(climateSource.trim()&&climateStation.trim()&&climateVersion.trim()&&climateStatus!==''&&soilSource.trim()&&soilSampleDate&&soilSampleDepth!==''&&Number(soilSampleDepth)>0&&soilStatus!==''&&initialDepletion!==''&&Number(fieldAreaHa)>0&&fieldAreaBasis.trim());
  const dripReady=!['drip','subsurface-drip'].includes(equipmentMethod)||[emitterK,emitterX,minPressure,maxPressure,emittersPerPlant,plantSpacing,lateralLength,lateralFlow,targetEu,...(equipmentMethod==='subsurface-drip'?[subsurfaceDepth,flushVelocity,minimumFlushVelocity]:[])].every(v=>v!=='');
  const sprinklerReady=!['sprinkler','micro-sprinkler'].includes(equipmentMethod)||[sprinklerFlow,sprinklerSpacing,lateralSpacing,infiltration,setHours,equipmentApplicationEfficiency].every(v=>v!=='');
  const mechanizedReady=equipmentMethod!=='mechanized'||(mechanizedType!==''&&[mechanizedFlow,travelSpeed,wettedWidth,targetNetDepth,infiltration,equipmentApplicationEfficiency].every(v=>v!==''));
  const openChannelReady=equipmentMethod!=='open-channel'||[canalFlow,canalWidth,canalDepth,canalSideSlope,canalBedSlope,canalManningN,canalFreeboard,canalMaxVelocity].every(v=>v!=='');
  const furrowReady=equipmentMethod!=='furrow'||[furrowLength,furrowSpacing,furrowWettedWidth,furrowInflow,furrowAdvance,furrowCutoff,furrowK,furrowA,furrowBasicInfiltration,furrowTargetDepth].every(v=>v!=='');
  const qualityValues=[wqSampleDate,wqSource,wqLab,wqReport,wqPh,wqEc,wqTss,wqIron,wqManganese,wqBicarbonate,wqHardness,wqPhMin,wqPhMax,wqEcMax,wqTssMax,wqIronMax,wqManganeseMax,wqBicarbonateMax,wqHardnessMax,filterFlow,filterLoading,filterArea,emitterPassage,filterRating,filterRatio];
  const qualityReady=qualityValues.every(v=>v==='')?wqEce==='':qualityValues.every(v=>v!=='');
  const pumpCore=[pumpFlow,pumpTdh,pumpEff,motorEff,pumpHours],npshValues=[npshAvailable,npshRequired,npshMargin];
  const pumpReady=(pumpCore.every(v=>v==='')||pumpCore.every(v=>v!==''))&&(tariff===''||pumpCore.every(v=>v!==''))&&(npshValues.every(v=>v==='')||(npshValues.every(v=>v!=='')&&pumpCore.every(v=>v!=='')));
  const solarValues=[solarPsh,solarPr,solarInverterEfficiency,solarReserve,solarAutonomy,solarDod,solarBatteryEfficiency,solarGridContribution];
  const solarReady=!solarValues.some(v=>v!=='')||(solarValues.every(v=>v!=='' )&&[pumpFlow,pumpTdh,pumpEff,motorEff,pumpHours].every(v=>v!==''));
  const equipmentReady=equipmentMethod!==''&&(equipmentMethod!=='other'||otherEquipmentBasis.trim()!=='');
  return common&&climateReady&&soilReady&&sourceReady&&evidenceReady&&terrainReady&&dripReady&&sprinklerReady&&mechanizedReady&&openChannelReady&&furrowReady&&equipmentReady&&pumpReady&&solarReady&&qualityReady;
 },[cropName,cropPresetId,region,source,version,plantingDate,cropStatus,cropConfidence,kcStart,kcDevelopment,kcMid,kcEnd,initialDays,developmentDays,midDays,lateDays,date,tmin,tmax,rh,wind,solar,ra,elevation,imported.length,equipmentMethod,emitterK,emitterX,minPressure,maxPressure,emittersPerPlant,plantSpacing,lateralLength,lateralFlow,sprinklerFlow,sprinklerSpacing,lateralSpacing,infiltration,setHours,targetEu,otherEquipmentBasis,subsurfaceDepth,flushVelocity,minimumFlushVelocity,mechanizedType,mechanizedFlow,travelSpeed,wettedWidth,targetNetDepth,canalFlow,canalWidth,canalDepth,canalSideSlope,canalBedSlope,canalManningN,canalFreeboard,canalMaxVelocity,furrowLength,furrowSpacing,furrowWettedWidth,furrowInflow,furrowAdvance,furrowCutoff,furrowK,furrowA,furrowBasicInfiltration,furrowTargetDepth,equipmentApplicationEfficiency,solarPsh,solarPr,solarInverterEfficiency,solarReserve,solarAutonomy,solarDod,solarBatteryEfficiency,solarGridContribution,pumpFlow,pumpTdh,pumpEff,motorEff,pumpHours,tariff,npshAvailable,npshRequired,npshMargin,wqEce,wqSampleDate,wqSource,wqLab,wqReport,wqPh,wqEc,wqTss,wqIron,wqManganese,wqBicarbonate,wqHardness,filterFlow,filterLoading,filterArea,emitterPassage,filterRating,filterRatio,fc,wp,root,depletion,efficiency,initialDepletion,targetRefill,selectedTerrainRouteId,selectedTerrainEvidence,climateSource,climateStation,climateVersion,climateStatus,storageCapacity,initialStorage,minimumStorage,waterSourceName,sourceAssessment,sourceAssessmentDate,sourceStatus,soilSource,soilSampleDate,soilSampleDepth,soilStatus,initialDepletion,fieldAreaHa,fieldAreaBasis]);
 function downloadBoq(){
  if(!boqResult)return;
  const rows=[['Item','Description','Unit','Quantity','Unit rate','Amount','Basis'],...boqResult.lines.map(x=>[x.item,x.description,x.unit,x.quantity,x.unitRate??'',x.amount??(x.unitRate===undefined?'':x.unitRate*x.quantity),x.basis])];
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\\r\\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='aquairrigation-preliminary-boq.csv';a.click();URL.revokeObjectURL(url);
 }
 function downloadReport(){
  if(!result)return;
  const blob=new Blob([irrigationWorkflowCsv(result,cropName)],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='aquairrigation-engineering-register.csv';a.click();URL.revokeObjectURL(url);
 }
  function sendCadNetworkToEpanet(){
  setError('');
  try{
   if(!onSendCadToEpanet)throw new Error('The project CAD-to-EPANET handoff is not connected.');
   const cadDocument=drawingData?.waterCad as WaterCadDocument|undefined;
   if(!cadDocument||!Array.isArray(cadDocument.components)||!cadDocument.components.length)throw new Error('This project has no saved AquaCAD water-engineering components.');
   const irrigationPipes=cadDocument.components.filter(component=>component.kind==='pipe'&&component.properties?.service==='IRRIGATION');
   if(!irrigationPipes.length)throw new Error('No tagged AquaIrrigation pipes are saved in AquaCAD yet. Create and save irrigation pipe centrelines first.');
   const exported=exportWaterNetworkToEpanet({...cadDocument,connections:cadDocument.connections??[]});
    const pipeMarker=exported.input.indexOf('[PIPES]');
    const pipeText=pipeMarker>=0?exported.input.slice(pipeMarker+'[PIPES]'.length):'';
    const nextSection=pipeText.indexOf('\n[');
    const pipeSection=nextSection>=0?pipeText.slice(0,nextSection):pipeText;
    const exportedPipeIds=new Set(pipeSection.split('\n').map(line=>line.trim()).filter(line=>line&&!line.startsWith(';')).map(line=>line.split(' ')[0]));
   const safeId=(id:string)=>id.replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,31)||'N';
   const missing=irrigationPipes.filter(pipe=>!exportedPipeIds.has(safeId(pipe.id)));
   if(missing.length)throw new Error('AquaCAD irrigation pipe(s) '+missing.map(pipe=>pipe.properties.tag||pipe.id).join(', ')+' are not in the EPANET export. Connect both pipe ends to valid CAD junctions/nodes, confirm internal diameter and hydraulic length, then retry. No partial transfer was sent.');
   if(!exported.input.includes('[JUNCTIONS]'))throw new Error('The CAD drawing does not contain a valid hydraulic junction network.');
   onSendCadToEpanet(exported.input,exported.idMap);
   setError(exported.warnings.length?'CAD → EPANET transfer opened with review warnings: '+exported.warnings.join(' '):'CAD → EPANET network transfer opened. Review the imported network and save it in AquaEPANET.');
  }catch(e){setError(e instanceof Error?e.message:'AquaCAD network could not be transferred to EPANET.');}
 }
function downloadTemplate(){
  const blob=new Blob([IRRIGATION_CLIMATE_CSV_TEMPLATE],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='aquairrigation-daily-climate-template.csv';a.click();URL.revokeObjectURL(url);
 }
 function downloadSourceTemplate(){
  const blob=new Blob([IRRIGATION_SOURCE_CLIMATE_CSV_TEMPLATE],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='aquairrigation-daily-climate-source-template.csv';a.click();URL.revokeObjectURL(url);
 }
 function importCsv(file?:File){
  if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{try{const parsed=parseIrrigationClimateCsv(String(reader.result||''));setImported(parsed.records);setImportWarnings(parsed.warnings);setError('');}
   catch(e){setImported([]);setError(e instanceof Error?e.message:'Climate CSV could not be imported.');}};
  reader.onerror=()=>setError('Unable to read the selected climate CSV file.');
  reader.readAsText(file);
 }
 function calculateBoq(){
  setError('');
  try{const pipeRuns=cadPipeRuns.pipeRuns.length?cadPipeRuns.pipeRuns:(boqLength.trim()? [{id:boqPipeId,description:boqPipeDesc,material:boqMaterial,nominalDiameterMm:number(boqDiameter),lengthM:number(boqLength),...(boqRate===''?{}:{unitRate:number(boqRate)})}]:[]);const input={currency:boqCurrency,pipeRuns,trenchWidthM:number(trenchWidth),trenchDepthM:number(trenchDepth),beddingThicknessM:number(bedding),backfillBulkingFactor:number(backfillFactor),fittings:cadPipeRuns.fittings,equipment:cadPipeRuns.equipment};const calculated=calculateIrrigationBoq(input);setBoqInput(input);setBoqResult(calculated);}
  catch(e){setBoqInput(null);setBoqResult(null);setError(e instanceof Error?e.message:'BOQ calculation failed.');}
 }
 function run(){
  setError('');setResult(null);
  try{
   if(imported.length>1&&importWarnings.some(w=>w.includes('day gap')))throw new Error('The daily climate series contains missing dates. Add the missing daily observations before running the continuous soil-water balance; the engine does not invent or interpolate weather.');
   const initialEnd=number(initialDays),developmentEnd=initialEnd+number(developmentDays),midEnd=developmentEnd+number(midDays),seasonEnd=midEnd+number(lateDays);
    const profile={id:cropPresetId||cropName.toLowerCase().replace(/[^a-z0-9]+/g,'-'),name:cropName,region,
     stages:[{day:0,kc:number(kcStart),label:'Initial stage start'},{day:initialEnd,kc:number(kcStart),label:'Initial stage end'},{day:initialEnd+number(developmentDays)/2,kc:number(kcDevelopment),label:'Crop development reference'},{day:developmentEnd,kc:number(kcMid),label:'Mid-season stage start'},{day:midEnd,kc:number(kcMid),label:'Mid-season stage end'},{day:seasonEnd,kc:number(kcEnd),label:'Late-season stage end'}],
     provenance:{source,sourceVersion:version,retrievedAt:new Date().toISOString(),status:cropStatus as 'verified'|'provisional'|'user-measured',confidence:cropConfidence as 'high'|'medium'|'low',notes:'Generic FAO seasonal reference values and user-supplied local stage durations; confirm cultivar, climate, planting season and local calibration before engineering issue.'}};
   const input:IrrigationWorkflowInput={...initial,plantingDate,fieldAreaHa:number(fieldAreaHa),fieldAreaBasis,targetRefillFraction:number(targetRefill),...(selectedTerrainEvidence?{terrainEvidence:selectedTerrainEvidence}:{}),
    climateEvidence:{source:climateSource,station:climateStation,datasetVersion:climateVersion,status:climateStatus as 'verified'|'provisional'|'user-measured'},
    soilEvidence:{source:soilSource,sampleDate:soilSampleDate,sampleDepthM:number(soilSampleDepth),status:soilStatus as 'verified'|'provisional'|'user-measured'},
    soil:{fieldCapacityPct:number(fc),wiltingPointPct:number(wp),rootDepthM:number(root),allowableDepletionFraction:number(depletion),applicationEfficiencyFraction:number(efficiency),initialDepletionMm:number(initialDepletion)},
    equipment:equipmentMethod==='drip'?{method:'drip',input:{emitterCoefficientLphBarX:number(emitterK),pressureExponent:number(emitterX),minimumEmitterPressureBar:number(minPressure),maximumEmitterPressureBar:number(maxPressure),emittersPerPlant:number(emittersPerPlant),plantSpacingM:number(plantSpacing),lateralLengthM:number(lateralLength),lateralFlowLps:number(lateralFlow),targetEmissionUniformityPct:number(targetEu)}}:equipmentMethod==='subsurface-drip'?{method:'subsurface-drip',input:{emitterCoefficientLphBarX:number(emitterK),pressureExponent:number(emitterX),minimumEmitterPressureBar:number(minPressure),maximumEmitterPressureBar:number(maxPressure),emittersPerPlant:number(emittersPerPlant),plantSpacingM:number(plantSpacing),lateralLengthM:number(lateralLength),lateralFlowLps:number(lateralFlow),targetEmissionUniformityPct:number(targetEu),installationDepthM:number(subsurfaceDepth),flushVelocityMs:number(flushVelocity),minimumFlushVelocityMs:number(minimumFlushVelocity)}}:equipmentMethod==='sprinkler'?{method:'sprinkler',input:{sprinklerFlowM3h:number(sprinklerFlow),sprinklerSpacingAlongM:number(sprinklerSpacing),lateralSpacingM:number(lateralSpacing),applicationEfficiencyPct:number(equipmentApplicationEfficiency),soilInfiltrationRateMmHour:number(infiltration),operatingHoursPerSet:number(setHours)}}:equipmentMethod==='micro-sprinkler'?{method:'micro-sprinkler',input:{sprinklerFlowM3h:number(sprinklerFlow),sprinklerSpacingAlongM:number(sprinklerSpacing),lateralSpacingM:number(lateralSpacing),applicationEfficiencyPct:number(equipmentApplicationEfficiency),soilInfiltrationRateMmHour:number(infiltration),operatingHoursPerSet:number(setHours)}}:equipmentMethod==='mechanized'?{method:'mechanized',input:{method:mechanizedType as 'centre-pivot'|'linear-move',designFlowM3h:number(mechanizedFlow),irrigatedAreaHa:number(fieldAreaHa),travelSpeedMPerHour:number(travelSpeed),wettedWidthM:number(wettedWidth),targetNetDepthMm:number(targetNetDepth),applicationEfficiencyPct:number(equipmentApplicationEfficiency),soilInfiltrationRateMmHour:number(infiltration)}}:equipmentMethod==='open-channel'?{method:'open-channel',input:{requiredFlowM3s:number(canalFlow),bottomWidthM:number(canalWidth),waterDepthM:number(canalDepth),sideSlopeHorizontalToVertical:number(canalSideSlope),bedSlopeFraction:number(canalBedSlope),manningN:number(canalManningN),freeboardM:number(canalFreeboard),maximumVelocityMs:number(canalMaxVelocity)}}:equipmentMethod==='furrow'?{method:'furrow',input:{furrowLengthM:number(furrowLength),furrowSpacingM:number(furrowSpacing),wettedWidthM:number(furrowWettedWidth),inflowLps:number(furrowInflow),advanceTimeMin:number(furrowAdvance),cutoffTimeMin:number(furrowCutoff),kostiakovCoefficientMmMinA:number(furrowK),kostiakovExponent:number(furrowA),basicInfiltrationMmMin:number(furrowBasicInfiltration),targetNetDepthMm:number(furrowTargetDepth)}}:{method:'other',designBasis:otherEquipmentBasis},
    crop:profile,
    climate:imported.length?imported.map(r=>r.climate):[{date,tminC:number(tmin),tmaxC:number(tmax),relativeHumidityMeanPct:number(rh),windSpeed2mMs:number(wind),solarRadiationMjM2Day:number(solar),extraterrestrialRadiationMjM2Day:number(ra),elevationM:number(elevation)}],
    rainfallRunoffIrrigation:imported.length?imported.map(r=>r.water):[{day:date,rainfallMm:number(rain),runoffMm:number(runoff),irrigationGrossMm:number(irrigation)}],
   };
   const pumpValues=[pumpFlow,pumpTdh,pumpEff,motorEff,pumpHours];
   if(pumpValues.some(v=>v!=='')&&!pumpValues.every(v=>v!==''))throw new Error('Complete pump flow, total dynamic head, pump efficiency, motor efficiency and operating hours together, or leave the pump section blank.');
   if(tariff!==''&&pumpValues.every(v=>v===''))throw new Error('Enter a complete pump duty before supplying an energy tariff.');
   const npshValues=[npshAvailable,npshRequired,npshMargin];
   if(npshValues.some(v=>v!=='')&&!npshValues.every(v=>v!==''))throw new Error('Complete available NPSH, manufacturer NPSHr and minimum design margin together, or leave the NPSH section blank.');
   if(npshValues.some(v=>v!=='')&&pumpValues.some(v=>v===''))throw new Error('Complete the pump duty before entering NPSH values.');
   if(pumpValues.every(v=>v!==''))input.pumping={flowM3h:number(pumpFlow),totalDynamicHeadM:number(pumpTdh),pumpEfficiencyPct:number(pumpEff),motorEfficiencyPct:number(motorEff),operatingHoursPerDay:number(pumpHours),...(tariff===''?{}:{energyTariffPerKwh:number(tariff)}),...(npshValues.every(v=>v!=='')?{npshAvailableM:number(npshAvailable),npshRequiredM:number(npshRequired),minimumNpshMarginM:number(npshMargin)}:{})};
   const solarValues=[solarPsh,solarPr,solarInverterEfficiency,solarReserve,solarAutonomy,solarDod,solarBatteryEfficiency];
   if(solarValues.some(v=>v!=='')&&!solarValues.every(v=>v!==''))throw new Error('Complete all solar, inverter and battery design inputs together, or leave the solar section blank.');
   if(solarValues.every(v=>v!==''))input.solarDesign={peakSunHoursPerDay:number(solarPsh),pvPerformanceRatio:number(solarPr),inverterEfficiencyPct:number(solarInverterEfficiency),designReserveFraction:number(solarReserve),batteryAutonomyDays:number(solarAutonomy),batteryDepthOfDischargePct:number(solarDod),batteryRoundTripEfficiencyPct:number(solarBatteryEfficiency),gridContributionFraction:number(solarGridContribution)/100};
   const qualityValues=[wqSampleDate,wqSource,wqLab,wqReport,wqPh,wqEc,wqTss,wqIron,wqManganese,wqBicarbonate,wqHardness,wqPhMin,wqPhMax,wqEcMax,wqTssMax,wqIronMax,wqManganeseMax,wqBicarbonateMax,wqHardnessMax,filterFlow,filterLoading,filterArea,emitterPassage,filterRating,filterRatio];
   if(qualityValues.some(v=>v.trim()!=='')){
    if(qualityValues.some(v=>v.trim()===''))throw new Error('Complete all water-quality sample, project criteria and filtration fields, or leave the entire water-quality section blank.');
    input.waterQuality={
     sample:{sampleDate:wqSampleDate,sourceDescription:wqSource,laboratory:wqLab,reportReference:wqReport,pH:number(wqPh),electricalConductivityDsM:number(wqEc),totalSuspendedSolidsMgL:number(wqTss),ironMgL:number(wqIron),manganeseMgL:number(wqManganese),bicarbonateMgL:number(wqBicarbonate),hardnessMgLAsCaCO3:number(wqHardness)},
     criteria:{...(wqEce===''?{}:{cropSoilSalinityThresholdDsM:number(wqEce)}),pHMinimum:number(wqPhMin),pHMaximum:number(wqPhMax),electricalConductivityMaximumDsM:number(wqEcMax),totalSuspendedSolidsMaximumMgL:number(wqTssMax),ironMaximumMgL:number(wqIronMax),manganeseMaximumMgL:number(wqManganeseMax),bicarbonateMaximumMgL:number(wqBicarbonateMax),hardnessMaximumMgLAsCaCO3:number(wqHardnessMax)},
     filtration:{designFlowM3h:number(filterFlow),allowableFiltrationRateM3hM2:number(filterLoading),providedFilterAreaM2:number(filterArea),emitterPassageMicron:number(emitterPassage),filterRatingMicron:number(filterRating),maximumFilterToPassageRatio:number(filterRatio)}
    };
   }
   if(imported.some(r=>r.source)){
    if(!imported.every(r=>r.source)&&imported.some(r=>r.source))throw new Error('Source data must be supplied for every imported day.');
    if(storageCapacity===''||initialStorage===''||minimumStorage==='')throw new Error('Enter usable storage capacity, initial storage and minimum operating storage for source reliability simulation.');
    input.source={days:imported.map(r=>r.source!),storage:{usableCapacityM3:number(storageCapacity),initialStorageM3:number(initialStorage),minimumOperatingStorageM3:number(minimumStorage)}};
    input.sourceEvidence={sourceName:waterSourceName,assessmentReference:sourceAssessment,assessmentDate:sourceAssessmentDate,status:sourceStatus as 'verified'|'provisional'|'user-measured'};
   }
   const calculated=calculateIrrigationWorkflow(input);setLastInput(input);setResult(calculated);onCalculated?.(calculated,input);
  }catch(e){setError(e instanceof Error?e.message:'The integrated calculation could not be completed.');}
 }
 async function save(){
  if(!result||!onSave)return;
  setSaving(true);setError('');
  try{await onSave({schemaVersion:4,engine:'AquaIrrigation integrated workflow',input:lastInput,result,boq:boqResult,boqInput,updatedAt:new Date().toISOString()});}
  catch(e){setError(e instanceof Error?e.message:'Unable to save the engineering calculation.');}
  finally{setSaving(false);}
 }
 const field=(label:string,value:string,set:(v:string)=>void,unit:string,step='any')=><label className="irrigation-field"><span>{label}</span><div><input type="number" step={step} value={value} onChange={e=>set(e.target.value)}/><small>{unit}</small></div></label>;
 return <section className="irrigation-detail-view">
  <div className="irrigation-detail-heading"><Activity/><div><span>INTEGRATED ENGINEERING MODEL</span><h2>Crop, climate & daily soil-water calculation</h2></div></div>
  <p className="irrigation-caution">Manual weather entry evaluates one dated daily record; use the daily CSV import for a continuous multi-day or seasonal series. All crop, climate, soil and field-area inputs require traceable project evidence.</p>
  <div className="irrigation-detail-heading"><MapPin/><div><span>GIS FIELD / BLOCK AREA</span><h3>Measured irrigated area</h3></div></div>
  <div className="irrigation-detail-inputs">
   {field('Irrigated area',fieldAreaHa,v=>{setFieldAreaHa(v);setFieldAreaBasis('User-adjusted measured area; provide the survey or measurement reference.');},'ha')}
   <label className="irrigation-field"><span>Use a saved AquaGIS field polygon</span><select defaultValue="" onChange={e=>{const selected=gisFieldMeasurements.measurements.find(x=>String(x.id)===e.target.value);if(selected){setFieldAreaHa(String(selected.measurement.areaHa));setFieldAreaBasis('AquaGIS feature '+String(selected.id)+' — '+selected.name+' (WGS84 boundary measurement)');}}}><option value="">Select a measured polygon</option>{gisFieldMeasurements.measurements.map(item=><option key={String(item.id)} value={String(item.id)}>{item.name} · {item.measurement.areaHa.toFixed(3)} ha</option>)}</select></label>
   <label className="irrigation-field"><span>Area source / boundary reference</span><input value={fieldAreaBasis} onChange={e=>setFieldAreaBasis(e.target.value)} placeholder="GIS feature, survey drawing or field measurement"/></label>
  </div>
  {gisFieldMeasurements.warnings.map((warning,i)=><p className="irrigation-caution" key={i}>{warning}</p>)}
  <div className="irrigation-detail-heading"><MapPin/><div><span>TERRAIN PROFILE INTEGRATION</span><h3>Use a saved PyQGIS pipeline ground profile</h3></div></div>
  <label className="irrigation-field"><span>GIS terrain route (optional)</span><select value={selectedTerrainRouteId} onChange={e=>setSelectedTerrainRouteId(e.target.value)}><option value="">No terrain profile selected</option>{terrainRoutes.map((route:any)=><option key={String(route.id)} value={String(route.id)}>{route.name??route.id} · {Number(route.profile_result?.length_m??0).toFixed(0)} m</option>)}</select></label>
  {terrainRoutes.length===0&&<p className="irrigation-caution">No saved PyQGIS route profile is linked. Generate a pipeline ground profile in AquaGIS and save the GIS draft to make it available here.</p>}
  {selectedTerrainRouteId&&!selectedTerrainEvidence&&<p className="irrigation-warning">The selected terrain route has incomplete elevation samples or DEM metadata. Re-run a complete GIS ground-profile operation before using it in irrigation design.</p>}
  {selectedTerrainEvidence&&<p className="irrigation-caution">Terrain source: {selectedTerrainEvidence.demSource} · {selectedTerrainEvidence.resolutionM} m · {selectedTerrainEvidence.crs}. Route elevation {selectedTerrainEvidence.startElevationM.toFixed(2)} m to {selectedTerrainEvidence.endElevationM.toFixed(2)} m; total ascent {selectedTerrainEvidence.totalAscentM.toFixed(2)} m, descent {selectedTerrainEvidence.totalDescentM.toFixed(2)} m. The profile is an elevation reference; verify with survey before construction.</p>}
  {selectedTerrainEvidence&&<div className="irrigation-detail-view">
   <div className="irrigation-report-actions"><button className={terrainViewMode==='2d'?'primary-button':'secondary-button'} onClick={()=>setTerrainViewMode('2d')}>2D profile</button><button className={terrainViewMode==='3d'?'primary-button':'secondary-button'} onClick={()=>setTerrainViewMode('3d')}>3D terrain profile</button><button className={terrainViewMode==='analytical'?'primary-button':'secondary-button'} onClick={()=>setTerrainViewMode('analytical')}>Analytical</button></div>
   {terrainViewMode==='2d'&&<svg viewBox="0 0 700 220" role="img" aria-label="Two-dimensional ground elevation profile" style={{width:'100%',height:'auto',background:'#0b1424',borderRadius:12}}>
    <path d="M20 20V180H680" stroke="#8ba1b8" strokeWidth="1" fill="none"/>
    {[50,90,130,170].map(y=><line key={y} x1="20" y1={y} x2="680" y2={y} stroke="#31445a" strokeDasharray="4 5"/>)}
    <polyline points={terrainProfileSvgPoints} fill="none" stroke="#55d69e" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
    <text x="24" y="15" fill="#d5e4f2" fontSize="11">Elevation (m)</text><text x="580" y="210" fill="#d5e4f2" fontSize="11">Chainage (m)</text>
   </svg>}
   {terrainViewMode==='3d'&&<IrrigationTerrainProfile3D points={terrainProfilePoints}/>}
   {terrainViewMode==='analytical'&&<div className="irrigation-detail-metrics">
    <div className="irrigation-result-row"><span>Profile samples</span><strong>{selectedTerrainEvidence.profileSampleCount}</strong><small>points</small></div>
    <div className="irrigation-result-row"><span>Route length</span><strong>{selectedTerrainEvidence.routeLengthM.toFixed(1)}</strong><small>m</small></div>
    <div className="irrigation-result-row"><span>Minimum elevation</span><strong>{selectedTerrainEvidence.minimumElevationM.toFixed(2)}</strong><small>m</small></div>
    <div className="irrigation-result-row"><span>Maximum elevation</span><strong>{selectedTerrainEvidence.maximumElevationM.toFixed(2)}</strong><small>m</small></div>
    <div className="irrigation-result-row"><span>Total ascent</span><strong>{selectedTerrainEvidence.totalAscentM.toFixed(2)}</strong><small>m</small></div>
    <div className="irrigation-result-row"><span>Total descent</span><strong>{selectedTerrainEvidence.totalDescentM.toFixed(2)}</strong><small>m</small></div>
   </div>}
  </div>}
  <div className="irrigation-detail-heading"><Leaf/><div><span>CROP PROFILE & PROVENANCE</span><h3>Crop coefficient data</h3></div></div>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Crop type / reference profile</span><select value={cropPresetId} onChange={e=>{const preset=IRRIGATION_CROP_CATALOGUE.find(x=>x.id===e.target.value);setCropPresetId(e.target.value);if(preset){setCropName(preset.name);setSource(preset.source);setVersion(preset.sourceVersion);setKcStart(String(preset.kcInitial));setKcDevelopment(String(preset.kcDevelopment));setKcMid(String(preset.kcMid));setKcEnd(String(preset.kcLate));setCropStatus('provisional');setCropConfidence('low');}}}><option value="">Choose crop reference or custom</option>{IRRIGATION_CROP_CATALOGUE.map(preset=><option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
   <label className="irrigation-field"><span>Crop name (editable)</span><input value={cropName} onChange={e=>{setCropName(e.target.value);setCropPresetId('');}} placeholder="Enter crop"/></label>
   <label className="irrigation-field"><span>Region / agroecological zone</span><input value={region} onChange={e=>setRegion(e.target.value)} placeholder="Enter region"/></label>
   <label className="irrigation-field"><span>Kc data source</span><input value={source} onChange={e=>setSource(e.target.value)} placeholder="Publication / dataset"/></label>
   <label className="irrigation-field"><span>Source edition / version</span><input value={version} onChange={e=>setVersion(e.target.value)} placeholder="Edition / year"/></label>
   <label className="irrigation-field"><span>Crop data status</span><select value={cropStatus} onChange={e=>setCropStatus(e.target.value as 'verified'|'provisional'|'user-measured'|'')}><option value="">Select status</option><option value="verified">Verified</option><option value="provisional">Provisional</option><option value="user-measured">User measured</option></select></label>
   <label className="irrigation-field"><span>Crop data confidence</span><select value={cropConfidence} onChange={e=>setCropConfidence(e.target.value as 'high'|'medium'|'low'|'')}><option value="">Select confidence</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
   {field('Initial-stage Kc',kcStart,setKcStart,'—','0.01')}{field('Development-stage Kc',kcDevelopment,setKcDevelopment,'—','0.01')}{field('Mid-season Kc',kcMid,setKcMid,'—','0.01')}{field('Late-season Kc',kcEnd,setKcEnd,'—','0.01')}
   {cropPresetId&&<p className="irrigation-caution" style={{gridColumn:'1/-1'}}>Generic seasonal reference values only—not Kenya-calibrated. Enter local stage durations below and verify cultivar, climate and planting calendar. Source: {IRRIGATION_CROP_CATALOGUE.find(x=>x.id===cropPresetId)?.sourceVersion}. <a href={IRRIGATION_CROP_CATALOGUE.find(x=>x.id===cropPresetId)?.reference} target="_blank" rel="noreferrer">Open source reference</a></p>
   {field('Initial-stage duration',initialDays,setInitialDays,'days','1')}{field('Crop development duration',developmentDays,setDevelopmentDays,'days','1')}{field('Mid-season duration',midDays,setMidDays,'days','1')}{field('Late-season duration',lateDays,setLateDays,'days','1')}
   <label className="irrigation-field"><span>Planting date</span><input type="date" value={plantingDate} onChange={e=>setPlantingDate(e.target.value)}/></label>
  </div>
  <div className="irrigation-detail-heading"><CloudSun/><div><span>CLIMATE DATA PROVENANCE</span><h3>Weather source and station record</h3></div></div>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Climate source / provider</span><input value={climateSource} onChange={e=>setClimateSource(e.target.value)} placeholder="Weather station / dataset / agency"/></label>
   <label className="irrigation-field"><span>Station ID / location</span><input value={climateStation} onChange={e=>setClimateStation(e.target.value)} placeholder="Station identifier"/></label>
   <label className="irrigation-field"><span>Dataset version / period</span><input value={climateVersion} onChange={e=>setClimateVersion(e.target.value)} placeholder="Version / observation period"/></label>
   <label className="irrigation-field"><span>Evidence status</span><select value={climateStatus} onChange={e=>setClimateStatus(e.target.value as 'verified'|'provisional'|'user-measured'|'')}><option value="">Select evidence status</option><option value="verified">Verified</option><option value="provisional">Provisional</option><option value="user-measured">User measured</option></select></label>
  </div>
  <div className="irrigation-detail-heading"><CloudSun/><div><span>DAILY CLIMATE OBSERVATION</span><h3>FAO-56 reference evapotranspiration inputs</h3></div></div>
  <div className="irrigation-report-actions"><label className="irrigation-field"><span>Import multi-day climate / irrigation CSV</span><input type="file" accept=".csv,text/csv" onChange={e=>importCsv(e.target.files?.[0])}/><small>{imported.length?imported.length+' daily records loaded':'Use the required column names shown in the CSV template.'}</small></label><button className="secondary-button" onClick={downloadTemplate}>Download CSV template</button>{imported.length>0&&<button className="secondary-button" onClick={()=>{setImported([]);setImportWarnings([]);}}>Clear imported series / use manual day</button>}</div>
  {importWarnings.map((w,i)=><p className="irrigation-caution" key={i}>{w}</p>)}
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Observation date</span><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
   {field('Minimum temperature',tmin,setTmin,'°C')}{field('Maximum temperature',tmax,setTmax,'°C')}
   {field('Mean relative humidity',rh,setRh,'%')}{field('Wind at 2 m',wind,setWind,'m/s')}
   {field('Solar radiation',solar,setSolar,'MJ/m²/day')}{field('Extraterrestrial radiation',ra,setRa,'MJ/m²/day')}
   {field('Station elevation',elevation,setElevation,'m')}
  </div>
  <div className="irrigation-detail-heading"><ShieldCheck/><div><span>EQUIPMENT SELECTION</span><h3>Drip / sprinkler design inputs</h3></div></div>
  <label className="irrigation-field"><span>Irrigation equipment type</span><select value={equipmentMethod} onChange={e=>setEquipmentMethod(e.target.value as 'drip'|'subsurface-drip'|'sprinkler'|'micro-sprinkler'|'mechanized'|'open-channel'|'furrow'|'other'|'')}><option value="">Select method</option><option value="drip">Drip lateral</option><option value="subsurface-drip">Subsurface drip</option><option value="sprinkler">Sprinkler set</option><option value="micro-sprinkler">Micro-sprinkler</option><option value="mechanized">Centre pivot / linear move</option><option value="open-channel">Open-channel / canal</option><option value="furrow">Surface / furrow</option><option value="other">Other / user-defined basis</option></select></label>
  {equipmentMethod==='other'&&<label className="irrigation-field"><span>Other method design basis</span><input value={otherEquipmentBasis} onChange={e=>setOtherEquipmentBasis(e.target.value)} placeholder="Describe method and supporting design reference"/></label>}
  {['drip','subsurface-drip'].includes(equipmentMethod)&&<div className="irrigation-detail-inputs">
   {field('Emitter coefficient k',emitterK,setEmitterK,'L/h/barˣ')}{field('Emitter pressure exponent',emitterX,setEmitterX,'—')}
   {field('Minimum emitter pressure',minPressure,setMinPressure,'bar')}{field('Maximum emitter pressure',maxPressure,setMaxPressure,'bar')}
   {field('Emitters per plant',emittersPerPlant,setEmittersPerPlant,'count')}{field('Plant spacing',plantSpacing,setPlantSpacing,'m')}
   {field('Lateral length',lateralLength,setLateralLength,'m')}{field('Lateral inlet flow',lateralFlow,setLateralFlow,'L/s')}
   {field('Target emission uniformity',targetEu,setTargetEu,'%')}
   {equipmentMethod==='subsurface-drip'&&<>{field('Installation depth',subsurfaceDepth,setSubsurfaceDepth,'m')}{field('Available flushing velocity',flushVelocity,setFlushVelocity,'m/s')}{field('Minimum flushing velocity',minimumFlushVelocity,setMinimumFlushVelocity,'m/s')}</>}
  </div>}
  {equipmentMethod==='furrow'&&<div className="irrigation-detail-inputs">
   {field('Furrow length',furrowLength,setFurrowLength,'m')}{field('Furrow spacing',furrowSpacing,setFurrowSpacing,'m')}{field('Wetted width',furrowWettedWidth,setFurrowWettedWidth,'m')}{field('Furrow inflow',furrowInflow,setFurrowInflow,'L/s')}{field('Advance time',furrowAdvance,setFurrowAdvance,'min')}{field('Cutoff time',furrowCutoff,setFurrowCutoff,'min')}{field('Kostiakov coefficient k',furrowK,setFurrowK,'mm/minᵃ')}{field('Kostiakov exponent a',furrowA,setFurrowA,'—')}{field('Basic infiltration rate f₀',furrowBasicInfiltration,setFurrowBasicInfiltration,'mm/min')}{field('Target net depth',furrowTargetDepth,setFurrowTargetDepth,'mm')}
  </div>}
  {equipmentMethod==='open-channel'&&<div className="irrigation-detail-inputs">
   {field('Required canal flow',canalFlow,setCanalFlow,'m³/s')}{field('Bottom width',canalWidth,setCanalWidth,'m')}{field('Water depth',canalDepth,setCanalDepth,'m')}{field('Side slope H:V',canalSideSlope,setCanalSideSlope,'—')}{field('Bed slope',canalBedSlope,setCanalBedSlope,'m/m')}{field('Manning roughness n',canalManningN,setCanalManningN,'—')}{field('Freeboard',canalFreeboard,setCanalFreeboard,'m')}{field('Maximum allowable velocity',canalMaxVelocity,setCanalMaxVelocity,'m/s')}
  </div>}
  {equipmentMethod==='mechanized'&&<div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Moving irrigation system</span><select value={mechanizedType} onChange={e=>setMechanizedType(e.target.value as 'centre-pivot'|'linear-move'|'')}><option value="">Select system</option><option value="centre-pivot">Centre pivot</option><option value="linear-move">Linear move</option></select></label>
   {field('System design flow',mechanizedFlow,setMechanizedFlow,'m³/h')}{field('Travel speed',travelSpeed,setTravelSpeed,'m/h')}{field('Wetted width',wettedWidth,setWettedWidth,'m')}{field('Target net application depth',targetNetDepth,setTargetNetDepth,'mm')}{field('Soil infiltration rate',infiltration,setInfiltration,'mm/h')}{field('Equipment application efficiency',equipmentApplicationEfficiency,setEquipmentApplicationEfficiency,'%')}
  </div>}
  {['sprinkler','micro-sprinkler'].includes(equipmentMethod)&&<div className="irrigation-detail-inputs">
   {field('Sprinkler discharge',sprinklerFlow,setSprinklerFlow,'m³/h')}{field('Sprinkler spacing along lateral',sprinklerSpacing,setSprinklerSpacing,'m')}
   {field('Lateral spacing',lateralSpacing,setLateralSpacing,'m')}{field('Soil infiltration rate',infiltration,setInfiltration,'mm/h')}
   {field('Operating hours per set',setHours,setSetHours,'h')}{field('Equipment application efficiency',equipmentApplicationEfficiency,setEquipmentApplicationEfficiency,'%')}
  </div>}
  <div className="irrigation-detail-heading"><ShieldCheck/><div><span>WATER SOURCE & STORAGE</span><h3>Daily supply reliability (CSV source columns required)</h3></div></div>
  <div className="irrigation-detail-inputs">{field('Usable storage capacity',storageCapacity,setStorageCapacity,'m³')}{field('Initial storage',initialStorage,setInitialStorage,'m³')}{field('Minimum operating storage',minimumStorage,setMinimumStorage,'m³')}</div>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Water source name / identifier</span><input value={waterSourceName} onChange={e=>setWaterSourceName(e.target.value)} placeholder="Borehole / river / reservoir ID"/></label>
   <label className="irrigation-field"><span>Yield assessment / monitoring reference</span><input value={sourceAssessment} onChange={e=>setSourceAssessment(e.target.value)} placeholder="Pumping test / gauging / allocation report"/></label>
   <label className="irrigation-field"><span>Assessment date</span><input type="date" value={sourceAssessmentDate} onChange={e=>setSourceAssessmentDate(e.target.value)}/></label>
   <label className="irrigation-field"><span>Evidence status</span><select value={sourceStatus} onChange={e=>setSourceStatus(e.target.value as 'verified'|'provisional'|'user-measured'|'')}><option value="">Select status</option><option value="verified">Verified</option><option value="provisional">Provisional</option><option value="user-measured">User measured</option></select></label>
  </div>
  <p className="irrigation-caution">For source simulation, include all four optional CSV columns: availableSupplyM3, environmentalReserveM3, irrigationDemandM3 and otherCommittedDemandM3. The model will not infer sustainable borehole or river yield.</p>
  <button className="secondary-button" onClick={downloadSourceTemplate}>Download climate + source-allocation CSV template</button>
  <div className="irrigation-detail-heading"><FileText/><div><span>CAD / CONSTRUCTION OUTPUT</span><h3>Irrigation pipework and civil quantity take-off</h3></div></div>
  <p className="irrigation-caution">AquaCAD irrigation components linked to this project: {cadPipeRuns.pipeRuns.length} pipes, {cadPipeRuns.fittings.length} fittings/valves and {cadPipeRuns.equipment.length} pumps/storage items. The BOQ uses saved CAD tags and metadata; manual pipe input is used only when no valid CAD pipe is available.</p>
  {cadPipeRuns.warnings.map((warning,i)=><p className="irrigation-caution" key={i}>{warning}</p>)}
  <p className="irrigation-caution">CAD transfer requires surveyed or deliberately designed project-local metre coordinates. A route length alone is not converted into invented geometry.</p>
  {cadPipeRuns.warnings.map((warning,i)=><p className="irrigation-caution" key={i}>{warning}</p>)}
  <div className="irrigation-detail-inputs">
   {field('Start X',cadStartX,setCadStartX,'m')}{field('Start Y',cadStartY,setCadStartY,'m')}{field('Start elevation (optional)',cadStartZ,setCadStartZ,'m')}
   {field('End X',cadEndX,setCadEndX,'m')}{field('End Y',cadEndY,setCadEndY,'m')}{field('End elevation (optional)',cadEndZ,setCadEndZ,'m')}
   {field('Design flow (optional)',cadFlow,setCadFlow,'m³/h')}{field('Design pressure (optional)',cadPressure,setCadPressure,'bar')}{field('Pressure class',cadPressureClass,setCadPressureClass,'e.g. PN16')}
  </div>
  <button className="secondary-button" disabled={!onSaveCad||!cadStartX.trim()||!cadStartY.trim()||!cadEndX.trim()||!cadEndY.trim()||!cadPressureClass.trim()||!boqPipeId.trim()||!boqPipeDesc.trim()||!boqMaterial.trim()||!boqDiameter.trim()||cadBusy} onClick={async()=>{setCadBusy(true);setError('');try{const component=buildIrrigationCadPipe({id:boqPipeId,description:boqPipeDesc,material:boqMaterial.toLowerCase().includes('hdpe')?'HDPE':boqMaterial.toLowerCase().includes('upvc')?'uPVC':boqMaterial.toLowerCase().includes('steel')?'steel':'other',nominalDiameterMm:number(boqDiameter),pressureClass:cadPressureClass,start:{x:number(cadStartX),y:number(cadStartY),...(cadStartZ===''?{}:{z:number(cadStartZ)})},end:{x:number(cadEndX),y:number(cadEndY),...(cadEndZ===''?{}:{z:number(cadEndZ)})},...(cadFlow===''?{}:{designFlowM3h:number(cadFlow)}),...(cadPressure===''?{}:{designPressureBar:number(cadPressure)})});if(!onSaveCad)throw new Error('AquaCAD project save is unavailable.');await onSaveCad(component);}catch(e){setError(e instanceof Error?e.message:'Pipe could not be sent to AquaCAD.');}finally{setCadBusy(false);}}}>{cadBusy?'Saving to AquaCAD…':'Send pipe centreline to AquaCAD'}</button>
  <button className="primary-button" disabled={!onSendCadToEpanet||!cadPipeRuns.pipeRuns.length||cadBusy} onClick={sendCadNetworkToEpanet}>Send connected AquaCAD irrigation network to EPANET</button>
  <p className="irrigation-caution">CAD-to-EPANET transfer includes saved connected nodes and links. Any irrigation pipe omitted because it lacks connected endpoints, internal diameter or hydraulic length blocks the transfer. After opening EPANET, review elevations, roughness, demand patterns and run a hydraulic simulation before accepting the network.</p>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Currency</span><input value={boqCurrency} onChange={e=>setBoqCurrency(e.target.value)}/></label>
   <label className="irrigation-field"><span>Pipe run ID</span><input value={boqPipeId} onChange={e=>setBoqPipeId(e.target.value)}/></label>
   <label className="irrigation-field"><span>Pipe description</span><input value={boqPipeDesc} onChange={e=>setBoqPipeDesc(e.target.value)}/></label>
   <label className="irrigation-field"><span>Pipe material / class</span><input value={boqMaterial} onChange={e=>setBoqMaterial(e.target.value)}/></label>
   {field('Nominal diameter',boqDiameter,setBoqDiameter,'mm')}{field('Measured route length',boqLength,setBoqLength,'m')}
   {field('Unit rate (optional)',boqRate,setBoqRate,'currency/m')}{field('Trench width',trenchWidth,setTrenchWidth,'m')}
   {field('Trench depth',trenchDepth,setTrenchDepth,'m')}{field('Bedding thickness',bedding,setBedding,'m')}{field('Backfill bulking factor',backfillFactor,setBackfillFactor,'factor')}
  </div>
  <button className="secondary-button" onClick={calculateBoq} disabled={!canCalculateBoq}>Calculate preliminary BOQ</button>
  {boqResult&&<><div className="irrigation-detail-metrics"><div className="irrigation-result-row"><span>Pipe length</span><strong>{boqResult.totalPipeLengthM.toFixed(2)}</strong><small>m</small></div><div className="irrigation-result-row"><span>Trench excavation</span><strong>{boqResult.excavationVolumeM3.toFixed(2)}</strong><small>m³</small></div><div className="irrigation-result-row"><span>Pipe bedding</span><strong>{boqResult.beddingVolumeM3.toFixed(2)}</strong><small>m³</small></div><div className="irrigation-result-row"><span>Backfill</span><strong>{boqResult.backfillVolumeM3.toFixed(2)}</strong><small>m³</small></div>{boqResult.subtotal!==undefined&&<div className="irrigation-result-row"><span>Priced subtotal</span><strong>{boqResult.subtotal.toFixed(2)}</strong><small>{boqResult.currency}</small></div>}</div><div className="irrigation-report-actions"><button className="secondary-button" onClick={downloadBoq}>Export preliminary BOQ CSV</button>{onSaveBoq&&<button className="primary-button" onClick={async()=>{setSaving(true);setError('');try{await onSaveBoq({schemaVersion:2,engine:'AquaIrrigation BOQ',input:boqInput,result:boqResult,updatedAt:new Date().toISOString()});}catch(e){setError(e instanceof Error?e.message:'BOQ could not be saved.');}finally{setSaving(false);}}} disabled={saving}>{saving?'Saving…':'Save to project BOQ'}</button>}</div><p className="irrigation-caution">{boqResult.warnings[0]}</p></>}
  <div className="irrigation-detail-heading"><Activity/><div><span>PUMP & ENERGY</span><h3>Operating duty and energy estimate (optional)</h3></div></div>
  <div className="irrigation-detail-inputs">
   {field('Pump flow',pumpFlow,setPumpFlow,'m³/h')}{field('Total dynamic head',pumpTdh,setPumpTdh,'m')}
   {field('Pump efficiency',pumpEff,setPumpEff,'%')}{field('Motor efficiency',motorEff,setMotorEff,'%')}
   {field('Operating hours per day',pumpHours,setPumpHours,'h')}{field('Energy tariff',tariff,setTariff,'currency/kWh')}{field('Available NPSH (NPSHa)',npshAvailable,setNpshAvailable,'m')}{field('Manufacturer required NPSH (NPSHr)',npshRequired,setNpshRequired,'m')}{field('Minimum design NPSH margin',npshMargin,setNpshMargin,'m')}
  </div>
  <div className="irrigation-detail-heading"><Activity/><div><span>SOLAR PUMPING & STORAGE</span><h3>PV array, inverter and battery autonomy (optional)</h3></div></div>
  <div className="irrigation-detail-inputs">
   {field('Peak sun hours',solarPsh,setSolarPsh,'h/day')}{field('PV performance ratio',solarPr,setSolarPr,'fraction')}{field('Inverter efficiency',solarInverterEfficiency,setSolarInverterEfficiency,'%')}{field('Design energy reserve',solarReserve,setSolarReserve,'fraction')}{field('Battery autonomy',solarAutonomy,setSolarAutonomy,'days')}{field('Battery depth of discharge',solarDod,setSolarDod,'%')}{field('Battery round-trip efficiency',solarBatteryEfficiency,setSolarBatteryEfficiency,'%')}{field('Grid energy contribution',solarGridContribution,setSolarGridContribution,'%')}
  </div>
  <p className="irrigation-caution">Solar sizing is derived from the calculated pump energy and user-supplied seasonal solar, inverter and battery data. Compare electrical batteries with elevated water storage before selecting an off-grid configuration.</p>
  <div className="irrigation-detail-heading"><ShieldCheck/><div><span>WATER QUALITY & FILTRATION</span><h3>Laboratory sample and project-specific acceptance criteria</h3></div></div>
  <p className="irrigation-caution">Optional. Enter a traceable laboratory report and the limits adopted by this project. The tool does not assume universal irrigation-water limits or prescribe chemical treatment.</p>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Sample date</span><input type="date" value={wqSampleDate} onChange={e=>setWqSampleDate(e.target.value)}/></label>
   <label className="irrigation-field"><span>Water source description</span><input value={wqSource} onChange={e=>setWqSource(e.target.value)} placeholder="Borehole / river / reservoir"/></label>
   <label className="irrigation-field"><span>Laboratory</span><input value={wqLab} onChange={e=>setWqLab(e.target.value)}/></label>
   <label className="irrigation-field"><span>Laboratory report reference</span><input value={wqReport} onChange={e=>setWqReport(e.target.value)}/></label>
   {field('Measured pH',wqPh,setWqPh,'—')}{field('EC',wqEc,setWqEc,'dS/m')}{field('Total suspended solids',wqTss,setWqTss,'mg/L')}{field('Iron',wqIron,setWqIron,'mg/L')}{field('Manganese',wqManganese,setWqManganese,'mg/L')}{field('Bicarbonate',wqBicarbonate,setWqBicarbonate,'mg/L')}{field('Hardness as CaCO₃',wqHardness,setWqHardness,'mg/L')}
  </div>
  <p className="irrigation-caution">Project acceptance criteria — these are design inputs, not built-in regulatory limits.</p>
  <div className="irrigation-detail-inputs">{field('Crop soil salinity threshold ECe (optional)',wqEce,setWqEce,'dS/m')}</div>
  <p className="irrigation-caution">If ECe is supplied, the FAO-29 approximate leaching requirement is calculated from measured irrigation-water EC and this crop/soil threshold. Confirm drainage and agronomic suitability before applying the additional water.</p>
  <div className="irrigation-detail-inputs">
   {field('Minimum pH',wqPhMin,setWqPhMin,'—')}{field('Maximum pH',wqPhMax,setWqPhMax,'—')}{field('Maximum EC',wqEcMax,setWqEcMax,'dS/m')}{field('Maximum TSS',wqTssMax,setWqTssMax,'mg/L')}{field('Maximum iron',wqIronMax,setWqIronMax,'mg/L')}{field('Maximum manganese',wqManganeseMax,setWqManganeseMax,'mg/L')}{field('Maximum bicarbonate',wqBicarbonateMax,setWqBicarbonateMax,'mg/L')}{field('Maximum hardness as CaCO₃',wqHardnessMax,setWqHardnessMax,'mg/L')}
  </div>
  <p className="irrigation-caution">Filtration sizing — provide manufacturer/project loading rate, installed area and emitter passage criteria.</p>
  <div className="irrigation-detail-inputs">
   {field('Design filtration flow',filterFlow,setFilterFlow,'m³/h')}{field('Allowable filtration loading',filterLoading,setFilterLoading,'m³/h/m²')}{field('Installed filter area',filterArea,setFilterArea,'m²')}{field('Emitter passage',emitterPassage,setEmitterPassage,'micron')}{field('Filter rating',filterRating,setFilterRating,'micron')}{field('Maximum filter/passage ratio',filterRatio,setFilterRatio,'—')}
  </div>
  <div className="irrigation-detail-heading"><ShieldCheck/><div><span>SOIL DATA PROVENANCE</span><h3>Soil investigation / laboratory record</h3></div></div>
  <div className="irrigation-detail-inputs">
   <label className="irrigation-field"><span>Soil data source / laboratory</span><input value={soilSource} onChange={e=>setSoilSource(e.target.value)} placeholder="Soil survey / laboratory report"/></label>
   <label className="irrigation-field"><span>Sample date</span><input type="date" value={soilSampleDate} onChange={e=>setSoilSampleDate(e.target.value)}/></label>
   {field('Sample depth',soilSampleDepth,setSoilSampleDepth,'m')}
   <label className="irrigation-field"><span>Evidence status</span><select value={soilStatus} onChange={e=>setSoilStatus(e.target.value as 'verified'|'provisional'|'user-measured'|'')}><option value="">Select evidence status</option><option value="verified">Verified</option><option value="provisional">Provisional</option><option value="user-measured">User measured</option></select></label>
  </div>
  <div className="irrigation-detail-heading"><ShieldCheck/><div><span>SOIL & DAILY WATER INPUTS</span><h3>Root-zone balance</h3></div></div>
  <div className="irrigation-detail-inputs">
   {field('Field capacity',fc,setFc,'% vol')}{field('Wilting point',wp,setWp,'% vol')}
   {field('Effective root depth',root,setRoot,'m')}{field('Initial root-zone depletion',initialDepletion,setInitialDepletion,'mm')}{field('Allowable depletion',depletion,setDepletion,'fraction')}{field('Target refill fraction',targetRefill,setTargetRefill,'fraction')}
   {field('Application efficiency',efficiency,setEfficiency,'fraction')}
   {field('Rainfall',rain,setRain,'mm/day')}{field('Runoff',runoff,setRunoff,'mm/day')}
   {field('Gross irrigation applied',irrigation,setIrrigation,'mm/day')}
  </div>
  <div className="irrigation-report-actions"><button className="primary-button" onClick={run} disabled={!canRun}><Play size={16}/> Calculate integrated daily model</button>{result&&onSave&&<button className="secondary-button" onClick={save} disabled={saving}>{saving?'Saving…':'Save calculation'}</button>}</div>
  {error&&<div className="irrigation-warning" role="alert"><TriangleAlert size={17}/>{error}</div>}
  {result&&<><div className="irrigation-detail-heading"><Activity/><div><span>CALCULATED DAILY RESULTS</span><h3>{result.cropEt[0].date}</h3></div></div>
   <div className="irrigation-detail-metrics">
    {'minimumEmitterDischargeLph' in result.equipment&&<><div className="irrigation-result-row"><span>Estimated drip emission uniformity</span><strong>{result.equipment.estimatedEmissionUniformityPct.toFixed(1)}</strong><small>%</small></div>{'installationDepthM' in result.equipment&&<><div className="irrigation-result-row"><span>Subsurface installation depth</span><strong>{result.equipment.installationDepthM.toFixed(2)}</strong><small>m</small></div><div className="irrigation-result-row"><span>Flushing velocity check</span><strong>{result.equipment.flushVelocityPass?'Pass':'Review'}</strong><small>subsurface drip</small></div></>}<div className="irrigation-result-row"><span>Emitter count per lateral</span><strong>{result.equipment.emitterCountPerLateral}</strong><small>emitters</small></div><div className="irrigation-result-row"><span>Emitter discharge range</span><strong>{result.equipment.minimumEmitterDischargeLph.toFixed(2)}–{result.equipment.maximumEmitterDischargeLph.toFixed(2)}</strong><small>L/h</small></div></>}
    {'grossApplicationRateMmHour' in result.equipment&&<><div className="irrigation-result-row"><span>Sprinkler gross application rate</span><strong>{result.equipment.grossApplicationRateMmHour.toFixed(2)}</strong><small>mm/h</small></div><div className="irrigation-result-row"><span>Net depth per set</span><strong>{result.equipment.netDepthPerSetMm.toFixed(2)}</strong><small>mm</small></div></>}
    {'instantaneousApplicationRateMmHour' in result.equipment&&<><div className="irrigation-result-row"><span>Moving-system average application rate</span><strong>{result.equipment.averageApplicationRateMmHour.toFixed(2)}</strong><small>mm/h</small></div><div className="irrigation-result-row"><span>Instantaneous application rate</span><strong>{result.equipment.instantaneousApplicationRateMmHour.toFixed(2)}</strong><small>mm/h</small></div><div className="irrigation-result-row"><span>Operating hours for target depth</span><strong>{result.equipment.operatingHoursForTarget.toFixed(2)}</strong><small>h</small></div></>}
    {'flowCapacityM3s' in result.equipment&&<><div className="irrigation-result-row"><span>Canal flow capacity</span><strong>{result.equipment.flowCapacityM3s.toFixed(3)}</strong><small>m³/s</small></div><div className="irrigation-result-row"><span>Canal velocity</span><strong>{result.equipment.velocityMs.toFixed(2)}</strong><small>m/s</small></div><div className="irrigation-result-row"><span>Froude number</span><strong>{result.equipment.froudeNumber.toFixed(3)}</strong><small>{result.equipment.froudeNumber<1?'Subcritical':'Supercritical'}</small></div><div className="irrigation-result-row"><span>Capacity check</span><strong>{result.equipment.capacityPass?'Pass':'Fail'}</strong><small>required flow</small></div></>}
    {'applicationEfficiencyPct' in result.equipment&&<><div className="irrigation-result-row"><span>Furrow application efficiency</span><strong>{result.equipment.applicationEfficiencyPct.toFixed(1)}</strong><small>%</small></div><div className="irrigation-result-row"><span>Net infiltrated depth</span><strong>{result.equipment.netInfiltrationDepthMm.toFixed(2)}</strong><small>mm</small></div><div className="irrigation-result-row"><span>Gross application depth</span><strong>{result.equipment.grossApplicationDepthMm.toFixed(2)}</strong><small>mm</small></div><div className="irrigation-result-row"><span>Estimated non-infiltrated volume</span><strong>{result.equipment.runoffVolumeM3.toFixed(2)}</strong><small>m³</small></div></>}
    {result.source&&<><div className="irrigation-result-row"><span>Source reliability</span><strong>{result.source.irrigationReliabilityPct.toFixed(1)}</strong><small>%</small></div><div className="irrigation-result-row"><span>Unmet irrigation demand</span><strong>{result.source.totalDeficitM3.toFixed(2)}</strong><small>m³</small></div></>}
    {result.solar&&<><div className="irrigation-result-row"><span>PV array capacity</span><strong>{result.solar.pvArrayCapacityKwp.toFixed(2)}</strong><small>kWp</small></div><div className="irrigation-result-row"><span>Inverter output rating</span><strong>{result.solar.inverterOutputRatingKw.toFixed(2)}</strong><small>kW</small></div><div className="irrigation-result-row"><span>Battery nominal capacity</span><strong>{result.solar.batteryNominalCapacityKwh.toFixed(2)}</strong><small>kWh</small></div><div className="irrigation-result-row"><span>Daily grid energy contribution</span><strong>{result.solar.gridEnergyKwhPerDay.toFixed(2)}</strong><small>kWh/day</small></div></>}
    {result.pumping&&<><div className="irrigation-result-row"><span>Electrical pump input</span><strong>{result.pumping.electricalInputKw.toFixed(2)}</strong><small>kW</small></div><div className="irrigation-result-row"><span>Daily energy</span><strong>{result.pumping.dailyEnergyKwh.toFixed(2)}</strong><small>kWh/day</small></div>{result.pumping.npshMarginM!==undefined&&<div className="irrigation-result-row"><span>NPSH margin check</span><strong>{result.pumping.npshPass?'Pass':'Fail'}</strong><small>{result.pumping.npshMarginM.toFixed(2)} m margin</small></div>}</>}
    {result.waterQuality&&<><div className="irrigation-result-row"><span>Water-quality criteria</span><strong>{result.waterQuality.withinProjectCriteria?'Pass':'Review'}</strong><small>{result.waterQuality.exceedances.length} exceedance(s)</small></div>
    {result.waterQuality.leachingRequirementFraction!==undefined&&<div className="irrigation-result-row"><span>Calculated leaching requirement</span><strong>{(result.waterQuality.leachingRequirementFraction*100).toFixed(1)}</strong><small>% additional fraction</small></div>}<div className="irrigation-result-row"><span>Required filter area</span><strong>{result.waterQuality.requiredFilterAreaM2.toFixed(3)}</strong><small>m²</small></div><div className="irrigation-result-row"><span>Installed filter area</span><strong>{result.waterQuality.providedFilterAreaM2.toFixed(3)}</strong><small>{result.waterQuality.filtrationCapacityPass?'Capacity pass':'Insufficient'}</small></div></>}
    <div className="irrigation-result-row"><span>Reference ETo (first day)</span><strong>{result.cropEt[0].etoMmDay.toFixed(2)}</strong><small>mm/day</small></div>
    <div className="irrigation-result-row"><span>Crop coefficient</span><strong>{result.cropEt[0].kc.toFixed(3)}</strong><small>Kc</small></div>
    <div className="irrigation-result-row"><span>Crop ET</span><strong>{result.cropEt[0].etcMmDay.toFixed(2)}</strong><small>mm/day</small></div>
    <div className="irrigation-result-row"><span>Root-zone depletion</span><strong>{result.soilWater[0].depletionEndMm.toFixed(2)}</strong><small>mm</small></div>
    <div className="irrigation-result-row"><span>Crop stress coefficient</span><strong>{result.soilWater[0].cropStressCoefficient.toFixed(3)}</strong><small>Ks</small></div>
    <div className="irrigation-result-row"><span>Deep percolation</span><strong>{result.soilWater[0].deepPercolationMm.toFixed(2)}</strong><small>mm</small></div>
   </div>
   <p className="irrigation-caution">Crop data status: {result.evidence.cropStatus}. Crop source: {result.evidence.cropSource} ({result.evidence.cropSourceVersion}). Climate: {result.evidence.climateSource}, station {result.evidence.climateStation}, dataset {result.evidence.climateDatasetVersion} ({result.evidence.climateStatus}). Soil: {result.evidence.soilSource}, sample {result.evidence.soilSampleDate} at {result.evidence.soilSampleDepthM} m ({result.evidence.soilStatus}). {result.evidence.climateRecordCount} daily record(s) simulated; verify all source documents and sampling representativeness before design use.</p>
   {result.evidence.terrainRouteName&&<p className="irrigation-caution">Terrain evidence: {result.evidence.terrainRouteName} · {result.evidence.terrainDemSource} · {result.evidence.terrainResolutionM} m · {result.evidence.terrainCrs}. Route elevation {result.evidence.terrainStartElevationM?.toFixed(2)} m to {result.evidence.terrainEndElevationM?.toFixed(2)} m. Verify DEM against survey before construction.</p>}
   <div className="irrigation-zone-table-wrap"><table className="irrigation-zone-table"><thead><tr><th>Date</th><th>ETo</th><th>Kc</th><th>ETc</th><th>Ks</th><th>Depletion</th><th>Deep percolation</th><th>Balance residual</th></tr></thead><tbody>{result.cropEt.map((row,i)=><tr key={row.date}><td>{row.date}</td><td>{row.etoMmDay.toFixed(2)}</td><td>{row.kc.toFixed(3)}</td><td>{row.etcMmDay.toFixed(2)}</td><td>{result.soilWater[i].cropStressCoefficient.toFixed(3)}</td><td>{result.soilWater[i].depletionEndMm.toFixed(2)} mm</td><td>{result.soilWater[i].deepPercolationMm.toFixed(2)} mm</td><td>{result.soilWater[i].waterBalanceResidualMm.toExponential(2)} mm</td></tr>)}</tbody></table></div>
   <div className="irrigation-detail-heading"><Activity/><div><span>IRRIGATION SCHEDULING</span><h3>Root-zone refill triggers</h3></div></div>
   <div className="irrigation-detail-metrics"><div className="irrigation-result-row"><span>Scheduled events</span><strong>{result.schedule.events.length}</strong><small>events</small></div><div className="irrigation-result-row"><span>Gross seasonal volume</span><strong>{result.schedule.totalGrossVolumeM3.toFixed(2)}</strong><small>m³</small></div><div className="irrigation-result-row"><span>Net refill depth</span><strong>{result.schedule.totalNetDepthMm.toFixed(2)}</strong><small>mm</small></div></div>
   {result.schedule.events.length>0?<div className="irrigation-zone-table-wrap"><table className="irrigation-zone-table"><thead><tr><th>Trigger date</th><th>Depletion</th><th>RAW</th><th>Net refill</th><th>Gross depth</th><th>Gross volume (m³)</th></tr></thead><tbody>{result.schedule.events.map(event=><tr key={event.date}><td>{event.date}</td><td>{event.depletionBeforeIrrigationMm.toFixed(2)} mm</td><td>{event.readilyAvailableWaterMm.toFixed(2)} mm</td><td>{event.netRefillDepthMm.toFixed(2)} mm</td><td>{event.grossApplicationDepthMm.toFixed(2)} mm</td><td>{event.grossVolumeM3.toFixed(2)} m³</td></tr>)</tbody></table></div>:<p className="irrigation-caution">No trigger was reached during the supplied weather period. Extend the daily series or review the initial soil-water condition.</p>}
   <p className="irrigation-caution">Schedule starts from the supplied initial root-zone depletion and scales volumes to the measured irrigated area. This is a soil-water trigger schedule, not a pump runtime or valve timetable.</p>
   {result.designChecks.map((check,i)=><p className="irrigation-caution" key={i}>• {check}</p>)}
  </>}
 </section>;
}
