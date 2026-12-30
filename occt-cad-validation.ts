export type CadValidationPoint=Readonly<{x:number;y:number}>;
export type CadValidationEntity=Readonly<{
  id:string;type:string;points:readonly CadValidationPoint[];layer:string;radius?:number;closed?:boolean;
  annotation?:Readonly<{kind:string;text:string;height:number}>;hatch?:unknown;region?:boolean;wipeout?:boolean;
  construction?:boolean;groupId?:string;
}>;
export type CadAuditIssue=Readonly<{severity:'error'|'warning';code:string;entityId?:string;message:string}>;
export type CadClash=Readonly<{entityA:string;entityB:string;point:CadValidationPoint}>;
const finite=(point:CadValidationPoint)=>Number.isFinite(point.x)&&Number.isFinite(point.y);
function segments(entity:CadValidationEntity):Array<[CadValidationPoint,CadValidationPoint]>{
  if(entity.type==='line'&&entity.points.length>=2)return [[entity.points[0],entity.points[1]]];
  if(entity.type==='rect'&&entity.points.length>=2){const [a,b]=entity.points,lo={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y)},hi={x:Math.max(a.x,b.x),y:Math.max(a.y,b.y)},p=[lo,{x:hi.x,y:lo.y},hi,{x:lo.x,y:hi.y}];return p.map((point,index)=>[point,p[(index+1)%4]]);}
  if(entity.type==='polyline'&&entity.points.length>=2){const result=entity.points.slice(1).map((point,index)=>[entity.points[index],point] as [CadValidationPoint,CadValidationPoint]);if(entity.closed&&entity.points.length>2)result.push([entity.points[entity.points.length-1],entity.points[0]]);return result;}
  return [];
}
export function auditCadDrawing(entities:readonly CadValidationEntity[],layerNames:readonly string[],constraintReferences:readonly string[]=[]):CadAuditIssue[]{
  const issues:CadAuditIssue[]=[],ids=new Set<string>(),layers=new Set(layerNames),available=new Set(entities.map(entity=>entity.id));
  for(const entity of entities){
    if(ids.has(entity.id))issues.push({severity:'error',code:'DUPLICATE_ID',entityId:entity.id,message:'Duplicate entity identifier.'});ids.add(entity.id);
    if(!entity.points.every(finite))issues.push({severity:'error',code:'NON_FINITE_COORDINATE',entityId:entity.id,message:'Entity contains a non-finite coordinate.'});
    if(!layers.has(entity.layer))issues.push({severity:'warning',code:'MISSING_LAYER',entityId:entity.id,message:'Entity references a missing layer: '+entity.layer+'.'});
    if(entity.type==='circle'&&(!Number.isFinite(entity.radius)||Number(entity.radius)<=0))issues.push({severity:'error',code:'INVALID_RADIUS',entityId:entity.id,message:'Circle radius must be positive and finite.'});
    if(entity.closed&&entity.type==='polyline'&&entity.points.length<3)issues.push({severity:'error',code:'INVALID_CLOSED_POLYLINE',entityId:entity.id,message:'Closed polyline requires at least three vertices.'});
    if((entity.region||entity.wipeout)&&!entity.closed)issues.push({severity:'error',code:'OPEN_FILLED_BOUNDARY',entityId:entity.id,message:'Region or wipeout boundary is not closed.'});
    if(entity.hatch&&!entity.closed)issues.push({severity:'warning',code:'OPEN_HATCH_BOUNDARY',entityId:entity.id,message:'Hatch is attached to an open boundary.'});
    if(entity.annotation&&(!entity.annotation.text.trim()||!Number.isFinite(entity.annotation.height)||entity.annotation.height<=0))issues.push({severity:'warning',code:'INVALID_ANNOTATION',entityId:entity.id,message:'Annotation text or height is invalid.'});
    if(entity.construction&&entity.type==='line'&&entity.points.length>=2&&Math.hypot(entity.points[1].x-entity.points[0].x,entity.points[1].y-entity.points[0].y)<1e-10)issues.push({severity:'error',code:'ZERO_LENGTH_CONSTRUCTION',entityId:entity.id,message:'Construction line has coincident definition points.'});
  }
  for(const id of constraintReferences)if(!available.has(id))issues.push({severity:'warning',code:'ORPHAN_CONSTRAINT',entityId:id,message:'Constraint references an entity that no longer exists.'});
  return issues;
}
function intersection(a:CadValidationPoint,b:CadValidationPoint,c:CadValidationPoint,d:CadValidationPoint,tolerance:number):CadValidationPoint|null{
  const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y,den=rx*sy-ry*sx;
  if(Math.abs(den)<tolerance)return null;
  const qx=c.x-a.x,qy=c.y-a.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;
  if(t<=tolerance||t>=1-tolerance||u<=tolerance||u>=1-tolerance)return null;
  return{x:a.x+t*rx,y:a.y+t*ry};
}
export function detectCadClashes(entities:readonly CadValidationEntity[],tolerance=1e-6):CadClash[]{
  const result:CadClash[]=[];
  for(let i=0;i<entities.length;i++)for(let j=i+1;j<entities.length;j++){
    const a=entities[i],b=entities[j];if(a.groupId&&a.groupId===b.groupId)continue;
    for(const [a1,a2] of segments(a))for(const [b1,b2] of segments(b)){
      const point=intersection(a1,a2,b1,b2,tolerance);
      if(point&&!result.some(item=>item.entityA===a.id&&item.entityB===b.id&&Math.hypot(item.point.x-point.x,item.point.y-point.y)<tolerance))result.push({entityA:a.id,entityB:b.id,point});
    }
  }
  return result;
}
