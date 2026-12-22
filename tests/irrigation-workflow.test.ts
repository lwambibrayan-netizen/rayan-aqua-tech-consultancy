import {describe,expect,it} from 'vitest';
import {calculateIrrigationWorkflow,type IrrigationWorkflowInput} from '../irrigation-workflow';
const base:IrrigationWorkflowInput={
 crop:{id:'test',name:'Test crop',region:'Synthetic fixture',stages:[{day:0,kc:.5,label:'Initial'},{day:30,kc:1,label:'Mid'}],
  provenance:{source:'Synthetic test only',sourceVersion:'1',retrievedAt:'2026-12-22T00:00:00Z',status:'provisional',confidence:'low'}},
 plantingDate:'2026-06-01',
 fieldAreaHa:2,fieldAreaBasis:'Synthetic surveyed polygon fixture',targetRefillFraction:.1,
 climateEvidence:{source:'Synthetic climate fixture',station:'TEST-01',datasetVersion:'1',status:'provisional'},
 soilEvidence:{source:'Synthetic soil fixture',sampleDate:'2026-05-20',sampleDepthM:.6,status:'provisional'},
 climate:[{date:'2026-06-01',tminC:18,tmaxC:30,relativeHumidityMeanPct:55,windSpeed2mMs:2,solarRadiationMjM2Day:20,extraterrestrialRadiationMjM2Day:35,elevationM:100},
  {date:'2026-06-02',tminC:19,tmaxC:31,relativeHumidityMeanPct:50,windSpeed2mMs:2,solarRadiationMjM2Day:21,extraterrestrialRadiationMjM2Day:35,elevationM:100}],
 soil:{fieldCapacityPct:30,wiltingPointPct:15,rootDepthM:.6,allowableDepletionFraction:.5,applicationEfficiencyFraction:.9,initialDepletionMm:0},
 rainfallRunoffIrrigation:[{day:'2026-06-01',rainfallMm:0,irrigationGrossMm:0},{day:'2026-06-02',rainfallMm:2,runoffMm:0,irrigationGrossMm:5}],
 equipment:{method:'other',designBasis:'Test fixture only'},
};
describe('integrated AquaIrrigation workflow',()=>{
 it('includes traceable water-quality and filtration checks in the integrated result',()=>{
  const waterQuality={sample:{sampleDate:'2026-06-01',sourceDescription:'Test source',laboratory:'Test lab',reportReference:'LAB-1',pH:7,electricalConductivityDsM:.8,totalSuspendedSolidsMgL:5,ironMgL:.1,manganeseMgL:.02,bicarbonateMgL:100,hardnessMgLAsCaCO3:100},criteria:{pHMinimum:6,pHMaximum:8.5,electricalConductivityMaximumDsM:1.5,totalSuspendedSolidsMaximumMgL:20,ironMaximumMgL:.3,manganeseMaximumMgL:.1,bicarbonateMaximumMgL:200,hardnessMaximumMgLAsCaCO3:250},filtration:{designFlowM3h:10,allowableFiltrationRateM3hM2:25,providedFilterAreaM2:.5,emitterPassageMicron:120,filterRatingMicron:80,maximumFilterToPassageRatio:.8}};
  const result=calculateIrrigationWorkflow({...base,waterQuality});
  expect(result.waterQuality?.withinProjectCriteria).toBe(true);
  expect(result.waterQuality?.filtrationCapacityPass).toBe(true);
 });
 it('feeds a calculated leaching requirement into the integrated schedule',()=>{
  const waterQuality={sample:{sampleDate:'2026-06-01',sourceDescription:'Test source',laboratory:'Test lab',reportReference:'LAB-1',pH:7,electricalConductivityDsM:1,totalSuspendedSolidsMgL:5,ironMgL:.1,manganeseMgL:.02,bicarbonateMgL:100,hardnessMgLAsCaCO3:100},criteria:{pHMinimum:6,pHMaximum:8.5,electricalConductivityMaximumDsM:1.5,totalSuspendedSolidsMaximumMgL:20,ironMaximumMgL:.3,manganeseMaximumMgL:.1,bicarbonateMaximumMgL:200,hardnessMaximumMgLAsCaCO3:250,cropSoilSalinityThresholdDsM:2},filtration:{designFlowM3h:10,allowableFiltrationRateM3hM2:25,providedFilterAreaM2:.5,emitterPassageMicron:120,filterRatingMicron:80,maximumFilterToPassageRatio:.8}};
  const soil={...base.soil,initialDepletionMm:50};
  const without=calculateIrrigationWorkflow({...base,soil});
  const withLeaching=calculateIrrigationWorkflow({...base,soil,waterQuality});
  expect(withLeaching.waterQuality?.leachingRequirementFraction).toBeCloseTo(1/9);
  expect(withLeaching.schedule.totalGrossVolumeM3).toBeGreaterThan(without.schedule.totalGrossVolumeM3);
 });
 it('integrates solar PV and battery sizing with calculated pump energy',()=>{
  const result=calculateIrrigationWorkflow({...base,pumping:{flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8},solarDesign:{peakSunHoursPerDay:5,pvPerformanceRatio:.78,inverterEfficiencyPct:92,designReserveFraction:.15,batteryAutonomyDays:1,batteryDepthOfDischargePct:80,batteryRoundTripEfficiencyPct:90,gridContributionFraction:0}});
  expect(result.solar?.pvArrayCapacityKwp).toBeGreaterThan(0);
  expect(result.solar?.batteryNominalCapacityKwh).toBeGreaterThan(0);
 });
 it('requires a complete pump duty before solar sizing',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,solarDesign:{peakSunHoursPerDay:5,pvPerformanceRatio:.78,inverterEfficiencyPct:92,designReserveFraction:.15,batteryAutonomyDays:1,batteryDepthOfDischargePct:80,batteryRoundTripEfficiencyPct:90,gridContributionFraction:0}})).toThrow(/complete pump duty/);
 });
 it('uses saved GIS terrain profile evidence to check pump static rise',()=>{
  const terrainEvidence={routeId:'R-1',routeName:'Mainline route',demSource:'Copernicus DEM',resolutionM:30,crs:'EPSG:32737',startElevationM:100,endElevationM:112,minimumElevationM:99,maximumElevationM:113,totalAscentM:15,totalDescentM:3,profileSampleCount:12,routeLengthM:900};
  const result=calculateIrrigationWorkflow({...base,terrainEvidence,pumping:{flowM3h:10,totalDynamicHeadM:8,pumpEfficiencyPct:70,motorEfficiencyPct:90,operatingHoursPerDay:8}});
  expect(result.evidence.terrainRouteName).toBe('Mainline route');
  expect(result.designChecks.some(x=>x.includes('below the positive terrain-profile elevation rise'))).toBe(true);
 });
 it('requires traceable climate and soil sampling provenance',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,climateEvidence:{...base.climateEvidence,station:''}})).toThrow(/Climate evidence requires/);
  expect(()=>calculateIrrigationWorkflow({...base,soilEvidence:{...base.soilEvidence,sampleDate:'2026-02-30'}})).toThrow(/real calendar date/);
  expect(()=>calculateIrrigationWorkflow({...base,soilEvidence:{...base.soilEvidence,sampleDepthM:0}})).toThrow(/sample depth/);
 });
 it('scales scheduled gross water volume to the measured GIS field area',()=>{
  const one=calculateIrrigationWorkflow({...base,fieldAreaHa:1,soil:{...base.soil,initialDepletionMm:50}});
  const two=calculateIrrigationWorkflow({...base,fieldAreaHa:2,soil:{...base.soil,initialDepletionMm:50}});
  expect(one.schedule.totalGrossVolumeM3).toBeGreaterThan(0);
  expect(two.schedule.totalGrossVolumeM3).toBeCloseTo(one.schedule.totalGrossVolumeM3*2);
 });
 it('rejects missing field area or boundary provenance',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,fieldAreaHa:0})).toThrow(/positive field area/);
  expect(()=>calculateIrrigationWorkflow({...base,fieldAreaBasis:''})).toThrow(/positive field area/);
 });
 it('connects crop ET to the daily soil-water simulation with traceable provenance',()=>{
  const r=calculateIrrigationWorkflow(base);
  expect(r.cropEt).toHaveLength(2);expect(r.soilWater).toHaveLength(2);
  expect(r.soilWater[0].potentialEtMm).toBeCloseTo(r.cropEt[0].etcMmDay);
  expect(r.evidence.cropStatus).toBe('provisional');
 });
 it('runs subsurface drip and micro-sprinkler within the integrated workflow',()=>{
  const subsurface=calculateIrrigationWorkflow({...base,equipment:{method:'subsurface-drip',input:{emitterCoefficientLphBarX:2,pressureExponent:.5,minimumEmitterPressureBar:1,maximumEmitterPressureBar:1.5,emittersPerPlant:2,plantSpacingM:1,lateralLengthM:50,lateralFlowLps:1,targetEmissionUniformityPct:85,installationDepthM:.25,flushVelocityMs:.2,minimumFlushVelocityMs:.3}}});
  expect('installationDepthM' in subsurface.equipment).toBe(true);
  const micro=calculateIrrigationWorkflow({...base,equipment:{method:'micro-sprinkler',input:{sprinklerFlowM3h:1,sprinklerSpacingAlongM:12,lateralSpacingM:12,applicationEfficiencyPct:85,soilInfiltrationRateMmHour:10,operatingHoursPerSet:2}}});
  expect('grossApplicationRateMmHour' in micro.equipment).toBe(true);
 });
 it('runs the selected drip and sprinkler equipment calculations inside the workflow',()=>{
  const drip=calculateIrrigationWorkflow({...base,equipment:{method:'drip',input:{emitterCoefficientLphBarX:2,pressureExponent:.5,minimumEmitterPressureBar:1,maximumEmitterPressureBar:1.5,emittersPerPlant:2,plantSpacingM:1,lateralLengthM:50,lateralFlowLps:1,targetEmissionUniformityPct:85}}});
  expect('minimumEmitterDischargeLph' in drip.equipment).toBe(true);
  const sprinkler=calculateIrrigationWorkflow({...base,equipment:{method:'sprinkler',input:{sprinklerFlowM3h:1,sprinklerSpacingAlongM:12,lateralSpacingM:12,applicationEfficiencyPct:85,soilInfiltrationRateMmHour:10,operatingHoursPerSet:2}}});
  expect('grossApplicationRateMmHour' in sprinkler.equipment).toBe(true);
 });
 it('runs centre-pivot and linear-move capacity checks in the integrated workflow',()=>{
  const mechanized={method:'mechanized' as const,input:{method:'centre-pivot' as const,designFlowM3h:120,irrigatedAreaHa:40,travelSpeedMPerHour:100,wettedWidthM:30,targetNetDepthMm:8,applicationEfficiencyPct:85,soilInfiltrationRateMmHour:12}};
  const pivot=calculateIrrigationWorkflow({...base,equipment:mechanized});
  expect('instantaneousApplicationRateMmHour' in pivot.equipment).toBe(true);
  const linear=calculateIrrigationWorkflow({...base,equipment:{method:'mechanized',input:{...mechanized.input,method:'linear-move'}}});
  expect('operatingHoursForTarget' in linear.equipment).toBe(true);
 });
 it('integrates open-channel capacity checks into the irrigation workflow',()=>{
  const result=calculateIrrigationWorkflow({...base,equipment:{method:'open-channel',input:{requiredFlowM3s:.5,bottomWidthM:1,waterDepthM:.6,sideSlopeHorizontalToVertical:1,bedSlopeFraction:.001,manningN:.025,freeboardM:.3,maximumVelocityMs:2}}});
  expect('flowCapacityM3s' in result.equipment).toBe(true);
 });
 it('integrates furrow irrigation screening into the workflow',()=>{
  const result=calculateIrrigationWorkflow({...base,equipment:{method:'furrow',input:{furrowLengthM:100,furrowSpacingM:.75,wettedWidthM:.5,inflowLps:1,advanceTimeMin:20,cutoffTimeMin:90,kostiakovCoefficientMmMinA:2,kostiakovExponent:.5,basicInfiltrationMmMin:0,targetNetDepthMm:25}}});
  expect('applicationEfficiencyPct' in result.equipment).toBe(true);
 });
 it('rejects mismatched daily climate and water-balance series',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,rainfallRunoffIrrigation:[]})).toThrow(/matching lengths/);
 });
 it('rejects missing calendar days before running a continuous daily balance',()=>{
  const climate=[...base.climate];climate[1]={...climate[1],date:'2026-06-03'};
  const water=[...base.rainfallRunoffIrrigation];water[1]={...water[1],day:'2026-06-03'};
  expect(()=>calculateIrrigationWorkflow({...base,climate,rainfallRunoffIrrigation:water})).toThrow(/consecutive calendar dates/);
 });
 it('requires climate and water-balance dates to match row by row',()=>{
  const water=[...base.rainfallRunoffIrrigation];water[1]={...water[1],day:'2026-06-04'};
  expect(()=>calculateIrrigationWorkflow({...base,rainfallRunoffIrrigation:water})).toThrow(/dates must match/);
 });
 it('rejects impossible dates and duplicate daily observations',()=>{
  const climate=[...base.climate];climate[0]={...climate[0],date:'2026-02-30'};
  expect(()=>calculateIrrigationWorkflow({...base,climate})).toThrow(/real calendar date/);
  const repeated=[...base.climate];repeated[1]={...repeated[1],date:repeated[0].date};
  const water=[...base.rainfallRunoffIrrigation];water[1]={...water[1],day:water[0].day};
  expect(()=>calculateIrrigationWorkflow({...base,climate:repeated,rainfallRunoffIrrigation:water})).toThrow(/consecutive calendar dates/);
 });
 it('requires daily source-allocation data to align with the climate series',()=>{
  const source={days:[
   {day:'2026-06-01',availableSupplyM3:100,environmentalReserveM3:10,irrigationDemandM3:20},
   {day:'2026-06-03',availableSupplyM3:100,environmentalReserveM3:10,irrigationDemandM3:20},
  ],storage:{usableCapacityM3:100,initialStorageM3:50}};
  const sourceEvidence={sourceName:'Test borehole',assessmentReference:'Pumping test PT-01',assessmentDate:'2026-05-01',status:'provisional' as const};
  expect(()=>calculateIrrigationWorkflow({...base,source,sourceEvidence})).toThrow(/source-allocation dates must match/);
  expect(()=>calculateIrrigationWorkflow({...base,source:{...source,days:source.days.slice(0,1)},sourceEvidence})).toThrow(/cover exactly the same dates/);
 });
 it('rejects dates before planting and incomplete equipment basis',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,plantingDate:'2026-06-03'})).toThrow(/precedes/);
  expect(()=>calculateIrrigationWorkflow({...base,equipment:{method:'other',designBasis:' '}})).toThrow(/design basis/);
 });
});
