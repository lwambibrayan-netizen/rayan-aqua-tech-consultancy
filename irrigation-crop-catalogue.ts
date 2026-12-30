/**
 * Editable generic crop-coefficient reference catalogue for AquaIrrigation.
 *
 * Seasonal crop factors are transcribed from FAO, Pressurized Irrigation
 * Techniques (2007), Table 6.5 (average figures). They are reference values,
 * not Kenya-specific calibrations. Stage durations are intentionally NOT
 * supplied: they must come from the planting calendar/local agronomy.
 * https://www.fao.org/4/a1336e/a1336e.pdf
 */
export type CropReferenceProfile={
 id:string;name:string;kcInitial:number;kcDevelopment:number;kcMid:number;kcLate:number;
 source:string;sourceVersion:string;reference:string;notes:string;
};
const SOURCE='FAO, Pressurized Irrigation Techniques';
const VERSION='2007 · Table 6.5 · average seasonal crop factors';
const REF='https://www.fao.org/4/a1336e/a1336e.pdf';
const note='Generic reference only. Confirm cultivar, climate, planting season, crop duration and local Kc calibration before design issue.';
export const IRRIGATION_CROP_CATALOGUE:CropReferenceProfile[]=[
 {id:'maize-grain',name:'Maize — grain',kcInitial:.40,kcDevelopment:.75,kcMid:1.15,kcLate:.70,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'maize-sweet',name:'Maize — sweet',kcInitial:.40,kcDevelopment:.80,kcMid:1.15,kcLate:1.00,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'bean-dry',name:'Bean — dry',kcInitial:.35,kcDevelopment:.75,kcMid:1.10,kcLate:.50,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'bean-green',name:'Bean — green',kcInitial:.35,kcDevelopment:.70,kcMid:1.00,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'cabbage',name:'Cabbage',kcInitial:.45,kcDevelopment:.75,kcMid:1.05,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'carrot',name:'Carrot',kcInitial:.45,kcDevelopment:.75,kcMid:1.05,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'cotton',name:'Cotton',kcInitial:.45,kcDevelopment:.75,kcMid:1.15,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'cucumber',name:'Cucumber',kcInitial:.45,kcDevelopment:.70,kcMid:.90,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'eggplant',name:'Eggplant',kcInitial:.45,kcDevelopment:.75,kcMid:1.15,kcLate:.80,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'groundnut',name:'Groundnut',kcInitial:.45,kcDevelopment:.75,kcMid:1.00,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'lettuce',name:'Lettuce',kcInitial:.45,kcDevelopment:.60,kcMid:1.00,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'melon',name:'Melon',kcInitial:.45,kcDevelopment:.75,kcMid:1.00,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'onion-green',name:'Onion — green',kcInitial:.50,kcDevelopment:.70,kcMid:1.00,kcLate:1.00,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'onion-dry',name:'Onion — dry',kcInitial:.50,kcDevelopment:.75,kcMid:1.05,kcLate:.85,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'pea-fresh',name:'Pea — fresh',kcInitial:.45,kcDevelopment:.80,kcMid:1.15,kcLate:1.05,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'pepper',name:'Pepper',kcInitial:.35,kcDevelopment:.75,kcMid:1.05,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'potato',name:'Potato',kcInitial:.45,kcDevelopment:.75,kcMid:1.15,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'spinach',name:'Spinach',kcInitial:.45,kcDevelopment:.60,kcMid:1.00,kcLate:.90,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'squash',name:'Squash',kcInitial:.45,kcDevelopment:.70,kcMid:.90,kcLate:.75,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'sorghum',name:'Sorghum',kcInitial:.35,kcDevelopment:.75,kcMid:1.10,kcLate:.65,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'sugar-beet',name:'Sugar beet',kcInitial:.45,kcDevelopment:.80,kcMid:1.15,kcLate:.80,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'sugar-cane',name:'Sugar cane',kcInitial:.45,kcDevelopment:.85,kcMid:1.15,kcLate:.65,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'sunflower',name:'Sunflower',kcInitial:.35,kcDevelopment:.75,kcMid:1.15,kcLate:.55,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note},
 {id:'tomato',name:'Tomato',kcInitial:.45,kcDevelopment:.75,kcMid:1.15,kcLate:.80,source:SOURCE,sourceVersion:VERSION,reference:REF,notes:note}
];
export function getIrrigationCropReference(id:string):CropReferenceProfile|undefined{
 return IRRIGATION_CROP_CATALOGUE.find(crop=>crop.id===id);
}
export function getIrrigationCropReferenceByName(name:string):CropReferenceProfile|undefined{
 return IRRIGATION_CROP_CATALOGUE.find(crop=>crop.name===name);
}
