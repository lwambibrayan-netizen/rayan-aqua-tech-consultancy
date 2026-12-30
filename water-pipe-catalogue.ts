import type { WaterCadDocument,WaterCadComponent,WaterPipeCatalogueEntry } from './water-cad';
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const positive=(n:unknown):n is number=>finite(n)&&n>0;
export function validatePipeCatalogueEntry(entry:WaterPipeCatalogueEntry):string[]{
 const issues:string[]=[];
 if(!entry.id.trim())issues.push('Catalogue entry ID is required.');
 if(!entry.name.trim())issues.push('Catalogue description is required.');
 if(!positive(entry.nominalDiameterMm)||!positive(entry.internalDiameterMm)||!positive(entry.externalDiameterMm))issues.push('Nominal, internal and external diameters must be positive millimetres.');
 if(positive(entry.internalDiameterMm)&&positive(entry.externalDiameterMm)&&entry.internalDiameterMm>entry.externalDiameterMm)issues.push('Internal diameter cannot exceed external diameter.');
 if(entry.roughness!==undefined&&!positive(entry.roughness))issues.push('Hydraulic roughness must be positive.');
 if(!entry.sourceReference.trim())issues.push('Add a manufacturer datasheet or applicable standard reference before using this entry.');
 if(entry.verified&&!entry.sourceReference.trim())issues.push('An entry cannot be verified without a source reference.');
 return issues;
}
export function savePipeCatalogueEntry(document:WaterCadDocument,entry:WaterPipeCatalogueEntry):WaterCadDocument{
 const issues=validatePipeCatalogueEntry(entry);if(issues.length)throw new Error(issues.join(' '));
 const entries=document.pipeCatalogue||[];
 return {...document,pipeCatalogue:[...entries.filter(item=>item.id!==entry.id),{...entry}]};
}
export function applyPipeCatalogueEntry(document:WaterCadDocument,componentId:string,entryId:string):WaterCadDocument{
 const entry=(document.pipeCatalogue||[]).find(item=>item.id===entryId);
 if(!entry)throw new Error('Select a saved pipe catalogue entry.');
 const issues=validatePipeCatalogueEntry(entry);if(issues.length)throw new Error('Catalogue entry is invalid: '+issues.join(' '));
 const component=document.components.find(item=>item.id===componentId&&item.kind==='pipe');
 if(!component)throw new Error('Select a pipe component before applying a catalogue entry.');
 return {...document,components:document.components.map(item=>item.id===componentId?{...item,properties:{...item.properties,material:entry.material,nominalDiameterMm:entry.nominalDiameterMm,internalDiameterMm:entry.internalDiameterMm,externalDiameterMm:entry.externalDiameterMm,pressureClass:entry.pressureClass,roughness:entry.roughness}}:item)};
}
export function catalogueEntryFromPipe(component:WaterCadComponent,id:string,name:string,sourceReference:string,manufacturer=''):WaterPipeCatalogueEntry{
 if(component.kind!=='pipe')throw new Error('Only pipe components can be saved to the pipe catalogue.');
 const p=component.properties;
 const entry:WaterPipeCatalogueEntry={id,name,manufacturer,material:p.material||'other',nominalDiameterMm:p.nominalDiameterMm||0,internalDiameterMm:p.internalDiameterMm||0,externalDiameterMm:p.externalDiameterMm||0,pressureClass:p.pressureClass,roughness:p.roughness,sourceReference,verified:false};
 const issues=validatePipeCatalogueEntry(entry);if(issues.length)throw new Error(issues.join(' '));
 return entry;
}
