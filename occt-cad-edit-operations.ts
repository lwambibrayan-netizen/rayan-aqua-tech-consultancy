/** Pure, deterministic 2D edit operations for the OCCT drawing document. */
export type DraftPoint = Readonly<{x:number;y:number}>;
export type DraftEntity = Readonly<{
  id:string; type:'line'|'polyline'|'rect'|'circle'; points:readonly DraftPoint[];
  radius?:number; bulges?:readonly number[]; ellipse?:Readonly<{center:DraftPoint;majorRadius:number;minorRadius:number;rotationRad:number}>; layer:string; closed?:boolean;
  annotation?: Readonly<{kind:'text'|'dimension'|'leader';text:string;height:number;rotation?:number;associativeRefs?:readonly [string,string];associativeIndices?:readonly [number,number];associationOffset?:DraftPoint;textOverride?:boolean}>;
  hatch?:Readonly<{pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number}>;
  region?:boolean;wipeout?:boolean;controlPoints?:readonly DraftPoint[];widthMm?:number;groupId?:string;construction?:boolean;ray?:boolean;
}>;
const clone=(e:DraftEntity):DraftEntity=>({...e,points:e.points.map(p=>({...p})),...(e.bulges?{bulges:[...e.bulges]}:{}),...(e.ellipse?{ellipse:{...e.ellipse,center:{...e.ellipse.center}}}:{}),...(e.controlPoints?{controlPoints:e.controlPoints.map(p=>({...p}))}:{})});

function rectangleAsClosedPolyline(entity:DraftEntity):DraftEntity{
 if(entity.type!=='rect')return clone(entity);
 const [a,b]=entity.points;
 return {id:entity.id,type:'polyline',points:[point(a.x,a.y),point(b.x,a.y),point(b.x,b.y),point(a.x,b.y)],bulges:[0,0,0,0],closed:true,layer:entity.layer};
}
function circleAsClosedPolyline(entity:DraftEntity):DraftEntity{
 if(entity.type!=='circle')return clone(entity);
 const center=entity.points[0],radius=entity.radius??0;
 if(!center||!Number.isFinite(radius)||radius<=1e-12)throw new Error('Cannot convert an invalid circle for curve editing.');
 const points=Array.from({length:4},(_,index)=>point(center.x+radius*Math.cos(index*Math.PI/2),center.y+radius*Math.sin(index*Math.PI/2)));
 return {id:entity.id,type:'polyline',points,bulges:Array(4).fill(Math.tan(Math.PI/8)),closed:true,layer:entity.layer};
}
const point=(x:number,y:number):DraftPoint=>({x,y});
const assertVector=(p:DraftPoint)=>{if(!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Edit coordinates must be finite.');};
const mapPoints=(e:DraftEntity,fn:(p:DraftPoint)=>DraftPoint):DraftEntity=>{
  const next=clone(e),points=e.points.map(fn);
  if(!e.ellipse)return {...next,points};
  const center=fn(e.ellipse.center),angle=e.ellipse.rotationRad;
  const majorEnd=fn({x:e.ellipse.center.x+e.ellipse.majorRadius*Math.cos(angle),y:e.ellipse.center.y+e.ellipse.majorRadius*Math.sin(angle)});
  const minorEnd=fn({x:e.ellipse.center.x-e.ellipse.minorRadius*Math.sin(angle),y:e.ellipse.center.y+e.ellipse.minorRadius*Math.cos(angle)});
  const majorVector={x:majorEnd.x-center.x,y:majorEnd.y-center.y},minorVector={x:minorEnd.x-center.x,y:minorEnd.y-center.y};
  return {...next,points,ellipse:{center,majorRadius:Math.hypot(majorVector.x,majorVector.y),minorRadius:Math.hypot(minorVector.x,minorVector.y),rotationRad:Math.atan2(majorVector.y,majorVector.x)}};
};
export function moveDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],dx:number,dy:number):DraftEntity[]{
  if(!Number.isFinite(dx)||!Number.isFinite(dy))throw new Error('Move displacement must be finite.');
  const selected=new Set(ids); return entities.map(e=>selected.has(e.id)?mapPoints(e,p=>point(p.x+dx,p.y+dy)):clone(e));
}
export function copyDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],dx:number,dy:number,createId:()=>string):DraftEntity[]{
  if(!Number.isFinite(dx)||!Number.isFinite(dy))throw new Error('Copy displacement must be finite.');
  const selected=new Set(ids); return [...entities.map(clone),...entities.filter(e=>selected.has(e.id)).map(e=>({...mapPoints(e,p=>point(p.x+dx,p.y+dy)),id:createId()}))];
}
export function rotateDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],origin:DraftPoint,degrees:number):DraftEntity[]{
  assertVector(origin); if(!Number.isFinite(degrees))throw new Error('Rotation angle must be finite.');
  const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a),selected=new Set(ids);
  return entities.map(e=>selected.has(e.id)?mapPoints(e,p=>{const x=p.x-origin.x,y=p.y-origin.y;return point(origin.x+x*c-y*s,origin.y+x*s+y*c);}):clone(e));
}
export function scaleDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],origin:DraftPoint,factor:number):DraftEntity[]{
  assertVector(origin); if(!Number.isFinite(factor)||factor<=0)throw new Error('Scale factor must be greater than zero.');
  const selected=new Set(ids);
  return entities.map(e=>{if(!selected.has(e.id))return clone(e);const next=mapPoints(e,p=>point(origin.x+(p.x-origin.x)*factor,origin.y+(p.y-origin.y)*factor));return e.type==='circle'?{...next,radius:(e.radius??0)*factor}:next;});
}
export function mirrorDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],axisA:DraftPoint,axisB:DraftPoint):DraftEntity[]{
  assertVector(axisA);assertVector(axisB);const dx=axisB.x-axisA.x,dy=axisB.y-axisA.y,len=Math.hypot(dx,dy);
  if(len<=1e-12)throw new Error('Mirror axis points must be different.');
  const ux=dx/len,uy=dy/len,selected=new Set(ids);
  return entities.map(e=>{if(!selected.has(e.id))return clone(e);const mirrored=mapPoints(e,p=>{const x=p.x-axisA.x,y=p.y-axisA.y,dot=x*ux+y*uy;const px=axisA.x+2*dot*ux-x,py=axisA.y+2*dot*uy-y;return point(px,py);});return e.type==='polyline'&&e.bulges?{...mirrored,bulges:e.bulges.map(value=>-value)}:mirrored;});
}
export function rectangularArrayDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],rows:number,columns:number,rowSpacing:number,columnSpacing:number,createId:()=>string):DraftEntity[]{
  if(!Number.isInteger(rows)||rows<1||!Number.isInteger(columns)||columns<1)throw new Error('Array rows and columns must be positive integers.');
  if(!Number.isFinite(rowSpacing)||!Number.isFinite(columnSpacing))throw new Error('Array spacing must be finite.');
  const selected=new Set(ids),source=entities.filter(e=>selected.has(e.id));
  const output=entities.map(clone);
  for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
    if(row===0&&col===0)continue;
    for(const entity of source)output.push({...mapPoints(entity,p=>point(p.x+col*columnSpacing,p.y+row*rowSpacing)),id:createId()});
  }
  return output;
}

