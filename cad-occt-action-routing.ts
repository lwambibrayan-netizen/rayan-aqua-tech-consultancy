export function resolveOcctCadCommand(action: string, label = ''): string | null {
  const name = label.trim().toUpperCase().replace(/\s+/g, ' ');
  const direct: Record<string,string> = {
    'draw-line':'LINE','draw-polyline':'PLINE','draw-polygon':'POLYGON',
    'draw-spline':'SPLINE','draw-rectangle':'RECTANG','draw-circle':'CIRCLE',
    'draw-ellipse':'ELLIPSE','draw-arc':'ARC','select':'SELECT','erase':'ERASE',
    'undo':'U','redo':'REDO','pan':'PAN','zoom-extents':'ZE',
    'toggle-osnap':'OSNAP','toggle-grid':'GRID','toggle-ortho':'ORTHO',
    'toggle-polar':'POLAR','text':'TEXT','leader':'LEADER',
  };
  if (action === 'dimension') {
    if (name.includes('ALIGNED')) return 'DAL';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    return 'DLI';
  }
  if (action === 'open-annotate') {
    if (name.includes('TEXT')) return 'MTEXT';
    if (name.includes('LEADER')) return 'LEADER';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    if (name.includes('ALIGNED')) return 'DAL';
    return name === 'ANNOTATION TOOLS' ? null : 'DLI';
  }
  if (action === 'open-modify') {
    const modify: Record<string,string> = {
      MOVE:'MOVE',COPY:'COPY',ROTATE:'ROTATE',MIRROR:'MIRROR',SCALE:'SCALE',
      STRETCH:'STRETCH',TRIM:'TRIM',EXTEND:'EXTEND',FILLET:'FILLET',
      CHAMFER:'CHAMFER',OFFSET:'OFFSET','RECTANGULAR ARRAY':'ARRAY',
      ARRAY:'ARRAY','POLAR ARRAY':'POLARARRAY','PATH ARRAY':'PATHARRAY',
      BREAK:'BREAK',EXPLODE:'EXPLODE',JOIN:'JOIN',LENGTHEN:'LENGTHEN',
      DIVIDE:'DIVIDE','MEASURE: LENGTH':'MEASUREPATH',
      'MEASURE: DISTANCE':'MEASURE','MEASURE: AREA':'AREA',
      HATCH:'HATCH','REMOVE HATCH':'UNHATCH','MATCH PROPERTIES':'MATCHPROP',
      REVERSE:'REVERSE','FENCE SELECT':'FENCE','LASSO SELECT':'LASSO',
    };
    if (name === 'MODIFY TOOLS') return null;
    return modify[name] ?? null;
  }
  if (action === 'open-manage') return name === 'LAYER MANAGER' ? 'LAYER' : null;
  if (action === 'open-insert') return 'INSERT';
  if (action === 'draw-revision-cloud') return null;
  return direct[action] ?? null;
}
