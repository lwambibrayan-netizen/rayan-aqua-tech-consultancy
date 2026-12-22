import {describe,expect,it} from 'vitest';
import {irrigationWorkflowCsv} from '../irrigation-workflow-export';
import type {IrrigationWorkflowResult} from '../irrigation-workflow';
const result:IrrigationWorkflowResult={cropEt:[{date:'2026-06-01',dayAfterPlanting:0,etoMmDay:4,kc:.5,etcMmDay:2,kcStageFrom:'Initial',kcStageTo:'Initial',qualityFlags:[]}],
 soilWater:[{day:'2026-06-01',totalAvailableWaterMm:90,readilyAvailableWaterMm:45,depletionStartMm:0,rainfallInfiltrationMm:0,netIrrigationMm:0,deepPercolationMm:0,cropStressCoefficient:1,potentialEtMm:2,actualEtMm:2,depletionEndMm:2,waterBalanceResidualMm:0,stressed:false}],
 schedule:{events:[{date:'2026-06-01',depletionBeforeIrrigationMm:45,readilyAvailableWaterMm:40,netRefillDepthMm:36,grossApplicationDepthMm:40,grossVolumeM3:400,projectedStressRisk:false}],totalGrossVolumeM3:400,totalNetDepthMm:36,daysWithoutEvent:0,warnings:[]},
 equipment:{method:'other',designBasis:'test'},designChecks:['Verify source data'],
 evidence:{cropStatus:'provisional',cropSource:'test source',cropSourceVersion:'1',climateRecordCount:1,climateSource:'test climate',climateStation:'TEST-01',climateDatasetVersion:'1',climateStatus:'provisional',soilSource:'test soil',soilSampleDate:'2026-05-20',soilSampleDepthM:.6,soilStatus:'provisional',fieldAreaHa:2,fieldAreaBasis:'Synthetic surveyed polygon fixture',targetRefillFraction:.1,equipmentBasis:'other'}};
describe('integrated irrigation report export',()=>{
 it('exports water-quality report provenance and filtration checks',()=>{
  const csv=irrigationWorkflowCsv({...result,waterQuality:{sample:{sampleDate:'2026-06-01',sourceDescription:'Borehole A',laboratory:'Regional Lab',reportReference:'LAB-77',pH:7,electricalConductivityDsM:.8,totalSuspendedSolidsMgL:30,ironMgL:.7,manganeseMgL:.1,bicarbonateMgL:100,hardnessMgLAsCaCO3:120},criteria:{pHMinimum:6,pHMaximum:8.5,electricalConductivityMaximumDsM:1.5,totalSuspendedSolidsMaximumMgL:20,ironMaximumMgL:.3,manganeseMaximumMgL:.2,bicarbonateMaximumMgL:200,hardnessMaximumMgLAsCaCO3:250},filtration:{designFlowM3h:12,allowableFiltrationRateM3hM2:30,providedFilterAreaM2:.2,emitterPassageMicron:120,filterRatingMicron:120,maximumFilterToPassageRatio:.8},sampleDate:'2026-06-01',sourceDescription:'Borehole A',laboratory:'Regional Lab',reportReference:'LAB-77',exceedances:['Iron exceeds project limit.'],withinProjectCriteria:false,requiredFilterAreaM2:.4,providedFilterAreaM2:.2,filtrationCapacityPass:false,filterToPassageRatio:1,filtrationRatingPass:false,warnings:['Review media filter and backwash design.']}},'Farm A');
  expect(csv).toContain('"Laboratory report reference","LAB-77"');
  expect(csv).toContain('"Required filter area (m2)",0.4');expect(csv).toContain('"Measured TSS (mg/L)",30');expect(csv).toContain('"Field area (ha)",2');expect(csv).toContain('"Field area source / boundary","Synthetic surveyed polygon fixture"');expect(csv).toContain('"Target refill fraction",0.1');
  expect(csv).toContain('"Water-quality exceedance","Iron exceeds project limit."');
 });
 it('exports GIS terrain route provenance',()=>{
  const csv=irrigationWorkflowCsv({...result,evidence:{...result.evidence,terrainRouteName:'Mainline route',terrainDemSource:'Copernicus DEM',terrainResolutionM:30,terrainCrs:'EPSG:32737',terrainStartElevationM:100,terrainEndElevationM:112,terrainRouteLengthM:900}},'Terrain Farm');
  expect(csv).toContain('"Route","Mainline route"');
  expect(csv).toContain('"Route end elevation (m)",112');
 });
 it('exports open-channel and mechanized equipment engineering results',()=>{
  const canal={flowCapacityM3s:.5,requiredFlowM3s:.2,capacityPass:true,velocityMs:.4,capacityVelocityMs:.8,hydraulicRadiusM:.3,froudeNumber:.25,topWidthM:2,freeboardM:.3,velocityPass:true,warnings:[]};
  const csv=irrigationWorkflowCsv({...result,equipment:canal},'Canal Farm');
  expect(csv).toContain('"Equipment method","Open channel"');
  expect(csv).toContain('"Calculated capacity (m3/s)",0.5');
 });
 it('exports daily calculation values with provenance and checks',()=>{
  const csv=irrigationWorkflowCsv(result,'Farm "A"');
  expect(csv).toContain('"Farm ""A"""');expect(csv).toContain('"Crop data source","test source"');
  expect(csv).toContain('"2026-06-01"');expect(csv).toContain('"Balance residual (mm)"');expect(csv).toContain('"Irrigation trigger schedule"');expect(csv).toContain('"Total scheduled gross volume (m3/ha)"');
  expect(csv).toContain('"Verify source data"');
 });
});
