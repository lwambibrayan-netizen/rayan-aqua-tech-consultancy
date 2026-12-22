import {describe,expect,it} from 'vitest';
import {calculateDailyCropEvapotranspiration,calculateReferenceEvapotranspiration,type DailyClimateInput} from '../irrigation-climate-engine';
import type {CropProfile} from '../irrigation-crop-library';

const climate:DailyClimateInput={date:'2026-06-01',tminC:18,tmaxC:30,relativeHumidityMeanPct:55,windSpeed2mMs:2,solarRadiationMjM2Day:20,extraterrestrialRadiationMjM2Day:35,elevationM:100};
const crop:CropProfile={id:'fixture',name:'Test crop',region:'Test only',stages:[{day:0,kc:.4,label:'Initial'},{day:30,kc:1.1,label:'Mid'}],provenance:{source:'Synthetic fixture',sourceVersion:'1',retrievedAt:'2026-12-22T00:00:00Z',status:'provisional',confidence:'low'}};
describe('FAO-56 reference ET and crop ET',()=>{
 it('calculates finite non-negative ETo and intermediate psychrometric outputs',()=>{
  const r=calculateReferenceEvapotranspiration(climate);
  expect(r.etoMmDay).toBeGreaterThan(0);expect(r.etoMmDay).toBeLessThan(15);
  expect(r.vapourPressureDeficitKPa).toBeGreaterThan(0);expect(r.psychrometricConstantKPaC).toBeGreaterThan(0);
 });
 it('uses the source-backed crop coefficient to calculate ETc',()=>{
  const r=calculateDailyCropEvapotranspiration(climate,crop,15);
  expect(r.kc).toBeCloseTo(.75);expect(r.etcMmDay).toBeCloseTo(r.etoMmDay*.75);
  expect(r.kcInterpolated).toBe(true);
 });
 it('rejects invalid climate inputs rather than silently clamping them',()=>{
  expect(()=>calculateReferenceEvapotranspiration({...climate,tmaxC:climate.tminC})).toThrow(/Maximum temperature/);
  expect(()=>calculateReferenceEvapotranspiration({...climate,relativeHumidityMeanPct:110})).toThrow(/humidity/);
  expect(()=>calculateReferenceEvapotranspiration({...climate,solarRadiationMjM2Day:-1})).toThrow(/physical bounds/);
 });
});
