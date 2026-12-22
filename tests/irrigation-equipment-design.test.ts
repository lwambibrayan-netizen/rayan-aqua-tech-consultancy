import {describe,expect,it} from 'vitest';
import {designDripLateral,designSprinklerSet,designMechanizedIrrigation,designOpenChannel,designFurrowIrrigation,designSubsurfaceDrip,designMicroSprinklerSet} from '../irrigation-equipment-design';
describe('drip and sprinkler equipment design checks',()=>{
 it('calculates pressure-dependent emitter flow and flags uniformity shortfall',()=>{
  const r=designDripLateral({emitterCoefficientLphBarX:2.3,pressureExponent:.5,minimumEmitterPressureBar:0.8,
   maximumEmitterPressureBar:1.5,emittersPerPlant:2,plantSpacingM:1,lateralLengthM:100,lateralFlowLps:1,targetEmissionUniformityPct:90});
  expect(r.maximumEmitterDischargeLph).toBeGreaterThan(r.minimumEmitterDischargeLph);
  expect(r.emitterCountPerLateral).toBe(200);expect(r.targetMet).toBe(false);
 });
 it('calculates sprinkler application rate and depth per set',()=>{
  const r=designSprinklerSet({sprinklerFlowM3h:1.2,sprinklerSpacingAlongM:12,lateralSpacingM:18,
   applicationEfficiencyPct:75,soilInfiltrationRateMmHour:8,operatingHoursPerSet:4});
  expect(r.grossApplicationRateMmHour).toBeCloseTo(5.5555556);
  expect(r.netDepthPerSetMm).toBeCloseTo(16.6666667);
 });
 it('calculates centre-pivot and linear-move application rates and operating time',()=>{
  const r=designMechanizedIrrigation({method:'centre-pivot',designFlowM3h:120,irrigatedAreaHa:40,travelSpeedMPerHour:100,wettedWidthM:30,targetNetDepthMm:8,applicationEfficiencyPct:85,soilInfiltrationRateMmHour:12});
  expect(r.averageApplicationRateMmHour).toBeCloseTo(.3);
  expect(r.instantaneousApplicationRateMmHour).toBeCloseTo(40);
  expect(r.operatingHoursForTarget).toBeGreaterThan(0);
  expect(r.infiltrationExceedanceMmHour).toBeGreaterThan(0);
 });
 it('calculates trapezoidal open-channel capacity, velocity and Froude number',()=>{
  const r=designOpenChannel({requiredFlowM3s:.2,bottomWidthM:1,waterDepthM:.5,sideSlopeHorizontalToVertical:1,bedSlopeFraction:.001,manningN:.025,freeboardM:.3,maximumVelocityMs:2});
  expect(r.flowCapacityM3s).toBeGreaterThan(0);expect(r.hydraulicRadiusM).toBeGreaterThan(0);
  expect(r.froudeNumber).toBeGreaterThan(0);expect(r.capacityPass).toBe(true);
 });
 it('estimates furrow opportunity time, infiltration and application efficiency',()=>{
  const r=designFurrowIrrigation({furrowLengthM:100,furrowSpacingM:.75,wettedWidthM:.5,inflowLps:1,advanceTimeMin:20,cutoffTimeMin:90,kostiakovCoefficientMmMinA:2,kostiakovExponent:.5,basicInfiltrationMmMin:0,targetNetDepthMm:25});
  expect(r.meanOpportunityTimeMin).toBe(80);expect(r.infiltrationDepthMm).toBeGreaterThan(0);
  expect(r.applicationEfficiencyPct).toBeGreaterThan(0);expect(r.appliedVolumeM3).toBeCloseTo(5.4);
 });
 it('checks subsurface drip flushing velocity and micro-sprinkler package inputs',()=>{
  const subsurface=designSubsurfaceDrip({emitterCoefficientLphBarX:2,pressureExponent:.5,minimumEmitterPressureBar:1,maximumEmitterPressureBar:1.5,emittersPerPlant:2,plantSpacingM:1,lateralLengthM:50,lateralFlowLps:1,targetEmissionUniformityPct:85,installationDepthM:.25,flushVelocityMs:.2,minimumFlushVelocityMs:.3});
  expect(subsurface.method).toBe('subsurface-drip');expect(subsurface.flushVelocityPass).toBe(false);
  const micro=designMicroSprinklerSet({sprinklerFlowM3h:1,sprinklerSpacingAlongM:12,lateralSpacingM:12,applicationEfficiencyPct:85,soilInfiltrationRateMmHour:10,operatingHoursPerSet:2});
  expect(micro.method).toBe('micro-sprinkler');expect(micro.grossApplicationRateMmHour).toBeGreaterThan(0);
 });
 it('rejects invalid pressure, exponent, spacing and efficiency inputs',()=>{
  expect(()=>designDripLateral({emitterCoefficientLphBarX:1,pressureExponent:1.5,minimumEmitterPressureBar:1,
   maximumEmitterPressureBar:2,emittersPerPlant:1,plantSpacingM:1,lateralLengthM:10,lateralFlowLps:1,targetEmissionUniformityPct:90})).toThrow(/exponent/);
  expect(()=>designSprinklerSet({sprinklerFlowM3h:1,sprinklerSpacingAlongM:0,lateralSpacingM:10,
   applicationEfficiencyPct:80,soilInfiltrationRateMmHour:10,operatingHoursPerSet:2})).toThrow(/spacing/);
 });
});
