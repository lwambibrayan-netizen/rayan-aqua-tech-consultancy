/**
 * Single routing table from the V3 command surface into the OCCT command
 * interpreter. A null result is deliberate: callers must report an unsupported
 * command rather than falling back to the legacy shell/React drawing handlers.
 */
import { resolveAquaCadCommand } from './occt-cad-command-system';

/** One OCCT execution boundary for all model-space, annotation, edit, inquiry,
 * layout and drawing-output tools. UI navigation and document lifecycle remain
 * shell services; no registered geometry command may fall back to React drawing. */
export const OCCT_2D_COMMAND_ACTIONS = Object.freeze([
  'draw-line','draw-polyline','draw-polygon','draw-spline','draw-revision-cloud',
  'draw-rectangle','draw-circle','draw-ellipse','draw-arc','select','erase','undo','redo',
  'pan','zoom-extents','toggle-osnap','toggle-grid','toggle-ortho','toggle-polar',
  'dimension','text','leader','open-dxf','export-dxf','drawing-audit','clash-check',
  'open-modify','open-manage','open-insert','open-annotate','open-output',
] as const);

const OCCT_2D_HOST_UI_LABELS = new Set([
  'MODIFY TOOLS','ANNOTATION TOOLS','PLUGIN MANAGER','LOAD PLUGIN','RUN SCRIPT',
  'GET MORE PLUGINS','FEATURED PLUGIN LIST','ZOOM: WINDOW','ZOOM: PREVIOUS',
  'ZOOM: REALTIME','ZOOM: OBJECT','SPELL CHECK TEXT','CLOSE TEXT EDITOR','ARC-ALIGNED TEXT',
]);

export function isOcct2DCommandAction(action: string, label = ''): boolean {
  if (!(OCCT_2D_COMMAND_ACTIONS as readonly string[]).includes(action)) return false;
  const normalized=label.trim().toUpperCase().replace(/\s+/g,' ');
  return !OCCT_2D_HOST_UI_LABELS.has(normalized);
}

