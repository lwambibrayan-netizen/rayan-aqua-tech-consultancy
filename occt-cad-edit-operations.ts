/** Pure, deterministic 2D edit operations for the OCCT drawing document. */
export type DraftPoint = Readonly<{x:number;y:number}>;
export type DraftEntity = Readonly<{
  id:string; type:'line'|'polyline'|'rect'|'circle'; points:readonly DraftPoint[];
  radius?:number; bulges?:readonly number[]; layer:string; closed?:boolean;
}>;
const clone=(e:DraftEntity):DraftEntity=>({...e,points:e.points.map(p=>({...p})),...(e.bulges?{bulges:[...e.bulges]}:{})});
const point=(x:number,y:number):DraftPoint=>({x,y});
const assertVector=(p:DraftPoint)=>{if(!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Edit coordinates must be finite.');};
const mapPoints=(e:DraftEntity,fn:(p:DraftPoint)=>DraftPoint):DraftEntity=>({...clone(e),points:e.points.map(fn)});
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
  return entities.map(e=>selected.has(e.id)?mapPoints(e,p=>{const x=p.x-axisA.x,y=p.y-axisA.y,dot=x*ux+y*uy;const px=axisA.x+2*dot*ux-x,py=axisA.y+2*dot*uy-y;return point(px,py);}):clone(e));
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
function lineEndpoints(e:DraftEntity):readonly [DraftPoint,DraftPoint]|null{
  if(e.type==='line'&&e.points.length===2)return [e.points[0],e.points[1]];
  return null;
}
export function offsetDraftLine(entity:DraftEntity,distance:number,side:DraftPoint,createId:()=>string):DraftEntity{
  const ends=lineEndpoints(entity);if(!ends)throw new Error('Offset currently requires a straight line entity.');
  if(!Number.isFinite(distance)||distance<=0)throw new Error('Offset distance must be greater than zero.');
  const [a,b]=ends,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<=1e-12)throw new Error('Cannot offset a zero-length line.');
  const nx=-dy/len,ny=dx/len,mid=point((a.x+b.x)/2,(a.y+b.y)/2),sign=(side.x-mid.x)*nx+(side.y-mid.y)*ny>=0?1:-1;
  return {id:createId(),type:'line',points:[point(a.x+nx*distance*sign,a.y+ny*distance*sign),point(b.x+nx*distance*sign,b.y+ny*distance*sign)],layer:entity.layer};
}
function intersectionPoint(a:DraftPoint,b:DraftPoint,c:DraftPoint,d:DraftPoint,segmentsOnly=true):DraftPoint|null{
  const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y,den=rx*sy-ry*sx;if(Math.abs(den)<1e-12)return null;
  const qx=c.x-a.x,qy=c.y-a.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;
  if(segmentsOnly&&(t<0||t>1||u<0||u>1))return null;return point(a.x+t*rx,a.y+t*ry);
}
export function trimDraftLine(target:DraftEntity,boundary:DraftEntity,pick:DraftPoint):DraftEntity|null{
  const t=lineEndpoints(target),b=lineEndpoints(boundary);if(!t||!b)throw new Error('Trim requires straight line entities.');
  const hit=intersectionPoint(t[0],t[1],b[0],b[1]);if(!hit)return clone(target);
  const keepStart=Math.hypot(pick.x-t[0].x,pick.y-t[0].y)<Math.hypot(pick.x-t[1].x,pick.y-t[1].y);
  const next:DraftPoint=keepStart?t[0]:t[1];if(Math.hypot(next.x-hit.x,next.y-hit.y)<=1e-12)return null;
  return {...clone(target),points:keepStart?[next,hit]:[hit,next]};
}
export function extendDraftLine(target:DraftEntity,boundary:DraftEntity,_pick:DraftPoint):DraftEntity{
  const t=lineEndpoints(target),b=lineEndpoints(boundary);if(!t||!b)throw new Error('Extend requires straight line entities.');
  const [a,end]=t,[c,d]=b,rx=end.x-a.x,ry=end.y-a.y,sx=d.x-c.x,sy=d.y-c.y,den=rx*sy-ry*sx;
  if(Math.abs(den)<1e-12)return clone(target);
  const qx=c.x-a.x,qy=c.y-a.y,param=(qx*sy-qy*sx)/den;
  if(param>=0&&param<=1)return clone(target);
  const hit=point(a.x+param*rx,a.y+param*ry);
  return param<0?{...clone(target),points:[hit,end]}:{...clone(target),points:[a,hit]};
}
export function eraseDraftEntities(entities:readonly DraftEntity[],ids:readonly string[]):DraftEntity[]{
  const selected=new Set(ids);return entities.filter(e=>!selected.has(e.id)).map(clone);
}