type DraftSegment=Readonly<{a:DraftPoint;b:DraftPoint;index:number;t0:number;t1:number;bulge:number}>;
function polylineSegments(entity:DraftEntity,arcSteps=48):DraftSegment[]{
 if(entity.type==='line')return [{a:entity.points[0],b:entity.points[1],index:0,t0:0,t1:1,bulge:0}];
 if(entity.type!=='polyline')return [];
 const count=entity.closed?entity.points.length:entity.points.length-1,result:DraftSegment[]=[];
 for(let index=0;index<count;index++){
  const a=entity.points[index],b=entity.points[(index+1)%entity.points.length],bulge=entity.bulges?.[index]??0;
  if(Math.abs(bulge)<1e-12){result.push({a,b,index,t0:0,t1:1,bulge:0});continue;}
  const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy),offset=chord*(1-bulge*bulge)/(4*bulge),mid=point((a.x+b.x)/2,(a.y+b.y)/2);
  const center=point(mid.x-dy/chord*offset,mid.y+dx/chord*offset),radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
  const start=Math.atan2(a.y-center.y,a.x-center.x),sweep=4*Math.atan(bulge),steps=Math.max(4,Math.ceil(Math.abs(sweep)/(Math.PI/arcSteps)));
  let previous=a;
  for(let step=1;step<=steps;step++){
   const t=step/steps,angle=start+sweep*t,next=step===steps?b:point(center.x+radius*Math.cos(angle),center.y+radius*Math.sin(angle));
   result.push({a:previous,b:next,index,t0:(step-1)/steps,t1:t,bulge});previous=next;
  }
 }
 return result;
}
function pointSegmentParameter(p:DraftPoint,a:DraftPoint,b:DraftPoint):number{
 const dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy;
 return l2<=1e-24?0:Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l2));
}
function splitBulge(bulge:number,t:number):[number,number]{
 if(Math.abs(bulge)<1e-12)return[0,0];
 const angle=4*Math.atan(bulge);
 return [Math.tan(angle*t/4),Math.tan(angle*(1-t)/4)];
}
function pointOnBulge(a:DraftPoint,b:DraftPoint,bulge:number,t:number):DraftPoint{
 if(Math.abs(bulge)<1e-12)return point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
 const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy),offset=chord*(1-bulge*bulge)/(4*bulge),mid=point((a.x+b.x)/2,(a.y+b.y)/2);
 const center=point(mid.x-dy/chord*offset,mid.y+dx/chord*offset),radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge)),start=Math.atan2(a.y-center.y,a.x-center.x),angle=start+4*Math.atan(bulge)*t;
 return point(center.x+radius*Math.cos(angle),center.y+radius*Math.sin(angle));
}
function curvePointAt(entity:DraftEntity,index:number,t:number):DraftPoint{
 const a=entity.points[index],b=entity.points[(index+1)%entity.points.length],bulge=entity.type==='polyline'?(entity.bulges?.[index]??0):0;
 return pointOnBulge(a,b,bulge,t);
}
function bulgeCircle(a:DraftPoint,b:DraftPoint,bulge:number):{center:DraftPoint;radius:number;startAngle:number;sweep:number}{
 const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy),offset=chord*(1-bulge*bulge)/(4*bulge),mid=point((a.x+b.x)/2,(a.y+b.y)/2);
 return {center:point(mid.x-dy/chord*offset,mid.y+dx/chord*offset),radius:chord*(1+bulge*bulge)/(4*Math.abs(bulge)),startAngle:Math.atan2(a.y-(mid.y+dx/chord*offset),a.x-(mid.x-dy/chord*offset)),sweep:4*Math.atan(bulge)};
}
function circleSegmentIntersections(center:DraftPoint,radius:number,a:DraftPoint,b:DraftPoint):DraftPoint[]{
 const dx=b.x-a.x,dy=b.y-a.y,fx=a.x-center.x,fy=a.y-center.y,A=dx*dx+dy*dy;
 if(A<=1e-24)return [];
 const B=2*(fx*dx+fy*dy),C=fx*fx+fy*fy-radius*radius,disc=B*B-4*A*C;
 if(disc<-1e-9)return [];
 const root=Math.sqrt(Math.max(0,disc)),ts=[(-B-root)/(2*A),(-B+root)/(2*A)];
 return ts.filter((t,index)=>t>=-1e-9&&t<=1+1e-9&&(index===0||Math.abs(t-ts[0])>1e-9)).map(t=>point(a.x+dx*t,a.y+dy*t));
}
function projectPointToCurveSegment(entity:DraftEntity,index:number,p:DraftPoint):{t:number;point:DraftPoint;distance:number}{
 const a=entity.points[index],b=entity.points[(index+1)%entity.points.length],bulge=entity.type==='polyline'?(entity.bulges?.[index]??0):0;
 if(Math.abs(bulge)<1e-12){
  const t=pointSegmentParameter(p,a,b),q=point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
  return {t,point:q,distance:Math.hypot(p.x-q.x,p.y-q.y)};
 }
 const arc=bulgeCircle(a,b,bulge),dx=p.x-arc.center.x,dy=p.y-arc.center.y,radial=Math.hypot(dx,dy);
 if(radial<=1e-12)return {t:0,point:a,distance:arc.radius};
 const angle=Math.atan2(dy,dx),delta=directedAngleDelta(arc.startAngle,angle,Math.sign(arc.sweep)),t=Math.max(0,Math.min(1,delta/Math.abs(arc.sweep)));
 const q=point(arc.center.x+arc.radius*Math.cos(angle),arc.center.y+arc.radius*Math.sin(angle));
 const within=delta<=Math.abs(arc.sweep)+1e-8;
 return {t,point:within?q:(Math.hypot(p.x-a.x,p.y-a.y)<=Math.hypot(p.x-b.x,p.y-b.y)?a:b),distance:within?Math.abs(radial-arc.radius):Math.min(Math.hypot(p.x-a.x,p.y-a.y),Math.hypot(p.x-b.x,p.y-b.y))};
}
function directedAngleDelta(from:number,to:number,direction:number):number{
 let delta=(to-from)*direction;
 while(delta<0)delta+=Math.PI*2;
 while(delta>=Math.PI*2)delta-=Math.PI*2;
 return delta;
}
function curveTangentAt(entity:DraftEntity,index:number,t:number):DraftPoint{
 const a=entity.points[index],b=entity.points[(index+1)%entity.points.length],bulge=entity.type==='polyline'?(entity.bulges?.[index]??0):0;
 if(Math.abs(bulge)<1e-12){const length=Math.hypot(b.x-a.x,b.y-a.y)||1;return point((b.x-a.x)/length,(b.y-a.y)/length);}
 const p=pointOnBulge(a,b,bulge,t),dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy),offset=chord*(1-bulge*bulge)/(4*bulge),mid=point((a.x+b.x)/2,(a.y+b.y)/2),center=point(mid.x-dy/chord*offset,mid.y+dx/chord*offset);
 const angle=Math.atan2(p.y-center.y,p.x-center.x)+(bulge>0?Math.PI/2:-Math.PI/2);
 return point(Math.cos(angle),Math.sin(angle));
}
function lineEndpoints(e:DraftEntity):readonly [DraftPoint,DraftPoint]|null{
  if(e.type==='line'&&e.points.length===2)return [e.points[0],e.points[1]];
  return null;
}
export function offsetDraftLine(entity:DraftEntity,distance:number,side:DraftPoint,createId:()=>string):DraftEntity{
  if(!Number.isFinite(distance)||distance<=0)throw new Error('Offset distance must be greater than zero.');
  assertVector(side);
  if(entity.type==='circle'){
    const center=entity.points[0],radius=entity.radius??0;
    if(!center||!Number.isFinite(radius)||radius<=1e-12)throw new Error('Cannot offset a circle with an invalid radius.');
    const outward=Math.hypot(side.x-center.x,side.y-center.y)>=radius;
    const nextRadius=radius+(outward?distance:-distance);
    if(nextRadius<=1e-12)throw new Error('Offset distance would collapse the circle.');
    return {...clone(entity),id:createId(),radius:nextRadius};
  }
  if(entity.type==='rect')return offsetClosedPolylineExact(rectangleAsClosedPolyline(entity),distance,side,createId);
  if(entity.type==='polyline'){
   if(entity.points.length<2)throw new Error('Cannot offset a polyline with fewer than two vertices.');
   return entity.closed?offsetClosedPolylineExact(entity,distance,side,createId):offsetOpenPolylineExact(entity,distance,side,createId);
  }
  const ends=lineEndpoints(entity);if(!ends)throw new Error('OFFSET supports lines, circles, rectangles and open or closed polylines.');
  const [a,b]=ends,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<=1e-12)throw new Error('Cannot offset a zero-length line.');
  const nx=-dy/len,ny=dx/len,mid=point((a.x+b.x)/2,(a.y+b.y)/2),sign=(side.x-mid.x)*nx+(side.y-mid.y)*ny>=0?1:-1;
  return {id:createId(),type:'line',points:[point(a.x+nx*distance*sign,a.y+ny*distance*sign),point(b.x+nx*distance*sign,b.y+ny*distance*sign)],layer:entity.layer};
}
function intersectionPoint(a:DraftPoint,b:DraftPoint,c:DraftPoint,d:DraftPoint,segmentsOnly=true):DraftPoint|null{
  const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y,den=rx*sy-ry*sx;if(Math.abs(den)<1e-12)return null;
  const qx=c.x-a.x,qy=c.y-a.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;
  if(segmentsOnly&&(t<0||t>1||u<0||u>1))return null;return point(a.x+t*rx,a.y+t*ry);
}
type OffsetCurveSegment={start:DraftPoint;end:DraftPoint;bulge:number;center?:DraftPoint;radius?:number;direction?:number};
function infiniteLineCircleIntersections(a:DraftPoint,b:DraftPoint,center:DraftPoint,radius:number):DraftPoint[]{
 const dx=b.x-a.x,dy=b.y-a.y,fx=a.x-center.x,fy=a.y-center.y,A=dx*dx+dy*dy;
 if(A<=1e-24)return [];
 const B=2*(fx*dx+fy*dy),C=fx*fx+fy*fy-radius*radius,disc=B*B-4*A*C;
 if(disc<-1e-9)return [];
 const root=Math.sqrt(Math.max(0,disc)),t1=(-B-root)/(2*A),t2=(-B+root)/(2*A);
 return [t1,t2].filter((t,index)=>index===0||Math.abs(t-t1)>1e-9).map(t=>point(a.x+t*dx,a.y+t*dy));
}
function circleCircleIntersections(a:DraftPoint,ra:number,b:DraftPoint,rb:number):DraftPoint[]{
 const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
 if(d<=1e-12||d>ra+rb+1e-9||d<Math.abs(ra-rb)-1e-9)return [];
 const along=(ra*ra-rb*rb+d*d)/(2*d),height=Math.sqrt(Math.max(0,ra*ra-along*along)),ux=dx/d,uy=dy/d,base=point(a.x+along*ux,a.y+along*uy);
 const p1=point(base.x-height*uy,base.y+height*ux),p2=point(base.x+height*uy,base.y-height*ux);
 return Math.hypot(p1.x-p2.x,p1.y-p2.y)<=1e-9?[p1]:[p1,p2];
}
function offsetCurveIntersection(a:OffsetCurveSegment,b:OffsetCurveSegment):DraftPoint|null{
 let candidates:DraftPoint[]=[];
 if(!a.center&&!b.center){const hit=intersectionPoint(a.start,a.end,b.start,b.end,false);if(hit)candidates=[hit];}
 else if(a.center&&!b.center)candidates=infiniteLineCircleIntersections(b.start,b.end,a.center,a.radius??0);
 else if(!a.center&&b.center)candidates=infiniteLineCircleIntersections(a.start,a.end,b.center,b.radius??0);
 else if(a.center&&b.center)candidates=circleCircleIntersections(a.center,a.radius??0,b.center,b.radius??0);
 if(!candidates.length)return null;
 const mid=point((a.end.x+b.start.x)/2,(a.end.y+b.start.y)/2);
 return candidates.sort((p,q)=>Math.hypot(p.x-mid.x,p.y-mid.y)-Math.hypot(q.x-mid.x,q.y-mid.y))[0];
}
function offsetClosedPolylineExact(entity:DraftEntity,distance:number,side:DraftPoint,createId:()=>string):DraftEntity{
 const count=entity.points.length;
 if(count<3)throw new Error('A closed polyline offset requires at least three vertices.');
 const first=entity.points[0],second=entity.points[1],firstBulge=entity.bulges?.[0]??0;
 let probe:DraftPoint,tangent:DraftPoint;
 if(Math.abs(firstBulge)>1e-12){
  const arc=bulgeCircle(first,second,firstBulge),angle=arc.startAngle+arc.sweep/2;
  probe=point(arc.center.x+arc.radius*Math.cos(angle),arc.center.y+arc.radius*Math.sin(angle));tangent=curveTangentAt(entity,0,0.5);
 }else{
  probe=point((first.x+second.x)/2,(first.y+second.y)/2);
  const length=Math.hypot(second.x-first.x,second.y-first.y)||1;tangent=point((second.x-first.x)/length,(second.y-first.y)/length);
 }
 const normal=point(-tangent.y,tangent.x),sideSign=(side.x-probe.x)*normal.x+(side.y-probe.y)*normal.y>=0?1:-1;
 const segments:OffsetCurveSegment[]=[];
 for(let index=0;index<count;index++){
  const a=entity.points[index],b=entity.points[(index+1)%count],bulge=entity.bulges?.[index]??0;
  if(Math.abs(bulge)<=1e-12){
   const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);if(length<=1e-12)throw new Error('OFFSET cannot process a zero-length polyline segment.');
   const nx=-dy/length*distance*sideSign,ny=dx/length*distance*sideSign;
   segments.push({start:point(a.x+nx,a.y+ny),end:point(b.x+nx,b.y+ny),bulge:0});
  }else{
   const arc=bulgeCircle(a,b,bulge),radius=arc.radius-Math.sign(bulge)*sideSign*distance;
   if(radius<=1e-12)throw new Error('OFFSET distance would collapse a circular polyline segment.');
   const endAngle=arc.startAngle+arc.sweep;
   segments.push({start:point(arc.center.x+radius*Math.cos(arc.startAngle),arc.center.y+radius*Math.sin(arc.startAngle)),end:point(arc.center.x+radius*Math.cos(endAngle),arc.center.y+radius*Math.sin(endAngle)),bulge,center:arc.center,radius,direction:Math.sign(bulge)});
  }
 }
 const points:DraftPoint[]=[segments[0].start],bulges:number[]=[];
 for(let index=0;index<count;index++){
  const segment=segments[index],next=segments[(index+1)%count],hit=Math.hypot(segment.end.x-next.start.x,segment.end.y-next.start.y)<=1e-6?point((segment.end.x+next.start.x)/2,(segment.end.y+next.start.y)/2):offsetCurveIntersection(segment,next);
  if(hit){segment.end=hit;next.start=hit;}
  if(segment.center&&segment.direction){
   const startAngle=Math.atan2(segment.start.y-segment.center.y,segment.start.x-segment.center.x),endAngle=Math.atan2(segment.end.y-segment.center.y,segment.end.x-segment.center.x);
   const sweep=directedAngleDelta(startAngle,endAngle,segment.direction);
   bulges.push(Math.tan(segment.direction*sweep/4));
  }else bulges.push(0);
  if(index<count-1){points.push(segment.end);if(!hit){points.push(next.start);bulges.push(0);}}
  else if(!hit){points.push(segment.end);bulges.push(0);}
 }
 points[0]=segments[0].start;
 if(points.length!==bulges.length)throw new Error('OFFSET could not construct a closed curve with consistent segment data.');
 return {id:createId(),type:'polyline',points,bulges,closed:true,layer:entity.layer};
}
function offsetOpenPolylineExact(entity:DraftEntity,distance:number,side:DraftPoint,createId:()=>string):DraftEntity{
 const count=entity.points.length-1;
 if(count<1)throw new Error('Cannot offset a polyline with fewer than two vertices.');
 const first=entity.points[0],second=entity.points[1],firstBulge=entity.bulges?.[0]??0;
 let probe:DraftPoint,tangent:DraftPoint;
 if(Math.abs(firstBulge)>1e-12){
  const arc=bulgeCircle(first,second,firstBulge),angle=arc.startAngle+arc.sweep/2;
  probe=point(arc.center.x+arc.radius*Math.cos(angle),arc.center.y+arc.radius*Math.sin(angle));tangent=curveTangentAt(entity,0,0.5);
 }else{
  probe=point((first.x+second.x)/2,(first.y+second.y)/2);
  const length=Math.hypot(second.x-first.x,second.y-first.y)||1;tangent=point((second.x-first.x)/length,(second.y-first.y)/length);
 }
 const normal=point(-tangent.y,tangent.x),sideSign=(side.x-probe.x)*normal.x+(side.y-probe.y)*normal.y>=0?1:-1;
 const segments:OffsetCurveSegment[]=[];
 for(let index=0;index<count;index++){
  const a=entity.points[index],b=entity.points[index+1],bulge=entity.bulges?.[index]??0;
  if(Math.abs(bulge)<=1e-12){
   const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);if(length<=1e-12)throw new Error('OFFSET cannot process a zero-length polyline segment.');
   const nx=-dy/length*distance*sideSign,ny=dx/length*distance*sideSign;
   segments.push({start:point(a.x+nx,a.y+ny),end:point(b.x+nx,b.y+ny),bulge:0});
  }else{
   const arc=bulgeCircle(a,b,bulge),radius=arc.radius-Math.sign(bulge)*sideSign*distance;
   if(radius<=1e-12)throw new Error('OFFSET distance would collapse a circular polyline segment.');
   const endAngle=arc.startAngle+arc.sweep;
   segments.push({start:point(arc.center.x+radius*Math.cos(arc.startAngle),arc.center.y+radius*Math.sin(arc.startAngle)),end:point(arc.center.x+radius*Math.cos(endAngle),arc.center.y+radius*Math.sin(endAngle)),bulge,center:arc.center,radius,direction:Math.sign(bulge)});
  }
 }
 const joins:(DraftPoint|null)[]=[null];
 for(let index=1;index<count;index++){
  const previous=segments[index-1],next=segments[index];
  const hit=Math.hypot(previous.end.x-next.start.x,previous.end.y-next.start.y)<=1e-9
   ?point((previous.end.x+next.start.x)/2,(previous.end.y+next.start.y)/2)
   :offsetCurveIntersection(previous,next);
  joins[index]=hit;
  if(hit){previous.end=hit;next.start=hit;}
 }
 const points:DraftPoint[]=[segments[0].start],bulges:number[]=[];
 for(let index=0;index<count;index++){
  const segment=segments[index];
  if(segment.center&&segment.direction){
   const startAngle=Math.atan2(segment.start.y-segment.center.y,segment.start.x-segment.center.x),endAngle=Math.atan2(segment.end.y-segment.center.y,segment.end.x-segment.center.x);
   const sweep=directedAngleDelta(startAngle,endAngle,segment.direction);
   bulges.push(Math.tan(segment.direction*sweep/4));
  }else bulges.push(0);
  points.push(segment.end);
  if(index<count-1&&!joins[index+1]){
   points.push(segments[index+1].start);
   bulges.push(0);
  }
 }
 return {id:createId(),type:'polyline',points,bulges,layer:entity.layer};
}
export function trimDraftLine(target:DraftEntity,boundary:DraftEntity,pick:DraftPoint):DraftEntity|null{
 if(target.type==='circle')target=circleAsClosedPolyline(target);
 if(target.type==='rect')target=rectangleAsClosedPolyline(target);
 if(boundary.type==='circle')boundary=circleAsClosedPolyline(boundary);
 if(boundary.type==='rect')boundary=rectangleAsClosedPolyline(boundary);
 if((target.type!=='line'&&target.type!=='polyline')||(boundary.type!=='line'&&boundary.type!=='polyline'))throw new Error('TRIM supports lines, polylines, circles and rectangles as targets or cutting boundaries.');
 assertVector(pick);
 const targetSegments=polylineSegments(target),boundarySegments=polylineSegments(boundary);
 const candidates:{segment:DraftSegment;hit:DraftPoint;distance:number;localT:number}[]=[];
 for(const segment of targetSegments)for(const cutter of boundarySegments){
  const hit=intersectionPoint(segment.a,segment.b,cutter.a,cutter.b);if(!hit)continue;
  const localT=pointSegmentParameter(hit,segment.a,segment.b),distance=Math.hypot(pick.x-(segment.a.x+(segment.b.x-segment.a.x)*localT),pick.y-(segment.a.y+(segment.b.y-segment.a.y)*localT));
  candidates.push({segment,hit,distance,localT});
 }
 if(!candidates.length)return clone(target);
 const chosen=[...candidates].sort((a,b)=>a.distance-b.distance)[0],index=chosen.segment.index;
 if(target.type==='line'){
  const [a,b]=target.points,removeStart=Math.hypot(pick.x-a.x,pick.y-a.y)<Math.hypot(pick.x-b.x,pick.y-b.y),keep=removeStart?b:a;
  if(Math.hypot(keep.x-chosen.hit.x,keep.y-chosen.hit.y)<=1e-12)return null;
  return {...clone(target),points:removeStart?[chosen.hit,keep]:[keep,chosen.hit]};
 }
 const closed=Boolean(target.closed),a=target.points[index],b=target.points[(index+1)%target.points.length],bulge=target.bulges?.[index]??0;
 const approximateT=chosen.segment.t0+(chosen.segment.t1-chosen.segment.t0)*chosen.localT;
 const t=chosen.segment.t1-chosen.segment.t0>1e-12?approximateT:chosen.localT;
 const removeStart=Math.hypot(pick.x-a.x,pick.y-a.y)<Math.hypot(pick.x-b.x,pick.y-b.y);
 const [firstBulge,secondBulge]=splitBulge(bulge,t);
 if(closed){
  const count=target.points.length,points:DraftPoint[]=[],bulges:number[]=[];
  if(removeStart){
   points.push(chosen.hit);
   for(let step=1;step<=count;step++)points.push(target.points[(index+step)%count]);
   bulges.push(secondBulge);
   for(let step=1;step<count;step++)bulges.push(target.bulges?.[(index+step)%count]??0);
  }else{
   for(let step=1;step<=count;step++)points.push(target.points[(index+step)%count]);
   points.push(chosen.hit);
   for(let step=1;step<count;step++)bulges.push(target.bulges?.[(index+step)%count]??0);
   bulges.push(firstBulge);
  }
  return {...clone(target),points,bulges,closed:false};
 }
 const points=[...target.points],bulges=[...(target.bulges??Array(target.points.length-1).fill(0))];
 if(removeStart){points[index]=chosen.hit;bulges[index]=secondBulge;}
 else {points[index+1]=chosen.hit;bulges[index]=firstBulge;}
 return {...clone(target),points,bulges};
}
export function extendDraftLine(target:DraftEntity,boundary:DraftEntity,pick:DraftPoint):DraftEntity{
  const t=lineEndpoints(target),b=lineEndpoints(boundary);if(!t||!b)throw new Error('Extend requires straight line entities.');
  assertVector(pick);
  const [a,end]=t,[c,d]=b,rx=end.x-a.x,ry=end.y-a.y,sx=d.x-c.x,sy=d.y-c.y,den=rx*sy-ry*sx;
  if(Math.abs(den)<1e-12)return clone(target);
  const qx=c.x-a.x,qy=c.y-a.y,param=(qx*sy-qy*sx)/den;
  if(param>=0&&param<=1)return clone(target);
  const hit=point(a.x+param*rx,a.y+param*ry);
  // Extend only the endpoint on the side the user picked. A click near the
  // opposite end must not silently extend a different endpoint.
  const pickedStart=Math.hypot(pick.x-a.x,pick.y-a.y)<=Math.hypot(pick.x-end.x,pick.y-end.y);
  if(pickedStart)return param<0?{...clone(target),points:[hit,end]}:clone(target);
  return param>1?{...clone(target),points:[a,hit]}:clone(target);
}

