import {describe,expect,it} from 'vitest';
import {createWaterComponent,type WaterCadDocument} from '../water-cad';
import {buildHydraulicOverlay} from '../water-hydraulic-overlays';
import type {HydraulicResults} from '../water-epanet-bridge';
describe('Hydraulic overlays apply criteria to the correct asset classes',()=>{
 const junction=createWaterComponent('junction','J1',0,0);
 const reservoir=createWaterComponent('reservoir','R1',-10,0);
 const pipe=createWaterComponent('pipe','P1',0,0);pipe.properties.velocityMinMs=0.3;pipe.properties.velocityMaxMs=2;
 const pump=createWaterComponent('pump','PU1',0,0);
 const document:WaterCadDocument={schemaVersion:1,units:'m',verticalDatum:'test',components:[junction,reservoir,pipe,pump]};
 it('applies pressure limits to junctions, not fixed-head reservoirs',()=>{
  const results:HydraulicResults={timeSeconds:0,nodes:[{id:'J1',pressureM:10},{id:'R1',pressureM:100}],links:[]};
  const overlay=buildHydraulicOverlay(document,results,'pressureM',{minimum:15,maximum:60});
  expect(overlay.items.find(item=>item.componentId==='J1')?.severity).toBe('critical');
  expect(overlay.items.find(item=>item.componentId==='R1')?.severity).toBe('normal');
 });
 it('applies velocity limits only to pipes, not pumps or valves',()=>{
  const results:HydraulicResults={timeSeconds:0,nodes:[],links:[{id:'P1',velocityMs:2.5},{id:'PU1',velocityMs:3}]};
  const overlay=buildHydraulicOverlay(document,results,'velocityMs',{minimum:0.3,maximum:2});
  expect(overlay.items.find(item=>item.componentId==='P1')?.severity).toBe('critical');
  expect(overlay.items.find(item=>item.componentId==='PU1')?.severity).toBe('normal');
 });
});
