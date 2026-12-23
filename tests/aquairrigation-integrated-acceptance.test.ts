import {describe,expect,it} from 'vitest';
import {calculateIrrigationWorkflow} from '../irrigation-workflow';
import {measureWgs84FieldGeometry} from '../irrigation-gis-spatial';
import {buildIrrigationCadPipe,extractIrrigationPipeRuns} from '../irrigation-cad-bridge';
import {calculateIrrigationBoq} from '../irrigation-boq';
import {buildHydraulicDemandExchange,buildScheduledZoneDemands,applyHydraulicDemandExchange} from '../irrigation-epanet-exchange';
import {fromInp,toInp} from '../EpanetEnginePanel';
import {buildIrrigationValveSchedule} from '../irrigation-valve-schedule';

describe('AquaIrrigation integrated engineering acceptance',()=>{
 it('carries evidence-backed crop, climate, soil, source, water-quality, pump and solar data through GIS, CAD, BOQ and EPANET',()=>{
  const workflow=calculateIrrigationWorkflow({
   crop:{id:'acceptance-crop',name:'Acceptance crop',region:'Test agroecological zone',stages:[
    {day:0,kc:.4,label:'Initial'},{day:20,kc:.4,label:'Initial end'},
    {day:50,kc:1.1,label:'Mid-season start'},{day:90,kc:1.1,label:'Mid-season end'},
    {day:120,kc:.7,label:'Late-season end'}],
    provenance:{source:'Acceptance fixture reference',sourceVersion:'1.0',status:'provisional',confidence:'medium',retrievedAt:'2026-12-22T00:00:00.000Z'}},
   climateEvidence:{source:'Acceptance weather dataset',station:'TEST-01',datasetVersion:'1.0',status:'provisional'},
   soilEvidence:{source:'Acceptance soil laboratory report',sampleDate:'2026-05-01',sampleDepthM:.6,status:'provisional'},
   plantingDate:'2026-06-01',fieldAreaHa:2,fieldAreaBasis:'Acceptance surveyed field polygon',targetRefillFraction:.1,
   terrainEvidence:{routeId:'R-01',routeName:'Irrigation main route',demSource:'Acceptance DEM',resolutionM:10,crs:'EPSG:32737',startElevationM:100,endElevationM:110,minimumElevationM:99,maximumElevationM:112,totalAscentM:12,totalDescentM:2,profileSampleCount:10,routeLengthM:500},
   climate:[
    {date:'2026-06-01',tminC:18,tmaxC:30,relativeHumidityMeanPct:55,windSpeed2mMs:2,solarRadiationMjM2Day:20,extraterrestrialRadiationMjM2Day:35,elevationM:100},
    {date:'2026-06-02',tminC:19,tmaxC:31,relativeHumidityMeanPct:50,windSpeed2mMs:2,solarRadiationMjM2Day:21,extraterrestrialRadiationMjM2Day:35,elevationM:100}],
   soil:{fieldCapacityPct:30,wiltingPointPct:15,rootDepthM:.6,allowableDepletionFraction:.5,applicationEfficiencyFraction:.9,initialDepletionMm:50},
   rainfallRunoffIrrigation:[{day:'2026-06-01',rainfallMm:0,runoffMm:0,irrigationGrossMm:0},{day:'2026-06-02',rainfallMm:0,runoffMm:0,irrigationGrossMm:0}],
   equipment:{method:'drip',input:{emitterCoefficientLphBarX:2,pressureExponent:.5,minimumEmitterPressureBar:1,maximumEmitterPressureBar:1.5,emittersPerPlant:2,plantSpacingM:1,lateralLengthM:50,lateralFlowLps:1,targetEmissionUniformityPct:85}},
   source:{days:[{day:'2026-06-01',availableSupplyM3:300,environmentalReserveM3:20,irrigationDemandM3:100},{day:'2026-06-02',availableSupplyM3:300,environmentalReserveM3:20,irrigationDemandM3:100}],storage:{usableCapacityM3:1000,initialStorageM3:500,minimumOperatingStorageM3:50}},
   sourceEvidence:{sourceName:'Acceptance borehole BH-01',assessmentReference:'Pumping test PT-01',assessmentDate:'2026-05-01',status:'provisional'},
   pumping:{flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8,npshAvailableM:8,npshRequiredM:5,minimumNpshMarginM:2},
   solarDesign:{peakSunHoursPerDay:5,pvPerformanceRatio:.78,inverterEfficiencyPct:92,designReserveFraction:.15,batteryAutonomyDays:1,batteryDepthOfDischargePct:80,batteryRoundTripEfficiencyPct:90,gridContributionFraction:0},
   waterQuality:{sample:{sampleDate:'2026-05-01',sourceDescription:'Acceptance borehole BH-01',laboratory:'Acceptance Lab',reportReference:'LAB-01',pH:7,electricalConductivityDsM:1,totalSuspendedSolidsMgL:5,ironMgL:.1,manganeseMgL:.02,bicarbonateMgL:100,hardnessMgLAsCaCO3:100},
    criteria:{pHMinimum:6,pHMaximum:8.5,electricalConductivityMaximumDsM:1.5,totalSuspendedSolidsMaximumMgL:20,ironMaximumMgL:.3,manganeseMaximumMgL:.1,bicarbonateMaximumMgL:200,hardnessMaximumMgLAsCaCO3:250,cropSoilSalinityThresholdDsM:2},
    filtration:{designFlowM3h:10,allowableFiltrationRateM3hM2:25,providedFilterAreaM2:.5,emitterPassageMicron:120,filterRatingMicron:80,maximumFilterToPassageRatio:.8}}
  });
  expect(workflow.schedule.events.length).toBeGreaterThan(0);
  expect(workflow.waterQuality?.leachingRequirementFraction).toBeGreaterThan(0);
  expect(workflow.source).toBeDefined();expect(workflow.pumping?.npshPass).toBe(true);
  expect(workflow.solar?.pvArrayCapacityKwp).toBeGreaterThan(0);
  expect(workflow.evidence.terrainRouteName).toBe('Irrigation main route');

  const field=measureWgs84FieldGeometry({type:'Polygon',coordinates:[[[36, -1],[36.001,-1],[36.001,-1.001],[36,-1.001],[36,-1]]]});
  expect(field.areaHa).toBeGreaterThan(0);

  const cadPipe=buildIrrigationCadPipe({id:'IR-MAIN-01',description:'Irrigation mainline',material:'HDPE',nominalDiameterMm:110,internalDiameterMm:90,roughness:130,pressureClass:'PN16',fromNodeId:'J-START',toNodeId:'J-END',start:{x:0,y:0,z:100},end:{x:300,y:400,z:110}});
  const pipeRuns=extractIrrigationPipeRuns([cadPipe]).pipeRuns;
  expect(pipeRuns).toHaveLength(1);
  const boq=calculateIrrigationBoq({currency:'KES',pipeRuns,trenchWidthM:.6,trenchDepthM:1,beddingThicknessM:.15,backfillBulkingFactor:1.1,fittings:[],equipment:[]});
  expect(boq.totalPipeLengthM).toBeGreaterThan(500);

  const event=workflow.schedule.events[0];
  const valvePlan=buildIrrigationValveSchedule({zones:[{id:'BLOCK-01',name:'Irrigation block 1',areaHa:2,flowLps:10}],event:{date:event.date,grossVolumeM3:event.grossVolumeM3},fieldAreaHa:2,startTime:'06:00',availableWindowHours:12,mode:'sequential',pumpCapacityM3h:36});
  expect(valvePlan.rows[0].runtimeHours).toBeGreaterThan(0);
  const zoneDemands=buildScheduledZoneDemands([{zoneId:'BLOCK-01',zoneName:'Irrigation block 1',areaHa:2}],{date:event.date,grossVolumeM3:event.grossVolumeM3},2,8);
  const exchange=buildHydraulicDemandExchange(zoneDemands,{ 'BLOCK-01':'J-01' },1.5);
  const network=applyHydraulicDemandExchange({nodes:[{id:'J-01',kind:'J',demand:1,demandCategories:[{baseDemandLps:1,category:'Domestic'}]}]},exchange);
  expect(network.nodes[0].demand).toBe(1);
  expect(network.nodes[0].demandCategories?.some(x=>x.category==='AquaIrrigation')).toBe(true);
  expect(network.nodes[0].demandCategories?.find(x=>x.category==='AquaIrrigation')?.baseDemandLps).toBeGreaterThan(0);
 });
 it('transfers scheduled irrigation runtimes as five-minute EPANET demand patterns and replaces them idempotently',()=>{
  const zones=buildScheduledZoneDemands([{zoneId:'BLOCK-A',zoneName:'Block A',areaHa:1,designFlowLps:8}],{date:'2026-06-01',grossVolumeM3:40},1,undefined,{ 'BLOCK-A':2 },{ 'BLOCK-A':{startTime:'06:00',endTime:'08:00',endDayOffset:0} });
  const exchange=buildHydraulicDemandExchange(zones,{ 'BLOCK-A':'J1' },1.2);
  expect(exchange.patternStepMinutes).toBe(5);
  expect(exchange.patterns).toHaveLength(1);
  expect(exchange.patterns[0].factors).toHaveLength(288);
  expect(exchange.patterns[0].factors.filter(value=>value===1)).toHaveLength(24);
  expect(exchange.demands[0].patternId).toBe(exchange.patterns[0].id);
  const base={nodes:[{id:'J1',kind:'J',demand:3,demandPattern:'1,2',demandCategories:[{baseDemandLps:2,category:'Domestic'}]}],settings:{patternStep:1,patternStart:0,demandPattern:'1,0.5'},inpExtras:{PATTERNS:['CUSTOM 1 1.2']}};
  const first=applyHydraulicDemandExchange(base,exchange);
  const second=applyHydraulicDemandExchange(first,exchange);
  expect(second.nodes[0].demand).toBe(3);
  expect(second.nodes[0].demandCategories).toHaveLength(2);
  expect(second.nodes[0].demandCategories[0]).toEqual({baseDemandLps:2,category:'Domestic'});
  expect(second.nodes[0].demandCategories[1]).toMatchObject({category:'AquaIrrigation',patternId:exchange.patterns[0].id});
  expect(second.settings.patternStep).toBeCloseTo(5/60);
  expect(second.inpExtras.PATTERNS.filter(line=>line.startsWith('CUSTOM '))).toHaveLength(2);
  expect(second.inpExtras.PATTERNS[0].split(/\\s+/).slice(1)).toEqual(Array(12).fill('1'));
  expect(second.inpExtras.PATTERNS[1].split(/\\s+/).slice(1)).toEqual(Array(12).fill('1.2'));
  expect(second.nodes[0].demandPattern?.split(/\\s+/)).toHaveLength(24);
  expect(second.settings.demandPattern.split(/\\s+/)).toHaveLength(24);
  expect(second.inpExtras.PATTERNS.filter(line=>line.startsWith(exchange.patterns[0].id+' '))).toHaveLength(24);
  const shifted={...base,settings:{...base.settings,patternStart:.25}};
  expect(()=>applyHydraulicDemandExchange(shifted,exchange)).toThrow(/Pattern Start to 00:00/);
 });
 it('round-trips scheduled zone patterns and their demand-category links through EPANET INP',()=>{
  const zone=buildScheduledZoneDemands([{zoneId:'BLOCK-B',zoneName:'Block B',areaHa:1}],{date:'2026-06-01',grossVolumeM3:48},1,undefined,{ 'BLOCK-B':2 },{ 'BLOCK-B':{startTime:'22:00',endTime:'00:00',endDayOffset:1} });
  const exchange=buildHydraulicDemandExchange(zone,{ 'BLOCK-B':'J1' });
  const model:any={
   nodes:[
    {id:'R1',kind:'R',x:0,y:0,elevation:0,demand:0,head:110,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0},
    {id:'J1',kind:'J',x:100,y:0,elevation:95,demand:5,head:0,initialLevel:0,minLevel:0,maxLevel:0,diameter:0,minVolume:0}
   ],
   links:[{id:'P1',kind:'pipe',from:'R1',to:'J1',length:100,diameter:150,roughness:130,minorLoss:0,status:'Open',valveType:'PRV',setting:30,pumpCurve:'20:55'}],
   settings:{duration:24,step:1,patternStep:1,reportStep:1,reportStart:0,patternStart:0,demandPattern:'',minPressure:15,maxPressure:60,minVelocity:.3,maxVelocity:2,headloss:'H-W',demandModel:'DDA',minimumPressure:0,requiredPressure:20,pressureExponent:.5,pumpEfficiency:75,energyTariff:30,operatingHoursPerDay:12,qualityMode:'none',qualityUnits:'Chlorine',qualityStepMinutes:5,emitterExponent:.5,qualityBulkReaction:0,qualityWallReaction:0,qualityBulkOrder:1,qualityWallOrder:1,qualityTankOrder:1,tankControls:[],timeControls:[],ruleControls:[]},
   inpExtras:{}
  };
  const applied=applyHydraulicDemandExchange(model,exchange);
  const inp=toInp(applied);
  expect(inp).toContain('PATTERN TIMESTEP 0:05');
  const reopened=fromInp(inp);
  const category=reopened.nodes.find(node=>node.id==='J1')?.demandCategories?.find(item=>item.category==='AquaIrrigation');
  expect(category?.patternId).toBe(exchange.patterns[0].id);
  expect(reopened.inpExtras?.PATTERNS?.join(' ')).toContain(exchange.patterns[0].id);
  expect(reopened.settings.patternStep).toBeCloseTo(5/60);
 });
});
