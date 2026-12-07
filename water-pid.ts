import type { WaterCadDocument, WaterCadComponent } from './water-cad';
import { getWaterPorts } from './water-network-engineering';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const xml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]!));
const label = (component: WaterCadComponent) => component.properties.tag?.trim() || component.id;
const centre = (component: WaterCadComponent) => component.geometry.reduce((point, vertex) => ({ x: point.x + vertex.x / component.geometry.length, y: point.y + vertex.y / component.geometry.length }), { x: 0, y: 0 });

export type WaterPidIssue={componentId:string;severity:'error'|'warning';code:string;message:string};
export function auditWaterPid(document:WaterCadDocument):WaterPidIssue[]{
 const issues:WaterPidIssue[]=[];
 const ids=new Set<string>();
 const ports=document.components.flatMap(getWaterPorts);
 const portById=new Map(ports.map(port=>[port.id,port]));
 const connectedPorts=new Set<string>();
 for(const connection of document.connections??[]){
  const a=portById.get(connection.aPortId),b=portById.get(connection.bPortId);
  if(!a||!b){issues.push({componentId:a?.componentId??b?.componentId??'network',severity:'error',code:'INVALID_PORT_CONNECTION',message:'Connection '+connection.id+' references a missing port.'});continue;}
  if(connectedPorts.has(a.id)||connectedPorts.has(b.id))issues.push({componentId:a.componentId,severity:'error',code:'PORT_ALREADY_CONNECTED',message:'A P&ID port is connected more than once.'});
  connectedPorts.add(a.id);connectedPorts.add(b.id);
  if(Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y)>0.05)issues.push({componentId:a.componentId,severity:'error',code:'PORT_GAP',message:'Connected P&ID ports '+a.id+' and '+b.id+' are more than 0.05 m apart.'});
 }
 for(const component of document.components){
  const add=(severity:WaterPidIssue['severity'],code:string,message:string)=>issues.push({componentId:component.id,severity,code,message});
  if(!component.id?.trim()||ids.has(component.id))add('error','DUPLICATE_ID','P&ID component IDs must be unique and non-empty.');
  ids.add(component.id);
  if(!component.properties.tag?.trim())add('warning','MISSING_TAG','Component has no equipment tag.');
  if(component.kind==='pipe'){
   const pipePorts=getWaterPorts(component);
   if(!component.fromNodeId&&!connectedPorts.has(pipePorts[0]?.id??''))add('warning','OPEN_START','Pipe start is not linked to a network node or fitting port.');
   if(!component.toNodeId&&!connectedPorts.has(pipePorts[1]?.id??''))add('warning','OPEN_END','Pipe end is not linked to a network node or fitting port.');
   if(!component.properties.nominalDiameterMm||!component.properties.material||!component.properties.pressureClass)add('warning','INCOMPLETE_PIPE_CLASS','Pipe needs nominal diameter, material and pressure class for a complete line designation.');
  } else if(['bend','tee','reducer','valve','pump','meter'].includes(component.kind)){
   getWaterPorts(component).forEach(port=>{if(!connectedPorts.has(port.id))add('warning','OPEN_FITTING_PORT',component.kind+' port '+port.id+' is not connected.');});
  }
  if(component.kind==='valve'&&!component.properties.valveType)add('warning','VALVE_TYPE_MISSING','Valve type is not specified.');
  for(const nodeId of [component.fromNodeId,component.toNodeId].filter(Boolean) as string[])if(!document.components.some(item=>item.id===nodeId&&['junction','source','tank','reservoir'].includes(item.kind)))add('error','INVALID_NODE_REFERENCE','Pipe/equipment endpoint references missing or non-node component '+nodeId+'.');
 }
 return issues;
}
function lineDesignation(component:WaterCadComponent):string{
 const p=component.properties;
 return p.lineClass?.trim()||[p.service?.trim()||'WTR',p.material||'MAT?',p.nominalDiameterMm?'DN'+p.nominalDiameterMm:'DN?',p.pressureClass||'PN?'].join('-');
}
/**
 * Creates a vector P&ID review sheet from the saved water-network model.
 * It is a schematic, not a scaled plan: every symbol and link is traceable to a model ID.
 * Unconnected pipe ends are deliberately shown open rather than silently joined.
 */
