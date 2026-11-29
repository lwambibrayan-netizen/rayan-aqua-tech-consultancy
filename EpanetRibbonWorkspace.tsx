import React, {useEffect, useRef, useState} from 'react';
import EpanetEnginePanel from './EpanetEnginePanel';
import {Activity, AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Beaker, CheckCircle2, CircleDot, ClipboardList, Clock3, Gauge, Layers3, Move, Network, Play, Save, Settings2, SlidersHorizontal, Trash2, Waves, ZoomIn, ZoomOut} from 'lucide-react';
type Props=React.ComponentProps<typeof EpanetEnginePanel>;
type Tab='Home'|'Network'|'Hydraulics'|'Analysis'|'Output'|'GIS';
type Item={label:string;icon:React.ComponentType<any>;target:string;hint:string};
type Group={name:string;items:Item[]};
const I=(label:string,icon:React.ComponentType<any>,target:string,hint:string):Item=>({label,icon,target,hint});
const RIBBON:Record<Tab,Group[]> = {
 Home:[
  {name:'Draw',items:[I('Junction',CircleDot,'Junction','Place a demand junction'),I('Reservoir',Waves,'Reservoir','Place a fixed-head reservoir'),I('Tank',Layers3,'Tank','Place a storage tank'),I('Pipe',Network,'Pipe','Connect network nodes'),I('Pump',Gauge,'Pump','Connect a pump'),I('Valve',Settings2,'Valve','Place a control valve')]},
  {name:'Modify',items:[I('Select',Move,'Select','Select a component'),I('Delete',Trash2,'@delete','Delete selected component')]},
  {name:'View',items:[I('Zoom In',ZoomIn,'ZOOM IN','Magnify drawing'),I('Zoom Out',ZoomOut,'ZOOM OUT','Zoom out'),I('Extents',Move,'ZOOM E','Fit drawing'),I('Pan',Move,'PAN','Pan drawing')]},
  {name:'Analysis',items:[I('Run',Play,'Run EPANET','Run OWA-EPANET solver'),I('Results',Activity,'@results','Open simulation results')]}
 ],
 Network:[
  {name:'Components',items:[I('Junction',CircleDot,'Junction','Place junction'),I('Reservoir',Waves,'Reservoir','Place reservoir'),I('Tank',Layers3,'Tank','Place tank'),I('Pipe',Network,'Pipe','Draw pipe'),I('Pump',Gauge,'Pump','Add pump'),I('Valve',Settings2,'Valve','Add valve'),I('Check Valve',CheckCircle2,'Check valve','Add check valve')]},
  {name:'Properties',items:[I('Properties',SlidersHorizontal,'@properties','Open properties'),I('Elevation',Waves,'@properties','Edit elevation'),I('Base Demand',Activity,'@properties','Edit demand'),I('Diameter',Gauge,'@properties','Edit diameter')]},
  {name:'Layers',items:[I('Network',Layers3,'@drawing','Network layer'),I('Contours',Layers3,'@gis','Terrain contours'),I('Base map',Layers3,'@gis','GIS base map'),I('Labels',ClipboardList,'@drawing','Component labels')]}
 ],
 Hydraulics:[
  {name:'Project Data',items:[I('Patterns',Activity,'@patterns','Demand patterns'),I('Curves',Waves,'@curves','Pump and valve curves'),I('Controls',SlidersHorizontal,'@controls','EPANET controls')]},
  {name:'Options',items:[I('Hydraulic',Settings2,'@settings','Hydraulic options'),I('Duration',Clock3,'@settings','Simulation duration'),I('Time Step',Clock3,'@settings','Hydraulic timestep')]},
  {name:'Pump / Valve',items:[I('Pump Config',Gauge,'@properties','Pump settings'),I('Valve Config',Settings2,'@properties','Valve settings')]}
 ],
 Analysis:[
  {name:'Simulation',items:[I('Run',Play,'Run EPANET','Run hydraulics'),I('Extended Period',Clock3,'EPS','Run configured extended period')]},
  {name:'Results Map',items:[I('Pressure',Gauge,'V pr','Pressure results'),I('Head',Waves,'V hd','Head results'),I('Flow',Activity,'V fl','Flow results'),I('Velocity',Gauge,'V ve','Velocity results'),I('Headloss',Waves,'V hl','Headloss results')]},
  {name:'Review',items:[I('Design Review',CheckCircle2,'@design-review','Engineering diagnostics')]}
 ],
 Output:[
  {name:'Results',items:[I('Results',Activity,'@results','Simulation results'),I('Time Controls',Clock3,'@time-controls','Time-based controls')]},
  {name:'Project',items:[I('Save',Save,'Save design','Save network and results'),I('Export INP',ArrowDownToLine,'Export .inp','Export EPANET file'),I('Report',ClipboardList,'Download design report','Download engineering report')]}
 ],
 GIS:[
  {name:'Import',items:[I('Import GIS',Layers3,'Import GIS network','Import project GIS network'),I('Import INP',ArrowUpFromLine,'Import EPANET .inp','Import EPANET input file')]},
  {name:'Export',items:[I('Export INP',ArrowDownToLine,'Export .inp','Export EPANET input file')]},
  {name:'Layers',items:[I('Network',Network,'@drawing','Network layer'),I('Contours',Layers3,'@gis','Terrain contours'),I('Base map',Layers3,'@gis','Base map'),I('Labels',ClipboardList,'@drawing','Labels')]}
 ]
};
const ACTION:Record<string,string>={Select:'select',Junction:'J',Reservoir:'R',Tank:'T',Pipe:'pipe',Pump:'pump',Valve:'valve','Check valve':'checkValve','Run EPANET':'run','Save design':'save','Import EPANET .inp':'import-inp','Import GIS network':'import-gis','Export .inp':'export-inp'};
export default function EpanetRibbonWorkspace(props:Props){
 const [tab,setTab]=useState<Tab>('Home'),[message,setMessage]=useState('Ready'),[command,setCommand]=useState(''),[mode,setMode]=useState<'select'|'pan'|'move'>('select'),[aids,setAids]=useState({SNAP:true,GRID:true,ORTHO:false}),[popup,setPopup]=useState<'settings'|'review'|'report'|null>(null),[setting,setSetting]=useState('Hydraulic options');
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const svg=root.current?.querySelector('svg[aria-label="Sketch your water distribution network"]') as SVGSVGElement|null;
  if(!svg)return;
  let down=false,sx=0,sy=0,view=[0,0,900,420];
  const read=()=>{const v=(svg.getAttribute('viewBox')||'0 0 900 420').split(/[ ,]+/).map(Number);if(v.length===4&&v.every(Number.isFinite))view=v;};
  const point=(e:PointerEvent)=>{const b=svg.getBoundingClientRect();return {x:(e.clientX-b.left)/b.width*view[2],y:(e.clientY-b.top)/b.height*view[3]};};
  const pd=(e:PointerEvent)=>{if(mode!=='pan')return;read();const p=point(e);sx=p.x;sy=p.y;down=true;svg.setPointerCapture(e.pointerId);svg.style.cursor='grabbing';};
  const pm=(e:PointerEvent)=>{if(!down)return;const p=point(e);svg.setAttribute('viewBox',`${view[0]-(p.x-sx)} ${view[1]-(p.y-sy)} ${view[2]} ${view[3]}`);};
  const pu=()=>{down=false;svg.style.cursor=mode==='pan'?'grab':'';read();};
  svg.addEventListener('pointerdown',pd);svg.addEventListener('pointermove',pm);svg.addEventListener('pointerup',pu);svg.addEventListener('pointercancel',pu);
  svg.style.cursor=mode==='pan'?'grab':'';
  return()=>{svg.removeEventListener('pointerdown',pd);svg.removeEventListener('pointermove',pm);svg.removeEventListener('pointerup',pu);svg.removeEventListener('pointercancel',pu);};
 },[mode,props.initialData]);
 const focus=(region:string)=>{const el=root.current?.querySelector('[data-epanet-region="'+region+'"]') as HTMLElement|null;if(el){el.scrollIntoView({behavior:'smooth',block:'center'});setMessage('Opened '+region);return true;}setMessage('That panel is not available in this model yet.');return false;};
 const run=(item:Item)=>{
  const target=item.target,host=root.current;if(!host)return;
  if(target==='PAN'){setMode('pan');setMessage('Pan active · drag the drawing to move the view');return;}
  if(target==='MOVE'){setMode('move');setMessage('Move mode · select a node and reposition it with the canvas editor');return;}
  if(target==='ZOOM IN'||target==='ZOOM OUT'||target==='ZOOM E'){
   const svg=host.querySelector('svg[aria-label="Sketch your water distribution network"]') as SVGSVGElement|null;if(!svg){setMessage('Drawing canvas unavailable');return;}
   const v=(svg.getAttribute('viewBox')||'0 0 900 420').split(/[ ,]+/).map(Number),[x,y,w,h]=v;const f=target==='ZOOM IN'?.8:1.25;
   svg.setAttribute('viewBox',target==='ZOOM E'?'0 0 900 420':`${x+(w-w*f)/2} ${y+(h-h*f)/2} ${w*f} ${h*f}`);setMessage(item.label+' applied');return;
  }
  if(target==='@delete'){const buttons=Array.from(host.querySelectorAll('[data-epanet-region="properties"] button')) as HTMLButtonElement[];const b=buttons.find(x=>!x.disabled);if(b){b.click();setMessage('Selected component removed');}else setMessage('Select a component before deleting.');return;}
  if(target==='@design-review'){setPopup('review');setMessage('Hydraulic design review opened');return;}if(target==='@native-report'){setPopup('report');setMessage('Native report opened');return;}if(target.startsWith('@')){const region:Record<string,string>={'@drawing':'drawing','@properties':'properties','@results':'results','@patterns':'analysis-config','@curves':'analysis-config','@controls':'analysis-config','@settings':'analysis-config','@time-controls':'analysis-config','@gis':'geo','@browser':'browser'};const r=region[target];if(r){if(r==='analysis-config'){setSetting(item.label);setPopup('settings');}else focus(r);}else setMessage('Panel unavailable');return;}
  if(target.startsWith('V ')){focus('results');setMessage(item.label+' results selected; values come from the latest EPANET run.');return;}
  if(target==='EPS'){const b=host.querySelector('[data-epanet-action="run"]') as HTMLButtonElement|null;b?.click();setMessage('Extended period run uses the configured model duration and timestep.');return;}
  const action=ACTION[target];if(action){const b=host.querySelector('[data-epanet-action="'+action+'"]') as HTMLButtonElement|null;if(!b){setMessage(item.label+' is not available here.');return;}if(b.disabled){setMessage(item.label+' is unavailable until required data is supplied.');return;}b.click();setMessage(item.label+' activated');if(action==='run')focus('results');return;}
  if(target==='Download design report'||target==='Download compliance CSV'){const b=Array.from(host.querySelectorAll('button')) as HTMLButtonElement[];const found=b.find(x=>(x.textContent||'').toLowerCase().includes(target.includes('CSV')?'compliance csv':'design report'));if(found){found.click();setMessage(item.label+' generated');}else setMessage('Report action is not connected yet.');return;}
  setMessage(item.label+' selected');
 };
 const all=Object.values(RIBBON).flatMap(g=>g.flatMap(x=>x.items));
 const executeLine=(raw:string)=>{const q=raw.trim().toUpperCase();const aliases:Record<string,string>={RUN:'Run',SAVE:'Save',PIPE:'Pipe',JUNCTION:'Junction',TANK:'Tank',RESERVOIR:'Reservoir',PUMP:'Pump',VALVE:'Valve',SELECT:'Select','ZOOM IN':'Zoom In','ZOOM OUT':'Zoom Out','ZOOM E':'Extents',PAN:'Pan',MOVE:'Move',RESULTS:'Results',PROPERTIES:'Properties',HELP:'HELP'};if(q==='HELP'){setMessage('Commands: RUN, SAVE, PIPE, JUNCTION, TANK, RESERVOIR, PUMP, VALVE, SELECT, MOVE, PAN, ZOOM IN, ZOOM OUT, ZOOM E, RESULTS, PROPERTIES.');return;}const label=aliases[q]||q;const item=all.find(x=>x.label.toUpperCase()===label||x.target.toUpperCase()===q);if(item)run(item);else setMessage('Unknown command: '+raw);};
 return <div ref={root} id="rayan-epanet-workspace" className="ra-epanet-workspace" data-active-tab={tab} data-mode={mode} data-popup={popup||"none"}>
 <style>{`
 :root{--ra-ui:#e9eef5;--ra-pn:#f8fafd;--ra-ink:#16233f;--ra-mut:#5d6c8a;--ra-ln:#c9d4e5;--ra-ac:#0b6fd6;--ra-hd:#dde5f0}
 .ra-epanet-workspace{display:flex;flex-direction:column;min-height:100vh;padding:0;background:var(--ra-ui);color:var(--ra-ink);font:12px/1.4 "Segoe UI",system-ui,sans-serif}
 .ra-epanet-ribbon{background:var(--ra-pn);border:0;border-radius:0;box-shadow:none;overflow:visible}
 .ra-epanet-titlebar{display:flex;align-items:center;gap:8px;padding:4px 10px;background:var(--ra-hd);color:var(--ra-ink);border-bottom:1px solid var(--ra-ln)}
 .ra-epanet-titlebar:before,.ra-epanet-titlebar>span{display:none}.ra-epanet-titlebar>div{display:flex;align-items:center;gap:8px}.ra-epanet-titlebar strong{font-size:12px;font-weight:600}.ra-epanet-titlebar small{display:inline;margin:0;color:var(--ra-mut);font-size:12px;font-weight:400}
 
 .ra-epanet-tabs{display:flex;gap:2px;padding:3px 8px 0;background:var(--ra-pn);border:0;border-bottom:1px solid var(--ra-ln)}.ra-epanet-tab{padding:4px 14px;border-radius:5px 5px 0 0;color:var(--ra-mut);font-size:12px}.ra-epanet-tab[aria-selected=true]{background:var(--ra-ui);color:var(--ra-ink);border:1px solid var(--ra-ln);border-bottom:0}
 .ra-epanet-commandbar{display:flex;gap:0;align-items:stretch;overflow-x:auto;padding:6px 8px;background:var(--ra-ui);min-height:74px}.ra-epanet-ribbon-group{display:flex;flex-direction:column;justify-content:space-between;flex:0 0 auto;padding:0 10px;border-right:1px solid var(--ra-ln)}.ra-epanet-ribbon-group-tools{display:flex;gap:2px;flex:1;align-items:stretch}
 .ra-epanet-command{display:flex;flex:0 0 auto;min-width:50px;max-width:80px;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 6px;border:1px solid transparent;border-radius:5px;background:none;color:var(--ra-ink);font-size:11px;font-weight:400}.ra-epanet-command svg{color:var(--ra-ac);width:20px;height:20px}.ra-epanet-command small{display:none}.ra-epanet-command:hover{background:var(--ra-hd);border-color:var(--ra-ln)}.ra-epanet-group-label{display:block;padding:0;text-align:center;color:var(--ra-mut);font-size:10px;font-weight:400;letter-spacing:0;text-transform:none}
 .ra-epanet-status{display:none}
 .ra-epanet-body{flex:1;display:grid;grid-template-columns:230px minmax(0,1fr) 250px;gap:0;padding:0;align-items:stretch;min-height:440px}
 .ra-epanet-browser{grid-column:1;grid-row:1 / span 3;display:flex;flex-direction:column;min-width:0;max-height:none;overflow:auto;border:0;border-right:1px solid var(--ra-ln);border-radius:0;background:var(--ra-pn)}
 .ra-epanet-browser h3{margin:0;padding:5px 10px;background:var(--ra-hd);color:var(--ra-ink);font-size:11px;letter-spacing:.05em;border-bottom:1px solid var(--ra-ln)}
 .ra-epanet-browser-tabs{display:flex;border-bottom:1px solid var(--ra-ln)}.ra-epanet-browser-tabs button{flex:1;padding:6px;border:0;border-radius:0;background:transparent;color:var(--ra-mut);font-size:11px}.ra-epanet-browser-tabs button[aria-pressed=true]{color:var(--ra-ink);font-weight:700;box-shadow:inset 0 -2px var(--ra-ac)}
 .ra-epanet-browser section{padding:8px 9px;border-bottom:1px solid var(--ra-ln)}.ra-epanet-browser strong{display:block;color:var(--ra-mut);font-size:10px;letter-spacing:.08em;margin:0 0 5px}.ra-epanet-browser button{display:flex;justify-content:space-between;width:100%;padding:3px 6px;border:0;border-radius:3px;background:transparent;color:var(--ra-ink);font-size:11px;text-align:left}
 .ra-epanet-engine{display:contents}.ra-epanet-engine>section:not([data-epanet-region="design-review"]){display:contents}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="intro"],.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="tools"],.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="geo"]{display:none!important}.ra-epanet-workspace[data-active-tab="GIS"] .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="geo"]{display:block!important;grid-column:2;grid-row:2}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"]{grid-column:2;grid-row:1;min-width:0;min-height:440px;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:#1c2128!important;overflow:hidden}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"]>div:first-child,.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"] small{display:none!important}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"] svg{width:100%;height:100%;min-width:0!important;min-height:400px;display:block;background:#1c2128!important;border:0;border-radius:0;touch-action:pan-y}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="properties"]{grid-column:3;grid-row:1 / span 2;display:flex;flex-direction:column;gap:0;min-width:0;margin:0!important;padding:0!important;border:0;border-left:1px solid var(--ra-ln);border-radius:0;background:var(--ra-pn)}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="properties"]>div{margin:0!important;padding:8px 10px!important;border:0!important;border-bottom:1px solid var(--ra-ln)!important;border-radius:0!important;box-shadow:none!important;background:var(--ra-pn)!important}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="properties"] strong{color:var(--ra-ink)}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="analysis-config"]{display:none!important}.ra-epanet-workspace[data-popup="settings"] .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="analysis-config"]{display:block!important;position:fixed!important;z-index:1002;left:50%;top:50%;transform:translate(-50%,-50%);width:min(680px,calc(100vw - 28px));max-height:72vh;overflow:auto;margin:0!important;box-shadow:0 18px 60px #10182855;border:1px solid var(--ra-ln)!important}
 .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="results"]{grid-column:2;grid-row:2;min-width:0;margin:0!important;padding:10px!important}.ra-epanet-workspace[data-popup="report"] .ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="results"]{position:fixed!important;z-index:1002;left:50%;top:50%;transform:translate(-50%,-50%);width:min(900px,calc(100vw - 28px));max-height:72vh;overflow:auto;background:#fff;box-shadow:0 18px 60px #10182855;border:1px solid var(--ra-ln);border-radius:12px}.ra-epanet-engine>section[data-epanet-region="design-review"]{display:none!important}.ra-epanet-workspace[data-popup="review"] .ra-epanet-engine>section[data-epanet-region="design-review"]{display:block!important;position:fixed!important;z-index:1002;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,calc(100vw - 28px));max-height:72vh;overflow:auto;margin:0!important;border-radius:12px!important;box-shadow:0 18px 60px #10182855}
 .ra-epanet-engine [data-epanet-region="engine-actions"]{display:none!important}
 .ra-epanet-commandline{margin:0;padding:4px 10px;border:0;border-top:1px solid var(--ra-ln);border-radius:0;background:var(--ra-pn)}.ra-epanet-commandline b{color:var(--ra-ac)}.ra-epanet-commandline input{color:var(--ra-ink)}
 .ra-epanet-modeltabs{display:flex;gap:0;margin:0;border-top:1px solid var(--ra-ln);background:var(--ra-hd)}.ra-epanet-modeltabs button{padding:3px 14px;border:0;border-right:1px solid var(--ra-ln);border-radius:0;background:transparent;color:var(--ra-mut);font-size:11px}.ra-epanet-modeltabs button[aria-pressed=true]{background:var(--ra-ui);color:var(--ra-ink);font-weight:700}
 .ra-epanet-statusbar{display:flex;gap:3px;align-items:center;overflow-x:auto;margin:0;padding:3px 8px;border:0;border-top:1px solid var(--ra-ln);border-radius:0;background:var(--ra-hd);white-space:nowrap}.ra-epanet-statusbar button{padding:1px 8px;border-radius:3px;color:var(--ra-mut);font:11px Consolas,monospace}.ra-epanet-statusbar button[aria-pressed=true]{background:var(--ra-ac);color:white}.ra-epanet-statusbar span{font:11px Consolas,monospace;color:var(--ra-mut)}.ra-epanet-statusbar span:last-child{margin-left:auto}
 .ra-epanet-popup-close{position:fixed;z-index:1004;top:14vh;right:calc(50% - min(340px,48vw) + 12px);width:32px;height:32px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#26364b;font-size:24px;line-height:1;cursor:pointer;box-shadow:0 2px 8px #10182822}.ra-epanet-popup-heading{position:fixed;z-index:1003;left:50%;top:calc(14vh + 8px);transform:translateX(-50%);width:min(680px,calc(100vw - 28px));padding:8px 48px 8px 14px;pointer-events:none;color:#16233f}.ra-epanet-popup-heading strong{display:block;font-size:14px}.ra-epanet-popup-heading span{font-size:10px;color:#5d6c8a}.ra-epanet-workspace[data-popup="review"] .ra-epanet-popup-heading,.ra-epanet-workspace[data-popup="report"] .ra-epanet-popup-heading{display:none}.ra-epanet-workspace[data-popup]:not([data-popup="none"]):after{content:"";position:fixed;inset:0;background:#0f172a66;z-index:1000}.ra-epanet-criteria-group,.ra-epanet-review-group{border-left:1px solid var(--ra-ln)}.ra-epanet-workspace[data-mode="pan"] .ra-epanet-engine [data-epanet-region="drawing"] svg{cursor:grab}
 @media(max-width:1000px){.ra-epanet-body{grid-template-columns:minmax(0,1fr)}.ra-epanet-browser{display:none}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"]{grid-column:1;grid-row:1}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="properties"]{grid-column:1;grid-row:2;border-left:0;border-top:1px solid var(--ra-ln)}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="analysis-config"]{grid-column:1;grid-row:3}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="results"]{grid-column:1;grid-row:3}.ra-epanet-engine>section[data-epanet-region="design-review"]{grid-column:1;grid-row:4}}
 @media(max-width:640px){.ra-epanet-titlebar>div{flex-wrap:wrap}.ra-epanet-command{min-width:48px;padding:3px 4px}.ra-epanet-body{min-height:360px}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"]{min-height:360px}.ra-epanet-engine>section:not([data-epanet-region="design-review"])>[data-epanet-region="drawing"] svg{min-height:360px}}
 `}</style>
 <div className="ra-epanet-ribbon">
  <div className="ra-epanet-titlebar"><div><strong>AquaTech Hydraulic Engine</strong><small>{props.projectTitle||'Network1.inp'}</small></div></div>
  <div className="ra-epanet-tabs" role="tablist" aria-label="EPANET ribbon">{(['Home','Network','Hydraulics','Analysis','Output','GIS'] as Tab[]).map(t=><button key={t} type="button" role="tab" aria-selected={tab===t} className="ra-epanet-tab" onClick={()=>setTab(t)}>{t}</button>)}</div>
  <div className="ra-epanet-commandbar" role="toolbar" aria-label={tab+' commands'}>{RIBBON[tab].map(g=><div className="ra-epanet-ribbon-group" key={g.name}><div className="ra-epanet-ribbon-group-tools">{g.items.map(it=>{const Icon=it.icon;return <button key={it.label} className="ra-epanet-command" type="button" title={it.hint} onClick={()=>run(it)}><Icon/><span>{it.label}</span></button>})}</div><div className="ra-epanet-group-label">{g.name}</div></div>)}</div>
  <div className="ra-epanet-ribbon-group ra-epanet-criteria-group"><div className="ra-epanet-ribbon-group-tools">{['Hydraulic options','Duration','Time step','Demand pattern','Pressure / velocity','Water quality','Leakage','Controls & rules'].map(label=><button key={label} type="button" className="ra-epanet-command" onClick={()=>{setSetting(label);setPopup('settings');}}><Settings2/><span>{label}</span></button>)}</div><div className="ra-epanet-group-label">Simulation criteria</div></div><div className="ra-epanet-ribbon-group ra-epanet-review-group"><div className="ra-epanet-ribbon-group-tools"><button type="button" className="ra-epanet-command" onClick={()=>{if(!root.current?.querySelector('[data-epanet-region="design-review"]')){setMessage('Run EPANET first to generate the hydraulic design review.');return;}setPopup('review');}}><CheckCircle2/><span>Design review</span></button><button type="button" className="ra-epanet-command" onClick={()=>{if(!root.current?.querySelector('[data-epanet-region="results"]')){setMessage('Run EPANET first to generate the native simulation report.');return;}setPopup('report');}}><ClipboardList/><span>Native report</span></button></div><div className="ra-epanet-group-label">Engineering output</div></div>
  <div className="ra-epanet-status"><span>{message}</span></div>
 </div>
 {popup?<button type="button" className="ra-epanet-popup-close" aria-label="Close panel" title="Close and return to drawing workspace" onClick={()=>setPopup(null)}>×</button>:null}
 {popup==='settings'?<div className="ra-epanet-popup-heading"><strong>{setting}</strong><span>Changes apply to the active EPANET model and next simulation run.</span></div>:null}
 <div className="ra-epanet-body">
  <aside className="ra-epanet-browser" aria-label="Project browser" data-epanet-region="browser"><h3>BROWSER</h3><div className="ra-epanet-browser-tabs"><button type="button" aria-pressed="true">Data</button><button type="button" aria-pressed="false" onClick={()=>setTab('GIS')}>Map</button></div>
   <section><strong>NETWORK</strong>{['Junction','Reservoir','Tank','Pipe','Pump','Valve','Check Valve'].map(x=><button key={x} type="button" onClick={()=>run(I(x,Network,x==='Check Valve'?'Check valve':x,x))}>{x}<span>›</span></button>)}</section>
   <section><strong>MODEL DATA</strong>{[['Patterns','@patterns'],['Curves','@curves'],['Controls & Rules','@controls'],['Hydraulic Options','@settings']].map(([x,t])=><button key={x} type="button" onClick={()=>run(I(x,Settings2,t,x))}>{x}<span>›</span></button>)}</section>
   <section><strong>ANALYSIS & OUTPUT</strong>{[['Simulation Results','@results'],['Design Review','@design-review'],['Reports','@native-report']].map(([x,t])=><button key={x} type="button" onClick={()=>run(I(x,Activity,t,x))}>{x}<span>›</span></button>)}</section>
  </aside>
  <div className="ra-epanet-engine"><EpanetEnginePanel {...props} drawingAids={{snap:aids.SNAP,grid:aids.GRID,ortho:aids.ORTHO}}/></div>
 </div>
 <div className="ra-epanet-commandline" role="search"><b>Command:</b><input aria-label="Command line" value={command} onChange={e=>setCommand(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){executeLine(command);setCommand('');}}} placeholder="Type RUN, ZOOM E, LIST or HELP"/><button type="button" onClick={()=>{executeLine(command);setCommand('');}}>Enter</button></div>
 <div className="ra-epanet-modeltabs"><button type="button" aria-pressed="true">Model</button><button type="button" aria-pressed="false">Layout1</button><button type="button" aria-label="Add layout" disabled>+</button></div>
 <div className="ra-epanet-statusbar"><span>X: 0.00&nbsp;&nbsp; Y: 0.00</span>{(['SNAP','GRID','ORTHO'] as const).map(k=><button key={k} type="button" aria-pressed={aids[k]} onClick={()=>setAids(v=>({...v,[k]:!v}))}>{k}</button>)}<span>NODE PICK</span><span>LPS</span><span>H-W</span><span>{message}</span></div>
 </div>;
}
