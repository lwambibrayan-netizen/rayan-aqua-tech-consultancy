/** Screen-space grips for direct selected-entity editing in the OCCT viewport. */
import type {CanvasPoint,CanvasShape} from './occt-cad-canvas-core';
export type CadGrip=Readonly<{id:string;kind:'vertex'|'circle-radius';index:number;point:CanvasPoint}>;
export function getEntityGrips(shape:CanvasShape):CadGrip[]{
 if(shape.type==='circle'&&shape.points[0]&&(shape.radius??0)>0){
  const center=shape.points[0],radius=shape.radius??0;
  return [{id:'center',kind:'vertex',index:0,point:center},{id:'radius',kind:'circle-radius',index:0,point:{x:center.x+radius,y:center.y}}];
 }
 return shape.points.map((point,index)=>({id:'vertex-'+index,kind:'vertex' as const,index,point}));
}
export function applyEntityGrip<T extends CanvasShape>(shape:T,grip:CadGrip,point:CanvasPoint):T{
 if(!Number.isFinite(point.x)||!Number.isFinite(point.y))throw new Error('Grip coordinates must be finite.');
 if(grip.kind==='circle-radius'){
  const center=shape.points[0],radius=Math.hypot(point.x-center.x,point.y-center.y);
  if(radius<=1e-10)throw new Error('Circle radius must be greater than zero.');
  return {...shape,radius} as T;
 }
 const points=shape.points.map((p,index)=>index===grip.index?{...point}:p);
 return {...shape,points} as T;
}
