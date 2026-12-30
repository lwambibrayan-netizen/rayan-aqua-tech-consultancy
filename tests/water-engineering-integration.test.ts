import {describe,expect,it} from 'vitest';
import {createWaterComponent,type WaterCadDocument} from '../water-cad';
import {buildEngineeringOverlayTimeline,mapHydraulicResultsToCad,summarizeEngineeringOverlay,validateEpanetCadAlignment} from '../water-engineering-integration';
import type {HydraulicResults} from '../water-epanet-bridge';
import type {EpanetIdMap} from '../water-network-engineering';
const makeDoc=():WaterCadDocument=>{
 const j=createWaterComponent('junction','CAD-J1',0,0);const p=createWaterComponent('pipe','CAD-P1',0,0);p.geometry=[{x:0,y:0},{x:10,y:0}];return {schemaVersion:1,units:'m',verticalDatum:'test',components:[j,p]};
};
const map:EpanetIdMap[]=[{epanetId:'J1',cadId:'CAD-J1',kind:'node'},{epanetId:'P1',cadId:'CAD-P1',kind:'link'}];
const frames:HydraulicResults[]=[{timeSeconds:0,nodes:[{id:'J1',pressureM:25}],links:[{id:'P1',flowLps:10,velocityMs:2.5,headlossM:1}]},{timeSeconds:3600,nodes:[{id:'J1',pressureM:12}],links:[{id:'P1',flowLps:8,velocityMs:1.8,headlossM:0.8}]}];
describe('M7 GIS/CAD and EPANET result integration',()=>{
 it('maps solver IDs to stable CAD identities without changing numeric values',()=>{
  const mapped=mapHydraulicResultsToCad(frames,map);
  expect(mapped[0].nodes[0]).toMatchObject({id:'CAD-J1',pressureM:25});
  expect(mapped[0].links[0]).toMatchObject({id:'CAD-P1',flowLps:10,velocityMs:2.5});
 });
 it('validates missing, duplicate and mismatched component mappings',()=>{
  const result=validateEpanetCadAlignment(makeDoc(),[...map,{epanetId:'J1',cadId:'CAD-P1',kind:'node'}],frames);
  expect(result.valid).toBe(false);
  expect(result.issues.some(issue=>issue.code==='DUPLICATE_EPANET_ID')).toBe(true);
  expect(result.issues.some(issue=>issue.code==='COMPONENT_KIND_MISMATCH')).toBe(true);
 });
 it('creates time-based CAD/GIS overlays and summarizes worst compliance state',()=>{
  const result=buildEngineeringOverlayTimeline(makeDoc(),frames,map,'pressureM',{minimum:15});
  expect(result.validation.valid).toBe(true);
  expect(result.frames).toHaveLength(2);
  expect(result.frames[1].overlay.items[0]).toMatchObject({componentId:'CAD-J1',severity:'critical',value:12});
  expect(summarizeEngineeringOverlay(result.frames)[0]).toMatchObject({componentId:'CAD-J1',worstSeverity:'critical',timeSeconds:3600});
 });
 it('reports EPANET objects that cannot be shown on the CAD/GIS network',()=>{
  const result=validateEpanetCadAlignment(makeDoc(),map,[{...frames[0],nodes:[...frames[0].nodes,{id:'J-UNMAPPED',pressureM:10}]}]);
  expect(result.issues.some(issue=>issue.code==='UNMAPPED_EPANET_NODE')).toBe(true);
 });
});
