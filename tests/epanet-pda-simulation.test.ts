import { describe, expect, it } from 'vitest';
import { InitHydOption, LinkProperty, Project, Workspace } from 'epanet-js';
import { toInp } from '../EpanetEnginePanel';

describe('EPANET pressure-dependent demand execution', () => {
  async function runSinglePipe(demandModel: 'DDA' | 'PDA') {
    const network: any = {
      nodes: [
        { id: 'R1', kind: 'R', x: 0, y: 0, elevation: 0, demand: 0, head: 5, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0 },
        { id: 'J1', kind: 'J', x: 100, y: 0, elevation: 0, demand: 10, head: 0, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0 },
      ],
      links: [
        { id: 'P1', kind: 'pipe', from: 'R1', to: 'J1', length: 100, diameter: 150, roughness: 130, minorLoss: 0, status: 'Open', valveType: 'PRV', setting: 30, pumpCurve: '20:55' },
      ],
      settings: {
        duration: 0, step: 1, patternStep: 1, demandPattern: '', minPressure: 0, maxPressure: 60,
        minVelocity: 0, maxVelocity: 2, headloss: 'H-W', demandModel,
        minimumPressure: 0, requiredPressure: 20, pressureExponent: 0.5,
        qualityMode: 'none', qualityUnits: 'Chlorine', qualityStepMinutes: 5,
        qualityBulkReaction: -0.5, qualityWallReaction: -0.1, emitterExponent: 0.5,
        tankControls: [], timeControls: [], ruleControls: [],
      },
    };
    const workspace = new Workspace();
    await workspace.loadModule();
    const project = new Project(workspace);
    workspace.writeFile('pda-check.inp', toInp(network));
    let opened = false;
    let hydraulicsOpen = false;
    try {
      project.open('pda-check.inp', 'pda-check.rpt', 'pda-check.bin');
      opened = true;
      project.openH();
      hydraulicsOpen = true;
      project.initH(InitHydOption.SaveAndInit);
      project.runH();
      return project.getLinkValue(project.getLinkIndex('P1'), LinkProperty.Flow);
    } finally {
      if (hydraulicsOpen) project.closeH();
      if (opened) project.close();
    }
  }

  it('delivers less than full requested demand when pressure is below the required PDA pressure', async () => {
    const ddaFlow = await runSinglePipe('DDA');
    const pdaFlow = await runSinglePipe('PDA');
    expect(Math.abs(ddaFlow)).toBeCloseTo(10, 0);
    expect(Math.abs(pdaFlow)).toBeGreaterThan(0);
    expect(Math.abs(pdaFlow)).toBeLessThan(Math.abs(ddaFlow));
  });
});