// EXTEND's target-selection workflow identifies the entity, not a precise
// endpoint pick. Choose the endpoint nearest the infinite-line intersection
// so reversed line direction cannot cause the wrong end to be extended.
export function extendDraftLineToBoundary(target:DraftEntity,boundary:DraftEntity):DraftEntity{
 if(boundary.type==='circle')boundary=circleAsClosedPolyline(boundary);
 if(boundary.type==='rect')boundary=rectangleAsClosedPolyline(boundary);
 if((target.type!=='line'&&target.type!=='polyline')||(boundary.type!=='line'&&boundary.type!=='polyline'))throw new Error('EXTEND supports open line/polyline targets and line/polyline/circle/rectangle boundaries.');
 const targetSegments=polylineSegments(target),boundarySegments=polylineSegments(boundary);
 if(target.type==='polyline'&&target.closed)throw new Error('EXTEND requires an open line or polyline target.');
 let best:{index:number;atStart:boolean;hit:DraftPoint;distance:number}|null=null;
 for(const atStart of [true,false]){
  const index=atStart?0:target.points.length-2,bulge=target.type==='polyline'?(target.bulges?.[index]??0):0;
  const a=target.points[index],b=target.points[index+1],endpoint=atStart?a:b,neighbor=atStart?b:a;
  if(Math.abs(bulge)>1e-12){
   const arc=bulgeCircle(a,b,bulge),direction=Math.sign(arc.sweep),endpointAngle=atStart?arc.startAngle:arc.startAngle+arc.sweep;
   for(const cutter of boundarySegments)for(const hit of circleSegmentIntersections(arc.center,arc.radius,cutter.a,cutter.b)){
    const angle=Math.atan2(hit.y-arc.center.y,hit.x-arc.center.x),extra=directedAngleDelta(endpointAngle,angle,atStart?-direction:direction);
    if(extra<=1e-7||extra>=Math.PI*2-1e-7)continue;
    const distance=arc.radius*extra;
    if(!best||distance<best.distance)best={index,atStart,hit,distance};
   }
  }else{
   const dx=endpoint.x-neighbor.x,dy=endpoint.y-neighbor.y;
   for(const cutter of boundarySegments){
    const hit=intersectionPoint(neighbor,point(endpoint.x+dx*100000,endpoint.y+dy*100000),cutter.a,cutter.b,false);
    if(!hit)continue;
    const projection=(hit.x-endpoint.x)*dx+(hit.y-endpoint.y)*dy;
    if(projection<=1e-9)continue;
    const distance=Math.hypot(hit.x-endpoint.x,hit.y-endpoint.y);
    if(!best||distance<best.distance)best={index,atStart,hit,distance};
   }
  }
 }
 if(!best)return clone(target);
 if(target.type==='line')return {...clone(target),points:best.atStart?[best.hit,target.points[1]]:[target.points[0],best.hit]};
 const points=[...target.points],bulges=[...(target.bulges??Array(target.points.length-1).fill(0))],index=best.index,oldBulge=bulges[index]??0;
 if(Math.abs(oldBulge)>1e-12){
  const arc=bulgeCircle(target.points[index],target.points[index+1],oldBulge),direction=Math.sign(arc.sweep),angle=Math.atan2(best.hit.y-arc.center.y,best.hit.x-arc.center.x),endpointAngle=best.atStart?arc.startAngle:arc.startAngle+arc.sweep;
  const extra=directedAngleDelta(endpointAngle,angle,best.atStart?-direction:direction),newSweep=arc.sweep+direction*extra;
  if(Math.abs(newSweep)>=Math.PI*2-1e-7)throw new Error('EXTEND would create a full-circle polyline segment.');
  if(best.atStart)points[0]=best.hit;else points[points.length-1]=best.hit;
  bulges[index]=Math.tan(newSweep/4);
 }else if(best.atStart)points[0]=best.hit;else points[points.length-1]=best.hit;
 return {...clone(target),points,bulges};
}
export function polarArrayDraftEntities(
  entities:readonly DraftEntity[],ids:readonly string[],center:DraftPoint,count:number,totalAngleDegrees:number,createId:()=>string,
):DraftEntity[]{
  assertVector(center);
  if(!Number.isInteger(count)||count<2||count>10000)throw new Error('Polar array item count must be an integer from 2 to 10000.');
  if(!Number.isFinite(totalAngleDegrees)||Math.abs(totalAngleDegrees)<=1e-12)throw new Error('Polar array angle must be finite and non-zero.');
  const selected=new Set(ids),source=entities.filter(e=>selected.has(e.id));
  if(!source.length)throw new Error('Select at least one source entity for the polar array.');
  const output=entities.map(clone);
  const divisor=Math.abs(totalAngleDegrees)>=360-1e-9?count:count-1;
  for(let index=1;index<count;index++){
    const angle=(totalAngleDegrees*Math.PI/180)*index/divisor,cos=Math.cos(angle),sin=Math.sin(angle);
    for(const entity of source){
      const transformed=mapPoints(entity,p=>{
        const x=p.x-center.x,y=p.y-center.y;
        return point(center.x+x*cos-y*sin,center.y+x*sin+y*cos);
      });
      output.push({...transformed,id:createId()});
    }
  }
  return output;
}

