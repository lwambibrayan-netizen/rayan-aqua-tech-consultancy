/** Searchable command registry for the React AquaCAD workspace.
 * This registry intentionally lists only commands backed by real workspace actions.
 * The uploaded standalone shell is a navigation reference, not an engine.
 */
export type CadToolAction =
  | 'draw-line' | 'draw-polyline' | 'draw-rectangle' | 'draw-circle' | 'draw-ellipse' | 'draw-arc'
  | 'select' | 'erase' | 'undo' | 'redo' | 'pan' | 'zoom-extents'
  | 'toggle-osnap' | 'toggle-grid' | 'toggle-ortho' | 'toggle-polar'
  | 'dimension' | 'text' | 'leader' | 'save' | 'open-dxf'
  | 'water-pipe' | 'water-bend' | 'water-tee' | 'water-reducer' | 'water-valve' | 'water-pump' | 'water-tank'
  | 'run-epanet' | 'import-epanet' | 'export-epanet' | 'export-dxf' | 'export-pid'
  | 'export-profile' | 'export-isometric' | 'export-boq' | 'clash-check' | 'drawing-audit'
  | 'open-modify' | 'open-manage' | 'open-water-network' | 'open-view' | 'open-output' | 'open-annotate' | 'open-insert';

export type CadToolDefinition = {
  id: string;
  label: string;
  aliases: string[];
  tab: 'Home'|'Modify'|'Insert'|'Annotate'|'Water Network'|'Analyze'|'View'|'Output';
  group: string;
  action: CadToolAction;
  keywords: string[];
};

