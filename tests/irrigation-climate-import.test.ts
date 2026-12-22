import {describe,expect,it} from 'vitest';
import {parseIrrigationClimateCsv,IRRIGATION_SOURCE_CLIMATE_CSV_TEMPLATE} from '../irrigation-climate-import';
const header='date,tminC,tmaxC,relativeHumidityMeanPct,windSpeed2mMs,solarRadiationMjM2Day,extraterrestrialRadiationMjM2Day,elevationM,rainfallMm,runoffMm,irrigationGrossMm';
describe('daily irrigation climate CSV import',()=>{
 it('imports a traceable daily climate and water series with explicit units in schema',()=>{
  const r=parseIrrigationClimateCsv(header+'\n2026-06-01,18,30,55,2,20,35,100,1,0,2\n2026-06-02,19,31,50,2,21,35,100,0,0,3');
  expect(r.records).toHaveLength(2);expect(r.records[0].climate.tmaxC).toBe(30);
  expect(r.records[1].water.irrigationGrossMm).toBe(3);
 });
 it('flags missing days without fabricating interpolated observations',()=>{
  const r=parseIrrigationClimateCsv(header+'\n2026-06-01,18,30,55,2,20,35,100,0,0,0\n2026-06-03,19,31,50,2,21,35,100,0,0,0');
  expect(r.warnings[0]).toContain('1 day gap');
 });
 it('rejects missing columns, duplicate dates, malformed numbers and out-of-order records',()=>{
  expect(()=>parseIrrigationClimateCsv('date,tminC\n2026-06-01,1')).toThrow(/Missing required/);
  expect(()=>parseIrrigationClimateCsv(header+'\n2026-06-01,18,30,55,2,20,35,100,0,0,0\n2026-06-01,18,30,55,2,20,35,100,0,0,0')).toThrow(/increasing date/);
  expect(()=>parseIrrigationClimateCsv(header+'\n2026-06-01,x,30,55,2,20,35,100,0,0,0')).toThrow(/tminC/);
  expect(()=>parseIrrigationClimateCsv(header+'\n2026-02-30,18,30,55,2,20,35,100,0,0,0')).toThrow(/real calendar date/);
 });

 it('provides an extended blank template with all source-allocation columns',()=>{
  const [headers,row]=IRRIGATION_SOURCE_CLIMATE_CSV_TEMPLATE.split('\\n');
  expect(headers).toContain('availableSupplyM3');expect(headers).toContain('environmentalReserveM3');
  expect(headers).toContain('irrigationDemandM3');expect(headers).toContain('otherCommittedDemandM3');
  expect(row.split(',')).toHaveLength(15);
 });
 it('imports optional source supply, environmental reserve and irrigation demand columns together',()=>{
  const full=header+',availableSupplyM3,environmentalReserveM3,irrigationDemandM3,otherCommittedDemandM3';
  const r=parseIrrigationClimateCsv(full+'\n2026-06-01,18,30,55,2,20,35,100,0,0,0,80,20,45,5');
  expect(r.records[0].source?.availableSupplyM3).toBe(80);
  expect(r.records[0].source?.environmentalReserveM3).toBe(20);
  expect(r.records[0].source?.irrigationDemandM3).toBe(45);
 });
});