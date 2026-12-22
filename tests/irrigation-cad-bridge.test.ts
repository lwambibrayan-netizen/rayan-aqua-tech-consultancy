import {describe,expect,it} from 'vitest';
import {buildIrrigationCadPipe,mergeIrrigationCadPipe,extractIrrigationPipeRuns} from '../irrigation-cad-bridge';
describe('AquaIrrigation CAD pipe bridge',()=>{
 it('creates a water-CAD pipe using explicitly supplied project coordinates',()=>{
  const p=buildIrrigationCadPipe({id:'IR-M01',description:'Irrigation main',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',start:{x:0,y:0,z:10},end:{x:30,y:40,z:9},designFlowM3h:12});
  expect(p.kind).toBe('pipe');expect(p.properties.hydraulicLengthM).toBeCloseTo(Math.sqrt(2501));expect(p.properties.planLengthM).toBe(50);expect(p.properties.service).toBe('IRRIGATION');expect(p.geometry[1].z).toBe(9);
 });
 it('rejects a partial 3D centreline when only one endpoint has elevation',()=>{
  expect(()=>buildIrrigationCadPipe({id:'P2',description:'Elevated pipe',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',start:{x:0,y:0,z:2},end:{x:10,y:0}})).toThrow(/Both pipe endpoints/);
 });
 it('replaces the same irrigation pipe tag without deleting unrelated CAD components',()=>{
  const pipe=buildIrrigationCadPipe({id:'IR-M01',description:'Main',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',start:{x:0,y:0},end:{x:10,y:0}});
  const revised=buildIrrigationCadPipe({id:'IR-M01',description:'Revised main',material:'HDPE',nominalDiameterMm:160,pressureClass:'PN16',start:{x:0,y:0},end:{x:20,y:0}});
  const other={id:'domestic-1',kind:'pipe' as const,geometry:[{x:0,y:0},{x:5,y:0}],properties:{service:'DOMESTIC'}};
  const merged=mergeIrrigationCadPipe([pipe,other],revised);
  expect(merged).toHaveLength(2);expect(merged.find(x=>x.properties.tag==='IR-M01')?.properties.nominalDiameterMm).toBe(160);
  expect(merged.some(x=>x.id==='domestic-1')).toBe(true);
 });
 it('measures a BOQ length from CAD polyline geometry when hydraulic length is absent',()=>{
  const pipe=buildIrrigationCadPipe({id:'IR-04',description:'Measured polyline',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',start:{x:0,y:0},end:{x:30,y:40}});
  const withoutHydraulicLength={...pipe,properties:{...pipe.properties,hydraulicLengthM:undefined}};
  const result=extractIrrigationPipeRuns([withoutHydraulicLength]);
  expect(result.pipeRuns[0].lengthM).toBeCloseTo(50);
 });
 it('does not overwrite an unrelated CAD entity when an irrigation ID collides',()=>{
  const irrigation=buildIrrigationCadPipe({id:'IR-03',description:'Irrigation',material:'HDPE',nominalDiameterMm:90,pressureClass:'PN10',start:{x:0,y:0},end:{x:5,y:0}});
  const unrelated={...irrigation,properties:{...irrigation.properties,service:'DOMESTIC'}};
  expect(()=>mergeIrrigationCadPipe([unrelated],irrigation)).toThrow(/already used/);
 });
 it('extracts only complete irrigation pipe records for the project BOQ',()=>{
  const first=buildIrrigationCadPipe({id:'IR-01',description:'Main line',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16',start:{x:0,y:0},end:{x:30,y:40}});
  const second=buildIrrigationCadPipe({id:'IR-02',description:'Submain',material:'uPVC',nominalDiameterMm:90,pressureClass:'PN10',start:{x:0,y:0},end:{x:0,y:25}});
  const domestic={...first,id:'D-1',properties:{...first.properties,service:'DOMESTIC',tag:'DOM-1'}};
  const extracted=extractIrrigationPipeRuns([first,second,domestic]);
  expect(extracted.pipeRuns).toHaveLength(2);
  expect(extracted.pipeRuns[0].lengthM).toBe(50);
  expect(extracted.pipeRuns[1].id).toBe('IR-02');
 });
 it('rejects missing or zero-length surveyed geometry and invalid design data',()=>{
  const base={id:'P1',description:'Pipe',material:'HDPE' as const,nominalDiameterMm:90,pressureClass:'PN10',start:{x:1,y:1},end:{x:1,y:1}};
  expect(()=>buildIrrigationCadPipe(base)).toThrow(/non-zero/);
  expect(()=>buildIrrigationCadPipe({...base,end:{x:2,y:2},nominalDiameterMm:0})).toThrow(/diameter/);
 });
});
