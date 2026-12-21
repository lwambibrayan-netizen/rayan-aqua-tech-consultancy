/**
 * Single routing table from the V3 command surface into the OCCT command
 * interpreter. A null result is deliberate: callers must report an unsupported
 * command rather than falling back to the legacy shell/React drawing handlers.
 */
import { resolveAquaCadCommand } from './occt-cad-command-system';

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
  if (action === 'draw-line' && ['RAY','CONSTRUCTION LINE'].includes(name)) return null;
  if (action === 'draw-polyline' && name === 'MULTILINE') return 'MLINE';
  if (action === 'draw-rectangle' && name === 'SLOT') return 'SLOT';
  if (action === 'draw-rectangle' && name === 'RECTANGULAR VIEWPORT') return null;
  if (action === 'draw-circle' && name.includes('TAN TAN RADIUS')) return 'CIRCLE-TTR';
  if (action === 'draw-circle' && name.includes('TAN TAN TAN')) return 'CIRCLE-TTT';
  if (action === 'draw-circle' && /TAN|TANGENT/.test(name)) return null;
  if (action === 'draw-arc') {
    if (name.includes('START CENTER END')) return 'ARC-SCE';
    if (name.includes('START CENTER ANGLE')) return 'ARC-SCA';
    if (name.includes('START CENTER LENGTH')) return 'ARC-SCL';
    if (name.includes('CENTER START END')) return 'ARC-CSE';
    if (name.includes('CENTER START ANGLE')) return 'ARC-CSA';
    if (name.includes('CENTER START LENGTH')) return 'ARC-CSL';
    if (name.includes('START END ANGLE')) return 'ARC-SEA';
    if (name.includes('START END RADIUS')) return 'ARC-SER';
    if (name.includes('START END DIRECTION')) return 'ARC-SED';
    if (name === 'ARC' || name.includes('3-POINT')) return 'ARC';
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
    if (name === 'TEXT' || name === 'SINGLE-LINE TEXT') return 'TEXT';
    return null;
  }
  if (action === 'leader') {
    if (name === 'LEADER' || name === 'MULTILEADER' || name === 'ADD LEADER') return 'LEADER';
    return null;
  }
  if (action === 'toggle-polar') {
    if (name === 'POLAR TRACKING') return 'POLAR';
    if (name === 'POLAR ARRAY') return 'POLARARRAY';
    return null;
  }
  if (action === 'zoom-extents') {
    if (name === 'ZOOM' || name === 'ZOOM: EXTENTS' || name === 'ZOOM EXTENTS' || name === 'ZOOM: ALL' || name === 'ZOOM ALL') return 'ZE';
    return null;
  }
  if (action === 'dimension') {
    if (name.includes('ALIGNED')) return 'DAL';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    if (name === 'DIMENSION' || name === 'LINEAR DIMENSION') return 'DLI';
    if (name === 'DIMENSION STYLE' || name === 'DIMSTYLE') return 'DIMSTYLE';
    if (name === 'MEASURE: DISTANCE' || name === 'DISTANCE') return 'MEASURE';
    if (name === 'MEASURE: AREA' || name === 'AREA') return 'AREA';
    if (name === 'MEASURE: LENGTH' || name === 'LENGTH') return 'MEASUREPATH';
    return null;
  }
  if (action === 'open-annotate') {
    if (name === 'SINGLE-LINE TEXT') return 'TEXT';
    if (name.includes('TEXT') && !name.includes('STYLE')) return 'MTEXT';
    if (name.includes('LEADER') && !name.includes('STYLE')) return 'LEADER';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    if (name.includes('ALIGNED')) return 'DAL';
    if (name === 'DIMENSION' || name === 'LINEAR DIMENSION') return 'DLI';
    if (name === 'DIMENSION STYLE') return 'DIMSTYLE';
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
      ALIGN:'ALIGN','POINT':'POINT',
    };
    if (name === 'MODIFY TOOLS') return null;
    return modify[name] ?? null;
  }
  if (action === 'open-manage') {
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
    if (name === 'CREATE BLOCK' || name === 'BLOCK DEFINITION') return 'BLOCK';
    if (name === 'DEFINE ATTRIBUTES' || name === 'MANAGE ATTRIBUTES') return 'ATTDEF';
    if (name === 'EDIT ATTRIBUTES' || name === 'SYNCHRONIZE ATTRIBUTES') return 'ATTEDIT';
    if (name === 'ATTACH: XREF') return 'XREF';
    if (name.includes('INSERT')) return 'INSERT';
    return null;
  }
  if (action === 'open-output') {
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
