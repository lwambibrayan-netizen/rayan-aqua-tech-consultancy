/**
 * Persistent OCCT drawing services: paper-space layouts, plotting, parametric
 * constraints and external-reference lifecycle. Coordinates are model metres;
 * paper dimensions are millimetres. This module contains no UI or kernel handles.
 */
export type CadPoint = Readonly<{ x:number; y:number }>;
export type CadLayoutViewport = Readonly<{
  id:string; name:string; xMm:number; yMm:number; widthMm:number; heightMm:number;
  center:CadPoint; scale:number; rotationDeg:number; locked:boolean; visible:boolean;
}>;
export type CadTitleBlock = Readonly<{title:string;project:string;drawnBy:string;drawingNumber:string;revision:string}>;
export type CadPaperLayout = Readonly<{
  id:string; name:string; sheet:'A4'|'A3'|'A2'|'A1'|'A0'|'LETTER'|'LEGAL';
  orientation:'portrait'|'landscape'; widthMm:number; heightMm:number;
  marginMm:number; viewports:readonly CadLayoutViewport[]; titleBlock?:CadTitleBlock; plotStyleTable?:'color.ctb'|'monochrome.ctb'|'grayscale.ctb'|'screening-50.ctb';
}>;
export type CadPlotSettings = Readonly<{
  layoutId:string; device:'PDF'|'SVG'; paperUnits:'mm'; scale:'1:1';
  lineweights:boolean; monochrome:boolean; fitToPage:boolean;
}>;
export type CadConstraint =
 | Readonly<{id:string;kind:'coincident';a:string;b:string}>
 | Readonly<{id:string;kind:'horizontal'|'vertical';a:string;b:string}>
 | Readonly<{id:string;kind:'fixed';a:string;point:CadPoint}>
 | Readonly<{id:string;kind:'distance';a:string;b:string;value:number}>
 | Readonly<{id:string;kind:'radius';a:string;value:number}>
 | Readonly<{id:string;kind:'tangent';a:string;b:string;c:string}>
 | Readonly<{id:string;kind:'angle';a:string;b:string;degrees:number}>
 | Readonly<{id:string;kind:'parallel'|'perpendicular'|'equal';a:string;b:string;c:string;d:string}>;
export type CadConstraintPoint = Readonly<{id:string;point:CadPoint;radius?:number}>;
export type CadXref = Readonly<{
  id:string; name:string; source:string; status:'resolved'|'unresolved'|'out-of-date';
  revision:string|null; visible:boolean; locked:boolean; insertion:CadPoint;
  scale:CadPoint; rotationDeg:number;
}>;
export type CadDrawingUnits = 'm'|'mm'|'cm'|'ft';
export type CadUnitsSettings = Readonly<{displayUnits:CadDrawingUnits;linearPrecision:number;angularPrecision:number}>;
export const DEFAULT_CAD_UNITS_SETTINGS:CadUnitsSettings=Object.freeze({displayUnits:'m',linearPrecision:3,angularPrecision:1});
export type CadDimensionStyle = Readonly<{textHeight:number;arrowSize:number;precision:number;suffix:string}>;
export type CadDraftingSettings = Readonly<{
  gridVisible:boolean; objectSnapEnabled:boolean; gridSnapEnabled:boolean;
  orthoEnabled:boolean; polarEnabled:boolean; dynamicInputEnabled:boolean;
}>;
export const DEFAULT_CAD_DRAFTING_SETTINGS:CadDraftingSettings=Object.freeze({
  gridVisible:true,objectSnapEnabled:true,gridSnapEnabled:true,
  orthoEnabled:false,polarEnabled:false,dynamicInputEnabled:true,
});

export const DEFAULT_CAD_DIMENSION_STYLE:CadDimensionStyle=Object.freeze({textHeight:0.16,arrowSize:0.12,precision:3,suffix:' m'});
export type CadDocumentServices = Readonly<{
  layouts:readonly CadPaperLayout[];
  plotSettings:readonly CadPlotSettings[];
  constraints:readonly CadConstraint[];
  xrefs:readonly CadXref[];
  activeLayoutId?:string;
  dimensionStyle?:CadDimensionStyle;
  units?:CadUnitsSettings;
  drafting?:CadDraftingSettings;
}>;
const finite=(n:number)=>Number.isFinite(n);
const point=(p:CadPoint)=>finite(p.x)&&finite(p.y);
const unique=(values:readonly {id:string}[],label:string)=> {
  const ids=new Set<string>();
  for(const v of values){if(!v.id.trim()||ids.has(v.id))throw new Error(label+' IDs must be unique and non-empty.');ids.add(v.id);}
};
export const EMPTY_CAD_DOCUMENT_SERVICES:CadDocumentServices=Object.freeze({layouts:[],plotSettings:[],constraints:[],xrefs:[],dimensionStyle:DEFAULT_CAD_DIMENSION_STYLE,units:DEFAULT_CAD_UNITS_SETTINGS,drafting:DEFAULT_CAD_DRAFTING_SETTINGS});