function pointAlongPath(path:DraftEntity,distance:number):{point:DraftPoint;tangent:DraftPoint}|null{
  if(path.type!=='line'&&path.type!=='polyline')throw new Error('Path array requires a line or polyline path.');
  const segmentCount=path.type==='line'?1:(path.closed?path.points.length:path.points.length-1);
  let remaining=distance;
  for(let index=0;index<segmentCount;index++){
    const a=path.points[index],b=path.points[(index+1)%path.points.length],dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy);
    if(chord<=1e-12)continue;
    const bulge=path.type==='polyline'?(path.bulges?.[index]??0):0;
    const sweep=4*Math.atan(bulge);
    const radius=Math.abs(bulge)>1e-12?chord*(1+bulge*bulge)/(4*Math.abs(bulge)):0;
    const segmentLength=radius?radius*Math.abs(sweep):chord;
    if(remaining<=segmentLength||index===segmentCount-1){
      const t=Math.min(1,remaining/segmentLength);
      if(radius){
        const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        const center={x:mid.x-dy/chord*offset,y:mid.y+dx/chord*offset};
        const startAngle=Math.atan2(a.y-center.y,a.x-center.x),angle=startAngle+sweep*t;
        const tangentAngle=angle+(sweep>=0?Math.PI/2:-Math.PI/2);
        return {point:point(center.x+radius*Math.cos(angle),center.y+radius*Math.sin(angle)),tangent:point(Math.cos(tangentAngle),Math.sin(tangentAngle))};
      }
      return {point:point(a.x+dx*t,a.y+dy*t),tangent:point(dx/chord,dy/chord)};
    }
    remaining-=segmentLength;
  }
  return null;
}
export function pathArrayDraftEntities(
  entities:readonly DraftEntity[],ids:readonly string[],pathId:string,count:number,alignToPath:boolean,createId:()=>string,
):DraftEntity[]{
  if(!Number.isInteger(count)||count<2||count>10000)throw new Error('Path array item count must be an integer from 2 to 10000.');
  const path=entities.find(e=>e.id===pathId);
  if(!path)throw new Error('Path array could not find path entity '+pathId+'.');
  const selected=new Set(ids),source=entities.filter(e=>selected.has(e.id)&&e.id!==pathId);
  if(!source.length)throw new Error('Select source entities separately from the path.');
  const segmentCount=path.type==='line'?1:(path.type==='polyline'?(path.closed?path.points.length:path.points.length-1):0);
  if(!segmentCount)throw new Error('Path array requires a line or polyline path.');
  let totalLength=0;
  for(let i=0;i<segmentCount;i++){
    const a=path.points[i],b=path.points[(i+1)%path.points.length],chord=Math.hypot(b.x-a.x,b.y-a.y),bulge=path.type==='polyline'?(path.bulges?.[i]??0):0;
    totalLength+=Math.abs(bulge)>1e-12?(chord*(1+bulge*bulge)/(4*Math.abs(bulge)))*Math.abs(4*Math.atan(bulge)):chord;
  }
  if(totalLength<=1e-12)throw new Error('Path array path has zero length.');
  const start=path.points[0],output=entities.map(clone);
  for(let index=1;index<count;index++){
    const sample=pointAlongPath(path,totalLength*index/(count-1));
    if(!sample)throw new Error('Could not sample the path array location.');
    const rotation=alignToPath?Math.atan2(sample.tangent.y,sample.tangent.x):0;
    for(const entity of source){
      const transformed=mapPoints(entity,p=>{
        const x=p.x-start.x,y=p.y-start.y,rx=x*Math.cos(rotation)-y*Math.sin(rotation),ry=x*Math.sin(rotation)+y*Math.cos(rotation);
        return point(sample.point.x+rx,sample.point.y+ry);
      });
      output.push({...transformed,id:createId()});
    }
  }
  return output;
}

