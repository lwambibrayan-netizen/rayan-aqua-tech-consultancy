/**
 * Engineering acceptance and diagnostics shared by the EPANET workspace.
 * This module evaluates returned solver data; it does not replace EPANET hydraulics
 * or water-quality chemistry with approximations.
 */
export type EpanetNodeRecord = {
  id: string;
  elevationM?: number;
  pressureM?: number;
  headM?: number;
  demandLps?: number;
  source?: boolean;
};
export type EpanetLinkRecord = {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  kind?: 'pipe' | 'pump' | 'valve' | string;
  lengthM?: number;
  diameterMm?: number;
  velocityMs?: number;
  flowLps?: number;
  headlossM?: number;
  status?: 'OPEN' | 'CLOSED' | string;
};
export type NetworkIssue = {
  severity: 'error' | 'warning';
  code: string;
  elementId?: string;
  message: string;
};
export type NetworkValidation = { valid: boolean; issues: NetworkIssue[]; unreachableNodeIds: string[] };

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Checks IDs, link endpoints, basic hydraulic dimensions and reachability from declared sources. */
export function validateEpanetNetwork(
  nodes: EpanetNodeRecord[],
  links: EpanetLinkRecord[],
): NetworkValidation {
  const issues: NetworkIssue[] = [];
  const nodeIds = new Set<string>();
  const linkIds = new Set<string>();
  for (const node of nodes) {
    if (!node.id?.trim()) issues.push({ severity: 'error', code: 'NODE_ID_EMPTY', message: 'A node has an empty ID.' });
    else if (nodeIds.has(node.id)) issues.push({ severity: 'error', code: 'NODE_ID_DUPLICATE', elementId: node.id, message: 'Duplicate node ID.' });
    nodeIds.add(node.id);
    if (node.elevationM === undefined) issues.push({ severity: 'error', code: 'NODE_ELEVATION_MISSING', elementId: node.id, message: 'Node elevation is required in metres.' });
    else if (!finite(node.elevationM)) issues.push({ severity: 'error', code: 'NODE_ELEVATION_INVALID', elementId: node.id, message: 'Node elevation must be finite metres.' });
    if (node.demandLps !== undefined && (!finite(node.demandLps) || node.demandLps < 0)) issues.push({ severity: 'error', code: 'NODE_DEMAND_INVALID', elementId: node.id, message: 'Junction demand must be a finite non-negative value in L/s.' });
  }
  const adjacency = new Map<string, Set<string>>(nodes.map(node => [node.id, new Set<string>()]));
  for (const link of links) {
    if (!link.id?.trim()) issues.push({ severity: 'error', code: 'LINK_ID_EMPTY', message: 'A link has an empty ID.' });
    else if (linkIds.has(link.id)) issues.push({ severity: 'error', code: 'LINK_ID_DUPLICATE', elementId: link.id, message: 'Duplicate link ID.' });
    linkIds.add(link.id);
    if (link.fromNodeId === link.toNodeId) issues.push({ severity: 'error', code: 'LINK_SELF_LOOP', elementId: link.id, message: 'A link cannot connect a node to itself.' });
    if (!nodeIds.has(link.fromNodeId) && !nodes.some(node => node.id === link.fromNodeId)) {
      issues.push({ severity: 'error', code: 'LINK_FROM_NODE_MISSING', elementId: link.id, message: 'Link start node does not exist: ' + link.fromNodeId });
    }
    if (!nodes.some(node => node.id === link.toNodeId)) {
      issues.push({ severity: 'error', code: 'LINK_TO_NODE_MISSING', elementId: link.id, message: 'Link end node does not exist: ' + link.toNodeId });
    }
    if (link.kind === 'pipe' && (!finite(link.lengthM) || link.lengthM <= 0)) {
      issues.push({ severity: 'error', code: 'PIPE_LENGTH_INVALID', elementId: link.id, message: 'Pipe length must be a positive finite value in metres.' });
    }
    if (link.kind === 'pipe' && (!finite(link.diameterMm) || link.diameterMm <= 0)) {
      issues.push({ severity: 'error', code: 'PIPE_DIAMETER_INVALID', elementId: link.id, message: 'Pipe diameter must be a positive finite value in millimetres.' });
    }
    if (link.status?.toUpperCase() !== 'CLOSED' && nodes.some(node => node.id === link.fromNodeId) && nodes.some(node => node.id === link.toNodeId)) {
      adjacency.get(link.fromNodeId)?.add(link.toNodeId);
      adjacency.get(link.toNodeId)?.add(link.fromNodeId);
    }
  }
  const sources = nodes.filter(node => node.source).map(node => node.id);
  const visited = new Set<string>();
  const queue = [...sources];
  while (queue.length) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of adjacency.get(current) ?? []) if (!visited.has(next)) queue.push(next);
  }
  const unreachableNodeIds = sources.length ? nodes.filter(node => !visited.has(node.id)).map(node => node.id) : [];
  if (!sources.length && nodes.length) issues.push({ severity: 'warning', code: 'SOURCE_NOT_DECLARED', message: 'No reservoir or fixed-head source was declared; source reachability was not evaluated.' });
  for (const id of unreachableNodeIds) issues.push({ severity: 'warning', code: 'NODE_UNREACHABLE_FROM_SOURCE', elementId: id, message: 'Node is not connected to any declared source.' });
  return { valid: !issues.some(issue => issue.severity === 'error'), issues, unreachableNodeIds };
}

