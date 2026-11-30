import { createWaterComponent,validateWaterCad,type WaterCadDocument,type WaterCadComponent,type WaterComponentCatalogueEntry } from './water-cad';
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function validateWaterComponentCatalogueEntry(entry:WaterComponentCatalogueEntry):string[]{
 const issues:string[]=[];
 if(!entry.id?.trim())issues.push('Catalogue entry ID is required.');
 if(!entry.name?.trim())issues.push('Catalogue description is required.');
 if(!entry.sourceReference?.trim())issues.push('Add a manufacturer datasheet or applicable standard reference.');
 for(const [label,value] of [['nominal',entry.nominalDiameterMm],['internal',entry.internalDiameterMm],['external',entry.externalDiameterMm]] as const)if(value!==undefined&&!positive(value))issues.push(label+' diameter must be positive millimetres.');
 if(positive(entry.internalDiameterMm)&&positive(entry.externalDiameterMm)&&entry.internalDiameterMm>entry.externalDiameterMm)issues.push('Internal diameter cannot exceed external diameter.');
 const sample=createWaterComponent(entry.kind,'CATALOGUE-CHECK',0,0);
 sample.properties={...sample.properties,...entry.properties,...(entry.material?{material:entry.material as any}:{}),...(entry.nominalDiameterMm?{nominalDiameterMm:entry.nominalDiameterMm}:{}),...(entry.internalDiameterMm?{internalDiameterMm:entry.internalDiameterMm}:{}),...(entry.externalDiameterMm?{externalDiameterMm:entry.externalDiameterMm}:{}),...(entry.pressureClass?{pressureClass:entry.pressureClass}:{})};
 const modelIssues=validateWaterCad({schemaVersion:1,units:'m',verticalDatum:'catalogue-validation',components:[sample]});
 modelIssues.filter(issue=>issue.severity==='error').forEach(issue=>issues.push(issue.message));
 return [...new Set(issues)];
}
export function componentCatalogueEntryFromComponent(component:WaterCadComponent,id:string,name:string,sourceReference:string,manufacturer=''):WaterComponentCatalogueEntry{
 const p=component.properties;
 return {id,name,kind:component.kind,manufacturer,material:p.material,nominalDiameterMm:p.nominalDiameterMm,internalDiameterMm:p.internalDiameterMm,externalDiameterMm:p.externalDiameterMm,pressureClass:p.pressureClass,sourceReference,verified:false,properties:{...p},customPorts:component.customPorts?.map(port=>({...port,point:{...port.point}}))} as WaterComponentCatalogueEntry;
}
export function saveWaterComponentCatalogueEntry(document:WaterCadDocument,entry:WaterComponentCatalogueEntry):WaterCadDocument{
 const issues=validateWaterComponentCatalogueEntry(entry);if(issues.length)throw new Error(issues.join(' '));
 return {...document,componentCatalogue:[...(document.componentCatalogue||[]).filter(item=>item.id!==entry.id),{...entry,properties:{...entry.properties},customPorts:entry.customPorts?.map(port=>({...port,point:{...port.point}}))}]};
}
export function applyWaterComponentCatalogueEntry(document:WaterCadDocument,componentId:string,entryId:string):WaterCadDocument{
 const entry=(document.componentCatalogue||[]).find(item=>item.id===entryId);
 if(!entry)throw new Error('Select a saved component catalogue entry.');
 const issues=validateWaterComponentCatalogueEntry(entry);if(issues.length)throw new Error('Catalogue entry is invalid: '+issues.join(' '));
 const target=document.components.find(item=>item.id===componentId);
 if(!target)throw new Error('Select an existing network component before applying a catalogue entry.');
 if(target.kind!==entry.kind)throw new Error('Catalogue component type '+entry.kind+' cannot be applied to '+target.kind+'.');
 return {...document,components:document.components.map(item=>item.id===componentId?{...item,properties:{...item.properties,...entry.properties,tag:item.properties.tag,description:item.properties.description},customPorts:entry.customPorts?.map(port=>({...port,point:{...port.point}}))??item.customPorts}:item)};
}
