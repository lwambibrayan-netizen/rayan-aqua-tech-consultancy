import {describe,it,expect} from 'vitest';
import {calculateIrrigation,irrigationCsv,type IrrigationInputs} from '../irrigation-engine';
const base:IrrigationInputs={areaHa:1,etoMmDay:5,cropCoefficient:1.1,effectiveRainMmDay:1,applicationEfficiencyPct:80,availableWaterMmPerM:100,rootDepthM:.5,allowableDepletionPct:40,flowLps:2,pipeDiameterMm:63,pipeLengthM:250,staticHeadM:10,minorLossK:4,pipeRoughnessMm:0.0015,pumpEfficiencyPct:70,operatingPressureBar:2,distributionUniformityPct:90,emitterExponent:.5,emitterK:2.3};
describe('AquaIrrigation engineering calculations',()=>{
 it('calculates crop ET, net deficit and gross field water volume',()=>{const r=calculateIrrigation(base);expect(r.etcMmDay).toBeCloseTo(5.5);expect(r.netDailyRequirementMm).toBeCloseTo(4.5);expect(r.grossDailyVolumeM3).toBeCloseTo(56.25);});
 it('calculates soil-water allowable depletion interval and gross depth',()=>{const r=calculateIrrigation(base);expect(r.netApplicationDepthMm).toBeCloseTo(20);expect(r.irrigationIntervalDays).toBeCloseTo(20/4.5);expect(r.grossApplicationDepthMm).toBeCloseTo(25);});
 it('converts field flow to application rate using the correct L/s-to-mm/h factor',()=>{const r=calculateIrrigation(base);expect(r.applicationRateMmHour).toBeCloseTo(0.72);expect(r.runtimeHours).toBeCloseTo(25/0.72);});
 it('scales application rate inversely with irrigated area',()=>{const r=calculateIrrigation({...base,areaHa:2});expect(r.applicationRateMmHour).toBeCloseTo(0.36);});
 it('calculates Darcy-Weisbach pipe losses and pump duty with physical units',()=>{const r=calculateIrrigation(base);expect(r.velocityMs).toBeGreaterThan(0);expect(r.frictionHeadlossM).toBeGreaterThan(0);expect(r.totalDynamicHeadM).toBeGreaterThan(10+2*10.197);expect(r.shaftPowerKw).toBeGreaterThan(r.hydraulicPowerKw);});
 it('flags zero-flow, excessive velocity and low uniformity rather than hiding them',()=>{const r=calculateIrrigation({...base,flowLps:0,distributionUniformityPct:70});expect(r.warnings.some(x=>x.includes('flow'))).toBe(true);expect(r.warnings.some(x=>x.includes('uniformity'))).toBe(true);});
 it('withholds gross demand and shaft power when efficiencies are missing',()=>{
  const r=calculateIrrigation({...base,applicationEfficiencyPct:0,pumpEfficiencyPct:0});
  expect(r.grossDailyVolumeM3).toBe(0);expect(r.grossApplicationDepthMm).toBe(0);expect(r.runtimeHours).toBe(0);expect(r.shaftPowerKw).toBe(0);
  expect(r.warnings.some(x=>x.includes('gross demand and runtime are withheld'))).toBe(true);
  expect(r.warnings.some(x=>x.includes('shaft power is withheld'))).toBe(true);
 });
 it('withholds friction headloss when material roughness is not supplied',()=>{
  const r=calculateIrrigation({...base,pipeRoughnessMm:0});
  expect(r.frictionHeadlossM).toBe(0);
  expect(r.warnings.some(x=>x.includes('friction headloss is withheld'))).toBe(true);
 });
 it('exports a traceable CSV register',()=>{const csv=irrigationCsv(base,calculateIrrigation(base),'Test farm');expect(csv).toContain('"Test farm"');expect(csv).toContain('"Gross daily volume"');expect(csv).toContain('"Mainline pipe"');});
});
