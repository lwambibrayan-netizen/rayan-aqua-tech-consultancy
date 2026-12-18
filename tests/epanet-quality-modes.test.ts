import { describe, expect, it } from 'vitest';
import { InitHydOption, NodeProperty, Project, Workspace } from 'epanet-js';
import { toInp } from '../EpanetEnginePanel';

async function simulateQuality(mode: 'age' | 'chemical' | 'trace') {
  const network: any = {
    nodes: [
      { id: 'R1', kind: 'R', x: 0, y: 0, elevation: 0, demand: 0, head: 50, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0, initialQuality: 0 },
      { id: 'J1', kind: 'J', x: 100, y: 0, elevation: 0, demand: 1, head: 0, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0, initialQuality: 0 },
    ],
    links: [
      { id: 'P1', kind: 'pipe', from: 'R1', to: 'J1', length: 100, diameter: 200, roughness: 130, minorLoss: 0, status: 'Open', valveType: 'PRV', setting: 30, pumpCurve: '20:55' },
    ],
    settings: {
      duration: 1, step: 1, patternStep: 1, demandPattern: '', minPressure: 0, maxPressure: 60,
      minVelocity: 0, maxVelocity: 2, headloss: 'H-W', qualityMode: mode, qualityUnits: 'Chlorine',
      qualityStepMinutes: 5, qualitySourceNode: 'R1', qualitySourceConcentration: 1,
      qualityTraceNode: 'R1', qualityBulkReaction: -0.1, qualityWallReaction: -0.1,
      qualityMinResidual: 0.1, maxWaterAgeHours: 24, minSourceContributionPct: 80,
      emitterExponent: 0.5, tankControls: [], timeControls: [], ruleControls: [],
    },
  };
  const workspace = new Workspace();
  await workspace.loadModule();
  const project = new Project(workspace);
  workspace.writeFile('quality-mode.inp', toInp(network));
  let opened = false, hydraulicsOpen = false, qualityOpen = false;
  try {
    project.open('quality-mode.inp', 'quality-mode.rpt', 'quality-mode.bin'); opened = true;
    project.openH(); hydraulicsOpen = true; project.initH(InitHydOption.SaveAndInit);
    let dt = Infinity, hydraulicPeriods = 0;
    do {
      project.runH(); hydraulicPeriods += 1; dt = project.nextH();
      if (hydraulicPeriods > 100) throw new Error('Hydraulic setup exceeded expected periods');
    } while (dt > 0);
    project.saveH(); project.closeH(); hydraulicsOpen = false;
    project.openQ(); qualityOpen = true; project.initQ(InitHydOption.Save);
    let qdt = Infinity, periods = 0, finalValue = Number.NaN, minimum = Infinity, maximum = -Infinity;
    const index = project.getNodeIndex('J1');
    do {
      project.runQ(); periods += 1;
      const value = project.getNodeValue(index, NodeProperty.Quality);
      expect(Number.isFinite(value)).toBe(true);
      minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); finalValue = value;
      qdt = project.stepQ();
      if (periods > 1000) throw new Error('Water-quality test exceeded expected quality periods');
    } while (qdt > 0);
    project.closeQ(); qualityOpen = false;
    return { periods, finalValue, minimum, maximum };
  } finally {
    if (qualityOpen) project.closeQ();
    if (hydraulicsOpen) project.closeH();
    if (opened) project.close();
  }
}

describe('EPANET native water-quality modes', () => {
  it('runs water-age analysis at the configured five-minute quality timestep', async () => {
    const result = await simulateQuality('age');
    expect(result.periods).toBeGreaterThan(10);
    expect(result.minimum).toBeGreaterThanOrEqual(0);
    expect(result.maximum).toBeGreaterThan(0);
  });

  it('runs chemical residual analysis with source concentration and reaction coefficients', async () => {
    const result = await simulateQuality('chemical');
    expect(result.periods).toBeGreaterThan(10);
    expect(result.maximum).toBeGreaterThan(0);
    expect(result.finalValue).toBeGreaterThanOrEqual(0);
  });

  it('runs source tracing from the configured reservoir', async () => {
    const result = await simulateQuality('trace');
    expect(result.periods).toBeGreaterThan(10);
    expect(result.finalValue).toBeGreaterThan(0);
    expect(result.finalValue).toBeLessThanOrEqual(100);
  });
});
