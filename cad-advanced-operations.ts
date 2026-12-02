import type { DraftLayer, DraftPoint } from './cad-drafting';

export type CadEntity = { id:string; type:'line'|'polyline'|'rect'|'circle'; points:DraftPoint[]; radius?:number; layer:string; closed?:boolean; blockDefinitionId?:string; blockInstanceId?:string; blockName?:string; [key:string]:unknown };
export type CadBlockDefinition = { id:string; name:string; basePoint:DraftPoint; entities:CadEntity[]; createdAt:string; updatedAt:string; revision:number };
export type CadBlockInstance = { id:string; definitionId:string; name:string; entityIds:string[]; insertion:DraftPoint; rotationDeg:number; scaleX:number; scaleY:number };
export type CadLayerState = { id:string; name:string; currentLayer:string; layers:DraftLayer[]; savedAt:string };
export type CadTable = { id:string; name:string; layer:string; at:DraftPoint; columnWidths:number[]; rows:string[][]; textHeightMm:number; borderWeightMm:number };
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
const uid=()=>globalThis.crypto?.randomUUID?.() ?? 'cad-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);

export function createBlockDefinition(name:string,entities:CadEntity[],basePoint?:DraftPoint):CadBlockDefinition{
 const clean=name.trim();if(!clean)throw new Error('Block name is required.');
 if(!entities.length)throw new Error('Select at least one drawing entity to create a block.');
 if(entities.some(e=>!e.points?.length))throw new Error('Every block entity must contain valid geometry.');
 const origin=basePoint??{x:entities.reduce((s,e)=>s+e.points[0].x,0)/entities.length,y:entities.reduce((s,e)=>s+e.points[0].y,0)/entities.length};
 return{id:uid(),name:clean,basePoint:clone(origin),entities:entities.map(e=>({...clone(e),id:uid(),points:e.points.map(p=>({x:p.x-origin.x,y:p.y-origin.y}))})),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:1};
}
export function updateBlockDefinition(definition:CadBlockDefinition,entities:CadEntity[]):CadBlockDefinition{
 if(!entities.length)throw new Error('A block definition cannot be saved empty.');
 return{...clone(definition),entities:clone(entities),updatedAt:new Date().toISOString(),revision:definition.revision+1};
}
export function instantiateBlock(definition:CadBlockDefinition,at:DraftPoint,rotationDeg=0,scaleX=1,scaleY=1,layer='0',existingInstanceId?:string):{instance:CadBlockInstance;entities:CadEntity[]}{
 if(!Number.isFinite(scaleX)||!Number.isFinite(scaleY)||scaleX===0||scaleY===0)throw new Error('Block scale must be finite and non-zero.');
 const a=rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),instanceId=existingInstanceId||uid();
 const transform=(p:DraftPoint):DraftPoint=>{const x=p.x*scaleX,y=p.y*scaleY;return{x:at.x+x*c-y*s,y:at.y+x*s+y*c};};
 const entities=definition.entities.map(e=>({...clone(e),id:uid(),layer,points:e.points.map(transform),...(e.radius!==undefined?{radius:e.radius*Math.sqrt(Math.abs(scaleX*scaleY))}:{}),blockDefinitionId:definition.id,blockInstanceId:instanceId,blockName:definition.name} as CadEntity));
 return{instance:{id:instanceId,definitionId:definition.id,name:definition.name,entityIds:entities.map(e=>e.id),insertion:clone(at),rotationDeg,scaleX,scaleY},entities};
}
export function updateBlockDefinitionFromInstance(definition:CadBlockDefinition,instance:CadBlockInstance,worldEntities:CadEntity[]):CadBlockDefinition{
 if(!worldEntities.length||worldEntities.length!==instance.entityIds.length||worldEntities.some(e=>e.blockInstanceId!==instance.id)||instance.entityIds.some(id=>!worldEntities.some(e=>e.id===id)))throw new Error('Edit Block requires the complete selected instance, not unrelated or partial drawing geometry.');
 const angle=-instance.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const local=worldEntities.map(e=>({...clone(e),points:e.points.map(p=>{const dx=p.x-instance.insertion.x,dy=p.y-instance.insertion.y;return{x:(dx*c-dy*s)/instance.scaleX,y:(dx*s+dy*c)/instance.scaleY};})}));
 return updateBlockDefinition(definition,local);
}
export function saveLayerState(name:string,layers:DraftLayer[],currentLayer:string):CadLayerState{
 if(!name.trim())throw new Error('Layer state name is required.');
 return{id:uid(),name:name.trim(),currentLayer,layers:clone(layers),savedAt:new Date().toISOString()};
}
export function restoreLayerState(state:CadLayerState,availableLayers:DraftLayer[]):{layers:DraftLayer[];currentLayer:string}{
 const names=new Set(availableLayers.map(l=>l.name));
 const restored=state.layers.filter(l=>names.has(l.name)).map(saved=>({...clone(saved),...(availableLayers.find(l=>l.name===saved.name)??{}),visible:saved.visible,locked:saved.locked,plot:saved.plot}));
 return{layers:availableLayers.map(l=>restored.find(item=>item.name===l.name)??l),currentLayer:names.has(state.currentLayer)?state.currentLayer:'0'};
}
export function translateLayerEntities<T extends{layer:string}>(entities:T[],from:string,to:string):T[]{
 if(!from||!to||from===to)throw new Error('Choose two different source and target layers.');
 return entities.map(e=>e.layer===from?{...e,layer:to}:e);
}
export function deleteLayerWithMigration<T extends{layer:string}>(layers:DraftLayer[],entities:T[],name:string,target:string):{layers:DraftLayer[];entities:T[]}{
 if(name==='0')throw new Error('Layer 0 cannot be deleted.');
 if(name===target)throw new Error('Choose a different migration target layer.');
 if(!layers.some(l=>l.name===name)||!layers.some(l=>l.name===target))throw new Error('Source and target layers must both exist.');
 return{layers:layers.filter(l=>l.name!==name),entities:entities.map(e=>e.layer===name?{...e,layer:target}:e)};
}
export function walkLayer(layers:DraftLayer[],current:string,direction:1|-1=1):string{
 const visible=layers.filter(l=>l.visible);if(!visible.length)throw new Error('Layer Walk requires at least one visible layer.');
 const index=visible.findIndex(l=>l.name===current);return visible[(index+direction+visible.length)%visible.length].name;
}
export function createCadTable(name:string,at:DraftPoint,rows:string[][],layer='TABLES'):CadTable{
 if(!name.trim())throw new Error('Table name is required.');
 if(rows.length<1||!rows.some(row=>row.some(cell=>cell.trim())))throw new Error('A table needs at least one non-empty cell.');
 const columns=Math.max(...rows.map(r=>r.length));
 return{id:uid(),name:name.trim(),layer,at:clone(at),columnWidths:Array.from({length:columns},()=>30),rows:rows.map(r=>Array.from({length:columns},(_,i)=>r[i]??'')),textHeightMm:2.5,borderWeightMm:0.18};
}
export function updateCadTableCell(table:CadTable,row:number,column:number,value:string):CadTable{
 if(!Number.isInteger(row)||!Number.isInteger(column)||row<0||column<0||row>=table.rows.length||column>=table.columnWidths.length)throw new Error('Table cell is outside the table bounds.');
 const rows=clone(table.rows);rows[row][column]=value;return{...clone(table),rows};
}
export function identifyCadPoint(point:DraftPoint,entities:CadEntity[],tolerance=0.01):{entityId:string;layer:string;distance:number;nearest:DraftPoint}|null{
 if(!(tolerance>0))throw new Error('Point identification tolerance must be positive.');
 let best:{entityId:string;layer:string;distance:number;nearest:DraftPoint}|null=null;
 const consider=(e:CadEntity,p:DraftPoint)=>{const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<=tolerance&&(!best||d<best.distance))best={entityId:e.id,layer:e.layer,distance:d,nearest:p};};
 for(const e of entities){for(const p of e.points)consider(e,p);if(e.type==='circle'&&e.points[0]&&e.radius){const c=e.points[0],a=Math.atan2(point.y-c.y,point.x-c.x);consider(e,{x:c.x+Math.cos(a)*e.radius,y:c.y+Math.sin(a)*e.radius});}}
 return best;
}
export function blendPolylineVertex(points:DraftPoint[],vertexIndex:number,radius:number,segments=8):DraftPoint[]{
 if(points.length<3||vertexIndex<=0||vertexIndex>=points.length-1||!(radius>0))throw new Error('Blend requires an interior polyline vertex and a positive radius.');
 const a=points[vertexIndex-1],v=points[vertexIndex],b=points[vertexIndex+1],ux=a.x-v.x,uy=a.y-v.y,vx=b.x-v.x,vy=b.y-v.y,la=Math.hypot(ux,uy),lb=Math.hypot(vx,vy);
 if(!la||!lb)throw new Error('Blend cannot use zero-length segments.');
 const u={x:ux/la,y:uy/la},w={x:vx/lb,y:vy/lb},angle=Math.acos(Math.max(-1,Math.min(1,u.x*w.x+u.y*w.y)));
 if(angle<1e-5||Math.PI-angle<1e-5)throw new Error('Blend requires a non-collinear corner.');
 const tangent=Math.min(radius/Math.tan(angle/2),la*0.49,lb*0.49),r=tangent*Math.tan(angle/2),p1={x:v.x+u.x*tangent,y:v.y+u.y*tangent},p2={x:v.x+w.x*tangent,y:v.y+w.y*tangent},bis={x:u.x+w.x,y:u.y+w.y},bl=Math.hypot(bis.x,bis.y),center={x:v.x+bis.x/bl*(r/Math.sin(angle/2)),y:v.y+bis.y/bl*(r/Math.sin(angle/2))};
 let start=Math.atan2(p1.y-center.y,p1.x-center.x),end=Math.atan2(p2.y-center.y,p2.x-center.x),cross=u.x*w.y-u.y*w.x;
 if(cross>0&&end<start)end+=Math.PI*2;if(cross<0&&end>start)end-=Math.PI*2;
 const arc=Array.from({length:segments+1},(_,i)=>{const t=start+(end-start)*i/segments;return{x:center.x+r*Math.cos(t),y:center.y+r*Math.sin(t)};});
 return[...points.slice(0,vertexIndex),...arc,...points.slice(vertexIndex+1)];
}
export type SpoolTakeoffItem={componentId:string;tag:string;kind:string;lengthM:number;nominalDiameterMm:number;material:string;quantity:number};
export function generateSpoolTakeoff(components:Array<{id:string;kind:string;geometry:Array<{x:number;y:number;z?:number}>;properties:Record<string,unknown>}>):SpoolTakeoffItem[]{
 return components.map(c=>({componentId:c.id,tag:String(c.properties.tag??c.id),kind:c.kind,lengthM:c.kind==='pipe'?c.geometry.slice(1).reduce((sum,p,i)=>{const a=c.geometry[i];return sum+Math.hypot(p.x-a.x,p.y-a.y,(p.z??0)-(a.z??0));},0):Number(c.properties.fittingLengthM??c.properties.fittingRunLengthM??0),nominalDiameterMm:Number(c.properties.nominalDiameterMm??0),material:String(c.properties.material??'unspecified'),quantity:1}));
}
export type RouteObstacle={x:number;y:number;clearanceM:number};
function segmentHitsObstacle(a:DraftPoint,b:DraftPoint,o:RouteObstacle):boolean{
 const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((o.x-a.x)*dx+(o.y-a.y)*dy)/(dx*dx+dy*dy||1)));
 return Math.hypot(a.x+t*dx-o.x,a.y+t*dy-o.y)<o.clearanceM;
}
export function createOrthogonalRoute(start:DraftPoint,end:DraftPoint,obstacles:RouteObstacle[]=[]):DraftPoint[]{
 if(Math.hypot(end.x-start.x,end.y-start.y)<1e-6)throw new Error('Auto-Route needs two distinct endpoints.');
 const candidates=[[start,{x:end.x,y:start.y},end],[start,{x:start.x,y:end.y},end]].map(points=>points.filter((p,i)=>i===0||Math.hypot(p.x-points[i-1].x,p.y-points[i-1].y)>1e-6)).sort((a,b)=>a.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-a[i].x,p.y-a[i].y),0)-b.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-b[i].x,p.y-b[i].y),0));
 const route=candidates.find(points=>points.slice(1).every((p,i)=>obstacles.every(o=>!segmentHitsObstacle(points[i],p,o))));
 if(!route)throw new Error('Both orthogonal route alternatives intersect an existing component clearance zone. Move the route endpoints or clear an obstruction.');
 return route;
}

