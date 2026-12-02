import type { DraftingStandard, DimensionStyle } from './cad-dimension-standards';
import { DIMENSION_STYLES } from './cad-dimension-standards';
import { DEFAULT_DRAFT_LAYERS, type DraftingDocument, type DraftLayer } from './cad-drafting';

export type DraftingStandardPreset = {
 id:DraftingStandard;label:string;dimensionStyle:DimensionStyle;defaultUnits:'m'|'mm';
 projection:'first-angle'|'third-angle';arrowhead:'closed-filled'|'architectural-tick';
 textHeightBySheetMm:Record<'A0'|'A1'|'A2'|'A3'|'A4',number>;
 lineWeights:{visible:number;hidden:number;center:number;dimension:number;boundary:number;construction:number};
 layerNamingProfile:'ISO_13567'|'AIA_NCS'|'BS_1192'|'RAYAN';
};

const common={visible:0.35,hidden:0.18,center:0.18,dimension:0.18,boundary:0.5,construction:0.13};
export const DRAFTING_STANDARD_PRESETS:Record<DraftingStandard,DraftingStandardPreset>={
 ISO:{id:'ISO',label:'ISO 128 / 129 / 7200 profile',dimensionStyle:DIMENSION_STYLES.ISO,defaultUnits:'m',projection:'first-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:5,A1:3.5,A2:3.5,A3:2.5,A4:2.5},lineWeights:common,layerNamingProfile:'ISO_13567'},
 BS:{id:'BS',label:'BS 8888 profile',dimensionStyle:DIMENSION_STYLES.BS,defaultUnits:'m',projection:'first-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:5,A1:3.5,A2:3.5,A3:2.5,A4:2.5},lineWeights:common,layerNamingProfile:'BS_1192'},
 ANSI:{id:'ANSI',label:'ANSI drafting profile',dimensionStyle:DIMENSION_STYLES.ANSI,defaultUnits:'mm',projection:'third-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:10,A1:7,A2:5,A3:3.5,A4:2.5},lineWeights:{visible:0.5,hidden:0.25,center:0.25,dimension:0.25,boundary:0.7,construction:0.13},layerNamingProfile:'AIA_NCS'},
 ASME:{id:'ASME',label:'ASME Y14 profile',dimensionStyle:DIMENSION_STYLES.ASME,defaultUnits:'mm',projection:'third-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:10,A1:7,A2:5,A3:3.5,A4:2.5},lineWeights:{visible:0.5,hidden:0.25,center:0.25,dimension:0.25,boundary:0.7,construction:0.13},layerNamingProfile:'AIA_NCS'},
 DIN:{id:'DIN',label:'DIN 6 / 406 profile',dimensionStyle:DIMENSION_STYLES.DIN,defaultUnits:'mm',projection:'first-angle',arrowhead:'architectural-tick',textHeightBySheetMm:{A0:5,A1:3.5,A2:3.5,A3:2.5,A4:2.5},lineWeights:common,layerNamingProfile:'ISO_13567'},
 GB:{id:'GB',label:'GB/T drawing profile',dimensionStyle:DIMENSION_STYLES.GB,defaultUnits:'mm',projection:'first-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:5,A1:3.5,A2:3.5,A3:2.5,A4:2.5},lineWeights:common,layerNamingProfile:'ISO_13567'},
 JIS:{id:'JIS',label:'JIS B 0001 profile',dimensionStyle:DIMENSION_STYLES.JIS,defaultUnits:'mm',projection:'first-angle',arrowhead:'closed-filled',textHeightBySheetMm:{A0:5,A1:3.5,A2:3.5,A3:2.5,A4:2.5},lineWeights:common,layerNamingProfile:'ISO_13567'},
};

function semanticLineStyle(layer:DraftLayer,preset:DraftingStandardPreset):DraftLayer{
 const name=layer.name.toUpperCase();
 if(name.includes('HIDDEN'))return {...layer,lineType:'HIDDEN',lineWeightMm:preset.lineWeights.hidden};
 if(name.includes('CENTER'))return {...layer,lineType:'CENTER',lineWeightMm:preset.lineWeights.center};
 if(name.includes('CONSTRUCTION'))return {...layer,lineType:'DASHED',lineWeightMm:preset.lineWeights.construction,plot:false};
 if(name.includes('BOUNDARY'))return {...layer,lineType:'CONTINUOUS',lineWeightMm:preset.lineWeights.boundary};
 if(name.includes('DIMENSION')||name==='TEXT'||name==='ANNOTATION')return {...layer,lineType:'CONTINUOUS',lineWeightMm:preset.lineWeights.dimension};
 return {...layer,lineType:'CONTINUOUS',lineWeightMm:preset.lineWeights.visible};
}

/** Applies authored Rayan defaults inspired by the named drafting conventions; it is not a standards certification. */
export function applyDraftingStandardPreset(document:DraftingDocument,standard:DraftingStandard):{document:DraftingDocument;report:string}{
 const preset=DRAFTING_STANDARD_PRESETS[standard];
 if(!preset)throw new Error('Unknown drafting standard preset.');
 const before=document.layers.length;
 const existing=new Set(document.layers.map(layer=>layer.name.toUpperCase()));
 const missing=DEFAULT_DRAFT_LAYERS.filter(layer=>!existing.has(layer.name.toUpperCase())&&['DIMENSIONS','TEXT','CENTERLINES','HIDDEN','BOUNDARY','CONSTRUCTION'].includes(layer.name));
 const layers=[...document.layers.map(layer=>semanticLineStyle(layer,preset)),...missing.map(layer=>semanticLineStyle({...layer},preset))];
 const next={...document,standard,dimensionStyle:{...preset.dimensionStyle,tolerance:{...preset.dimensionStyle.tolerance}},layers,
  sheet:{...document.sheet,units:preset.defaultUnits},sheets:document.sheets.map((sheet,index)=>index===document.activeSheetIndex?{...sheet,units:preset.defaultUnits}:{...sheet})};
 return {document:next,report:preset.label+' applied: '+layers.length+' layers processed ('+missing.length+' required annotation layers added), '+preset.dimensionStyle.name+' dimension style and '+preset.defaultUnits+' display units selected. Projection: '+preset.projection+'. Review all output before issue.'};
}