export function resolveOcctCadCommand(action: string, label = ''): string | null {
  const name = label.trim().toUpperCase().replace(/\s+/g, ' ');
  const direct: Record<string,string> = {
    'draw-line':'LINE','draw-polyline':'PLINE','draw-polygon':'POL',
    'draw-spline':'SPL','draw-rectangle':'RECTANG','draw-circle':'CIRCLE',
    'draw-ellipse':'EL','draw-arc':'ARC','select':'SELECT','erase':'ERASE',
    'undo':'U','redo':'REDO','pan':'PAN','zoom-extents':'ZE',
    'toggle-osnap':'OSNAP','toggle-grid':'GRID','toggle-ortho':'ORTHO',
  };
  if (action === 'draw-revision-cloud') return 'REVCLOUD';
  if (action === 'drawing-audit') return 'AUDIT';
  if (action === 'clash-check') return 'CLASH';
  if (action === 'draw-line' && name === 'CONSTRUCTION LINE') return 'XLINE';
  if (action === 'draw-line' && name === 'RAY') return 'RAY';
  if (action === 'draw-polyline' && name === 'MULTILINE') return 'MLINE';
  if (action === 'draw-rectangle' && name === 'SLOT') return 'SLOT';
  if (action === 'draw-rectangle' && name === 'RECTANGULAR VIEWPORT') return 'MVIEW';
  if (action === 'draw-circle' && name.includes('TAN TAN RADIUS')) return 'CIRCLE-TTR';
  if (action === 'draw-circle' && name.includes('TAN TAN TAN')) return 'CIRCLE-TTT';
  if (action === 'draw-circle' && /TAN|TANGENT/.test(name)) return null;
  if (action === 'draw-arc') {
    if (name === 'ARC: CONTINUE') return 'ARC';
    if (name.includes('START CENTER END')) return 'ARC-SCE';
    if (name.includes('START CENTER ANGLE')) return 'ARC-SCA';
    if (name.includes('START CENTER LENGTH')) return 'ARC-SCL';
    if (name.includes('CENTER START END')) return 'ARC-CSE';
    if (name.includes('CENTER START ANGLE')) return 'ARC-CSA';
    if (name.includes('CENTER START LENGTH')) return 'ARC-CSL';
    if (name.includes('START END ANGLE')) return 'ARC-SEA';
    if (name.includes('START END RADIUS')) return 'ARC-SER';
    if (name.includes('START END DIRECTION')) return 'ARC-SED';
    // Ribbon labels vary between "3-Point Arc", "3 Point Arc" and "Arc: 3 Point".
    // All are the same three-point OCCT command, not unsupported variants.
    if (name === 'ARC' || /3[\\s-]*POINTS?/.test(name) || name === '3P') return 'ARC';
    return null;
  }
  if (action === 'draw-ellipse') {
    if (name.includes('ELLIPTICAL ARC')) return 'ELLIPSE-ARC';
    if (name.includes('CENTER')) return 'ELLIPSE-CENTER';
    if (name === 'ELLIPSE' || name.includes('AXIS')) return 'ELLIPSE';
    return null;
  }
  if (action === 'draw-spline' && name.includes('CONTROL VERTICES')) return 'SPL-CV';
  if (action === 'text') {
    const commands:Record<string,string>={
      'TEXT':'TEXT','SINGLE-LINE TEXT':'TEXT','TEXT STYLE':'TEXTSTYLE','SCALE TEXT':'SCALE',
      'JUSTIFY TEXT':'JUSTIFY','BATCH TEXT EDIT':'MTEXT','TEXT MASK':'WIPEOUT',
      'EXPLODE TEXT':'EXPLODE','TEXT STYLE EDIT':'TEXTSTYLE','ANNOTATIVE TEXT':'MTEXT',
      'TEXT HEIGHT':'MTEXT','TEXT COLOR':'MTEXT','IMPORT TEXT':'IMPORT','UNDO TEXT':'UNDO','REDO TEXT':'REDO',
    };
    return commands[name]??null;
  }
  if (action === 'leader') {
    const commands:Record<string,string>={'LEADER':'LEADER','MULTILEADER':'LEADER','ADD LEADER':'LEADER',
      'MULTILEADER STYLE':'MLEADERSTYLE','LEADER STYLE':'MLEADERSTYLE','REMOVE LEADER':'ERASE',
      'ALIGN LEADERS':'ALIGN','COLLECT LEADERS':'LEADER'};
    return commands[name]??null;
  }
  if (action === 'toggle-polar') {
    if (['POLAR TRACKING','POLAR PARAMETER','POLAR STRETCH ACTION'].includes(name)) return 'POLAR';
    if (name === 'POLAR ARRAY') return 'POLARARRAY';
    return null;
  }
  if (action === 'zoom-extents') {
    if (name === 'ZOOM' || name === 'ZOOM: EXTENTS' || name === 'ZOOM EXTENTS' || name === 'ZOOM: ALL' || name === 'ZOOM ALL') return 'ZE';
    return null;
  }
  if (action === 'open-annotate') {
    const commands:Record<string,string>={'LINEAR':'DLI','BASELINE':'DIMBASELINE','CONTINUE':'DIMCONTINUE',
      'TEXT STYLE':'TEXTSTYLE','TABLE':'TABLE','TABLE STYLE':'TABLESTYLE'};
    if(commands[name])return commands[name];
  }
  if (action === 'dimension') {
    const name = label.trim().toUpperCase();
    if (name.includes('DIAMETER')) return 'DDI';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('ALIGNED')) return 'DAL';
    if (name === 'DIMENSION' || name === 'LINEAR DIMENSION' || name === 'DIMENSION: LINEAR') return 'DLI';
    if (name === 'DIMENSION STYLE') return 'DIMSTYLE';
    const commands:Record<string,string>={'MEASURE POINTS':'ID','DIMENSION: ARC LENGTH':'DIMARC','DIMENSION: JOGGED':'DIMJOGGED','DIMENSION: ORDINATE':'DIMORDINATE','QUICK DIMENSION':'QDIM','MEASURE':'MEASURE','MEASURE: DISTANCE':'MEASURE','MEASURE: ANGLE':'MEASUREANGLE','MEASURE: VOLUME':'VOLUME','MEASURE: AREA':'AREA','AREA':'AREA','ID POINT':'ID','LIST PROPERTIES':'LIST'};
    return commands[name]??null;
  }
  if(action==='draw-line'){
    const commands:Record<string,string>={'Construction Line':'XLINE','Ray':'RAY'};
    if(commands[label])return commands[label];
  }
  if(action==='draw-arc'&&label==='Arc: Continue')return 'ARC';
  if(action==='text'){
    const commands:Record<string,string>={'Text Style':'TEXTSTYLE','Scale Text':'SCALE','Justify Text':'JUSTIFY','Batch Text Edit':'MTEXT','Text Mask':'WIPEOUT','Arc-Aligned Text':'ARCTEXT','Explode Text':'EXPLODE','Text Style Edit':'TEXTSTYLE','Annotative Text':'MTEXT','Text Height':'MTEXT','Text Color':'MTEXT','Import Text':'IMPORTTEXT','Spell Check Text':'SPELLCHECK','Undo Text':'UNDO','Redo Text':'REDO','Close Text Editor':'MTEXT'};
    if(commands[label])return commands[label];
  }
  if(action==='leader'){
    const commands:Record<string,string>={'Multileader Style':'MLEADERSTYLE','Remove Leader':'MLEADER','Align Leaders':'MLEADER','Collect Leaders':'MLEADER','Leader Style':'MLEADERSTYLE'};
    if(commands[label])return commands[label];
  }
  if(action==='export-dxf'){
    const commands:Record<string,string>={'Plot Style':'PLOT','Plotter Manager':'PLOT','Plot Style Manager':'PLOT','Export: PDF':'EXPORT','Export: SVG':'EXPORT','Export: Image':'EXPORT','Export: STL':'EXPORT','Export: DXF':'EXPORT','Export: STEP':'EXPORT','Batch Plot':'PLOT','Sheet Set Publish':'PUBLISH','3D Print':'EXPORT','Publish Link':'EXPORT','Imprint':'IMPRINT','PCF Export':'EXPORT','IFC Export':'EXPORT','Export DXF':'EXPORT'};
    if(commands[label])return commands[label];
  }
  if(action==='open-dxf'){
    const commands:Record<string,string>={'PDF Import':'IMPORT','SVG Import':'IMPORT','STEP Import':'IMPORT','IGES Import':'IMPORT','STL Import':'IMPORT','DXF Import':'IMPORT','Import Export Settings':'DOCUMENT','Markup Import':'IMPORT','EPANET Import':'IMPORT','LandXML Import':'IMPORT','Import Layout':'LAYOUT','Edit Block Open':'BEDIT','Open Polyline':'PEDIT','Open / Import DXF':'IMPORT'};
    if(commands[label])return commands[label];
  }
  if(action==='drawing-audit'&&['Spell Check','Check Standards','Batch Standards Checker','Audit','Check','PID Check','Consistency Check','Design Check','Drawing Audit'].includes(label))return 'AUDIT';
  if(action==='zoom-extents'&&['Zoom: Window','Zoom: Previous','Zoom: Realtime','Zoom: Object'].includes(label))return 'ZOOM';
  if(action==='clash-check'&&['Interference Check','Clash Detection','Check Pipe Clashes'].includes(label))return 'CLASH';
  if (action === 'open-annotate') {
    if (name === 'TEXT') return 'TEXT';
    if (name === 'LEADER' || name === 'MULTILEADER') return 'LEADER';
    if (name === 'TEXT STYLE' || name === 'TEXT STYLE EDIT') return 'TEXTSTYLE';
    if (name === 'LINEAR DIMENSION' || name === 'DIMENSION: LINEAR') return 'DLI';
    if (name === 'ALIGNED DIMENSION') return 'DAL';
    if (name === 'TABLE') return 'TABLE';
    if (name === 'TABLE STYLE') return 'TABLESTYLE';
    if (name === 'FIND' || name === 'FIND AND REPLACE') return 'FIND';
    if (name === 'UPDATE') return 'DIMUPDATE';
    if (name === 'TOLERANCE') return 'TOLERANCE';
    if (name === 'INSPECT') return 'INSPECT';
    if (name === 'BREAK') return 'DIMBREAK';
    if (name === 'SPACE') return 'DIMSPACE';
    if (name === 'ADJUST') return 'DIMADJUST';
    if (name === 'REASSOCIATE') return 'DIMREASSOCIATE';
    if (name === 'OVERRIDE') return 'DIMOVERRIDE';
    if (['EDIT CELL','INSERT FIELD','FIELD INSERT','LINK TO DATA','INSERT ROW ABOVE','INSERT ROW BELOW','DELETE ROWS','INSERT COLUMN LEFT','INSERT COLUMN RIGHT','DELETE COLUMNS','MERGE CELLS','UNMERGE CELLS','MATCH CELL','CELL ALIGNMENT','CELL BORDERS','CELL LOCKING','DATA FORMAT','BLOCK IN CELL','FIELD IN CELL','FORMULA IN CELL','LINK CELL DATA','CLOSE TABLE EDITOR'].includes(name)) return 'TABLE';
    if (name === 'WIPEOUT') return 'WIPEOUT';
    if (['BOLD','ITALIC','UNDERLINE','OVERLINE','STRIKETHROUGH','FONT','BACKGROUND MASK','UPPERCASE','LOWERCASE','JUSTIFICATION','BULLETS AND NUMBERING','LINE SPACING','INDENTS','TABS','COLUMNS','SYMBOL','AUTO-CAPITALIZE','RULER'].includes(name)) return 'MTEXT';
    if (name === 'MARKUP SET') return 'MARKUP';
    return null;
  }
  if (action === 'open-modify') {
    const modify: Record<string,string> = {
      MOVE:'MOVE',COPY:'COPY',ROTATE:'ROTATE',MIRROR:'MIRROR',SCALE:'SCALE',
      STRETCH:'STRETCH',TRIM:'TRIM',EXTEND:'EXTEND',FILLET:'FILLET',
      CHAMFER:'CHAMFER',OFFSET:'OFFSET','RECTANGULAR ARRAY':'ARRAY',
      ARRAY:'ARRAY','ARRAY: RECTANGULAR':'ARRAY','POLAR ARRAY':'POLARARRAY',
      'ARRAY: POLAR':'POLARARRAY','PATH ARRAY':'PATHARRAY','ARRAY: PATH':'PATHARRAY',
      BREAK:'BREAK','BREAK AT POINT':'BREAK',EXPLODE:'EXPLODE',JOIN:'JOIN',
      LENGTHEN:'LENGTHEN',DIVIDE:'DIVIDE','MEASURE: LENGTH':'MEASUREPATH',
      'MEASURE: DISTANCE':'MEASURE','MEASURE: AREA':'AREA',
      HATCH:'HATCH','REMOVE HATCH':'UNHATCH',DONUT:'DONUT','MATCH PROPERTIES':'MATCHPROP',
      REVERSE:'REVERSE','FENCE SELECT':'FENCE','LASSO SELECT':'LASSO',
      ALIGN:'ALIGN','POINT':'POINT',BOUNDARY:'BOUNDARY',REGION:'REGION',WIPEOUT:'WIPEOUT','POLYLINE EDIT':'PEDIT',PEDIT:'PEDIT',
      GRADIENT:'HATCH',BLEND:'BLEND',OVERKILL:'OVERKILL','EDIT POLYLINE':'PEDIT','EDIT SPLINE':'PEDIT','EDIT HATCH':'HATCHEDIT','DRAW ORDER':'DRAWORDER',
      GROUP:'GROUP',UNGROUP:'UNGROUP','GROUP EDIT':'GROUPEDIT','GROUP MANAGER':'GROUPMANAGER','SELECT SIMILAR':'SELECTSIMILAR','QUICK SELECT':'QSELECT',
      PASTE:'PASTE','PASTE: PASTE':'PASTE','PASTE: PASTE AS BLOCK':'PASTEBLOCK','PASTE: PASTE TO ORIGINAL COORDINATES':'PASTEORIGINAL','PASTE: PASTE SPECIAL':'PASTE','CUT':'CUT','COPY CLIP':'COPYCLIP','COPY WITH BASE POINT':'COPY',
      MODEL:'MODEL','NEW LAYOUT':'LAYOUT','PAGE SETUP':'PAGESETUP','RENAME LAYOUT':'LAYOUT','DELETE LAYOUT':'LAYOUT',
      'POLYGONAL VIEWPORT':'VIEWPORT','OBJECT VIEWPORT':'VIEWPORT','CLIP VIEWPORT':'VIEWPORT','MAXIMIZE VIEWPORT':'VIEWPORT','LOCK VIEWPORT':'VIEWPORT','VIEWPORT SCALE':'VIEWPORT',
      'HATCH PATTERN':'HATCHEDIT','SOLID FILL':'HATCHEDIT','GRADIENT FILL':'HATCHEDIT','USER DEFINED PATTERN':'HATCHEDIT','HATCH TYPE':'HATCHEDIT','HATCH COLOR':'HATCHEDIT','BACKGROUND COLOR':'HATCHEDIT','HATCH TRANSPARENCY':'HATCHEDIT','HATCH ANGLE':'HATCHEDIT','HATCH SCALE':'HATCHEDIT','HATCH LAYER':'HATCHEDIT','SET ORIGIN':'HATCHEDIT','BOTTOM LEFT ORIGIN':'HATCHEDIT','CENTER ORIGIN':'HATCHEDIT','TOP RIGHT ORIGIN':'HATCHEDIT','ASSOCIATIVE':'HATCHEDIT','ANNOTATIVE HATCH':'HATCHEDIT','GAP TOLERANCE':'HATCHEDIT','ISLAND DETECTION':'HATCHEDIT','DRAW ORDER HATCH':'HATCHEDIT','CLOSE HATCH EDITOR':'HATCHEDIT',
      'ITEM COUNT':'ARRAY','ITEM SPACING':'ARRAY','ROW COUNT':'ARRAY','ROW SPACING':'ARRAY','LEVEL COUNT':'ARRAY','LEVEL SPACING':'ARRAY','ASSOCIATIVE ARRAY':'ARRAY','BASE POINT ARRAY':'ARRAY','ROTATE ITEMS':'ARRAY','EDIT SOURCE':'ARRAY','REPLACE ITEM':'ARRAY','RESET ARRAY':'ARRAY','CLOSE ARRAY EDITOR':'ARRAY',
      SELECTABLE:'SELECT','QUICK CALCULATOR':'CALCULATOR','PICK POINTS':'SELECT','SELECT BOUNDARY':'BOUNDARY','REMOVE BOUNDARY':'BOUNDARY','RECREATE BOUNDARY':'BOUNDARY','DISPLAY BOUNDARY OBJECTS':'BOUNDARY',
      'DELETE BLOCK CONSTRAINTS':'CONSTRAINT','POINT PARAMETER':'CONSTRAINT','LINEAR PARAMETER':'CONSTRAINT','XY PARAMETER':'CONSTRAINT','ROTATION PARAMETER':'CONSTRAINT','ALIGNMENT PARAMETER':'CONSTRAINT','FLIP PARAMETER':'CONSTRAINT','VISIBILITY PARAMETER':'CONSTRAINT','LOOKUP PARAMETER':'CONSTRAINT','BASE POINT PARAMETER':'CONSTRAINT',
      'MOVE ACTION':'BLOCK','SCALE ACTION':'BLOCK','STRETCH ACTION':'BLOCK','ROTATE ACTION':'BLOCK','FLIP ACTION':'BLOCK','ARRAY ACTION':'BLOCK','LOOKUP ACTION':'BLOCK','VISIBILITY MODES':'BLOCK','VISIBILITY STATES':'BLOCK','TEST BLOCK':'BLOCK','CLOSE BLOCK EDITOR':'BLOCK',
      'FIT CURVE':'PEDIT','SPLINE CURVE':'PEDIT','DECURVE':'PEDIT','REVERSE POLYLINE':'PEDIT','EDIT VERTEX':'PEDIT','CLOSE POLYLINE EDITOR':'PEDIT',
      'INSERT ROW ABOVE':'TABLE','INSERT ROW BELOW':'TABLE','DELETE ROWS':'TABLE','INSERT COLUMN LEFT':'TABLE','INSERT COLUMN RIGHT':'TABLE','DELETE COLUMNS':'TABLE','MERGE CELLS':'TABLE','UNMERGE CELLS':'TABLE','MATCH CELL':'TABLE','CELL ALIGNMENT':'TABLE','CELL BORDERS':'TABLE','CELL LOCKING':'TABLE','DATA FORMAT':'TABLE','BLOCK IN CELL':'TABLE','FIELD IN CELL':'TABLE','FORMULA IN CELL':'TABLE','LINK CELL DATA':'TABLE','CLOSE TABLE EDITOR':'TABLE',
      'BLOCK COINCIDENT':'CONSTRAINT','BLOCK PARALLEL':'CONSTRAINT','BLOCK PERPENDICULAR':'CONSTRAINT','BLOCK HORIZONTAL':'CONSTRAINT','BLOCK VERTICAL':'CONSTRAINT','BLOCK TANGENT':'CONSTRAINT','BLOCK FIX':'CONSTRAINT','BLOCK EQUAL':'CONSTRAINT','BLOCK LINEAR CONSTRAINT':'CONSTRAINT','BLOCK ANGULAR CONSTRAINT':'CONSTRAINT','BLOCK RADIAL CONSTRAINT':'CONSTRAINT','BLOCK PARAMETERS MANAGER':'PARAMETER',
      'CONSTRUCTION GEOMETRY':'XLINE','CLOSE POLYLINE':'PEDIT','JOIN POLYLINE':'PEDIT','POLYLINE WIDTH':'PEDIT',

    };
    if (name === 'MODIFY TOOLS') return null;
    return modify[name] ?? null;
  }
  if (action === 'open-manage') {
    if (name === 'USER COORDINATE SYSTEM') return 'UCS';
    if (name === 'GEOMETRIC CONSTRAINTS') return 'CONSTRAINT';
    if (name === 'PAPER SPACE LAYOUTS') return 'LAYOUT';

    if (['LAYER TRANSLATOR'].includes(name)) return 'LAYTRANS';
    if (name === 'DRAWING RECOVERY') return 'RECOVERY';
    if (['PROPERTIES PALETTE','PROPERTIES'].includes(name)) return 'LIST';
    if (['TOOL PALETTES','SHEET SET MANAGER','COMMAND LINE','MODEL EXPLORER','USER INTERFACE','WORKSPACES'].includes(name)) return 'DOCUMENT';
    if (['EDIT ALIASES','LOAD PLUGIN','RUN SCRIPT','RECORD MACRO','RUN MACRO','PLUGIN MANAGER','SCRIPT EDITOR','CONFIGURE STANDARDS'].includes(name)) return 'SCRIPT';
    if (name === 'PURGE') return 'PURGE';
    if (name === 'OVERKILL') return 'OVERKILL';
    if (['REMOVE PROXIES'].includes(name)) return 'PURGE';
    if (['OPTIONS','DRAFTING SETTINGS','ANNOTATION SCALE LIST','DYNAMIC INPUT SETTINGS','QUICK PROPERTIES SETTINGS'].includes(name)) return 'DOCUMENT';
    if (['LAYER MANAGER','LAYER PROPERTIES','LAYERS PALETTE','MAKE CURRENT','MATCH LAYER','PREVIOUS LAYER','ISOLATE','UNISOLATE','FREEZE','OFF','LOCK','UNLOCK','MERGE','DELETE','WALK'].includes(name)) return 'LAYER';
    if (name === 'LAYER STATES') return 'LAYERSTATE';
    if (name === 'MATCH PROPERTIES') return 'MATCHPROP';
    if (name === 'EXTERNAL REFERENCES') return 'XREF';
    if (name === 'RECOVER' || name === 'RECOVERY MANAGER') return 'RECOVERY';
    if (name === 'UNITS') return 'UNITS';
    if (name === 'LIST' || name === 'PROPERTIES') return 'LIST';
    return null;
  }
  if (action === 'open-insert') {
    if (['EDIT BLOCK','BLOCK AUTHORING','CLOSE BLOCK EDITOR'].includes(name)) return 'BEDIT';
    if (name === 'ATTRIBUTE DEFINITION') return 'ATTDEF';
    if (name === 'EDIT BLOCK ATTRIBUTES') return 'ATTEDIT';
    if (name === 'BLOCK') return 'BLOCK';
    if (['WRITE BLOCK','BASE POINT'].includes(name)) return 'BLOCK';
    if (['ATTACH','ATTACH: IMAGE','ATTACH: PDF UNDERLAY','ATTACH: DGN UNDERLAY','ATTACH: POINT CLOUD','CLIP','FRAMES','ADJUST','FADE','IMAGE TRACE'].includes(name)) return 'XREF';
    if (['DATA LINK','EXTRACT DATA','LINK FIELDS'].includes(name)) return 'TABLE';
    if (name === 'CENTER MARK') return 'CENTERMARK';
    if (name === 'CENTERLINE') return 'CENTERLINE';
    if (['ADD CURRENT SCALE','DELETE CURRENT SCALE','SYNC SCALE POSITIONS','ANNOTATIVE VISIBILITY','SCALE LIST'].includes(name)) return 'DOCUMENT';
    if (['COINCIDENT','COLLINEAR','CONCENTRIC','FIX','PARALLEL','PERPENDICULAR','HORIZONTAL','VERTICAL','TANGENT','SMOOTH','SYMMETRIC','EQUAL','AUTO-CONSTRAIN','SHOW HIDE','LINEAR CONSTRAINT','ALIGNED CONSTRAINT','HORIZONTAL CONSTRAINT','VERTICAL CONSTRAINT','ANGULAR CONSTRAINT','RADIAL CONSTRAINT','DIAMETER CONSTRAINT','CONVERT CONSTRAINT','DELETE CONSTRAINTS'].includes(name)) return 'CONSTRAINT';
    if (['PARAMETERS MANAGER','FORMULAS','BLOCK TABLE'].includes(name)) return 'PARAMETER';
    if (['TOOL PALETTES','CONTENT BROWSER'].includes(name)) return 'DOCUMENT';
    if (name === 'CREATE BLOCK' || name === 'BLOCK DEFINITION') return 'BLOCK';
    if (name === 'DEFINE ATTRIBUTES' || name === 'MANAGE ATTRIBUTES') return 'ATTDEF';
    if (name === 'EDIT ATTRIBUTES' || name === 'SYNCHRONIZE ATTRIBUTES') return 'ATTEDIT';
    if (name === 'ATTACH: XREF') return 'XREF';
    if (name.includes('INSERT')) return 'INSERT';
    return null;
  }
  if (action === 'open-output') {
    if (['PLOT','DRAWING OUTPUTS','PREVIEW','PAGE SETUP MANAGER'].includes(name)) return 'PLOT';
    if (['EXPORT','PUBLISH','ETRANSMIT','ARCHIVE','SHARE'].includes(name)) return 'EXPORT';
    if (['COMPARE DRAWINGS'].includes(name)) return 'COMPARE';
    if (['COMMENTS','VERSION HISTORY'].includes(name)) return 'DOCUMENT';
    if (['LAYER ISOLATE EXPRESS','LAYER WALK EXPRESS','LAYER MATCH EXPRESS'].includes(name)) return 'LAYER';
    if (['EXTENDED CLIP'].includes(name)) return 'XREF';
    if (['EXPRESS COMMAND SEARCH'].includes(name)) return 'DOCUMENT';
    const output: Record<string,string> = {
      'BREAK LINE':'BREAK','SUPER HATCH':'HATCH','MULTIPLE COPY':'COPY',
      'ROTATE BY OBJECT':'ROTATE','MOVE COPY ROTATE':'MOVE',
      'LAYER WALK EXPRESS':'LAYER','LAYER MATCH EXPRESS':'MATCHPROP',
    };
    return output[name] ?? null;
  }
  if (action === 'draw-revision-cloud') return null;
  // Exact command-catalog resolution is the final route for ribbon variants.
  // Action/category guards prevent cross-panel misrouting. No fuzzy search is used.
  const exact = resolveAquaCadCommand(name);
  if (exact) {
    const allowed: Record<string, readonly string[]> = {
      'draw-line':['draw'], 'draw-polyline':['draw'], 'draw-polygon':['draw'],
      'draw-spline':['draw'], 'draw-rectangle':['draw'], 'draw-circle':['draw'],
      'draw-ellipse':['draw'], 'draw-arc':['draw'], 'draw-revision-cloud':['draw'],
      'dimension':['annotate','query'], 'text':['annotate'], 'leader':['annotate'],
      'open-annotate':['annotate'], 'open-modify':['modify','select','draw'],
      'open-manage':['layer','document','view','query'],
      'open-insert':['block','document'], 'open-output':['modify','annotate','document','query'],
      'select':['select'], 'erase':['modify'], 'undo':['document'],
      'redo':['document'], 'pan':['view'], 'zoom-extents':['view'],
      'toggle-osnap':['view'], 'toggle-grid':['view'], 'toggle-ortho':['view'],
      'toggle-polar':['view'],
    };
    if (allowed[action]?.includes(exact.category)) return exact.id.toUpperCase();
  }
  return direct[action] ?? null;
}
