import {describe,expect,it} from 'vitest';
import {calculateIrrigationWorkflow,type IrrigationWorkflowInput} from '../irrigation-workflow';
const base:IrrigationWorkflowInput={
 crop:{id:'test',name:'Test crop',region:'Synthetic fixture',stages:[{day:0,kc:.5,label:'Initial'},{day:30,kc:1,label:'Mid'}],
  provenance:{source:'Synthetic test only',sourceVersion:'1',retrievedAt:'2026-12-22T00:00:00Z',status:'provisional',confidence:'low'}},
 plantingDate:'2026-06-01',
 climate:[{date:'2026-06-01',tminC:18,tmaxC:30,relativeHumidityMeanPct:55,windSpeed2mMs:2,solarRadiationMjM2Day:20,extraterrestrialRadiationMjM2Day:35,elevationM:100},
  {date:'2026-06-02',tminC:19,tmaxC:31,relativeHumidityMeanPct:50,windSpeed2mMs:2,solarRadiationMjM2Day:21,extraterrestrialRadiationMjM2Day:35,elevationM:100}],
 soil:{fieldCapacityPct:30,wiltingPointPct:15,rootDepthM:.6,allowableDepletionFraction:.5,applicationEfficiencyFraction:.9},
 rainfallRunoffIrrigation:[{day:'2026-06-01',rainfallMm:0,irrigationGrossMm:0},{day:'2026-06-02',rainfallMm:2,runoffMm:0,irrigationGrossMm:5}],
 equipment:{method:'other',designBasis:'Test fixture only'},
};
describe('integrated AquaIrrigation workflow',()=>{
 it('connects crop ET to the daily soil-water simulation with traceable provenance',()=>{
  const r=calculateIrrigationWorkflow(base);
  expect(r.cropEt).toHaveLength(2);expect(r.soilWater).toHaveLength(2);
  expect(r.soilWater[0].potentialEtMm).toBeCloseTo(r.cropEt[0].etcMmDay);
  expect(r.evidence.cropStatus).toBe('provisional');
 });
 it('rejects mismatched daily climate and water-balance series',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,rainfallRunoffIrrigation:[]})).toThrow(/matching lengths/);
 });
 it('rejects dates before planting and incomplete equipment basis',()=>{
  expect(()=>calculateIrrigationWorkflow({...base,plantingDate:'2026-06-03'})).toThrow(/precedes/);
  expect(()=>calculateIrrigationWorkflow({...base,equipment:{method:'other',designBasis:' '}})).toThrow(/design basis/);
 });
});
