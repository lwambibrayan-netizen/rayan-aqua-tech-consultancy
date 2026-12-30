import type {InquiryPoint} from './occt-cad-inquiry';

export type RegularPolygonResult = Readonly<{points:readonly InquiryPoint[];closed:true}>;
export function createRegularPolygon(center:InquiryPoint,radius:number,sides:number,mode:'inscribed'|'circumscribed'='inscribed',rotationRadians=0):RegularPolygonResult {
  if(!Number.isFinite(center.x)||!Number.isFinite(center.y))throw new Error('Polygon centre coordinates must be finite.');
  if(!Number.isFinite(radius)||radius<=0)throw new Error('Polygon radius must be greater than zero.');
  if(!Number.isInteger(sides)||sides<3||sides>1000)throw new Error('Polygon sides must be an integer from 3 to 1000.');
  if(!Number.isFinite(rotationRadians))throw new Error('Polygon rotation must be finite.');
  const vertexRadius=mode==='circumscribed'?radius/Math.cos(Math.PI/sides):radius;
  const offset=mode==='circumscribed'?rotationRadians-Math.PI/sides:rotationRadians;
  const points=Array.from({length:sides},(_,index)=>{
    const angle=offset+index*2*Math.PI/sides;
    return {x:center.x+vertexRadius*Math.cos(angle),y:center.y+vertexRadius*Math.sin(angle)};
  });
  return {points,closed:true};
}
