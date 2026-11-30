import { describe, expect, it } from 'vitest';
import { createWaterComponent, type WaterCadDocument } from '../water-cad';
import { sampleTerrainElevation, sampleGroundProfile, samplePipeCentrelineElevation, applyTerrainToPipe, buildTerrainAwarePipeProfile, buildTerrainIssues, type TerrainGrid } from '../water-terrain-engineering';
import { epanetSimulationToHydraulicSeries, importEpanetInp, mergeEpanetRoundTrip } from '../water-epanet-bridge';
import { exportWaterNetworkToEpanet, type NetworkDocument } from '../water-network-engineering';
import { buildHydraulicOverlay } from '../water-hydraulic-overlays';

const terrain:TerrainGrid={width:3,height:3,originX:0,originY:0,cellSizeX:10,cellSizeY:10,elevationsM:[100,101,102,99,100,101,98,99,100],crs:'LOCAL',verticalDatum:'Project datum'};
describe('terrain-aware water engineering',()=>{
 it('bilinearly samples terrain and rejects outside/no-data samples',()=>{
  expect(sampleTerrainElevation(terrain,5,5)).toBeCloseTo(100);
  expect(sampleTerrainElevation(terrain,-1,0)).toBeNull();
  expect(()=>sampleTerrainElevation({...terrain,elevationsM:[null,...terrain.elevationsM.slice(1)]},1,1)).not.toThrow();
  expect(sampleTerrainElevation({...terrain,elevationsM:[100,null,...terrain.elevationsM.slice(2)]},0,0)).toBe(100);
 });
 it('samples a route ground profile at regular chainages',()=>{
  const profile=sampleGroundProfile(terrain,[{x:0,y:0},{x:20,y:0}],5);
  expect(profile.map(p=>p.chainageM)).toEqual([0,5,10,15,20]);
  expect(profile[2].groundLevelM).toBe(101);
  const corner=sampleGroundProfile(terrain,[{x:0,y:0},{x:10,y:0},{x:10,y:10}],5);
  expect(corner.find(point=>point.chainageM===10)).toMatchObject({x:10,y:0});
 });
 it('derives the 3D pipe centreline below the DEM surface using crown cover and pipe OD',()=>{
  const pipe=createWaterComponent('pipe','P-3',0,0);
  expect(samplePipeCentrelineElevation(pipe,{x:0,y:0},terrain,1.2)).toBeCloseTo(98.745);
  expect(samplePipeCentrelineElevation(pipe,{x:40,y:0},terrain,1.2)).toBeNull();
 });
 it('routes a pipe below sampled terrain using crown cover and pipe OD',()=>{
  const pipe=createWaterComponent('pipe','P-1',0,0);
  pipe.geometry=[{x:0,y:0},{x:20,y:0}];
  const routed=applyTerrainToPipe(pipe,terrain,1.2);
  expect(routed.geometry[0].groundLevelM).toBe(100);
  expect(routed.geometry[0].invertLevelM).toBeCloseTo(98.69);
  expect(routed.geometry[0].z).toBeCloseTo(98.745);
  expect(routed.properties.coverDepthM).toBe(1.2);
  expect(buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'test',components:[routed]})).toHaveLength(0);
 });
 it('interpolates pipe invert and crown profiles through surveyed intermediate vertices',()=>{
  const pipe=createWaterComponent('pipe','PROFILE-1',0,0);
  pipe.properties.externalDiameterMm=110;
  pipe.properties.invertInletM=98.5;pipe.properties.invertOutletM=96.5;
  pipe.geometry=[{x:0,y:0,invertLevelM:98.5},{x:10,y:0,invertLevelM:97.5},{x:20,y:0,invertLevelM:96.5}];
  const profile=buildTerrainAwarePipeProfile(pipe,terrain,5);
  expect(profile.find(point=>point.chainageM===10)?.invertLevelM).toBeCloseTo(97.5);
  expect(profile.find(point=>point.chainageM===10)?.crownLevelM).toBeCloseTo(97.61);
 });
 it('reports insufficient cover and above-ground conflicts',()=>{
  const pipe=createWaterComponent('pipe','P-2',0,0);
  pipe.geometry=[{x:0,y:0,groundLevelM:100,invertLevelM:99.95},{x:10,y:0,groundLevelM:100,invertLevelM:98}];
  const issues=buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'test',components:[pipe]});
  expect(issues.some(i=>i.code==='PIPE_ABOVE_GROUND')).toBe(true);
 });
});
describe('EPANET bridge and drawing result overlay',()=>{
 const inp=`[JUNCTIONS]
J1 100 2
J2 98 0
[RESERVOIRS]
R1 110
[PIPES]
P1 R1 J1 125 150 140 0.2 OPEN
P2 J1 J2 80 100 130 0 OPEN
[OPTIONS]
UNITS LPS
[COORDINATES]
R1 0 0
J1 100 0
J2 180 0
[END]`;
 it('round-trips a CAD hydraulic network through EPANET INP with node elevations, pipe properties and stable IDs',()=>{
  const reservoir=createWaterComponent('reservoir','RES-01',0,0);
  reservoir.properties.hydraulicHeadM=112;
  const junction=createWaterComponent('junction','JUNC-01',100,0);
  junction.properties.hydraulicElevationM=91.5;
  junction.properties.flowM3h=36;
  const pipe=createWaterComponent('pipe','MAIN-01',0,0);
  pipe.geometry=[{x:0,y:0},{x:45,y:12},{x:100,y:0}];
  pipe.fromNodeId='RES-01';pipe.toNodeId='JUNC-01';
  pipe.properties.internalDiameterMm=200;pipe.properties.hydraulicLengthM=110;pipe.properties.roughness=140;
  const cad:NetworkDocument={schemaVersion:1,units:'m',verticalDatum:'AHD',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[reservoir,junction,pipe]};
  const exported=exportWaterNetworkToEpanet(cad);
  expect(exported.warnings.filter(w=>w.includes('omitted'))).toHaveLength(0);
  const imported=importEpanetInp(exported.input,'AHD').document;
  expect(imported.components.find(c=>c.id==='RES-01')?.properties.hydraulicHeadM).toBe(112);
  expect(imported.components.find(c=>c.id==='JUNC-01')?.properties.hydraulicElevationM).toBe(91.5);
  expect(imported.components.find(c=>c.id==='JUNC-01')?.properties.flowM3h).toBe(36);
  expect(imported.components.find(c=>c.id==='MAIN-01')?.properties.hydraulicLengthM).toBe(110);
  expect(imported.components.find(c=>c.id==='MAIN-01')?.properties.internalDiameterMm).toBe(200);
  expect(imported.components.find(c=>c.id==='MAIN-01')?.geometry).toHaveLength(3);
 });
 it('imports nodes and links while preserving elevations, geometry and hydraulic lengths',()=>{
  const result=importEpanetInp(inp,'AHD');
  const p=result.document.components.find(c=>c.id==='P1')!;
  expect(result.document.components.find(c=>c.id==='J1')?.properties.hydraulicElevationM).toBe(100);
  expect(result.document.components.find(c=>c.id==='R1')?.properties.hydraulicElevationM).toBeUndefined();
  expect(result.document.components.find(c=>c.id==='R1')?.properties.hydraulicHeadM).toBe(110);
  expect(result.document.verticalDatum).toBe('AHD');
  expect(p.properties.hydraulicLengthM).toBe(125);
  expect(p.properties.internalDiameterMm).toBe(150);
  expect(p.properties.externalDiameterMm).toBeUndefined();
  expect(p.geometry[1].x).toBe(100);
  expect(result.warnings.some(w=>w.includes('no guaranteed CRS'))).toBe(true);
 });
 it('retains EPANET multi-point pump curves and physical endpoint ports',()=>{
  const model=`[JUNCTIONS]
J1 100 0
[RESERVOIRS]
R1 110
[PUMPS]
PU1 R1 J1 HEAD PC1
[CURVES]
PC1 0 50
PC1 5 40
[STATUS]
PU1 CLOSED
V1 CLOSED
[COORDINATES]
R1 0 0
J1 10 0
[END]`;
  const result=importEpanetInp(model);
  const pump=result.document.components.find(c=>c.id==='PU1')!;
  expect(pump.properties.pumpCurvePoints).toHaveLength(2);
  expect(pump.properties.pumpCurvePoints?.[1].flowM3h).toBeCloseTo(18);
  expect(pump.customPorts?.map(p=>p.point.x)).toEqual([0,10]);
 });
 it('converts US customary EPANET units into project metres and metric diameters',()=>{
  const model=`[JUNCTIONS]
J1 100 10
[RESERVOIRS]
R1 200
[TANKS]
TK1 100 10 2 20 10 1000
[PIPES]
P1 R1 J1 100 4 100 0 OPEN
[OPTIONS]
UNITS GPM
[COORDINATES]
R1 0 0
J1 100 0
[END]`;
  const result=importEpanetInp(model);
  const junction=result.document.components.find(c=>c.id==='J1')!;
  const pipe=result.document.components.find(c=>c.id==='P1')!;
  expect(junction.properties.hydraulicElevationM).toBeCloseTo(30.48);
  expect(junction.properties.flowM3h).toBeCloseTo(2.271247);
  expect(pipe.properties.hydraulicLengthM).toBeCloseTo(30.48);
  expect(pipe.properties.internalDiameterMm).toBeCloseTo(101.6);
  expect(result.document.components.find(c=>c.id==='R1')?.properties.hydraulicHeadM).toBeCloseTo(60.96);
  expect(result.document.components.find(c=>c.id==='TK1')?.properties.tankOperatingLevelM).toBeCloseTo(3.048);
  expect(result.document.components.find(c=>c.id==='TK1')?.properties.tankMinVolumeM3).toBeCloseTo(28.3168);
 });
 it('retains time patterns used by junction demand and pump speed',()=>{
  const model=`[JUNCTIONS]
J1 100 1 PAT1
[RESERVOIRS]
R1 110
[PUMPS]
PU1 R1 J1 HEAD PC1 SPEED 1.1 PATTERN PAT1
[VALVES]
V1 R1 J1 100 PRV 25 0.4
[PATTERNS]
PAT1 1 2 3
[CURVES]
PC1 0 50
PC1 5 40
[STATUS]
PU1 CLOSED
[COORDINATES]
R1 0 0
J1 10 0
[END]`;
  const result=importEpanetInp(model);
  expect(result.document.epanetPatterns?.[0].multipliers).toEqual([1,2,3]);
  expect(result.document.components.find(c=>c.id==='J1')?.properties.demandPatternId).toBe('PAT1');
  expect(result.document.components.find(c=>c.id==='PU1')?.properties.pumpSpeedPattern).toBe('PAT1');
  expect(result.document.components.find(c=>c.id==='PU1')?.properties.pumpSpeedMultiplier).toBeCloseTo(1.1);
  expect(result.document.components.find(c=>c.id==='PU1')?.properties.initialStatus).toBe('CLOSED');
  expect(result.document.components.find(c=>c.id==='V1')?.properties.valveSetting).toBe(25);
  expect(result.document.components.find(c=>c.id==='V1')?.properties.minorLossCoefficient).toBeCloseTo(0.4);
  expect(result.document.components.find(c=>c.id==='V1')?.properties.initialStatus).toBe('OPEN');
  expect(exportWaterNetworkToEpanet(result.document).input).toContain('PU1 CLOSED');
  expect(exportWaterNetworkToEpanet(result.document).input).toContain('V1 R1 J1 100 PRV 25 0.4');
  expect(exportWaterNetworkToEpanet(result.document).input).toContain('V1 OPEN');
  expect(exportWaterNetworkToEpanet(result.document).input).toContain('SPEED 1.1 PATTERN PAT1');
 });
 it('round-trips pipe vertices, additional demands, emitters, solver options and simulation times',()=>{
  const model=`[JUNCTIONS]
J1 100 2 PAT1
[RESERVOIRS]
R1 110
[PIPES]
P1 R1 J1 125 150 140 0.2 OPEN
[DEMANDS]
J1 1.5 PAT1
[EMITTERS]
J1 0.5
[VERTICES]
P1 50 10
[OPTIONS]
UNITS LPS
HEADLOSS D-W
SPECIFIC GRAVITY 1.02
VISCOSITY 1.1
TRIALS 60
ACCURACY 0.0001
[STATUS]
P1 CLOSED
[TIMES]
DURATION 12:00
HYDRAULIC TIMESTEP 0:30
PATTERN TIMESTEP 1:00
PATTERN START 0:30
REPORT TIMESTEP 0:15
REPORT START 0:05
[COORDINATES]
R1 0 0
J1 100 0
[PATTERNS]
PAT1 1 1.2
[END]`;
  const imported=importEpanetInp(model);
  const pipe=imported.document.components.find(c=>c.id==='P1')!;
  const junction=imported.document.components.find(c=>c.id==='J1')!;
  expect(pipe.geometry).toHaveLength(3);
  expect(pipe.geometry[1]).toEqual({x:50,y:10});
  expect(junction.properties.additionalDemands?.[0].flowM3h).toBeCloseTo(5.4);
  expect(junction.properties.emitterCoefficient).toBeCloseTo(0.5);
  expect(pipe.properties.initialStatus).toBe('CLOSED');
  expect(imported.document.epanetTimes?.durationSeconds).toBe(43200);
  expect(imported.document.epanetTimes?.hydraulicStepSeconds).toBe(1800);
  expect(imported.document.epanetTimes?.patternStartSeconds).toBe(1800);
  expect(imported.document.epanetTimes?.reportStepSeconds).toBe(900);
  expect(imported.document.epanetTimes?.reportStartSeconds).toBe(300);
  const exported=exportWaterNetworkToEpanet(imported.document).input;
  expect(exported).toContain('HEADLOSS D-W');
  expect(exported).toContain('DURATION 12:00');
  expect(exported).toContain('P1 50 10');
  expect(exported).toContain('P1 R1 J1 125 150 140 0.2 CLOSED');
  expect(exported).toContain('J1 1.5 PAT1');
  expect(exported).toContain('J1 0.5');
 });
 it('merges an EPANET round trip while preserving CAD fittings, OD and matching surveyed levels',()=>{
  const basePipe=createWaterComponent('pipe','P1',0,0);
  basePipe.geometry=[{x:0,y:0,z:100,groundLevelM:101,invertLevelM:99},{x:50,y:10,z:99.5,groundLevelM:100.5,invertLevelM:99.0},{x:100,y:0,z:99,groundLevelM:100,invertLevelM:98.5}];
  basePipe.fromNodeId='R1';basePipe.toNodeId='J1';basePipe.properties.externalDiameterMm=110;
  const reservoir=createWaterComponent('reservoir','R1',0,0);
  const junction=createWaterComponent('junction','J1',100,0);
  const bend=createWaterComponent('bend','BEND-1',50,10);
  const base:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'AHD',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[basePipe,reservoir,junction,bend]};
  const imported=importEpanetInp(`[JUNCTIONS]
J1 99 1
[RESERVOIRS]
R1 100
[PIPES]
P1 R1 J1 125 100 140 0 OPEN
[VERTICES]
P1 50 10
[COORDINATES]
R1 0 0
J1 100 0
[END]`,'AHD');
  const merged=mergeEpanetRoundTrip(base,imported.document);
  const pipe=merged.components.find(c=>c.id==='P1')!;
  expect(merged.components.some(c=>c.id==='BEND-1')).toBe(true);
  expect(merged.connections).toHaveLength(2);
  expect(pipe.properties.externalDiameterMm).toBe(110);
  expect(pipe.properties.internalDiameterMm).toBe(100);
  expect(pipe.geometry[1].invertLevelM).toBe(99);
  expect(merged.horizontalCrs).toBe('EPSG:32737');
  expect(merged.verticalDatum).toBe('AHD');
 });
 it('retains the CAD project CRS when a generated EPANET junction maps to a pipe connection port',()=>{
  const r1=createWaterComponent('reservoir','R1',0,0),r2=createWaterComponent('reservoir','R2',20,0);
  const first=createWaterComponent('pipe','PIPE-A',0,0),second=createWaterComponent('pipe','PIPE-B',10,0);
  first.geometry=[{x:0,y:0},{x:10,y:0}];first.fromNodeId='R1';first.properties.internalDiameterMm=100;
  second.geometry=[{x:10,y:0},{x:20,y:0}];second.toNodeId='R2';second.properties.internalDiameterMm=100;
  const base:NetworkDocument={schemaVersion:1,units:'m',verticalDatum:'AHD',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[r1,r2,first,second],connections:[{id:'JOIN',aPortId:'PIPE-A:P2',bPortId:'PIPE-B:P1'}]};
  const exported=exportWaterNetworkToEpanet(base);
  const generated=exported.idMap.find(item=>item.kind==='node'&&item.epanetId.startsWith('N_'))!;
  expect(generated.cadId).toBe('PIPE-A');
  const imported=importEpanetInp(exported.input,'AHD').document;
  const merged=mergeEpanetRoundTrip(base,imported,exported.idMap);
  expect(merged.horizontalCrs).toBe('EPSG:32737');
  expect(merged.horizontalUnits).toBe('m');
  expect(merged.verticalDatum).toBe('AHD');
 });
 it('warns when EPANET coordinates are absent rather than pretending the layout is surveyed',()=>{
  const result=importEpanetInp('[JUNCTIONS]\nJ1 10 1\n[RESERVOIRS]\nR1 20\n[PIPES]\nP1 R1 J1 50 100 130 0 OPEN\n[END]');
  expect(result.warnings.some(w=>w.includes('Synthetic layout positions'))).toBe(true);
 });
 it('preserves seconds in EPANET simulation time settings',()=>{
  const document:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'test',components:[],epanetTimes:{durationSeconds:3665,hydraulicStepSeconds:905,patternStepSeconds:75,patternStartSeconds:35,reportStepSeconds:125,reportStartSeconds:5}};
  const input=exportWaterNetworkToEpanet(document).input;
  expect(input).toContain('DURATION 1:01:05');
  expect(input).toContain('HYDRAULIC TIMESTEP 0:15:05');
  expect(input).toContain('PATTERN TIMESTEP 0:01:15');
  expect(input).toContain('PATTERN START 0:00:35');
  expect(input).toContain('REPORT TIMESTEP 0:02:05');
  expect(input).toContain('REPORT START 0:00:05');
 });
 it('maps generated EPANET junctions back to their CAD connection object',()=>{
  const first=createWaterComponent('pipe','PIPE-A',0,0);first.geometry=[{x:0,y:0},{x:10,y:0}];first.properties.internalDiameterMm=100;
  const second=createWaterComponent('pipe','PIPE-B',10,0);second.geometry=[{x:10,y:0},{x:20,y:0}];second.properties.internalDiameterMm=100;
  const network:NetworkDocument={schemaVersion:1,units:'m',verticalDatum:'test',components:[first,second],connections:[{id:'JOIN-1',aPortId:'PIPE-A:P2',bPortId:'PIPE-B:P1'}]};
  const exported=exportWaterNetworkToEpanet(network);
  expect(exported.idMap.some(item=>item.kind==='node'&&item.cadId==='PIPE-A'&&item.epanetId.startsWith('N_'))).toBe(true);
 });
 it('converts saved EPANET snapshots into CAD overlay frames with exact timestep and hydraulic values',()=>{
  const frames=epanetSimulationToHydraulicSeries({simulationHours:2,snapshots:[
   {timeHours:0,nodes:[{id:'J1',pressure:24}],links:[{id:'P1',kind:'pipe',flow:12,velocity:0.95,headloss:2.1,status:'Open'}]},
   {timeHours:1,nodes:[{id:'J1',pressure:21}],links:[{id:'P1',kind:'pipe',flow:15,velocity:1.19,headloss:3.2,status:'Open'}]}
  ]});
  expect(frames).toHaveLength(2);
  expect(frames[1].timeSeconds).toBe(3600);
  expect(frames[1].nodes[0]).toMatchObject({id:'J1',pressureM:21});
  expect(frames[1].links[0]).toMatchObject({id:'P1',flowLps:15,velocityMs:1.19,headlossM:3.2,status:'Open'});
 });
 it('falls back to final EPANET results when saved snapshots are absent',()=>{
  const frames=epanetSimulationToHydraulicSeries({simulationHours:3,nodes:[{id:'J1',pressure:18,head:118}],links:[{id:'P1',flow:8,velocity:.64,headloss:1.5,status:'Open'}]});
  expect(frames).toHaveLength(1);
  expect(frames[0].timeSeconds).toBe(10800);
  expect(frames[0].nodes[0].headM).toBe(118);
  expect(frames[0].links[0].velocityMs).toBe(.64);
 });
 it('maps simulation results to CAD IDs and highlights threshold violations',()=>{
  const document:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'test',components:[createWaterComponent('junction','J1',0,0),createWaterComponent('pipe','P1',0,0)]};
  const overlay=buildHydraulicOverlay(document,{timeSeconds:3600,nodes:[{id:'J1',pressureM:4}],links:[{id:'P1',flowLps:12,velocityMs:2.8,headlossM:5}]},'velocityMs',{maximum:2});
  expect(overlay.items[0].componentId).toBe('P1');
  expect(overlay.items[0].severity).toBe('critical');
  expect(overlay.timeSeconds).toBe(3600);
  const flow=buildHydraulicOverlay(document,{timeSeconds:0,nodes:[],links:[{id:'P1',flowLps:-4}]},'flowLps');
  expect(flow.items[0].direction).toBe('reverse');
 });
 it('preserves the project pipe catalogue when hydraulic data is merged back from EPANET',()=>{
  const pipe=createWaterComponent('pipe','P1',0,0);
  const reservoir=createWaterComponent('reservoir','R1',0,0);
  const junction=createWaterComponent('junction','J1',10,0);
  const base:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'AHD',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[pipe,reservoir,junction],pipeCatalogue:[{id:'HDPE-110',name:'HDPE 110 SDR11',manufacturer:'Supplier',material:'HDPE',nominalDiameterMm:110,internalDiameterMm:90,externalDiameterMm:110,pressureClass:'PN16',roughness:140,sourceReference:'Supplier datasheet rev 1',verified:false}],componentCatalogue:[{id:'PRV-110',name:'PRV DN110',kind:'valve',manufacturer:'Supplier',sourceReference:'PRV datasheet rev 2',verified:true,properties:{valveType:'PRV',valveSetting:3,nominalDiameterMm:110,pressureClass:'PN16'}}]};
  const imported=importEpanetInp('[JUNCTIONS]\\nJ1 10 1\\n[RESERVOIRS]\\nR1 20\\n[PIPES]\\nP1 R1 J1 10 90 140 0 OPEN\\n[COORDINATES]\\nR1 0 0\\nJ1 10 0\\n[END]').document;
  const merged=mergeEpanetRoundTrip(base,imported);
  expect(merged.pipeCatalogue).toEqual(base.pipeCatalogue);
  expect(merged.componentCatalogue).toEqual(base.componentCatalogue);
 });

});
