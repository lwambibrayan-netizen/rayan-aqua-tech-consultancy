import {describe,expect,it,vi} from 'vitest';
import {applyCalibrationFactorToInp,runEpanetCalibrationSweep} from '../water-epanet-calibration-sweep';
import type {FieldObservation} from '../water-model-calibration';
import { runEpanetHydraulicSimulation } from '../water-epanet-runner';
const start='2026-01-01T00:00:00Z';
const inp='[JUNCTIONS]\nJ1 0 10\nJ2 0 5\n[DEMANDS]\nJ1 2 PAT1\n[RESERVOIRS]\nR1 100\n[PIPES]\nP1 R1 J1 100 150 100 0 OPEN\nP2 J1 J2 100 100 90 0 OPEN\n[OPTIONS]\nUNITS LPS\n[TIMES]\nDURATION 1:00\nHYDRAULIC TIMESTEP 1:00\n[END]';
const observation:FieldObservation={observedAt:start,elementId:'J1',metric:'pressureM',value:38,unit:'m'};
describe('M6 solver-backed parameter calibration sweep',()=>{
 it('scales junction and additional demand values without changing other sections',()=>{
  const adjusted=applyCalibrationFactorToInp(inp,'demandMultiplier',1.2);
  expect(adjusted).toContain('J1 0 12');
  expect(adjusted).toContain('J2 0 6');
  expect(adjusted).toContain('J1 2.4 PAT1');
  expect(adjusted).toContain('P1 R1 J1 100 150 100 0 OPEN');
 });
 it('scales only the selected pipe roughness',()=>{
  const adjusted=applyCalibrationFactorToInp(inp,'pipeRoughnessMultiplier',0.9,'P2');
  expect(adjusted).toContain('P1 R1 J1 100 150 100 0 OPEN');
  expect(adjusted).toContain('P2 J1 J2 100 100 81 0 OPEN');
 });
 it('re-runs EPANET candidates and recommends the factor with lowest observed-pressure RMSE',async()=>{
  const simulator=vi.fn(async(input:string)=>{const demand=Number(input.match(/J1\s+0\s+([\d.]+)/)?.[1]??10);const pressure=50-demand;return {engine:'test-epanet',report:'',results:[
   {timeSeconds:0,nodes:[{id:'J1',pressureM:pressure}],links:[]},
   {timeSeconds:3600,nodes:[{id:'J1',pressureM:pressure}],links:[]}
  ]};});
  const result=await runEpanetCalibrationSweep(inp,[observation],{parameter:'demandMultiplier',metric:'pressureM',candidateFactors:[1,1.2,0.8],simulationStart:start},simulator);
  expect(simulator).toHaveBeenCalledTimes(3);
  expect(result.recommendedFactor).toBe(1.2);
  expect(result.candidates.find(item=>item.factor===1.2)?.rmse).toBe(0);
 });
 it('keeps failed or unmatched candidates visible and rejects invalid targets',async()=>{
  const missingTarget=await runEpanetCalibrationSweep(inp,[observation],{parameter:'pipeRoughnessMultiplier',metric:'pressureM',candidateFactors:[1],simulationStart:start});
  expect(missingTarget.recommendedFactor).toBeNull();
  expect(missingTarget.candidates[0].issue).toContain('Select a target pipe');
  await expect(runEpanetCalibrationSweep(inp,[observation],{parameter:'demandMultiplier',metric:'pressureM',candidateFactors:[0],simulationStart:start})).rejects.toThrow(/positive finite/);
 });
});
it('calibrates a candidate against a real OWA-EPANET hydraulic result',async()=>{
 const realInput=[
  '[JUNCTIONS]','J1 0 5','[RESERVOIRS]','R1 100',
  '[PIPES]','P1 R1 J1 100 150 100 0 OPEN',
  '[OPTIONS]','UNITS LPS','[TIMES]','DURATION 1:00','HYDRAULIC TIMESTEP 1:00','[END]'
 ].join('\n');
 const baseline=await runEpanetHydraulicSimulation(realInput);
 const pressure=baseline.results[0].nodes.find(node=>node.id==='J1')?.pressureM;
 expect(typeof pressure).toBe('number');
 const field:FieldObservation={observedAt:start,elementId:'J1',metric:'pressureM',value:pressure!,unit:'m'};
 const result=await runEpanetCalibrationSweep(realInput,[field],{parameter:'demandMultiplier',metric:'pressureM',candidateFactors:[1],simulationStart:start});
 expect(result.recommendedFactor).toBe(1);
 expect(result.candidates[0].rmse).toBe(0);
 expect(result.engine).toContain('OWA-EPANET');
});