export type DraftWindow=Readonly<{minX:number;minY:number;maxX:number;maxY:number}>;
export function stretchDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],window:DraftWindow,dx:number,dy:number):DraftEntity[]{
  assertVector({x:dx,y:dy});
  if(![window.minX,window.minY,window.maxX,window.maxY].every(Number.isFinite)||window.minX>window.maxX||window.minY>window.maxY)throw new Error('Stretch window bounds must be finite and ordered.');
  const selected=new Set(ids);
  return entities.map(entity=>selected.has(entity.id)?mapPoints(entity,p=>p.x>=window.minX&&p.x<=window.maxX&&p.y>=window.minY&&p.y<=window.maxY?point(p.x+dx,p.y+dy):point(p.x,p.y)):clone(entity));
}

export function joinDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],createId:()=>string,tolerance=1e-6):DraftEntity[]{
  const selected=new Set(ids),source=entities.filter(entity=>selected.has(entity.id));
  if(source.length<2||source.some(entity=>entity.type!=='line'&&entity.type!=='polyline'))throw new Error('JOIN requires at least two selected lines or polylines.');
  if(new Set(source.map(entity=>entity.layer)).size!==1)throw new Error('JOIN entities must belong to the same layer.');
  if(source.some(entity=>entity.type==='polyline'&&entity.closed))throw new Error('JOIN accepts open polylines only.');
  const near=(a:DraftPoint,b:DraftPoint)=>Math.hypot(a.x-b.x,a.y-b.y)<=tolerance;
  const segmentBulges=(entity:DraftEntity)=>entity.type==='line'?[0]:(entity.bulges?[...entity.bulges]:Array(Math.max(0,entity.points.length-1)).fill(0));
  const reverse=(entity:DraftEntity):DraftEntity=>({...clone(entity),points:[...entity.points].reverse(),bulges:segmentBulges(entity).reverse().map(value=>-value)});
  let points=[...source[0].points],bulges=segmentBulges(source[0]);
  const remaining=source.slice(1);
  while(remaining.length){
    const end=points[points.length-1],start=points[0];
    let found=-1,prepend=false,rev=false;
    for(let i=0;i<remaining.length;i++){
      const item=remaining[i],a=item.points[0],b=item.points[item.points.length-1];
      if(near(end,a)){found=i;break;}
      if(near(end,b)){found=i;rev=true;break;}
      if(near(start,b)){found=i;prepend=true;break;}
      if(near(start,a)){found=i;prepend=true;rev=true;break;}
    }
    if(found<0)throw new Error('JOIN could not connect all selected entities into one continuous chain.');
    const item=rev?reverse(remaining[found]):remaining[found],itemBulges=segmentBulges(item);
    if(prepend){points=[...item.points.slice(0,-1),...points];bulges=[...itemBulges,...bulges];}
    else {points=[...points,...item.points.slice(1)];bulges=[...bulges,...itemBulges];}
    remaining.splice(found,1);
  }
  const closed=points.length>2&&near(points[0],points[points.length-1]);
  if(closed)points.pop();
  const output:DraftEntity={id:createId(),type:'polyline',points,bulges,layer:source[0].layer,closed};
  return [...entities.filter(entity=>!selected.has(entity.id)),output];
}
export function explodeDraftEntities(entities:readonly DraftEntity[],ids:readonly string[],createId:()=>string):DraftEntity[]{
  const selected=new Set(ids),output:DraftEntity[]=[];
  for(const entity of entities){
    if(!selected.has(entity.id)){output.push(clone(entity));continue;}
    if(entity.type==='line'){output.push(clone(entity));continue;}
    if(entity.type==='circle'){
      const center=entity.points[0],radius=entity.radius??0,points=Array.from({length:4},(_,i)=>point(center.x+radius*Math.cos(i*Math.PI/2),center.y+radius*Math.sin(i*Math.PI/2)));
      output.push({...entity,id:createId(),type:'polyline',points,closed:true,bulges:Array(4).fill(Math.tan(Math.PI/8)),radius:undefined});
      continue;
    }
    const vertices=entity.type==='rect'?[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}]:entity.points;
    const count=entity.type==='rect'?4:(entity.closed?vertices.length:vertices.length-1);
    for(let index=0;index<count;index++){
      const a=vertices[index],b=vertices[(index+1)%vertices.length],bulge=entity.type==='polyline'?(entity.bulges?.[index]??0):0;
      output.push(Math.abs(bulge)>1e-12
        ?{id:createId(),type:'polyline',points:[a,b],bulges:[bulge],layer:entity.layer}
        :{id:createId(),type:'line',points:[a,b],layer:entity.layer});
    }
  }
  return output;
}