export type HydraulicLimits = {
  minPressureM?: number;
  maxPressureM?: number;
  minVelocityMs?: number;
  maxVelocityMs?: number;
  maxHeadlossMPerKm?: number;
};
/** EPANET reports pipe headloss as metres per 1000 metres; valves report total loss and pumps report negative head gain. Normalize pipe values to total metres for reporting and later gradient checks. */
export function epanetHeadlossToTotalM(rawHeadloss: number, kind: 'pipe' | 'pump' | 'valve', lengthM?: number): number {
  if (!finite(rawHeadloss)) return rawHeadloss;
  if (kind !== 'pipe') return rawHeadloss;
  if (!finite(lengthM) || lengthM <= 0) return Number.NaN;
  return rawHeadloss * lengthM / 1000;
}

export type HydraulicFinding = {
  severity: 'error' | 'warning';
  code: 'PRESSURE_LOW' | 'PRESSURE_HIGH' | 'VELOCITY_LOW' | 'VELOCITY_HIGH' | 'HEADLOSS_HIGH' | 'RESULT_NONFINITE';
  elementId: string;
  timeSeconds?: number;
  actual: number;
  limit: number;
  message: string;
};

/** Applies project-defined criteria to one solver snapshot; limits are never silently hardcoded. */
export function assessHydraulicSnapshot(
  nodes: Array<{ id: string; pressureM: number }>,
  links: Array<{ id: string; velocityMs: number; headlossM: number; lengthM?: number }>,
  limits: HydraulicLimits,
): HydraulicFinding[] {
  const findings: HydraulicFinding[] = [];
  for (const node of nodes) {
    if (!finite(node.pressureM)) {
      findings.push({ severity: 'error', code: 'RESULT_NONFINITE', elementId: node.id, actual: node.pressureM, limit: 0, message: 'Node pressure result is not finite.' });
      continue;
    }
    if (finite(limits.minPressureM) && node.pressureM < limits.minPressureM) findings.push({ severity: 'warning', code: 'PRESSURE_LOW', elementId: node.id, actual: node.pressureM, limit: limits.minPressureM, message: 'Pressure is below the configured minimum.' });
    if (finite(limits.maxPressureM) && node.pressureM > limits.maxPressureM) findings.push({ severity: 'warning', code: 'PRESSURE_HIGH', elementId: node.id, actual: node.pressureM, limit: limits.maxPressureM, message: 'Pressure exceeds the configured maximum.' });
  }
  for (const link of links) {
    if (!finite(link.velocityMs) || !finite(link.headlossM)) {
      findings.push({ severity: 'error', code: 'RESULT_NONFINITE', elementId: link.id, actual: Number.NaN, limit: 0, message: 'Link velocity or headloss result is not finite.' });
      continue;
    }
    const velocityMagnitude = Math.abs(link.velocityMs);
    if (finite(limits.minVelocityMs) && velocityMagnitude < limits.minVelocityMs) findings.push({ severity: 'warning', code: 'VELOCITY_LOW', elementId: link.id, actual: velocityMagnitude, limit: limits.minVelocityMs, message: 'Absolute velocity is below the configured minimum.' });
    if (finite(limits.maxVelocityMs) && Math.abs(link.velocityMs) > limits.maxVelocityMs) findings.push({ severity: 'warning', code: 'VELOCITY_HIGH', elementId: link.id, actual: Math.abs(link.velocityMs), limit: limits.maxVelocityMs, message: 'Absolute velocity exceeds the configured maximum.' });
    if (finite(limits.maxHeadlossMPerKm) && finite(link.lengthM) && link.lengthM > 0) {
      const gradient = Math.abs(link.headlossM) / link.lengthM * 1000;
      if (gradient > limits.maxHeadlossMPerKm) findings.push({ severity: 'warning', code: 'HEADLOSS_HIGH', elementId: link.id, actual: gradient, limit: limits.maxHeadlossMPerKm, message: 'Headloss gradient exceeds the configured maximum.' });
    }
  }
  return findings;
}

