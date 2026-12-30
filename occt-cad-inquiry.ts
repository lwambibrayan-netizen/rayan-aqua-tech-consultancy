/** Pure inquiry calculations for the AquaCAD 2D drawing document. */
export type InquiryPoint = Readonly<{x:number;y:number}>;
export type InquiryEntity = Readonly<{
  id:string; type:'line'|'polyline'|'rect'|'circle'; points:readonly InquiryPoint[];
  radius?:number; bulges?:readonly number[]; ellipse?:Readonly<{center:InquiryPoint;majorRadius:number;minorRadius:number;rotationRad:number}>; layer:string; closed?:boolean;
}>;
export type DistanceResult = Readonly<{distance:number;deltaX:number;deltaY:number;angleDegrees:number}>;

export function measureDraftPoints(a:InquiryPoint,b:InquiryPoint):DistanceResult {
  if (![a.x,a.y,b.x,b.y].every(Number.isFinite)) throw new Error('Measure coordinates must be finite.');
  const deltaX=b.x-a.x,deltaY=b.y-a.y;
  return {distance:Math.hypot(deltaX,deltaY),deltaX,deltaY,angleDegrees:Math.atan2(deltaY,deltaX)*180/Math.PI};
}
export function calculateDraftArea(entity:InquiryEntity):number|null {
  if(entity.ellipse) return Math.PI*entity.ellipse.majorRadius*entity.ellipse.minorRadius;
  if(entity.type==='circle') return Number.isFinite(entity.radius)&& (entity.radius??0)>0 ? Math.PI*(entity.radius as number)**2 : null;
  if(entity.type==='rect'&&entity.points.length>=2) return Math.abs((entity.points[1].x-entity.points[0].x)*(entity.points[1].y-entity.points[0].y));
  if(entity.type==='polyline'&&entity.closed&&entity.points.length>=2) {
    let twiceArea = entity.points.reduce((sum,p,index)=>{
      const next=entity.points[(index+1)%entity.points.length];
      return sum+p.x*next.y-next.x*p.y;
    },0);
    entity.points.forEach((p,index)=>{
      const next=entity.points[(index+1)%entity.points.length];
      const bulge=entity.bulges?.[index]??0;
      if(!Number.isFinite(bulge)) throw new Error('Polyline bulges must be finite.');
      if(Math.abs(bulge)>1e-12) {
        const chord=Math.hypot(next.x-p.x,next.y-p.y);
        const sweep=4*Math.atan(bulge);
        const radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
        twiceArea += radius*radius*(sweep-Math.sin(sweep));
      }
    });
    return Math.abs(twiceArea)/2;
  }
  return null;
}
export function calculateDraftLength(entity:InquiryEntity):number {
  if(entity.ellipse){const a=entity.ellipse.majorRadius,b=entity.ellipse.minorRadius,h=((a-b)/(a+b))**2;return Math.PI*(a+b)*(1+3*h/(10+Math.sqrt(4-3*h)));}
  if(entity.type==='circle') return 2*Math.PI*(entity.radius??0);
  if(entity.type==='rect'&&entity.points.length>=2) return 2*(Math.abs(entity.points[1].x-entity.points[0].x)+Math.abs(entity.points[1].y-entity.points[0].y));
  const segmentCount=entity.type==='polyline'&&entity.closed?entity.points.length:Math.max(0,entity.points.length-1);
  let length=0;
  for(let index=0;index<segmentCount;index++) {
    const a=entity.points[index],b=entity.points[(index+1)%entity.points.length];
    const chord=Math.hypot(b.x-a.x,b.y-a.y),bulge=entity.type==='polyline'?(entity.bulges?.[index]??0):0;
    if(!Number.isFinite(bulge)) throw new Error('Polyline bulges must be finite.');
    if(Math.abs(bulge)<=1e-12) length+=chord;
    else {
      const sweep=Math.abs(4*Math.atan(bulge));
      const radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge));
      length+=radius*sweep;
    }
  }
  return length;
}