export function eraseDraftEntities(entities:readonly DraftEntity[],ids:readonly string[]):DraftEntity[]{
  const selected=new Set(ids);return entities.filter(e=>!selected.has(e.id)).map(clone);
}


/** Extend the terminal end of a straight line by a signed model-space distance. */
export function lengthenDraftLine(entity:DraftEntity,distance:number):DraftEntity{
 if((entity.type!=='line'&&entity.type!=='polyline')||(entity.type==='polyline'&&entity.closed))throw new Error('LENGTHEN requires an open line or polyline.');
 if(!Number.isFinite(distance)||Math.abs(distance)<=1e-12)throw new Error('LENGTHEN distance must be finite and non-zero.');
 const points=[...entity.points],bulges=entity.type==='polyline'?[...(entity.bulges??Array(points.length-1).fill(0))]:undefined,index=points.length-2,start=points[index],end=points[index+1],bulge=bulges?.[index]??0;
 if(Math.abs(bulge)>1e-12){
  const chord=Math.hypot(end.x-start.x,end.y-start.y),offset=chord*(1-bulge*bulge)/(4*bulge),mid=point((start.x+end.x)/2,(start.y+end.y)/2),center=point(mid.x-(end.y-start.y)/chord*offset,mid.y+(end.x-start.x)/chord*offset),radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge)),sweep=4*Math.atan(bulge),angle=Math.atan2(end.y-center.y,end.x-center.x),delta=distance/radius*Math.sign(sweep),nextSweep=sweep+delta;
  if(Math.abs(nextSweep)>=Math.PI*2-1e-8||Math.abs(nextSweep)<=1e-8)throw new Error('LENGTHEN would collapse or create a full-circle segment.');
  points[index+1]=point(center.x+radius*Math.cos(angle+delta),center.y+radius*Math.sin(angle+delta));bulges![index]=Math.tan(nextSweep/4);
  return {...clone(entity),points,bulges};
 }
 const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy),nextLength=length+distance;
 if(length<=1e-12)throw new Error('Cannot lengthen a zero-length segment.');
 if(nextLength<=1e-12)throw new Error('LENGTHEN would collapse or reverse the segment.');
 points[index+1]=point(start.x+dx/length*nextLength,start.y+dy/length*nextLength);
 return {...clone(entity),points,...(bulges?{bulges}:{})};
}

