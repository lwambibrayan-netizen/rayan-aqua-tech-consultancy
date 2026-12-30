import {validateDraftingDocument,type DraftingDocument,sheetDimensionsMm} from './cad-drafting';
import {validateWaterCad,type WaterCadDocument} from './water-cad';
import type {DxfShape} from './cad-dxf';
import {validatePaperLayout,createViewportTransform,pointInsideViewport,type PaperLayout} from './cad-paper-space';
import {validateDimensionStyle,type DimensionStyle} from './cad-dimension-standards';
import {validateLayerStandard,type LayerStandard} from './cad-layer-standards';
export type EngineeringDrawingIssue={severity:'error'|'warning';code:string;message:string;source:'drafting'|'water-cad'|'geometry'|'paper-space'};
export type EngineeringDrawingAuditInput={
 drafting:DraftingDocument;waterCad:WaterCadDocument;shapes:DxfShape[];
 metresPerDrawingUnit:number|null;paperLayouts?:PaperLayout[];layerStandard?:LayerStandard;dimensionStyle?:DimensionStyle;
};
export type EngineeringDrawingAudit={
 status:'PASS'|'PASS_WITH_WARNINGS'|'FAIL';errors:number;warnings:number;issues:EngineeringDrawingIssue[];
 summary:{shapeCount:number;annotationCount:number;waterComponentCount:number;layerCount:number;sheetCount:number;viewportCount:number};
};
export function auditEngineeringDrawing(input:EngineeringDrawingAuditInput):EngineeringDrawingAudit{
 const issues:EngineeringDrawingIssue[]=[];
 const add=(severity:EngineeringDrawingIssue['severity'],code:string,message:string,source:EngineeringDrawingIssue['source'])=>issues.push({severity,code,message,source});
 for(const message of validateDraftingDocument(input.drafting))add('error','DRAFTING_INVALID',message,'drafting');
 if(input.dimensionStyle)for(const message of validateDimensionStyle(input.dimensionStyle))add('error','DIMENSION_STYLE_INVALID',message,'drafting');
 if(input.layerStandard)for(const message of validateLayerStandard(input.drafting.layers,input.layerStandard))add('error','LAYER_STANDARD_NONCONFORMING',message,'drafting');
 for(const item of validateWaterCad(input.waterCad))add(item.severity,item.code,item.message,'water-cad');
 if(input.metresPerDrawingUnit===null||!Number.isFinite(input.metresPerDrawingUnit)||input.metresPerDrawingUnit<=0)add('error','DRAWING_SCALE_UNCALIBRATED','Drawing scale is not calibrated to a verified real-world length.','geometry');
 const sheet=input.drafting.sheet;
 const requiredFields:[string,string][]=[
  ['drawing number',sheet.drawingNumber],['drawing title',sheet.title],['company',sheet.company],['issue date',sheet.date],['designer',sheet.designer],
 ];
 for(const [label,value] of requiredFields)if(!value?.trim())add('warning','TITLE_BLOCK_FIELD_MISSING','Title block is missing '+label+'.','drafting');
 if(['FOR CONSTRUCTION','AS BUILT'].includes(sheet.status)){
  if(!sheet.checker.trim())add('error','CHECKER_REQUIRED','Checker is required before construction/as-built issue.','drafting');
  if(!sheet.approver.trim())add('error','APPROVER_REQUIRED','Approver is required before construction/as-built issue.','drafting');
 }
 const minimumTextHeight=input.dimensionStyle?.textHeightMm??2.5;
 for(const annotation of input.drafting.annotations){
  if(annotation.kind==='text'&&annotation.heightMm<minimumTextHeight)add('warning','TEXT_BELOW_STANDARD_HEIGHT','Text annotation '+annotation.id+' is below the selected dimension-style text height.','drafting');
  if((annotation.kind==='linear'||annotation.kind==='aligned')&&(!annotation.association?.a||!annotation.association?.b))add('warning','DIMENSION_NOT_ASSOCIATIVE','Dimension '+annotation.id+' is not fully associated with model geometry.','drafting');
  if(annotation.kind==='angular'&&(!annotation.association?.vertex||!annotation.association?.rayA||!annotation.association?.rayB))add('warning','DIMENSION_NOT_ASSOCIATIVE','Angular dimension '+annotation.id+' is not fully associated with model geometry.','drafting');
 }
 const layerNames=new Set(input.drafting.layers.map(layer=>layer.name.toUpperCase()));
 const shapeIds=new Set<string>();
 const geometryKeys=new Set<string>();
 const numberKey=(value:number)=>Number(value.toPrecision(10)).toString();
 for(const shape of input.shapes){
  const pointKey=(point:{x:number;y:number})=>numberKey(point.x)+','+numberKey(point.y);
  let key='';
  if(shape.type==='line'&&shape.points.length===2){const a=pointKey(shape.points[0]),b=pointKey(shape.points[1]);key='LINE:'+([a,b].sort().join('|'));}
  else if(shape.type==='circle'&&shape.points[0])key='CIRCLE:'+pointKey(shape.points[0])+':'+numberKey(shape.radius||0);
  else if(shape.type==='polyline'||shape.type==='rect'){const points=shape.points.map(pointKey),reverse=[...points].reverse();key=shape.type+':'+(points.join('|')<reverse.join('|')?points.join('|'):reverse.join('|'));}
  if(key&&geometryKeys.has(key))add('warning','DUPLICATE_GEOMETRY','Drawing contains duplicate '+shape.type+' geometry on entity '+shape.id+'.','geometry');
  if(key)geometryKeys.add(key);
 }
 for(const shape of input.shapes){
  if(!shape.id||shapeIds.has(shape.id))add('error','DUPLICATE_SHAPE_ID','CAD shape IDs must be unique and non-empty.','geometry');
  shapeIds.add(shape.id);
  if(!layerNames.has((shape.layer||'0').toUpperCase()))add('warning','UNDEFINED_SHAPE_LAYER','Shape '+shape.id+' uses undefined layer '+(shape.layer||'0')+'.','geometry');
  if(shape.points.length<1||shape.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))add('error','INVALID_SHAPE_GEOMETRY','Shape '+shape.id+' has missing or non-finite coordinates.','geometry');
  if(shape.type==='line'&&shape.points.length!==2)add('error','INVALID_LINE_GEOMETRY','Line '+shape.id+' must have exactly two endpoints.','geometry');
  if(shape.type==='circle'&&(!Number.isFinite(shape.radius)||Number(shape.radius)<=0))add('error','INVALID_CIRCLE_RADIUS','Circle '+shape.id+' must have a positive finite radius.','geometry');
 }
 for(const annotation of input.drafting.annotations)if(!layerNames.has(annotation.layer.toUpperCase()))add('warning','UNDEFINED_ANNOTATION_LAYER','Annotation '+annotation.id+' uses undefined layer '+annotation.layer+'.','drafting');
 const sheets=input.drafting.sheets?.length?input.drafting.sheets:[input.drafting.sheet];
 sheets.forEach((sheet,index)=>{
  const dimensions=sheetDimensionsMm(sheet);
  if(!Number.isFinite(dimensions.widthMm)||!Number.isFinite(dimensions.heightMm)||dimensions.widthMm<=0||dimensions.heightMm<=0)add('error','INVALID_SHEET_SIZE','Drawing sheet '+(index+1)+' has invalid dimensions.','drafting');
  if(!/^1:\d+(?:\.\d+)?$/.test(sheet.scale))add('error','INVALID_SHEET_SCALE','Drawing sheet '+(index+1)+' has an invalid scale notation.','drafting');
 });
 let viewportCount=0;
 const modelPoints=[...input.shapes.flatMap(shape=>shape.points).map(point=>({x:point.x*(input.metresPerDrawingUnit??1),y:point.y*(input.metresPerDrawingUnit??1)})),...input.waterCad.components.flatMap(component=>component.geometry.map(point=>({x:point.x,y:point.y})))];
 for(const layout of input.paperLayouts||[]){
  viewportCount+=layout.viewports.length;
  for(const message of validatePaperLayout(layout))add('error','PAPER_LAYOUT_INVALID',message,'paper-space');
  for(const viewport of layout.viewports.filter(item=>item.visible)){
   if(!modelPoints.length){add('warning','EMPTY_VIEWPORT','Viewport '+viewport.name+' has no model geometry to display.','paper-space');continue;}
   try{
    const transform=createViewportTransform(viewport);
    const mapped=modelPoints.map(point=>transform.modelToPaper(point));
    if(!mapped.some(point=>pointInsideViewport(point,viewport)))add('warning','EMPTY_VIEWPORT','Viewport '+viewport.name+' contains no drawing geometry.','paper-space');
    if(mapped.some(point=>!pointInsideViewport(point,viewport)))add('warning','GEOMETRY_OUTSIDE_VIEWPORT','Some drawing geometry falls outside viewport '+viewport.name+'.','paper-space');
   }catch(error){add('error','VIEWPORT_TRANSFORM_INVALID',viewport.name+': '+(error instanceof Error?error.message:'Invalid viewport transform.'),'paper-space');}
  }
 }
 const errors=issues.filter(item=>item.severity==='error').length,warnings=issues.filter(item=>item.severity==='warning').length;
 return {status:errors?'FAIL':warnings?'PASS_WITH_WARNINGS':'PASS',errors,warnings,issues,summary:{shapeCount:input.shapes.length,annotationCount:input.drafting.annotations.length,waterComponentCount:input.waterCad.components.length,layerCount:input.drafting.layers.length,sheetCount:sheets.length,viewportCount}};
}
