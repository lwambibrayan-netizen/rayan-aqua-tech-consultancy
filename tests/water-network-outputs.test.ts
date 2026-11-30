import { describe,expect,it } from 'vitest';
import { createWaterComponent,type WaterCadDocument } from '../water-cad';
import { exportWaterProfilesCsv,exportWaterIsometricSvg } from '../water-network-outputs';

const makeDoc=():WaterCadDocument=>{
 const pipe=createWaterComponent('pipe','P-001',0,0);
 pipe.geometry=[{x:0,y:0,z:12,groundLevelM:15,invertLevelM:13},{x:100,y:0,z:11,groundLevelM:14,invertLevelM:12}];
 pipe.properties.externalDiameterMm=110;
 return {schemaVersion:1,units:'m',verticalDatum:'Local datum',horizontalCrs:'EPSG:32737',horizontalUnits:'m',components:[pipe]};
};
describe('water engineering outputs',()=>{
 it('exports complete profile rows and preserves missing survey data as blank',()=>{
  const csv=exportWaterProfilesCsv(makeDoc(),undefined,10);
  expect(csv).toContain('Chainage (m)');
  expect(csv).toContain('P-001');
  expect(csv).toContain('vertex/endpoint levels interpolated');
  expect(csv).toContain('50.000');
  expect(csv.split('\\r\\n')).toHaveLength(12);
  expect(csv).toContain('15.000');
 });
 it('rejects empty networks and invalid profile spacing',()=>{
  expect(()=>exportWaterProfilesCsv({...makeDoc(),components:[] })).toThrow(/at least one pipe/);
  expect(()=>exportWaterProfilesCsv(makeDoc(),undefined,0)).toThrow(/positive/);
 });
 it('exports traceable isometric paths and explicitly flags missing Z elevations',()=>{
  const doc=makeDoc();doc.components[0].geometry[1].z=undefined;
  const svg=exportWaterIsometricSvg(doc,'Test isometric');
  expect(svg).toContain('P-001');
  expect(svg).toContain('Z NOT SURVEYED');
  expect(svg).toContain('do not use this sheet for construction');
  expect(svg).toContain('EPSG:32737');
 });
 it('rejects empty and invalid isometric geometry',()=>{
  expect(()=>exportWaterIsometricSvg({...makeDoc(),components:[]})).toThrow(/Add network/);
  const doc=makeDoc();doc.components[0].geometry[0].x=Number.NaN;
  expect(()=>exportWaterIsometricSvg(doc)).toThrow(/invalid/);
 });
});