/** Break a straight line between two picked points, retaining both outside pieces. */
export function breakDraftLine(entities:readonly DraftEntity[],id:string,first:DraftPoint,second:DraftPoint,createId:()=>string,tolerance=1e-6):DraftEntity[]{
 const original=entities.find(entity=>entity.id===id);
 if(original?.type==='circle'||original?.type==='rect')entities=entities.map(entity=>entity.id===id?(entity.type==='circle'?circleAsClosedPolyline(entity):rectangleAsClosedPolyline(entity)):clone(entity));
 assertVector(first);assertVector(second);
 const source=entities.find(entity=>entity.id===id);
 if(!source||(source.type!=='line'&&source.type!=='polyline'))throw new Error('BREAK requires a line or polyline.');
 const project=(p:DraftPoint)=>{
  let best:{index:number;t:number;point:DraftPoint;distance:number}|null=null;
  const segmentCount=source.type==='line'?1:(source.closed?source.points.length:source.points.length-1);
  for(let index=0;index<segmentCount;index++){
   const hit=projectPointToCurveSegment(source,index,p);
   if(!best||hit.distance<best.distance)best={index,t:hit.t,point:hit.point,distance:hit.distance};
  }
  const invalidEndpoint=source.closed?(best?.t??0)<=1e-9||(best?.t??0)>=1-1e-9:(best?.t??0)<=1e-9&&best?.index===0||(best?.t??0)>=1-1e-9&&best?.index===source.points.length-2;
  if(!best||best.distance>tolerance||invalidEndpoint)throw new Error('BREAK points must lie on the interior of the selected line or polyline.');
  return best;
 };
 const p1=project(first),p2=project(second);
 if(p1.index===p2.index&&Math.abs(p1.t-p2.t)<=1e-9)throw new Error('BREAK points must be different.');
 if(source.closed){
  const points:DraftPoint[]=[p2.point],bulges:number[]=[];
  let index=p2.index,t=p2.t,finished=false;
  const count=source.points.length;
  for(let guard=0;guard<=count;guard++){
   if(index===p1.index&&(guard>0||p1.t>=t)){
    const originalBulge=source.bulges?.[index]??0,part=Math.tan(Math.atan(originalBulge)*(p1.t-t));
    points.push(p1.point);bulges.push(part);finished=true;break;
   }
   const originalBulge=source.bulges?.[index]??0,remaining=Math.tan(Math.atan(originalBulge)*(1-t));
   points.push(source.points[(index+1)%count]);bulges.push(remaining);
   index=(index+1)%count;t=0;
  }
  if(!finished||points.length<2)throw new Error('BREAK could not create the remaining closed-curve path.');
  const piece:DraftEntity={...clone(source),id:source.id,type:'polyline',points,bulges,closed:false};
  return entities.flatMap(entity=>entity.id===id?[piece]:[clone(entity)]);
 }
 const pathPosition=(p:{index:number;t:number})=>p.index+p.t;
 if(Math.abs(pathPosition(p1)-pathPosition(p2))<=1e-9)throw new Error('BREAK points must be different.');
 const [left,right]=pathPosition(p1)<pathPosition(p2)?[p1,p2]:[p2,p1];
 const points=source.points,bulges=source.type==='polyline'?(source.bulges??Array(points.length-1).fill(0)):[0];
 const makePiece=(from:{index:number;t:number;point:DraftPoint},to:{index:number;t:number;point:DraftPoint},pieceId:string):DraftEntity|null=>{
  const out=[from.point],outBulges:number[]=[];
  if(from.index===to.index){const split=splitBulge(bulges[from.index]??0,to.t-from.t);out.push(to.point);outBulges.push(split[0]);}
  else{
   const firstSplit=splitBulge(bulges[from.index]??0,from.t);outBulges.push(firstSplit[1]);out.push(...points.slice(from.index+1,to.index+1));
   for(let i=from.index+1;i<to.index;i++)outBulges.push(bulges[i]??0);
   const lastSplit=splitBulge(bulges[to.index]??0,to.t);outBulges.push(lastSplit[0]);out.push(to.point);
  }
  if(out.length<2)return null;
  return {...clone(source),id:pieceId,points:out,...(source.type==='polyline'?{bulges:outBulges}:{})};
 };
 const pieces:DraftEntity[]=[];
 const firstPiece=makePiece({index:0,t:0,point:points[0]},left,source.id);
 const secondPiece=makePiece(right,{index:points.length-2,t:1,point:points[points.length-1]},createId());
 if(firstPiece)pieces.push(firstPiece);if(secondPiece)pieces.push(secondPiece);
 if(!pieces.length)throw new Error('BREAK would remove the entire entity.');
 return entities.flatMap(entity=>entity.id===id?pieces:[clone(entity)]);
}

