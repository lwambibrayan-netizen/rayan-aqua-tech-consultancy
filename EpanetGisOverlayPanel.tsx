import { useMemo, useState } from 'react';
import { createWaterComponent, type WaterCadDocument } from './water-cad';
import { epanetSimulationToHydraulicSeries } from './water-epanet-bridge';
import { buildEngineeringOverlayTimeline } from './water-engineering-integration';
import type { HydraulicOverlayMetric } from './water-hydraulic-overlays';
import type { EpanetIdMap } from './water-network-engineering';
type Props={simulation:any;network:any;idMap?:EpanetIdMap[]};
const metrics:HydraulicOverlayMetric[]=['pressureM','flowLps','velocityMs','headlossM'];
const title:Record<HydraulicOverlayMetric,string>={pressureM:'Pressure (m)',flowLps:'Flow (L/s)',velocityMs:'Velocity (m/s)',headlossM:'Headloss (m)'};
const style:React.CSSProperties={border:'1px solid #dce7e2',borderRadius:12,padding:14,background:'#fff',marginTop:12};
function makeDocument(network:any,idMap:EpanetIdMap[]):WaterCadDocument {
 const map=new Map(idMap.map(item=>[item.epanetId,item]));const components:any[]=[];
 (network.nodes??[]).forEach((node:any)=>{const mapping=map.get(node.id)??{epanetId:node.id,cadId:node.id,kind:'node' as const};if(mapping.kind!=='node')return;
  const kind=node.kind==='R'?'reservoir':node.kind==='T'?'tank':'junction';const geo=network.geo?.nodes?.[node.id];const x=Array.isArray(geo)?Number(geo[0]):Number(node.x);const y=Array.isArray(geo)?Number(geo[1]):Number(node.y);
  const component=createWaterComponent(kind,mapping.cadId,Number.isFinite(x)?x:0,Number.isFinite(y)?y:0);component.properties.hydraulicElevationM=Number(node.elevation)||0;components.push(component);
 });
 (network.links??[]).forEach((link:any)=>{const mapping=map.get(link.id)??{epanetId:link.id,cadId:link.id,kind:'link' as const};if(mapping.kind!=='link')return;
  const a=(network.nodes??[]).find((node:any)=>node.id===link.from),b=(network.nodes??[]).find((node:any)=>node.id===link.to);if(!a||!b)return;
  const point=(node:any)=>{const geo=network.geo?.nodes?.[node.id];return Array.isArray(geo)?{x:Number(geo[0]),y:Number(geo[1])}:{x:Number(node.x),y:Number(node.y)};};
  const start=point(a),end=point(b);const component=createWaterComponent(link.kind,mapping.cadId,start.x,start.y);const route=network.geo?.routes?.[link.id];
  component.geometry=Array.isArray(route)&&route.length>=2?route.map((point:number[])=>({x:Number(point[0]),y:Number(point[1])})):[start,end];
  component.properties.velocityMinMs=network.settings?.minVelocity;component.properties.velocityMaxMs=network.settings?.maxVelocity;components.push(component);
 });
 return {schemaVersion:1,units:'m',verticalDatum:'EPANET model datum',horizontalCrs:network.geo?.crs,horizontalUnits:network.geo?.crs?.toUpperCase().includes('4326')?'unknown':'m',components};
}
export default function EpanetGisOverlayPanel({simulation,network,idMap=[]}:Props){
 const [metric,setMetric]=useState<HydraulicOverlayMetric>('pressureM'),[frameIndex,setFrameIndex]=useState('0');
 const result=useMemo(()=>{
  try{const series=epanetSimulationToHydraulicSeries(simulation);if(!series.length)return {error:'Run an extended-period EPANET simulation to create time-based overlays.' as string};
   const effectiveMap:EpanetIdMap[]=[...(idMap??[])],mappedIds=new Set(effectiveMap.map(item=>item.epanetId));
   (network.nodes??[]).forEach((node:any)=>{if(!mappedIds.has(node.id)){effectiveMap.push({epanetId:node.id,cadId:network.geo?.componentIds?.[node.id]??node.id,kind:'node'});mappedIds.add(node.id);}});
   (network.links??[]).forEach((link:any)=>{if(!mappedIds.has(link.id)){effectiveMap.push({epanetId:link.id,cadId:network.geo?.componentIds?.[link.id]??link.id,kind:'link'});mappedIds.add(link.id);}});
   const document=makeDocument(network,effectiveMap);const timeline=buildEngineeringOverlayTimeline(document,series,effectiveMap,metric,metric==='pressureM'?{minimum:network.settings?.minPressure,maximum:network.settings?.maxPressure}:metric==='velocityMs'?{minimum:network.settings?.minVelocity,maximum:network.settings?.maxVelocity}:{});
   return {timeline};
  }catch(error){return {error:error instanceof Error?error.message:'Unable to build the hydraulic overlay.'};}
 },[simulation,network,idMap,metric]);
 if('error' in result)return <section style={style} data-epanet-region="gis-overlay"><strong>M7 · GIS/CAD hydraulic overlays</strong><p style={{fontSize:11,color:'#71868a'}}>{result.error}</p></section>;
 const frameCount=result.timeline.frames.length,index=Math.max(0,Math.min(Number(frameIndex)||0,frameCount-1)),frame=result.timeline.frames[index],items=frame?.overlay.items??[];
 const critical=items.filter(item=>item.severity==='critical').length,warning=items.filter(item=>item.severity==='warning').length,issues=result.timeline.validation.issues;
 const itemById=new Map(items.map(item=>[item.componentId,item]));
 const rawNodes=(network.nodes??[]).map((node:any)=>{const geo=network.geo?.nodes?.[node.id];return {id:node.id,cadId:(idMap??[]).find(mapping=>mapping.epanetId===node.id&&mapping.kind==='node')?.cadId??network.geo?.componentIds?.[node.id]??node.id,x:Array.isArray(geo)?Number(geo[0]):Number(node.x),y:Array.isArray(geo)?Number(geo[1]):Number(node.y)};}).filter((point:any)=>Number.isFinite(point.x)&&Number.isFinite(point.y));
 const minX=rawNodes.length?Math.min(...rawNodes.map((point:any)=>point.x)):0,maxX=rawNodes.length?Math.max(...rawNodes.map((point:any)=>point.x)):1,minY=rawNodes.length?Math.min(...rawNodes.map((point:any)=>point.y)):0,maxY=rawNodes.length?Math.max(...rawNodes.map((point:any)=>point.y)):1;
 const project=(x:number,y:number)=>({x:40+(x-minX)/Math.max(1e-9,maxX-minX)*820,y:380-(y-minY)/Math.max(1e-9,maxY-minY)*340});
 const pointById=new Map<string,{x:number;y:number}>(rawNodes.map((point:any)=>[point.id,project(point.x,point.y)] as [string,{x:number;y:number}]));
 const severityColour=(cadId:string)=>{const item=itemById.get(cadId);return !item?'#8a8f98':item.severity==='critical'?'#d43b35':item.severity==='warning'?'#d58a24':'#168b75';};
 return <section style={style} data-epanet-region="gis-overlay"><strong style={{fontSize:13}}>M7 · GIS/CAD hydraulic result overlays</strong><p style={{fontSize:11,color:'#657b7f'}}>EPANET time-series results are joined to project components by stable IDs. GIS route geometry and CRS metadata are retained where available. CRS: {network.geo?.crs??'Local model coordinates'} · mapped routes: {Object.keys(network.geo?.routes??{}).length}.</p>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:8}}>
   <label style={{fontSize:11,fontWeight:700}}>Overlay metric<select value={metric} onChange={e=>setMetric(e.target.value as HydraulicOverlayMetric)} style={{display:'block',width:'100%',padding:8,border:'1px solid #d7e2df',borderRadius:8}}>{metrics.map(value=><option key={value} value={value}>{title[value]}</option>)}</select></label>
   <label style={{fontSize:11,fontWeight:700}}>Simulation period<select value={String(index)} onChange={e=>setFrameIndex(e.target.value)} style={{display:'block',width:'100%',padding:8,border:'1px solid #d7e2df',borderRadius:8}}>{result.timeline.frames.map((item,i)=><option key={i} value={i}>t = {(item.timeSeconds/3600).toFixed(2)} h</option>)}</select></label>
  </div><p style={{fontSize:11,color:critical?'#b34840':'#176b58',margin:'9px 0'}}>Mapped items: {items.length} · Critical: {critical} · Missing result: {warning} · Frame: {index+1}/{frameCount}</p>
  {issues.length?<details style={{fontSize:11,marginBottom:8}}><summary>GIS/CAD identity diagnostics · {issues.length}</summary>{issues.map((issue,i)=><p key={i} style={{color:issue.severity==='error'?'#b34840':'#a15c2b'}}>{issue.code} · {issue.elementId||'Network'}: {issue.message}</p>)}</details>:null}
  <svg viewBox="0 0 900 420" role="img" aria-label="EPANET hydraulic overlay map" style={{width:'100%',height:'auto',maxHeight:380,background:'#f3f6f5',border:'1px solid #dce7e2',borderRadius:8,marginTop:10}}>
   {(network.links??[]).map((link:any)=>{const a=pointById.get(link.from),b=pointById.get(link.to);if(!a||!b)return null;const cadId=(idMap??[]).find(mapping=>mapping.epanetId===link.id&&mapping.kind==='link')?.cadId??network.geo?.componentIds?.[link.id]??link.id;const route=network.geo?.routes?.[link.id];const points=Array.isArray(route)&&route.length>=2?route.map((p:number[])=>project(Number(p[0]),Number(p[1]))):[a,b];return <g key={link.id}><polyline points={points.map((p:any)=>p.x+','+p.y).join(' ')} fill="none" stroke={severityColour(cadId)} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/><title>{cadId}</title></g>;})}
   {rawNodes.map((node:any)=>{const p=pointById.get(node.id);if(!p)return null;return <g key={node.id}><circle cx={p.x} cy={p.y} r="9" fill={severityColour(node.cadId)} stroke="#fff" strokeWidth="2"/><text x={p.x} y={p.y-13} textAnchor="middle" fontSize="12" fill="#23434a">{node.cadId}</text></g>;})}
  </svg>
  <div style={{display:'flex',gap:14,flexWrap:'wrap',fontSize:10,color:'#52686d',margin:'7px 0'}}><span><b style={{color:'#168b75'}}>●</b> Within limits</span><span><b style={{color:'#d58a24'}}>●</b> Missing result</span><span><b style={{color:'#d43b35'}}>●</b> Outside limits</span></div>
  <div style={{maxHeight:230,overflow:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:11}}><thead><tr><th style={{textAlign:'left',padding:7}}>CAD/GIS component</th><th style={{textAlign:'left',padding:7}}>Value</th><th style={{textAlign:'left',padding:7}}>Status</th></tr></thead><tbody>{items.map(item=><tr key={item.componentId}><td style={{padding:7}}>{item.componentId}</td><td>{item.label}</td><td style={{fontWeight:800,color:item.severity==='critical'?'#b34840':item.severity==='warning'?'#a15c2b':'#16866b'}}>{item.severity.toUpperCase()}</td></tr>)}</tbody></table></div>
 </section>;
}
