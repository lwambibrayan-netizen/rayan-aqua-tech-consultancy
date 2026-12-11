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
export type CadPaperLayout = Readonly<{
  id:string; name:string; sheet:'A4'|'A3'|'A2'|'A1'|'A0'|'LETTER'|'LEGAL';
  orientation:'portrait'|'landscape'; widthMm:number; heightMm:number;
  marginMm:number; viewports:readonly CadLayoutViewport[];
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
 | Readonly<{id:string;kind:'angle';a:string;b:string;degrees:number}>;
export type CadConstraintPoint = Readonly<{id:string;point:CadPoint}>;
export type CadXref = Readonly<{
  id:string; name:string; source:string; status:'resolved'|'unresolved'|'out-of-date';
  revision:string|null; visible:boolean; locked:boolean; insertion:CadPoint;
  scale:CadPoint; rotationDeg:number;
}>;
export type CadDocumentServices = Readonly<{
  layouts:readonly CadPaperLayout[];
  plotSettings:readonly CadPlotSettings[];
  constraints:readonly CadConstraint[];
  xrefs:readonly CadXref[];
}>;
const finite=(n:number)=>Number.isFinite(n);
const point=(p:CadPoint)=>finite(p.x)&&finite(p.y);
const unique=(values:readonly {id:string}[],label:string)=> {
  const ids=new Set<string>();
  for(const v of values){if(!v.id.trim()||ids.has(v.id))throw new Error(label+' IDs must be unique and non-empty.');ids.add(v.id);}
};
export const EMPTY_CAD_DOCUMENT_SERVICES:CadDocumentServices=Object.freeze({layouts:[],plotSettings:[],constraints:[],xrefs:[]});

export function validatePaperLayout(layout:CadPaperLayout):string[]{
 const errors:string[]=[];
 if(!layout.id.trim()||!layout.name.trim())errors.push('Layout ID and name are required.');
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
 for(const layout of value.layouts){const errors=validatePaperLayout(layout);if(errors.length)throw new Error(errors.join(' '));}
 const layoutIds=new Set(value.layouts.map(x=>x.id));
 for(const p of value.plotSettings)if(!layoutIds.has(p.layoutId))throw new Error('Plot settings reference a missing layout: '+p.layoutId);
 for(const c of value.constraints){
  if(!c.id.trim())throw new Error('Constraint ID is required.');
  if(('a'in c)&&!c.a.trim())throw new Error('Constraint point reference is required.');
  if('b' in c && !c.b.trim())throw new Error('Constraint point reference is required.');
  if(('value'in c)&&(!finite(c.value)||c.value<0))throw new Error('Constraint value must be finite and non-negative.');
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
 const next={...services,layouts:[...services.layouts.filter(x=>x.id!==layout.id),layout]};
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
export function solveCadConstraints(points:readonly CadConstraintPoint[],constraints:readonly CadConstraint[],iterations=32,tolerance=1e-8):CadConstraintPoint[]{
 unique(points,'Constraint point');
 if(!Number.isInteger(iterations)||iterations<1||!finite(tolerance)||tolerance<=0)throw new Error('Solver settings are invalid.');
 const map=new Map(points.map(p=>[p.id,{x:p.point.x,y:p.point.y}]));
 if(points.some(p=>!point(p.point)))throw new Error('Constraint coordinates must be finite.');
 const get=(id:string)=>{const p=map.get(id);if(!p)throw new Error('Constraint references missing point '+id);return p;};
 const move=(p: {x:number;y:number},x:number,y:number)=>{p.x=x;p.y=y;};
 for(const c of constraints)if(c.kind==='radius')throw new Error('Radius constraints require circle geometry and cannot be solved by point constraints.');
 for(let pass=0;pass<iterations;pass++){
  let maxError=0;
  for(const c of constraints){
   if(c.kind==='fixed'){const p=get(c.a);maxError=Math.max(maxError,Math.hypot(p.x-c.point.x,p.y-c.point.y));move(p,c.point.x,c.point.y);continue;}
   if(c.kind==='radius')throw new Error('Radius constraints require circle geometry and cannot be solved by point constraints.');
   const a=get(c.a),b=get(c.b);
   if(c.kind==='coincident'){const x=(a.x+b.x)/2,y=(a.y+b.y)/2;maxError=Math.max(maxError,Math.hypot(a.x-b.x,a.y-b.y));move(a,x,y);move(b,x,y);}
   else if(c.kind==='horizontal'){maxError=Math.max(maxError,Math.abs(a.y-b.y));const y=(a.y+b.y)/2;a.y=y;b.y=y;}
   else if(c.kind==='vertical'){maxError=Math.max(maxError,Math.abs(a.x-b.x));const x=(a.x+b.x)/2;a.x=x;b.x=x;}
   else if(c.kind==='distance'){const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<=tolerance&&c.value>tolerance)throw new Error('Cannot solve a positive distance from coincident points.');const ux=len?dx/len:1,uy=len?dy/len:0,delta=(len-c.value)/2;maxError=Math.max(maxError,Math.abs(len-c.value));a.x+=ux*delta;a.y+=uy*delta;b.x-=ux*delta;b.y-=uy*delta;}
   else if(c.kind==='angle'){const len=Math.hypot(b.x-a.x,b.y-a.y);if(len<=tolerance)throw new Error('Cannot constrain the angle of a zero-length segment.');const r=c.degrees*Math.PI/180;b.x=a.x+len*Math.cos(r);b.y=a.y+len*Math.sin(r);}
  }
  if(maxError<=tolerance)break;
 }
 return [...map].map(([id,p])=>({id,point:p}));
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