export function exportWaterPidSvg(document: WaterCadDocument, title = 'Water Network P&ID'): string {
  if (!document || !Array.isArray(document.components)) throw new Error('A valid water network document is required.');
  const components = document.components;
  const ids = new Set<string>();
  for (const component of components) {
    if (!component.id?.trim() || ids.has(component.id)) throw new Error('P&ID export requires unique, non-empty component IDs.');
    ids.add(component.id);
    if (!component.geometry.length || component.geometry.some(point => !finite(point.x) || !finite(point.y))) throw new Error('P&ID export found invalid geometry on ' + component.id + '.');
  }
  if (!components.length) throw new Error('Add water-network components before generating a P&ID.');
  const points = components.map(centre);
  const minX = Math.min(...points.map(point => point.x)), maxX = Math.max(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y)), maxY = Math.max(...points.map(point => point.y));
  const scale = Math.min(760 / Math.max(maxX - minX, 1), 460 / Math.max(maxY - minY, 1));
  const pos = (point: {x:number;y:number}) => ({ x: 120 + (point.x - minX) * scale, y: 100 + (maxY - point.y) * scale });
  const positions = new Map(components.map(component => [component.id, pos(centre(component))]));
  const nodeKinds = new Set(['source','junction','tank','reservoir']);
  const nodes = components.filter(component => nodeKinds.has(component.kind));
  const pipes = components.filter(component => component.kind === 'pipe');
  const equipment = components.filter(component => !nodeKinds.has(component.kind) && component.kind !== 'pipe');
  const nodePosition = (id?: string) => id ? positions.get(id) : undefined;
  const lines: string[] = [];
  for (const pipe of pipes) {
    const from = nodePosition(pipe.fromNodeId), to = nodePosition(pipe.toNodeId);
    const start = from ?? (pipe.geometry[0] ? pos(pipe.geometry[0]) : undefined);
    const end = to ?? (pipe.geometry[pipe.geometry.length - 1] ? pos(pipe.geometry[pipe.geometry.length - 1]) : undefined);
    if (!start || !end) continue;
    lines.push(`<path d="M ${start.x} ${start.y} L ${end.x} ${end.y}" class="pipe"/>`);
    const mid = { x:(start.x+end.x)/2, y:(start.y+end.y)/2 };
    lines.push(`<text x="${mid.x}" y="${mid.y-8}" class="pipe-label">${xml(label(pipe))} · ${xml(lineDesignation(pipe))}</text>`);
    if (!from) lines.push(`<circle cx="${start.x}" cy="${start.y}" r="4" class="open-end"/>`);
    if (!to) lines.push(`<circle cx="${end.x}" cy="${end.y}" r="4" class="open-end"/>`);
  }
  for (const component of nodes) {
    const p = positions.get(component.id)!;
    const tag = xml(label(component));
    if (component.kind === 'tank' || component.kind === 'reservoir') {
      lines.push(`<rect x="${p.x-17}" y="${p.y-13}" width="34" height="26" rx="3" class="vessel"/><path d="M ${p.x-14} ${p.y+3} H ${p.x+14}" class="waterline"/>`);
    } else if (component.kind === 'source') {
      lines.push(`<circle cx="${p.x}" cy="${p.y}" r="12" class="source"/><path d="M ${p.x-6} ${p.y} H ${p.x+6} M ${p.x} ${p.y-6} V ${p.y+6}" class="symbol"/>`);
    } else {
      lines.push(`<circle cx="${p.x}" cy="${p.y}" r="6" class="junction"/>`);
    }
    lines.push(`<text x="${p.x}" y="${p.y+29}" class="tag" text-anchor="middle">${tag}</text>`);
  }
  for (const component of equipment) {
    const p = positions.get(component.id)!;
    const tag = xml(label(component));
    if (component.kind === 'pump') lines.push(`<circle cx="${p.x}" cy="${p.y}" r="12" class="equipment"/><path d="M ${p.x-5} ${p.y-7} L ${p.x+7} ${p.y} L ${p.x-5} ${p.y+7} Z" class="symbol-fill"/>`);
    else if (component.kind === 'valve') lines.push(`<path d="M ${p.x-12} ${p.y-9} L ${p.x} ${p.y} L ${p.x-12} ${p.y+9} Z M ${p.x+12} ${p.y-9} L ${p.x} ${p.y} L ${p.x+12} ${p.y+9} Z" class="valve"/>`);
    else if (component.kind === 'bend') lines.push(`<path d="M ${p.x-10} ${p.y+10} V ${p.y} H ${p.x+10}" class="equipment"/>`);
    else if (component.kind === 'tee') lines.push(`<path d="M ${p.x-11} ${p.y} H ${p.x+11} M ${p.x} ${p.y} V ${p.y-12}" class="equipment"/>`);
    else if (component.kind === 'reducer') lines.push(`<path d="M ${p.x-12} ${p.y-6} L ${p.x+12} ${p.y-3} V ${p.y+3} L ${p.x-12} ${p.y+6} Z" class="equipment"/>`);
    else lines.push(`<rect x="${p.x-10}" y="${p.y-8}" width="20" height="16" class="equipment"/>`);
    lines.push(`<text x="${p.x}" y="${p.y+25}" class="tag" text-anchor="middle">${tag} · ${xml(component.kind.toUpperCase())}</text>`);
  }
  const audit=auditWaterPid(document);
  const auditRows=audit.map((issue,index)=>`<text x="560" y="${630 + index*13}" class="audit ${issue.severity}">${xml(issue.severity.toUpperCase())} · ${xml(issue.componentId)} · ${xml(issue.code)} · ${xml(issue.message)}</text>`).join('');
  const legend = components.map((component, index) => `<text x="24" y="${630 + index*13}" class="legend">${xml(label(component))} — ${xml(component.kind)} — ${xml(component.properties.description || 'No description')}</text>`).join('');
  const svgHeight = 660 + Math.max(components.length,audit.length)*13;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="${svgHeight}" viewBox="0 0 1100 ${svgHeight}" role="img" aria-label="${xml(title)}">
  <title>${xml(title)}</title><style>
  .pipe{fill:none;stroke:#155e75;stroke-width:3}.pipe-label{font:11px sans-serif;fill:#155e75}.tag{font:11px sans-serif;fill:#172b4d}.legend{font:10px sans-serif;fill:#334155}.audit{font:9px sans-serif}.audit.error{fill:#b42318}.audit.warning{fill:#9a6700}.vessel{fill:#e0f2fe;stroke:#0369a1;stroke-width:2}.waterline{stroke:#0284c7;stroke-width:2}.source{fill:#dcfce7;stroke:#15803d;stroke-width:2}.junction{fill:#fff;stroke:#155e75;stroke-width:2}.symbol{stroke:#15803d;stroke-width:2}.symbol-fill{fill:#fef3c7;stroke:#92400e;stroke-width:1.5}.equipment{fill:#fff7ed;stroke:#9a3412;stroke-width:2}.valve{fill:#fef3c7;stroke:#92400e;stroke-width:2}.open-end{fill:#fff;stroke:#dc2626;stroke-width:2}
  </style><rect width="1100" height="850" fill="#fff"/><text x="24" y="32" font="bold 20px sans-serif" fill="#0f172a">${xml(title)}</text><text x="24" y="52" font="11px sans-serif" fill="#475569">SCHEMATIC — NOT TO SCALE · Project CRS: ${xml(document.horizontalCrs || 'UNDECLARED')} · Vertical datum: ${xml(document.verticalDatum || 'UNDECLARED')}</text>
  <rect x="20" y="70" width="1060" height="500" fill="none" stroke="#cbd5e1"/>${lines.join('')}<path d="M20 590 H1080" stroke="#94a3b8"/><text x="24" y="608" font="bold 12px sans-serif" fill="#0f172a">MODEL REGISTER · ${components.length} COMPONENTS · ${pipes.length} PIPES · ${nodes.length} NETWORK NODES</text>${legend}${auditRows}
  <text x="24" y="${svgHeight-12}" font="10px sans-serif" fill="#64748b">Open red endpoints indicate pipe ends without a linked network node. Verify topology, design data and project standards before issue.</text></svg>`;
}
