import { describe, expect, it } from 'vitest';
import { simulateDailySoilWaterBalance, validateSoilWaterBalanceConfig, type SoilWaterBalanceConfig } from '../irrigation-soil-water-balance';

const soil: SoilWaterBalanceConfig = {
  fieldCapacityPct: 30, wiltingPointPct: 15, rootDepthM: 0.6,
  allowableDepletionFraction: 0.5, applicationEfficiencyFraction: 0.9, initialDepletionMm:0,
};
describe('daily root-zone soil-water balance', () => {
  it('calculates TAW and RAW from measured volumetric water contents and root depth', () => {
    const rows = simulateDailySoilWaterBalance(soil, [{ day: 'D1', etcMm: 0, rainfallMm: 0, irrigationGrossMm: 0 }]);
    expect(rows[0].totalAvailableWaterMm).toBeCloseTo(90);
    expect(rows[0].readilyAvailableWaterMm).toBeCloseTo(45);
  });
  it('adds effective rainfall and efficiency-adjusted irrigation to root-zone storage', () => {
    const rows = simulateDailySoilWaterBalance(soil, [{ day: 'D1', etcMm: 5, rainfallMm: 10, runoffMm: 2, irrigationGrossMm: 10 }]);
    expect(rows[0].rainfallInfiltrationMm).toBeCloseTo(8);
    expect(rows[0].netIrrigationMm).toBeCloseTo(9);
    expect(rows[0].depletionEndMm).toBeCloseTo(5);
    expect(rows[0].deepPercolationMm).toBeCloseTo(17);
  });
  it('tracks depletion through dry days and applies the FAO-style stress coefficient beyond RAW', () => {
    const rows = simulateDailySoilWaterBalance(soil, Array.from({length: 12}, (_, i) => ({
      day: 'D' + i, etcMm: 5, rainfallMm: 0, irrigationGrossMm: 0,
    })));
    expect(rows[9].depletionEndMm).toBeGreaterThan(45);
    expect(rows[10].cropStressCoefficient).toBeLessThan(1);
    expect(rows[11].actualEtMm).toBeLessThan(rows[11].potentialEtMm);
  });
  it('maintains daily water balance within numerical tolerance', () => {
    const rows = simulateDailySoilWaterBalance(soil, [
      { day: 'D1', etcMm: 4, rainfallMm: 7, runoffMm: 1, irrigationGrossMm: 2 },
      { day: 'D2', etcMm: 5, rainfallMm: 0, irrigationGrossMm: 0 },
      { day: 'D3', etcMm: 3, rainfallMm: 2, irrigationGrossMm: 8 },
    ]);
    rows.forEach(row => expect(row.waterBalanceResidualMm).toBeCloseTo(0, 10));
  });
  it('rejects impossible soil inputs and invalid daily records', () => {
    expect(validateSoilWaterBalanceConfig({...soil, fieldCapacityPct: 10})).not.toEqual([]);
    expect(() => simulateDailySoilWaterBalance(soil, [{day:'D1',etcMm:2,rainfallMm:1,runoffMm:2,irrigationGrossMm:0}])).toThrow(/runoff/);
    expect(() => simulateDailySoilWaterBalance(soil, [{day:'D1',etcMm:-1,rainfallMm:0,irrigationGrossMm:0}])).toThrow(/etcMm/);
  });
});