export function clipLineOutsideBoundary(line:CadEntity,boundary:CadEntity):CadEntity[]{
 if(line.type!=='line'&&line.type!=='polyline')throw new Error('Extended Clip target must be a line or polyline.');
 let polygon=boundary.points;
 if(boundary.type==='rect'&&polygon.length>=2){const[a,b]=polygon;polygon=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];}
 else if(boundary.type==='circle'&&polygon[0]&&boundary.radius){const c=polygon[0],r=boundary.radius;polygon=Array.from({length:96},(_,i)=>({x:c.x+r*Math.cos(i/96*Math.PI*2),y:c.y+r*Math.sin(i/96*Math.PI*2)}));}
 if(polygon.length<3)throw new Error('Extended Clip boundary must be a closed polyline, rectangle or circle.');
 const inside=(p:DraftPoint)=>{let result=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if(((a.y>p.y)!==(b.y>p.y))&&(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y||1e-12)+a.x))result=!result;}return result;};
 const segments:CadEntity[]=[];
 const points=line.type==='line'?line.points:line.points;
 for(let index=1;index<points.length;index++){
  const a=points[index-1],b=points[index],dx=b.x-a.x,dy=b.y-a.y,ts=[0,1];
  for(let edge=0;edge<polygon.length;edge++){
   const c=polygon[edge],d=polygon[(edge+1)%polygon.length],ex=d.x-c.x,ey=d.y-c.y,den=dx*ey-dy*ex;
   if(Math.abs(den)<1e-10)continue;
   const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/den,u=((c.x-a.x)*dy-(c.y-a.y)*dx)/den;
   if(t>1e-9&&t<1-1e-9&&u>=0&&u<=1)ts.push(t);
  }
  ts.sort((x,y)=>x-y);
  for(let j=1;j<ts.length;j++){const t0=ts[j-1],t1=ts[j],mid=(t0+t1)/2,probe={x:a.x+dx*mid,y:a.y+dy*mid};if(!inside(probe)){const p0={x:a.x+dx*t0,y:a.y+dy*t0},p1={x:a.x+dx*t1,y:a.y+dy*t1};if(Math.hypot(p1.x-p0.x,p1.y-p0.y)>1e-8)segments.push({...clone(line),id:uid(),type:'line',points:[p0,p1]});}}
 }
 return segments;
}
