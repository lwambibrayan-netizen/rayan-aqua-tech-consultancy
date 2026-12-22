import {describe,expect,it} from 'vitest';
import {designSolarPumpSystem} from '../irrigation-solar-energy';
describe('solar irrigation pump sizing',()=>{
 it('sizes PV, inverter and battery from explicit pump energy and solar assumptions',()=>{
  const r=designSolarPumpSystem({dailyEnergyKwh:40,peakElectricalLoadKw:8,peakSunHoursPerDay:5,pvPerformanceRatio:.78,inverterEfficiencyPct:92,designReserveFraction:.15,batteryAutonomyDays:1,batteryDepthOfDischargePct:80,batteryRoundTripEfficiencyPct:90,gridContributionFraction:0});
  expect(r.pvArrayCapacityKwp).toBeGreaterThan(0);expect(r.inverterOutputRatingKw).toBeGreaterThan(8);
  expect(r.batteryNominalCapacityKwh).toBeGreaterThan(40);expect(r.dailySolarGenerationTargetKwh).toBeCloseTo(46);
 });
 it('rejects impossible PV and battery assumptions',()=>{
  expect(()=>designSolarPumpSystem({dailyEnergyKwh:40,peakElectricalLoadKw:8,peakSunHoursPerDay:5,pvPerformanceRatio:1.2,inverterEfficiencyPct:92,designReserveFraction:.15,batteryAutonomyDays:1,batteryDepthOfDischargePct:80,batteryRoundTripEfficiencyPct:90,gridContributionFraction:0})).toThrow(/physical limits/);
 });
});