export function validatePaperLayout(layout:CadPaperLayout):string[]{
 const errors:string[]=[];
 if(!layout.id.trim()||!layout.name.trim())errors.push('Layout ID and name are required.');
 if(layout.titleBlock&&Object.values(layout.titleBlock).some(value=>typeof value!=='string'||value.length>256))errors.push('Title block fields must be text no longer than 256 characters.');
 if(!finite(layout.widthMm)||!finite(layout.heightMm)||layout.widthMm<=0||layout.heightMm<=0)errors.push('Paper dimensions must be positive.');
 if(!finite(layout.marginMm)||layout.marginMm<0||layout.marginMm*2>=Math.min(layout.widthMm,layout.heightMm))errors.push('Printable margin is invalid.');
 const ids=new Set<string>();
 for(const v of layout.viewports){
  if(!v.id.trim()||ids.has(v.id))errors.push('Viewport IDs must be unique and non-empty.');ids.add(v.id);
  if(![v.xMm,v.yMm,v.widthMm,v.heightMm,v.center.x,v.center.y,v.scale,v.rotationDeg].every(finite)||v.scale<=0||v.widthMm<=0||v.heightMm<=0)errors.push('Viewport '+v.name+' has invalid dimensions or transform.');
  if(v.xMm<layout.marginMm||v.yMm<layout.marginMm||v.xMm+v.widthMm>layout.widthMm-layout.marginMm||v.yMm+v.heightMm>layout.heightMm-layout.marginMm)errors.push('Viewport '+v.name+' exceeds the printable area.');
 }
 return errors;
}
export function validateCadDocumentServices(value:CadDocumentServices):void{
 unique(value.layouts,'Layout');unique(value.constraints,'Constraint');unique(value.xrefs,'External reference');
 const units=value.units??DEFAULT_CAD_UNITS_SETTINGS;
 if(!['m','mm','cm','ft'].includes(units.displayUnits)||!Number.isInteger(units.linearPrecision)||units.linearPrecision<0||units.linearPrecision>8||!Number.isInteger(units.angularPrecision)||units.angularPrecision<0||units.angularPrecision>6)throw new Error('Drawing unit and precision settings are invalid.');
 const drafting=value.drafting??DEFAULT_CAD_DRAFTING_SETTINGS;
 if(Object.values(drafting).some(setting=>typeof setting!=='boolean'))throw new Error('Drafting mode settings must be boolean values.');
 const dimensionStyle=value.dimensionStyle??DEFAULT_CAD_DIMENSION_STYLE;
 if(!finite(dimensionStyle.textHeight)||dimensionStyle.textHeight<=0||!finite(dimensionStyle.arrowSize)||dimensionStyle.arrowSize<=0||!Number.isInteger(dimensionStyle.precision)||dimensionStyle.precision<0||dimensionStyle.precision>8||typeof dimensionStyle.suffix!=='string'||dimensionStyle.suffix.length>16)throw new Error('Dimension style settings are invalid.');
 for(const layout of value.layouts){const errors=validatePaperLayout(layout);if(errors.length)throw new Error(errors.join(' '));}
 const layoutIds=new Set(value.layouts.map(x=>x.id));
 if(value.activeLayoutId&&!layoutIds.has(value.activeLayoutId))throw new Error('Active paper layout references a missing layout.');
 for(const p of value.plotSettings)if(!layoutIds.has(p.layoutId))throw new Error('Plot settings reference a missing layout: '+p.layoutId);
 for(const c of value.constraints){
  if(!c.id.trim())throw new Error('Constraint ID is required.');
  if(('a'in c)&&!c.a.trim())throw new Error('Constraint point reference is required.');
  if('b' in c && !c.b.trim())throw new Error('Constraint point reference is required.');
  if(c.kind==='tangent'&&!c.c.trim())throw new Error('Tangent constraint requires circle centre and two line endpoints.');
  if((c.kind==='parallel'||c.kind==='perpendicular'||c.kind==='equal')&&(!c.c.trim()||!c.d.trim()))throw new Error('Four point references are required for segment constraints.');
  if(('value'in c)&&(!finite(c.value)||c.value<0||(c.kind==='radius'&&c.value<=0)))throw new Error('Constraint value must be finite and non-negative; radius must be positive.');
  if(c.kind==='fixed'&&!point(c.point))throw new Error('Fixed constraint point must be finite.');
  if(c.kind==='angle'&&!finite(c.degrees))throw new Error('Constraint angle must be finite.');
 }
 for(const x of value.xrefs){
  if(!x.name.trim()||!x.source.trim())throw new Error('External reference name and source are required.');
  if(!point(x.insertion)||!point(x.scale)||!finite(x.rotationDeg)||x.scale.x===0||x.scale.y===0)throw new Error('External reference transform is invalid.');
 }
}
export function upsertPaperLayout(services:CadDocumentServices,layout:CadPaperLayout):CadDocumentServices{
 const errors=validatePaperLayout(layout);if(errors.length)throw new Error(errors.join(' '));
 const next={...services,layouts:[...services.layouts.filter(x=>x.id!==layout.id),layout],activeLayoutId:services.activeLayoutId??layout.id};
 validateCadDocumentServices(next);return next;
}
export function createPlotSettings(layout:CadPaperLayout,device:CadPlotSettings['device'],options:Partial<Omit<CadPlotSettings,'layoutId'|'device'|'paperUnits'|'scale'>>={}):CadPlotSettings{
 const errors=validatePaperLayout(layout);if(errors.length)throw new Error(errors.join(' '));
 return{layoutId:layout.id,device,paperUnits:'mm',scale:'1:1',lineweights:options.lineweights??true,monochrome:options.monochrome??false,fitToPage:options.fitToPage??false};
}
export function validatePlotRequest(layout:CadPaperLayout,settings:CadPlotSettings):string[]{
 const errors=validatePaperLayout(layout);
 if(settings.layoutId!==layout.id)errors.push('Plot settings do not belong to the selected layout.');
 if(settings.paperUnits!=='mm'||settings.scale!=='1:1')errors.push('Plot output must use paper millimetres at 1:1.');
 return errors;
}
export function solveCadConstraints(points:readonly CadConstraintPoint[],constraints:readonly CadConstraint[],iterations=64,tolerance=1e-8):CadConstraintPoint[]{
 unique(points,'Constraint point');
 if(!Number.isInteger(iterations)||iterations<1||!finite(tolerance)||tolerance<=0)throw new Error('Solver settings are invalid.');
 const map=new Map(points.map(p=>[p.id,{x:p.point.x,y:p.point.y,...(p.radius!==undefined?{radius:p.radius}:{})}]));
 if(points.some(p=>!point(p.point)))throw new Error('Constraint coordinates must be finite.');
 const get=(id:string)=>{const p=map.get(id);if(!p)throw new Error('Constraint references missing point '+id);return p;};
 const fixed=new Map<string,CadPoint>();
 for(const c of constraints)if(c.kind==='fixed')fixed.set(c.a,c.point);
 const dist=(a:CadPoint,b:CadPoint)=>Math.hypot(a.x-b.x,a.y-b.y);
 const set=(target:{x:number;y:number},value:CadPoint)=>{target.x=value.x;target.y=value.y;};
 const residual=(c:CadConstraint):number=>{
  if(c.kind==='fixed')return dist(get(c.a),c.point);
  const a=get(c.a);
  if(c.kind==='radius'){if(a.radius===undefined)throw new Error('Radius constraint requires a circle centre point: '+c.a);return Math.abs(a.radius-c.value);}
  if(c.kind==='tangent'){const b=get(c.b),end=get(c.c),dx=end.x-b.x,dy=end.y-b.y,len=Math.hypot(dx,dy);if(a.radius===undefined||len<=tolerance)throw new Error('TANGENT requires a circle centre with radius and a non-zero line.');return Math.abs(Math.abs((dx*(a.y-b.y)-dy*(a.x-b.x))/len)-a.radius);}
  const b=get(c.b);
  if(c.kind==='coincident')return dist(a,b);
  if(c.kind==='horizontal')return Math.abs(a.y-b.y);
  if(c.kind==='vertical')return Math.abs(a.x-b.x);
  if(c.kind==='distance')return Math.abs(dist(a,b)-c.value);
  if(c.kind==='angle'){const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;return Math.abs(((angle-c.degrees+540)%360)-180);}
  if(!('c' in c))throw new Error('Segment relation constraint is missing its second segment.');
  const cPoint=get(c.c),d=get(c.d),v1={x:b.x-a.x,y:b.y-a.y},v2={x:d.x-cPoint.x,y:d.y-cPoint.y};
  const l1=Math.hypot(v1.x,v1.y),l2=Math.hypot(v2.x,v2.y);
  if(l1<=tolerance||l2<=tolerance)return Infinity;
  if(c.kind==='parallel')return Math.abs(v1.x*v2.y-v1.y*v2.x)/(l1*l2);
  if(c.kind==='perpendicular')return Math.abs((v1.x*v2.x+v1.y*v2.y)/(l1*l2));
  return Math.abs(l1-l2);
 };
 const movePair=(aId:string,bId:string,targetA:CadPoint,targetB:CadPoint)=>{
  const a=get(aId),b=get(bId),aFixed=fixed.has(aId),bFixed=fixed.has(bId);
  if(aFixed&&bFixed){if(dist(a,targetA)>tolerance||dist(b,targetB)>tolerance)throw new Error('Constraint conflict: fixed points prevent the requested geometry.');return;}
  if(aFixed){set(b,targetB);return;}
  if(bFixed){set(a,targetA);return;}
  set(a,targetA);set(b,targetB);
 };
 for(let pass=0;pass<iterations;pass++){
  for(const c of constraints){
   if(c.kind==='fixed'){set(get(c.a),c.point);continue;}
   if(c.kind==='radius'){const circle=get(c.a);if(circle.radius===undefined)throw new Error('Radius constraint requires a circle centre point: '+c.a);circle.radius=c.value;continue;}
   if(c.kind==='tangent'){const center=get(c.a),start=get(c.b),end=get(c.c),dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy);if(center.radius===undefined||len<=tolerance)throw new Error('TANGENT requires a circle centre with radius and a non-zero line.');const signed=(dx*(center.y-start.y)-dy*(center.x-start.x))/len,side=signed<0?-1:1,nx=-dy/len,ny=dx/len,projection={x:center.x-nx*signed,y:center.y-ny*signed},target={x:projection.x+nx*side*center.radius,y:projection.y+ny*side*center.radius};if(fixed.has(c.a)){if(dist(center,target)>tolerance)throw new Error('Constraint conflict: fixed circle centre cannot satisfy TANGENT.');}else set(center,target);continue;}
   const a=get(c.a),b=get(c.b),aFixed=fixed.has(c.a),bFixed=fixed.has(c.b);
   if(c.kind==='coincident'){
    const target=aFixed?{...a}:bFixed?{...b}:{x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    movePair(c.a,c.b,target,target);
   }else if(c.kind==='horizontal'||c.kind==='vertical'){
    if(c.kind==='horizontal'){
     const y=aFixed?a.y:bFixed?b.y:(a.y+b.y)/2;
     movePair(c.a,c.b,{x:a.x,y},{x:b.x,y});
    }else{
     const x=aFixed?a.x:bFixed?b.x:(a.x+b.x)/2;
     movePair(c.a,c.b,{x,y:a.y},{x,y:b.y});
    }
   }else if(c.kind==='distance'){
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    if(len<=tolerance&&c.value>tolerance)throw new Error('Cannot solve a positive distance from coincident points.');
    const ux=len?dx/len:1,uy=len?dy/len:0;
    const targetA={x:a.x,y:a.y},targetB={x:a.x+ux*c.value,y:a.y+uy*c.value};
    if(aFixed)movePair(c.a,c.b,a,targetB);
    else if(bFixed)movePair(c.a,c.b,{x:b.x-ux*c.value,y:b.y-uy*c.value},b);
    else {const halfDelta=(c.value-len)/2;movePair(c.a,c.b,{x:a.x-ux*halfDelta,y:a.y-uy*halfDelta},{x:b.x+ux*halfDelta,y:b.y+uy*halfDelta});}
   }else if(c.kind==='angle'){
    const length=dist(a,b);if(length<=tolerance)throw new Error('Cannot constrain the angle of a zero-length segment.');
    const angle=c.degrees*Math.PI/180,vector={x:length*Math.cos(angle),y:length*Math.sin(angle)};
    if(aFixed&&bFixed){if(dist(b,{x:a.x+vector.x,y:a.y+vector.y})>tolerance)throw new Error('Constraint conflict: fixed points prevent the requested angle.');}
    else if(bFixed)set(a,{x:b.x-vector.x,y:b.y-vector.y});else set(b,{x:a.x+vector.x,y:a.y+vector.y});
   }else{
    if(!('c' in c))throw new Error('Segment relation constraint is missing its second segment.');
    const cp=get(c.c),d=get(c.d),v1={x:b.x-a.x,y:b.y-a.y},v2={x:d.x-cp.x,y:d.y-cp.y};
    const l1=Math.hypot(v1.x,v1.y),l2=Math.hypot(v2.x,v2.y);
    if(l1<=tolerance||l2<=tolerance)throw new Error('Parallel, perpendicular and equal constraints require non-zero segments.');
    const angle=Math.atan2(v1.y,v1.x)+(c.kind==='perpendicular'?Math.PI/2:0);
    const length=c.kind==='equal'?l1:l2;
    const targetD={x:cp.x+Math.cos(angle)*length,y:cp.y+Math.sin(angle)*length};
    const targetC={x:d.x-Math.cos(angle)*length,y:d.y-Math.sin(angle)*length};
    const cFixed=fixed.has(c.c),dFixed=fixed.has(c.d);
    if(cFixed&&dFixed){if(dist(cp,targetC)>tolerance||dist(d,targetD)>tolerance)throw new Error('Constraint conflict: fixed segment endpoints prevent the requested relation.');}
    else if(cFixed)set(d,targetD);else set(cp,targetC);
   }
  }
  let error=0;
  for(const c of constraints)error=Math.max(error,residual(c));
  if(error<=tolerance)return [...map].map(([id,p])=>({id,point:{x:p.x,y:p.y},...(p.radius!==undefined?{radius:p.radius}:{})}));
 }
 const remaining=Math.max(0,...constraints.map(residual));
 if(remaining>tolerance*10)throw new Error('Constraint solver did not converge; residual '+remaining.toExponential(2)+'. Check for conflicting constraints.');
 return [...map].map(([id,p])=>({id,point:{x:p.x,y:p.y},...(p.radius!==undefined?{radius:p.radius}:{})}));
}
export function attachExternalReference(services:CadDocumentServices,xref:CadXref):CadDocumentServices{
 const next={...services,xrefs:[...services.xrefs.filter(x=>x.id!==xref.id),xref]};validateCadDocumentServices(next);return next;
}
export function markExternalReferenceReloaded(services:CadDocumentServices,id:string,revision:string|null):CadDocumentServices{
 const found=services.xrefs.find(x=>x.id===id);if(!found)throw new Error('External reference not found: '+id);
 const status:CadXref['status']=revision===null?'unresolved':'resolved';
 const xrefs=services.xrefs.map(x=>x.id===id?{...x,revision,status}:x);
 return{...services,xrefs};
}
export function resolveExternalReferencePath(source:string,basePath:string):string{
 if(!source.trim()||source.includes('\\0'))throw new Error('External reference path is invalid.');
 if(/^(?:[a-z]+:)?\/\//i.test(source)||source.startsWith('/'))return source;
 const parts=(basePath+'/'+source).split('/');
 const normalized:string[]=[];
 for(const part of parts){if(!part||part==='.')continue;if(part==='..'){if(normalized.length)normalized.pop();}else normalized.push(part);}
 return normalized.join('/');
}

export function setExternalReferenceState(services:CadDocumentServices,id:string,patch:Readonly<{visible?:boolean;locked?:boolean}>):CadDocumentServices{
 const found=services.xrefs.find(x=>x.id===id);if(!found)throw new Error('External reference not found: '+id);
 return {...services,xrefs:services.xrefs.map(x=>x.id===id?{...x,...patch}:x)};
}
export function detachExternalReference(services:CadDocumentServices,id:string):CadDocumentServices{
 if(!services.xrefs.some(x=>x.id===id))throw new Error('External reference not found: '+id);
 return {...services,xrefs:services.xrefs.filter(x=>x.id!==id)};
}
export function removePaperLayout(services:CadDocumentServices,id:string):CadDocumentServices{
 if(!services.layouts.some(x=>x.id===id))throw new Error('Paper layout not found: '+id);
 const layouts=services.layouts.filter(x=>x.id!==id);return {...services,layouts,plotSettings:services.plotSettings.filter(x=>x.layoutId!==id),activeLayoutId:services.activeLayoutId===id?layouts[0]?.id:services.activeLayoutId};
}
