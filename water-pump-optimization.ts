/**
 * M5 pump-station energy assessment and operating-scenario ranking.
 * Each candidate must be produced by a completed EPANET simulation; this module
 * never substitutes a simplified hydraulic model for the EPANET solver.
 */
export type PumpEnergySample = {
  pumpId: string;
  timeSeconds: number;
  intervalSeconds: number;
  flowLps: number;
  headM: number;
  efficiencyPct: number;
  tariffKshPerKwh: number;
  isRunning: boolean;
  /** Exact hydraulic-energy integral returned by the EPANET run, when available. */
  epanetIntegratedEnergyKwh?: number;
  epanetPeakInputPowerKw?: number;
};
export type PumpScenarioEvidence = {
  minimumPressureM?: number;
  requiredMinimumPressureM?: number;
  maximumVelocityMs?: number;
  permittedMaximumVelocityMs?: number;
  tankLevelsWithinLimits?: boolean;
  networkConnected?: boolean;
  allAcceptanceChecksPass?: boolean;
};
export type PumpOperatingScenario = {
  id: string;
  label: string;
  samples: PumpEnergySample[];
  /** Total network delivery from EPANET demand results; avoids double-counting series pumps. */
  networkDeliveredVolumeM3: number;
  evidence: PumpScenarioEvidence;
};
export type PumpEnergyAssessment = {
  scenarioId: string;
  label: string;
  valid: boolean;
  feasible: boolean;
  issues: string[];
  energyKwh: number;
  costKsh: number;
  deliveredVolumeM3: number;
  specificEnergyKwhPerM3: number | null;
  peakInputPowerKw: number;
  pumpStarts: number;
  pumpRuntimeHours: number;
  pumpBreakdown: Array<{
    pumpId: string;
    energyKwh: number;
    costKsh: number;
    deliveredVolumeM3: number;
    peakInputPowerKw: number;
    runtimeHours: number;
    starts: number;
  }>;
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const EPSILON = 1e-9;

/** Calculate electrical input energy from EPANET pump flow/head and stated wire-to-water efficiency. */
export function assessPumpOperatingScenario(scenario: PumpOperatingScenario): PumpEnergyAssessment {
  const issues: string[] = [];
  if (!scenario.id.trim()) issues.push('Scenario ID is required.');
  if (!scenario.samples.length) issues.push('At least one EPANET pump time-step sample is required.');
  const byPump = new Map<string, PumpEnergyAssessment['pumpBreakdown'][number]>();
  const lastState = new Map<string, boolean>();
  let energyKwh = 0, costKsh = 0, deliveredVolumeM3 = 0, peakInputPowerKw = 0, pumpRuntimeHours = 0, pumpStarts = 0;
  const ordered = [...scenario.samples].sort((a, b) => a.timeSeconds - b.timeSeconds || a.pumpId.localeCompare(b.pumpId));
  for (const sample of ordered) {
    if (!sample.pumpId.trim() || ![sample.timeSeconds, sample.intervalSeconds, sample.flowLps, sample.headM, sample.efficiencyPct, sample.tariffKshPerKwh].every(finite)) {
      issues.push('Pump sample contains a missing or non-finite value.');
      continue;
    }
    if (sample.timeSeconds < 0 || sample.intervalSeconds <= 0 || sample.flowLps < 0 || sample.headM < 0 || sample.efficiencyPct <= 0 || sample.efficiencyPct > 100 || sample.tariffKshPerKwh < 0 || (sample.epanetIntegratedEnergyKwh !== undefined && (!finite(sample.epanetIntegratedEnergyKwh) || sample.epanetIntegratedEnergyKwh < 0)) || (sample.epanetPeakInputPowerKw !== undefined && (!finite(sample.epanetPeakInputPowerKw) || sample.epanetPeakInputPowerKw < 0))) {
      issues.push('Pump sample has an invalid time, interval, flow, head, efficiency or tariff.');
      continue;
    }
    const row = byPump.get(sample.pumpId) ?? { pumpId: sample.pumpId, energyKwh: 0, costKsh: 0, deliveredVolumeM3: 0, peakInputPowerKw: 0, runtimeHours: 0, starts: 0 };
    const wasRunning = lastState.get(sample.pumpId) ?? false;
    if (sample.isRunning && !wasRunning) { row.starts += 1; pumpStarts += 1; }
    lastState.set(sample.pumpId, sample.isRunning);
    if (sample.isRunning && sample.flowLps > EPSILON) {
      const hours = sample.intervalSeconds / 3600;
      const flowM3s = sample.flowLps / 1000;
      const hydraulicPowerKw = 9.81 * flowM3s * sample.headM;
      const inputPowerKw = hydraulicPowerKw / (sample.efficiencyPct / 100);
      const intervalEnergy = sample.epanetIntegratedEnergyKwh ?? inputPowerKw * hours;
      const measuredPeakPowerKw = sample.epanetPeakInputPowerKw ?? inputPowerKw;
      const intervalVolume = flowM3s * sample.intervalSeconds;
      row.energyKwh += intervalEnergy;
      row.costKsh += intervalEnergy * sample.tariffKshPerKwh;
      row.deliveredVolumeM3 += intervalVolume;
      row.peakInputPowerKw = Math.max(row.peakInputPowerKw, measuredPeakPowerKw);
      row.runtimeHours += hours;
      energyKwh += intervalEnergy;
      costKsh += intervalEnergy * sample.tariffKshPerKwh;
      deliveredVolumeM3 += intervalVolume;
      peakInputPowerKw = Math.max(peakInputPowerKw, measuredPeakPowerKw);
      pumpRuntimeHours += hours;
    }
    byPump.set(sample.pumpId, row);
  }
  if (!finite(scenario.networkDeliveredVolumeM3) || scenario.networkDeliveredVolumeM3 < 0) issues.push('A non-negative EPANET network-delivered volume is required for specific-energy assessment.');
  const evidence = scenario.evidence ?? {};
  if (finite(evidence.minimumPressureM) && finite(evidence.requiredMinimumPressureM) && evidence.minimumPressureM + EPSILON < evidence.requiredMinimumPressureM) issues.push('Scenario fails the required minimum pressure.');
  if (finite(evidence.maximumVelocityMs) && finite(evidence.permittedMaximumVelocityMs) && evidence.maximumVelocityMs - EPSILON > evidence.permittedMaximumVelocityMs) issues.push('Scenario exceeds the permitted maximum velocity.');
  if (evidence.tankLevelsWithinLimits === false) issues.push('Scenario violates one or more tank operating-level limits.');
  if (evidence.networkConnected === false) issues.push('Scenario contains a disconnected or isolated network.');
  if (evidence.allAcceptanceChecksPass === false) issues.push('Scenario has one or more EPANET engineering acceptance errors.');
  const valid = issues.length === 0;
  deliveredVolumeM3 = finite(scenario.networkDeliveredVolumeM3) && scenario.networkDeliveredVolumeM3 >= 0 ? scenario.networkDeliveredVolumeM3 : 0;
  return {
    scenarioId: scenario.id, label: scenario.label, valid,
    feasible: valid && energyKwh >= 0 && deliveredVolumeM3 > EPSILON,
    issues, energyKwh, costKsh, deliveredVolumeM3,
    specificEnergyKwhPerM3: deliveredVolumeM3 > EPSILON ? energyKwh / deliveredVolumeM3 : null,
    peakInputPowerKw, pumpStarts, pumpRuntimeHours,
    pumpBreakdown: [...byPump.values()].sort((a, b) => a.pumpId.localeCompare(b.pumpId)),
  };
}

/** Rank only scenarios backed by EPANET output and satisfying all supplied engineering constraints. */
export function rankPumpOperatingScenarios(scenarios: PumpOperatingScenario[]): {
  assessments: PumpEnergyAssessment[];
  recommendedScenarioId: string | null;
  rejectedScenarioIds: string[];
} {
  const assessments = scenarios.map(assessPumpOperatingScenario);
  const feasible = assessments.filter(item => item.feasible).sort((a, b) =>
    a.costKsh - b.costKsh ||
    (a.specificEnergyKwhPerM3 ?? Infinity) - (b.specificEnergyKwhPerM3 ?? Infinity) ||
    a.scenarioId.localeCompare(b.scenarioId)
  );
  return {
    assessments,
    recommendedScenarioId: feasible[0]?.scenarioId ?? null,
    rejectedScenarioIds: assessments.filter(item => !item.feasible).map(item => item.scenarioId),
  };
}

/** Compare a feasible candidate with a baseline; negative savings are reported honestly. */
export function comparePumpEnergyScenarios(baseline: PumpEnergyAssessment, candidate: PumpEnergyAssessment) {
  if (!baseline.feasible || !candidate.feasible) throw new Error('Both baseline and candidate must pass engineering constraints before comparison.');
  const energySavingsKwh = baseline.energyKwh - candidate.energyKwh;
  const costSavingsKsh = baseline.costKsh - candidate.costKsh;
  return {
    energySavingsKwh,
    costSavingsKsh,
    energySavingsPercent: baseline.energyKwh > EPSILON ? energySavingsKwh / baseline.energyKwh * 100 : null,
    costSavingsPercent: baseline.costKsh > EPSILON ? costSavingsKsh / baseline.costKsh * 100 : null,
    specificEnergyChangeKwhPerM3: (candidate.specificEnergyKwhPerM3 ?? 0) - (baseline.specificEnergyKwhPerM3 ?? 0),
    candidateIsCheaper: costSavingsKsh > EPSILON,
  };
}
