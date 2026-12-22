import {describe,expect,it} from 'vitest';
import {buildIrrigationCadPipe,mergeIrrigationCadPipe,extractIrrigationPipeRuns} from '../irrigation-cad-bridge';
import {createWaterComponent} from '../water-cad';
import {exportWaterNetworkToEpanet} from '../water-network-engineering';
describe('AquaIrrigation CAD pipe bridge',()=>{
 it('creates a water-CAD pipe using explicitly supplied project coordinates',()=>{
  const p=buildIrrigationCadPipe({id:'IR-M01',description:'Irrigation main',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',internalDiameterMm:90,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0,z:10},end:{x:30,y:40,z:9},designFlowM3h:12});
  expect(p.kind).toBe('pipe');expect(p.fromNodeId).toBe('J1');expect(p.toNodeId).toBe('J2');expect(p.properties.internalDiameterMm).toBe(90);expect(p.properties.roughness).toBe(130);expect(p.properties.hydraulicLengthM).toBeCloseTo(Math.sqrt(2501));expect(p.properties.planLengthM).toBe(50);expect(p.properties.service).toBe('IRRIGATION');expect(p.geometry[1].z).toBe(9);
 });
 it('rejects a partial 3D centreline when only one endpoint has elevation',()=>{
  expect(()=>buildIrrigationCadPipe({id:'P2',description:'Elevated pipe',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0,z:2},end:{x:10,y:0}})).toThrow(/Both pipe endpoints/);
 });
 it('replaces the same irrigation pipe tag without deleting unrelated CAD components',()=>{
  const pipe=buildIrrigationCadPipe({id:'IR-M01',description:'Main',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',internalDiameterMm:90,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:10,y:0}});
  const revised=buildIrrigationCadPipe({id:'IR-M01',description:'Revised main',material:'HDPE',nominalDiameterMm:160,pressureClass:'PN16',internalDiameterMm:90,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:20,y:0}});
  const domesticBase=buildIrrigationCadPipe({id:'DOM-01',description:'Domestic main',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',internalDiameterMm:90,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:5,y:0}});
  const other={...domesticBase,id:'domestic-1',properties:{...domesticBase.properties,service:'DOMESTIC' as const}};
  const merged=mergeIrrigationCadPipe([pipe,other],revised);
  expect(merged).toHaveLength(2);expect(merged.find(x=>x.properties.tag==='IR-M01')?.properties.nominalDiameterMm).toBe(160);
  expect(merged.some(x=>x.id==='domestic-1')).toBe(true);
 });
 it('measures a BOQ length from CAD polyline geometry when hydraulic length is absent',()=>{
  const pipe=buildIrrigationCadPipe({id:'IR-04',description:'Measured polyline',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:30,y:40}});
  const withoutHydraulicLength={...pipe,properties:{...pipe.properties,hydraulicLengthM:undefined}};
  const result=extractIrrigationPipeRuns([withoutHydraulicLength]);
  expect(result.pipeRuns[0].lengthM).toBeCloseTo(50);
 });
 it('does not overwrite an unrelated CAD entity when an irrigation ID collides',()=>{
  const irrigation=buildIrrigationCadPipe({id:'IR-03',description:'Irrigation',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:5,y:0}});
  const unrelated={...irrigation,properties:{...irrigation.properties,service:'DOMESTIC'}};
  expect(()=>mergeIrrigationCadPipe([unrelated],irrigation)).toThrow(/already used/);
 });
 it('extracts irrigation valves, pumps and tanks into BOQ schedules',()=>{
  const pipe=buildIrrigationCadPipe({id:'IR-05',description:'Reference pipe',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:5,y:0}});
  const valve={...pipe,id:'V-01',kind:'valve' as const,properties:{...pipe.properties,tag:'V-01',description:'Isolation valve',valveType:'gate' as const}};
  const pump={...pipe,id:'P-01',kind:'pump' as const,properties:{...pipe.properties,tag:'P-01',description:'Irrigation pump',pumpDutyFlowM3h:20,pumpDutyHeadM:35}};
  const tank={...pipe,id:'T-01',kind:'tank' as const,properties:{...pipe.properties,tag:'T-01',description:'Storage tank',tankCapacityM3:500}};
  const extracted=extractIrrigationPipeRuns([valve,pump,tank]);
  expect(extracted.fittings).toHaveLength(1);expect(extracted.equipment).toHaveLength(2);
  expect(extracted.equipment[0].description).toContain('20 m³/h');
 });
 it('extracts only complete irrigation pipe records for the project BOQ',()=>{
  const first=buildIrrigationCadPipe({id:'IR-01',description:'Main line',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',internalDiameterMm:90,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:30,y:40}});
  const second=buildIrrigationCadPipe({id:'IR-02',description:'Submain',material:'uPVC',nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:0,y:25}});
  const domestic={...first,id:'D-1',properties:{...first.properties,service:'DOMESTIC',tag:'DOM-1'}};
  const extracted=extractIrrigationPipeRuns([first,second,domestic]);
  expect(extracted.pipeRuns).toHaveLength(2);
  expect(extracted.pipeRuns[0].lengthM).toBe(50);
  expect(extracted.pipeRuns[1].id).toBe('IR-02');
 });
 it('exports a saved irrigation CAD pipe as a connected EPANET link',()=>{
  const upstream=createWaterComponent('junction','J1',0,0),downstream=createWaterComponent('junction','J2',50,0);
  upstream.properties.hydraulicElevationM=10;downstream.properties.hydraulicElevationM=9;
  const pipe=buildIrrigationCadPipe({id:'IR-EPANET',description:'Irrigation main',material:'HDPE',nominalDiameterMm:110,internalDiameterMm:90,roughness:130,pressureClass:'PN16',fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:50,y:0}});
  const exported=exportWaterNetworkToEpanet({schemaVersion:1,units:'m',verticalDatum:'Project datum',components:[upstream,downstream,pipe]});
  expect(exported.input).toContain('irrigation-IR-EPANET J1 J2 50 90 130 0 OPEN');
  expect(exported.warnings.some(w=>w.includes('Pipe irrigation-IR-EPANET omitted'))).toBe(false);
 });
 it('requires valid hydraulic node endpoints and a physical internal diameter',()=>{
  const base={id:'P3',description:'Pipe',material:'HDPE' as const,nominalDiameterMm:90,internalDiameterMm:95,roughness:130,pressureClass:'PN10',fromNodeId:'J1',toNodeId:'J2',start:{x:0,y:0},end:{x:5,y:0}};
  expect(()=>buildIrrigationCadPipe(base)).toThrow(/Internal diameter/);
  expect(()=>buildIrrigationCadPipe({...base,internalDiameterMm:75,toNodeId:'J1'})).toThrow(/two different/);
 });
 it('rejects missing or zero-length surveyed geometry and invalid design data',()=>{
  const base={id:'P1',description:'Pipe',material:'HDPE' as const,nominalDiameterMm:90,pressureClass:'PN10',internalDiameterMm:75,roughness:130,fromNodeId:'J1',toNodeId:'J2',start:{x:1,y:1},end:{x:1,y:1}};
  expect(()=>buildIrrigationCadPipe(base)).toThrow(/non-zero/);
  expect(()=>buildIrrigationCadPipe({...base,end:{x:2,y:2},nominalDiameterMm:0})).toThrow(/diameter/);
 });
});
