import type { DraftPoint } from './cad-drafting';

export type TopologyEntity = {
  id: string;
  type: 'line'|'polyline'|'rect'|'circle';
  points: DraftPoint[];
  radius?: number;
  bulges?: number[];
  ellipse?: {center:DraftPoint;majorRadius:number;minorRadius:number;rotationRad:number};
  layer: string;
  closed?: boolean;
  hatch?:{pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number};
  region?: boolean;
  wipeout?: boolean;
};

const clonePoint=(p:DraftPoint):DraftPoint=>({x:p.x,y:p.y});
const finitePoint=(p:DraftPoint)=>Number.isFinite(p.x)&&Number.isFinite(p.y);

export function isClosedTopologyEntity(entity:TopologyEntity):boolean {
  if(entity.type==='circle')return !!entity.points[0]&&Number.isFinite(entity.radius)&&Number(entity.radius)>0;
  if(entity.type==='rect')return entity.points.length>=2&&finitePoint(entity.points[0])&&finitePoint(entity.points[1])&&Math.abs(entity.points[0].x-entity.points[1].x)>1e-10&&Math.abs(entity.points[0].y-entity.points[1].y)>1e-10;
  if(entity.type==='polyline'&&entity.ellipse)return finitePoint(entity.ellipse.center)&&Number.isFinite(entity.ellipse.majorRadius)&&Number.isFinite(entity.ellipse.minorRadius)&&entity.ellipse.majorRadius>0&&entity.ellipse.minorRadius>0;
  return entity.type==='polyline'&&entity.closed===true&&entity.points.length>=3&&entity.points.every(finitePoint);
}

export function topologyArea(entity:TopologyEntity):number {
  if(!isClosedTopologyEntity(entity))throw new Error('A region or wipeout requires a closed, non-degenerate boundary.');
  if(entity.type==='circle')return Math.PI*Number(entity.radius)**2;
  if(entity.type==='polyline'&&entity.ellipse)return Math.PI*entity.ellipse.majorRadius*entity.ellipse.minorRadius;
  const points=entity.type==='rect'
    ? [entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}]
    : entity.points;
  let twice=0;
  for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];twice+=a.x*b.y-b.x*a.y;}
  const area=Math.abs(twice)/2;
  if(area<=1e-12)throw new Error('The selected boundary encloses zero area.');
  return area;
}

export function createTopologyCopies<T extends TopologyEntity>(
  entities:readonly T[],
  mode:'boundary'|'region'|'wipeout',
  createId:()=>string,
  layer:string,
):T[] {
  if(!entities.length)throw new Error(mode.toUpperCase()+' requires at least one selected boundary.');
  return entities.map(entity=>{
    if(!isClosedTopologyEntity(entity))throw new Error(mode.toUpperCase()+' rejected '+entity.id+': select a closed circle, rectangle or closed polyline.');
    topologyArea(entity);
    return {
      ...entity,
      id:createId(),
      points:entity.points.map(clonePoint),
      ...(entity.bulges?{bulges:[...entity.bulges]}:{}),
      ...(entity.ellipse?{ellipse:{...entity.ellipse,center:clonePoint(entity.ellipse.center)}}:{}),
      layer,
      ...(mode==='boundary'?{}:{hatch:{pattern:'SOLID' as const,scale:1,angle:0}}),
      region:mode==='region',
      wipeout:mode==='wipeout',
    } as T;
  });
}

export function editPolylineTopology<T extends TopologyEntity>(
  entity:T,
  action:'close'|'open'|'reverse'|'add-vertex'|'remove-vertex',
  options:{point?:DraftPoint;index?:number}={},
):T {
  if(entity.type!=='polyline')throw new Error('PEDIT requires a selected polyline.');
  const points=entity.points.map(clonePoint);
  if(action==='close'||action==='open'){
    if(points.length<(action==='close'?3:2))throw new Error('PEDIT cannot close a polyline with fewer than three vertices.');
    return {...entity,closed:action==='close',points} as T;
  }
  if(action==='reverse'){
    const bulges=[...(entity.bulges??[])].reverse().map(value=>-value);
    return {...entity,points:points.reverse(),...(entity.bulges?{bulges}:{})} as T;
  }
  if(action==='add-vertex'){
    const target=options.point;
    if(!target||!finitePoint(target))throw new Error('PEDIT ADD requires a finite X,Y vertex.');
    const count=entity.closed?points.length:points.length-1;
    let best:{index:number;distance:number;projection:DraftPoint}|null=null;
    for(let i=0;i<count;i++){
      const a=points[i],b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      if(len2<=1e-18)continue;
      const t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.y-a.y)*dy)/len2));
      const projection={x:a.x+t*dx,y:a.y+t*dy},distance=Math.hypot(target.x-projection.x,target.y-projection.y);
      if(!best||distance<best.distance)best={index:i,distance,projection};
    }
    if(!best||best.distance>Math.max(1e-6,Math.hypot(target.x,target.y)*1e-6))throw new Error('PEDIT ADD point must lie on or very close to a polyline segment.');
    points.splice(best.index+1,0,best.projection);
    return {...entity,points,bulges:undefined} as T;
  }
  const index=options.index;
  if(!Number.isInteger(index)||Number(index)<0||Number(index)>=points.length)throw new Error('PEDIT REMOVE requires a valid zero-based vertex index.');
  if(points.length-(entity.closed?1:0)<=2)throw new Error('PEDIT cannot remove a vertex when fewer than two open or three closed vertices would remain.');
  points.splice(Number(index),1);
  return {...entity,points,bulges:undefined} as T;
}
