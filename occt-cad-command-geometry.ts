import type { CadCommandValue } from './occt-cad-command-system';
import type { DraftEntity, DraftPoint } from './occt-cad-edit-operations';
import { DEFAULT_CAD_DIMENSION_STYLE, type CadDimensionStyle } from './occt-cad-document-services';

export type ExecutableDraftEntity = DraftEntity & { id: string; layer: string };

function point(value: CadCommandValue | undefined, label: string): DraftPoint {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('x' in value) || !('y' in value)) {
    throw new Error(label + ' must be a valid drawing point.');
  }
  const result = { x: Number(value.x), y: Number(value.y) };
  if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) throw new Error(label + ' coordinates must be finite.');
  return result;
}
function points(value: CadCommandValue | undefined, label: string): DraftPoint[] {
  if (!Array.isArray(value)) throw new Error(label + ' must contain points.');
  return value.map((entry, index) => point(entry, label + ' ' + (index + 1)));
}
function number(value: CadCommandValue | undefined, label: string, minimum = 0): number {
  const result = Number(value);
  if (!Number.isFinite(result) || result <= minimum) throw new Error(label + ' must be greater than ' + minimum + '.');
  return result;
}
function make(id: string, type: DraftEntity['type'], vertices: DraftPoint[], layer: string, extra: Partial<DraftEntity> = {}): ExecutableDraftEntity {
  if (!id || !layer) throw new Error('A stable entity ID and active layer are required.');
  return { id, type, points: vertices, layer, ...extra };
}
function circumcircle(a: DraftPoint, b: DraftPoint, c: DraftPoint) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) throw new Error('Arc points are collinear; specify three distinct points on a valid arc.');
  const aa = a.x * a.x + a.y * a.y, bb = b.x * b.x + b.y * b.y, cc = c.x * c.x + c.y * c.y;
  const center = {
    x: (aa * (b.y - c.y) + bb * (c.y - a.y) + cc * (a.y - b.y)) / d,
    y: (aa * (c.x - b.x) + bb * (a.x - c.x) + cc * (b.x - a.x)) / d,
  };
  const radius = Math.hypot(a.x - center.x, a.y - center.y);
  const start = Math.atan2(a.y - center.y, a.x - center.x);
  const middle = Math.atan2(b.y - center.y, b.x - center.x);
  let end = Math.atan2(c.y - center.y, c.x - center.x);
  const ccw = ((middle - start + Math.PI * 2) % (Math.PI * 2)) <= ((end - start + Math.PI * 2) % (Math.PI * 2));
  if (ccw) { while (end <= start) end += Math.PI * 2; }
  else { while (end >= start) end -= Math.PI * 2; }
  return { center, radius, start, end };
}
function arcFromCenterToEnd(id:string,center:DraftPoint,start:DraftPoint,end:DraftPoint,layer:string):ExecutableDraftEntity {
  const radius=Math.hypot(start.x-center.x,start.y-center.y),endRadius=Math.hypot(end.x-center.x,end.y-center.y);
  if(radius<=1e-9||Math.abs(radius-endRadius)>Math.max(1e-6,radius*1e-6))throw new Error('Arc start and end points must lie on the same non-zero circle about the specified centre.');
  const startAngle=Math.atan2(start.y-center.y,start.x-center.x),endAngle=Math.atan2(end.y-center.y,end.x-center.x);
  const sweep=(endAngle-startAngle+Math.PI*2)%(Math.PI*2);
  if(sweep<=1e-9||sweep>=Math.PI*2-1e-9)throw new Error('Arc end point must differ from its start point.');
  return make(id,'polyline',[start,end],layer,{bulges:[Math.tan(sweep/4)]});
}
function arcFromCenterAndSweep(id:string,center:DraftPoint,start:DraftPoint,sweep:number,layer:string):ExecutableDraftEntity {
  const radius=Math.hypot(start.x-center.x,start.y-center.y);
  if(radius<=1e-9||!Number.isFinite(sweep)||Math.abs(sweep)<=1e-9||Math.abs(sweep)>=Math.PI*2-1e-9)throw new Error('Arc radius and included sweep must be non-zero; the sweep must be less than 360 degrees.');
  const endAngle=Math.atan2(start.y-center.y,start.x-center.x)+sweep;
  const end={x:center.x+radius*Math.cos(endAngle),y:center.y+radius*Math.sin(endAngle)};
  return make(id,'polyline',[start,end],layer,{bulges:[Math.tan(sweep/4)]});
}
function finiteNumber(value:CadCommandValue|undefined,label:string):number {
  const result=Number(value);if(!Number.isFinite(result))throw new Error(label+' must be a finite number.');return result;
}
type NormalizedLine={nx:number;ny:number;c:number};
function normalizedLine(a:DraftPoint,b:DraftPoint):NormalizedLine {
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  if(length<=1e-9)throw new Error('Tangent line points must be distinct.');
  const nx=-dy/length,ny=dx/length;
  return {nx,ny,c:-(nx*a.x+ny*a.y)};
}
function solveThreeByThree(matrix:number[][],rhs:number[]):number[]|null {
  const rows=matrix.map((row,index)=>[...row,rhs[index]]);
  for(let column=0;column<3;column++){
    let pivot=column;
    for(let row=column+1;row<3;row++)if(Math.abs(rows[row][column])>Math.abs(rows[pivot][column]))pivot=row;
    if(Math.abs(rows[pivot][column])<=1e-10)return null;
    [rows[column],rows[pivot]]=[rows[pivot],rows[column]];
    const divisor=rows[column][column];
    for(let k=column;k<4;k++)rows[column][k]/=divisor;
    for(let row=0;row<3;row++)if(row!==column){const factor=rows[row][column];for(let k=column;k<4;k++)rows[row][k]-=factor*rows[column][k];}
  }
  return [rows[0][3],rows[1][3],rows[2][3]];
}
function arcFromStartEndAngle(id:string,start:DraftPoint,end:DraftPoint,angleDeg:number,layer:string):ExecutableDraftEntity {
  const dx=end.x-start.x,dy=end.y-start.y,chord=Math.hypot(dx,dy),angle=Math.abs(angleDeg)*Math.PI/180;
  if(chord<=1e-9||!Number.isFinite(angleDeg)||angle<=1e-9||angle>=Math.PI*2-1e-9)throw new Error('Arc chord and included angle must be non-zero; angle must be less than 360 degrees.');
  const sine=Math.sin(angle/2);if(Math.abs(sine)<=1e-9)throw new Error('The requested arc angle does not define a finite radius.');
  const radius=chord/(2*sine),offset=chord/(2*Math.tan(angle/2));
  const midpoint={x:(start.x+end.x)/2,y:(start.y+end.y)/2},normal={x:-dy/chord,y:dx/chord};
  const centers=[{x:midpoint.x+normal.x*offset,y:midpoint.y+normal.y*offset},{x:midpoint.x-normal.x*offset,y:midpoint.y-normal.y*offset}];
  const desired=Math.sign(angleDeg||1)*angle;
  const candidates=centers.map(center=>{
    const a=Math.atan2(start.y-center.y,start.x-center.x),b=Math.atan2(end.y-center.y,end.x-center.x);
    const ccw=(b-a+Math.PI*2)%(Math.PI*2),sweep=desired>0?ccw:ccw-Math.PI*2;
    return {center,sweep,error:Math.abs(sweep-desired)};
  }).sort((a,b)=>a.error-b.error);
  if(!candidates[0]||candidates[0].error>1e-6)throw new Error('No valid circle satisfies the selected arc angle.');
  return arcFromCenterAndSweep(id,candidates[0].center,start,candidates[0].sweep,layer);
}
function arcFromStartEndRadius(id:string,start:DraftPoint,end:DraftPoint,radius:number,side:DraftPoint,layer:string):ExecutableDraftEntity {
  const dx=end.x-start.x,dy=end.y-start.y,chord=Math.hypot(dx,dy);
  if(chord<=1e-9||radius<chord/2-1e-9)throw new Error('Arc radius must be at least half the distance between its endpoints.');
  const half=chord/2,offset=Math.sqrt(Math.max(0,radius*radius-half*half)),midpoint={x:(start.x+end.x)/2,y:(start.y+end.y)/2},normal={x:-dy/chord,y:dx/chord};
  const centers=[{x:midpoint.x+normal.x*offset,y:midpoint.y+normal.y*offset},{x:midpoint.x-normal.x*offset,y:midpoint.y-normal.y*offset}];
  centers.sort((a,b)=>Math.hypot(a.x-side.x,a.y-side.y)-Math.hypot(b.x-side.x,b.y-side.y));
  return arcFromCenterToEnd(id,centers[0],start,end,layer);
}
function arcFromStartEndDirection(id:string,start:DraftPoint,end:DraftPoint,directionPoint:DraftPoint,layer:string):ExecutableDraftEntity {
  const tx=directionPoint.x-start.x,ty=directionPoint.y-start.y,tangentLength=Math.hypot(tx,ty),dx=end.x-start.x,dy=end.y-start.y,chord=Math.hypot(dx,dy);
  if(tangentLength<=1e-9||chord<=1e-9)throw new Error('Arc start, end and tangent direction points must be distinct.');
  const tangent={x:tx/tangentLength,y:ty/tangentLength},normal={x:-tangent.y,y:tangent.x},denominator=2*(normal.x*dx+normal.y*dy);
  if(Math.abs(denominator)<=1e-9)throw new Error('The selected tangent direction is parallel to the chord and does not define a finite arc.');
  const offset=(dx*dx+dy*dy)/denominator,center={x:start.x+normal.x*offset,y:start.y+normal.y*offset};
  const startAngle=Math.atan2(start.y-center.y,start.x-center.x),endAngle=Math.atan2(end.y-center.y,end.x-center.x);
  const ccw=(endAngle-startAngle+Math.PI*2)%(Math.PI*2),ccwTangent={x:-Math.sin(startAngle),y:Math.cos(startAngle)};
  const sweep=(ccwTangent.x*tangent.x+ccwTangent.y*tangent.y)>=0?ccw:ccw-Math.PI*2;
  return arcFromCenterAndSweep(id,center,start,sweep,layer);
}
function circleTangentToTwoLines(id:string,first:NormalizedLine,second:NormalizedLine,radius:number,side:DraftPoint,layer:string):ExecutableDraftEntity {
  const candidates:DraftPoint[]=[];
  for(const signA of [-1,1])for(const signB of [-1,1]){
    const a=-first.c+signA*radius,b=-second.c+signB*radius,det=first.nx*second.ny-first.ny*second.nx;
    if(Math.abs(det)<=1e-10)continue;
    const center={x:(a*second.ny-first.ny*b)/det,y:(first.nx*b-a*second.nx)/det};
    const da=Math.abs(first.nx*center.x+first.ny*center.y+first.c),db=Math.abs(second.nx*center.x+second.ny*center.y+second.c);
    if(Math.abs(da-radius)<=1e-6&&Math.abs(db-radius)<=1e-6)candidates.push(center);
  }
  if(!candidates.length)throw new Error('No finite circle satisfies the two tangent lines and requested radius.');
  candidates.sort((a,b)=>Math.hypot(a.x-side.x,a.y-side.y)-Math.hypot(b.x-side.x,b.y-side.y));
  return make(id,'circle',[candidates[0]],layer,{radius});
}
function circleTangentToThreeLines(id:string,lines:NormalizedLine[],side:DraftPoint,layer:string):ExecutableDraftEntity {
  const candidates: Array<{center:DraftPoint;radius:number}>=[];
  for(const s1 of [-1,1])for(const s2 of [-1,1])for(const s3 of [-1,1]){
    const signs=[s1,s2,s3],matrix=lines.map((line,index)=>[line.nx,line.ny,-signs[index]]),rhs=lines.map(line=>-line.c);
    const solved=solveThreeByThree(matrix,rhs);if(!solved)continue;
    const [x,y,radius]=solved;
    if(!Number.isFinite(radius)||radius<=1e-9)continue;
    const center={x,y};
    if(lines.every(line=>Math.abs(Math.abs(line.nx*x+line.ny*y+line.c)-radius)<=1e-6))candidates.push({center,radius});
  }
  if(!candidates.length)throw new Error('No valid circle is tangent to all three selected lines.');
  candidates.sort((a,b)=>Math.hypot(a.center.x-side.x,a.center.y-side.y)-Math.hypot(b.center.x-side.x,b.center.y-side.y));
  return make(id,'circle',[candidates[0].center],layer,{radius:candidates[0].radius});
}
function controlSplineSamples(input:DraftPoint[],closed:boolean):DraftPoint[] {
  if(input.length<2)throw new Error('A control-vertex spline requires at least two control vertices.');
  const basis=(p0:DraftPoint,p1:DraftPoint,p2:DraftPoint,p3:DraftPoint,t:number):DraftPoint=>{
    const t2=t*t,t3=t2*t,b0=(1-3*t+3*t2-t3)/6,b1=(4-6*t2+3*t3)/6,b2=(1+3*t+3*t2-3*t3)/6,b3=t3/6;
    return {x:p0.x*b0+p1.x*b1+p2.x*b2+p3.x*b3,y:p0.y*b0+p1.y*b1+p2.y*b2+p3.y*b3};
  };
  const output:DraftPoint[]=[],steps=12;
  if(closed){
    if(input.length<3)throw new Error('A closed control-vertex spline requires at least three vertices.');
    for(let i=0;i<input.length;i++){
      const p0=input[(i-1+input.length)%input.length],p1=input[i],p2=input[(i+1)%input.length],p3=input[(i+2)%input.length];
      for(let step=0;step<steps;step++)output.push(basis(p0,p1,p2,p3,step/steps));
    }
    return output;
  }
  const first=input[0],last=input[input.length-1],padded=[first,first,first,...input.slice(1,-1),last,last,last];
  for(let index=0;index<padded.length-3;index++){
    for(let step=0;step<steps;step++)output.push(basis(padded[index],padded[index+1],padded[index+2],padded[index+3],step/steps));
  }
  output.push({...last});
  return output;
}
function splineSamples(input: DraftPoint[], closed: boolean): DraftPoint[] {
  if (input.length < (closed ? 3 : 2)) throw new Error('A spline needs at least two fit points (three when closed).');
  const result: DraftPoint[] = [];
  const segments = closed ? input.length : input.length - 1;
  for (let i = 0; i < segments; i++) {
    const at = (index: number) => input[closed ? (index + input.length) % input.length : Math.max(0, Math.min(input.length - 1, index))];
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let step = 0; step < 12; step++) {
      const t = step / 12, t2 = t * t, t3 = t2 * t;
      result.push({
        x: 0.5 * ((2*p1.x) + (-p0.x+p2.x)*t + (2*p0.x-5*p1.x+4*p2.x-p3.x)*t2 + (-p0.x+3*p1.x-3*p2.x+p3.x)*t3),
        y: 0.5 * ((2*p1.y) + (-p0.y+p2.y)*t + (2*p0.y-5*p1.y+4*p2.y-p3.y)*t2 + (-p0.y+3*p1.y-3*p2.y+p3.y)*t3),
      });
    }
  }
  if (!closed) result.push({ ...input[input.length - 1] });
  return result;
}

