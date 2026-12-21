/** Searchable command registry for the project-scoped AquaCAD engine.
 * The V3 shell is the visible command surface; this registry routes its commands
 * and variants into native drawing operations or the appropriate engine workbench.
 */
export type CadToolAction =
  | 'draw-line' | 'draw-polyline' | 'draw-polygon' | 'draw-spline' | 'draw-revision-cloud' | 'draw-rectangle' | 'draw-circle' | 'draw-ellipse' | 'draw-arc'
  | 'select' | 'erase' | 'undo' | 'redo' | 'pan' | 'zoom-extents'
  | 'toggle-osnap' | 'toggle-grid' | 'toggle-ortho' | 'toggle-polar'
  | 'dimension' | 'text' | 'leader' | 'save' | 'open-dxf'
  | 'water-pipe' | 'water-bend' | 'water-tee' | 'water-reducer' | 'water-valve' | 'water-pump' | 'water-tank'
  | 'run-epanet' | 'import-epanet' | 'export-epanet' | 'export-dxf' | 'export-pid'
  | 'export-profile' | 'export-isometric' | 'export-boq' | 'clash-check' | 'drawing-audit' | 'new-drawing' | 'open-modify' | 'open-manage' | 'open-water-network' | 'open-view' | 'open-output' | 'open-annotate' | 'open-insert';

