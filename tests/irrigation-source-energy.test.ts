import {describe,expect,it} from 'vitest';
import {calculatePumpingEnergy,simulateSourceAndStorage} from '../irrigation-source-energy';
describe('source reliability, balancing storage and pumping energy',()=>{
 it('routes available supply after environmental reserve and stores surplus',()=>{
  const r=simulateSourceAndStorage([{day:'D1',availableSupplyM3:100,environmentalReserveM3:20,irrigationDemandM3:30},
   {day:'D2',availableSupplyM3:0,environmentalReserveM3:0,irrigationDemandM3:40}],{usableCapacityM3:100,initialStorageM3:0});
  expect(r.rows[0].storageEndM3).toBeCloseTo(50);expect(r.rows[1].irrigationDeliveredM3).toBeCloseTo(40);
  expect(r.irrigationReliabilityPct).toBe(100);
 });
 it('reports deficits and spill when supply/storage cannot meet demand',()=>{
  const r=simulateSourceAndStorage([{day:'D1',availableSupplyM3:200,environmentalReserveM3:20,irrigationDemandM3:10},
   {day:'D2',availableSupplyM3:0,environmentalReserveM3:0,irrigationDemandM3:100}],{usableCapacityM3:50,initialStorageM3:0});
  expect(r.rows[0].spillM3).toBeGreaterThan(0);expect(r.rows[1].irrigationDeficitM3).toBeGreaterThan(0);
  expect(r.irrigationReliabilityPct).toBeLessThan(100);
 });
 it('calculates motor-input power and daily energy from pump duty',()=>{
  const r=calculatePumpingEnergy({flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8,energyTariffPerKwh:20});
  expect(r.electricalInputKw).toBeGreaterThan(r.hydraulicPowerKw);
  expect(r.dailyEnergyKwh).toBeCloseTo(r.electricalInputKw*8);expect(r.dailyEnergyCost).toBeCloseTo(r.dailyEnergyKwh*20);
 });
 it('checks available NPSH against manufacturer NPSHr and required margin',()=>{
  const pass=calculatePumpingEnergy({flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8,npshAvailableM:8,npshRequiredM:5,minimumNpshMarginM:2});
  expect(pass.npshMarginM).toBe(3);expect(pass.npshPass).toBe(true);
  const fail=calculatePumpingEnergy({flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8,npshAvailableM:5.5,npshRequiredM:5,minimumNpshMarginM:1});
  expect(fail.npshPass).toBe(false);expect(fail.warnings.length).toBeGreaterThan(0);
  expect(()=>calculatePumpingEnergy({flowM3h:36,totalDynamicHeadM:30,pumpEfficiencyPct:75,motorEfficiencyPct:90,operatingHoursPerDay:8,npshAvailableM:8})).toThrow(/together/);
 });
 it('rejects impossible environmental allocations and efficiencies',()=>{
  expect(()=>simulateSourceAndStorage([{day:'D1',availableSupplyM3:10,environmentalReserveM3:11,irrigationDemandM3:1}],{usableCapacityM3:10,initialStorageM3:0})).toThrow(/reserve/);
  expect(()=>calculatePumpingEnergy({flowM3h:1,totalDynamicHeadM:10,pumpEfficiencyPct:0,motorEfficiencyPct:90,operatingHoursPerDay:2})).toThrow(/efficiencies/);
 });
});
