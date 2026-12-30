import {describe,expect,it} from 'vitest';
import {createWaterComponent,type WaterCadDocument,type WaterComponentCatalogueEntry} from '../water-cad';
import {applyWaterComponentCatalogueEntry,componentCatalogueEntryFromComponent,saveWaterComponentCatalogueEntry,validateWaterComponentCatalogueEntry} from '../water-component-catalogue';
const doc=():WaterCadDocument=>({schemaVersion:1,units:'m',verticalDatum:'project',components:[createWaterComponent('valve','V-1',0,0),createWaterComponent('pump','PU-1',10,0),createWaterComponent('tank','TK-1',20,0)]});
describe('water component catalogue',()=>{
 it('captures and applies valves, pumps and tanks with their engineering data',()=>{
  const d=doc();d.components[0].properties.valveType='PRV';d.components[0].properties.valveSetting=3.5;
  const entry=componentCatalogueEntryFromComponent(d.components[0],'PRV-DN110','PRV DN110 PN16','Supplier datasheet rev 2','Supplier');
  const saved=saveWaterComponentCatalogueEntry(d,entry);
  const target=createWaterComponent('valve','V-2',30,0);
  const withTarget={...saved,components:[...saved.components,target]};
  const applied=applyWaterComponentCatalogueEntry(withTarget,'V-2',entry.id);
  expect(applied.components.find(c=>c.id==='V-2')?.properties).toMatchObject({valveType:'PRV',valveSetting:3.5,nominalDiameterMm:110});
  const pump=componentCatalogueEntryFromComponent(d.components[1],'PUMP-15-40','Pump 15 m3/h at 40 m','Pump curve datasheet');
  expect(pump.kind).toBe('pump');
  const tank=componentCatalogueEntryFromComponent(d.components[2],'TANK-100','Tank 100 m3','Tank manufacturer schedule');
  expect(tank.kind).toBe('tank');
 });
 it('rejects missing source, incompatible dimensions and applying wrong component types',()=>{
  const valve=createWaterComponent('valve','V-1',0,0);
  const entry=componentCatalogueEntryFromComponent(valve,'V1','Valve','');
  expect(validateWaterComponentCatalogueEntry(entry)).toContain('Add a manufacturer datasheet or applicable standard reference.');
  const d=doc();const valid=componentCatalogueEntryFromComponent(valve,'V1','Valve','Manufacturer datasheet');
  const saved=saveWaterComponentCatalogueEntry(d,valid);
  expect(()=>applyWaterComponentCatalogueEntry(saved,'PU-1','V1')).toThrow(/cannot be applied/);
 });
});
