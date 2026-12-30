/**
 * Analytic 2D curve primitives for the AquaCAD geometry kernel.
 * Parameter t is normalized to [0,1]. Angles are radians; lengths are metres.
 */
import type { Point2D } from './cad-geometry';
import { CAD_ANGULAR_TOLERANCE_RAD } from './cad-precision';

export type CadLineCurve = Readonly<{ kind:'line'; start:Point2D; end:Point2D }>;
export type CadCircleCurve = Readonly<{ kind:'circle'; center:Point2D; radius:number }>;
export type CadArcCurve = Readonly<{ kind:'arc'; center:Point2D; radius:number; startAngle:number; sweep:number }>;
export type CadCurve2D = CadLineCurve | CadCircleCurve | CadArcCurve;
export type CurveBounds2D = Readonly<{minX:number;minY:number;maxX:number;maxY:number}>;

const finitePoint=(p:Point2D)=>{if(!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Curve coordinates must be finite.');};
const finiteCurve=(curve:CadCurve2D)=>{
  if(curve.kind==='line'){finitePoint(curve.start);finitePoint(curve.end);}
  else {finitePoint(curve.center);if(!Number.isFinite(curve.radius)||curve.radius<=0)throw new Error('Curve radius must be finite and positive.');if(curve.kind==='arc'&&(!Number.isFinite(curve.startAngle)||!Number.isFinite(curve.sweep)||curve.sweep===0||Math.abs(curve.sweep)>Math.PI*2))throw new Error('Arc angles and sweep must be finite; sweep must be non-zero and no more than one revolution.');}
};
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const point=(center:Point2D,radius:number,angle:number):Point2D=>({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)});
const angleOnSweep=(angle:number,start:number,sweep:number,tolerance=CAD_ANGULAR_TOLERANCE_RAD)=>{
  const tau=Math.PI*2,positive=(value:number)=>((value%tau)+tau)%tau;
  return sweep>0?positive(angle-start)<=sweep+tolerance:positive(start-angle)<=-sweep+tolerance;
};
export function curvePointAt(curve:CadCurve2D,t:number):Point2D {
  finiteCurve(curve);if(!Number.isFinite(t)||t<0||t>1)throw new Error('Curve parameter must be within [0,1].');
  if(curve.kind==='line')return {x:curve.start.x+(curve.end.x-curve.start.x)*t,y:curve.start.y+(curve.end.y-curve.start.y)*t};
  const angle=curve.kind==='circle'?t*Math.PI*2:curve.startAngle+curve.sweep*t;
  return point(curve.center,curve.radius,angle);
}
export function curveTangentAt(curve:CadCurve2D,t:number):Point2D {
  finiteCurve(curve);if(!Number.isFinite(t)||t<0||t>1)throw new Error('Curve parameter must be within [0,1].');
  if(curve.kind==='line'){const dx=curve.end.x-curve.start.x,dy=curve.end.y-curve.start.y,length=Math.hypot(dx,dy);if(length===0)throw new Error('A zero-length line has no tangent.');return {x:dx/length,y:dy/length};}
  const angle=curve.kind==='circle'?t*Math.PI*2:curve.startAngle+curve.sweep*t;
  const direction=curve.kind==='arc'?Math.sign(curve.sweep):1;
  return {x:-Math.sin(angle)*direction,y:Math.cos(angle)*direction};
}
export function curveCurvatureAt(curve:CadCurve2D,t:number):number {
  finiteCurve(curve);if(!Number.isFinite(t)||t<0||t>1)throw new Error('Curve parameter must be within [0,1].');
  return curve.kind==='line'?0:1/curve.radius;
}
export function curveLength(curve:CadCurve2D):number {
  finiteCurve(curve);return curve.kind==='line'?Math.hypot(curve.end.x-curve.start.x,curve.end.y-curve.start.y):
    curve.radius*(curve.kind==='circle'?Math.PI*2:Math.abs(curve.sweep));
}
export function curveClosestPoint(curve:CadCurve2D,p:Point2D):Point2D {
  finiteCurve(curve);finitePoint(p);
  if(curve.kind==='line'){
    const dx=curve.end.x-curve.start.x,dy=curve.end.y-curve.start.y,d2=dx*dx+dy*dy;
    if(d2===0)return {...curve.start};
    const t=clamp(((p.x-curve.start.x)*dx+(p.y-curve.start.y)*dy)/d2);
    return curvePointAt(curve,t);
  }
  const angle=Math.atan2(p.y-curve.center.y,p.x-curve.center.x);
  if(curve.kind==='arc'&&!angleOnSweep(angle,curve.startAngle,curve.sweep)){
    const start=curvePointAt(curve,0),end=curvePointAt(curve,1);
    return Math.hypot(p.x-start.x,p.y-start.y)<=Math.hypot(p.x-end.x,p.y-end.y)?start:end;
  }
  if(p.x===curve.center.x&&p.y===curve.center.y)return curvePointAt(curve,0);
  return point(curve.center,curve.radius,angle);
}
export function curveSplit(curve:CadCurve2D,t:number):[CadCurve2D,CadCurve2D] {
  finiteCurve(curve);if(!Number.isFinite(t)||t<=0||t>=1)throw new Error('Curve split parameter must be strictly inside (0,1).');
  if(curve.kind==='line'){const middle=curvePointAt(curve,t);return [{...curve,end:middle},{...curve,start:middle}];}
  if(curve.kind==='circle'){
    return [{kind:'arc',center:curve.center,radius:curve.radius,startAngle:0,sweep:Math.PI*2*t},
      {kind:'arc',center:curve.center,radius:curve.radius,startAngle:Math.PI*2*t,sweep:Math.PI*2*(1-t)}];
  }
  const middle=curve.startAngle+curve.sweep*t;
  return [{...curve,sweep:curve.sweep*t},{...curve,startAngle:middle,sweep:curve.sweep*(1-t)}];
}
export function curveTrim(curve:CadCurve2D,start:number,end:number):CadCurve2D {
  finiteCurve(curve);if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>1||start>=end)throw new Error('Curve trim parameters must satisfy 0 ≤ start < end ≤ 1.');
  if(curve.kind==='line')return {kind:'line',start:curvePointAt(curve,start),end:curvePointAt(curve,end)};
  if(curve.kind==='circle')return {kind:'arc',center:curve.center,radius:curve.radius,startAngle:start*Math.PI*2,sweep:(end-start)*Math.PI*2};
  return {...curve,startAngle:curve.startAngle+curve.sweep*start,sweep:curve.sweep*(end-start)};
}
export function curveReverse(curve:CadCurve2D):CadCurve2D {
  finiteCurve(curve);
  if(curve.kind==='line')return {kind:'line',start:curve.end,end:curve.start};
  if(curve.kind==='circle')return curve;
  return {...curve,startAngle:curve.startAngle+curve.sweep,sweep:-curve.sweep};
}
export function curveBounds(curve:CadCurve2D):CurveBounds2D {
  finiteCurve(curve);
  if(curve.kind==='line')return {minX:Math.min(curve.start.x,curve.end.x),minY:Math.min(curve.start.y,curve.end.y),maxX:Math.max(curve.start.x,curve.end.x),maxY:Math.max(curve.start.y,curve.end.y)};
  const angles=curve.kind==='circle'?[0,Math.PI/2,Math.PI,Math.PI*1.5]:[
    curve.startAngle,curve.startAngle+curve.sweep,...[0,Math.PI/2,Math.PI,Math.PI*1.5].filter(angle=>angleOnSweep(angle,curve.startAngle,curve.sweep)),
  ];
  const points=angles.map(angle=>({
    x:Math.abs(Math.cos(angle))<=CAD_ANGULAR_TOLERANCE_RAD?curve.center.x:curve.center.x+curve.radius*Math.cos(angle),
    y:Math.abs(Math.sin(angle))<=CAD_ANGULAR_TOLERANCE_RAD?curve.center.y:curve.center.y+curve.radius*Math.sin(angle),
  }));
  return {minX:Math.min(...points.map(p=>p.x)),minY:Math.min(...points.map(p=>p.y)),maxX:Math.max(...points.map(p=>p.x)),maxY:Math.max(...points.map(p=>p.y))};
}
export function curveIsClosed(curve:CadCurve2D):boolean {
  finiteCurve(curve);return curve.kind==='circle'||(curve.kind==='arc'&&Math.abs(Math.abs(curve.sweep)-Math.PI*2)<=CAD_ANGULAR_TOLERANCE_RAD);
}
export function curveIsPlanar(_curve:CadCurve2D):true { return true; }
