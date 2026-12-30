import { hazenWilliamsHeadlossM, pipeVelocityMs } from './water-cad';

export type DemandAssessmentInput = {
  population: number;
  perCapitaDemandLpcd: number;
  nonDomesticDemandM3Day?: number;
  unaccountedForWaterPct?: number;
  peakDayFactor: number;
  peakHourFactor: number;
};
export type DemandAssessment = {
  domesticDemandM3Day: number;
  netAverageDemandM3Day: number;
  grossAverageDemandM3Day: number;
  peakDayDemandM3Day: number;
  peakHourDemandM3h: number;
};
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

export function assessDesignDemand(input: DemandAssessmentInput): DemandAssessment {
  const nonDomestic = input.nonDomesticDemandM3Day ?? 0;
  const nrw = input.unaccountedForWaterPct ?? 0;
  if (!nonNegative(input.population) || !nonNegative(input.perCapitaDemandLpcd) ||
      !nonNegative(nonDomestic) || !finite(nrw) || nrw < 0 || nrw >= 100 ||
      !positive(input.peakDayFactor) || !positive(input.peakHourFactor)) {
    throw new Error('Demand inputs must be finite and non-negative; NRW must be 0–less than 100%, and peak factors must be positive.');
  }
  const domesticDemandM3Day = input.population * input.perCapitaDemandLpcd / 1000;
  const netAverageDemandM3Day = domesticDemandM3Day + nonDomestic;
  const grossAverageDemandM3Day = netAverageDemandM3Day / (1 - nrw / 100);
  const peakDayDemandM3Day = grossAverageDemandM3Day * input.peakDayFactor;
  return {
    domesticDemandM3Day,
    netAverageDemandM3Day,
    grossAverageDemandM3Day,
    peakDayDemandM3Day,
    peakHourDemandM3h: peakDayDemandM3Day * input.peakHourFactor / 24,
  };
}

export type PipeDiameterCandidate = { nominalDiameterMm: number; internalDiameterMm: number };
export type PipeSizingInput = {
  flowM3h: number;
  lengthM: number;
  hazenWilliamsC: number;
  minimumVelocityMs: number;
  maximumVelocityMs: number;
  maximumHeadlossMPerKm: number;
  candidates: PipeDiameterCandidate[];
};
export type PipeSizingCandidateResult = PipeDiameterCandidate & {
  velocityMs: number;
  headlossM: number;
  headlossMPerKm: number;
  passesVelocity: boolean;
  passesHeadloss: boolean;
  recommended: boolean;
};
export type PipeSizingResult = {
  recommended: PipeSizingCandidateResult | null;
  candidates: PipeSizingCandidateResult[];
  message: string;
};

/** Selects only from engineer-supplied pipe internal diameters; it never assumes nominal diameter equals bore. */
export function selectPipeDiameter(input: PipeSizingInput): PipeSizingResult {
  if (!nonNegative(input.flowM3h) || !positive(input.lengthM) || !positive(input.hazenWilliamsC) ||
      !nonNegative(input.minimumVelocityMs) || !positive(input.maximumVelocityMs) ||
      input.minimumVelocityMs > input.maximumVelocityMs || !positive(input.maximumHeadlossMPerKm) ||
      !input.candidates.length || input.candidates.some(item => !positive(item.nominalDiameterMm) || !positive(item.internalDiameterMm))) {
    throw new Error('Pipe sizing requires valid flow, length, roughness, velocity/headloss limits and supplied positive pipe diameters.');
  }
  const candidates = [...input.candidates]
    .sort((a, b) => a.internalDiameterMm - b.internalDiameterMm)
    .map(candidate => {
      const velocityMs = pipeVelocityMs(input.flowM3h, candidate.internalDiameterMm);
      const headlossM = hazenWilliamsHeadlossM(input.lengthM, input.flowM3h, candidate.internalDiameterMm, input.hazenWilliamsC);
      const headlossMPerKm = headlossM / input.lengthM * 1000;
      const passesVelocity = velocityMs >= input.minimumVelocityMs && velocityMs <= input.maximumVelocityMs;
      const passesHeadloss = headlossMPerKm <= input.maximumHeadlossMPerKm;
      return { ...candidate, velocityMs, headlossM, headlossMPerKm, passesVelocity, passesHeadloss, recommended: false };
    });
  const selected = candidates.find(candidate => candidate.passesVelocity && candidate.passesHeadloss) ?? null;
  if (selected) selected.recommended = true;
  return {
    recommended: selected,
    candidates,
    message: selected
      ? 'Smallest supplied internal diameter meeting both velocity and headloss limits.'
      : 'No supplied pipe diameter meets both design limits; review flow, route length, material roughness or the candidate schedule.',
  };
}

export type PumpPowerInput = { flowM3h: number; totalDynamicHeadM: number; efficiencyPct: number; specificGravity?: number };
export type PumpPowerResult = { hydraulicPowerKw: number; requiredShaftPowerKw: number; efficiencyPct: number };
export function calculatePumpPower(input: PumpPowerInput): PumpPowerResult {
  const specificGravity = input.specificGravity ?? 1;
  if (!positive(input.flowM3h) || !positive(input.totalDynamicHeadM) ||
      !finite(input.efficiencyPct) || input.efficiencyPct <= 0 || input.efficiencyPct > 100 ||
      !positive(specificGravity)) {
    throw new Error('Pump flow, total dynamic head and specific gravity must be positive; efficiency must be greater than 0% and at most 100%.');
  }
  const flowM3s = input.flowM3h / 3600;
  const hydraulicPowerKw = 9.80665 * flowM3s * input.totalDynamicHeadM * specificGravity;
  return { hydraulicPowerKw, requiredShaftPowerKw: hydraulicPowerKw / (input.efficiencyPct / 100), efficiencyPct: input.efficiencyPct };
}

export type StorageSizingInput = { demandM3Day: number; autonomyHours: number; reserveVolumeM3?: number; deadStoragePct?: number };
export type StorageSizingResult = { usableOperatingVolumeM3: number; grossRequiredCapacityM3: number };
export function sizeStorageTank(input: StorageSizingInput): StorageSizingResult {
  const reserve = input.reserveVolumeM3 ?? 0;
  const deadStorage = input.deadStoragePct ?? 0;
  if (!nonNegative(input.demandM3Day) || !positive(input.autonomyHours) || !nonNegative(reserve) ||
      !finite(deadStorage) || deadStorage < 0 || deadStorage >= 100) {
    throw new Error('Tank sizing requires non-negative demand/reserve, positive autonomy and dead storage between 0% and less than 100%.');
  }
  const usableOperatingVolumeM3 = input.demandM3Day * input.autonomyHours / 24 + reserve;
  return { usableOperatingVolumeM3, grossRequiredCapacityM3: usableOperatingVolumeM3 / (1 - deadStorage / 100) };
}

export function staticPressureBar(headDifferenceM: number): number {
  if (!finite(headDifferenceM)) throw new Error('Hydraulic head difference must be finite.');
  return headDifferenceM * 0.0980665;
}
