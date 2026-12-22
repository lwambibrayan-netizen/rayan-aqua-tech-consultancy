import {describe,expect,it} from 'vitest';
import {irrigationWorkflowCsv} from '../irrigation-workflow-export';
import type {IrrigationWorkflowResult} from '../irrigation-workflow';
const result:IrrigationWorkflowResult={cropEt:[{date:'2026-06-01',dayAfterPlanting:0,etoMmDay:4,kc:.5,etcMmDay:2,kcStageFrom:'Initial',kcStageTo:'Initial',qualityFlags:[]}],
 soilWater:[{day:'2026-06-01',totalAvailableWaterMm:90,readilyAvailableWaterMm:45,depletionStartMm:0,rainfallInfiltrationMm:0,netIrrigationMm:0,deepPercolationMm:0,cropStressCoefficient:1,potentialEtMm:2,actualEtMm:2,depletionEndMm:2,waterBalanceResidualMm:0,stressed:false}],
 equipment:{method:'other',designBasis:'test'},designChecks:['Verify source data'],
 evidence:{cropStatus:'provisional',cropSource:'test source',cropSourceVersion:'1',climateRecordCount:1,soilInputs:'user-supplied',equipmentBasis:'other'}};
describe('integrated irrigation report export',()=>{
 it('exports daily calculation values with provenance and checks',()=>{
  const csv=irrigationWorkflowCsv(result,'Farm "A"');
  expect(csv).toContain('"Farm ""A"""');expect(csv).toContain('"Crop data source","test source"');
  expect(csv).toContain('"2026-06-01"');expect(csv).toContain('"Balance residual (mm)"');
  expect(csv).toContain('"Verify source data"');
 });
});
