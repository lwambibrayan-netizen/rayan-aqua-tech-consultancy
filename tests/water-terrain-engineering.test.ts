import {describe,expect,it} from 'vitest';
import {createWaterComponent,type WaterCadComponent} from '../water-cad';
import {applyTerrainToPipe,buildTerrainAwarePipeProfile,buildTerrainIssues,sampleGroundProfile,samplePipeCentrelineElevation,sampleTerrainElevation,type TerrainGrid} from '../water-terrain-engineering';
const grid=(elevationsM:Array<number|null>):TerrainGrid=>({width:3,height:2,originX:0,originY:0,cellSizeX:5,cellSizeY:5,elevationsM,crs:'EPSG:32737',verticalDatum:'EGM2008'});
const pipe=():WaterCadComponent=>{const component=createWaterComponent('pipe','P-TEST',0,0);component.geometry=[{x:0,y:0},{x:10,y:0}];component.properties.externalDiameterMm=110;return component;};
describe('water terrain engineering',()=>{
 it('samples a bilinear elevation surface and returns null for NoData or out-of-extent points',()=>{
  const surface=grid([100,99,98,102,101,100]);
  expect(sampleTerrainElevation(surface,2.5,2.5)).toBeCloseTo(100.5);
  expect(sampleTerrainElevation(surface,-0.01,0)).toBeNull();
  expect(sampleTerrainElevation(grid([100,null,98,102,101,100]),2.5,0)).toBeNull();
 });
 it('samples a route at the requested chainage spacing without duplicating shared vertices',()=>{
  const profile=sampleGroundProfile(grid([100,99,98,100,99,98]),[{x:0,y:0},{x:10,y:0}],5);
  expect(profile.map(point=>point.chainageM)).toEqual([0,5,10]);
  expect(profile.map(point=>point.groundLevelM)).toEqual([100,99,98]);
 });
 it('applies cover depth and OD to surveyed invert and centreline elevations',()=>{
  const source=pipe(),surface=grid([100,99,98,100,99,98]);
  const routed=applyTerrainToPipe(source,surface,1.0,0,5);
  expect(routed.geometry).toHaveLength(3);
  expect(routed.geometry[0].invertLevelM).toBeCloseTo(98.89);
  expect(routed.geometry[0].z).toBeCloseTo(98.945);
  expect(routed.geometry[2].groundLevelM).toBe(98);
  expect(routed.properties.coverDepthM).toBe(1);
  expect(routed.properties.hydraulicLengthM).toBeGreaterThan(10);
  expect(samplePipeCentrelineElevation(source,{x:5,y:0},surface,1.2)).toBeCloseTo(97.745);
 });
 it('builds a terrain-aware profile and reports cover exceptions from sampled levels',()=>{
  const source=pipe(),surface=grid([100,99,98,100,99,98]);
  const routed=applyTerrainToPipe(source,surface,1.0,0,5);
  const profile=buildTerrainAwarePipeProfile(routed,surface,5);
  expect(profile.map(point=>point.coverDepthM)).toEqual([1,1,1]);
  expect(buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'EGM2008',components:[routed]},0.9,3)).toEqual([]);
  const shallow={...routed,geometry:routed.geometry.map(point=>({...point,invertLevelM:(point.groundLevelM??0)-0.05}))};
  expect(buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'EGM2008',components:[shallow]},0.9,3).some(issue=>issue.code==='PIPE_ABOVE_GROUND'||issue.code==='INSUFFICIENT_COVER')).toBe(true);
 });
 it('rejects NoData on a proposed route and invalid cover limits',()=>{
  expect(()=>applyTerrainToPipe(pipe(),grid([100,null,98,100,99,98]),1,0,5)).toThrow(/NoData/);
  expect(()=>buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'test',components:[]},2,1)).toThrow(/limits/);
 });
 it('uses specified endpoint levels when auditing an unsampled intermediate route',()=>{
  const source=pipe();
  source.properties.externalDiameterMm=110;
  source.properties.groundStartM=100;source.properties.groundEndM=99;
  source.properties.invertInletM=98.89;source.properties.invertOutletM=97.89;
  source.geometry=[{x:0,y:0},{x:5,y:0},{x:10,y:0}];
  expect(buildTerrainIssues({schemaVersion:1,units:'m',verticalDatum:'EGM2008',components:[source]},0.9,3)).toEqual([]);
 });
});
