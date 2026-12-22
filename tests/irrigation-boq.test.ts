import {describe,expect,it} from 'vitest';
import {calculateIrrigationBoq} from '../irrigation-boq';
describe('AquaIrrigation construction quantity take-off',()=>{
 it('calculates pipe, excavation, bedding and backfill quantities from stated dimensions',()=>{
  const r=calculateIrrigationBoq({currency:'KES',pipeRuns:[{id:'M1',description:'Mainline',material:'HDPE PE100 PN16',nominalDiameterMm:110,lengthM:100,unitRate:500}],
   trenchWidthM:.6,trenchDepthM:1,beddingThicknessM:.15,backfillBulkingFactor:1,fittings:[],equipment:[]});
  expect(r.totalPipeLengthM).toBe(100);expect(r.excavationVolumeM3).toBe(60);
  expect(r.beddingVolumeM3).toBe(9);expect(r.backfillVolumeM3).toBe(51);
  expect(r.subtotal).toBeUndefined();expect(r.warnings.some(x=>x.includes('unit rates'))).toBe(true);
 });
 it('does not claim priced totals when rates are missing',()=>{
  const r=calculateIrrigationBoq({currency:'KES',pipeRuns:[{id:'L1',description:'Lateral',material:'PE',nominalDiameterMm:25,lengthM:50}],
   trenchWidthM:.3,trenchDepthM:.5,beddingThicknessM:.1,backfillBulkingFactor:1,fittings:[],equipment:[]});
  expect(r.subtotal).toBeUndefined();expect(r.warnings.some(x=>x.includes('unit rates'))).toBe(true);
 });
 it('rejects invalid dimensions, quantities and missing descriptions',()=>{
  expect(()=>calculateIrrigationBoq({currency:'KES',pipeRuns:[],trenchWidthM:0,trenchDepthM:1,beddingThicknessM:0,backfillBulkingFactor:1,fittings:[],equipment:[]})).toThrow(/Trench dimensions/);
  expect(()=>calculateIrrigationBoq({currency:'KES',pipeRuns:[{id:'x',description:'',material:'PE',nominalDiameterMm:20,lengthM:10}],trenchWidthM:.3,trenchDepthM:.5,beddingThicknessM:.1,backfillBulkingFactor:1,fittings:[],equipment:[]})).toThrow(/requires ID/);
 });
});
