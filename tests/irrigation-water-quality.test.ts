import {describe,expect,it} from 'vitest';
import {assessIrrigationWaterQuality,type IrrigationWaterQualitySample,type IrrigationWaterQualityCriteria,type IrrigationFiltrationInput} from '../irrigation-water-quality';
const sample:IrrigationWaterQualitySample={sampleDate:'2026-12-01',sourceDescription:'Test borehole',laboratory:'Synthetic lab fixture',reportReference:'TEST-001',pH:7.2,electricalConductivityDsM:0.8,totalSuspendedSolidsMgL:8,ironMgL:.1,manganeseMgL:.05,bicarbonateMgL:120,hardnessMgLAsCaCO3:150};
const criteria:IrrigationWaterQualityCriteria={pHMinimum:6,pHMaximum:8.5,electricalConductivityMaximumDsM:1.5,totalSuspendedSolidsMaximumMgL:20,ironMaximumMgL:.3,manganeseMaximumMgL:.1,bicarbonateMaximumMgL:200,hardnessMaximumMgLAsCaCO3:250};
const filtration:IrrigationFiltrationInput={designFlowM3h:12,allowableFiltrationRateM3hM2:30,providedFilterAreaM2:.5,emitterPassageMicron:120,filterRatingMicron:100,maximumFilterToPassageRatio:.8};
describe('irrigation water-quality and filtration screening',()=>{
 it('preserves sample provenance and evaluates only user-supplied project criteria',()=>{
  const result=assessIrrigationWaterQuality(sample,criteria,filtration);
  expect(result.withinProjectCriteria).toBe(true);expect(result.sampleDate).toBe(sample.sampleDate);
  expect(result.requiredFilterAreaM2).toBeCloseTo(.4);expect(result.filtrationCapacityPass).toBe(true);
 });
 it('flags quality exceedances and insufficient filtration rating or area',()=>{
  const result=assessIrrigationWaterQuality({...sample,ironMgL:1,totalSuspendedSolidsMgL:50},criteria,{...filtration,providedFilterAreaM2:.2,filterRatingMicron:150});
  expect(result.withinProjectCriteria).toBe(false);expect(result.exceedances.length).toBe(2);
  expect(result.filtrationCapacityPass).toBe(false);expect(result.filtrationRatingPass).toBe(false);
 });
 it('calculates FAO-29 leaching requirement from measured ECw and supplied crop ECe',()=>{
  const result=assessIrrigationWaterQuality(sample,{...criteria,cropSoilSalinityThresholdDsM:2},filtration);
  expect(result.leachingRequirementFraction).toBeCloseTo(.8/(5*2-.8));
  expect(()=>assessIrrigationWaterQuality(sample,{...criteria,cropSoilSalinityThresholdDsM:.2},filtration)).toThrow(/leaching requirement/);
 });
 it('rejects missing traceability, impossible criteria and invalid filter inputs',()=>{
  expect(()=>assessIrrigationWaterQuality({...sample,reportReference:''},criteria,filtration)).toThrow(/traceability/);
  expect(()=>assessIrrigationWaterQuality(sample,{...criteria,pHMinimum:9},filtration)).toThrow(/pH minimum/);
  expect(()=>assessIrrigationWaterQuality(sample,criteria,{...filtration,providedFilterAreaM2:0})).toThrow(/providedFilterAreaM2/);
 });
});