export type WaterQualitySample = {
  timeSeconds: number;
  nodeId: string;
  ageHours?: number;
  chlorineMgL?: number;
  sourceTracePercent?: number;
};
export type WaterQualityLimits = { maxAgeHours?: number; minChlorineMgL?: number; minSourceTracePercent?: number };
export type WaterQualityFinding = {
  code: 'QUALITY_TIME_INVALID' | 'QUALITY_SAMPLE_MISSING' | 'QUALITY_NODE_UNKNOWN' | 'WATER_AGE_HIGH' | 'CHLORINE_LOW' | 'SOURCE_TRACE_LOW' | 'SOURCE_TRACE_INVALID';
  nodeId: string;
  timeSeconds: number;
  actual?: number;
  limit?: number;
  message: string;
};

/** Validates native EPANET quality samples and evaluates optional project quality criteria. */
export function assessWaterQuality(
  samples: WaterQualitySample[],
  expectedNodeIds: string[],
  reportStepSeconds: number,
  limits: WaterQualityLimits = {},
  expectedTimeSeconds?: number,
): WaterQualityFinding[] {
  const findings: WaterQualityFinding[] = [];
  const expectedTimeValid = expectedTimeSeconds === undefined || (finite(expectedTimeSeconds) && expectedTimeSeconds >= 0);
  if (!expectedTimeValid) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: '*', timeSeconds: 0, message: 'Expected water-quality solver time must be finite and non-negative.' });
  const fallbackTime = expectedTimeValid && finite(expectedTimeSeconds) ? expectedTimeSeconds : 0;
  if (!finite(reportStepSeconds) || reportStepSeconds <= 0) {
    findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: '*', timeSeconds: 0, message: 'Water-quality report timestep must be a positive number of seconds.' });
    return findings;
  }
  const seen = new Set<string>();
  const nodesByTime = new Map<number, Set<string>>();
  for (const sample of samples) {
    const sampleTimeValid = finite(sample.timeSeconds) && sample.timeSeconds >= 0;
    const effectiveTime = sampleTimeValid ? sample.timeSeconds : fallbackTime;
    const atTime = nodesByTime.get(effectiveTime) ?? new Set<string>();
    atTime.add(sample.nodeId);
    nodesByTime.set(effectiveTime, atTime);
    const key = effectiveTime + '|' + sample.nodeId;
    if (!sampleTimeValid) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: sample.nodeId, timeSeconds: effectiveTime, message: 'Water-quality sample time must be finite and non-negative.' });
    if (expectedTimeSeconds !== undefined && expectedTimeValid && sampleTimeValid && Math.abs(sample.timeSeconds - expectedTimeSeconds) > Math.max(1, reportStepSeconds * 1e-6)) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, message: 'Water-quality sample does not match the expected native EPANET quality timestep.' });
    if (!expectedNodeIds.includes(sample.nodeId)) findings.push({ code: 'QUALITY_NODE_UNKNOWN', nodeId: sample.nodeId, timeSeconds: effectiveTime, message: 'Water-quality result references a node that is not present in the model.' });
    if (seen.has(key)) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: sample.nodeId, timeSeconds: effectiveTime, message: 'Duplicate water-quality sample for this node and time.' });
    seen.add(key);
    if (sample.ageHours !== undefined) {
      if (!finite(sample.ageHours) || sample.ageHours < 0) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, message: 'Water age must be a non-negative finite number of hours.' });
      else if (finite(limits.maxAgeHours) && sample.ageHours > limits.maxAgeHours) findings.push({ code: 'WATER_AGE_HIGH', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, actual: sample.ageHours, limit: limits.maxAgeHours, message: 'Water age exceeds the configured maximum.' });
    }
    if (sample.chlorineMgL !== undefined) {
      if (!finite(sample.chlorineMgL) || sample.chlorineMgL < 0) findings.push({ code: 'QUALITY_TIME_INVALID', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, message: 'Chlorine concentration must be a non-negative finite value in mg/L.' });
      else if (finite(limits.minChlorineMgL) && sample.chlorineMgL < limits.minChlorineMgL) findings.push({ code: 'CHLORINE_LOW', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, actual: sample.chlorineMgL, limit: limits.minChlorineMgL, message: 'Chlorine residual is below the configured minimum.' });
    }
    if (sample.sourceTracePercent !== undefined) {
      if (!finite(sample.sourceTracePercent) || sample.sourceTracePercent < 0 || sample.sourceTracePercent > 100) findings.push({ code: 'SOURCE_TRACE_INVALID', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, actual: sample.sourceTracePercent, message: 'Source-tracing percentage must be between 0 and 100.' });
      else if (finite(limits.minSourceTracePercent) && sample.sourceTracePercent < limits.minSourceTracePercent) findings.push({ code: 'SOURCE_TRACE_LOW', nodeId: sample.nodeId, timeSeconds: sample.timeSeconds, actual: sample.sourceTracePercent, limit: limits.minSourceTracePercent, message: 'Source contribution is below the configured minimum.' });
    }
  }
  for (const [timeSeconds, sampledNodeIds] of nodesByTime) {
    for (const nodeId of expectedNodeIds) {
      if (!sampledNodeIds.has(nodeId)) findings.push({ code: 'QUALITY_SAMPLE_MISSING', nodeId, timeSeconds, message: 'No water-quality sample was returned for this node at this quality timestep.' });
    }
  }
  if (!nodesByTime.size && expectedNodeIds.length) for (const nodeId of new Set(expectedNodeIds)) findings.push({ code: 'QUALITY_SAMPLE_MISSING', nodeId, timeSeconds: fallbackTime, message: 'No water-quality sample was returned for this node at the expected solver time.' });
  return findings;
}

export type EmitterLeakage = { flowLps: number; flowM3h: number };
/** Computes the EPANET emitter relationship Q = C * P^n; coefficient units follow the selected pressure unit. */
export function calculateEmitterLeakage(
  pressureM: number,
  coefficientLpsPerMExponent: number,
  exponent = 0.5,
): EmitterLeakage {
  if (!finite(pressureM) || !finite(coefficientLpsPerMExponent) || !finite(exponent) || coefficientLpsPerMExponent < 0 || exponent <= 0) {
    throw new Error('Emitter pressure, coefficient and exponent must be finite; coefficient must be non-negative and exponent positive.');
  }
  const flowLps = pressureM <= 0 ? 0 : coefficientLpsPerMExponent * Math.pow(pressureM, exponent);
  return { flowLps, flowM3h: flowLps * 3.6 };
}
