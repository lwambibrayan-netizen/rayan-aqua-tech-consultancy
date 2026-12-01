export type SvgCadEntity={id:string;type:'line'|'polyline'|'rect'|'circle';points:Array<{x:number;y:number}>;radius?:number;closed?:boolean;layer:string};
export function importSvgWireframe(source:string,layer='0'):{entities:SvgCadEntity[];warnings:string[]} {
  const entities:SvgCadEntity[]=[];let index=0;const warnings:string[]=[];
  const attr=(tag:string,name:string)=>{const double=tag.match(new RegExp(name+'\\s*=\\s*\"([^\"]+)\"','i'));const single=tag.match(new RegExp(name+"\\s*=\\s*'([^']+)'",'i'));return double?.[1]??single?.[1]??'0';};
  const pointPairs=(value:string)=>value.trim().split(/[\s,]+/).filter(Boolean).map(Number);
  for(const match of source.matchAll(/<line\b[^>]*>/gi)){const t=match[0],v=[attr(t,'x1'),attr(t,'y1'),attr(t,'x2'),attr(t,'y2')].map(Number);if(v.every(Number.isFinite))entities.push({id:'svg-'+(++index),type:'line',points:[{x:v[0],y:v[1]},{x:v[2],y:v[3]}],layer});}
  for(const match of source.matchAll(/<rect\b[^>]*>/gi)){const t=match[0],x=Number(attr(t,'x')),y=Number(attr(t,'y')),w=Number(attr(t,'width')),h=Number(attr(t,'height'));if([x,y,w,h].every(Number.isFinite)&&w>0&&h>0)entities.push({id:'svg-'+(++index),type:'rect',points:[{x,y},{x:x+w,y:y+h}],layer});}
  for(const match of source.matchAll(/<circle\b[^>]*>/gi)){const t=match[0],cx=Number(attr(t,'cx')),cy=Number(attr(t,'cy')),r=Number(attr(t,'r'));if([cx,cy,r].every(Number.isFinite)&&r>0)entities.push({id:'svg-'+(++index),type:'circle',points:[{x:cx,y:cy}],radius:r,layer});}
  for(const match of source.matchAll(/<(polyline|polygon)\b[^>]*>/gi)){const t=match[0],values=pointPairs(attr(t,'points'));const points=[];for(let i=0;i+1<values.length;i+=2)points.push({x:values[i],y:values[i+1]});if(points.length>=2)entities.push({id:'svg-'+(++index),type:'polyline',points,closed:match[1].toLowerCase()==='polygon',layer});}
  for(const match of source.matchAll(/<path\b[^>]*>/gi)){
    const d=attr(match[0],'d');if(/[CcQqSsTtAa]/.test(d)){warnings.push('Skipped SVG path commands using curves/arcs; only straight M/L/H/V/Z paths are supported.');continue;}
    const tokens=d.match(/[MLHVZmlhvz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)||[];let i=0,x=0,y=0,sx=0,sy=0,points:Array<{x:number;y:number}>=[],closed=false,cmd='';
    while(i<tokens.length){if(/[MLHVZmlhvz]/.test(tokens[i]))cmd=tokens[i++];if(cmd==='Z'||cmd==='z'){closed=true;x=sx;y=sy;continue;}const relative=cmd===cmd.toLowerCase();const read=()=>Number(tokens[i++]);if(cmd==='M'||cmd==='m'||cmd==='L'||cmd==='l'){const nx=read(),ny=read();x=relative?x+nx:nx;y=relative?y+ny:ny;if(cmd==='M'||cmd==='m'){sx=x;sy=y;cmd=relative?'l':'L';}points.push({x,y});}else if(cmd==='H'||cmd==='h'){const nx=read();x=relative?x+nx:nx;points.push({x,y});}else if(cmd==='V'||cmd==='v'){const ny=read();y=relative?y+ny:ny;points.push({x,y});}else break;}
    if(points.length>=2)entities.push({id:'svg-'+(++index),type:'polyline',points,closed,layer});
  }
  if(!entities.length)warnings.push('No supported SVG drawing geometry was found.');
  warnings.push('SVG viewBox, CSS transforms, physical units and embedded fonts are not normalized. Confirm scale and coordinate orientation before engineering use.');
  return {entities,warnings};
}
