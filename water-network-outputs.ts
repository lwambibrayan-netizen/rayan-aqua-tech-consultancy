import type { WaterCadDocument, WaterCadComponent } from './water-cad';
import { buildPipeLongitudinalProfile } from './water-network-engineering';
import { buildTerrainAwarePipeProfile, type TerrainGrid } from './water-terrain-engineering';

const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const csv=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
const tag=(component:WaterCadComponent)=>component.properties.tag?.trim()||component.id;

/** Export chainage, surveyed ground, invert, crown and cover for every pipe. Missing levels remain blank. */
export function exportWaterProfilesCsv(document:WaterCadDocument,terrain?:TerrainGrid,spacingM=5):string {
  if(!document||!Array.isArray(document.components)) throw new Error('A valid water network is required for profile export.');
  if(!finite(spacingM)||spacingM<=0) throw new Error('Profile spacing must be a positive metre value.');
  const pipes=document.components.filter(component=>component.kind==='pipe');
  if(!pipes.length) throw new Error('Add at least one pipe before exporting longitudinal profiles.');
  const aligned=!!terrain&&document.horizontalUnits==='m'&&document.horizontalCrs===terrain.crs&&document.verticalDatum===terrain.verticalDatum;
  const rows=[['Pipe ID','Tag','Chainage (m)','Ground RL (m)','Invert RL (m)','Crown RL (m)','Cover (m)','Horizontal CRS','Vertical datum','Ground source']];
  for(const pipe of pipes){
    const profile=aligned&&terrain?buildTerrainAwarePipeProfile(pipe,terrain,spacingM):buildPipeLongitudinalProfile(pipe);
    for(const point of profile) rows.push([pipe.id,tag(pipe),point.chainageM.toFixed(3),point.groundLevelM?.toFixed(3)??'',point.invertLevelM?.toFixed(3)??'',point.crownLevelM?.toFixed(3)??'',point.coverDepthM?.toFixed(3)??'',document.horizontalCrs||'UNDECLARED',document.verticalDatum,aligned?'Aligned terrain grid':'Entered endpoint levels only']);
  }
  return rows.map(row=>row.map(csv).join(',')).join('\r\n');
}

/**
 * Produces a schematic axonometric network sheet. Missing Z is shown at a common
 * schematic plane and called out; it is never described as surveyed elevation.
 */
export function exportWaterIsometricSvg(document:WaterCadDocument,title='Water network isometric'):string {
  if(!document||!Array.isArray(document.components)) throw new Error('A valid water network is required for isometric export.');
  if(!document.components.length) throw new Error('Add network components before exporting an isometric.');
  const points=document.components.flatMap(component=>component.geometry);
  if(points.some(point=>!finite(point.x)||!finite(point.y)||(point.z!==undefined&&!finite(point.z)))) throw new Error('Isometric export found invalid plan or elevation coordinates.');
  const project=(point:{x:number;y:number;z?:number})=>({x:(point.x-point.y)*0.8660254,y:(point.x+point.y)*0.5-(point.z??0)});
  const projected=points.map(project);
  const minX=Math.min(...projected.map(p=>p.x)),maxX=Math.max(...projected.map(p=>p.x)),minY=Math.min(...projected.map(p=>p.y)),maxY=Math.max(...projected.map(p=>p.y));
  const scale=Math.min(900/Math.max(maxX-minX,1),520/Math.max(maxY-minY,1));
  const pos=(point:{x:number;y:number;z?:number})=>{const p=project(point);return{x:90+(p.x-minX)*scale,y:100+(maxY-p.y)*scale};};
  const componentIds=new Set(document.components.map(c=>c.id));
  if(componentIds.size!==document.components.length||document.components.some(c=>!c.id.trim())) throw new Error('Isometric export requires unique, non-empty component IDs.');
  const body:string[]=[];
  for(const component of document.components){
    if(component.geometry.length===0) continue;
    const coords=component.geometry.map(pos);
    const path=coords.map((p,i)=>(i?'L':'M')+' '+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' ');
    const isPipe=component.kind==='pipe';
    body.push('<path d="'+path+'" class="'+(isPipe?'pipe':'equipment')+'"/>');
    const p=coords[Math.floor(coords.length/2)];
    body.push('<text x="'+p.x+'" y="'+(p.y-8)+'" class="tag">'+esc(tag(component))+' · '+esc(component.kind.toUpperCase())+(isPipe?' DN'+esc(component.properties.nominalDiameterMm??'?'):'')+'</text>');
    if(component.geometry.some(point=>!finite(point.z))) body.push('<text x="'+p.x+'" y="'+(p.y+12)+'" class="missing">Z NOT SURVEYED</text>');
  }
  const missing=document.components.filter(c=>c.geometry.some(p=>!finite(p.z))).length;
  const height=Math.max(720,180+document.components.length*28);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="'+height+'" viewBox="0 0 1100 '+height+'" role="img" aria-label="'+esc(title)+'"><title>'+esc(title)+'</title><style>.pipe{fill:none;stroke:#087e8b;stroke-width:4;stroke-linejoin:round}.equipment{fill:none;stroke:#9a5b13;stroke-width:3;stroke-linejoin:round}.tag{font:12px sans-serif;fill:#172b4d}.missing{font:9px sans-serif;fill:#b42318}.note{font:11px sans-serif;fill:#475569}</style><rect width="100%" height="100%" fill="#fff"/><text x="24" y="32" font="bold 20px sans-serif" fill="#0f172a">'+esc(title)+'</text><text x="24" y="53" class="note">AXONOMETRIC SCHEMATIC · CRS '+esc(document.horizontalCrs||'UNDECLARED')+' · VERTICAL DATUM '+esc(document.verticalDatum||'UNDECLARED')+'</text><rect x="20" y="70" width="1060" height="'+(height-110)+'" fill="none" stroke="#cbd5e1"/>'+body.join('')+'<text x="24" y="'+(height-18)+'" class="note">'+missing+' component(s) contain unsurveyed Z coordinates. Missing Z is drawn on a schematic plane only; do not use this sheet for construction setting-out.</text></svg>';
}