export type CadToolDefinition = {
  id: string;
  label: string;
  aliases: string[];
  tab: string;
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
  return ALL_CAD_TOOL_REGISTRY.find(tool=>normalize(tool.label)===value || normalize(tool.id)===value || tool.aliases.some(alias=>normalize(alias)===value));
}
export function searchCadTools(query:string, limit=8): CadToolDefinition[] {
  const value=normalize(query);
  if(!value)return [];
  const tokens=value.split(' ');
  const matches = ALL_CAD_TOOL_REGISTRY.filter(tool=>{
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


/** Resolve commands emitted by the V3 shell by exact identity only.
 *
 * Fuzzy matching is intentionally excluded from execution routing: a partial
 * label can match an unrelated command (for example, a "View" or "Copy"
 * variant) and silently dispatch the wrong operation. Search remains available
 * for discovery, but a command can execute only when its ID, exact label, or
 * explicit alias is registered.
 */
export function resolveCadTool(id: string, label: string): CadToolDefinition | undefined {
  return findCadTool(id) || findCadTool(label);
}


/** Exact command catalogue extracted from the user-supplied AquaCAD Workspace Shell V3. */
export const V3_SHELL_COMMANDS: CadToolDefinition[] = [
  {
    "id": "aq.draw.line",
    "label": "Line",
    "aliases": [
      "L"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-line",
    "keywords": [
      "draw",
      "line",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.polyline",
    "label": "Polyline",
    "aliases": [
      "PL"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-polyline",
    "keywords": [
      "draw",
      "polyline",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle",
    "label": "Circle",
    "aliases": [
      "C"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.center.radius",
    "label": "Circle: Center Radius",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.center.diameter",
    "label": "Circle: Center Diameter",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.2.point",
    "label": "Circle: 2-Point",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.3.point",
    "label": "Circle: 3-Point",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.tan.tan.radius",
    "label": "Circle: Tan Tan Radius",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.circle.tan.tan.tan",
    "label": "Circle: Tan Tan Tan",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-circle",
    "keywords": [
      "draw",
      "circle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc",
    "label": "Arc",
    "aliases": [
      "A"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.3.point",
    "label": "Arc: 3-Point",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.center.end",
    "label": "Arc: Start Center End",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.center.angle",
    "label": "Arc: Start Center Angle",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.center.length",
    "label": "Arc: Start Center Length",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.end.angle",
    "label": "Arc: Start End Angle",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.end.direction",
    "label": "Arc: Start End Direction",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.start.end.radius",
    "label": "Arc: Start End Radius",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.center.start.end",
    "label": "Arc: Center Start End",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.center.start.angle",
    "label": "Arc: Center Start Angle",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.center.start.length",
    "label": "Arc: Center Start Length",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.arc.continue",
    "label": "Arc: Continue",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-arc",
    "keywords": [
      "draw",
      "arc",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.rectangle",
    "label": "Rectangle",
    "aliases": [
      "REC"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-rectangle",
    "keywords": [
      "draw",
      "rectangle",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.polygon",
    "label": "Polygon",
    "aliases": [
      "POL"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-polygon",
    "keywords": [
      "draw",
      "polygon",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.ellipse",
    "label": "Ellipse",
    "aliases": [
      "EL"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-ellipse",
    "keywords": [
      "draw",
      "ellipse",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.ellipse.center",
    "label": "Ellipse: Center",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-ellipse",
    "keywords": [
      "draw",
      "ellipse",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.ellipse.axis.end",
    "label": "Ellipse: Axis End",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-ellipse",
    "keywords": [
      "draw",
      "ellipse",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.ellipse.elliptical.arc",
    "label": "Ellipse: Elliptical Arc",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-ellipse",
    "keywords": [
      "draw",
      "ellipse",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.hatch",
    "label": "Hatch",
    "aliases": [
      "H"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "hatch",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.spline",
    "label": "Spline",
    "aliases": [
      "SPL"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-spline",
    "keywords": [
      "draw",
      "spline",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.spline.fit.points",
    "label": "Spline: Fit Points",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-spline",
    "keywords": [
      "draw",
      "spline",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.spline.control.vertices",
    "label": "Spline: Control Vertices",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-spline",
    "keywords": [
      "draw",
      "spline",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.gradient",
    "label": "Gradient",
    "aliases": [
      "GD"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "gradient",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.point",
    "label": "Point",
    "aliases": [
      "PO"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "point",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.boundary",
    "label": "Boundary",
    "aliases": [
      "BO"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "boundary",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.region",
    "label": "Region",
    "aliases": [
      "REG"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "region",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.divide",
    "label": "Divide",
    "aliases": [
      "DIV"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "divide",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.measure.points",
    "label": "Measure Points",
    "aliases": [
      "ME"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "dimension",
    "keywords": [
      "draw",
      "measure points",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.revision.cloud",
    "label": "Revision Cloud",
    "aliases": [
      "REVC"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-revision-cloud",
    "keywords": [
      "draw",
      "revision cloud",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.wipeout",
    "label": "Wipeout",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "wipeout",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.construction.line",
    "label": "Construction Line",
    "aliases": [
      "XL"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-line",
    "keywords": [
      "draw",
      "construction line",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.ray",
    "label": "Ray",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-line",
    "keywords": [
      "draw",
      "ray",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.donut",
    "label": "Donut",
    "aliases": [
      "DO"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-modify",
    "keywords": [
      "draw",
      "donut",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.helix",
    "label": "Helix",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "open-view",
    "keywords": [
      "draw",
      "helix",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.multiline",
    "label": "Multiline",
    "aliases": [
      "ML"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-polyline",
    "keywords": [
      "draw",
      "multiline",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.slot",
    "label": "Slot",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "draw-rectangle",
    "keywords": [
      "draw",
      "slot",
      "home > draw"
    ]
  },
  {
    "id": "aq.draw.table",
    "label": "Table",
    "aliases": [
      "TB"
    ],
    "tab": "Home",
    "group": "Draw",
    "action": "open-annotate",
    "keywords": [
      "draw",
      "table",
      "home > draw"
    ]
  },
  {
    "id": "aq.mod.move",
    "label": "Move",
    "aliases": [
      "M"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "move",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.copy",
    "label": "Copy",
    "aliases": [
      "CO"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "copy",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.stretch",
    "label": "Stretch",
    "aliases": [
      "S"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "stretch",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.rotate",
    "label": "Rotate",
    "aliases": [
      "RO"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "rotate",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.mirror",
    "label": "Mirror",
    "aliases": [
      "MI"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "mirror",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.scale",
    "label": "Scale",
    "aliases": [
      "SC"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "scale",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.trim",
    "label": "Trim",
    "aliases": [
      "TR"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "trim",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.fillet",
    "label": "Fillet",
    "aliases": [
      "F"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "fillet",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.array",
    "label": "Array",
    "aliases": [
      "AR"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "array",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.array.rectangular",
    "label": "Array: Rectangular",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "array",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.array.polar",
    "label": "Array: Polar",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "array",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.array.path",
    "label": "Array: Path",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "array",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.erase",
    "label": "Erase",
    "aliases": [
      "E"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "erase",
    "keywords": [
      "mod",
      "erase",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.explode",
    "label": "Explode",
    "aliases": [
      "X"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "explode",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.offset",
    "label": "Offset",
    "aliases": [
      "O"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "offset",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.chamfer",
    "label": "Chamfer",
    "aliases": [
      "CHA"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "chamfer",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.blend",
    "label": "Blend",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "blend",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.extend",
    "label": "Extend",
    "aliases": [
      "EX"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "extend",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.break",
    "label": "Break",
    "aliases": [
      "BR"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "break",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.break.at.point",
    "label": "Break at Point",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "break at point",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.join",
    "label": "Join",
    "aliases": [
      "J"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "join",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.lengthen",
    "label": "Lengthen",
    "aliases": [
      "LEN"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "lengthen",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.align",
    "label": "Align",
    "aliases": [
      "AL"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "align",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.overkill",
    "label": "Overkill",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "overkill",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.edit.polyline",
    "label": "Edit Polyline",
    "aliases": [
      "PE"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "edit polyline",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.edit.spline",
    "label": "Edit Spline",
    "aliases": [
      "SPE"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "edit spline",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.edit.hatch",
    "label": "Edit Hatch",
    "aliases": [
      "HE"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "edit hatch",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.reverse",
    "label": "Reverse",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "reverse",
      "home > modify"
    ]
  },
  {
    "id": "aq.mod.draw.order",
    "label": "Draw Order",
    "aliases": [
      "DR"
    ],
    "tab": "Home",
    "group": "Modify",
    "action": "open-modify",
    "keywords": [
      "mod",
      "draw order",
      "home > modify"
    ]
  },
  {
    "id": "aq.ann.text",
    "label": "Text",
    "aliases": [
      "T"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "text",
    "keywords": [
      "ann",
      "text",
      "home > annotation annotate > text"
    ]
  },
  {
    "id": "aq.ann.dimension",
    "label": "Dimension",
    "aliases": [
      "DIM"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.linear",
    "label": "Dimension: Linear",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.aligned",
    "label": "Dimension: Aligned",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.angular",
    "label": "Dimension: Angular",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.arc.length",
    "label": "Dimension: Arc Length",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.radius",
    "label": "Dimension: Radius",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.diameter",
    "label": "Dimension: Diameter",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.jogged",
    "label": "Dimension: Jogged",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.dimension.ordinate",
    "label": "Dimension: Ordinate",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.linear",
    "label": "Linear",
    "aliases": [
      "DLI"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "linear",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.leader",
    "label": "Leader",
    "aliases": [
      "MLD"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "leader",
    "keywords": [
      "ann",
      "leader",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.table",
    "label": "Table",
    "aliases": [
      "TB"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "table",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.single.line.text",
    "label": "Single-line Text",
    "aliases": [
      "DT"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "text",
    "keywords": [
      "ann",
      "single-line text",
      "home > annotation annotate > text"
    ]
  },
  {
    "id": "aq.ann.quick.dimension",
    "label": "Quick Dimension",
    "aliases": [
      "QDIM"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "quick dimension",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.baseline",
    "label": "Baseline",
    "aliases": [
      "DBA"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "baseline",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.continue",
    "label": "Continue",
    "aliases": [
      "DCO"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "continue",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.text.style",
    "label": "Text Style",
    "aliases": [
      "ST"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "text",
    "keywords": [
      "ann",
      "text style",
      "home > annotation annotate > text"
    ]
  },
  {
    "id": "aq.ann.dimension.style",
    "label": "Dimension Style",
    "aliases": [
      "D"
    ],
    "tab": "Home",
    "group": "Annotation",
    "action": "dimension",
    "keywords": [
      "ann",
      "dimension style",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.multileader.style",
    "label": "Multileader Style",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "leader",
    "keywords": [
      "ann",
      "multileader style",
      "home > annotation"
    ]
  },
  {
    "id": "aq.ann.table.style",
    "label": "Table Style",
    "aliases": [],
    "tab": "Home",
    "group": "Annotation",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "table style",
      "home > annotation"
    ]
  },
  {
    "id": "aq.lay.layer.properties",
    "label": "Layer Properties",
    "aliases": [
      "LA"
    ],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "layer properties",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.make.current",
    "label": "Make Current",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "make current",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.match.layer",
    "label": "Match Layer",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "match layer",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.previous.layer",
    "label": "Previous Layer",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "previous layer",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.isolate",
    "label": "Isolate",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "isolate",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.unisolate",
    "label": "Unisolate",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "unisolate",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.freeze",
    "label": "Freeze",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "freeze",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.off",
    "label": "Off",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "off",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.lock",
    "label": "Lock",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "lock",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.unlock",
    "label": "Unlock",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "unlock",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.merge",
    "label": "Merge",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "merge",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.delete",
    "label": "Delete",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "delete",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.walk",
    "label": "Walk",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "walk",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.layer.states",
    "label": "Layer States",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "layer states",
      "home > layers"
    ]
  },
  {
    "id": "aq.lay.layer.translator",
    "label": "Layer Translator",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-manage",
    "keywords": [
      "lay",
      "layer translator",
      "home > layers"
    ]
  },
  {
    "id": "aq.blk.insert",
    "label": "Insert",
    "aliases": [
      "I"
    ],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "insert",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.insert.current.drawing",
    "label": "Insert: Current Drawing",
    "aliases": [],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "insert",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.insert.recent",
    "label": "Insert: Recent",
    "aliases": [],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "insert",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.insert.library",
    "label": "Insert: Library",
    "aliases": [],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "insert",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.create.block",
    "label": "Create Block",
    "aliases": [
      "B"
    ],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "create block",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.edit.block",
    "label": "Edit Block",
    "aliases": [
      "BE"
    ],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "edit block",
      "home > block insert > block"
    ]
  },
  {
    "id": "aq.blk.edit.attributes",
    "label": "Edit Attributes",
    "aliases": [],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "edit attributes",
      "home > block"
    ]
  },
  {
    "id": "aq.blk.define.attributes",
    "label": "Define Attributes",
    "aliases": [
      "ATT"
    ],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "define attributes",
      "home > block insert > block definition"
    ]
  },
  {
    "id": "aq.blk.write.block",
    "label": "Write Block",
    "aliases": [
      "W"
    ],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "write block",
      "home > block insert > block definition"
    ]
  },
  {
    "id": "aq.blk.base.point",
    "label": "Base Point",
    "aliases": [],
    "tab": "Home",
    "group": "Block",
    "action": "open-insert",
    "keywords": [
      "blk",
      "base point",
      "home > block"
    ]
  },
  {
    "id": "aq.prop.match.properties",
    "label": "Match Properties",
    "aliases": [
      "MA"
    ],
    "tab": "Home",
    "group": "Properties",
    "action": "open-manage",
    "keywords": [
      "prop",
      "match properties",
      "home > properties"
    ]
  },
  {
    "id": "aq.prop.properties",
    "label": "Properties",
    "aliases": [
      "PR"
    ],
    "tab": "Home",
    "group": "Properties",
    "action": "open-manage",
    "keywords": [
      "prop",
      "properties",
      "home > properties"
    ]
  },
  {
    "id": "aq.prop.list",
    "label": "List",
    "aliases": [
      "LI"
    ],
    "tab": "Home",
    "group": "Properties",
    "action": "open-manage",
    "keywords": [
      "prop",
      "list",
      "home > properties"
    ]
  },
  {
    "id": "aq.prop.plot.style",
    "label": "Plot Style",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "export-dxf",
    "keywords": [
      "prop",
      "plot style",
      "home > properties"
    ]
  },
  {
    "id": "aq.grp.group",
    "label": "Group",
    "aliases": [
      "G"
    ],
    "tab": "Home",
    "group": "Groups",
    "action": "open-modify",
    "keywords": [
      "grp",
      "group",
      "home > groups"
    ]
  },
  {
    "id": "aq.grp.ungroup",
    "label": "Ungroup",
    "aliases": [],
    "tab": "Home",
    "group": "Groups",
    "action": "open-modify",
    "keywords": [
      "grp",
      "ungroup",
      "home > groups"
    ]
  },
  {
    "id": "aq.grp.group.edit",
    "label": "Group Edit",
    "aliases": [],
    "tab": "Home",
    "group": "Groups",
    "action": "open-modify",
    "keywords": [
      "grp",
      "group edit",
      "home > groups"
    ]
  },
  {
    "id": "aq.grp.group.manager",
    "label": "Group Manager",
    "aliases": [],
    "tab": "Home",
    "group": "Groups",
    "action": "open-modify",
    "keywords": [
      "grp",
      "group manager",
      "home > groups"
    ]
  },
  {
    "id": "aq.grp.selectable",
    "label": "Selectable",
    "aliases": [],
    "tab": "Home",
    "group": "Groups",
    "action": "open-modify",
    "keywords": [
      "grp",
      "selectable",
      "home > groups"
    ]
  },
  {
    "id": "aq.inq.measure",
    "label": "Measure",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.measure.distance",
    "label": "Measure: Distance",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.measure.radius",
    "label": "Measure: Radius",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.measure.angle",
    "label": "Measure: Angle",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.measure.area",
    "label": "Measure: Area",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.measure.volume",
    "label": "Measure: Volume",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "measure",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.quick.calculator",
    "label": "Quick Calculator",
    "aliases": [
      "QC"
    ],
    "tab": "Home",
    "group": "Utilities",
    "action": "open-modify",
    "keywords": [
      "inq",
      "quick calculator",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.id.point",
    "label": "ID Point",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "dimension",
    "keywords": [
      "inq",
      "id point",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.select.similar",
    "label": "Select Similar",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "open-modify",
    "keywords": [
      "inq",
      "select similar",
      "home > utilities"
    ]
  },
  {
    "id": "aq.inq.quick.select",
    "label": "Quick Select",
    "aliases": [],
    "tab": "Home",
    "group": "Utilities",
    "action": "open-modify",
    "keywords": [
      "inq",
      "quick select",
      "home > utilities"
    ]
  },
  {
    "id": "aq.clip.paste",
    "label": "Paste",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "paste",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.paste.paste",
    "label": "Paste: Paste",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "paste",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.paste.paste.as.block",
    "label": "Paste: Paste as Block",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "paste",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.paste.paste.to.original.coordinates",
    "label": "Paste: Paste to Original Coordinates",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "paste",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.paste.paste.special",
    "label": "Paste: Paste Special",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "paste",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.cut",
    "label": "Cut",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "cut",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.copy.clip",
    "label": "Copy Clip",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "copy clip",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.clip.copy.with.base.point",
    "label": "Copy with Base Point",
    "aliases": [],
    "tab": "Home",
    "group": "Clipboard",
    "action": "open-modify",
    "keywords": [
      "clip",
      "copy with base point",
      "home > clipboard"
    ]
  },
  {
    "id": "aq.view.base.point",
    "label": "Base Point",
    "aliases": [
      "BASE"
    ],
    "tab": "Home",
    "group": "View",
    "action": "open-view",
    "keywords": [
      "view",
      "base point",
      "home > view"
    ]
  },
  {
    "id": "aq.view.named.views",
    "label": "Named Views",
    "aliases": [
      "V"
    ],
    "tab": "Home",
    "group": "View",
    "action": "open-view",
    "keywords": [
      "view",
      "named views",
      "home > view"
    ]
  },
  {
    "id": "aq.view.ucs",
    "label": "UCS",
    "aliases": [],
    "tab": "Home",
    "group": "View",
    "action": "open-view",
    "keywords": [
      "view",
      "ucs",
      "home > view"
    ]
  },
  {
    "id": "aq.view.visual.style",
    "label": "Visual Style",
    "aliases": [],
    "tab": "Home",
    "group": "View",
    "action": "open-view",
    "keywords": [
      "view",
      "visual style",
      "home > view"
    ]
  },
  {
    "id": "aq.view.viewport.configuration",
    "label": "Viewport Configuration",
    "aliases": [],
    "tab": "Home",
    "group": "View",
    "action": "open-view",
    "keywords": [
      "view",
      "viewport configuration",
      "home > view"
    ]
  },
  {
    "id": "aq.blk.manage.attributes",
    "label": "Manage Attributes",
    "aliases": [],
    "tab": "Insert",
    "group": "Block Definition",
    "action": "open-insert",
    "keywords": [
      "blk",
      "manage attributes",
      "insert > block definition"
    ]
  },
  {
    "id": "aq.blk.synchronize.attributes",
    "label": "Synchronize Attributes",
    "aliases": [],
    "tab": "Insert",
    "group": "Block Definition",
    "action": "open-insert",
    "keywords": [
      "blk",
      "synchronize attributes",
      "insert > block definition"
    ]
  },
  {
    "id": "aq.ref.attach",
    "label": "Attach",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.attach.xref",
    "label": "Attach: Xref",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.attach.image",
    "label": "Attach: Image",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.attach.pdf.underlay",
    "label": "Attach: PDF Underlay",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.attach.dgn.underlay",
    "label": "Attach: DGN Underlay",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.attach.point.cloud",
    "label": "Attach: Point Cloud",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "attach",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.clip",
    "label": "Clip",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "clip",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.frames",
    "label": "Frames",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "frames",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.adjust",
    "label": "Adjust",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "adjust",
      "insert > reference"
    ]
  },
  {
    "id": "aq.ref.fade",
    "label": "Fade",
    "aliases": [],
    "tab": "Insert",
    "group": "Reference",
    "action": "open-insert",
    "keywords": [
      "ref",
      "fade",
      "insert > reference"
    ]
  },
  {
    "id": "aq.io.pdf.import",
    "label": "PDF Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "pdf import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.svg.import",
    "label": "SVG Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "svg import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.step.import",
    "label": "STEP Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "step import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.iges.import",
    "label": "IGES Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "iges import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.stl.import",
    "label": "STL Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "stl import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.dxf.import",
    "label": "DXF Import",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-dxf",
    "keywords": [
      "io",
      "dxf import",
      "insert > import"
    ]
  },
  {
    "id": "aq.io.image.trace",
    "label": "Image Trace",
    "aliases": [],
    "tab": "Insert",
    "group": "Import",
    "action": "open-insert",
    "keywords": [
      "io",
      "image trace",
      "insert > import"
    ]
  },
  {
    "id": "aq.data.data.link",
    "label": "Data Link",
    "aliases": [],
    "tab": "Insert",
    "group": "Data",
    "action": "open-insert",
    "keywords": [
      "data",
      "data link",
      "insert > data"
    ]
  },
  {
    "id": "aq.data.extract.data",
    "label": "Extract Data",
    "aliases": [],
    "tab": "Insert",
    "group": "Data",
    "action": "open-insert",
    "keywords": [
      "data",
      "extract data",
      "insert > data"
    ]
  },
  {
    "id": "aq.data.link.fields",
    "label": "Link Fields",
    "aliases": [],
    "tab": "Insert",
    "group": "Data",
    "action": "open-insert",
    "keywords": [
      "data",
      "link fields",
      "insert > data"
    ]
  },
  {
    "id": "aq.cont.tool.palettes",
    "label": "Tool Palettes",
    "aliases": [],
    "tab": "Insert",
    "group": "Content",
    "action": "open-insert",
    "keywords": [
      "cont",
      "tool palettes",
      "insert > content"
    ]
  },
  {
    "id": "aq.cont.content.browser",
    "label": "Content Browser",
    "aliases": [],
    "tab": "Insert",
    "group": "Content",
    "action": "open-insert",
    "keywords": [
      "cont",
      "content browser",
      "insert > content"
    ]
  },
  {
    "id": "aq.ann.spell.check",
    "label": "Spell Check",
    "aliases": [],
    "tab": "Annotate",
    "group": "Text",
    "action": "drawing-audit",
    "keywords": [
      "ann",
      "spell check",
      "annotate > text"
    ]
  },
  {
    "id": "aq.ann.find",
    "label": "Find",
    "aliases": [],
    "tab": "Annotate",
    "group": "Text",
    "action": "open-annotate",
    "keywords": [
      "ann",
      "find",
      "annotate > text"
    ]
  },
  {
    "id": "aq.ann.scale.text",
    "label": "Scale Text",
    "aliases": [],
    "tab": "Annotate",
    "group": "Text",
    "action": "text",
    "keywords": [
      "ann",
      "scale text",
      "annotate > text"
    ]
  },
  {
    "id": "aq.ann.justify.text",
    "label": "Justify Text",
    "aliases": [],
    "tab": "Annotate",
    "group": "Text",
    "action": "text",
    "keywords": [
      "ann",
      "justify text",
      "annotate > text"
    ]
  },
  {
    "id": "aq.dim.dimension",
    "label": "Dimension",
    "aliases": [
      "DIM"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.linear",
    "label": "Dimension: Linear",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.aligned",
    "label": "Dimension: Aligned",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.angular",
    "label": "Dimension: Angular",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.arc.length",
    "label": "Dimension: Arc Length",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.radius",
    "label": "Dimension: Radius",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.diameter",
    "label": "Dimension: Diameter",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.jogged",
    "label": "Dimension: Jogged",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.ordinate",
    "label": "Dimension: Ordinate",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.baseline",
    "label": "Baseline",
    "aliases": [
      "DBA"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "baseline",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.continue",
    "label": "Continue",
    "aliases": [
      "DCO"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "continue",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.quick.dimension",
    "label": "Quick Dimension",
    "aliases": [
      "QDIM"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "quick dimension",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.update",
    "label": "Update",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "update",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.dimension.style",
    "label": "Dimension Style",
    "aliases": [
      "D"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "dimension",
    "keywords": [
      "dim",
      "dimension style",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.tolerance",
    "label": "Tolerance",
    "aliases": [
      "TOL"
    ],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "tolerance",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.inspect",
    "label": "Inspect",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "inspect",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.break",
    "label": "Break",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "break",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.space",
    "label": "Space",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "space",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.adjust",
    "label": "Adjust",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "adjust",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.reassociate",
    "label": "Reassociate",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "reassociate",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.dim.override",
    "label": "Override",
    "aliases": [],
    "tab": "Annotate",
    "group": "Dimensions",
    "action": "open-annotate",
    "keywords": [
      "dim",
      "override",
      "annotate > dimensions"
    ]
  },
  {
    "id": "aq.lead.multileader",
    "label": "Multileader",
    "aliases": [
      "MLD"
    ],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "multileader",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.lead.add.leader",
    "label": "Add Leader",
    "aliases": [],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "add leader",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.lead.remove.leader",
    "label": "Remove Leader",
    "aliases": [],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "remove leader",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.lead.align.leaders",
    "label": "Align Leaders",
    "aliases": [],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "align leaders",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.lead.collect.leaders",
    "label": "Collect Leaders",
    "aliases": [],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "collect leaders",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.lead.leader.style",
    "label": "Leader Style",
    "aliases": [],
    "tab": "Annotate",
    "group": "Leaders",
    "action": "leader",
    "keywords": [
      "lead",
      "leader style",
      "annotate > leaders"
    ]
  },
  {
    "id": "aq.tbl.table",
    "label": "Table",
    "aliases": [
      "TB"
    ],
    "tab": "Annotate",
    "group": "Tables",
    "action": "open-annotate",
    "keywords": [
      "tbl",
      "table",
      "annotate > tables"
    ]
  },
  {
    "id": "aq.tbl.table.style",
    "label": "Table Style",
    "aliases": [],
    "tab": "Annotate",
    "group": "Tables",
    "action": "open-annotate",
    "keywords": [
      "tbl",
      "table style",
      "annotate > tables"
    ]
  },
  {
    "id": "aq.tbl.edit.cell",
    "label": "Edit Cell",
    "aliases": [],
    "tab": "Annotate",
    "group": "Tables",
    "action": "open-annotate",
    "keywords": [
      "tbl",
      "edit cell",
      "annotate > tables"
    ]
  },
  {
    "id": "aq.tbl.insert.field",
    "label": "Insert Field",
    "aliases": [],
    "tab": "Annotate",
    "group": "Tables",
    "action": "open-annotate",
    "keywords": [
      "tbl",
      "insert field",
      "annotate > tables"
    ]
  },
  {
    "id": "aq.tbl.link.to.data",
    "label": "Link to Data",
    "aliases": [],
    "tab": "Annotate",
    "group": "Tables",
    "action": "open-annotate",
    "keywords": [
      "tbl",
      "link to data",
      "annotate > tables"
    ]
  },
  {
    "id": "aq.mark.revision.cloud",
    "label": "Revision Cloud",
    "aliases": [
      "REVC"
    ],
    "tab": "Annotate",
    "group": "Markup",
    "action": "draw-revision-cloud",
    "keywords": [
      "mark",
      "revision cloud",
      "annotate > markup"
    ]
  },
  {
    "id": "aq.mark.wipeout",
    "label": "Wipeout",
    "aliases": [],
    "tab": "Annotate",
    "group": "Markup",
    "action": "open-annotate",
    "keywords": [
      "mark",
      "wipeout",
      "annotate > markup"
    ]
  },
  {
    "id": "aq.mark.markup.set",
    "label": "Markup Set",
    "aliases": [],
    "tab": "Annotate",
    "group": "Markup",
    "action": "open-annotate",
    "keywords": [
      "mark",
      "markup set",
      "annotate > markup"
    ]
  },
  {
    "id": "aq.cen.center.mark",
    "label": "Center Mark",
    "aliases": [],
    "tab": "Annotate",
    "group": "Centerlines",
    "action": "open-insert",
    "keywords": [
      "cen",
      "center mark",
      "annotate > centerlines"
    ]
  },
  {
    "id": "aq.cen.centerline",
    "label": "Centerline",
    "aliases": [],
    "tab": "Annotate",
    "group": "Centerlines",
    "action": "open-insert",
    "keywords": [
      "cen",
      "centerline",
      "annotate > centerlines"
    ]
  },
  {
    "id": "aq.asc.add.current.scale",
    "label": "Add Current Scale",
    "aliases": [],
    "tab": "Annotate",
    "group": "Annotation Scaling",
    "action": "open-insert",
    "keywords": [
      "asc",
      "add current scale",
      "annotate > annotation scaling"
    ]
  },
  {
    "id": "aq.asc.delete.current.scale",
    "label": "Delete Current Scale",
    "aliases": [],
    "tab": "Annotate",
    "group": "Annotation Scaling",
    "action": "open-insert",
    "keywords": [
      "asc",
      "delete current scale",
      "annotate > annotation scaling"
    ]
  },
  {
    "id": "aq.asc.sync.scale.positions",
    "label": "Sync Scale Positions",
    "aliases": [],
    "tab": "Annotate",
    "group": "Annotation Scaling",
    "action": "open-insert",
    "keywords": [
      "asc",
      "sync scale positions",
      "annotate > annotation scaling"
    ]
  },
  {
    "id": "aq.asc.annotative.visibility",
    "label": "Annotative Visibility",
    "aliases": [],
    "tab": "Annotate",
    "group": "Annotation Scaling",
    "action": "open-insert",
    "keywords": [
      "asc",
      "annotative visibility",
      "annotate > annotation scaling"
    ]
  },
  {
    "id": "aq.asc.scale.list",
    "label": "Scale List",
    "aliases": [],
    "tab": "Annotate",
    "group": "Annotation Scaling",
    "action": "open-insert",
    "keywords": [
      "asc",
      "scale list",
      "annotate > annotation scaling"
    ]
  },
  {
    "id": "aq.con.coincident",
    "label": "Coincident",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "coincident",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.collinear",
    "label": "Collinear",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "collinear",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.concentric",
    "label": "Concentric",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "concentric",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.fix",
    "label": "Fix",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "fix",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.parallel",
    "label": "Parallel",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "parallel",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.perpendicular",
    "label": "Perpendicular",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "perpendicular",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.horizontal",
    "label": "Horizontal",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "horizontal",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.vertical",
    "label": "Vertical",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "vertical",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.tangent",
    "label": "Tangent",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "tangent",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.smooth",
    "label": "Smooth",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "smooth",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.symmetric",
    "label": "Symmetric",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "symmetric",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.equal",
    "label": "Equal",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "equal",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.auto.constrain",
    "label": "Auto-Constrain",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "auto-constrain",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.con.show.hide",
    "label": "Show Hide",
    "aliases": [],
    "tab": "Modify",
    "group": "Geometric",
    "action": "open-insert",
    "keywords": [
      "con",
      "show hide",
      "parametric > geometric"
    ]
  },
  {
    "id": "aq.dcon.linear.constraint",
    "label": "Linear Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "linear constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.aligned.constraint",
    "label": "Aligned Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "aligned constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.horizontal.constraint",
    "label": "Horizontal Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "horizontal constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.vertical.constraint",
    "label": "Vertical Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "vertical constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.angular.constraint",
    "label": "Angular Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "angular constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.radial.constraint",
    "label": "Radial Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "radial constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.diameter.constraint",
    "label": "Diameter Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "diameter constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.dcon.convert.constraint",
    "label": "Convert Constraint",
    "aliases": [],
    "tab": "Modify",
    "group": "Dimensional",
    "action": "open-insert",
    "keywords": [
      "dcon",
      "convert constraint",
      "parametric > dimensional"
    ]
  },
  {
    "id": "aq.pm.parameters.manager",
    "label": "Parameters Manager",
    "aliases": [],
    "tab": "Modify",
    "group": "Manage",
    "action": "open-insert",
    "keywords": [
      "pm",
      "parameters manager",
      "parametric > manage"
    ]
  },
  {
    "id": "aq.pm.formulas",
    "label": "Formulas",
    "aliases": [],
    "tab": "Modify",
    "group": "Manage",
    "action": "open-insert",
    "keywords": [
      "pm",
      "formulas",
      "parametric > manage"
    ]
  },
  {
    "id": "aq.pm.block.table",
    "label": "Block Table",
    "aliases": [],
    "tab": "Modify",
    "group": "Manage",
    "action": "open-insert",
    "keywords": [
      "pm",
      "block table",
      "parametric > manage"
    ]
  },
  {
    "id": "aq.pm.block.authoring",
    "label": "Block Authoring",
    "aliases": [],
    "tab": "Modify",
    "group": "Manage",
    "action": "open-insert",
    "keywords": [
      "pm",
      "block authoring",
      "parametric > manage"
    ]
  },
  {
    "id": "aq.pm.delete.constraints",
    "label": "Delete Constraints",
    "aliases": [],
    "tab": "Modify",
    "group": "Manage",
    "action": "open-insert",
    "keywords": [
      "pm",
      "delete constraints",
      "parametric > manage"
    ]
  },
  {
    "id": "aq.vp.ucs.icon",
    "label": "UCS Icon",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "open-view",
    "keywords": [
      "vp",
      "ucs icon",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.vp.viewcube",
    "label": "ViewCube",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "open-view",
    "keywords": [
      "vp",
      "viewcube",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.vp.navigation.bar",
    "label": "Navigation Bar",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "open-view",
    "keywords": [
      "vp",
      "navigation bar",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.vp.grid",
    "label": "Grid",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "toggle-grid",
    "keywords": [
      "vp",
      "grid",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.vp.crosshair",
    "label": "Crosshair",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "open-view",
    "keywords": [
      "vp",
      "crosshair",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.vp.layout.tabs",
    "label": "Layout Tabs",
    "aliases": [],
    "tab": "View",
    "group": "Viewport Tools",
    "action": "open-view",
    "keywords": [
      "vp",
      "layout tabs",
      "view > viewport tools"
    ]
  },
  {
    "id": "aq.nav.zoom",
    "label": "Zoom",
    "aliases": [
      "Z"
    ],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.extents",
    "label": "Zoom: Extents",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.window",
    "label": "Zoom: Window",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.previous",
    "label": "Zoom: Previous",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.realtime",
    "label": "Zoom: Realtime",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.all",
    "label": "Zoom: All",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.zoom.object",
    "label": "Zoom: Object",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "zoom-extents",
    "keywords": [
      "nav",
      "zoom",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.pan",
    "label": "Pan",
    "aliases": [
      "P"
    ],
    "tab": "View",
    "group": "Navigate",
    "action": "pan",
    "keywords": [
      "nav",
      "pan",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.orbit",
    "label": "Orbit",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "open-view",
    "keywords": [
      "nav",
      "orbit",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.orbit.constrained",
    "label": "Orbit: Constrained",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "open-view",
    "keywords": [
      "nav",
      "orbit",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.orbit.free",
    "label": "Orbit: Free",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "open-view",
    "keywords": [
      "nav",
      "orbit",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.orbit.continuous",
    "label": "Orbit: Continuous",
    "aliases": [],
    "tab": "View",
    "group": "Navigate",
    "action": "open-view",
    "keywords": [
      "nav",
      "orbit",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nav.regen",
    "label": "Regen",
    "aliases": [
      "RE"
    ],
    "tab": "View",
    "group": "Navigate",
    "action": "open-view",
    "keywords": [
      "nav",
      "regen",
      "view > navigate"
    ]
  },
  {
    "id": "aq.nv.new.view",
    "label": "New View",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "new view",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.view.manager",
    "label": "View Manager",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "view manager",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.top",
    "label": "Top",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "top",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.bottom",
    "label": "Bottom",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "bottom",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.left",
    "label": "Left",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "left",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.right",
    "label": "Right",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "right",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.front",
    "label": "Front",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "front",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.back",
    "label": "Back",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "back",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.sw.isometric",
    "label": "SW Isometric",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "sw isometric",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.se.isometric",
    "label": "SE Isometric",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "se isometric",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.ne.isometric",
    "label": "NE Isometric",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "ne isometric",
      "view > named views"
    ]
  },
  {
    "id": "aq.nv.nw.isometric",
    "label": "NW Isometric",
    "aliases": [],
    "tab": "View",
    "group": "Named Views",
    "action": "open-view",
    "keywords": [
      "nv",
      "nw isometric",
      "view > named views"
    ]
  },
  {
    "id": "aq.mv.named.viewports",
    "label": "Named Viewports",
    "aliases": [],
    "tab": "View",
    "group": "Model Viewports",
    "action": "open-view",
    "keywords": [
      "mv",
      "named viewports",
      "view > model viewports"
    ]
  },
  {
    "id": "aq.mv.join.viewports",
    "label": "Join Viewports",
    "aliases": [],
    "tab": "View",
    "group": "Model Viewports",
    "action": "open-view",
    "keywords": [
      "mv",
      "join viewports",
      "view > model viewports"
    ]
  },
  {
    "id": "aq.mv.viewport.configuration",
    "label": "Viewport Configuration",
    "aliases": [],
    "tab": "View",
    "group": "Model Viewports",
    "action": "open-view",
    "keywords": [
      "mv",
      "viewport configuration",
      "view > model viewports"
    ]
  },
  {
    "id": "aq.vs.visual.style",
    "label": "Visual Style",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.2d.wireframe",
    "label": "Visual Style: 2D Wireframe",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.wireframe",
    "label": "Visual Style: Wireframe",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.hidden",
    "label": "Visual Style: Hidden",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.realistic",
    "label": "Visual Style: Realistic",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.conceptual",
    "label": "Visual Style: Conceptual",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.shaded",
    "label": "Visual Style: Shaded",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.shaded.with.edges",
    "label": "Visual Style: Shaded with Edges",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.shades.of.gray",
    "label": "Visual Style: Shades of Gray",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.sketchy",
    "label": "Visual Style: Sketchy",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.x.ray",
    "label": "Visual Style: X-ray",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.vs.visual.style.manager",
    "label": "Visual Style Manager",
    "aliases": [],
    "tab": "View",
    "group": "Visual Styles",
    "action": "open-view",
    "keywords": [
      "vs",
      "visual style manager",
      "view > visual styles"
    ]
  },
  {
    "id": "aq.ucs.world.ucs",
    "label": "World UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "world ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.previous.ucs",
    "label": "Previous UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "previous ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.face.ucs",
    "label": "Face UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "face ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.object.ucs",
    "label": "Object UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "object ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.view.ucs",
    "label": "View UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "view ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.origin.ucs",
    "label": "Origin UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "origin ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.x.axis.ucs",
    "label": "X Axis UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "x axis ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.y.axis.ucs",
    "label": "Y Axis UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "y axis ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.z.axis.ucs",
    "label": "Z Axis UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "z axis ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.3.point.ucs",
    "label": "3-Point UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "3-point ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.ucs.manager",
    "label": "UCS Manager",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "ucs manager",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.ucs.named.ucs",
    "label": "Named UCS",
    "aliases": [],
    "tab": "View",
    "group": "Coordinates",
    "action": "open-view",
    "keywords": [
      "ucs",
      "named ucs",
      "view > coordinates"
    ]
  },
  {
    "id": "aq.pal.properties.palette",
    "label": "Properties Palette",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "properties palette",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.tool.palettes",
    "label": "Tool Palettes",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "tool palettes",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.sheet.set.manager",
    "label": "Sheet Set Manager",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "sheet set manager",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.external.references",
    "label": "External References",
    "aliases": [
      "XR"
    ],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "external references",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.layers.palette",
    "label": "Layers Palette",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "layers palette",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.command.line",
    "label": "Command Line",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "command line",
      "view > palettes"
    ]
  },
  {
    "id": "aq.pal.model.explorer",
    "label": "Model Explorer",
    "aliases": [],
    "tab": "View",
    "group": "Palettes",
    "action": "open-manage",
    "keywords": [
      "pal",
      "model explorer",
      "view > palettes"
    ]
  },
  {
    "id": "aq.ui.switch.windows",
    "label": "Switch Windows",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "switch windows",
      "view > interface"
    ]
  },
  {
    "id": "aq.ui.tile",
    "label": "Tile",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "tile",
      "view > interface"
    ]
  },
  {
    "id": "aq.ui.cascade",
    "label": "Cascade",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "cascade",
      "view > interface"
    ]
  },
  {
    "id": "aq.ui.clean.screen",
    "label": "Clean Screen",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "clean screen",
      "view > interface"
    ]
  },
  {
    "id": "aq.ui.workspaces",
    "label": "Workspaces",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "workspaces",
      "view > interface"
    ]
  },
  {
    "id": "aq.ui.reset.ui",
    "label": "Reset UI",
    "aliases": [],
    "tab": "View",
    "group": "Interface",
    "action": "open-view",
    "keywords": [
      "ui",
      "reset ui",
      "view > interface"
    ]
  },
  {
    "id": "aq.cust.user.interface",
    "label": "User Interface",
    "aliases": [
      "CUI"
    ],
    "tab": "Modify",
    "group": "Customization",
    "action": "open-manage",
    "keywords": [
      "cust",
      "user interface",
      "manage > customization"
    ]
  },
  {
    "id": "aq.cust.tool.palettes",
    "label": "Tool Palettes",
    "aliases": [],
    "tab": "Modify",
    "group": "Customization",
    "action": "open-manage",
    "keywords": [
      "cust",
      "tool palettes",
      "manage > customization"
    ]
  },
  {
    "id": "aq.cust.edit.aliases",
    "label": "Edit Aliases",
    "aliases": [],
    "tab": "Modify",
    "group": "Customization",
    "action": "open-manage",
    "keywords": [
      "cust",
      "edit aliases",
      "manage > customization"
    ]
  },
  {
    "id": "aq.cust.import.export.settings",
    "label": "Import Export Settings",
    "aliases": [],
    "tab": "Modify",
    "group": "Customization",
    "action": "open-dxf",
    "keywords": [
      "cust",
      "import export settings",
      "manage > customization"
    ]
  },
  {
    "id": "aq.cust.workspaces",
    "label": "Workspaces",
    "aliases": [],
    "tab": "Modify",
    "group": "Customization",
    "action": "open-manage",
    "keywords": [
      "cust",
      "workspaces",
      "manage > customization"
    ]
  },
  {
    "id": "aq.app.load.plugin",
    "label": "Load Plugin",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "load plugin",
      "manage > applications"
    ]
  },
  {
    "id": "aq.app.run.script",
    "label": "Run Script",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "run script",
      "manage > applications"
    ]
  },
  {
    "id": "aq.app.record.macro",
    "label": "Record Macro",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "record macro",
      "manage > applications"
    ]
  },
  {
    "id": "aq.app.run.macro",
    "label": "Run Macro",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "run macro",
      "manage > applications"
    ]
  },
  {
    "id": "aq.app.plugin.manager",
    "label": "Plugin Manager",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "plugin manager",
      "manage > applications"
    ]
  },
  {
    "id": "aq.app.script.editor",
    "label": "Script Editor",
    "aliases": [],
    "tab": "Modify",
    "group": "Applications",
    "action": "open-manage",
    "keywords": [
      "app",
      "script editor",
      "manage > applications"
    ]
  },
  {
    "id": "aq.std.configure.standards",
    "label": "Configure Standards",
    "aliases": [],
    "tab": "Modify",
    "group": "CAD Standards",
    "action": "open-manage",
    "keywords": [
      "std",
      "configure standards",
      "manage > cad standards"
    ]
  },
  {
    "id": "aq.std.check.standards",
    "label": "Check Standards",
    "aliases": [],
    "tab": "Modify",
    "group": "CAD Standards",
    "action": "drawing-audit",
    "keywords": [
      "std",
      "check standards",
      "manage > cad standards"
    ]
  },
  {
    "id": "aq.std.layer.translator",
    "label": "Layer Translator",
    "aliases": [],
    "tab": "Modify",
    "group": "CAD Standards",
    "action": "open-manage",
    "keywords": [
      "std",
      "layer translator",
      "manage > cad standards"
    ]
  },
  {
    "id": "aq.std.batch.standards.checker",
    "label": "Batch Standards Checker",
    "aliases": [],
    "tab": "Modify",
    "group": "CAD Standards",
    "action": "drawing-audit",
    "keywords": [
      "std",
      "batch standards checker",
      "manage > cad standards"
    ]
  },
  {
    "id": "aq.clean.purge",
    "label": "Purge",
    "aliases": [
      "PU"
    ],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "open-manage",
    "keywords": [
      "clean",
      "purge",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.clean.audit",
    "label": "Audit",
    "aliases": [],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "drawing-audit",
    "keywords": [
      "clean",
      "audit",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.clean.overkill",
    "label": "Overkill",
    "aliases": [],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "open-manage",
    "keywords": [
      "clean",
      "overkill",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.clean.recover",
    "label": "Recover",
    "aliases": [],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "open-manage",
    "keywords": [
      "clean",
      "recover",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.clean.recovery.manager",
    "label": "Recovery Manager",
    "aliases": [],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "open-manage",
    "keywords": [
      "clean",
      "recovery manager",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.clean.remove.proxies",
    "label": "Remove Proxies",
    "aliases": [],
    "tab": "Modify",
    "group": "Cleanup",
    "action": "open-manage",
    "keywords": [
      "clean",
      "remove proxies",
      "manage > cleanup"
    ]
  },
  {
    "id": "aq.set.options",
    "label": "Options",
    "aliases": [
      "OP"
    ],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "options",
      "manage > settings"
    ]
  },
  {
    "id": "aq.set.drafting.settings",
    "label": "Drafting Settings",
    "aliases": [
      "DS"
    ],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "drafting settings",
      "manage > settings"
    ]
  },
  {
    "id": "aq.set.units",
    "label": "Units",
    "aliases": [
      "UN"
    ],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "units",
      "manage > settings"
    ]
  },
  {
    "id": "aq.set.annotation.scale.list",
    "label": "Annotation Scale List",
    "aliases": [],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "annotation scale list",
      "manage > settings"
    ]
  },
  {
    "id": "aq.set.dynamic.input.settings",
    "label": "Dynamic Input Settings",
    "aliases": [],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "dynamic input settings",
      "manage > settings"
    ]
  },
  {
    "id": "aq.set.quick.properties.settings",
    "label": "Quick Properties Settings",
    "aliases": [],
    "tab": "Modify",
    "group": "Settings",
    "action": "open-manage",
    "keywords": [
      "set",
      "quick properties settings",
      "manage > settings"
    ]
  },
  {
    "id": "aq.out.plot",
    "label": "Plot",
    "aliases": [],
    "tab": "Output",
    "group": "Plot",
    "action": "open-output",
    "keywords": [
      "out",
      "plot",
      "output > plot layout > plot"
    ]
  },
  {
    "id": "aq.out.page.setup.manager",
    "label": "Page Setup Manager",
    "aliases": [],
    "tab": "Output",
    "group": "Plot",
    "action": "open-output",
    "keywords": [
      "out",
      "page setup manager",
      "output > plot"
    ]
  },
  {
    "id": "aq.out.plotter.manager",
    "label": "Plotter Manager",
    "aliases": [],
    "tab": "Output",
    "group": "Plot",
    "action": "export-dxf",
    "keywords": [
      "out",
      "plotter manager",
      "output > plot"
    ]
  },
  {
    "id": "aq.out.plot.style.manager",
    "label": "Plot Style Manager",
    "aliases": [],
    "tab": "Output",
    "group": "Plot",
    "action": "export-dxf",
    "keywords": [
      "out",
      "plot style manager",
      "output > plot"
    ]
  },
  {
    "id": "aq.out.preview",
    "label": "Preview",
    "aliases": [],
    "tab": "Output",
    "group": "Plot",
    "action": "open-output",
    "keywords": [
      "out",
      "preview",
      "output > plot layout > plot"
    ]
  },
  {
    "id": "aq.exp.export",
    "label": "Export",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "open-output",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.pdf",
    "label": "Export: PDF",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.svg",
    "label": "Export: SVG",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.image",
    "label": "Export: Image",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.stl",
    "label": "Export: STL",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.dxf",
    "label": "Export: DXF",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.exp.export.step",
    "label": "Export: STEP",
    "aliases": [],
    "tab": "Output",
    "group": "Export",
    "action": "export-dxf",
    "keywords": [
      "exp",
      "export",
      "output > export"
    ]
  },
  {
    "id": "aq.pub.batch.plot",
    "label": "Batch Plot",
    "aliases": [],
    "tab": "Output",
    "group": "Publish",
    "action": "export-dxf",
    "keywords": [
      "pub",
      "batch plot",
      "output > publish"
    ]
  },
  {
    "id": "aq.pub.publish",
    "label": "Publish",
    "aliases": [],
    "tab": "Output",
    "group": "Publish",
    "action": "open-output",
    "keywords": [
      "pub",
      "publish",
      "output > publish"
    ]
  },
  {
    "id": "aq.pub.sheet.set.publish",
    "label": "Sheet Set Publish",
    "aliases": [],
    "tab": "Output",
    "group": "Publish",
    "action": "export-dxf",
    "keywords": [
      "pub",
      "sheet set publish",
      "output > publish"
    ]
  },
  {
    "id": "aq.send.etransmit",
    "label": "eTransmit",
    "aliases": [],
    "tab": "Output",
    "group": "Send",
    "action": "open-output",
    "keywords": [
      "send",
      "etransmit",
      "output > send"
    ]
  },
  {
    "id": "aq.send.archive",
    "label": "Archive",
    "aliases": [],
    "tab": "Output",
    "group": "Send",
    "action": "open-output",
    "keywords": [
      "send",
      "archive",
      "output > send"
    ]
  },
  {
    "id": "aq.send.3d.print",
    "label": "3D Print",
    "aliases": [],
    "tab": "Output",
    "group": "Send",
    "action": "export-dxf",
    "keywords": [
      "send",
      "3d print",
      "output > send"
    ]
  },
  {
    "id": "aq.plug.plugin.manager",
    "label": "Plugin Manager",
    "aliases": [],
    "tab": "Home",
    "group": "Content",
    "action": "open-modify",
    "keywords": [
      "plug",
      "plugin manager",
      "add-ins > content"
    ]
  },
  {
    "id": "aq.plug.load.plugin",
    "label": "Load Plugin",
    "aliases": [],
    "tab": "Home",
    "group": "Content",
    "action": "open-modify",
    "keywords": [
      "plug",
      "load plugin",
      "add-ins > content"
    ]
  },
  {
    "id": "aq.plug.run.script",
    "label": "Run Script",
    "aliases": [],
    "tab": "Home",
    "group": "Content",
    "action": "open-modify",
    "keywords": [
      "plug",
      "run script",
      "add-ins > content"
    ]
  },
  {
    "id": "aq.col.share",
    "label": "Share",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "open-output",
    "keywords": [
      "col",
      "share",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.col.publish.link",
    "label": "Publish Link",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "export-dxf",
    "keywords": [
      "col",
      "publish link",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.col.compare.drawings",
    "label": "Compare Drawings",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "open-output",
    "keywords": [
      "col",
      "compare drawings",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.col.markup.import",
    "label": "Markup Import",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "open-dxf",
    "keywords": [
      "col",
      "markup import",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.col.comments",
    "label": "Comments",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "open-output",
    "keywords": [
      "col",
      "comments",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.col.version.history",
    "label": "Version History",
    "aliases": [],
    "tab": "Home",
    "group": "Share",
    "action": "open-output",
    "keywords": [
      "col",
      "version history",
      "collaborate > share"
    ]
  },
  {
    "id": "aq.xt.batch.text.edit",
    "label": "Batch Text Edit",
    "aliases": [],
    "tab": "Home",
    "group": "Text",
    "action": "text",
    "keywords": [
      "xt",
      "batch text edit",
      "express tools > text"
    ]
  },
  {
    "id": "aq.xt.text.mask",
    "label": "Text Mask",
    "aliases": [],
    "tab": "Home",
    "group": "Text",
    "action": "text",
    "keywords": [
      "xt",
      "text mask",
      "express tools > text"
    ]
  },
  {
    "id": "aq.xt.arc.aligned.text",
    "label": "Arc-Aligned Text",
    "aliases": [],
    "tab": "Home",
    "group": "Text",
    "action": "text",
    "keywords": [
      "xt",
      "arc-aligned text",
      "express tools > text"
    ]
  },
  {
    "id": "aq.xt.explode.text",
    "label": "Explode Text",
    "aliases": [],
    "tab": "Home",
    "group": "Text",
    "action": "text",
    "keywords": [
      "xt",
      "explode text",
      "express tools > text"
    ]
  },
  {
    "id": "aq.xl.layer.isolate.express",
    "label": "Layer Isolate Express",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-output",
    "keywords": [
      "xl",
      "layer isolate express",
      "express tools > layers"
    ]
  },
  {
    "id": "aq.xl.layer.walk.express",
    "label": "Layer Walk Express",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-output",
    "keywords": [
      "xl",
      "layer walk express",
      "express tools > layers"
    ]
  },
  {
    "id": "aq.xl.layer.match.express",
    "label": "Layer Match Express",
    "aliases": [],
    "tab": "Home",
    "group": "Layers",
    "action": "open-output",
    "keywords": [
      "xl",
      "layer match express",
      "express tools > layers"
    ]
  },
  {
    "id": "aq.xd.break.line",
    "label": "Break Line",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "open-output",
    "keywords": [
      "xd",
      "break line",
      "express tools > draw"
    ]
  },
  {
    "id": "aq.xd.super.hatch",
    "label": "Super Hatch",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "open-output",
    "keywords": [
      "xd",
      "super hatch",
      "express tools > draw"
    ]
  },
  {
    "id": "aq.xd.multiple.copy",
    "label": "Multiple Copy",
    "aliases": [],
    "tab": "Home",
    "group": "Draw",
    "action": "open-output",
    "keywords": [
      "xd",
      "multiple copy",
      "express tools > draw"
    ]
  },
  {
    "id": "aq.xm.extended.clip",
    "label": "Extended Clip",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-output",
    "keywords": [
      "xm",
      "extended clip",
      "express tools > modify"
    ]
  },
  {
    "id": "aq.xm.rotate.by.object",
    "label": "Rotate by Object",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-output",
    "keywords": [
      "xm",
      "rotate by object",
      "express tools > modify"
    ]
  },
  {
    "id": "aq.xm.move.copy.rotate",
    "label": "Move Copy Rotate",
    "aliases": [],
    "tab": "Home",
    "group": "Modify",
    "action": "open-output",
    "keywords": [
      "xm",
      "move copy rotate",
      "express tools > modify"
    ]
  },
  {
    "id": "aq.xs.express.command.search",
    "label": "Express Command Search",
    "aliases": [],
    "tab": "Home",
    "group": "Tools",
    "action": "open-output",
    "keywords": [
      "xs",
      "express command search",
      "express tools > tools"
    ]
  },
  {
    "id": "aq.fa.plugin.manager",
    "label": "Plugin Manager",
    "aliases": [],
    "tab": "Home",
    "group": "Apps",
    "action": "open-modify",
    "keywords": [
      "fa",
      "plugin manager",
      "featured apps > apps"
    ]
  },
  {
    "id": "aq.fa.get.more.plugins",
    "label": "Get More Plugins",
    "aliases": [],
    "tab": "Home",
    "group": "Apps",
    "action": "open-modify",
    "keywords": [
      "fa",
      "get more plugins",
      "featured apps > apps"
    ]
  },
  {
    "id": "aq.fa.featured.plugin.list",
    "label": "Featured Plugin List",
    "aliases": [],
    "tab": "Home",
    "group": "Apps",
    "action": "open-modify",
    "keywords": [
      "fa",
      "featured plugin list",
      "featured apps > apps"
    ]
  },
  {
    "id": "aq.3d.box",
    "label": "Box",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "box",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.cylinder",
    "label": "Cylinder",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "cylinder",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.sphere",
    "label": "Sphere",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "sphere",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.cone",
    "label": "Cone",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "cone",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.pyramid",
    "label": "Pyramid",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "pyramid",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.wedge",
    "label": "Wedge",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "wedge",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.torus",
    "label": "Torus",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "torus",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.polysolid",
    "label": "Polysolid",
    "aliases": [],
    "tab": "View",
    "group": "Primitives",
    "action": "open-view",
    "keywords": [
      "3d",
      "polysolid",
      "3d tools > primitives"
    ]
  },
  {
    "id": "aq.3d.extrude",
    "label": "Extrude",
    "aliases": [
      "EXT"
    ],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "extrude",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.revolve",
    "label": "Revolve",
    "aliases": [
      "REV"
    ],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "revolve",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.sweep",
    "label": "Sweep",
    "aliases": [
      "SW"
    ],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "sweep",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.loft",
    "label": "Loft",
    "aliases": [],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "loft",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.presspull",
    "label": "Presspull",
    "aliases": [],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "presspull",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.thicken",
    "label": "Thicken",
    "aliases": [],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "thicken",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.planar.surface",
    "label": "Planar Surface",
    "aliases": [],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "planar surface",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3d.convert.to.solid",
    "label": "Convert to Solid",
    "aliases": [],
    "tab": "View",
    "group": "Create",
    "action": "open-view",
    "keywords": [
      "3d",
      "convert to solid",
      "3d tools > create"
    ]
  },
  {
    "id": "aq.3dedit.union",
    "label": "Union",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "union",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.subtract",
    "label": "Subtract",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "subtract",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.intersect",
    "label": "Intersect",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "intersect",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.slice",
    "label": "Slice",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "slice",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.interfere",
    "label": "Interfere",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "interfere",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.imprint",
    "label": "Imprint",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "export-dxf",
    "keywords": [
      "3dedit",
      "imprint",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.clean",
    "label": "Clean",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "clean",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.separate",
    "label": "Separate",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "separate",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.shell",
    "label": "Shell",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "open-view",
    "keywords": [
      "3dedit",
      "shell",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.3dedit.check",
    "label": "Check",
    "aliases": [],
    "tab": "View",
    "group": "Edit",
    "action": "drawing-audit",
    "keywords": [
      "3dedit",
      "check",
      "3d tools > edit"
    ]
  },
  {
    "id": "aq.solid.fillet.edge",
    "label": "Fillet Edge",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "fillet edge",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.chamfer.edge",
    "label": "Chamfer Edge",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "chamfer edge",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.extrude.faces",
    "label": "Extrude Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "extrude faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.taper.faces",
    "label": "Taper Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "taper faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.offset.faces",
    "label": "Offset Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "offset faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.delete.faces",
    "label": "Delete Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "delete faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.rotate.faces",
    "label": "Rotate Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "rotate faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.copy.faces",
    "label": "Copy Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "copy faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.solid.color.faces",
    "label": "Color Faces",
    "aliases": [],
    "tab": "View",
    "group": "Solid Editing",
    "action": "open-view",
    "keywords": [
      "solid",
      "color faces",
      "3d tools > solid editing"
    ]
  },
  {
    "id": "aq.3dmod.3d.move",
    "label": "3D Move",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d move",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.3dmod.3d.rotate",
    "label": "3D Rotate",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d rotate",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.3dmod.3d.scale",
    "label": "3D Scale",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d scale",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.3dmod.3d.mirror",
    "label": "3D Mirror",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d mirror",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.3dmod.3d.align",
    "label": "3D Align",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d align",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.3dmod.3d.array",
    "label": "3D Array",
    "aliases": [],
    "tab": "View",
    "group": "3D Modify",
    "action": "open-view",
    "keywords": [
      "3dmod",
      "3d array",
      "3d tools > 3d modify"
    ]
  },
  {
    "id": "aq.feat.hole.wizard",
    "label": "Hole Wizard",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "hole wizard",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.thread",
    "label": "Thread",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "thread",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.rib",
    "label": "Rib",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "rib",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.draft",
    "label": "Draft",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "draft",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.pattern",
    "label": "Pattern",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "pattern",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.mirror.feature",
    "label": "Mirror Feature",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "mirror feature",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.feat.direct.edit",
    "label": "Direct Edit",
    "aliases": [],
    "tab": "View",
    "group": "Features",
    "action": "open-view",
    "keywords": [
      "feat",
      "direct edit",
      "3d tools > features"
    ]
  },
  {
    "id": "aq.sec.section.plane",
    "label": "Section Plane",
    "aliases": [],
    "tab": "View",
    "group": "Section",
    "action": "open-view",
    "keywords": [
      "sec",
      "section plane",
      "3d tools > section"
    ]
  },
  {
    "id": "aq.sec.live.section",
    "label": "Live Section",
    "aliases": [],
    "tab": "View",
    "group": "Section",
    "action": "open-view",
    "keywords": [
      "sec",
      "live section",
      "3d tools > section"
    ]
  },
  {
    "id": "aq.sec.generate.section",
    "label": "Generate Section",
    "aliases": [],
    "tab": "View",
    "group": "Section",
    "action": "open-view",
    "keywords": [
      "sec",
      "generate section",
      "3d tools > section"
    ]
  },
  {
    "id": "aq.sec.flatshot",
    "label": "Flatshot",
    "aliases": [],
    "tab": "View",
    "group": "Section",
    "action": "open-view",
    "keywords": [
      "sec",
      "flatshot",
      "3d tools > section"
    ]
  },
  {
    "id": "aq.surf.patch",
    "label": "Patch",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "patch",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.network",
    "label": "Network",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "network",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.blend.surface",
    "label": "Blend Surface",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "blend surface",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.offset.surface",
    "label": "Offset Surface",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "offset surface",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.trim.surface",
    "label": "Trim Surface",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "trim surface",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.extend.surface",
    "label": "Extend Surface",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "extend surface",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.knit",
    "label": "Knit",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "knit",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.surf.stitch",
    "label": "Stitch",
    "aliases": [],
    "tab": "View",
    "group": "Surface",
    "action": "open-view",
    "keywords": [
      "surf",
      "stitch",
      "3d tools > surface"
    ]
  },
  {
    "id": "aq.mesh.smooth.mesh",
    "label": "Smooth Mesh",
    "aliases": [],
    "tab": "View",
    "group": "Mesh",
    "action": "open-view",
    "keywords": [
      "mesh",
      "smooth mesh",
      "3d tools > mesh"
    ]
  },
  {
    "id": "aq.mesh.refine.mesh",
    "label": "Refine Mesh",
    "aliases": [],
    "tab": "View",
    "group": "Mesh",
    "action": "open-view",
    "keywords": [
      "mesh",
      "refine mesh",
      "3d tools > mesh"
    ]
  },
  {
    "id": "aq.mesh.crease",
    "label": "Crease",
    "aliases": [],
    "tab": "View",
    "group": "Mesh",
    "action": "open-view",
    "keywords": [
      "mesh",
      "crease",
      "3d tools > mesh"
    ]
  },
  {
    "id": "aq.mesh.convert.mesh",
    "label": "Convert Mesh",
    "aliases": [],
    "tab": "View",
    "group": "Mesh",
    "action": "open-view",
    "keywords": [
      "mesh",
      "convert mesh",
      "3d tools > mesh"
    ]
  },
  {
    "id": "aq.sm.base.flange",
    "label": "Base Flange",
    "aliases": [],
    "tab": "View",
    "group": "Sheet Metal",
    "action": "open-view",
    "keywords": [
      "sm",
      "base flange",
      "3d tools > sheet metal"
    ]
  },
  {
    "id": "aq.sm.edge.flange",
    "label": "Edge Flange",
    "aliases": [],
    "tab": "View",
    "group": "Sheet Metal",
    "action": "open-view",
    "keywords": [
      "sm",
      "edge flange",
      "3d tools > sheet metal"
    ]
  },
  {
    "id": "aq.sm.bend",
    "label": "Bend",
    "aliases": [],
    "tab": "View",
    "group": "Sheet Metal",
    "action": "water-bend",
    "keywords": [
      "sm",
      "bend",
      "3d tools > sheet metal"
    ]
  },
  {
    "id": "aq.sm.unfold",
    "label": "Unfold",
    "aliases": [],
    "tab": "View",
    "group": "Sheet Metal",
    "action": "open-view",
    "keywords": [
      "sm",
      "unfold",
      "3d tools > sheet metal"
    ]
  },
  {
    "id": "aq.sm.flat.pattern",
    "label": "Flat Pattern",
    "aliases": [],
    "tab": "View",
    "group": "Sheet Metal",
    "action": "open-view",
    "keywords": [
      "sm",
      "flat pattern",
      "3d tools > sheet metal"
    ]
  },
  {
    "id": "aq.asm.insert.component",
    "label": "Insert Component",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "open-view",
    "keywords": [
      "asm",
      "insert component",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.asm.mate",
    "label": "Mate",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "open-view",
    "keywords": [
      "asm",
      "mate",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.asm.explode.view",
    "label": "Explode View",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "open-view",
    "keywords": [
      "asm",
      "explode view",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.asm.motion.study",
    "label": "Motion Study",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "open-view",
    "keywords": [
      "asm",
      "motion study",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.asm.bom",
    "label": "BOM",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "open-view",
    "keywords": [
      "asm",
      "bom",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.asm.interference.check",
    "label": "Interference Check",
    "aliases": [],
    "tab": "View",
    "group": "Assembly",
    "action": "clash-check",
    "keywords": [
      "asm",
      "interference check",
      "3d tools > assembly"
    ]
  },
  {
    "id": "aq.pipe.pipe",
    "label": "Pipe",
    "aliases": [],
    "tab": "Water Network",
    "group": "Route",
    "action": "water-pipe",
    "keywords": [
      "pipe",
      "pipe",
      "piping > route"
    ]
  },
  {
    "id": "aq.pipe.auto.route",
    "label": "Auto-Route",
    "aliases": [],
    "tab": "Water Network",
    "group": "Route",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "auto-route",
      "piping > route"
    ]
  },
  {
    "id": "aq.pipe.slope",
    "label": "Slope",
    "aliases": [],
    "tab": "Water Network",
    "group": "Route",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "slope",
      "piping > route"
    ]
  },
  {
    "id": "aq.pipe.rack.route",
    "label": "Rack Route",
    "aliases": [],
    "tab": "Water Network",
    "group": "Route",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "rack route",
      "piping > route"
    ]
  },
  {
    "id": "aq.pipe.fitting",
    "label": "Fitting",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "fitting",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.valve",
    "label": "Valve",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "water-valve",
    "keywords": [
      "pipe",
      "valve",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.flange",
    "label": "Flange",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "flange",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.support",
    "label": "Support",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "support",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.equipment",
    "label": "Equipment",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "equipment",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.instrument",
    "label": "Instrument",
    "aliases": [],
    "tab": "Water Network",
    "group": "Components",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "instrument",
      "piping > components"
    ]
  },
  {
    "id": "aq.pipe.change.size",
    "label": "Change Size",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "change size",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.change.spec",
    "label": "Change Spec",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "change spec",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.insert.in.run",
    "label": "Insert in Run",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "insert in run",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.heal",
    "label": "Heal",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "heal",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.flip",
    "label": "Flip",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "flip",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.swap",
    "label": "Swap",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "open-water-network",
    "keywords": [
      "pipe",
      "swap",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.break.pipe",
    "label": "Break Pipe",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "water-pipe",
    "keywords": [
      "pipe",
      "break pipe",
      "piping > edit"
    ]
  },
  {
    "id": "aq.pipe.merge.pipe",
    "label": "Merge Pipe",
    "aliases": [],
    "tab": "Water Network",
    "group": "Edit",
    "action": "water-pipe",
    "keywords": [
      "pipe",
      "merge pipe",
      "piping > edit"
    ]
  },
  {
    "id": "aq.hyd.build.network",
    "label": "Build Network",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "run-epanet",
    "keywords": [
      "hyd",
      "build network",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.run.hydraulics",
    "label": "Run Hydraulics",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "run-epanet",
    "keywords": [
      "hyd",
      "run hydraulics",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.results",
    "label": "Results",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "run-epanet",
    "keywords": [
      "hyd",
      "results",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.sizing",
    "label": "Sizing",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "run-epanet",
    "keywords": [
      "hyd",
      "sizing",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.fire.flow",
    "label": "Fire Flow",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "run-epanet",
    "keywords": [
      "hyd",
      "fire flow",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.pump",
    "label": "Pump",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "water-pump",
    "keywords": [
      "hyd",
      "pump",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.hydraulic.valve",
    "label": "Hydraulic Valve",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "water-valve",
    "keywords": [
      "hyd",
      "hydraulic valve",
      "piping > network"
    ]
  },
  {
    "id": "aq.hyd.tank",
    "label": "Tank",
    "aliases": [],
    "tab": "Water Network",
    "group": "Network",
    "action": "water-tank",
    "keywords": [
      "hyd",
      "tank",
      "piping > network"
    ]
  },
  {
    "id": "aq.val.connectivity",
    "label": "Connectivity",
    "aliases": [],
    "tab": "Water Network",
    "group": "Validate",
    "action": "open-water-network",
    "keywords": [
      "val",
      "connectivity",
      "piping > validate"
    ]
  },
  {
    "id": "aq.val.clash.detection",
    "label": "Clash Detection",
    "aliases": [],
    "tab": "Water Network",
    "group": "Validate",
    "action": "clash-check",
    "keywords": [
      "val",
      "clash detection",
      "piping > validate"
    ]
  },
  {
    "id": "aq.val.pid.check",
    "label": "PID Check",
    "aliases": [],
    "tab": "Water Network",
    "group": "Validate",
    "action": "drawing-audit",
    "keywords": [
      "val",
      "pid check",
      "piping > validate"
    ]
  },
  {
    "id": "aq.iso.isometric",
    "label": "Isometric",
    "aliases": [],
    "tab": "Water Network",
    "group": "Output",
    "action": "open-water-network",
    "keywords": [
      "iso",
      "isometric",
      "piping > output"
    ]
  },
  {
    "id": "aq.iso.spool",
    "label": "Spool",
    "aliases": [],
    "tab": "Water Network",
    "group": "Output",
    "action": "open-water-network",
    "keywords": [
      "iso",
      "spool",
      "piping > output"
    ]
  },
  {
    "id": "aq.iso.mto",
    "label": "MTO",
    "aliases": [],
    "tab": "Water Network",
    "group": "Output",
    "action": "open-water-network",
    "keywords": [
      "iso",
      "mto",
      "piping > output"
    ]
  },
  {
    "id": "aq.iso.reports",
    "label": "Reports",
    "aliases": [],
    "tab": "Water Network",
    "group": "Output",
    "action": "open-water-network",
    "keywords": [
      "iso",
      "reports",
      "piping > output"
    ]
  },
  {
    "id": "aq.cat.spec.editor",
    "label": "Spec Editor",
    "aliases": [],
    "tab": "Water Network",
    "group": "Catalog",
    "action": "open-water-network",
    "keywords": [
      "cat",
      "spec editor",
      "piping > catalog"
    ]
  },
  {
    "id": "aq.cat.catalog.builder",
    "label": "Catalog Builder",
    "aliases": [],
    "tab": "Water Network",
    "group": "Catalog",
    "action": "open-water-network",
    "keywords": [
      "cat",
      "catalog builder",
      "piping > catalog"
    ]
  },
  {
    "id": "aq.cat.port.definition",
    "label": "Port Definition",
    "aliases": [],
    "tab": "Water Network",
    "group": "Catalog",
    "action": "open-water-network",
    "keywords": [
      "cat",
      "port definition",
      "piping > catalog"
    ]
  },
  {
    "id": "aq.pid.pid.line",
    "label": "PID Line",
    "aliases": [],
    "tab": "Water Network",
    "group": "Draw",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "pid line",
      "p&id > draw"
    ]
  },
  {
    "id": "aq.pid.equipment.symbol",
    "label": "Equipment Symbol",
    "aliases": [],
    "tab": "Water Network",
    "group": "Draw",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "equipment symbol",
      "p&id > draw"
    ]
  },
  {
    "id": "aq.pid.valve.symbol",
    "label": "Valve Symbol",
    "aliases": [],
    "tab": "Water Network",
    "group": "Draw",
    "action": "water-valve",
    "keywords": [
      "pid",
      "valve symbol",
      "p&id > draw"
    ]
  },
  {
    "id": "aq.pid.instrument.bubble",
    "label": "Instrument Bubble",
    "aliases": [],
    "tab": "Water Network",
    "group": "Draw",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "instrument bubble",
      "p&id > draw"
    ]
  },
  {
    "id": "aq.pid.off.sheet.connector",
    "label": "Off-Sheet Connector",
    "aliases": [],
    "tab": "Water Network",
    "group": "Draw",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "off-sheet connector",
      "p&id > draw"
    ]
  },
  {
    "id": "aq.pid.consistency.check",
    "label": "Consistency Check",
    "aliases": [],
    "tab": "Water Network",
    "group": "Check",
    "action": "drawing-audit",
    "keywords": [
      "pid",
      "consistency check",
      "p&id > check"
    ]
  },
  {
    "id": "aq.pid.line.list",
    "label": "Line List",
    "aliases": [],
    "tab": "Water Network",
    "group": "Check",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "line list",
      "p&id > check"
    ]
  },
  {
    "id": "aq.pid.equipment.list",
    "label": "Equipment List",
    "aliases": [],
    "tab": "Water Network",
    "group": "Check",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "equipment list",
      "p&id > check"
    ]
  },
  {
    "id": "aq.pid.valve.list",
    "label": "Valve List",
    "aliases": [],
    "tab": "Water Network",
    "group": "Check",
    "action": "water-valve",
    "keywords": [
      "pid",
      "valve list",
      "p&id > check"
    ]
  },
  {
    "id": "aq.pid.instrument.index",
    "label": "Instrument Index",
    "aliases": [],
    "tab": "Water Network",
    "group": "Check",
    "action": "open-water-network",
    "keywords": [
      "pid",
      "instrument index",
      "p&id > check"
    ]
  },
  {
    "id": "aq.civ.trench",
    "label": "Trench",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "trench",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.terrain",
    "label": "Terrain",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "terrain",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.profile",
    "label": "Profile",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "profile",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.cross.section",
    "label": "Cross-Section",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "cross-section",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.manhole",
    "label": "Manhole",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "manhole",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.thrust.block",
    "label": "Thrust Block",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "thrust block",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.civ.alignment",
    "label": "Alignment",
    "aliases": [],
    "tab": "Analyze",
    "group": "Civil",
    "action": "open-water-network",
    "keywords": [
      "civ",
      "alignment",
      "aqua > civil"
    ]
  },
  {
    "id": "aq.sew.gravity.sewer",
    "label": "Gravity Sewer",
    "aliases": [],
    "tab": "Analyze",
    "group": "Sewer",
    "action": "open-water-network",
    "keywords": [
      "sew",
      "gravity sewer",
      "aqua > sewer"
    ]
  },
  {
    "id": "aq.sew.design.check",
    "label": "Design Check",
    "aliases": [],
    "tab": "Analyze",
    "group": "Sewer",
    "action": "drawing-audit",
    "keywords": [
      "sew",
      "design check",
      "aqua > sewer"
    ]
  },
  {
    "id": "aq.sew.auto.slope",
    "label": "Auto-Slope",
    "aliases": [],
    "tab": "Analyze",
    "group": "Sewer",
    "action": "open-water-network",
    "keywords": [
      "sew",
      "auto-slope",
      "aqua > sewer"
    ]
  },
  {
    "id": "aq.io.epanet.import",
    "label": "EPANET Import",
    "aliases": [],
    "tab": "Analyze",
    "group": "Interop",
    "action": "open-dxf",
    "keywords": [
      "io",
      "epanet import",
      "aqua > interop"
    ]
  },
  {
    "id": "aq.io.epanet.export",
    "label": "EPANET Export",
    "aliases": [],
    "tab": "Analyze",
    "group": "Interop",
    "action": "run-epanet",
    "keywords": [
      "io",
      "epanet export",
      "aqua > interop"
    ]
  },
  {
    "id": "aq.io.pcf.export",
    "label": "PCF Export",
    "aliases": [],
    "tab": "Analyze",
    "group": "Interop",
    "action": "export-dxf",
    "keywords": [
      "io",
      "pcf export",
      "aqua > interop"
    ]
  },
  {
    "id": "aq.io.ifc.export",
    "label": "IFC Export",
    "aliases": [],
    "tab": "Analyze",
    "group": "Interop",
    "action": "export-dxf",
    "keywords": [
      "io",
      "ifc export",
      "aqua > interop"
    ]
  },
  {
    "id": "aq.io.landxml.import",
    "label": "LandXML Import",
    "aliases": [],
    "tab": "Analyze",
    "group": "Interop",
    "action": "open-dxf",
    "keywords": [
      "io",
      "landxml import",
      "aqua > interop"
    ]
  },
  {
    "id": "aq.layout.model",
    "label": "Model",
    "aliases": [
      "MODEL"
    ],
    "tab": "View",
    "group": "Layout",
    "action": "open-modify",
    "keywords": [
      "layout",
      "model",
      "layout > layout"
    ]
  },
  {
    "id": "aq.layout.new.layout",
    "label": "New Layout",
    "aliases": [],
    "tab": "View",
    "group": "Layout",
    "action": "open-modify",
    "keywords": [
      "layout",
      "new layout",
      "layout > layout"
    ]
  },
  {
    "id": "aq.layout.page.setup",
    "label": "Page Setup",
    "aliases": [
      "PAGESETUP"
    ],
    "tab": "View",
    "group": "Layout",
    "action": "open-modify",
    "keywords": [
      "layout",
      "page setup",
      "layout > layout"
    ]
  },
  {
    "id": "aq.layout.import.layout",
    "label": "Import Layout",
    "aliases": [],
    "tab": "View",
    "group": "Layout",
    "action": "open-dxf",
    "keywords": [
      "layout",
      "import layout",
      "layout > layout"
    ]
  },
  {
    "id": "aq.layout.rename.layout",
    "label": "Rename Layout",
    "aliases": [],
    "tab": "View",
    "group": "Layout",
    "action": "open-modify",
    "keywords": [
      "layout",
      "rename layout",
      "layout > layout"
    ]
  },
  {
    "id": "aq.layout.delete.layout",
    "label": "Delete Layout",
    "aliases": [],
    "tab": "View",
    "group": "Layout",
    "action": "open-modify",
    "keywords": [
      "layout",
      "delete layout",
      "layout > layout"
    ]
  },
  {
    "id": "aq.lvp.rectangular.viewport",
    "label": "Rectangular Viewport",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "draw-rectangle",
    "keywords": [
      "lvp",
      "rectangular viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.polygonal.viewport",
    "label": "Polygonal Viewport",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "polygonal viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.object.viewport",
    "label": "Object Viewport",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "object viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.clip.viewport",
    "label": "Clip Viewport",
    "aliases": [
      "VPCLIP"
    ],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "clip viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.maximize.viewport",
    "label": "Maximize Viewport",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "maximize viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.lock.viewport",
    "label": "Lock Viewport",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "lock viewport",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.lvp.viewport.scale",
    "label": "Viewport Scale",
    "aliases": [],
    "tab": "View",
    "group": "Layout Viewports",
    "action": "open-modify",
    "keywords": [
      "lvp",
      "viewport scale",
      "layout > layout viewports"
    ]
  },
  {
    "id": "aq.hb.pick.points",
    "label": "Pick Points",
    "aliases": [],
    "tab": "Home",
    "group": "Boundary",
    "action": "open-modify",
    "keywords": [
      "hb",
      "pick points",
      "hatch editor > boundary"
    ]
  },
  {
    "id": "aq.hb.select.boundary",
    "label": "Select Boundary",
    "aliases": [],
    "tab": "Home",
    "group": "Boundary",
    "action": "open-modify",
    "keywords": [
      "hb",
      "select boundary",
      "hatch editor > boundary"
    ]
  },
  {
    "id": "aq.hb.remove.boundary",
    "label": "Remove Boundary",
    "aliases": [],
    "tab": "Home",
    "group": "Boundary",
    "action": "open-modify",
    "keywords": [
      "hb",
      "remove boundary",
      "hatch editor > boundary"
    ]
  },
  {
    "id": "aq.hb.recreate.boundary",
    "label": "Recreate Boundary",
    "aliases": [],
    "tab": "Home",
    "group": "Boundary",
    "action": "open-modify",
    "keywords": [
      "hb",
      "recreate boundary",
      "hatch editor > boundary"
    ]
  },
  {
    "id": "aq.hb.display.boundary.objects",
    "label": "Display Boundary Objects",
    "aliases": [],
    "tab": "Home",
    "group": "Boundary",
    "action": "open-modify",
    "keywords": [
      "hb",
      "display boundary objects",
      "hatch editor > boundary"
    ]
  },
  {
    "id": "aq.hp.hatch.pattern",
    "label": "Hatch Pattern",
    "aliases": [],
    "tab": "Home",
    "group": "Pattern",
    "action": "open-modify",
    "keywords": [
      "hp",
      "hatch pattern",
      "hatch editor > pattern"
    ]
  },
  {
    "id": "aq.hp.solid.fill",
    "label": "Solid Fill",
    "aliases": [],
    "tab": "Home",
    "group": "Pattern",
    "action": "open-modify",
    "keywords": [
      "hp",
      "solid fill",
      "hatch editor > pattern"
    ]
  },
  {
    "id": "aq.hp.gradient.fill",
    "label": "Gradient Fill",
    "aliases": [],
    "tab": "Home",
    "group": "Pattern",
    "action": "open-modify",
    "keywords": [
      "hp",
      "gradient fill",
      "hatch editor > pattern"
    ]
  },
  {
    "id": "aq.hp.user.defined.pattern",
    "label": "User Defined Pattern",
    "aliases": [],
    "tab": "Home",
    "group": "Pattern",
    "action": "open-modify",
    "keywords": [
      "hp",
      "user defined pattern",
      "hatch editor > pattern"
    ]
  },
  {
    "id": "aq.hpr.hatch.type",
    "label": "Hatch Type",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch type",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.hatch.color",
    "label": "Hatch Color",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch color",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.background.color",
    "label": "Background Color",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "background color",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.hatch.transparency",
    "label": "Hatch Transparency",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch transparency",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.hatch.angle",
    "label": "Hatch Angle",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch angle",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.hatch.scale",
    "label": "Hatch Scale",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch scale",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.hpr.hatch.layer",
    "label": "Hatch Layer",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "hpr",
      "hatch layer",
      "hatch editor > properties"
    ]
  },
  {
    "id": "aq.ho.set.origin",
    "label": "Set Origin",
    "aliases": [],
    "tab": "Home",
    "group": "Origin",
    "action": "open-modify",
    "keywords": [
      "ho",
      "set origin",
      "hatch editor > origin"
    ]
  },
  {
    "id": "aq.ho.bottom.left.origin",
    "label": "Bottom Left Origin",
    "aliases": [],
    "tab": "Home",
    "group": "Origin",
    "action": "open-modify",
    "keywords": [
      "ho",
      "bottom left origin",
      "hatch editor > origin"
    ]
  },
  {
    "id": "aq.ho.center.origin",
    "label": "Center Origin",
    "aliases": [],
    "tab": "Home",
    "group": "Origin",
    "action": "open-modify",
    "keywords": [
      "ho",
      "center origin",
      "hatch editor > origin"
    ]
  },
  {
    "id": "aq.ho.top.right.origin",
    "label": "Top Right Origin",
    "aliases": [],
    "tab": "Home",
    "group": "Origin",
    "action": "open-modify",
    "keywords": [
      "ho",
      "top right origin",
      "hatch editor > origin"
    ]
  },
  {
    "id": "aq.hx.associative",
    "label": "Associative",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "hx",
      "associative",
      "hatch editor > options"
    ]
  },
  {
    "id": "aq.hx.annotative.hatch",
    "label": "Annotative Hatch",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "hx",
      "annotative hatch",
      "hatch editor > options"
    ]
  },
  {
    "id": "aq.hx.gap.tolerance",
    "label": "Gap Tolerance",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "hx",
      "gap tolerance",
      "hatch editor > options"
    ]
  },
  {
    "id": "aq.hx.island.detection",
    "label": "Island Detection",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "hx",
      "island detection",
      "hatch editor > options"
    ]
  },
  {
    "id": "aq.hx.draw.order.hatch",
    "label": "Draw Order Hatch",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "hx",
      "draw order hatch",
      "hatch editor > options"
    ]
  },
  {
    "id": "aq.close.close.hatch.editor",
    "label": "Close Hatch Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "open-modify",
    "keywords": [
      "close",
      "close hatch editor",
      "hatch editor > close"
    ]
  },
  {
    "id": "aq.ts.text.style.edit",
    "label": "Text Style Edit",
    "aliases": [],
    "tab": "Home",
    "group": "Style",
    "action": "text",
    "keywords": [
      "ts",
      "text style edit",
      "text editor > style"
    ]
  },
  {
    "id": "aq.ts.annotative.text",
    "label": "Annotative Text",
    "aliases": [],
    "tab": "Home",
    "group": "Style",
    "action": "text",
    "keywords": [
      "ts",
      "annotative text",
      "text editor > style"
    ]
  },
  {
    "id": "aq.ts.text.height",
    "label": "Text Height",
    "aliases": [],
    "tab": "Home",
    "group": "Style",
    "action": "text",
    "keywords": [
      "ts",
      "text height",
      "text editor > style"
    ]
  },
  {
    "id": "aq.tf.bold",
    "label": "Bold",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "bold",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.italic",
    "label": "Italic",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "italic",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.underline",
    "label": "Underline",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "underline",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.overline",
    "label": "Overline",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "overline",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.strikethrough",
    "label": "Strikethrough",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "strikethrough",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.font",
    "label": "Font",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "font",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.text.color",
    "label": "Text Color",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "text",
    "keywords": [
      "tf",
      "text color",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.background.mask",
    "label": "Background Mask",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "background mask",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.uppercase",
    "label": "Uppercase",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "uppercase",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tf.lowercase",
    "label": "Lowercase",
    "aliases": [],
    "tab": "Home",
    "group": "Formatting",
    "action": "open-annotate",
    "keywords": [
      "tf",
      "lowercase",
      "text editor > formatting"
    ]
  },
  {
    "id": "aq.tp.justification",
    "label": "Justification",
    "aliases": [],
    "tab": "Home",
    "group": "Paragraph",
    "action": "open-annotate",
    "keywords": [
      "tp",
      "justification",
      "text editor > paragraph"
    ]
  },
  {
    "id": "aq.tp.bullets.and.numbering",
    "label": "Bullets and Numbering",
    "aliases": [],
    "tab": "Home",
    "group": "Paragraph",
    "action": "open-annotate",
    "keywords": [
      "tp",
      "bullets and numbering",
      "text editor > paragraph"
    ]
  },
  {
    "id": "aq.tp.line.spacing",
    "label": "Line Spacing",
    "aliases": [],
    "tab": "Home",
    "group": "Paragraph",
    "action": "open-annotate",
    "keywords": [
      "tp",
      "line spacing",
      "text editor > paragraph"
    ]
  },
  {
    "id": "aq.tp.indents",
    "label": "Indents",
    "aliases": [],
    "tab": "Home",
    "group": "Paragraph",
    "action": "open-annotate",
    "keywords": [
      "tp",
      "indents",
      "text editor > paragraph"
    ]
  },
  {
    "id": "aq.tp.tabs",
    "label": "Tabs",
    "aliases": [],
    "tab": "Home",
    "group": "Paragraph",
    "action": "open-annotate",
    "keywords": [
      "tp",
      "tabs",
      "text editor > paragraph"
    ]
  },
  {
    "id": "aq.ti.columns",
    "label": "Columns",
    "aliases": [],
    "tab": "Home",
    "group": "Insert",
    "action": "open-annotate",
    "keywords": [
      "ti",
      "columns",
      "text editor > insert"
    ]
  },
  {
    "id": "aq.ti.symbol",
    "label": "Symbol",
    "aliases": [],
    "tab": "Home",
    "group": "Insert",
    "action": "open-annotate",
    "keywords": [
      "ti",
      "symbol",
      "text editor > insert"
    ]
  },
  {
    "id": "aq.ti.field.insert",
    "label": "Field Insert",
    "aliases": [],
    "tab": "Home",
    "group": "Insert",
    "action": "open-annotate",
    "keywords": [
      "ti",
      "field insert",
      "text editor > insert"
    ]
  },
  {
    "id": "aq.tt.find.and.replace",
    "label": "Find and Replace",
    "aliases": [],
    "tab": "Home",
    "group": "Tools",
    "action": "open-annotate",
    "keywords": [
      "tt",
      "find and replace",
      "text editor > tools"
    ]
  },
  {
    "id": "aq.tt.import.text",
    "label": "Import Text",
    "aliases": [],
    "tab": "Home",
    "group": "Tools",
    "action": "text",
    "keywords": [
      "tt",
      "import text",
      "text editor > tools"
    ]
  },
  {
    "id": "aq.tt.auto.capitalize",
    "label": "Auto-Capitalize",
    "aliases": [],
    "tab": "Home",
    "group": "Tools",
    "action": "open-annotate",
    "keywords": [
      "tt",
      "auto-capitalize",
      "text editor > tools"
    ]
  },
  {
    "id": "aq.tsc.spell.check.text",
    "label": "Spell Check Text",
    "aliases": [],
    "tab": "Home",
    "group": "Spell Check",
    "action": "text",
    "keywords": [
      "tsc",
      "spell check text",
      "text editor > spell check"
    ]
  },
  {
    "id": "aq.to.ruler",
    "label": "Ruler",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-annotate",
    "keywords": [
      "to",
      "ruler",
      "text editor > options"
    ]
  },
  {
    "id": "aq.to.undo.text",
    "label": "Undo Text",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "text",
    "keywords": [
      "to",
      "undo text",
      "text editor > options"
    ]
  },
  {
    "id": "aq.to.redo.text",
    "label": "Redo Text",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "text",
    "keywords": [
      "to",
      "redo text",
      "text editor > options"
    ]
  },
  {
    "id": "aq.close.close.text.editor",
    "label": "Close Text Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "text",
    "keywords": [
      "close",
      "close text editor",
      "text editor > close"
    ]
  },
  {
    "id": "aq.at.rectangular.array",
    "label": "Rectangular Array",
    "aliases": [],
    "tab": "Home",
    "group": "Type",
    "action": "open-modify",
    "keywords": [
      "at",
      "rectangular array",
      "array editor > type"
    ]
  },
  {
    "id": "aq.at.polar.array",
    "label": "Polar Array",
    "aliases": [],
    "tab": "Home",
    "group": "Type",
    "action": "toggle-polar",
    "keywords": [
      "at",
      "polar array",
      "array editor > type"
    ]
  },
  {
    "id": "aq.at.path.array",
    "label": "Path Array",
    "aliases": [],
    "tab": "Home",
    "group": "Type",
    "action": "open-modify",
    "keywords": [
      "at",
      "path array",
      "array editor > type"
    ]
  },
  {
    "id": "aq.ai.item.count",
    "label": "Item Count",
    "aliases": [],
    "tab": "Home",
    "group": "Items",
    "action": "open-modify",
    "keywords": [
      "ai",
      "item count",
      "array editor > items"
    ]
  },
  {
    "id": "aq.ai.item.spacing",
    "label": "Item Spacing",
    "aliases": [],
    "tab": "Home",
    "group": "Items",
    "action": "open-modify",
    "keywords": [
      "ai",
      "item spacing",
      "array editor > items"
    ]
  },
  {
    "id": "aq.ar.row.count",
    "label": "Row Count",
    "aliases": [],
    "tab": "Home",
    "group": "Rows",
    "action": "open-modify",
    "keywords": [
      "ar",
      "row count",
      "array editor > rows"
    ]
  },
  {
    "id": "aq.ar.row.spacing",
    "label": "Row Spacing",
    "aliases": [],
    "tab": "Home",
    "group": "Rows",
    "action": "open-modify",
    "keywords": [
      "ar",
      "row spacing",
      "array editor > rows"
    ]
  },
  {
    "id": "aq.al.level.count",
    "label": "Level Count",
    "aliases": [],
    "tab": "Home",
    "group": "Levels",
    "action": "open-modify",
    "keywords": [
      "al",
      "level count",
      "array editor > levels"
    ]
  },
  {
    "id": "aq.al.level.spacing",
    "label": "Level Spacing",
    "aliases": [],
    "tab": "Home",
    "group": "Levels",
    "action": "open-modify",
    "keywords": [
      "al",
      "level spacing",
      "array editor > levels"
    ]
  },
  {
    "id": "aq.ap.associative.array",
    "label": "Associative Array",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "ap",
      "associative array",
      "array editor > properties"
    ]
  },
  {
    "id": "aq.ap.base.point.array",
    "label": "Base Point Array",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "ap",
      "base point array",
      "array editor > properties"
    ]
  },
  {
    "id": "aq.ap.rotate.items",
    "label": "Rotate Items",
    "aliases": [],
    "tab": "Home",
    "group": "Properties",
    "action": "open-modify",
    "keywords": [
      "ap",
      "rotate items",
      "array editor > properties"
    ]
  },
  {
    "id": "aq.ao.edit.source",
    "label": "Edit Source",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "ao",
      "edit source",
      "array editor > options"
    ]
  },
  {
    "id": "aq.ao.replace.item",
    "label": "Replace Item",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "ao",
      "replace item",
      "array editor > options"
    ]
  },
  {
    "id": "aq.ao.reset.array",
    "label": "Reset Array",
    "aliases": [],
    "tab": "Home",
    "group": "Options",
    "action": "open-modify",
    "keywords": [
      "ao",
      "reset array",
      "array editor > options"
    ]
  },
  {
    "id": "aq.close.close.array.editor",
    "label": "Close Array Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "open-modify",
    "keywords": [
      "close",
      "close array editor",
      "array editor > close"
    ]
  },
  {
    "id": "aq.bo.edit.block.open",
    "label": "Edit Block Open",
    "aliases": [],
    "tab": "Home",
    "group": "Open Save",
    "action": "open-dxf",
    "keywords": [
      "bo",
      "edit block open",
      "block editor > open save"
    ]
  },
  {
    "id": "aq.bo.save.block",
    "label": "Save Block",
    "aliases": [],
    "tab": "Home",
    "group": "Open Save",
    "action": "save",
    "keywords": [
      "bo",
      "save block",
      "block editor > open save"
    ]
  },
  {
    "id": "aq.bo.save.block.as",
    "label": "Save Block As",
    "aliases": [],
    "tab": "Home",
    "group": "Open Save",
    "action": "save",
    "keywords": [
      "bo",
      "save block as",
      "block editor > open save"
    ]
  },
  {
    "id": "aq.bg.block.coincident",
    "label": "Block Coincident",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block coincident",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.parallel",
    "label": "Block Parallel",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block parallel",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.perpendicular",
    "label": "Block Perpendicular",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block perpendicular",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.horizontal",
    "label": "Block Horizontal",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block horizontal",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.vertical",
    "label": "Block Vertical",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block vertical",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.tangent",
    "label": "Block Tangent",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block tangent",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.fix",
    "label": "Block Fix",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block fix",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bg.block.equal",
    "label": "Block Equal",
    "aliases": [],
    "tab": "Home",
    "group": "Geometric",
    "action": "open-modify",
    "keywords": [
      "bg",
      "block equal",
      "block editor > geometric"
    ]
  },
  {
    "id": "aq.bd.block.linear.constraint",
    "label": "Block Linear Constraint",
    "aliases": [],
    "tab": "Home",
    "group": "Dimensional",
    "action": "open-modify",
    "keywords": [
      "bd",
      "block linear constraint",
      "block editor > dimensional"
    ]
  },
  {
    "id": "aq.bd.block.angular.constraint",
    "label": "Block Angular Constraint",
    "aliases": [],
    "tab": "Home",
    "group": "Dimensional",
    "action": "open-modify",
    "keywords": [
      "bd",
      "block angular constraint",
      "block editor > dimensional"
    ]
  },
  {
    "id": "aq.bd.block.radial.constraint",
    "label": "Block Radial Constraint",
    "aliases": [],
    "tab": "Home",
    "group": "Dimensional",
    "action": "open-modify",
    "keywords": [
      "bd",
      "block radial constraint",
      "block editor > dimensional"
    ]
  },
  {
    "id": "aq.bm.block.parameters.manager",
    "label": "Block Parameters Manager",
    "aliases": [],
    "tab": "Home",
    "group": "Manage",
    "action": "open-modify",
    "keywords": [
      "bm",
      "block parameters manager",
      "block editor > manage"
    ]
  },
  {
    "id": "aq.bm.construction.geometry",
    "label": "Construction Geometry",
    "aliases": [],
    "tab": "Home",
    "group": "Manage",
    "action": "open-modify",
    "keywords": [
      "bm",
      "construction geometry",
      "block editor > manage"
    ]
  },
  {
    "id": "aq.bm.delete.block.constraints",
    "label": "Delete Block Constraints",
    "aliases": [],
    "tab": "Home",
    "group": "Manage",
    "action": "open-modify",
    "keywords": [
      "bm",
      "delete block constraints",
      "block editor > manage"
    ]
  },
  {
    "id": "aq.bp.point.parameter",
    "label": "Point Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "point parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.linear.parameter",
    "label": "Linear Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "linear parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.polar.parameter",
    "label": "Polar Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "toggle-polar",
    "keywords": [
      "bp",
      "polar parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.xy.parameter",
    "label": "XY Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "xy parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.rotation.parameter",
    "label": "Rotation Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "rotation parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.alignment.parameter",
    "label": "Alignment Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "alignment parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.flip.parameter",
    "label": "Flip Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "flip parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.visibility.parameter",
    "label": "Visibility Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "visibility parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.lookup.parameter",
    "label": "Lookup Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "lookup parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.bp.base.point.parameter",
    "label": "Base Point Parameter",
    "aliases": [],
    "tab": "Home",
    "group": "Parameters",
    "action": "open-modify",
    "keywords": [
      "bp",
      "base point parameter",
      "block editor > parameters"
    ]
  },
  {
    "id": "aq.ba.move.action",
    "label": "Move Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "move action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.scale.action",
    "label": "Scale Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "scale action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.stretch.action",
    "label": "Stretch Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "stretch action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.polar.stretch.action",
    "label": "Polar Stretch Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "toggle-polar",
    "keywords": [
      "ba",
      "polar stretch action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.rotate.action",
    "label": "Rotate Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "rotate action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.flip.action",
    "label": "Flip Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "flip action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.array.action",
    "label": "Array Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "array action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.ba.lookup.action",
    "label": "Lookup Action",
    "aliases": [],
    "tab": "Home",
    "group": "Actions",
    "action": "open-modify",
    "keywords": [
      "ba",
      "lookup action",
      "block editor > actions"
    ]
  },
  {
    "id": "aq.bv.visibility.modes",
    "label": "Visibility Modes",
    "aliases": [],
    "tab": "Home",
    "group": "Visibility",
    "action": "open-modify",
    "keywords": [
      "bv",
      "visibility modes",
      "block editor > visibility"
    ]
  },
  {
    "id": "aq.bv.visibility.states",
    "label": "Visibility States",
    "aliases": [],
    "tab": "Home",
    "group": "Visibility",
    "action": "open-modify",
    "keywords": [
      "bv",
      "visibility states",
      "block editor > visibility"
    ]
  },
  {
    "id": "aq.bt.test.block",
    "label": "Test Block",
    "aliases": [],
    "tab": "Home",
    "group": "Test",
    "action": "open-modify",
    "keywords": [
      "bt",
      "test block",
      "block editor > test"
    ]
  },
  {
    "id": "aq.close.close.block.editor",
    "label": "Close Block Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "open-modify",
    "keywords": [
      "close",
      "close block editor",
      "block editor > close"
    ]
  },
  {
    "id": "aq.pe.close.polyline",
    "label": "Close Polyline",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "close polyline",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.open.polyline",
    "label": "Open Polyline",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-dxf",
    "keywords": [
      "pe",
      "open polyline",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.join.polyline",
    "label": "Join Polyline",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "join polyline",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.polyline.width",
    "label": "Polyline Width",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "polyline width",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.fit.curve",
    "label": "Fit Curve",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "fit curve",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.spline.curve",
    "label": "Spline Curve",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "spline curve",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.decurve",
    "label": "Decurve",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "decurve",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.reverse.polyline",
    "label": "Reverse Polyline",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "reverse polyline",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.pe.edit.vertex",
    "label": "Edit Vertex",
    "aliases": [],
    "tab": "Home",
    "group": "Edit",
    "action": "open-modify",
    "keywords": [
      "pe",
      "edit vertex",
      "polyline editor > edit"
    ]
  },
  {
    "id": "aq.close.close.polyline.editor",
    "label": "Close Polyline Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "open-modify",
    "keywords": [
      "close",
      "close polyline editor",
      "polyline editor > close"
    ]
  },
  {
    "id": "aq.tr.insert.row.above",
    "label": "Insert Row Above",
    "aliases": [],
    "tab": "Home",
    "group": "Rows",
    "action": "open-modify",
    "keywords": [
      "tr",
      "insert row above",
      "table cell > rows"
    ]
  },
  {
    "id": "aq.tr.insert.row.below",
    "label": "Insert Row Below",
    "aliases": [],
    "tab": "Home",
    "group": "Rows",
    "action": "open-modify",
    "keywords": [
      "tr",
      "insert row below",
      "table cell > rows"
    ]
  },
  {
    "id": "aq.tr.delete.rows",
    "label": "Delete Rows",
    "aliases": [],
    "tab": "Home",
    "group": "Rows",
    "action": "open-modify",
    "keywords": [
      "tr",
      "delete rows",
      "table cell > rows"
    ]
  },
  {
    "id": "aq.tc.insert.column.left",
    "label": "Insert Column Left",
    "aliases": [],
    "tab": "Home",
    "group": "Columns",
    "action": "open-modify",
    "keywords": [
      "tc",
      "insert column left",
      "table cell > columns"
    ]
  },
  {
    "id": "aq.tc.insert.column.right",
    "label": "Insert Column Right",
    "aliases": [],
    "tab": "Home",
    "group": "Columns",
    "action": "open-modify",
    "keywords": [
      "tc",
      "insert column right",
      "table cell > columns"
    ]
  },
  {
    "id": "aq.tc.delete.columns",
    "label": "Delete Columns",
    "aliases": [],
    "tab": "Home",
    "group": "Columns",
    "action": "open-modify",
    "keywords": [
      "tc",
      "delete columns",
      "table cell > columns"
    ]
  },
  {
    "id": "aq.tm.merge.cells",
    "label": "Merge Cells",
    "aliases": [],
    "tab": "Home",
    "group": "Merge",
    "action": "open-modify",
    "keywords": [
      "tm",
      "merge cells",
      "table cell > merge"
    ]
  },
  {
    "id": "aq.tm.unmerge.cells",
    "label": "Unmerge Cells",
    "aliases": [],
    "tab": "Home",
    "group": "Merge",
    "action": "open-modify",
    "keywords": [
      "tm",
      "unmerge cells",
      "table cell > merge"
    ]
  },
  {
    "id": "aq.tcs.match.cell",
    "label": "Match Cell",
    "aliases": [],
    "tab": "Home",
    "group": "Cell Styles",
    "action": "open-modify",
    "keywords": [
      "tcs",
      "match cell",
      "table cell > cell styles"
    ]
  },
  {
    "id": "aq.tcs.cell.alignment",
    "label": "Cell Alignment",
    "aliases": [],
    "tab": "Home",
    "group": "Cell Styles",
    "action": "open-modify",
    "keywords": [
      "tcs",
      "cell alignment",
      "table cell > cell styles"
    ]
  },
  {
    "id": "aq.tcs.cell.borders",
    "label": "Cell Borders",
    "aliases": [],
    "tab": "Home",
    "group": "Cell Styles",
    "action": "open-modify",
    "keywords": [
      "tcs",
      "cell borders",
      "table cell > cell styles"
    ]
  },
  {
    "id": "aq.tcs.cell.locking",
    "label": "Cell Locking",
    "aliases": [],
    "tab": "Home",
    "group": "Cell Styles",
    "action": "open-modify",
    "keywords": [
      "tcs",
      "cell locking",
      "table cell > cell styles"
    ]
  },
  {
    "id": "aq.td.data.format",
    "label": "Data Format",
    "aliases": [],
    "tab": "Home",
    "group": "Data",
    "action": "open-modify",
    "keywords": [
      "td",
      "data format",
      "table cell > data"
    ]
  },
  {
    "id": "aq.td.block.in.cell",
    "label": "Block in Cell",
    "aliases": [],
    "tab": "Home",
    "group": "Data",
    "action": "open-modify",
    "keywords": [
      "td",
      "block in cell",
      "table cell > data"
    ]
  },
  {
    "id": "aq.td.field.in.cell",
    "label": "Field in Cell",
    "aliases": [],
    "tab": "Home",
    "group": "Data",
    "action": "open-modify",
    "keywords": [
      "td",
      "field in cell",
      "table cell > data"
    ]
  },
  {
    "id": "aq.td.formula.in.cell",
    "label": "Formula in Cell",
    "aliases": [],
    "tab": "Home",
    "group": "Data",
    "action": "open-modify",
    "keywords": [
      "td",
      "formula in cell",
      "table cell > data"
    ]
  },
  {
    "id": "aq.td.link.cell.data",
    "label": "Link Cell Data",
    "aliases": [],
    "tab": "Home",
    "group": "Data",
    "action": "open-modify",
    "keywords": [
      "td",
      "link cell data",
      "table cell > data"
    ]
  },
  {
    "id": "aq.close.close.table.editor",
    "label": "Close Table Editor",
    "aliases": [],
    "tab": "Home",
    "group": "Close",
    "action": "open-modify",
    "keywords": [
      "close",
      "close table editor",
      "table cell > close"
    ]
  },
  {
    "id": "aq.file.new",
    "label": "New",
    "aliases": [
      "NEW"
    ],
    "tab": "Home",
    "group": "Quick Access",
    "action": "new-drawing",
    "keywords": [
      "file",
      "new",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.open",
    "label": "Open",
    "aliases": [
      "OPEN"
    ],
    "tab": "Home",
    "group": "Quick Access",
    "action": "open-dxf",
    "keywords": [
      "file",
      "open",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.save",
    "label": "Save",
    "aliases": [
      "QSAVE"
    ],
    "tab": "Home",
    "group": "Quick Access",
    "action": "save",
    "keywords": [
      "file",
      "save",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.save.as",
    "label": "Save As",
    "aliases": [
      "SAVEAS"
    ],
    "tab": "Home",
    "group": "Quick Access",
    "action": "save",
    "keywords": [
      "file",
      "save as",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.plot",
    "label": "Plot",
    "aliases": [],
    "tab": "Home",
    "group": "Quick Access",
    "action": "open-output",
    "keywords": [
      "file",
      "plot",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.undo",
    "label": "Undo",
    "aliases": [
      "U"
    ],
    "tab": "Home",
    "group": "Quick Access",
    "action": "undo",
    "keywords": [
      "file",
      "undo",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.redo",
    "label": "Redo",
    "aliases": [],
    "tab": "Home",
    "group": "Quick Access",
    "action": "redo",
    "keywords": [
      "file",
      "redo",
      "app menu > quick access"
    ]
  },
  {
    "id": "aq.file.share",
    "label": "Share",
    "aliases": [],
    "tab": "Home",
    "group": "Quick Access",
    "action": "new-drawing",
    "keywords": [
      "file",
      "share",
      "app menu > quick access"
    ]
  }
];

export const ALL_CAD_TOOL_REGISTRY: CadToolDefinition[] = Array.from(new Map([...V3_SHELL_COMMANDS, ...CAD_TOOL_REGISTRY].map(tool => [tool.id, tool])).values());