/** Align selected geometry from a two-point source vector to a two-point target vector. */
export function alignDraftEntities(
  entities:readonly DraftEntity[],ids:readonly string[],sourceA:DraftPoint,sourceB:DraftPoint,targetA:DraftPoint,targetB:DraftPoint,scaleToFit=true,
):DraftEntity[]{
  [sourceA,sourceB,targetA,targetB].forEach(assertVector);
  const sx=sourceB.x-sourceA.x,sy=sourceB.y-sourceA.y,tx=targetB.x-targetA.x,ty=targetB.y-targetA.y;
  const sourceLength=Math.hypot(sx,sy),targetLength=Math.hypot(tx,ty);
  if(sourceLength<=1e-12||targetLength<=1e-12)throw new Error('ALIGN source and target point pairs must be distinct.');
  const angle=Math.atan2(ty,tx)-Math.atan2(sy,sx),cos=Math.cos(angle),sin=Math.sin(angle);
  const factor=scaleToFit?targetLength/sourceLength:1,selected=new Set(ids);
  if(!entities.some(entity=>selected.has(entity.id)))throw new Error('ALIGN requires selected source geometry.');
  return entities.map(entity=>{
    if(!selected.has(entity.id))return clone(entity);
    const transformed=mapPoints(entity,p=>{
      const x=(p.x-sourceA.x)*factor,y=(p.y-sourceA.y)*factor;
      return point(targetA.x+x*cos-y*sin,targetA.y+x*sin+y*cos);
    });
    return entity.type==='circle'?{...transformed,radius:(entity.radius??0)*factor}:transformed;
  });
}

function draftPathLength(path:DraftEntity):number{
 if(path.type!=='line'&&path.type!=='polyline')throw new Error('DIVIDE and MEASUREPATH require a line or polyline.');
 const count=path.type==='line'?1:(path.closed?path.points.length:path.points.length-1);
 let total=0;
 for(let i=0;i<count;i++){
  const a=path.points[i],b=path.points[(i+1)%path.points.length],chord=Math.hypot(b.x-a.x,b.y-a.y),bulge=path.type==='polyline'?(path.bulges?.[i]??0):0;
  total+=Math.abs(bulge)>1e-12?(chord*(1+bulge*bulge)/(4*Math.abs(bulge)))*Math.abs(4*Math.atan(bulge)):chord;
 }
 if(total<=1e-12)throw new Error('Selected path has zero length.');
 return total;
}
function createPathMarkers(path:DraftEntity,spacing:number,createId:()=>string):DraftEntity[]{
 if(!Number.isFinite(spacing)||spacing<=0)throw new Error('Marker spacing must be greater than zero.');
 const total=draftPathLength(path),markers:DraftEntity[]=[];
 for(let distance=spacing;distance<total-1e-9;distance+=spacing){
  const sample=pointAlongPath(path,distance);
  if(!sample)throw new Error('Could not sample selected path.');
  markers.push({id:createId(),type:'circle',points:[sample.point],radius:0.02,layer:path.layer});
  if(markers.length>10000)throw new Error('Marker count exceeds the 10000 entity safety limit.');
 }
 return markers;
}
/** DIVIDE creates N-1 editable point-marker circles at equal path intervals. */
export function divideDraftPath(path:DraftEntity,segments:number,createId:()=>string):DraftEntity[]{
 if(!Number.isInteger(segments)||segments<2||segments>10000)throw new Error('DIVIDE segment count must be an integer from 2 to 10000.');
 return createPathMarkers(path,draftPathLength(path)/segments,createId);
}
/** MEASUREPATH creates editable point-marker circles at a fixed path interval. */
export function measureDraftPath(path:DraftEntity,interval:number,createId:()=>string):DraftEntity[]{
 return createPathMarkers(path,interval,createId);
}

/** Match layer and entity-level presentation properties without changing target geometry. */
export function matchDraftProperties(entities:readonly DraftEntity[],sourceId:string,targetIds:readonly string[]):DraftEntity[]{
 const source=entities.find(entity=>entity.id===sourceId);
 if(!source)throw new Error('MATCHPROP source entity was not found.');
 const targets=new Set(targetIds.filter(id=>id!==sourceId));
 if(!targets.size)throw new Error('MATCHPROP requires at least one different target entity.');
 return entities.map(entity=>{
  if(!targets.has(entity.id))return clone(entity);
  const next={...clone(entity),layer:source.layer};
  if(source.annotation&&next.annotation)next.annotation={...next.annotation,height:source.annotation.height,rotation:source.annotation.rotation};
  if(source.hatch)next.hatch={...source.hatch};else delete (next as {hatch?:DraftEntity['hatch']}).hatch;
  return next;
 });
}

export function reverseDraftEntities(entities:readonly DraftEntity[],ids:readonly string[]):DraftEntity[]{
 const selected=new Set(ids);
 return entities.map(entity=>{
  if(!selected.has(entity.id))return clone(entity);
  if(entity.type!=='line'&&entity.type!=='polyline')throw new Error('REVERSE supports lines and polylines only.');
  const points=[...entity.points].reverse().map(point=>({...point}));
  const bulges=entity.type==='polyline'?(entity.bulges??Array(Math.max(0,entity.points.length-(entity.closed?0:1))).fill(0)).slice().reverse().map(value=>value===0?0:-value):undefined;
  return {...clone(entity),points,...(bulges?{bulges}:{})};
 });
}
