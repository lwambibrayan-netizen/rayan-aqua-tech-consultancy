import {describe,expect,it} from 'vitest';
import {buildIrrigationSchedule} from '../irrigation-scheduling';
describe('AquaIrrigation trigger scheduling',()=>{
 const base={fieldCapacityPct:30,wiltingPointPct:15,rootDepthM:.6,allowableDepletionFraction:.5,applicationEfficiencyFraction:.9,fieldAreaHa:2};
 it('triggers refill when depletion reaches readily available water and computes gross volume',()=>{
  const r=buildIrrigationSchedule({...base,days:Array.from({length:20},(_,i)=>({date:new Date(Date.UTC(2026,5,1+i)).toISOString().slice(0,10),etcMm:3,rainfallMm:0}))});
  expect(r.events.length).toBeGreaterThan(0);expect(r.totalGrossVolumeM3).toBeGreaterThan(0);
 });
 it('does not trigger where effective rainfall replenishes the root zone',()=>{
  const r=buildIrrigationSchedule({...base,days:[{date:'2026-06-01',etcMm:1,rainfallMm:20}]});
  expect(r.events).toHaveLength(0);
 });
 it('uses the measured initial depletion rather than assuming a full root zone',()=>{
  const r=buildIrrigationSchedule({...base,initialDepletionMm:50,days:[{date:'2026-06-01',etcMm:0,rainfallMm:0}]});
  expect(r.events).toHaveLength(1);
  expect(()=>buildIrrigationSchedule({...base,initialDepletionMm:91,days:[{date:'2026-06-01',etcMm:0,rainfallMm:0}]})).toThrow(/Initial depletion/);
 });
 it('increases gross scheduled depth by the supplied leaching requirement',()=>{
  const baseEvent=buildIrrigationSchedule({...base,initialDepletionMm:50,days:[{date:'2026-06-01',etcMm:0,rainfallMm:0}]});
  const leached=buildIrrigationSchedule({...base,initialDepletionMm:50,leachingRequirementFraction:.2,days:[{date:'2026-06-01',etcMm:0,rainfallMm:0}]});
  expect(leached.events[0].grossApplicationDepthMm).toBeCloseTo(baseEvent.events[0].grossApplicationDepthMm/0.8);
 });
 it('rejects missing days, invalid dates and invalid refill efficiency',()=>{
  expect(()=>buildIrrigationSchedule({...base,days:[]})).toThrow(/records/);
  expect(()=>buildIrrigationSchedule({...base,days:[{date:'2026-02-31',etcMm:1,rainfallMm:0}]})).toThrow(/Invalid daily/);
  expect(()=>buildIrrigationSchedule({...base,applicationEfficiencyFraction:0,days:[{date:'2026-06-01',etcMm:1,rainfallMm:0}]})).toThrow(/valid design bounds/);
 });
});
