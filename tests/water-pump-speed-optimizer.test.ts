import {describe,expect,it,vi} from 'vitest';
import {runEpanetPumpSpeedSweep,setEpanetPumpSpeed} from '../water-pump-speed-optimizer';
import type {HydraulicResults} from '../water-epanet-bridge';
const inp='[JUNCTIONS]\nJ1 0 10\n[RESERVOIRS]\nR1 100\n[PUMPS]\nPU1 R1 J1 HEAD PC1\n[CURVES]\nPC1 0 100\nPC1 10 90\nPC1 20 60\n[OPTIONS]\nUNITS LPS\n[TIMES]\nDURATION 1:00\nHYDRAULIC TIMESTEP 1:00\n[END]';
const fake=(speed:number)=>async(_input:string)=>({engine:'test-epanet',report:'',results:[
 {timeSeconds:0,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:10+speed*20,headM:110+speed*20,demandLps:10}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-20,status:'OPEN' as const}]},
 {timeSeconds:3600,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:10+speed*20,headM:110+speed*20,demandLps:10}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-20,status:'OPEN' as const}]}
] as HydraulicResults[]});
describe('M5 EPANET pump-speed optimisation',()=>{
 it('sets or replaces a SPEED token without damaging other pump fields',()=>{
  expect(setEpanetPumpSpeed(inp,'PU1',0.85)).toContain('PU1 R1 J1 HEAD PC1 SPEED 0.85');
  expect(setEpanetPumpSpeed(inp.replace('HEAD PC1','HEAD PC1 SPEED 0.7'),'PU1',1.1)).toContain('HEAD PC1 SPEED 1.1');
  expect(setEpanetPumpSpeed(inp.replace('HEAD PC1','HEAD PC1 PATTERN PUMP-PAT'),'PU1',0.9)).toContain('HEAD PC1 SPEED 0.9 PATTERN PUMP-PAT');
 });
 it('re-runs EPANET for every candidate and selects the lowest-cost feasible speed',async()=>{
  const simulator=vi.fn(async(input:string)=>{const match=input.match(/SPEED\s+([\d.]+)/i);return fake(Number(match?.[1]??1))(input);});
  const result=await runEpanetPumpSpeedSweep(inp,{pumpId:'PU1',speedCandidates:[1,0.8],pumpEfficiencyPct:75,tariffKshPerKwh:20,minimumPressureM:20,maximumVelocityMs:2},simulator);
  expect(simulator).toHaveBeenCalledTimes(2);
  expect(result.candidates).toHaveLength(2);
  expect(result.recommendedSpeed).toBe(0.8);
  expect(result.candidates[0].deliveredVolumeM3).toBeCloseTo(36);
  expect(result.candidates[0].engine).toBe('test-epanet');
 });
 it('counts energy from every operating pump in the station, not only the tuned pump',async()=>{
  const twoPumpInput=inp.replace('PU1 R1 J1 HEAD PC1','PU1 R1 J1 HEAD PC1\nPU2 R1 J1 HEAD PC1');
  const simulator=async()=>({engine:'test-epanet',report:'',results:[
   {timeSeconds:0,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:30,headM:130,demandLps:10}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const},{id:'PU2',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const}]},
   {timeSeconds:3600,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:30,headM:130,demandLps:10}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const},{id:'PU2',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const}]}
  ] as HydraulicResults[]});
  const result=await runEpanetPumpSpeedSweep(twoPumpInput,{pumpId:'PU1',speedCandidates:[1],pumpEfficiencyPct:75,tariffKshPerKwh:10,minimumPressureM:20,maximumVelocityMs:2},simulator);
  expect(result.candidates[0].energyKwh).toBeCloseTo(2*0.00981*10*30/0.75);
 });
 it('keeps hydraulically infeasible candidates but never recommends them',async()=>{
  const result=await runEpanetPumpSpeedSweep(inp,{pumpId:'PU1',speedCandidates:[0.4,1],pumpEfficiencyPct:75,tariffKshPerKwh:20,minimumPressureM:20,maximumVelocityMs:2},async input=>{const speed=Number(input.match(/SPEED\s+([\d.]+)/i)?.[1]??1);return fake(speed)(input);});
  expect(result.candidates.find(candidate=>candidate.speed===0.4)?.feasible).toBe(false);
  expect(result.recommendedSpeed).toBe(1);
 });
 it('runs each candidate through the real OWA-EPANET engine',async()=>{
  const realInput='[JUNCTIONS]\nJ1 0 10\n[RESERVOIRS]\nR1 100\n[PUMPS]\nPU1 R1 J1 HEAD PC1\n[CURVES]\nPC1 0 100\nPC1 10 90\nPC1 20 60\n[OPTIONS]\nUNITS LPS\n[TIMES]\nDURATION 1:00\nHYDRAULIC TIMESTEP 1:00\n[END]';
  const result=await runEpanetPumpSpeedSweep(realInput,{pumpId:'PU1',speedCandidates:[1],pumpEfficiencyPct:75,tariffKshPerKwh:20,minimumPressureM:0,maximumVelocityMs:10});
  expect(result.engine).toContain('OWA-EPANET');
  expect(result.candidates[0].energyKwh).toBeGreaterThan(0);
  expect(result.candidates[0].deliveredVolumeM3).toBeGreaterThan(0);
 });
 it('rejects pump speeds that drive a tank outside its configured level limits',async()=>{
  const tankInput=inp.replace('[PUMPS]','[TANKS]\\nT1 0 5 2 8 10 0\\n[PUMPS]');
  const simulator=async()=>({engine:'test-epanet',report:'',results:[
   {timeSeconds:0,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:30,headM:130,demandLps:10},{id:'T1',pressureM:0,headM:9,demandLps:0}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const}]},
   {timeSeconds:3600,nodes:[{id:'R1',pressureM:0,headM:100,demandLps:0},{id:'J1',pressureM:30,headM:130,demandLps:10},{id:'T1',pressureM:0,headM:9,demandLps:0}],links:[{id:'PU1',flowLps:10,velocityMs:0,headlossM:-30,status:'OPEN' as const}]}
  ] as HydraulicResults[]});
  const result=await runEpanetPumpSpeedSweep(tankInput,{pumpId:'PU1',speedCandidates:[1],pumpEfficiencyPct:75,tariffKshPerKwh:10,minimumPressureM:20,maximumVelocityMs:2},simulator);
  expect(result.candidates[0].tankLevelsWithinLimits).toBe(false);
  expect(result.candidates[0].issues.join(' ')).toContain('tank levels');
  expect(result.recommendedSpeed).toBeNull();
 });
 it('rejects missing pumps and invalid operating constraints',async()=>{
  await expect(runEpanetPumpSpeedSweep(inp,{pumpId:'MISSING',speedCandidates:[1],pumpEfficiencyPct:75,tariffKshPerKwh:20,minimumPressureM:20,maximumVelocityMs:2})).rejects.toThrow(/not found/);
  await expect(runEpanetPumpSpeedSweep(inp,{pumpId:'PU1',speedCandidates:[0],pumpEfficiencyPct:75,tariffKshPerKwh:20,minimumPressureM:20,maximumVelocityMs:2})).rejects.toThrow(/positive finite/);
 });
});
