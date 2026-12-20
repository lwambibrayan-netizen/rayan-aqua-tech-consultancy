/**
 * Single routing table from the V3 command surface into the OCCT command
 * interpreter. A null result is deliberate: callers must report an unsupported
 * command rather than falling back to the legacy shell/React drawing handlers.
 */
export function resolveOcctCadCommand(action: string, label = ''): string | null {
  const name = label.trim().toUpperCase().replace(/\\s+/g, ' ');
  const direct: Record<string,string> = {
    'draw-line':'LINE','draw-polyline':'PLINE','draw-polygon':'POL',
    'draw-spline':'SPL','draw-rectangle':'RECTANG','draw-circle':'CIRCLE',
    'draw-ellipse':'EL','draw-arc':'ARC','select':'SELECT','erase':'ERASE',
    'undo':'U','redo':'REDO','pan':'PAN','zoom-extents':'ZE',
    'toggle-osnap':'OSNAP','toggle-grid':'GRID','toggle-ortho':'ORTHO',
    'toggle-polar':'POLAR','text':'TEXT','leader':'LEADER',
  };
  if (action === 'dimension') {
    if (name.includes('ALIGNED')) return 'DAL';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    if (name === 'DIMENSION STYLE' || name === 'DIMSTYLE') return 'DIMSTYLE';
    if (name === 'MEASURE: DISTANCE' || name === 'DISTANCE') return 'MEASURE';
    if (name === 'MEASURE: AREA' || name === 'AREA') return 'AREA';
    if (name === 'MEASURE: LENGTH' || name === 'LENGTH') return 'MEASUREPATH';
    if (name === 'MEASURE: POINT' || name === 'ID POINT') return 'ID';
    if (name === 'MEASURE: VOLUME') return null; // handled by the OCCT B-rep workbench
    return 'DLI';
  }
  if (action === 'open-annotate') {
    if (name.includes('TEXT')) return 'MTEXT';
    if (name.includes('LEADER')) return 'LEADER';
    if (name.includes('ANGULAR')) return 'DAN';
    if (name.includes('RADIUS')) return 'DRA';
    if (name.includes('DIAMETER')) return 'DDI';
    if (name.includes('ALIGNED')) return 'DAL';
    if (name === 'DIMENSION STYLE' || name === 'TABLE STYLE' || name === 'TABLE') return null;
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
      ALIGN:'ALIGN','POINT':'POINT','CLOSE POLYLINE':'PEDIT',
    };
    if (name === 'MODIFY TOOLS') return null;
    return modify[name] ?? null;
  }
  if (action === 'open-manage') {
    if (name === 'LAYER MANAGER' || name.startsWith('LAYER')) return 'LAYER';
    return null;
  }
  if (action === 'open-insert') {
    if (name === 'CREATE BLOCK' || name === 'BLOCK DEFINITION') return 'BLOCK';
    if (name === 'WRITE BLOCK') return null; // no WBLOCK executor exists in the OCCT command catalogue yet
    if (name.includes('INSERT')) return 'INSERT';
    return null;
  }
  if (action === 'draw-revision-cloud') return null;
  return direct[action] ?? null;
}
