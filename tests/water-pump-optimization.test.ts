import { describe, expect, it } from 'vitest';
import { assessPumpOperatingScenario, comparePumpEnergyScenarios, rankPumpOperatingScenarios, type PumpOperatingScenario } from '../water-pump-optimization';

const sample=(overrides:Partial<PumpOperatingScenario>={}):PumpOperatingScenario=>({
  id:'base',label:'Baseline',networkDeliveredVolumeM3:144,evidence:{minimumPressureM:25,requiredMinimumPressureM:20,maximumVelocityMs:1.6,permittedMaximumVelocityMs:2,tankLevelsWithinLimits:true,networkConnected:true},
  samples:[
    {pumpId:'P1',timeSeconds:0,intervalSeconds:3600,flowLps:20,headM:40,efficiencyPct:80,tariffKshPerKwh:20,isRunning:true},
    {pumpId:'P1',timeSeconds:3600,intervalSeconds:3600,flowLps:20,headM:40,efficiencyPct:80,tariffKshPerKwh:30,isRunning:true},
  ],...overrides,
});
describe('M5 EPANET pump energy optimisation evidence',()=>{
  it('integrates pump energy and time-of-use tariff across EPANET time steps',()=>{
    const result=assessPumpOperatingScenario(sample());
    expect(result.feasible).toBe(true);
    expect(result.deliveredVolumeM3).toBeCloseTo(144);
    expect(result.energyKwh).toBeCloseTo(19.62);
    expect(result.costKsh).toBeCloseTo(490.5);
    expect(result.pumpStarts).toBe(1);
    expect(result.pumpRuntimeHours).toBe(2);
  });
  it('rejects scenarios that violate pressure, velocity, tank or connectivity constraints',()=>{
    const result=assessPumpOperatingScenario(sample({evidence:{minimumPressureM:12,requiredMinimumPressureM:20,maximumVelocityMs:2.4,permittedMaximumVelocityMs:2,tankLevelsWithinLimits:false,networkConnected:false}}));
    expect(result.feasible).toBe(false);
    expect(result.issues).toHaveLength(4);
  });
  it('ranks only feasible EPANET scenarios by actual simulated tariff cost',()=>{
    const baseline=sample();
    const cheaper=sample({id:'off-peak',label:'Off-peak',samples:sample().samples.map(s=>({...s,tariffKshPerKwh:10}))});
    const invalid=sample({id:'low-pressure',evidence:{minimumPressureM:5,requiredMinimumPressureM:20}});
    const ranking=rankPumpOperatingScenarios([baseline,cheaper,invalid]);
    expect(ranking.recommendedScenarioId).toBe('off-peak');
    expect(ranking.rejectedScenarioIds).toEqual(['low-pressure']);
  });
  it('compares candidate energy and cost savings against a feasible baseline',()=>{
    const baseline=assessPumpOperatingScenario(sample());
    const candidate=assessPumpOperatingScenario(sample({id:'efficient',samples:sample().samples.map(s=>({...s,efficiencyPct:90,tariffKshPerKwh:20}))}));
    const comparison=comparePumpEnergyScenarios(baseline,candidate);
    expect(comparison.candidateIsCheaper).toBe(true);
    expect(comparison.energySavingsPercent).toBeGreaterThan(0);
    expect(()=>comparePumpEnergyScenarios(baseline,assessPumpOperatingScenario(sample({id:'bad',evidence:{minimumPressureM:0,requiredMinimumPressureM:20}})))).toThrow(/constraints/);
  });
  it('rejects invalid efficiency, interval and tariff inputs',()=>{
    const result=assessPumpOperatingScenario(sample({samples:[{...sample().samples[0],efficiencyPct:0,intervalSeconds:-1,tariffKshPerKwh:-2}]}));
    expect(result.feasible).toBe(false);
    expect(result.issues[0]).toMatch(/invalid time, interval/);
  });
});