/** Converts a completed staged command into serializable geometry for the OCCT document. */
export function buildAquaCadCommandGeometry(
  commandId: string,
  values: Readonly<Record<string, CadCommandValue>>,
  createId: () => string,
  layer: string,
  dimensionStyle:CadDimensionStyle=DEFAULT_CAD_DIMENSION_STYLE,
): ExecutableDraftEntity[] {
  const id = () => createId();
  switch (commandId.toLowerCase()) {
    case 'line': {
      const start = point(values.start, 'Line start');
      const ends = points(values.next, 'Line vertices');
      if (!ends.length) throw new Error('LINE needs at least one end point.');
      const vertices = [start, ...ends];
      return vertices.slice(1).map((end, index) => make(id(), 'line', [vertices[index], end], layer));
    }
    case 'multiline': {
      const start=point(values.start,'Multiline start'),end=point(values.end,'Multiline end'),spacing=number(values.spacing,'Multiline spacing'),count=finiteNumber(values.count,'Multiline line count');
      const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
      if(length<=1e-9)throw new Error('Multiline start and end points must be distinct.');
      if(!Number.isInteger(count)||count<2||count>100)throw new Error('Multiline requires an integer count from 2 to 100.');
      const normal={x:-dy/length,y:dx/length};
      return Array.from({length:count},(_,index)=>{
        const offset=(index-(count-1)/2)*spacing;
        const a={x:start.x+normal.x*offset,y:start.y+normal.y*offset},b={x:end.x+normal.x*offset,y:end.y+normal.y*offset};
        return make(id(),'line',[a,b],layer);
      });
    }
    case 'polyline': {
      const vertices = [point(values.start, 'Polyline start'), ...points(values.vertex, 'Polyline vertices')];
      if (vertices.length < 2) throw new Error('PLINE needs at least two vertices.');
      const closed = values.closed === true;
      const rawBulges=Array.isArray(values._polylineBulges)?values._polylineBulges:[];
      const bulges=rawBulges.map((value,index)=>{const amount=Number(value);if(!Number.isFinite(amount))throw new Error('PLINE segment '+(index+1)+' has an invalid arc bulge.');return amount;});
      if(bulges.length&&bulges.length!==vertices.length-1)throw new Error('PLINE arc data does not match its segment count.');
      return [make(id(), 'polyline', vertices, layer, { closed, ...(bulges.length?{bulges}: {}) })];
    }
    case 'circle-ttr': {
      const first=normalizedLine(point(values.line1Start,'First tangent line start'),point(values.line1End,'First tangent line end'));
      const second=normalizedLine(point(values.line2Start,'Second tangent line start'),point(values.line2End,'Second tangent line end'));
      return [circleTangentToTwoLines(id(),first,second,number(values.radius,'Tangent circle radius'),point(values.sidePoint,'Tangent side selection'),layer)];
    }
    case 'circle-ttt': {
      const lines=[
        normalizedLine(point(values.line1Start,'First tangent line start'),point(values.line1End,'First tangent line end')),
        normalizedLine(point(values.line2Start,'Second tangent line start'),point(values.line2End,'Second tangent line end')),
        normalizedLine(point(values.line3Start,'Third tangent line start'),point(values.line3End,'Third tangent line end')),
      ];
      return [circleTangentToThreeLines(id(),lines,point(values.sidePoint,'Tangent solution region'),layer)];
    }
    case 'circle': {
      const mode = String(values._circleMode ?? '').toUpperCase();
      if (mode === '2P' || mode === '3P') {
        const construction = points(values._circlePoints, 'Circle construction points');
        if (mode === '2P') {
          if (construction.length !== 2) throw new Error('A 2-point circle needs exactly two diameter endpoints.');
          const [a,b] = construction;
          const center = {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
          const radius = Math.hypot(b.x-a.x,b.y-a.y)/2;
          if (radius <= 1e-12) throw new Error('Circle diameter endpoints must be distinct.');
          return [make(id(), 'circle', [center], layer, { radius })];
        }
        if (construction.length !== 3) throw new Error('A 3-point circle needs exactly three points.');
        const circle = circumcircle(construction[0],construction[1],construction[2]);
        return [make(id(), 'circle', [circle.center], layer, { radius:circle.radius })];
      }
      const center = point(values.center, 'Circle centre');
      const radius = number(values.radius, 'Circle radius');
      return [make(id(), 'circle', [center], layer, { radius })];
    }
    case 'point': {
      const location = point(values.location, 'Point location');
      const halfSize = 0.025;
      return [
        make(id(), 'line', [{ x: location.x - halfSize, y: location.y }, { x: location.x + halfSize, y: location.y }], layer),
        make(id(), 'line', [{ x: location.x, y: location.y - halfSize }, { x: location.x, y: location.y + halfSize }], layer),
      ];
    }
    case 'rectangle': {
      const corner = point(values.corner, 'Rectangle first corner');
      const length=Number(values.length),width=Number(values.width);
      if(!Number.isFinite(length)||Math.abs(length)<=1e-9)throw new Error('Rectangle length must be a non-zero finite distance.');
      if(!Number.isFinite(width)||Math.abs(width)<=1e-9)throw new Error('Rectangle width must be a non-zero finite distance.');
      return [make(id(), 'rect', [corner, { x: corner.x + length, y: corner.y + width }], layer, { closed: true })];
    }
    case 'multiline': {
      const start=point(values.start,'Multiline start'),end=point(values.end,'Multiline end'),spacing=number(values.spacing,'Multiline spacing');
      const count=Number(values.count),dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
      if(length<=1e-9)throw new Error('MLINE start and end points must be distinct.');
      if(!Number.isInteger(count)||count<2||count>32)throw new Error('MLINE count must be an integer from 2 to 32.');
      const nx=-dy/length,ny=dx/length;
      return Array.from({length:count},(_,index)=>{
        const offset=(index-(count-1)/2)*spacing;
        const a={x:start.x+nx*offset,y:start.y+ny*offset},b={x:end.x+nx*offset,y:end.y+ny*offset};
        return make(id(),'line',[a,b],layer);
      });
    }
    case 'donut': {
      const center=point(values.center,'Donut centre'),inner=number(values.inner,'Donut inner diameter')/2,outer=number(values.outer,'Donut outer diameter')/2;
      if(inner>=outer)throw new Error('DONUT outer diameter must be greater than its inner diameter.');
      return [
        make(id(),'circle',[center],layer,{radius:outer}),
        make(id(),'circle',[center],layer,{radius:inner}),
      ];
    }
    case 'slot': {
      const start=point(values.start,'Slot first centre'),end=point(values.end,'Slot second centre'),width=number(values.width,'Slot width');
      const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
      if(length<=1e-9)throw new Error('SLOT centre points must be distinct.');
      const radius=width/2,nx=-dy/length,ny=dx/length;
      const a={x:start.x+nx*radius,y:start.y+ny*radius},b={x:end.x+nx*radius,y:end.y+ny*radius};
      const c={x:end.x-nx*radius,y:end.y-ny*radius},d={x:start.x-nx*radius,y:start.y-ny*radius};
      return [make(id(),'polyline',[a,b,c,d],layer,{closed:true,bulges:[0,-1,0,-1]})];
    }
    case 'revisioncloud': {
      const first=point(values.first,'Revision cloud first corner'),opposite=point(values.opposite,'Revision cloud opposite corner');
      const left=Math.min(first.x,opposite.x),right=Math.max(first.x,opposite.x),bottom=Math.min(first.y,opposite.y),top=Math.max(first.y,opposite.y);
      const width=right-left,height=top-bottom;
      if(width<=1e-9||height<=1e-9)throw new Error('REVISION CLOUD requires a rectangle with non-zero width and height.');
      const targetArcDiameter=Math.min(width,height)/5;
      const segmentsFor=(length:number)=>Math.max(2,Math.min(200,Math.round(length/targetArcDiameter)));
      const corners:[DraftPoint,DraftPoint,DraftPoint,DraftPoint]=[{x:left,y:bottom},{x:right,y:bottom},{x:right,y:top},{x:left,y:top}];
      const vertices:DraftPoint[]=[];
      for(let side=0;side<4;side++){
        const start=corners[side],end=corners[(side+1)%4],count=segmentsFor(Math.hypot(end.x-start.x,end.y-start.y));
        for(let index=0;index<count;index++){
          const ratio=index/count;
          vertices.push({x:start.x+(end.x-start.x)*ratio,y:start.y+(end.y-start.y)*ratio});
        }
      }
      return [make(id(),'polyline',vertices,layer,{closed:true,bulges:vertices.map(()=>1)})];
    }
    case 'arc': {
      const a = point(values.start, 'Arc start'), b = point(values.through, 'Arc through'), c = point(values.end, 'Arc end');
      const arc = circumcircle(a, b, c);
      const bulge = Math.tan((arc.end - arc.start) / 4);
      return [make(id(), 'polyline', [a, c], layer, { bulges: [bulge] })];
    }
    case 'arc-sce': {
      return [arcFromCenterToEnd(id(),point(values.center,'Arc centre'),point(values.start,'Arc start'),point(values.end,'Arc end'),layer)];
    }
    case 'arc-cse': {
      return [arcFromCenterToEnd(id(),point(values.center,'Arc centre'),point(values.start,'Arc start'),point(values.end,'Arc end'),layer)];
    }
    case 'arc-sca': {
      const start=point(values.start,'Arc start'),center=point(values.center,'Arc centre'),angle=finiteNumber(values.angleDeg,'Arc included angle');
      return [arcFromCenterAndSweep(id(),center,start,angle*Math.PI/180,layer)];
    }
    case 'arc-csa': {
      const center=point(values.center,'Arc centre'),start=point(values.start,'Arc start'),angle=finiteNumber(values.angleDeg,'Arc included angle');
      return [arcFromCenterAndSweep(id(),center,start,angle*Math.PI/180,layer)];
    }
    case 'arc-scl': {
      const start=point(values.start,'Arc start'),center=point(values.center,'Arc centre'),length=number(values.length,'Arc length');
      const radius=Math.hypot(start.x-center.x,start.y-center.y);
      if(radius<=1e-9)throw new Error('Arc start and centre must be distinct.');
      return [arcFromCenterAndSweep(id(),center,start,length/radius,layer)];
    }
    case 'arc-csl': {
      const center=point(values.center,'Arc centre'),start=point(values.start,'Arc start'),length=number(values.length,'Arc length');
      const radius=Math.hypot(start.x-center.x,start.y-center.y);
      if(radius<=1e-9)throw new Error('Arc start and centre must be distinct.');
      return [arcFromCenterAndSweep(id(),center,start,length/radius,layer)];
    }
    case 'arc-sea': {
      return [arcFromStartEndAngle(id(),point(values.start,'Arc start'),point(values.end,'Arc end'),finiteNumber(values.angleDeg,'Arc included angle'),layer)];
    }
    case 'arc-ser': {
      return [arcFromStartEndRadius(id(),point(values.start,'Arc start'),point(values.end,'Arc end'),number(values.radius,'Arc radius'),point(values.sidePoint,'Arc centre side selection'),layer)];
    }
    case 'arc-sed': {
      return [arcFromStartEndDirection(id(),point(values.start,'Arc start'),point(values.end,'Arc end'),point(values.directionPoint,'Arc tangent direction'),layer)];
    }
    case 'polygon': {
      const sides = Number(values.sides);
      if (!Number.isInteger(sides) || sides < 3 || sides > 1000) throw new Error('Polygon sides must be an integer from 3 to 1000.');
      const center = point(values.center, 'Polygon centre'), radius = number(values.radius, 'Polygon radius');
      const mode = String(values.mode ?? 'INSCRIBED').toUpperCase();
      if (!['INSCRIBED', 'CIRCUMSCRIBED'].includes(mode)) throw new Error('Polygon mode must be INSCRIBED or CIRCUMSCRIBED.');
      const vertexRadius = mode === 'CIRCUMSCRIBED' ? radius / Math.cos(Math.PI / sides) : radius;
      const offset = mode === 'CIRCUMSCRIBED' ? -Math.PI / sides : 0;
      const vertices = Array.from({ length: sides }, (_, index) => {
        const angle = offset + index * 2 * Math.PI / sides;
        return { x: center.x + vertexRadius * Math.cos(angle), y: center.y + vertexRadius * Math.sin(angle) };
      });
      return [make(id(), 'polyline', vertices, layer, { closed: true })];
    }
    case 'ellipse': {
      const a = point(values.axisStart, 'Ellipse axis start'), b = point(values.axisEnd, 'Ellipse axis end');
      const minor = number(values.otherAxis, 'Ellipse other-axis radius');
      const major = Math.hypot(b.x - a.x, b.y - a.y) / 2;
      if (major <= 0 || minor > major) throw new Error('Ellipse minor radius must be positive and no greater than its major radius.');
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle = Math.atan2(b.y - a.y, b.x - a.x);
      const ellipse={center,majorRadius:major,minorRadius:minor,rotationRad:angle};
      const vertices = Array.from({ length: 192 }, (_, index) => {
        const t = index * 2 * Math.PI / 192, x = major * Math.cos(t), y = minor * Math.sin(t);
        return { x: center.x + x * Math.cos(angle) - y * Math.sin(angle), y: center.y + x * Math.sin(angle) + y * Math.cos(angle) };
      });
      return [make(id(), 'polyline', vertices, layer, { closed: true,ellipse })];
    }
    case 'ellipse-center': {
      const center=point(values.center,'Ellipse centre'),major=number(values.majorRadius,'Ellipse major radius'),minor=number(values.minorRadius,'Ellipse minor radius'),rotation=finiteNumber(values.rotationDeg,'Ellipse rotation')*Math.PI/180;
      if(minor>major)throw new Error('Ellipse minor radius cannot exceed its major radius.');
      const ellipse={center,majorRadius:major,minorRadius:minor,rotationRad:rotation};
      const vertices=Array.from({length:192},(_,index)=>{
        const t=index*2*Math.PI/192,x=major*Math.cos(t),y=minor*Math.sin(t);
        return {x:center.x+x*Math.cos(rotation)-y*Math.sin(rotation),y:center.y+x*Math.sin(rotation)+y*Math.cos(rotation)};
      });
      return [make(id(),'polyline',vertices,layer,{closed:true,ellipse})];
    }
    case 'ellipse-arc': {
      const a=point(values.axisStart,'Ellipse major-axis start'),b=point(values.axisEnd,'Ellipse major-axis end'),minor=number(values.otherAxis,'Ellipse minor radius');
      const major=Math.hypot(b.x-a.x,b.y-a.y)/2,center={x:(a.x+b.x)/2,y:(a.y+b.y)/2},rotation=Math.atan2(b.y-a.y,b.x-a.x);
      if(major<=0||minor>major)throw new Error('Ellipse minor radius must be positive and no greater than its major radius.');
      const start=finiteNumber(values.startAngleDeg,'Ellipse arc start angle')*Math.PI/180,end=finiteNumber(values.endAngleDeg,'Ellipse arc end angle')*Math.PI/180,sweep=end-start;
      if(Math.abs(sweep)<=1e-9||Math.abs(sweep)>=Math.PI*2-1e-9)throw new Error('Elliptical arc sweep must be non-zero and less than 360 degrees.');
      const count=Math.max(8,Math.ceil(Math.abs(sweep)/(Math.PI*2)*192));
      const vertices=Array.from({length:count+1},(_,index)=>{
        const t=start+sweep*index/count,x=major*Math.cos(t),y=minor*Math.sin(t);
        return {x:center.x+x*Math.cos(rotation)-y*Math.sin(rotation),y:center.y+x*Math.sin(rotation)+y*Math.cos(rotation)};
      });
      const ellipse={center,majorRadius:major,minorRadius:minor,rotationRad:rotation};
      return [make(id(),'polyline',vertices,layer,{closed:false,ellipse})];
    }
    case 'spline': {
      const vertices = [point(values.start, 'Spline start'), ...points(values.fit, 'Spline fit points')];
      return [make(id(), 'polyline', splineSamples(vertices, values.closed === true), layer, { closed: values.closed === true })];
    }
    case 'spline-cv': {
      const vertices=[point(values.start,'Spline first control vertex'),...points(values.controlPoints,'Spline control vertices')];
      return [make(id(),'polyline',controlSplineSamples(vertices,values.closed===true),layer,{closed:values.closed===true})];
    }
    case 'text': {
      const location=point(values.location,'Text insertion point'),height=number(values.height,'Text height');
      const content=String(values.content??'').trim(); if(!content) throw new Error('Text content cannot be empty.');
      return [make(id(),'line',[location,{x:location.x+0.0001,y:location.y}],layer,{annotation:{kind:'text',text:content,height}})];
    }
    case 'leader': {
      const arrow=point(values.arrow,'Leader arrow point'),landing=point(values.landing,'Leader landing point'),content=String(values.content??'').trim();
      const dx=landing.x-arrow.x,dy=landing.y-arrow.y,length=Math.hypot(dx,dy);
      if(!content||length<=1e-9) throw new Error('Leader needs distinct points and non-empty text.');
      const ux=dx/length,uy=dy/length,nx=-uy,ny=ux,arrowSize=dimensionStyle.arrowSize,base={x:arrow.x+ux*arrowSize,y:arrow.y+uy*arrowSize},wing=arrowSize*0.5;
      return [
        make(id(),'polyline',[arrow,landing],layer,{annotation:{kind:'leader',text:content,height:dimensionStyle.textHeight}}),
        make(id(),'line',[arrow,{x:base.x+nx*wing,y:base.y+ny*wing}],layer),
        make(id(),'line',[arrow,{x:base.x-nx*wing,y:base.y-ny*wing}],layer),
      ];
    }
    case 'dimlinear':
    case 'dimaligned': {
      const first=point(values.first,'First dimension point'),second=point(values.second,'Second dimension point'),location=point(values.location,'Dimension line location');
      const dx=second.x-first.x,dy=second.y-first.y,length=Math.hypot(dx,dy); if(length<=1e-9) throw new Error('Dimension points must be distinct.');
      let a:DraftPoint,b:DraftPoint;
      if(commandId.toLowerCase()==='dimlinear') {
        if(Math.abs(dx)>=Math.abs(dy)){a={x:first.x,y:location.y};b={x:second.x,y:location.y};}
        else {a={x:location.x,y:first.y};b={x:location.x,y:second.y};}
      } else {
        const nx=-dy/length,ny=dx/length,offset=(location.x-(first.x+second.x)/2)*nx+(location.y-(first.y+second.y)/2)*ny;
        a={x:first.x+nx*offset,y:first.y+ny*offset};b={x:second.x+nx*offset,y:second.y+ny*offset};
      }
      const label={x:(a.x+b.x)/2,y:(a.y+b.y)/2},dimensionLength=Math.hypot(b.x-a.x,b.y-a.y),ux=(b.x-a.x)/dimensionLength,uy=(b.y-a.y)/dimensionLength,nx=-uy,ny=ux,arrow=Math.min(dimensionStyle.arrowSize,dimensionLength/3),wing=arrow*0.35;
      const arrowLines:[[DraftPoint,DraftPoint],[DraftPoint,DraftPoint],[DraftPoint,DraftPoint],[DraftPoint,DraftPoint]]=[
        [a,{x:a.x+ux*arrow+nx*wing,y:a.y+uy*arrow+ny*wing}],[a,{x:a.x+ux*arrow-nx*wing,y:a.y+uy*arrow-ny*wing}],
        [b,{x:b.x-ux*arrow+nx*wing,y:b.y-uy*arrow+ny*wing}],[b,{x:b.x-ux*arrow-nx*wing,y:b.y-uy*arrow-ny*wing}],
      ];
      return [make(id(),'line',[first,a],layer),make(id(),'line',[second,b],layer),make(id(),'line',[a,b],layer),...arrowLines.map(points=>make(id(),'line',points,layer)),make(id(),'line',[label,{x:label.x+0.0001,y:label.y}],layer,{annotation:{kind:'dimension',text:length.toFixed(dimensionStyle.precision)+dimensionStyle.suffix,height:dimensionStyle.textHeight,rotation:Math.atan2(b.y-a.y,b.x-a.x)}})];
    }
    default:
      throw new Error('No OCCT geometry executor is registered for command: ' + commandId + '.');
  }
}