export const CAD_TOOL_REGISTRY: CadToolDefinition[] = [
  {id:'aq.draw.line',label:'Line',aliases:['L','LINE'],tab:'Home',group:'Draw',action:'draw-line',keywords:['segment','straight']},
  {id:'aq.draw.polyline',label:'Polyline',aliases:['PL','PLINE'],tab:'Home',group:'Draw',action:'draw-polyline',keywords:['route','continuous']},
  {id:'aq.draw.rectangle',label:'Rectangle',aliases:['REC','RECT'],tab:'Home',group:'Draw',action:'draw-rectangle',keywords:['box']},
  {id:'aq.draw.circle',label:'Circle',aliases:['C'],tab:'Home',group:'Draw',action:'draw-circle',keywords:['diameter','radius']},
  {id:'aq.draw.ellipse',label:'Ellipse',aliases:['EL'],tab:'Home',group:'Draw',action:'draw-ellipse',keywords:['oval']},
  {id:'aq.draw.arc',label:'Arc',aliases:['A'],tab:'Home',group:'Draw',action:'draw-arc',keywords:['curve']},
  {id:'aq.select',label:'Select',aliases:['SELECT','ESC'],tab:'Home',group:'Modify',action:'select',keywords:['pick','selection']},
  {id:'aq.mod.erase',label:'Erase',aliases:['E','ERASE','DELETE'],tab:'Home',group:'Modify',action:'erase',keywords:['remove','delete entity']},
  {id:'aq.edit.undo',label:'Undo',aliases:['U','UNDO'],tab:'Home',group:'Modify',action:'undo',keywords:['revert']},
  {id:'aq.edit.redo',label:'Redo',aliases:['REDO'],tab:'Home',group:'Modify',action:'redo',keywords:['restore']},
  {id:'aq.view.pan',label:'Pan',aliases:['P','PAN'],tab:'View',group:'Navigate',action:'pan',keywords:['move view','hand']},
  {id:'aq.view.zoom-extents',label:'Zoom Extents',aliases:['Z','ZE','Z E','ZOOM EXTENTS'],tab:'View',group:'Navigate',action:'zoom-extents',keywords:['fit drawing','fit all']},
  {id:'aq.settings.osnap',label:'Object Snap',aliases:['OSNAP','F3'],tab:'Home',group:'Precision',action:'toggle-osnap',keywords:['endpoint','midpoint','intersection']},
  {id:'aq.settings.grid',label:'Grid Snap',aliases:['GRID','F9'],tab:'Home',group:'Precision',action:'toggle-grid',keywords:['grid']},
  {id:'aq.settings.ortho',label:'Ortho',aliases:['ORTHO','F8'],tab:'Home',group:'Precision',action:'toggle-ortho',keywords:['horizontal','vertical']},
  {id:'aq.settings.polar',label:'Polar Tracking',aliases:['POLAR','F10'],tab:'Home',group:'Precision',action:'toggle-polar',keywords:['angle','tracking']},
  {id:'aq.ann.dimension',label:'Dimension',aliases:['DIM','DIMENSION'],tab:'Annotate',group:'Dimensions',action:'dimension',keywords:['measure','aligned','linear','angular']},
  {id:'aq.ann.text',label:'Text',aliases:['T','TEXT','MTEXT'],tab:'Annotate',group:'Text & Leaders',action:'text',keywords:['note','label']},
  {id:'aq.ann.leader',label:'Leader',aliases:['MLEADER','LEADER'],tab:'Annotate',group:'Text & Leaders',action:'leader',keywords:['callout']},
  {id:'aq.file.save',label:'Save Drawing',aliases:['SAVE','QSAVE'],tab:'Home',group:'Files',action:'save',keywords:['persist']},
  {id:'aq.file.open',label:'Open / Import DXF',aliases:['OPEN','DXF','IMPORT'],tab:'Insert',group:'Files',action:'open-dxf',keywords:['drawing','import']},
  {id:'aq.water.pipe',label:'Water Pipe Route',aliases:['PIPE','WPIPE'],tab:'Water Network',group:'Pipes & Fittings',action:'water-pipe',keywords:['main','pipeline']},
  {id:'aq.water.bend',label:'Water Bend',aliases:['BEND'],tab:'Water Network',group:'Pipes & Fittings',action:'water-bend',keywords:['elbow']},
  {id:'aq.water.tee',label:'Water Tee',aliases:['TEE'],tab:'Water Network',group:'Pipes & Fittings',action:'water-tee',keywords:['branch']},
  {id:'aq.water.reducer',label:'Water Reducer',aliases:['REDUCER'],tab:'Water Network',group:'Pipes & Fittings',action:'water-reducer',keywords:['diameter transition']},
  {id:'aq.water.valve',label:'Water Valve',aliases:['VALVE','PRV'],tab:'Water Network',group:'Valves',action:'water-valve',keywords:['gate','check','pressure reducing']},
  {id:'aq.water.pump',label:'Water Pump',aliases:['PUMP'],tab:'Water Network',group:'Equipment',action:'water-pump',keywords:['booster']},
  {id:'aq.water.tank',label:'Water Tank',aliases:['TANK'],tab:'Water Network',group:'Equipment',action:'water-tank',keywords:['reservoir storage']},
  {id:'aq.hyd.run',label:'Run EPANET Hydraulics',aliases:['RUN EPANET','EPANET','HYDRAULICS'],tab:'Analyze',group:'Hydraulic Analysis',action:'run-epanet',keywords:['simulation','network solver']},
  {id:'aq.io.inp-import',label:'Import EPANET INP',aliases:['INPIMPORT'],tab:'Analyze',group:'Hydraulic Analysis',action:'import-epanet',keywords:['network import']},
  {id:'aq.io.inp-export',label:'Export EPANET INP',aliases:['INPEXPORT'],tab:'Output',group:'Export',action:'export-epanet',keywords:['network export']},
  {id:'aq.io.dxf-export',label:'Export DXF',aliases:['DXFOUT'],tab:'Output',group:'Export',action:'export-dxf',keywords:['drawing exchange']},
  {id:'aq.pid.export',label:'Export P&ID SVG',aliases:['PIDOUT'],tab:'Output',group:'Engineering outputs',action:'export-pid',keywords:['schematic']},
  {id:'aq.profile.export',label:'Export Pipe Profiles CSV',aliases:['PROFILEOUT'],tab:'Output',group:'Engineering outputs',action:'export-profile',keywords:['longitudinal profile','terrain']},
  {id:'aq.iso.export',label:'Export Water Isometric SVG',aliases:['ISOOUT'],tab:'Output',group:'Engineering outputs',action:'export-isometric',keywords:['isometric']},
  {id:'aq.boq.export',label:'Export Water BOQ CSV',aliases:['BOQ','BOQOUT'],tab:'Output',group:'Engineering outputs',action:'export-boq',keywords:['bill of quantities','takeoff']},
  {id:'aq.clash.run',label:'Check Pipe Clashes',aliases:['CLASH'],tab:'Analyze',group:'3D Pipe Clearance',action:'clash-check',keywords:['interference','clearance']},
  {id:'aq.audit.run',label:'Drawing Audit',aliases:['AUDIT','CHECK'],tab:'Analyze',group:'Review Results',action:'drawing-audit',keywords:['validation','errors']},
  {id:'aq.ribbon.modify',label:'Modify Tools',aliases:['MODIFY'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['move','copy','rotate','trim','extend','fillet','chamfer','offset']},
  {id:'aq.ribbon.water',label:'Water Network Tools',aliases:['WATER','PIPING'],tab:'Water Network',group:'Pipes & Fittings',action:'open-water-network',keywords:['pipe','valve','pump']},
  {id:'aq.ribbon.view',label:'View Tools',aliases:['VIEW'],tab:'View',group:'Navigate',action:'open-view',keywords:['pan','zoom']},
  {id:'aq.ribbon.output',label:'Drawing Outputs',aliases:['OUTPUT'],tab:'Output',group:'Export',action:'open-output',keywords:['plot','pdf','reports']},
  {id:'aq.ribbon.annotate',label:'Annotation Tools',aliases:['ANNOTATE'],tab:'Annotate',group:'Dimensions',action:'open-annotate',keywords:['dimension','text']},
  {id:'aq.mod.move',label:'Move',aliases:['M'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['translate','displace']},
  {id:'aq.mod.copy',label:'Copy',aliases:['CO'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['duplicate']},
  {id:'aq.mod.rotate',label:'Rotate',aliases:['RO'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['turn','angle']},
  {id:'aq.mod.mirror',label:'Mirror',aliases:['MI'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['reflect']},
  {id:'aq.mod.scale',label:'Scale',aliases:['SC'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['resize']},
  {id:'aq.mod.stretch',label:'Stretch',aliases:['S'],tab:'Modify',group:'Grip & Preview',action:'open-modify',keywords:['deform']},
  {id:'aq.mod.trim',label:'Trim',aliases:['TR'],tab:'Modify',group:'Geometry Editing',action:'open-modify',keywords:['cut']},
  {id:'aq.mod.extend',label:'Extend',aliases:['EX'],tab:'Modify',group:'Geometry Editing',action:'open-modify',keywords:['lengthen']},
  {id:'aq.mod.fillet',label:'Fillet',aliases:['F'],tab:'Modify',group:'Geometry Editing',action:'open-modify',keywords:['round corner']},
  {id:'aq.mod.chamfer',label:'Chamfer',aliases:['CHA'],tab:'Modify',group:'Geometry Editing',action:'open-modify',keywords:['bevel corner']},
  {id:'aq.mod.offset',label:'Offset',aliases:['O'],tab:'Modify',group:'Geometry Editing',action:'open-modify',keywords:['parallel copy']},
  {id:'aq.mod.array',label:'Rectangular Array',aliases:['AR'],tab:'Modify',group:'Transform',action:'open-modify',keywords:['pattern','repeat']},
  {id:'aq.ann.dimension-linear',label:'Linear Dimension',aliases:['DIMLINEAR'],tab:'Annotate',group:'Dimensions',action:'dimension',keywords:['horizontal','vertical','measurement']},
  {id:'aq.ann.dimension-aligned',label:'Aligned Dimension',aliases:['DIMALIGNED'],tab:'Annotate',group:'Dimensions',action:'dimension',keywords:['parallel dimension']},
  {id:'aq.layer.manager',label:'Layer Manager',aliases:['LA','LAYER'],tab:'Home',group:'Layers',action:'open-manage',keywords:['layer properties','visibility','lock']},
  {id:'aq.block.insert',label:'Insert Engineering Block',aliases:['INSERTBLOCK'],tab:'Insert',group:'Blocks & References',action:'open-insert',keywords:['symbol library','component']},
];

const normalize = (value:string) => value.trim().toUpperCase().replace(/\s+/g,' ');
export function findCadTool(query:string): CadToolDefinition | undefined {
  const value=normalize(query);
  if(!value)return undefined;
  return CAD_TOOL_REGISTRY.find(tool=>normalize(tool.label)===value || normalize(tool.id)===value || tool.aliases.some(alias=>normalize(alias)===value));
}
export function searchCadTools(query:string, limit=8): CadToolDefinition[] {
  const value=normalize(query);
  if(!value)return [];
  const tokens=value.split(' ');
  const matches = CAD_TOOL_REGISTRY.filter(tool=>{
    const haystack=[tool.label,tool.id,tool.tab,tool.group,...tool.aliases,...tool.keywords].join(' ').toUpperCase();
    return tokens.every(token=>haystack.includes(token));
  });
  const score = (tool:CadToolDefinition) => {
    const label=normalize(tool.label), id=normalize(tool.id), aliases=tool.aliases.map(normalize);
    if(label===value||id===value||aliases.includes(value))return 0;
    if(label.startsWith(value)||aliases.some(alias=>alias.startsWith(value)))return 1;
    return 2;
  };
  return matches.map((tool,index)=>({tool,index})).sort((a,b)=>score(a.tool)-score(b.tool)||a.index-b.index)
    .slice(0,Math.max(1,limit)).map(item=>item.tool);
}
