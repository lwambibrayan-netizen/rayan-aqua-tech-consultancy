import {describe,expect,it} from 'vitest';
import {assessModelCalibration,normalizeCalibrationValue,parseFieldObservationCsv,type SimulatedObservation} from '../water-model-calibration';
const start='2026-01-01T00:00:00Z';
describe('M6 field-data import and EPANET calibration diagnostics',()=>{
 it('imports CSV observations, handles quoted identifiers and converts units to canonical units',()=>{
  const parsed=parseFieldObservationCsv('timestamp,element_id,metric,value,unit\n2026-01-01T01:00:00Z,"J, North",pressureM,196.133,kPa\n2026-01-01T01:00:00Z,P-1,flowLps,3.6,m3/h');
  expect(parsed.errors).toEqual([]);
  expect(parsed.observations[0].elementId).toBe('J, North');
  expect(parsed.observations[0].value).toBeCloseTo(20);
  expect(parsed.observations[1].value).toBeCloseTo(1);
 });
 it('accepts common metric aliases and defaults omitted units to canonical units',()=>{
  const parsed=parseFieldObservationCsv('timestamp,id,metric,value\n2026-01-01T01:00:00Z,J1,pressure,25\n2026-01-01T01:00:00Z,P1,flow,3.5');
  expect(parsed.errors).toEqual([]);
  expect(parsed.observations.map(item=>item.metric)).toEqual(['pressureM','flowLps']);
  expect(parsed.observations[0].value).toBe(25);
 });
 it('normalizes source-trace percentages for field-data comparison',()=>{
  const parsed=parseFieldObservationCsv('timestamp,id,metric,value,unit\\n2026-01-01T01:00:00Z,J1,source_trace,85,%');
  expect(parsed.errors).toEqual([]);
  expect(parsed.observations[0]).toMatchObject({metric:'sourceTracePct',value:85});
 });
 it('rejects unsupported units and malformed CSV quoting',()=>{
  expect(()=>normalizeCalibrationValue(1,'pressureM','gallon')).toThrow(/Unsupported/);
  expect(()=>parseFieldObservationCsv('timestamp,id,metric,value\n"unterminated,J1,pressureM,20')).toThrow(/unterminated/);
 });
 it('matches nearest model result by element, metric and time tolerance',()=>{
  const observed=parseFieldObservationCsv('timestamp,id,metric,value,unit\n2026-01-01T01:05:00Z,J1,pressureM,30,m\n2026-01-01T03:00:00Z,J2,pressureM,25,m').observations;
  const simulated:SimulatedObservation[]=[{timeSeconds:3600,elementId:'J1',metric:'pressureM',value:32},{timeSeconds:7200,elementId:'J2',metric:'pressureM',value:27}];
  const result=assessModelCalibration(observed,simulated,{simulationStart:start,timeToleranceSeconds:600});
  expect(result.overall.matchedCount).toBe(1);
  expect(result.unmatched).toHaveLength(1);
  expect(result.matched[0].residual).toBe(2);
 });
 it('reports bias, MAE, RMSE, MAPE and coefficient of determination',()=>{
  const observed=parseFieldObservationCsv('timestamp,id,metric,value,unit\n2026-01-01T01:00:00Z,J1,pressureM,10,m\n2026-01-01T02:00:00Z,J1,pressureM,20,m').observations;
  const simulated:SimulatedObservation[]=[{timeSeconds:3600,elementId:'J1',metric:'pressureM',value:12},{timeSeconds:7200,elementId:'J1',metric:'pressureM',value:22}];
  const result=assessModelCalibration(observed,simulated,{simulationStart:start});
  expect(result.statistics[0].bias).toBe(2);
  expect(result.statistics[0].meanAbsoluteError).toBe(2);
  expect(result.statistics[0].rootMeanSquareError).toBe(2);
  expect(result.statistics[0].meanAbsolutePercentageError).toBe(15);
  expect(result.statistics[0].coefficientOfDetermination).toBeCloseTo(0.84);
 });
 it('handles zero observations without dividing by zero',()=>{
  const result=assessModelCalibration([{observedAt:start,elementId:'J1',metric:'flowLps',value:0}], [{timeSeconds:0,elementId:'J1',metric:'flowLps',value:0}],{simulationStart:start});
  expect(result.statistics[0].meanAbsolutePercentageError).toBeNull();
  expect(result.statistics[0].coefficientOfDetermination).toBeNull();
 });
});
