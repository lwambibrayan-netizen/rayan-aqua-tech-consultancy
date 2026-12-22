/**
 * Daily root-zone water balance for AquaIrrigation.
 *
 * This is a transparent FAO-56-style soil-water bucket, not a calibrated
 * Richards-equation soil model. Inputs must be project measurements or
 * explicitly labelled estimates; the engine supplies no crop/soil defaults.
 */
export type DailyWaterBalanceInput = {
  day: string;
  etcMm: number;
  rainfallMm: number;
  irrigationGrossMm: number;
  runoffMm?: number;
};
export type SoilWaterBalanceConfig = {
  fieldCapacityPct: number;
  wiltingPointPct: number;
  rootDepthM: number;
  allowableDepletionFraction: number;
  applicationEfficiencyFraction: number;
  initialDepletionMm?: number;
};
export type DailyWaterBalanceRow = {
  day: string;
  totalAvailableWaterMm: number;
  readilyAvailableWaterMm: number;
  depletionStartMm: number;
  rainfallInfiltrationMm: number;
  netIrrigationMm: number;
  deepPercolationMm: number;
  cropStressCoefficient: number;
  potentialEtMm: number;
  actualEtMm: number;
  depletionEndMm: number;
  waterBalanceResidualMm: number;
  stressed: boolean;
};
export type WaterBalanceIssue = { field: string; message: string };

const finite = (n: number) => Number.isFinite(n);
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function validateSoilWaterBalanceConfig(config: SoilWaterBalanceConfig): WaterBalanceIssue[] {
  const issues: WaterBalanceIssue[] = [];
  if (!finite(config.fieldCapacityPct) || config.fieldCapacityPct < 0 || config.fieldCapacityPct > 100)
    issues.push({ field: 'fieldCapacityPct', message: 'Field capacity must be between 0 and 100 percent by volume.' });
  if (!finite(config.wiltingPointPct) || config.wiltingPointPct < 0 || config.wiltingPointPct > 100)
    issues.push({ field: 'wiltingPointPct', message: 'Wilting point must be between 0 and 100 percent by volume.' });
  if (finite(config.fieldCapacityPct) && finite(config.wiltingPointPct) && config.fieldCapacityPct <= config.wiltingPointPct)
    issues.push({ field: 'fieldCapacityPct', message: 'Field capacity must exceed permanent wilting point.' });
  if (!finite(config.rootDepthM) || config.rootDepthM <= 0)
    issues.push({ field: 'rootDepthM', message: 'Effective root depth must be greater than zero.' });
  if (!finite(config.allowableDepletionFraction) || config.allowableDepletionFraction <= 0 || config.allowableDepletionFraction > 1)
    issues.push({ field: 'allowableDepletionFraction', message: 'Allowable depletion fraction must be greater than zero and no more than one.' });
  if (!finite(config.applicationEfficiencyFraction) || config.applicationEfficiencyFraction <= 0 || config.applicationEfficiencyFraction > 1)
    issues.push({ field: 'applicationEfficiencyFraction', message: 'Application efficiency must be greater than zero and no more than one.' });
  if (config.initialDepletionMm === undefined || !finite(config.initialDepletionMm) || config.initialDepletionMm < 0)
    issues.push({ field: 'initialDepletionMm', message: 'Initial root-zone depletion must be explicitly supplied as a finite non-negative depth.' });
  if (finite(config.fieldCapacityPct) && finite(config.wiltingPointPct) && finite(config.rootDepthM) &&
      config.fieldCapacityPct > config.wiltingPointPct && config.rootDepthM > 0 &&
      finite(config.initialDepletionMm ?? NaN) &&
      config.initialDepletionMm! > (config.fieldCapacityPct-config.wiltingPointPct)/100*1000*config.rootDepthM)
    issues.push({ field: 'initialDepletionMm', message: 'Initial depletion cannot exceed total available root-zone water.' });
  return issues;
}

/**
 * Simulates one row per supplied day in input order. Rainfall runoff is an
 * explicit input; rainfall infiltration is rainfall minus runoff. Gross
 * irrigation is reduced by application efficiency before entering the root
 * zone. Water above field capacity is reported as deep percolation.
 *
 * FAO-56 stress coefficient: Ks=1 while depletion <= RAW, then decreases
 * linearly to zero at TAW. This simplified daily bucket assumes a fixed root
 * depth over the supplied period and does not model capillary rise, lateral
 * redistribution, salinity, preferential flow or groundwater contribution.
 */
export function simulateDailySoilWaterBalance(
  config: SoilWaterBalanceConfig,
  days: DailyWaterBalanceInput[],
): DailyWaterBalanceRow[] {
  const issues = validateSoilWaterBalanceConfig(config);
  if (issues.length) throw new Error('Invalid soil-water configuration: ' + issues.map(x => x.message).join(' '));
  if (!Array.isArray(days) || days.length === 0) throw new Error('At least one daily weather/irrigation record is required.');

  const taw = (config.fieldCapacityPct - config.wiltingPointPct) / 100 * 1000 * config.rootDepthM;
  const raw = taw * config.allowableDepletionFraction;
  let depletion = clamp(config.initialDepletionMm ?? 0, 0, taw);

  return days.map((day, index) => {
    for (const [field, value] of Object.entries({
      etcMm: day.etcMm, rainfallMm: day.rainfallMm,
      irrigationGrossMm: day.irrigationGrossMm, runoffMm: day.runoffMm ?? 0,
    })) {
      if (!finite(value) || value < 0) throw new RangeError('Day ' + index + ': ' + field + ' must be finite and non-negative.');
    }
    if (typeof day.day !== 'string' || !day.day.trim()) throw new Error('Day ' + index + ' requires a date or day label.');

    const start = depletion;
    const runoff = day.runoffMm ?? 0;
    if (runoff > day.rainfallMm) throw new RangeError('Day ' + index + ': runoff cannot exceed rainfall.');
    const rainInfiltration = day.rainfallMm - runoff;
    const netIrrigation = day.irrigationGrossMm * config.applicationEfficiencyFraction;
    const incoming = rainInfiltration + netIrrigation;
    const storedBeforeEt = start - incoming;
    const deepPercolation = Math.max(0, -storedBeforeEt);
    const depletionBeforeEt = clamp(storedBeforeEt, 0, taw);
    const ks = depletionBeforeEt <= raw || taw === raw
      ? 1
      : clamp((taw - depletionBeforeEt) / (taw - raw), 0, 1);
    const actualEt = Math.min(day.etcMm * ks, taw - depletionBeforeEt);
    const end = clamp(depletionBeforeEt + actualEt, 0, taw);
    const residual = start + actualEt + deepPercolation - rainInfiltration - netIrrigation - end;

    depletion = end;
    return {
      day: day.day, totalAvailableWaterMm: taw, readilyAvailableWaterMm: raw,
      depletionStartMm: start, rainfallInfiltrationMm: rainInfiltration,
      netIrrigationMm: netIrrigation, deepPercolationMm: deepPercolation,
      cropStressCoefficient: ks, potentialEtMm: day.etcMm, actualEtMm: actualEt,
      depletionEndMm: end, waterBalanceResidualMm: residual, stressed: ks < 1,
    };
  });
}
