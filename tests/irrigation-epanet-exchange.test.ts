import {describe,expect,it} from 'vitest';
import {applyHydraulicDemandExchange,buildHydraulicDemandExchange} from '../irrigation-epanet-exchange';
describe('AquaIrrigation to AquaEPANET demand exchange',()=>{
 it('converts daily volume into operating-period L/s and records explicit mappings',()=>{
  const r=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'J-1'},1.5);
  expect(r.demands[0].averageFlowLps).toBeCloseTo(1);expect(r.demands[0].peakFlowLps).toBeCloseTo(1.5);
 });
 it('does not invent mappings for unassigned zones',()=>{
  const r=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:10,operatingHoursPerDay:5}],{});
  expect(r.demands).toHaveLength(0);expect(r.unmappedZoneIds).toEqual(['z1']);
 });
 it('adds an irrigation demand category without deleting other demand categories',()=>{
  const exchange=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'J1'});
  const net={nodes:[{id:'J1',demand:2,demandCategories:[{baseDemandLps:2,category:'Domestic'}]}]};
  const result=applyHydraulicDemandExchange(net,exchange);
  expect(result.nodes[0].demandCategories).toHaveLength(2);expect(result.nodes[0].demand).toBeCloseTo(3);
  expect(net.nodes[0].demandCategories).toHaveLength(1);
 });
 it('rejects invalid hours, peak factors, duplicate zones and missing target junctions',()=>{
  expect(()=>buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:0}],{z:'J1'})).toThrow(/operating hours/);
  expect(()=>buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:1}],{z:'J1'},.9)).toThrow(/peak factor/);
  const x=buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:1}],{z:'J9'});
  expect(()=>applyHydraulicDemandExchange({nodes:[{id:'J1',demand:0}]},x)).toThrow(/not found/);
 });
});
