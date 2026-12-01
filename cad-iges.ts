export type IgesPoint={x:number;y:number;z:number};
export type IgesEntity={id:string;type:'line'|'polyline'|'circle';points:Array<{x:number;y:number}>;radius?:number;layer:string};
export type IgesImportResult={entities:IgesEntity[];unsupportedTypes:number[];warnings:string[]};
const num=(value:string)=>Number(value.trim());
const parseParams=(value:string)=>value.split(/[;,]/).map(item=>item.trim()).filter(Boolean);
export function importIgesWireframe(source:string,layer='0'):IgesImportResult {
  const records=source.replace(/\r/g,'').split('\n').filter(line=>line.length>=73);
  const directory=records.filter(line=>line[72]==='D');
  const parameterRecords=new Map<number,string[]>();
  for(const line of records.filter(line=>line[72]==='P')) {
    const pointer=num(line.slice(73,80));
    if(!Number.isFinite(pointer))continue;
    parameterRecords.set(pointer,[...(parameterRecords.get(pointer)||[]),line.slice(0,64).trim()]);
  }
  const entities:IgesEntity[]=[],unsupported=new Set<number>(),warnings:string[]=[];
  let index=0;
  for(let i=0;i+1<directory.length;i+=2) {
    const type=num(directory[i].slice(0,8)),pointer=num(directory[i].slice(8,16));
    if(!Number.isFinite(type)||!Number.isFinite(pointer))continue;
    const data=(parameterRecords.get(pointer)||[]).join('').replace(/\s+/g,'');
    const values=parseParams(data);
    const coords=values.slice(1).map(num);
    const id='iges-'+(++index);
    if(type===110&&coords.length>=6&&coords.slice(0,6).every(Number.isFinite)) {
      entities.push({id,type:'line',points:[{x:coords[0],y:coords[1]},{x:coords[3],y:coords[4]}],layer});
    } else if(type===116&&coords.length>=3&&coords.slice(0,3).every(Number.isFinite)) {
      entities.push({id,type:'circle',points:[{x:coords[0],y:coords[1]}],radius:0.025,layer});
    } else if(type===100&&coords.length>=7&&coords.slice(0,7).every(Number.isFinite)) {
      const [z,cx,cy,sx,sy,ex,ey]=coords;
      if(Math.abs(z)>1e-8){unsupported.add(type);continue;}
      const start=Math.atan2(sy-cy,sx-cx),end=Math.atan2(ey-cy,ex-cx),radius=Math.hypot(sx-cx,sy-cy);
      let sweep=end-start;while(sweep<=0)sweep+=Math.PI*2;
      const points=Array.from({length:33},(_,j)=>{const a=start+sweep*j/32;return{x:cx+radius*Math.cos(a),y:cy+radius*Math.sin(a)};});
      entities.push({id,type:'polyline',points,layer});
    } else unsupported.add(type);
  }
  if(!entities.length)warnings.push('No supported planar IGES entities were found. This importer currently supports planar line (110), point (116) and circular arc (100) wireframe entities only.');
  if(unsupported.size)warnings.push('Skipped unsupported IGES entity types: '+[...unsupported].sort((a,b)=>a-b).join(', ')+'. 3D solids, surfaces, splines and advanced annotations require a TKDEIGES-enabled OpenCascade build.');
  warnings.push('IGES unit metadata is not converted automatically. Confirm source units and scale the imported geometry before engineering use.');
  return {entities,unsupportedTypes:[...unsupported].sort((a,b)=>a-b),warnings};
}
export function exportIgesWireframe(entities:Array<{id:string;type:'line'|'polyline'|'rect'|'circle';points:Array<{x:number;y:number}>;radius?:number;closed?:boolean}>):string {
  if(!entities.length)throw new Error('There are no drawing entities to export to IGES.');
  const records:string[]=[];let sequence=1,pointer=1;
  const push=(data:string,section:string)=>records.push(data.padEnd(72,' ').slice(0,72)+section+String(sequence++).padStart(7,' '));
  push('RayanAqua Tech Consultancy planar wireframe IGES export','S');
  push('1H,,1H;,','G');
  const parameterLines:Array<{text:string;de:number}>=[];
  const addLine=(a:{x:number;y:number},b:{x:number;y:number})=>{
    const de=pointer++,type=110,param='110,'+a.x+','+a.y+',0,'+b.x+','+b.y+',0;';
    const first=String(type).padStart(8,' ')+String(de).padStart(8,' ')+String(0).padStart(8,' ')+String(0).padStart(8,' ')+String(0).padStart(8,' ')+String(0).padStart(8,' ')+String(0).padStart(8,' ')+String(0).padStart(8,' ');
    const second=String(0).padStart(8,' ')+String(0).padStart(8,' ')+String(1).padStart(8,' ')+String(0).padStart(8,' ')+''.padStart(32,' ')+('RA'+String(de)).padEnd(8,' ').slice(0,8)+String(0).padStart(8,' ');
    push(first,'D');push(second,'D');parameterLines.push({text:param,de});
  };
  for(const entity of entities){
    if(entity.type==='line'&&entity.points.length>=2)addLine(entity.points[0],entity.points[1]);
    else if(entity.type==='circle'&&entity.points[0]&&entity.radius){
      const center=entity.points[0],radius=entity.radius;
      const points=Array.from({length:65},(_,i)=>({x:center.x+radius*Math.cos(i/64*Math.PI*2),y:center.y+radius*Math.sin(i/64*Math.PI*2)}));
      for(let i=1;i<points.length;i++)addLine(points[i-1],points[i]);
    } else {
      const points=entity.type==='rect'&&entity.points.length>=2?[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y},entity.points[0]]:entity.points;
      for(let i=1;i<points.length;i++)addLine(points[i-1],points[i]);
      if(entity.closed&&points.length>2&&Math.hypot(points[0].x-points[points.length-1].x,points[0].y-points[points.length-1].y)>1e-8)addLine(points[points.length-1],points[0]);
    }
  }
  for(const item of parameterLines){records.push(item.text.padEnd(64,' ').slice(0,64)+String(sequence++).padStart(8,' ')+'P'+String(item.de).padStart(7,' '));}
  push('S'+String(1).padStart(7,' ')+'G'+String(1).padStart(7,' ')+'D'+String(pointer-1).padStart(7,' ')+'P'+String(parameterLines.length).padStart(7,' '),'T');
  return records.join('\n')+'\n';
}
