import {
  createPlotSettings,
  validatePlotRequest,
  validatePaperLayout,
  type CadPaperLayout,
  type CadPlotSettings,
  type CadXref,
  type CadPoint,
} from './occt-cad-document-services';

export type CadPlotHatch=Readonly<{pattern:'ANSI31'|'ANSI32'|'ANSI33'|'SOLID';scale:number;angle:number}>;
export type CadPlotEntity =
  | Readonly<{id:string;type:'line';points:readonly [CadPoint,CadPoint];layer:string;hatch?:CadPlotHatch}>
  | Readonly<{id:string;type:'polyline';points:readonly CadPoint[];closed?:boolean;bulges?:readonly number[];layer:string;hatch?:CadPlotHatch}>
  | Readonly<{id:string;type:'rect';points:readonly [CadPoint,CadPoint];layer:string;hatch?:CadPlotHatch}>
  | Readonly<{id:string;type:'circle';points:readonly [CadPoint];radius:number;layer:string;hatch?:CadPlotHatch}>
  | Readonly<{id:string;type:'text';points:readonly [CadPoint];text:string;height:number;rotationDeg?:number;layer:string;hatch?:CadPlotHatch}>;
export type CadPlotLayerStyle = Readonly<{visible?:boolean;plot?:boolean;color?:string;lineWeightMm?:number;lineType?:'CONTINUOUS'|'DASHED'|'CENTER'|'HIDDEN'|'PHANTOM';transparency?:number}>;
export type CadPlotLayerMap = Readonly<Record<string,CadPlotLayerStyle>>;
const finite=(n:number)=>Number.isFinite(n);
const esc=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fmt=(n:number)=>Number(n.toFixed(5)).toString();
function paperPoint(layout:CadPaperLayout,v:CadPaperLayout['viewports'][number],p:CadPoint):CadPoint{
 const angle=v.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),scale=1000/v.scale;
 const dx=p.x-v.center.x,dy=p.y-v.center.y;
 return{x:v.xMm+v.widthMm/2+scale*(dx*c-dy*s),y:v.yMm+v.heightMm/2-scale*(dx*s+dy*c)};
}
function sampleCadPolyline(entity:Extract<CadPlotEntity,{type:'polyline'}>):CadPoint[]{
 const points=entity.points;if(points.length<2)return points.map(point=>({...point}));
 const result:CadPoint[]=[],segments=entity.closed?points.length:points.length-1;
 for(let index=0;index<segments;index++){
  const a=points[index],b=points[(index+1)%points.length],bulge=entity.bulges?.[index]??0;
  if(index===0)result.push({...a});
  if(!Number.isFinite(bulge)||Math.abs(bulge)<1e-12){result.push({...b});continue;}
  const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy);
  if(chord<1e-12){result.push({...b});continue;}
  const offset=chord*(1-bulge*bulge)/(4*bulge),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const center={x:mid.x-(dy/chord)*offset,y:mid.y+(dx/chord)*offset};
  const radius=chord*(1+bulge*bulge)/(4*Math.abs(bulge)),start=Math.atan2(a.y-center.y,a.x-center.x),sweep=4*Math.atan(bulge);
  const steps=Math.max(4,Math.ceil(Math.abs(sweep)/(Math.PI/36)));
  for(let step=1;step<=steps;step++){const angle=start+sweep*step/steps;result.push({x:center.x+radius*Math.cos(angle),y:center.y+radius*Math.sin(angle)});}
 }
 return result;
}
function visibleEntity(entity:CadPlotEntity,layers:CadPlotLayerMap):boolean{
 const style=layers[entity.layer];return style?.visible!==false&&style?.plot!==false;
}
function entityColor(layout:CadPaperLayout,entity:CadPlotEntity,layers:CadPlotLayerMap,settings:CadPlotSettings):string{
 const source=layers[entity.layer]?.color||'#152c3a',table=(layout.plotStyleTable||'').toLowerCase();
 if(settings.monochrome||table==='monochrome.ctb')return '#000000';
 if(table==='grayscale.ctb'||table==='screening-50.ctb'){
  const match=source.match(/[0-9a-f]{2}/gi)||['15','2c','3a'],gray=Math.round((parseInt(match[0],16)*0.2126+parseInt(match[1],16)*0.7152+parseInt(match[2],16)*0.0722)*(table==='screening-50.ctb'?0.5:1));
  const channel=gray.toString(16).padStart(2,'0');return '#'+channel+channel+channel;
 }
 return source;
}
function svgEntity(entity:CadPlotEntity,layout:CadPaperLayout,v:CadPaperLayout['viewports'][number],layers:CadPlotLayerMap,settings:CadPlotSettings):string{
 const modelPoints=entity.type==='polyline'?sampleCadPolyline(entity):entity.points;
 const pts=modelPoints.map(p=>paperPoint(layout,v,p)),color=entityColor(layout,entity,layers,settings);
 const weight=settings.lineweights?(layers[entity.layer]?.lineWeightMm??0.18):0.18,lineType=layers[entity.layer]?.lineType??'CONTINUOUS',dash:Record<string,string>={DASHED:'3 1.5',CENTER:'6 1.5 1 1.5',HIDDEN:'1.5 1.5',PHANTOM:'6 1.5 1 1.5 1 1.5'},opacity=Math.max(0,Math.min(1,1-(layers[entity.layer]?.transparency??0)/100));
 const common=`fill="none" stroke="${color}" stroke-opacity="${fmt(opacity)}" stroke-width="${fmt(weight)}"${dash[lineType]?` stroke-dasharray="${dash[lineType]}"`:''} vector-effect="none"`;
 let hatchFill='';
 if(entity.hatch&&entity.type!=='line'&&entity.type!=='text'&&(entity.type!=='polyline'||entity.closed)){
  let boundary='';
  if(entity.type==='circle')boundary=`<circle cx="${fmt(pts[0].x)}" cy="${fmt(pts[0].y)}" r="${fmt(entity.radius*1000/v.scale)}"/>`;
  else if(entity.type==='rect'){const model=[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}],corners=model.map(point=>paperPoint(layout,v,point));boundary=`<path d="M ${corners.map(p=>fmt(p.x)+' '+fmt(p.y)).join(' L ')} Z"/>`;}
  else if(pts.length>=3)boundary=`<path d="M ${pts.map(p=>fmt(p.x)+' '+fmt(p.y)).join(' L ')} Z"/>`;
  const opacity=Math.max(0,Math.min(1,1-(layers[entity.layer]?.transparency??0)/100));
  if(entity.hatch.pattern==='SOLID')hatchFill=boundary.replace('/>',` fill="${color}" fill-opacity="${fmt(0.28*opacity)}" stroke="none"/>`);
  else if(boundary){
   const id='hatch-'+entity.id+'-'+v.id.replace(/[^a-zA-Z0-9_-]/g,'-'),spacing=fmt(Math.max(1,Math.min(30,entity.hatch.scale*5*1000/v.scale))),angle=fmt(-(entity.hatch.angle+v.rotationDeg));
   const lines=entity.hatch.pattern==='ANSI31'?`M 0 0 L ${spacing} ${spacing}`:entity.hatch.pattern==='ANSI32'?`M 0 0 L ${spacing} ${spacing} M 0 ${spacing} L ${spacing} 0`:`M 0 0 L ${spacing} ${spacing} M 0 ${spacing} L ${spacing} 0 M ${fmt(Number(spacing)/2)} 0 L ${fmt(Number(spacing)/2)} ${spacing}`;
   hatchFill=`<defs><pattern id="${id}" width="${spacing}" height="${spacing}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path d="${lines}" fill="none" stroke="${color}" stroke-width="${fmt(Math.max(0.15,weight*0.6))}"/></pattern></defs>`+boundary.replace('/>',` fill="url(#${id})" fill-opacity="${fmt(opacity)}" stroke="none"/>`);
  }
 }
 if(entity.type==='line')return `<path ${common} d="M ${fmt(pts[0].x)} ${fmt(pts[0].y)} L ${fmt(pts[1].x)} ${fmt(pts[1].y)}"/>`;
 if(entity.type==='rect'){
  const model=[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}],corners=model.map(point=>paperPoint(layout,v,point));
  return hatchFill+`<path ${common} d="M ${corners.map(p=>fmt(p.x)+' '+fmt(p.y)).join(' L ')} Z"/>`;
 }
 if(entity.type==='circle'){const center=pts[0],radius=entity.radius*1000/v.scale;return hatchFill+`<circle ${common} cx="${fmt(center.x)}" cy="${fmt(center.y)}" r="${fmt(radius)}"/>`;}
 if(entity.type==='text'){const p=pts[0],height=entity.height*1000/v.scale,rotation=(entity.rotationDeg??0)+v.rotationDeg;return `<text x="${fmt(p.x)}" y="${fmt(p.y)}" font-size="${fmt(height)}" fill="${color}" transform="rotate(${fmt(-rotation)} ${fmt(p.x)} ${fmt(p.y)})">${esc(entity.text)}</text>`;}
 if(pts.length<2)return '';
 return hatchFill+`<path ${common} d="M ${pts.map(p=>fmt(p.x)+' '+fmt(p.y)).join(' L ')}${entity.closed?' Z':''}"/>`;
}
export function createDefaultCadPaperLayout(id='layout-model',name='Model layout',sheet:'A4'|'A3'|'A2'|'A1'|'A0'='A3'):CadPaperLayout{
 const sizes={A4:[297,210],A3:[420,297],A2:[594,420],A1:[841,594],A0:[1189,841]} as const;
 const [widthMm,heightMm]=sizes[sheet];
 return{id,name,sheet,orientation:'landscape',widthMm,heightMm,marginMm:10,viewports:[{id:id+'-viewport-1',name:'Model viewport',xMm:20,yMm:20,widthMm:widthMm-40,heightMm:heightMm-40,center:{x:0,y:0},scale:100,rotationDeg:0,locked:true,visible:true}]};
}
export function createDefaultCadPlotSettings(layout:CadPaperLayout,device:'PDF'|'SVG'='PDF'):CadPlotSettings{
 return createPlotSettings(layout,device,{lineweights:true,monochrome:false,fitToPage:false});
}
export function transformCadXrefEntities(xref:CadXref,entities:readonly CadPlotEntity[]):CadPlotEntity[]{
 if(![xref.insertion.x,xref.insertion.y,xref.scale.x,xref.scale.y,xref.rotationDeg].every(finite)||xref.scale.x===0||xref.scale.y===0)throw new Error('External reference transform is invalid.');
 const angle=xref.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const transform=(p:CadPoint):CadPoint=>{const x=p.x*xref.scale.x,y=p.y*xref.scale.y;return{x:xref.insertion.x+x*c-y*s,y:xref.insertion.y+x*s+y*c};};
 return entities.map((entity,index)=>{
  const id=xref.id+':'+entity.id+':'+index;
  if(entity.type==='circle'){
   const points=entity.points.map(transform);
   return{...entity,id,points:[points[0]],radius:entity.radius*Math.sqrt(Math.abs(xref.scale.x*xref.scale.y))};
  }
  if(entity.type==='polyline'&&entity.bulges?.some(value=>Math.abs(value)>1e-12)){
   const nonUniform=Math.abs(Math.abs(xref.scale.x)-Math.abs(xref.scale.y))>1e-9;
   if(nonUniform)return{...entity,id,points:sampleCadPolyline(entity).map(transform),bulges:undefined};
   return{...entity,id,points:entity.points.map(transform),bulges:entity.bulges.map(value=>xref.scale.x*xref.scale.y<0?-value:value)};
  }
  return{...entity,id,points:entity.points.map(transform)} as CadPlotEntity;
 });
}
export function renderCadLayoutSvg(layout:CadPaperLayout,entities:readonly CadPlotEntity[],settings:CadPlotSettings,layers:CadPlotLayerMap={}):string{
 const errors=[...validatePaperLayout(layout),...validatePlotRequest(layout,settings)];
 if(errors.length)throw new Error(errors.join(' '));
 const body:string[]=[`<rect x="0" y="0" width="${fmt(layout.widthMm)}" height="${fmt(layout.heightMm)}" fill="#fff"/>`];
 body.push(`<rect x="${fmt(layout.marginMm)}" y="${fmt(layout.marginMm)}" width="${fmt(layout.widthMm-2*layout.marginMm)}" height="${fmt(layout.heightMm-2*layout.marginMm)}" fill="none" stroke="#777" stroke-width="0.2"/>`);
 layout.viewports.filter(v=>v.visible).forEach((v,index)=>{
  body.push(`<defs><clipPath id="vp-${index}"><rect x="${fmt(v.xMm)}" y="${fmt(v.yMm)}" width="${fmt(v.widthMm)}" height="${fmt(v.heightMm)}"/></clipPath></defs>`);
  body.push(`<g clip-path="url(#vp-${index})">`);
  for(const entity of entities)if(visibleEntity(entity,layers))body.push(svgEntity(entity,layout,v,layers,settings));
  body.push('</g>');
  body.push(`<rect x="${fmt(v.xMm)}" y="${fmt(v.yMm)}" width="${fmt(v.widthMm)}" height="${fmt(v.heightMm)}" fill="none" stroke="#444" stroke-width="0.25"/>`);
 });
 body.push(`<text x="${fmt(layout.marginMm)}" y="${fmt(layout.heightMm-layout.marginMm/2)}" font-size="3" fill="#555">${esc(layout.name)}</text>`);
 if(layout.titleBlock){
  const x=layout.widthMm-layout.marginMm-100,y=layout.heightMm-layout.marginMm-24,t=layout.titleBlock;
  body.push('<g fill="none" stroke="#555" stroke-width="0.25"><rect x="'+fmt(x)+'" y="'+fmt(y)+'" width="100" height="24"/></g>');
  body.push('<g fill="#222" font-size="2.5"><text x="'+fmt(x+2)+'" y="'+fmt(y+5)+'">'+esc(t.title)+'</text><text x="'+fmt(x+2)+'" y="'+fmt(y+10)+'">'+esc(t.project)+'</text><text x="'+fmt(x+2)+'" y="'+fmt(y+15)+'">'+esc(t.drawingNumber)+' · Rev '+esc(t.revision)+'</text><text x="'+fmt(x+2)+'" y="'+fmt(y+20)+'">Drawn by: '+esc(t.drawnBy)+'</text></g>');
 }
 return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(layout.widthMm)}mm" height="${fmt(layout.heightMm)}mm" viewBox="0 0 ${fmt(layout.widthMm)} ${fmt(layout.heightMm)}">${body.join('')}</svg>`;
}
function pdfEscape(value:string):string{return value.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');}
function pdfPathPoint(p:CadPoint,heightPt:number):string{return fmt(p.x*72/25.4)+' '+fmt(heightPt-p.y*72/25.4);}
function pdfHatchOperations(entity:CadPlotEntity,layout:CadPaperLayout,v:CadPaperLayout['viewports'][number],pageH:number,color:string,weight:number):string[]{
 if(!entity.hatch||entity.type==='line'||entity.type==='text'||(entity.type==='polyline'&&!entity.closed))return [];
 let path='',bounds:CadPoint[]=[];
 if(entity.type==='circle'){
  const center=paperPoint(layout,v,entity.points[0]),cx=center.x*72/25.4,cy=pageH-center.y*72/25.4,r=entity.radius*1000/v.scale*72/25.4,k=r*0.5522847498;
  path=`${fmt(cx+r)} ${fmt(cy)} m ${fmt(cx+r)} ${fmt(cy+k)} ${fmt(cx+k)} ${fmt(cy+r)} ${fmt(cx)} ${fmt(cy+r)} c ${fmt(cx-k)} ${fmt(cy+r)} ${fmt(cx-r)} ${fmt(cy+k)} ${fmt(cx-r)} ${fmt(cy)} c ${fmt(cx-r)} ${fmt(cy-k)} ${fmt(cx-k)} ${fmt(cy-r)} ${fmt(cx)} ${fmt(cy-r)} c ${fmt(cx+k)} ${fmt(cy-r)} ${fmt(cx+r)} ${fmt(cy-k)} ${fmt(cx+r)} ${fmt(cy)} c h`;
  bounds=[{x:cx-r,y:cy-r},{x:cx+r,y:cy+r}];
 }else{
  const model:readonly CadPoint[]=entity.type==='rect'?[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}]:sampleCadPolyline(entity);
  bounds=model.map(point=>{const paper=paperPoint(layout,v,point);return{x:paper.x*72/25.4,y:pageH-paper.y*72/25.4};});
  if(bounds.length<3)return [];
  path=pdfPathPoint(model[0],pageH);
  path=bounds[0].x+' '+bounds[0].y+' m '+bounds.slice(1).map(point=>fmt(point.x)+' '+fmt(point.y)+' l').join(' ')+' h';
 }
 if(entity.hatch.pattern==='SOLID')return ['q '+color+' rg '+path+' f Q'];
 const minX=Math.min(...bounds.map(point=>point.x)),maxX=Math.max(...bounds.map(point=>point.x)),minY=Math.min(...bounds.map(point=>point.y)),maxY=Math.max(...bounds.map(point=>point.y));
 const center={x:(minX+maxX)/2,y:(minY+maxY)/2},diag=Math.hypot(maxX-minX,maxY-minY)*2,spacing=Math.max(1,Math.min(30,entity.hatch.scale*5*1000/v.scale))*72/25.4;
 const base=(entity.hatch.angle+v.rotationDeg)*Math.PI/180,families=entity.hatch.pattern==='ANSI31'?[base]:entity.hatch.pattern==='ANSI32'?[base,base+Math.PI/2]:[base,base+Math.PI/3,base+2*Math.PI/3];
 const commands=['q',path+' W n',color+' RG '+fmt(Math.max(0.15,weight*0.6)*72/25.4)+' w','[] 0 d'];
 for(const angle of families){const dx=Math.cos(angle),dy=Math.sin(angle),nx=-dy,ny=dx,projections=bounds.map(point=>(point.x-center.x)*nx+(point.y-center.y)*ny),low=Math.min(...projections)-spacing,high=Math.max(...projections)+spacing;for(let offset=low;offset<=high;offset+=spacing){const a={x:center.x+nx*offset-dx*diag,y:center.y+ny*offset-dy*diag},b={x:center.x+nx*offset+dx*diag,y:center.y+ny*offset+dy*diag};commands.push(fmt(a.x)+' '+fmt(a.y)+' m '+fmt(b.x)+' '+fmt(b.y)+' l');}}
 commands.push('S','Q');return commands;
}
export function renderCadLayoutPdf(layout:CadPaperLayout,entities:readonly CadPlotEntity[],settings:CadPlotSettings,layers:CadPlotLayerMap={}):Uint8Array{
 const errors=[...validatePaperLayout(layout),...validatePlotRequest(layout,settings)];if(errors.length)throw new Error(errors.join(' '));
 const pageW=layout.widthMm*72/25.4,pageH=layout.heightMm*72/25.4,ops:string[]=['1 J 1 j'];
 const rect=(x:number,y:number,w:number,h:number)=>`${fmt(x*72/25.4)} ${fmt(pageH-(y+h)*72/25.4)} ${fmt(w*72/25.4)} ${fmt(h*72/25.4)} re S`;
 ops.push('0.4 w 0.35 G',rect(layout.marginMm,layout.marginMm,layout.widthMm-2*layout.marginMm,layout.heightMm-2*layout.marginMm));
 layout.viewports.filter(v=>v.visible).forEach(v=>{
  const left=v.xMm*72/25.4,bottom=pageH-(v.yMm+v.heightMm)*72/25.4,w=v.widthMm*72/25.4,h=v.heightMm*72/25.4;
  ops.push('q',`${fmt(left)} ${fmt(bottom)} ${fmt(w)} ${fmt(h)} re W n`);
  for(const entity of entities){
   if(!visibleEntity(entity,layers))continue;
   const plotPoints=entity.type==='polyline'?sampleCadPolyline(entity):entity.points;
   const p=plotPoints.map(point=>paperPoint(layout,v,point));
   const color=entityColor(layout,entity,layers,settings).match(/[0-9a-f]{2}/gi)!.slice(0,3).map(x=>fmt(parseInt(x,16)/255)).join(' ');
   const lw=settings.lineweights?(layers[entity.layer]?.lineWeightMm??0.18):0.18;
   ops.push(...pdfHatchOperations(entity,layout,v,pageH,color,lw));
   const dash:Record<string,number[]>={DASHED:[3,1.5],CENTER:[6,1.5,1,1.5],HIDDEN:[1.5,1.5],PHANTOM:[6,1.5,1,1.5,1,1.5]},dashValues=dash[layers[entity.layer]?.lineType??'CONTINUOUS']??[];
   ops.push(`${color} RG ${fmt(lw*72/25.4)} w`,dashValues.length?'['+dashValues.map(value=>fmt(value*72/25.4)).join(' ')+'] 0 d':'[] 0 d');
   if(entity.type==='line')ops.push(pdfPathPoint(p[0],pageH)+' m '+pdfPathPoint(p[1],pageH)+' l S');
    else if(entity.type==='rect'){
     const model=[entity.points[0],{x:entity.points[1].x,y:entity.points[0].y},entity.points[1],{x:entity.points[0].x,y:entity.points[1].y}],corners=model.map(point=>paperPoint(layout,v,point));
     ops.push(pdfPathPoint(corners[0],pageH)+' m '+corners.slice(1).map(point=>pdfPathPoint(point,pageH)+' l').join(' ')+' h S');
    }
   else if(entity.type==='circle'){
    const cx=p[0].x*72/25.4,cy=pageH-p[0].y*72/25.4,r=entity.radius*1000/v.scale*72/25.4,k=r*0.5522847498;
    ops.push(`${fmt(cx+r)} ${fmt(cy)} m ${fmt(cx+r)} ${fmt(cy+k)} ${fmt(cx+k)} ${fmt(cy+r)} ${fmt(cx)} ${fmt(cy+r)} c ${fmt(cx-k)} ${fmt(cy+r)} ${fmt(cx-r)} ${fmt(cy+k)} ${fmt(cx-r)} ${fmt(cy)} c ${fmt(cx-r)} ${fmt(cy-k)} ${fmt(cx-k)} ${fmt(cy-r)} ${fmt(cx)} ${fmt(cy-r)} c ${fmt(cx+k)} ${fmt(cy-r)} ${fmt(cx+r)} ${fmt(cy-k)} ${fmt(cx+r)} ${fmt(cy)} c S`);
   }else if(entity.type==='text'){
    const height=entity.height*1000/v.scale*72/25.4;
    const angle=-((entity.rotationDeg??0)+v.rotationDeg)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),x=fmt(p[0].x*72/25.4),y=fmt(pageH-p[0].y*72/25.4);
    ops.push(`BT /F1 ${fmt(height)} Tf ${fmt(c)} ${fmt(s)} ${fmt(-s)} ${fmt(c)} ${x} ${y} Tm (${pdfEscape(entity.text)}) Tj ET`);
   }else if(p.length>=2){ops.push(pdfPathPoint(p[0],pageH)+' m '+p.slice(1).map(q=>pdfPathPoint(q,pageH)+' l').join(' ')+(entity.closed?' h':'')+' S');}
  }
  ops.push('Q');
  ops.push('0.25 w 0.2 G',`${fmt(v.xMm*72/25.4)} ${fmt(pageH-(v.yMm+v.heightMm)*72/25.4)} ${fmt(v.widthMm*72/25.4)} ${fmt(v.heightMm*72/25.4)} re S`);
 });
 ops.push('BT /F1 8 Tf '+fmt(layout.marginMm*72/25.4)+' '+fmt(layout.marginMm*72/25.4)+' Td ('+pdfEscape(layout.name)+') Tj ET');
 if(layout.titleBlock){
  const t=layout.titleBlock,x=layout.widthMm-layout.marginMm-100,y=layout.heightMm-layout.marginMm-24;
  ops.push('0.25 w 0.3 G '+fmt(x*72/25.4)+' '+fmt(pageH-(y+24)*72/25.4)+' '+fmt(100*72/25.4)+' '+fmt(24*72/25.4)+' re S');
  const fields=[t.title,t.project,t.drawingNumber+' · Rev '+t.revision,'Drawn by: '+t.drawnBy];
  fields.forEach((value,index)=>ops.push('BT /F1 7 Tf '+fmt((x+2)*72/25.4)+' '+fmt(pageH-(y+5+index*5)*72/25.4)+' Td ('+pdfEscape(value)+') Tj ET'));
 }
 const stream=ops.join('\n'),objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
  `<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}\nendstream`,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
 ];
 let pdf='%PDF-1.4\n',offsets=[0];
 objects.forEach((object,index)=>{offsets.push(new TextEncoder().encode(pdf).length);pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';});
 const xrefOffset=new TextEncoder().encode(pdf).length;
 pdf+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
 pdf+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xrefOffset+'\n%%EOF';
 return new TextEncoder().encode(pdf);
}
