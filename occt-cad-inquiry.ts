/** Pure inquiry calculations for the AquaCAD 2D drawing document. */
export type InquiryPoint = Readonly<{x:number;y:number}>;
export type InquiryEntity = Readonly<{
  id:string; type:'line'|'polyline'|'rect'|'circle'; points:readonly InquiryPoint[];
  radius?:number; layer:string; closed?:boolean;
}>;
export type DistanceResult = Readonly<{distance:number;deltaX:number;deltaY:number;angleDegrees:number}>;

export function measureDraftPoints(a:InquiryPoint,b:InquiryPoint):DistanceResult {
  if (![a.x,a.y,b.x,b.y].every(Number.isFinite)) throw new Error('Measure coordinates must be finite.');
  const deltaX=b.x-a.x,deltaY=b.y-a.y;
  return {distance:Math.hypot(deltaX,deltaY),deltaX,deltaY,angleDegrees:Math.atan2(deltaY,deltaX)*180/Math.PI};
}
export function calculateDraftArea(entity:InquiryEntity):number|null {
  if(entity.type==='circle') return Number.isFinite(entity.radius)&& (entity.radius??0)>0 ? Math.PI*(entity.radius as number)**2 : null;
  if(entity.type==='rect'&&entity.points.length>=2) return Math.abs((entity.points[1].x-entity.points[0].x)*(entity.points[1].y-entity.points[0].y));
  if(entity.type==='polyline'&&entity.closed&&entity.points.length>=3) {
    return Math.abs(entity.points.reduce((sum,p,index)=>{
      const next=entity.points[(index+1)%entity.points.length];
      return sum+p.x*next.y-next.x*p.y;
    },0))/2;
  }
  return null;
}
export function calculateDraftLength(entity:InquiryEntity):number {
  if(entity.type==='circle') return 2*Math.PI*(entity.radius??0);
  if(entity.type==='rect'&&entity.points.length>=2) return 2*(Math.abs(entity.points[1].x-entity.points[0].x)+Math.abs(entity.points[1].y-entity.points[0].y));
  let length=entity.points.slice(1).reduce((sum,p,index)=>sum+Math.hypot(p.x-entity.points[index].x,p.y-entity.points[index].y),0);
  if(entity.type==='polyline'&&entity.closed&&entity.points.length>2) {
    const first=entity.points[0],last=entity.points[entity.points.length-1];
    length+=Math.hypot(first.x-last.x,first.y-last.y);
  }
  return length;
}
