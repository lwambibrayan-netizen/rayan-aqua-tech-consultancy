import {describe,expect,it} from 'vitest';
import {createWaterComponent,type WaterCadDocument,type WaterPipeCatalogueEntry} from '../water-cad';
import {applyPipeCatalogueEntry,catalogueEntryFromPipe,savePipeCatalogueEntry,validatePipeCatalogueEntry} from '../water-pipe-catalogue';
const entry:WaterPipeCatalogueEntry={id:'HDPE-110-SDR11',name:'HDPE 110 mm SDR11 sample',manufacturer:'Example supplier',material:'HDPE',nominalDiameterMm:110,internalDiameterMm:90,externalDiameterMm:110,pressureClass:'PN16',roughness:140,sourceReference:'Supplier datasheet revision supplied by project engineer',verified:false};
const doc=():WaterCadDocument=>({schemaVersion:1,units:'m',verticalDatum:'project',components:[createWaterComponent('pipe','P-1',0,0)]});
describe('project pipe catalogue',()=>{
 it('rejects missing sources and physically invalid diameter data',()=>{
  expect(validatePipeCatalogueEntry({...entry,sourceReference:''})).toContain('Add a manufacturer datasheet or applicable standard reference before using this entry.');
  expect(validatePipeCatalogueEntry({...entry,internalDiameterMm:120})).toContain('Internal diameter cannot exceed external diameter.');
 });
 it('saves a source-traceable entry and applies all hydraulic/physical properties',()=>{
  const saved=savePipeCatalogueEntry(doc(),entry);
  const applied=applyPipeCatalogueEntry(saved,'P-1',entry.id);
  expect(applied.pipeCatalogue).toHaveLength(1);
  expect(applied.components[0].properties.internalDiameterMm).toBe(90);
  expect(applied.components[0].properties.externalDiameterMm).toBe(110);
  expect(applied.components[0].properties.pressureClass).toBe('PN16');
  expect(applied.components[0].properties.roughness).toBe(140);
 });
 it('creates a reusable entry from a pipe only when source data is supplied',()=>{
  const pipe=doc().components[0];
  expect(catalogueEntryFromPipe(pipe,'custom','My pipe','Datasheet ref').nominalDiameterMm).toBe(110);
  expect(()=>catalogueEntryFromPipe(createWaterComponent('valve','V-1',0,0),'v','Valve','ref')).toThrow(/Only pipe/);
 });
});
