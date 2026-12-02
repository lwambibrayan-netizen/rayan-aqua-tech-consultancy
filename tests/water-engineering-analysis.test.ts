import { describe, expect, it } from 'vitest';
import { assessDesignDemand, calculatePumpPower, selectPipeDiameter, sizeStorageTank, staticPressureBar } from '../water-engineering-analysis';

describe('water engineering design intelligence', () => {
  it('calculates average, gross, peak-day and peak-hour demand transparently', () => {
    const result = assessDesignDemand({
      population: 25000, perCapitaDemandLpcd: 100, nonDomesticDemandM3Day: 500,
      unaccountedForWaterPct: 20, peakDayFactor: 1.5, peakHourFactor: 2.5,
    });
    expect(result.domesticDemandM3Day).toBe(2500);
    expect(result.netAverageDemandM3Day).toBe(3000);
    expect(result.grossAverageDemandM3Day).toBe(3750);
    expect(result.peakDayDemandM3Day).toBe(5625);
    expect(result.peakHourDemandM3h).toBeCloseTo(585.9375);
  });

  it('selects the smallest engineer-supplied bore meeting velocity and headloss limits', () => {
    const result = selectPipeDiameter({
      flowM3h: 15, lengthM: 1000, hazenWilliamsC: 140,
      minimumVelocityMs: 0.3, maximumVelocityMs: 1.2, maximumHeadlossMPerKm: 10,
      candidates: [
        { nominalDiameterMm: 90, internalDiameterMm: 79.2 },
        { nominalDiameterMm: 110, internalDiameterMm: 96.8 },
        { nominalDiameterMm: 160, internalDiameterMm: 141 },
      ],
    });
    expect(result.recommended?.nominalDiameterMm).toBe(110);
    expect(result.recommended?.passesVelocity).toBe(true);
    expect(result.recommended?.passesHeadloss).toBe(true);
    expect(result.candidates.filter(item => item.recommended)).toHaveLength(1);
  });

  it('does not invent a pipe size when no supplied candidate meets the limits', () => {
    const result = selectPipeDiameter({
      flowM3h: 100, lengthM: 100, hazenWilliamsC: 100,
      minimumVelocityMs: 0.3, maximumVelocityMs: 1.2, maximumHeadlossMPerKm: 1,
      candidates: [{ nominalDiameterMm: 50, internalDiameterMm: 40 }],
    });
    expect(result.recommended).toBeNull();
    expect(result.message).toMatch(/No supplied pipe diameter/);
  });

  it('calculates pump shaft power from flow, TDH and efficiency', () => {
    const result = calculatePumpPower({ flowM3h: 15, totalDynamicHeadM: 40, efficiencyPct: 75 });
    expect(result.hydraulicPowerKw).toBeCloseTo(1.6344, 3);
    expect(result.requiredShaftPowerKw).toBeCloseTo(2.1792, 3);
  });

  it('sizes tank storage from demand, autonomy, reserve and dead storage', () => {
    const result = sizeStorageTank({ demandM3Day: 500, autonomyHours: 24, reserveVolumeM3: 50, deadStoragePct: 10 });
    expect(result.usableOperatingVolumeM3).toBe(550);
    expect(result.grossRequiredCapacityM3).toBeCloseTo(611.1111, 3);
  });

  it('converts static head to pressure and rejects unsafe calculation inputs', () => {
    expect(staticPressureBar(30)).toBeCloseTo(2.942);
    expect(() => assessDesignDemand({ population: 100, perCapitaDemandLpcd: 100, unaccountedForWaterPct: 100, peakDayFactor: 1.5, peakHourFactor: 2 })).toThrow();
    expect(() => calculatePumpPower({ flowM3h: 10, totalDynamicHeadM: 20, efficiencyPct: 0 })).toThrow();
    expect(() => sizeStorageTank({ demandM3Day: 100, autonomyHours: 24, deadStoragePct: 100 })).toThrow();
  });
});
