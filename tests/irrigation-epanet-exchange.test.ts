import {describe,expect,it} from 'vitest';
import {applyHydraulicDemandExchange,buildHydraulicDemandExchange,buildScheduledZoneDemands} from '../irrigation-epanet-exchange';
describe('AquaIrrigation to AquaEPANET demand exchange',()=>{
 it('allocates a scheduled event volume across zones by measured area',()=>{
  const demands=buildScheduledZoneDemands([{zoneId:'z1',zoneName:'Block 1',areaHa:2},{zoneId:'z2',zoneName:'Block 2',areaHa:1}],{date:'2026-06-10',grossVolumeM3:300},5,8);
  expect(demands[0].dailyVolumeM3).toBe(120);expect(demands[1].dailyVolumeM3).toBe(60);
  expect(demands[0].operatingHoursPerDay).toBe(8);
 });
 it('rejects scheduled zones exceeding the active field area',()=>{
  expect(()=>buildScheduledZoneDemands([{zoneId:'z1',zoneName:'Block 1',areaHa:6}],{date:'2026-06-10',grossVolumeM3:300},5,8)).toThrow(/exceeds the measured field area/);
 });
 it('converts daily volume into operating-period L/s and records explicit mappings',()=>{
  const r=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'J-1'},1.5);
  expect(r.demands[0].averageFlowLps).toBeCloseTo(1);expect(r.demands[0].peakFlowLps).toBeCloseTo(1.5);
 });
 it('does not invent mappings for unassigned zones',()=>{
  const r=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:10,operatingHoursPerDay:5}],{});
  expect(r.demands).toHaveLength(0);expect(r.unmappedZoneIds).toEqual(['z1']);
 });
 it('adds irrigation as an additive category while preserving the EPANET junction base demand',()=>{
  const exchange=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'J1'});
  const net={nodes:[{id:'J1',kind:'J',demand:2,demandCategories:[{baseDemandLps:2,category:'Domestic'}]}]};
  const result=applyHydraulicDemandExchange(net,exchange);
  expect(result.nodes[0].demandCategories).toHaveLength(2);
  expect(result.nodes[0].demand).toBeCloseTo(2);
  expect(result.nodes[0].demandCategories?.find(x=>x.category==='Domestic')?.baseDemandLps).toBeCloseTo(2);
  expect(result.nodes[0].demandCategories?.find(x=>x.category==='AquaIrrigation')?.baseDemandLps).toBeCloseTo(1);
  expect(result.nodes[0].demand+result.nodes[0].demandCategories!.reduce((sum,x)=>sum+x.baseDemandLps,0)).toBeCloseTo(5);
  expect(net.nodes[0].demandCategories).toHaveLength(1);
 });
 it('flags zone demand flows above the entered design-flow capacity and blocks application',()=>{
  const exchange=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10,designFlowLps:.5}],{z1:'J1'});
  expect(exchange.demands[0].flowCapacityPass).toBe(false);
  expect(()=>applyHydraulicDemandExchange({nodes:[{id:'J1',kind:'J',demand:0}]},exchange)).toThrow(/design-flow capacity/);
 });
 it('aggregates multiple irrigation zones mapped to the same junction instead of overwriting earlier zones',()=>{
  const exchange=buildHydraulicDemandExchange([
   {zoneId:'z1',zoneName:'North block',dailyVolumeM3:36,operatingHoursPerDay:10},
   {zoneId:'z2',zoneName:'South block',dailyVolumeM3:72,operatingHoursPerDay:10},
  ],{z1:'J1',z2:'J1'});
  const network:{nodes:Array<{id:string;kind:string;demand:number;demandCategories?:Array<{baseDemandLps:number;category?:string}>}>}={nodes:[{id:'J1',kind:'J',demand:2}]};
  const result=applyHydraulicDemandExchange(network,exchange);
  expect(result.nodes[0].demandCategories?.filter(x=>x.category==='AquaIrrigation')).toHaveLength(1);
  expect(result.nodes[0].demandCategories?.find(x=>x.category==='AquaIrrigation')?.baseDemandLps).toBeCloseTo(3);
  expect(result.nodes[0].demand).toBeCloseTo(2);
  expect(result.nodes[0].demand+result.nodes[0].demandCategories!.reduce((sum,x)=>sum+x.baseDemandLps,0)).toBeCloseTo(5);
 });
 it('replaces the previous AquaIrrigation category on repeat application without duplicating it',()=>{
  const exchange=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'J1'});
  const network={nodes:[{id:'J1',kind:'J',demand:3,demandCategories:[{baseDemandLps:2,category:'Domestic'},{baseDemandLps:1,category:'AquaIrrigation'}]}]};
  const result=applyHydraulicDemandExchange(network,exchange);
  expect(result.nodes[0].demandCategories).toHaveLength(2);
  expect(result.nodes[0].demand).toBeCloseTo(3);
  expect(result.nodes[0].demandCategories?.find(x=>x.category==='AquaIrrigation')?.baseDemandLps).toBeCloseTo(1);
 });
 it('rejects mapping an irrigation zone to a reservoir or tank instead of a junction',()=>{
  const exchange=buildHydraulicDemandExchange([{zoneId:'z1',zoneName:'Block 1',dailyVolumeM3:36,operatingHoursPerDay:10}],{z1:'R1'});
  expect(()=>applyHydraulicDemandExchange({nodes:[{id:'R1',kind:'R',demand:0}]},exchange)).toThrow(/only be applied to an EPANET junction/);
 });
 it('rejects invalid hours, peak factors, duplicate zones and missing target junctions',()=>{
  expect(()=>buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:0}],{z:'J1'})).toThrow(/operating hours/);
  expect(()=>buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:1}],{z:'J1'},.9)).toThrow(/peak factor/);
  const x=buildHydraulicDemandExchange([{zoneId:'z',zoneName:'Z',dailyVolumeM3:1,operatingHoursPerDay:1}],{z:'J9'});
  expect(()=>applyHydraulicDemandExchange({nodes:[{id:'J1',kind:'J',demand:0}]},x)).toThrow(/not found/);
 });
});
