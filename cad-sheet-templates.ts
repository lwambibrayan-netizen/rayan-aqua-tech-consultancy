import type { DrawingSheet, SheetSize } from './cad-drafting';

export type SheetTemplateId = 'WATER_SITE_PLAN' | 'WATER_PIPE_DETAIL' | 'WATER_ISOMETRIC' | 'CIVIL_SITE_PLAN' | 'MECHANICAL_DETAIL';
export type SheetTemplate = { id:SheetTemplateId;label:string;size:SheetSize;orientation:'landscape'|'portrait';scale:string;title:string;units:'m'|'mm';showNorthArrow:boolean;showScaleBar:boolean;generalNotes:string };

export const DRAWING_SHEET_TEMPLATES:SheetTemplate[]=[
 {id:'WATER_SITE_PLAN',label:'Water supply site plan',size:'A1',orientation:'landscape',scale:'1:500',title:'Water Supply Site Plan',units:'m',showNorthArrow:true,showScaleBar:true,generalNotes:'Verify all existing services before excavation.\nDimensions are in metres unless noted.'},
 {id:'WATER_PIPE_DETAIL',label:'Water pipeline detail',size:'A3',orientation:'landscape',scale:'1:50',title:'Water Pipeline Detail',units:'mm',showNorthArrow:false,showScaleBar:true,generalNotes:'Confirm pipe material, pressure class and jointing specification before installation.'},
 {id:'WATER_ISOMETRIC',label:'Water pipe isometric',size:'A3',orientation:'landscape',scale:'1:20',title:'Water Pipe Isometric',units:'mm',showNorthArrow:false,showScaleBar:false,generalNotes:'Isometric representation. Verify elevations, offsets and spool dimensions against the coordinated model.'},
 {id:'CIVIL_SITE_PLAN',label:'Civil / utility site plan',size:'A1',orientation:'landscape',scale:'1:500',title:'Civil and Utility Site Plan',units:'m',showNorthArrow:true,showScaleBar:true,generalNotes:'Coordinate with survey control and approved utility records.'},
 {id:'MECHANICAL_DETAIL',label:'Mechanical equipment detail',size:'A3',orientation:'landscape',scale:'1:10',title:'Mechanical Equipment Detail',units:'mm',showNorthArrow:false,showScaleBar:true,generalNotes:'Check manufacturer dimensions and connection details before fabrication.'},
];

export function applyDrawingSheetTemplate(sheet:DrawingSheet,templateId:SheetTemplateId,drawingNumber?:string):DrawingSheet{
 const template=DRAWING_SHEET_TEMPLATES.find(item=>item.id===templateId);
 if(!template)throw new Error('Unknown drawing sheet template: '+templateId);
 return {...sheet,size:template.size,orientation:template.orientation,scale:template.scale,title:template.title,units:template.units,
  showNorthArrow:template.showNorthArrow,showScaleBar:template.showScaleBar,generalNotes:template.generalNotes,
  ...(drawingNumber?{drawingNumber}:{})};
}
