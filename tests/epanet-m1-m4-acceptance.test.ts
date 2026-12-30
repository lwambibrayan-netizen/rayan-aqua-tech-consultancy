import { describe, expect, it } from 'vitest';
import { fromInp, validate } from '../EpanetEnginePanel';
import {
  assessHydraulicSnapshot,
  assessWaterQuality,
  calculateEmitterLeakage,
  epanetHeadlossToTotalM,
  validateEpanetNetwork,
} from '../water-epanet-acceptance';

describe('EPANET integrated M1-M4 engineering acceptance helpers', () => {
  it('rejects tanks with zero storage range even when the initial level is within the bounds', () => {
    const net = fromInp('[JUNCTIONS]\nJ1 100 5\n[RESERVOIRS]\nR1 200\n[TANKS]\nT1 100 0 0 0 5 0\n[PIPES]\nP1 R1 J1 1000 150 130 0 OPEN\nP2 J1 T1 100 150 130 0 OPEN\n[OPTIONS]\nUNITS LPS\n[END]');
    expect(validate(net).some(message => message.includes('minimum < maximum'))).toBe(true);
  });

  it('detects duplicate IDs, missing endpoints and disconnected nodes', () => {
    const result = validateEpanetNetwork(
      [{ id: 'R1', elevationM: 100, source: true }, { id: 'J1', elevationM: 90 }, { id: 'J1', elevationM: 90 }, { id: 'J2', elevationM: 85 }],
      [{ id: 'P1', fromNodeId: 'R1', toNodeId: 'J1', kind: 'pipe', lengthM: 100, diameterMm: 150 },
       { id: 'P2', fromNodeId: 'J1', toNodeId: 'MISSING', kind: 'pipe', lengthM: 50, diameterMm: 100 }],
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some(issue => issue.code === 'NODE_ID_DUPLICATE')).toBe(true);
    expect(result.issues.some(issue => issue.code === 'LINK_TO_NODE_MISSING')).toBe(true);
    expect(result.unreachableNodeIds).toContain('J2');
  });

  it('rejects nodes with missing or non-finite elevations', () => {
    const result = validateEpanetNetwork(
      [{ id: 'R1', source: true }, { id: 'J1', elevationM: Number.NaN }],
      [],
    );
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['NODE_ELEVATION_MISSING', 'NODE_ELEVATION_INVALID']));
  });

  it('does not treat a closed pipe as a live connection for source reachability', () => {
    const result = validateEpanetNetwork(
      [{ id: 'R1', elevationM: 100, source: true }, { id: 'J1', elevationM: 90 }],
      [{ id: 'P1', fromNodeId: 'R1', toNodeId: 'J1', kind: 'pipe', lengthM: 100, diameterMm: 150, status: 'CLOSED' }],
    );
    expect(result.unreachableNodeIds).toContain('J1');
  });

  it('requires finite positive pipe length and diameter before accepting a network', () => {
    const result = validateEpanetNetwork(
      [{ id: 'R1', elevationM: 100, source: true }, { id: 'J1', elevationM: 90 }],
      [{ id: 'P1', fromNodeId: 'R1', toNodeId: 'J1', kind: 'pipe' }],
    );
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['PIPE_LENGTH_INVALID', 'PIPE_DIAMETER_INVALID']));
  });

  it('does not apply pipe velocity limits to pumps, valves or closed pipes', () => {
    const findings = assessHydraulicSnapshot(
      [],
      [
        { id: 'P-CLOSED', kind: 'pipe', velocityMs: 0, headlossM: 0, lengthM: 100, status: 'Closed' },
        { id: 'PU1', kind: 'pump', velocityMs: 0, headlossM: 0, status: 'Open' },
        { id: 'V1', kind: 'valve', velocityMs: 0, headlossM: 0, status: 'Open' },
      ],
      { minVelocityMs: 0.3, maxVelocityMs: 2, maxHeadlossMPerKm: 10 },
    );
    expect(findings).toHaveLength(0);
  });

  it('converts EPANET pipe headloss gradients to total headloss while preserving valve loss and pump head gain', () => {
    expect(epanetHeadlossToTotalM(12)).toBe(12);
    expect(epanetHeadlossToTotalM(-15)).toBe(-15);
    expect(epanetHeadlossToTotalM(Number.NaN)).toBeNaN();
  });

  it('flags pressure, velocity and headloss against explicit project criteria', () => {
    const findings = assessHydraulicSnapshot(
      [{ id: 'J-LOW', pressureM: 8 }, { id: 'J-HIGH', pressureM: 75 }],
      [{ id: 'P-HIGH-V', velocityMs: 2.4, headlossM: 8, lengthM: 1000 }, { id: 'P-REVERSE-LOW-V', velocityMs: -0.1, headlossM: 1, lengthM: 1000 }],
      { minPressureM: 15, maxPressureM: 60, minVelocityMs: 0.3, maxVelocityMs: 2, maxHeadlossMPerKm: 5 },
    );
    expect(findings.map(item => item.code)).toEqual(expect.arrayContaining(['PRESSURE_LOW', 'PRESSURE_HIGH', 'VELOCITY_HIGH', 'VELOCITY_LOW', 'HEADLOSS_HIGH']));
  });

  it('validates quality sample coverage and evaluates age/chlorine limits', () => {
    const findings = assessWaterQuality(
      [{ timeSeconds: 3600, nodeId: 'J1', ageHours: 30, chlorineMgL: 0.05, sourceTracePercent: 20 }, { timeSeconds: 3600, nodeId: 'J2', sourceTracePercent: 101 }],
      ['J1', 'J2', 'J3'],
      300,
      { maxAgeHours: 24, minChlorineMgL: 0.2, minSourceTracePercent: 80 },
    );
    expect(findings.map(item => item.code)).toEqual(expect.arrayContaining(['WATER_AGE_HIGH', 'CHLORINE_LOW', 'SOURCE_TRACE_LOW', 'SOURCE_TRACE_INVALID', 'QUALITY_SAMPLE_MISSING']));
  });

  it('detects a node missing from an individual water-quality timestep', () => {
    const findings = assessWaterQuality(
      [{ timeSeconds: 0, nodeId: 'J1', ageHours: 0 }, { timeSeconds: 300, nodeId: 'J2', ageHours: 0.1 }],
      ['J1', 'J2'],
      300,
    );
    expect(findings.filter(item => item.code === 'QUALITY_SAMPLE_MISSING')).toEqual(expect.arrayContaining([
      expect.objectContaining({ nodeId: 'J2', timeSeconds: 0 }),
      expect.objectContaining({ nodeId: 'J1', timeSeconds: 300 }),
    ]));
  });

  it('reports missing quality samples at the actual solver time when all node values are non-finite', () => {
    const findings = assessWaterQuality([], ['J1', 'J2'], 300, {}, 900);
    expect(findings.filter(item => item.code === 'QUALITY_SAMPLE_MISSING')).toEqual([
      expect.objectContaining({ nodeId: 'J1', timeSeconds: 900 }),
      expect.objectContaining({ nodeId: 'J2', timeSeconds: 900 }),
    ]);
  });

  it('rejects quality samples at the wrong timestep and results for unknown nodes', () => {
    const findings = assessWaterQuality(
      [{ timeSeconds: 600, nodeId: 'J1', ageHours: 1 }, { timeSeconds: 300, nodeId: 'ORPHAN', ageHours: 1 }],
      ['J1'],
      300,
      { maxAgeHours: 24 },
      300,
    );
    expect(findings.some(item => item.code === 'QUALITY_TIME_INVALID' && item.nodeId === 'J1')).toBe(true);
    expect(findings.some(item => item.code === 'QUALITY_NODE_UNKNOWN' && item.nodeId === 'ORPHAN')).toBe(true);
  });

  it('calculates emitter discharge and returns zero at non-positive pressure', () => {
    expect(calculateEmitterLeakage(4, 0.5)).toEqual({ flowLps: 1, flowM3h: 3.6 });
    expect(calculateEmitterLeakage(-2, 0.5)).toEqual({ flowLps: 0, flowM3h: 0 });
    expect(calculateEmitterLeakage(4, 0.5, 1)).toEqual({ flowLps: 2, flowM3h: 7.2 });
    expect(() => calculateEmitterLeakage(2, -1)).toThrow();
  });
});
