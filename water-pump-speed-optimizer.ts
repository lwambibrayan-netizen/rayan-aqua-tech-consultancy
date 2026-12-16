import { runEpanetHydraulicSimulation } from './water-epanet-runner';
import type { HydraulicResults } from './water-epanet-bridge';

export type PumpSpeedSweepOptions = {
  pumpId: string;
  speedCandidates: number[];
  pumpEfficiencyPct: number;
  tariffKshPerKwh: number;
  minimumPressureM: number;
  maximumPressureM?: number;
  maximumVelocityMs: number;
};
export type PumpSpeedCandidate = {
  speed: number; feasible: boolean; issues: string[];
  energyKwh: number; costKsh: number; deliveredVolumeM3: number;
  specificEnergyKwhPerM3: number | null; peakInputPowerKw: number;
  minimumPressureM: number | null; maximumPressureM: number | null;
  maximumVelocityMs: number | null; tankLevelsWithinLimits: boolean; engine: string;
};
export type PumpSpeedSweepResult = {
  pumpId: string; candidates: PumpSpeedCandidate[];
  recommendedSpeed: number | null; engine: string;
};
type SimulationOutput = { results: HydraulicResults[]; engine: string; report: string };
type Simulator = (input: string) => Promise<SimulationOutput>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function sectionRows(input: string, name: string): string[][] {
  const rows: string[][] = [];
  let section = '';
  for (const raw of input.replace(/\r/g, '').split('\n')) {
    const line = raw.split(';')[0].trim();
    if (!line) continue;
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) { section = header[1].toUpperCase(); continue; }
    if (section === name.toUpperCase()) rows.push(line.split(/\s+/));
  }
  return rows;
}
export function setEpanetPumpSpeed(input: string, pumpId: string, speed: number): string {
  if (!finite(speed) || speed <= 0) throw new Error('Pump speed must be a positive finite multiplier.');
  let section = '';
  let found = false;
  const lines = input.replace(/\r/g, '').split('\n').map(raw => {
    const header = raw.trim().match(/^\[([^\]]+)\]$/);
    if (header) { section = header[1].toUpperCase(); return raw; }
    if (section !== 'PUMPS' || !raw.trim() || raw.trim().startsWith(';')) return raw;
    const parts = raw.split(';');
    const tokens = parts[0].trim().split(/\s+/);
    if (tokens[0]?.toUpperCase() !== pumpId.toUpperCase()) return raw;
    if (found) throw new Error('Pump ID ' + pumpId + ' occurs more than once in [PUMPS].');
    found = true;
    const speedIndex = tokens.findIndex(token => token.toUpperCase() === 'SPEED');
    if (speedIndex >= 0) tokens.splice(speedIndex, 2);
    const patternIndex = tokens.findIndex(token => token.toUpperCase() === 'PATTERN');
    tokens.splice(patternIndex >= 0 ? patternIndex : tokens.length, 0, 'SPEED', String(speed));
    return tokens.join(' ') + (parts.length > 1 ? ';' + parts.slice(1).join(';') : '');
  });
  if (!found) throw new Error('Pump ' + pumpId + ' was not found in the EPANET [PUMPS] section.');
  return lines.join('\n');
}
function pumpTopologies(input: string): Array<{ id: string; from: string; to: string }> {
  return sectionRows(input, 'PUMPS').filter(row => row.length >= 3).map(row => ({ id: row[0], from: row[1], to: row[2] }));
}
async function evaluateCandidate(input: string, options: PumpSpeedSweepOptions, speed: number, simulate: Simulator): Promise<PumpSpeedCandidate> {
  const candidateInput = setEpanetPumpSpeed(input, options.pumpId, speed);
  const output = await simulate(candidateInput);
  const results = output.results;
  const junctionIds = new Set(sectionRows(candidateInput, 'JUNCTIONS').map(row => row[0]));
  const pipeIds = new Set(sectionRows(candidateInput, 'PIPES').map(row => row[0]));
  const tanks = sectionRows(candidateInput, 'TANKS').map(row => ({id:row[0],elevation:Number(row[1]),minimum:Number(row[3]),maximum:Number(row[4])}));
  const pumps = pumpTopologies(candidateInput);
  if (!pumps.some(pump => pump.id.toUpperCase() === options.pumpId.toUpperCase())) throw new Error('Pump ' + options.pumpId + ' was not found in the EPANET [PUMPS] section.');
  if (!junctionIds.size) throw new Error('Pump optimisation requires at least one [JUNCTIONS] row.');
  if (!results.length) throw new Error('EPANET returned no hydraulic results for speed ' + speed + '.');
  let energyKwh = 0, deliveredVolumeM3 = 0, peakInputPowerKw = 0;
  let minimumPressureM = Infinity, maximumPressureM = -Infinity, maximumVelocityMs = 0, tankLevelsWithinLimits = true;
  const issues: string[] = [];
  results.forEach(frame=>tanks.forEach(tank=>{const node=frame.nodes.find(item=>item.id===tank.id);if(!node||!finite(node.headM)||!finite(tank.elevation)||!finite(tank.minimum)||!finite(tank.maximum)){tankLevelsWithinLimits=false;return;}const level=node.headM-tank.elevation;if(level<tank.minimum-1e-8||level>tank.maximum+1e-8)tankLevelsWithinLimits=false;}));
  for (let index = 0; index < results.length - 1; index++) {
    const frame = results[index], next = results[index + 1];
    const dt = next.timeSeconds - frame.timeSeconds;
    if (!finite(dt) || dt <= 0) continue;
    const nodes = new Map(frame.nodes.map(node => [node.id, node]));
    frame.nodes.filter(node => junctionIds.has(node.id)).forEach(node => {
      if (finite(node.pressureM)) {
        minimumPressureM = Math.min(minimumPressureM, node.pressureM);
        maximumPressureM = Math.max(maximumPressureM, node.pressureM);
      }
      if (finite(node.demandLps)) deliveredVolumeM3 += Math.max(0, node.demandLps) * dt / 1000;
    });
    frame.links.filter(link => pipeIds.has(link.id)).forEach(link => {
      if (finite(link.velocityMs)) maximumVelocityMs = Math.max(maximumVelocityMs, Math.abs(link.velocityMs));
    });
    let stationPowerKw = 0;
    pumps.forEach(pump => {
      const link = frame.links.find(item => item.id.toUpperCase() === pump.id.toUpperCase());
      if (!link || link.status !== 'OPEN' || !finite(link.flowLps) || link.flowLps <= 0) return;
      const upstream = nodes.get(pump.from), downstream = nodes.get(pump.to);
      if (!upstream || !downstream || !finite(upstream.headM) || !finite(downstream.headM)) return;
      const headGain = Math.max(0, downstream.headM - upstream.headM);
      stationPowerKw += 0.00981 * link.flowLps * headGain / (options.pumpEfficiencyPct / 100);
    });
    energyKwh += stationPowerKw * dt / 3600;
    peakInputPowerKw = Math.max(peakInputPowerKw, stationPowerKw);
  }
  if (!finite(minimumPressureM)) minimumPressureM = NaN;
  if (!finite(maximumPressureM)) maximumPressureM = NaN;
  if (!finite(minimumPressureM) || minimumPressureM + 1e-8 < options.minimumPressureM) issues.push('Minimum junction pressure is below the required limit or unavailable.');
  if (options.maximumPressureM !== undefined && (!finite(maximumPressureM) || maximumPressureM - 1e-8 > options.maximumPressureM)) issues.push('Maximum junction pressure exceeds the permitted limit or is unavailable.');
  if (!finite(maximumVelocityMs) || maximumVelocityMs - 1e-8 > options.maximumVelocityMs) issues.push('Maximum pipe velocity exceeds the permitted limit or is unavailable.');
  if (!tankLevelsWithinLimits) issues.push('One or more tank levels violate their configured minimum/maximum operating limits.');
  if (deliveredVolumeM3 <= 0) issues.push('EPANET produced no positive junction-demand volume.');
  if (energyKwh <= 0) issues.push('EPANET produced no positive pump energy for this candidate.');
  const costKsh = energyKwh * options.tariffKshPerKwh;
  return {
    speed, feasible: issues.length === 0, issues, energyKwh, costKsh, deliveredVolumeM3,
    specificEnergyKwhPerM3: deliveredVolumeM3 > 0 ? energyKwh / deliveredVolumeM3 : null,
    peakInputPowerKw,
    minimumPressureM: finite(minimumPressureM) ? minimumPressureM : null,
    maximumPressureM: finite(maximumPressureM) ? maximumPressureM : null,
    maximumVelocityMs: finite(maximumVelocityMs) ? maximumVelocityMs : null,
    tankLevelsWithinLimits,
    engine: output.engine,
  };
}
export async function runEpanetPumpSpeedSweep(
  input: string, options: PumpSpeedSweepOptions, simulate: Simulator = runEpanetHydraulicSimulation
): Promise<PumpSpeedSweepResult> {
  if (!input.trim() || !input.includes('[END]')) throw new Error('A complete EPANET INP model ending with [END] is required.');
  if (!options.pumpId.trim()) throw new Error('Select a pump to optimise.');
  if (!finite(options.pumpEfficiencyPct) || options.pumpEfficiencyPct <= 0 || options.pumpEfficiencyPct > 100) throw new Error('Pump efficiency must be greater than 0 and no more than 100 percent.');
  if (!finite(options.tariffKshPerKwh) || options.tariffKshPerKwh < 0) throw new Error('Electricity tariff must be a non-negative finite value.');
  if (!finite(options.minimumPressureM) || !finite(options.maximumVelocityMs) || options.maximumVelocityMs <= 0) throw new Error('Valid minimum pressure and maximum velocity limits are required.');
  if (options.maximumPressureM !== undefined && (!finite(options.maximumPressureM) || options.maximumPressureM <= options.minimumPressureM)) throw new Error('Maximum pressure must be greater than minimum pressure.');
  const speeds = [...new Set(options.speedCandidates)].sort((a, b) => a - b);
  if (!speeds.length || speeds.some(speed => !finite(speed) || speed <= 0)) throw new Error('Provide one or more positive finite pump speed candidates.');
  if (speeds.length > 20) throw new Error('A pump-speed sweep is limited to 20 candidate speeds per run.');
  const candidates: PumpSpeedCandidate[] = [];
  for (const speed of speeds) candidates.push(await evaluateCandidate(input, options, speed, simulate));
  const feasible = candidates.filter(candidate => candidate.feasible).sort((a, b) =>
    a.costKsh - b.costKsh ||
    (a.specificEnergyKwhPerM3 ?? Infinity) - (b.specificEnergyKwhPerM3 ?? Infinity) ||
    a.speed - b.speed
  );
  return { pumpId: options.pumpId, candidates, recommendedSpeed: feasible[0]?.speed ?? null, engine: candidates[0]?.engine ?? 'OWA-EPANET' };
}
