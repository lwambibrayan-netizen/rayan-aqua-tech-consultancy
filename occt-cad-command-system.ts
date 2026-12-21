/**
 * AquaCAD command interpreter for the OCCT drafting workspace.
 *
 * AutoCAD is the behavioural reference for aliases, staged prompts, keyword
 * options, typed values and command lifecycle. Geometry remains owned by the
 * OCCT document and operation layer.
 */
export type CadCommandValue = string | number | boolean | Readonly<{ x: number; y: number; relative?: boolean }> | readonly string[] | readonly CadCommandValue[];
export type CadPromptKind = 'point' | 'distance' | 'angle' | 'integer' | 'selection' | 'text' | 'keyword';
export type CadPromptStep = Readonly<{
  key: string;
  prompt: string;
  kind: CadPromptKind;
  optional?: boolean;
  keywords?: readonly string[];
  repeat?: boolean;
}>;
export type CadCommandDefinition = Readonly<{
  id: string;
  label: string;
  category: 'draw' | 'modify' | 'annotate' | 'select' | 'view' | 'document' | 'layer' | 'block' | 'query';
  aliases: readonly string[];
  description: string;
  steps: readonly CadPromptStep[];
  workflow: 'create' | 'modify' | 'annotate' | 'manage' | 'query';
}>;

const p = (key: string, prompt: string, kind: CadPromptKind, extra: Partial<CadPromptStep> = {}): CadPromptStep =>
  ({ key, prompt, kind, ...extra });

export const AQUACAD_COMMANDS: readonly CadCommandDefinition[] = Object.freeze([
  { id:'line', label:'Line', category:'draw', aliases:['L'], description:'Create connected line segments.', workflow:'create', steps:[p('start','Specify first point','point'),p('next','Specify next point or [Undo]','point',{repeat:true,keywords:['UNDO','U']})] },
  { id:'polyline', label:'Polyline', category:'draw', aliases:['PL','PLINE'], description:'Create a connected polyline with optional closing.', workflow:'create', steps:[p('start','Specify start point','point'),p('vertex','Specify next vertex or [Arc/Close/Undo]','point',{repeat:true,keywords:['ARC','CLOSE','UNDO']})] },
  { id:'multiline', label:'Multiline', category:'draw', aliases:['ML','MLINE'], description:'Create multiple parallel OCCT line entities with controlled spacing.', workflow:'create', steps:[p('start','Specify multiline start point','point'),p('end','Specify multiline end point','point'),p('spacing','Specify line spacing','distance'),p('count','Enter number of parallel lines','integer')] },
  { id:'slot', label:'Slot', category:'draw', aliases:['SLOT'], description:'Create a closed capsule slot with analytic semicircular ends.', workflow:'create', steps:[p('start','Specify first slot centre','point'),p('end','Specify second slot centre','point'),p('width','Specify slot width','distance')] },
  { id:'donut', label:'Donut', category:'draw', aliases:['DO'], description:'Create a concentric annular OCCT boundary from inner and outer diameters.', workflow:'create', steps:[p('center','Specify donut centre','point'),p('inner','Specify inner diameter','distance'),p('outer','Specify outer diameter','distance')] },
  { id:'circle', label:'Circle', category:'draw', aliases:['C'], description:'Create a circle by centre-radius, centre-diameter, 2-point or 3-point method.', workflow:'create', steps:[p('center','Specify centre point or [2P/3P]','point',{keywords:['2P','3P']}),p('radius','Specify radius or [Diameter]','distance',{keywords:['DIAMETER','D']})] },
  { id:'circle-ttr', label:'Circle: Tan Tan Radius', category:'draw', aliases:['CIRCLE-TTR','TTR'], description:'Create a circle tangent to two selected construction lines with a specified radius and side point.', workflow:'create', steps:[p('line1Start','Specify first point on first tangent line','point'),p('line1End','Specify second point on first tangent line','point'),p('line2Start','Specify first point on second tangent line','point'),p('line2End','Specify second point on second tangent line','point'),p('radius','Specify circle radius','distance'),p('sidePoint','Pick the required tangent side','point')] },
  { id:'circle-ttt', label:'Circle: Tan Tan Tan', category:'draw', aliases:['CIRCLE-TTT','TTT'], description:'Create a circle tangent to three selected construction lines; pick the required solution region.', workflow:'create', steps:[p('line1Start','Specify first point on first tangent line','point'),p('line1End','Specify second point on first tangent line','point'),p('line2Start','Specify first point on second tangent line','point'),p('line2End','Specify second point on second tangent line','point'),p('line3Start','Specify first point on third tangent line','point'),p('line3End','Specify second point on third tangent line','point'),p('sidePoint','Pick the required tangent solution region','point')] },
  { id:'rectangle', label:'Rectangle', category:'draw', aliases:['REC','RECT','RECTANG'], description:'Create a rectangle by first corner, length and width.', workflow:'create', steps:[p('corner','Specify first corner','point'),p('length','Specify rectangle length','distance'),p('width','Specify rectangle width','distance')] },
  { id:'arc', label:'Arc', category:'draw', aliases:['A'], description:'Create a three-point circular arc.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('through','Specify point on arc','point'),p('end','Specify arc end point','point')] },
  { id:'arc-sce', label:'Arc: Start Center End', category:'draw', aliases:['ARC-SCE'], description:'Create an analytic arc from start, centre and end points.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('center','Specify arc centre','point'),p('end','Specify arc end point','point')] },
  { id:'arc-sca', label:'Arc: Start Center Angle', category:'draw', aliases:['ARC-SCA'], description:'Create an analytic arc from start, centre and included angle.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('center','Specify arc centre','point'),p('angleDeg','Specify included angle in degrees','angle')] },
  { id:'arc-scl', label:'Arc: Start Center Length', category:'draw', aliases:['ARC-SCL'], description:'Create an analytic arc from start, centre and arc length.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('center','Specify arc centre','point'),p('length','Specify arc length','distance')] },
  { id:'arc-cse', label:'Arc: Center Start End', category:'draw', aliases:['ARC-CSE'], description:'Create an analytic arc from centre, start and end points.', workflow:'create', steps:[p('center','Specify arc centre','point'),p('start','Specify arc start point','point'),p('end','Specify arc end point','point')] },
  { id:'arc-csa', label:'Arc: Center Start Angle', category:'draw', aliases:['ARC-CSA'], description:'Create an analytic arc from centre, start and included angle.', workflow:'create', steps:[p('center','Specify arc centre','point'),p('start','Specify arc start point','point'),p('angleDeg','Specify included angle in degrees','angle')] },
  { id:'arc-csl', label:'Arc: Center Start Length', category:'draw', aliases:['ARC-CSL'], description:'Create an analytic arc from centre, start and arc length.', workflow:'create', steps:[p('center','Specify arc centre','point'),p('start','Specify arc start point','point'),p('length','Specify arc length','distance')] },
  { id:'arc-sea', label:'Arc: Start End Angle', category:'draw', aliases:['ARC-SEA'], description:'Create an analytic arc from start, end and included angle.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('end','Specify arc end point','point'),p('angleDeg','Specify included angle in degrees','angle')] },
  { id:'arc-ser', label:'Arc: Start End Radius', category:'draw', aliases:['ARC-SER'], description:'Create an analytic arc from start, end and radius; select the required centre side.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('end','Specify arc end point','point'),p('radius','Specify arc radius','distance'),p('sidePoint','Pick the required arc centre side','point')] },
  { id:'arc-sed', label:'Arc: Start End Direction', category:'draw', aliases:['ARC-SED'], description:'Create an analytic arc from start, end and tangent direction at the start.', workflow:'create', steps:[p('start','Specify arc start point','point'),p('end','Specify arc end point','point'),p('directionPoint','Specify tangent direction point','point')] },
  { id:'point', label:'Point', category:'draw', aliases:['PO'], description:'Place a point marker.', workflow:'create', steps:[p('location','Specify point location','point')] },
  { id:'revisioncloud', label:'Revision Cloud', category:'draw', aliases:['REVCLOUD','CLOUD'], description:'Create an editable scalloped cloud boundary around a rectangular area.', workflow:'create', steps:[p('first','Specify first corner','point'),p('opposite','Specify opposite corner','point')] },
  { id:'ellipse', label:'Ellipse', category:'draw', aliases:['EL'], description:'Create an ellipse from axis endpoints and radius.', workflow:'create', steps:[p('axisStart','Specify axis start point','point'),p('axisEnd','Specify axis end point','point'),p('otherAxis','Specify other axis distance','distance')] },
  { id:'ellipse-center', label:'Ellipse: Center', category:'draw', aliases:['ELLIPSE-CENTER'], description:'Create an ellipse from centre, major radius, minor radius and rotation.', workflow:'create', steps:[p('center','Specify ellipse centre','point'),p('majorRadius','Specify major radius','distance'),p('minorRadius','Specify minor radius','distance'),p('rotationDeg','Specify major-axis rotation angle','angle')] },
  { id:'ellipse-arc', label:'Ellipse: Elliptical Arc', category:'draw', aliases:['ELLIPSE-ARC'], description:'Create an elliptical arc from major axis, minor radius and start/end angles.', workflow:'create', steps:[p('axisStart','Specify first major-axis endpoint','point'),p('axisEnd','Specify second major-axis endpoint','point'),p('otherAxis','Specify minor radius','distance'),p('startAngleDeg','Specify start parameter angle in degrees','angle'),p('endAngleDeg','Specify end parameter angle in degrees','angle')] },
  { id:'polygon', label:'Polygon', category:'draw', aliases:['POL'], description:'Create a regular polygon.', workflow:'create', steps:[p('sides','Enter number of sides','integer'),p('center','Specify polygon centre','point'),p('radius','Specify polygon radius','distance'),p('mode','Inscribed or circumscribed [Inscribed/Circumscribed]','keyword',{keywords:['INSCRIBED','CIRCUMSCRIBED']})] },
  { id:'spline', label:'Spline', category:'draw', aliases:['SPL'], description:'Create a smooth spline through fit points.', workflow:'create', steps:[p('start','Specify first fit point','point'),p('fit','Specify next fit point or [Close/Finish]','point',{repeat:true,keywords:['CLOSE','FINISH']})] },
  { id:'spline-cv', label:'Spline: Control Vertices', category:'draw', aliases:['SPL-CV'], description:'Create a cubic B-spline controlled by fit-independent control vertices.', workflow:'create', steps:[p('start','Specify first control vertex','point'),p('controlPoints','Specify next control vertex or [Close/Finish]','point',{repeat:true,keywords:['CLOSE','FINISH']})] },
  { id:'boundary', label:'Boundary', category:'modify', aliases:['BO'], description:'Create a native editable boundary from selected closed drawing entities.', workflow:'manage', steps:[] },
  { id:'region', label:'Region', category:'modify', aliases:['REG'], description:'Create a persistent filled planar region from selected closed boundaries.', workflow:'manage', steps:[] },
  { id:'wipeout', label:'Wipeout', category:'modify', aliases:[], description:'Create a background-masking closed boundary over selected geometry.', workflow:'manage', steps:[] },
  { id:'pedit', label:'Polyline Edit', category:'modify', aliases:['PE'], description:'Close, open, reverse, add or remove vertices on a selected polyline.', workflow:'manage', steps:[] },
  { id:'blend', label:'Blend', category:'modify', aliases:['BLEND'], description:'Blend a selected polyline vertex with a tangent radius.', workflow:'modify', steps:[] },
  { id:'overkill', label:'Overkill', category:'modify', aliases:['OVERKILL'], description:'Remove duplicate drawing entities using exact geometry and layer identity.', workflow:'modify', steps:[] },
  { id:'draworder', label:'Draw Order', category:'modify', aliases:['DRAWORDER'], description:'Move selected entities to the front or back of the OCCT drawing stack.', workflow:'modify', steps:[] },
  { id:'group', label:'Group', category:'modify', aliases:['G'], description:'Group selected drawing entities as one selectable set.', workflow:'modify', steps:[] },
  { id:'ungroup', label:'Ungroup', category:'modify', aliases:[], description:'Remove group membership from selected drawing entities.', workflow:'modify', steps:[] },
  { id:'groupedit', label:'Group Edit', category:'modify', aliases:[], description:'Select and edit the members of an existing group.', workflow:'modify', steps:[] },
  { id:'groupmanager', label:'Group Manager', category:'modify', aliases:[], description:'List persistent drawing groups and their members.', workflow:'query', steps:[] },
  { id:'selectsimilar', label:'Select Similar', category:'modify', aliases:['SELECTSIMILAR'], description:'Select entities matching the selected entity type and layer.', workflow:'query', steps:[] },
  { id:'qselect', label:'Quick Select', category:'modify', aliases:['QSELECT'], description:'Select drawing entities by exact type and layer filters.', workflow:'query', steps:[] },
  { id:'copyclip', label:'Copy Clip', category:'modify', aliases:['COPYCLIP'], description:'Copy selected OCCT drawing entities to the CAD clipboard.', workflow:'modify', steps:[] },
  { id:'cut', label:'Cut', category:'modify', aliases:['CUTCLIP'], description:'Cut selected OCCT drawing entities to the CAD clipboard.', workflow:'modify', steps:[] },
  { id:'paste', label:'Paste', category:'modify', aliases:['PASTECLIP'], description:'Paste CAD clipboard entities at a relative insertion offset.', workflow:'modify', steps:[] },
  { id:'pasteblock', label:'Paste as Block', category:'modify', aliases:[], description:'Paste clipboard entities as a grouped block-like instance.', workflow:'modify', steps:[] },
  { id:'pasteoriginal', label:'Paste to Original Coordinates', category:'modify', aliases:[], description:'Paste clipboard entities at their original coordinates.', workflow:'modify', steps:[] },
  { id:'hatchedit', label:'Edit Hatch', category:'modify', aliases:['HATCHEDIT'], description:'Edit the pattern, scale and angle of selected associative hatch boundaries.', workflow:'modify', steps:[] },
  { id:'xline', label:'Construction Line', category:'modify', aliases:['XLINE','XL'], description:'Create an infinite construction line through two points.', workflow:'create', steps:[] },
  { id:'ray', label:'Ray', category:'draw', aliases:['RAY'], description:'Create a one-direction construction ray from a start point through a second point.', workflow:'create', steps:[p('start','Specify ray start point','point'),p('through','Specify point through which ray passes','point')] },

  { id:'move', label:'Move', category:'modify', aliases:['M'], description:'Move selected entities by a displacement.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('base','Specify base point','point'),p('target','Specify destination point','point')] },
  { id:'copy', label:'Copy', category:'modify', aliases:['CO','CP'], description:'Copy selected entities.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('base','Specify base point','point'),p('target','Specify second point or [Multiple]','point',{keywords:['MULTIPLE','M']})] },
  { id:'rotate', label:'Rotate', category:'modify', aliases:['RO'], description:'Rotate selected entities about a base point.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('base','Specify base point','point'),p('angle','Specify rotation angle','angle')] },
  { id:'mirror', label:'Mirror', category:'modify', aliases:['MI'], description:'Mirror selected entities about an axis.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('axisStart','Specify first point of mirror line','point'),p('axisEnd','Specify second point of mirror line','point'),p('erase','Erase source objects? [Yes/No]','keyword',{keywords:['YES','NO']})] },
  { id:'scale', label:'Scale', category:'modify', aliases:['SC'], description:'Scale selected entities from a base point.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('base','Specify base point','point'),p('factor','Specify scale factor','distance')] },
  { id:'stretch', label:'Stretch', category:'modify', aliases:['S'], description:'Stretch entities selected by crossing window.', workflow:'modify', steps:[p('selection','Select objects using crossing window','selection'),p('base','Specify base point','point'),p('target','Specify displacement or second point','point')] },
  { id:'offset', label:'Offset', category:'modify', aliases:['O'], description:'Offset a curve by a specified distance.', workflow:'modify', steps:[p('distance','Specify offset distance','distance'),p('entity','Select object to offset','selection'),p('side','Specify side point','point')] },
  { id:'trim', label:'Trim', category:'modify', aliases:['TR'], description:'Trim entities against cutting edges.', workflow:'modify', steps:[p('cutters','Select cutting edges','selection'),p('targets','Select objects to trim','selection'),p('pick','Specify the portion to remove','point')] },
  { id:'extend', label:'Extend', category:'modify', aliases:['EX'], description:'Extend entities to boundary edges.', workflow:'modify', steps:[p('boundaries','Select boundary edges','selection'),p('targets','Select objects to extend','selection')] },
  { id:'fillet', label:'Fillet', category:'modify', aliases:['F'], description:'Fillet an internal corner of a straight polyline.', workflow:'modify', steps:[p('selection','Select one polyline','selection'),p('cornerIndex','Enter internal corner index','integer'),p('radius','Specify fillet radius','distance')] },
  { id:'chamfer', label:'Chamfer', category:'modify', aliases:['CHA'], description:'Chamfer an internal corner of a straight polyline.', workflow:'modify', steps:[p('selection','Select one polyline','selection'),p('cornerIndex','Enter internal corner index','integer'),p('distance','Specify chamfer distance','distance')] },
  { id:'array', label:'Array', category:'modify', aliases:['AR'], description:'Create a rectangular array of selected entities.', workflow:'modify', steps:[p('selection','Select objects','selection'),p('rows','Enter number of rows','integer'),p('columns','Enter number of columns','integer'),p('rowSpacing','Specify row spacing','distance'),p('columnSpacing','Specify column spacing','distance')] },
  { id:'polararray', label:'Polar Array', category:'modify', aliases:['ARRAYPOLAR','ARRAYPOL'], description:'Create radial copies around a centre point.', workflow:'modify', steps:[p('selection','Select source objects','selection'),p('center','Specify array centre','point'),p('count','Enter item count','integer'),p('angle','Enter total fill angle','angle')] },
  { id:'patharray', label:'Path Array', category:'modify', aliases:['ARRAYPATH','ARRAYP'], description:'Distribute copies along a selected line or polyline path.', workflow:'modify', steps:[p('selection','Select source objects','selection'),p('path','Select path entity','selection'),p('count','Enter item count','integer'),p('align','Align copies to path? [Yes/No]','keyword',{keywords:['YES','NO']})] },


  { id:'divide', label:'Divide', category:'modify', aliases:['DIV'], description:'Place equal-interval editable point markers along a line or polyline.', workflow:'modify', steps:[p('selection','Select one line or polyline','selection'),p('segments','Enter number of equal segments','integer')] },
  { id:'measurepath', label:'Measure Path', category:'modify', aliases:['MEASUREPATH','MEASUREDIST'], description:'Place editable point markers at a fixed distance along a path.', workflow:'modify', steps:[p('selection','Select one line or polyline','selection'),p('distance','Enter marker interval','distance')] },
  { id:'lengthen', label:'Lengthen', category:'modify', aliases:['LEN'], description:'Extend the terminal end of a selected straight line by a distance.', workflow:'modify', steps:[p('selection','Select one straight line','selection'),p('distance','Enter positive length increment','distance')] },
  { id:'break', label:'Break', category:'modify', aliases:['BR'], description:'Remove a segment between two picked points on a straight line.', workflow:'modify', steps:[p('selection','Select one straight line','selection'),p('first','Specify first break point','point'),p('second','Specify second break point','point')] },
  { id:'align', label:'Align', category:'modify', aliases:['AL'], description:'Align selected geometry using source and target point pairs.', workflow:'modify', steps:[p('selection','Select objects to align','selection'),p('sourceA','Specify first source point','point'),p('sourceB','Specify second source point','point'),p('targetA','Specify first destination point','point'),p('targetB','Specify second destination point','point'),p('scale','Scale objects to fit? [Yes/No]','keyword',{keywords:['YES','NO']})] },

  { id:'reverse', label:'Reverse', category:'modify', aliases:['REVERSE','REV'], description:'Reverse the direction of selected line and polyline geometry.', workflow:'modify', steps:[p('selection','Select lines or polylines to reverse','selection')] },
  { id:'matchprop', label:'Match Properties', category:'modify', aliases:['MA','MATCHPROP'], description:'Copy layer and entity presentation properties from a source entity to targets.', workflow:'modify', steps:[p('source','Select source object','selection'),p('targets','Select destination objects','selection')] },
  { id:'erase', label:'Erase', category:'modify', aliases:['E','DEL','DELETE'], description:'Delete selected drawing entities.', workflow:'modify', steps:[p('selection','Select objects to erase','selection')] },
  { id:'hatch', label:'Hatch', category:'modify', aliases:['H'], description:'Apply a parametric hatch pattern to a closed boundary.', workflow:'modify', steps:[p('selection','Select closed boundaries','selection'),p('pattern','Hatch pattern [ANSI31/ANSI32/ANSI33/SOLID]','keyword',{keywords:['ANSI31','ANSI32','ANSI33','SOLID']}),p('scale','Specify hatch scale','distance'),p('angle','Specify hatch angle','angle')] },
  { id:'unhatch', label:'Remove Hatch', category:'modify', aliases:['UNHATCH'], description:'Remove hatch fill from selected boundaries.', workflow:'modify', steps:[p('selection','Select hatched boundaries','selection')] },
  { id:'join', label:'Join', category:'modify', aliases:['J'], description:'Join connected curves into a polyline.', workflow:'modify', steps:[p('selection','Select curves to join','selection')] },
  { id:'explode', label:'Explode', category:'modify', aliases:['X'], description:'Explode compound entities into components.', workflow:'modify', steps:[p('selection','Select objects to explode','selection')] },
  { id:'select', label:'Select', category:'select', aliases:['SSEL'], description:'Select drawing entities.', workflow:'manage', steps:[p('selection','Select objects','selection')] },
  { id:'deselect', label:'Deselect', category:'select', aliases:['NONE'], description:'Clear the current selection.', workflow:'manage', steps:[] },
  { id:'fence', label:'Fence Select', category:'select', aliases:['FENCE'], description:'Select entities crossed by a multi-point fence path.', workflow:'manage', steps:[p('points','Specify fence point or press Enter to finish','point',{repeat:true})] },
  { id:'lasso', label:'Lasso Select', category:'select', aliases:['LASSO'], description:'Select entities inside or crossing a freeform lasso polygon.', workflow:'manage', steps:[p('points','Specify lasso point or press Enter to finish','point',{repeat:true})] },
  { id:'units', label:'Drawing Units', category:'document', aliases:['UNITS'], description:'Set model-space input/display units and coordinate precision.', workflow:'manage', steps:[] },
  { id:'dimstyle', label:'Dimension Style', category:'annotate', aliases:['DIMSTYLE','DSTYLE'], description:'Configure persistent dimension text height, arrow size, precision and suffix.', workflow:'manage', steps:[] },
  { id:'dimlinear', label:'Linear Dimension', category:'annotate', aliases:['DLI','DIMLIN'], description:'Create a linear dimension.', workflow:'annotate', steps:[p('first','Specify first extension-line origin','point'),p('second','Specify second extension-line origin','point'),p('location','Specify dimension-line location','point')] },
  { id:'dimaligned', label:'Aligned Dimension', category:'annotate', aliases:['DAL'], description:'Create an aligned dimension.', workflow:'annotate', steps:[p('first','Specify first extension-line origin','point'),p('second','Specify second extension-line origin','point'),p('location','Specify dimension-line location','point')] },
  { id:'dimangular', label:'Angular Dimension', category:'annotate', aliases:['DAN'], description:'Dimension an angle between two lines.', workflow:'annotate', steps:[p('first','Select first line','selection'),p('second','Select second line','selection'),p('location','Specify arc dimension location','point')] },
  { id:'dimradius', label:'Radius Dimension', category:'annotate', aliases:['DRA'], description:'Dimension a circle or arc radius.', workflow:'annotate', steps:[p('entity','Select circle or arc','selection'),p('location','Specify dimension-line location','point')] },
  { id:'dimdiameter', label:'Diameter Dimension', category:'annotate', aliases:['DDI'], description:'Dimension a circle or arc diameter.', workflow:'annotate', steps:[p('entity','Select circle or arc','selection'),p('location','Specify dimension-line location','point')] },
  { id:'dimarc', label:'Arc Length Dimension', category:'annotate', aliases:['DIMARC'], description:'Annotate the measured length of a selected arc entity.', workflow:'annotate', steps:[] },
  { id:'dimjogged', label:'Jogged Radius Dimension', category:'annotate', aliases:['DIMJOGGED'], description:'Create a jogged radius callout for selected circular geometry.', workflow:'annotate', steps:[] },
  { id:'dimordinate', label:'Ordinate Dimension', category:'annotate', aliases:['DIMORDINATE'], description:'Annotate the selected entity coordinate relative to the drawing origin.', workflow:'annotate', steps:[] },
  { id:'qdim', label:'Quick Dimension', category:'annotate', aliases:['QDIM'], description:'Create measurement annotations for selected drawing entities.', workflow:'annotate', steps:[] },
  { id:'measureangle', label:'Measure Angle', category:'query', aliases:['MEASUREANGLE'], description:'Measure the included angle between two selected line entities.', workflow:'query', steps:[] },
  { id:'volume', label:'Volume Inquiry', category:'query', aliases:['VOLUME'], description:'Estimate volume from selected closed 2D geometry and an explicit thickness.', workflow:'query', steps:[] },
  { id:'id', label:'ID Point', category:'query', aliases:['ID'], description:'Report selected entity coordinates in drawing units.', workflow:'query', steps:[] },
  { id:'textstyle', label:'Text Style', category:'annotate', aliases:['TEXTSTYLE','STYLE'], description:'Set the active OCCT drawing text style and annotation defaults.', workflow:'annotate', steps:[] },
  { id:'list', label:'List Properties', category:'query', aliases:['LIST','LI'], description:'Inspect selected OCCT entity properties and geometry metadata.', workflow:'query', steps:[] },
  { id:'calculator', label:'Quick Calculator', category:'query', aliases:['CALC'], description:'Evaluate a safe arithmetic expression in the OCCT command environment.', workflow:'query', steps:[] },
  { id:'audit', label:'Drawing Audit', category:'query', aliases:['AUDIT','CHECK'], description:'Validate OCCT drawing geometry, annotations, layers and document references.', workflow:'query', steps:[] },
  { id:'clash', label:'Clash Detection', category:'query', aliases:['CLASH','INTERFERENCE'], description:'Detect interior 2D geometry intersections and mark clash locations.', workflow:'query', steps:[] },
  { id:'imprint', label:'Imprint Intersections', category:'modify', aliases:['IMPRINT'], description:'Split intersecting 2D entities at their shared OCCT drawing intersection points.', workflow:'modify', steps:[] },
  { id:'import', label:'Import Drawing', category:'document', aliases:['IMPORT'], description:'Open the format-specific import flow for the active OCCT drawing workspace.', workflow:'manage', steps:[] },
  { id:'publish', label:'Publish Sheets', category:'document', aliases:['PUBLISH'], description:'Publish the active drawing layout to a PDF sheet output.', workflow:'manage', steps:[] },
  { id:'dimbaseline', label:'Baseline Dimension', category:'annotate', aliases:['DIMBASELINE'], description:'Create an associative baseline dimension from a selected linear dimension.', workflow:'annotate', steps:[] },
  { id:'dimcontinue', label:'Continue Dimension', category:'annotate', aliases:['DIMCONTINUE'], description:'Continue a dimension chain from a selected linear dimension.', workflow:'annotate', steps:[] },
  { id:'dimupdate', label:'Update Dimensions', category:'annotate', aliases:['DIMUPDATE'], description:'Refresh selected dimensions from their stored definition points.', workflow:'annotate', steps:[] },
  { id:'tolerance', label:'Geometric Tolerance', category:'annotate', aliases:['TOLERANCE'], description:'Create a geometric tolerance annotation.', workflow:'annotate', steps:[] },
  { id:'inspect', label:'Inspection Dimension', category:'query', aliases:['INSPECT'], description:'Create an inspection label for a selected dimension.', workflow:'annotate', steps:[] },
  { id:'dimbreak', label:'Dimension Break', category:'annotate', aliases:['DIMBREAK'], description:'Add a break marker to selected dimension geometry.', workflow:'annotate', steps:[] },
  { id:'dimspace', label:'Dimension Space', category:'annotate', aliases:['DIMSPACE'], description:'Space selected parallel dimensions evenly.', workflow:'annotate', steps:[] },
  { id:'dimadjust', label:'Dimension Adjust', category:'annotate', aliases:['DIMADJUST'], description:'Align selected dimension lines to a common offset.', workflow:'annotate', steps:[] },
  { id:'dimreassociate', label:'Reassociate Dimension', category:'annotate', aliases:['DIMREASSOCIATE'], description:'Reattach selected dimensions to nearby drawing geometry.', workflow:'annotate', steps:[] },
  { id:'dimoverride', label:'Dimension Override', category:'annotate', aliases:['DIMOVERRIDE'], description:'Set a text override on a selected dimension annotation.', workflow:'annotate', steps:[] },
  { id:'tablestyle', label:'Table Style', category:'annotate', aliases:['TABLESTYLE'], description:'Set the active drawing table text and border style.', workflow:'annotate', steps:[] },
  { id:'find', label:'Find Text', category:'query', aliases:['FIND'], description:'Find and select matching text annotations in the active drawing.', workflow:'query', steps:[] },
  { id:'markup', label:'Markup Set', category:'annotate', aliases:['MARKUP'], description:'Create a revision markup annotation from selected drawing geometry.', workflow:'annotate', steps:[] },
  { id:'centermark', label:'Center Mark', category:'draw', aliases:['CENTERMARK'], description:'Create a center mark on selected circular geometry.', workflow:'create', steps:[] },
  { id:'centerline', label:'Centerline', category:'draw', aliases:['CENTERLINE'], description:'Create a centerline between selected parallel drawing edges.', workflow:'create', steps:[] },
  { id:'document', label:'Document Manager', category:'document', aliases:['DOC'], description:'Inspect and configure OCCT drawing document controls and saved metadata.', workflow:'manage', steps:[] },
  { id:'parameter', label:'Block Parameter', category:'block', aliases:['PARAMETER'], description:'Manage named block parameter metadata in the active OCCT document.', workflow:'manage', steps:[] },
  { id:'bedit', label:'Block Editor', category:'block', aliases:['BEDIT'], description:'Edit or inspect a selected block definition in the OCCT document.', workflow:'manage', steps:[] },
  { id:'script', label:'CAD Script', category:'document', aliases:['SCRIPT'], description:'Run a semicolon-separated sequence of registered OCCT CAD commands.', workflow:'manage', steps:[] },
  { id:'purge', label:'Purge Document', category:'document', aliases:['PURGE'], description:'Remove unused block, group and layer metadata from the OCCT document.', workflow:'manage', steps:[] },
  { id:'plot', label:'Plot Drawing', category:'document', aliases:['PLOT','PRINT'], description:'Render the active OCCT drawing using the selected paper layout and plot settings.', workflow:'manage', steps:[] },
  { id:'export', label:'Export Drawing', category:'document', aliases:['EXPORT'], description:'Export the active OCCT drawing to supported vector and exchange formats.', workflow:'manage', steps:[] },
  { id:'compare', label:'Compare Drawings', category:'query', aliases:['COMPARE'], description:'Compare the active drawing with its previous saved document snapshot.', workflow:'query', steps:[] },
  { id:'model', label:'Model Space', category:'view', aliases:['MODEL'], description:'Switch the active drawing to model space.', workflow:'manage', steps:[] },
  { id:'pagesetup', label:'Page Setup', category:'document', aliases:['PAGESETUP'], description:'Configure the active paper layout page size, orientation and scale.', workflow:'manage', steps:[] },
  { id:'viewport', label:'Layout Viewport', category:'view', aliases:['VPORT','VIEWPORT','MVIEW'], description:'Create or manage a paper-space viewport in the active layout.', workflow:'manage', steps:[] },
  { id:'laytrans', label:'Layer Translator', category:'layer', aliases:['LAYTRANS'], description:'Translate selected layer names using an explicit source-to-target mapping.', workflow:'manage', steps:[] },
  { id:'table', label:'Table', category:'annotate', aliases:['TB'], description:'Create an editable OCCT drawing schedule from selected entities or the complete drawing.', workflow:'annotate', steps:[] },
  { id:'justify', label:'Text Justification', category:'annotate', aliases:['JUSTIFY'], description:'Set the default alignment for new text annotations.', workflow:'manage', steps:[] },
  { id:'mleaderstyle', label:'Multileader Style', category:'annotate', aliases:['MLEADERSTYLE'], description:'Set multileader annotation defaults for the active drawing.', workflow:'manage', steps:[] },
  { id:'text', label:'Text', category:'annotate', aliases:['DT','MTEXT'], description:'Create editable text annotation.', workflow:'annotate', steps:[p('location','Specify text insertion point','point'),p('height','Specify text height','distance'),p('content','Enter annotation text','text')] },
  { id:'leader', label:'Leader', category:'annotate', aliases:['LE'], description:'Create a leader with annotation text.', workflow:'annotate', steps:[p('arrow','Specify leader arrow point','point'),p('landing','Specify leader landing point','point'),p('content','Enter leader text','text')] },
  { id:'layer', label:'Layer Manager', category:'layer', aliases:['LA','LAYER'], description:'Create or manage drawing layers.', workflow:'manage', steps:[p('action','Layer action [New/Set/On/Off/Lock/Unlock/Color/Delete]','keyword',{keywords:['NEW','SET','ON','OFF','LOCK','UNLOCK','COLOR','LINETYPE','LINEWEIGHT','TRANSPARENCY','FREEZE','THAW','PLOT','NOPLOT','DELETE','RENAME','MERGE','WALK']}),p('name','Enter layer name','text')] },
  { id:'recovery', label:'Drawing Recovery', category:'document', aliases:['RECOVERYMANAGER'], description:'List, restore and clear automatically saved drawing recovery versions.', workflow:'manage', steps:[] },
  { id:'ucs', label:'User Coordinate System', category:'view', aliases:['UCSMANAGER'], description:'Create, activate, save and delete named 2D user coordinate systems.', workflow:'manage', steps:[] },
  { id:'layerstate', label:'Layer States', category:'layer', aliases:['LAYERSTATES','LAS'], description:'Save, restore, list and delete complete layer visibility, lock, colour and plotting states.', workflow:'manage', steps:[] },
  { id:'constraint', label:'Geometric Constraints', category:'modify', aliases:['PARAMETRIC','GEOMCONSTRAINT'], description:'Add and solve persistent geometric and dimensional constraints.', workflow:'manage', steps:[] },
  { id:'layout', label:'Paper Space Layouts', category:'document', aliases:['LAYOUTS'], description:'Create, activate, edit viewport geometry and delete paper-space layouts.', workflow:'manage', steps:[] },
  { id:'xref', label:'External References', category:'document', aliases:['XREF'], description:'Attach, reload, show, hide, lock, unload or detach external DXF references.', workflow:'manage', steps:[] },
  { id:'attdef', label:'Attribute Definition', category:'block', aliases:['ATTDEF'], description:'Define a named attribute on a reusable block.', workflow:'manage', steps:[] },
  { id:'attedit', label:'Edit Block Attributes', category:'block', aliases:['EATTEDIT'], description:'Edit stored attribute values on a block instance.', workflow:'manage', steps:[] },
  { id:'block', label:'Block', category:'block', aliases:['B'], description:'Create a reusable block definition.', workflow:'manage', steps:[p('name','Enter block name','text'),p('selection','Select block geometry','selection'),p('base','Specify block base point','point')] },
  { id:'insert', label:'Insert', category:'block', aliases:['I'], description:'Insert a block instance.', workflow:'create', steps:[p('name','Enter block name','text'),p('insertion','Specify insertion point','point'),p('scale','Specify insertion scale','distance'),p('rotation','Specify rotation angle','angle')] },
  { id:'undo', label:'Undo', category:'document', aliases:['U'], description:'Undo the previous drawing transaction.', workflow:'manage', steps:[] },
  { id:'redo', label:'Redo', category:'document', aliases:[], description:'Redo the last undone transaction.', workflow:'manage', steps:[] },
  { id:'save', label:'Save Drawing', category:'document', aliases:['QSAVE'], description:'Save the active drawing document.', workflow:'manage', steps:[] },
  { id:'new', label:'New Drawing', category:'document', aliases:[], description:'Create a new drawing document.', workflow:'manage', steps:[] },

  { id:'osnap', label:'Object Snap', category:'view', aliases:['OSNAP','F3'], description:'Toggle precision object snapping.', workflow:'manage', steps:[] },
  { id:'ortho', label:'Ortho Mode', category:'view', aliases:['ORTHO','F8'], description:'Toggle orthographic cursor constraint.', workflow:'manage', steps:[] },
  { id:'polar', label:'Polar Tracking', category:'view', aliases:['POLAR','F10'], description:'Toggle polar tracking.', workflow:'manage', steps:[] },
  { id:'grid', label:'Grid Display', category:'view', aliases:['GRID'], description:'Toggle model-space grid visibility.', workflow:'manage', steps:[] },
  { id:'snap', label:'Grid Snap', category:'view', aliases:['SNAP'], description:'Toggle grid snap precision.', workflow:'manage', steps:[] },
  { id:'dynmode', label:'Dynamic Input', category:'view', aliases:['DYNMODE'], description:'Toggle dynamic coordinate input.', workflow:'manage', steps:[] },
  { id:'zoomextents', label:'Zoom Extents', category:'view', aliases:['ZE','ZEXTENTS','ZOOM'], description:'Fit all drawing entities in model space.', workflow:'manage', steps:[] },
  { id:'pan', label:'Pan', category:'view', aliases:[], description:'Pan the model-space view.', workflow:'manage', steps:[p('start','Specify pan start point','point'),p('end','Specify pan end point','point')] },
  { id:'measure', label:'Measure', category:'query', aliases:['DIST'], description:'Measure distance between two points.', workflow:'query', steps:[p('first','Specify first point','point'),p('second','Specify second point','point')] },
  { id:'area', label:'Area', category:'query', aliases:[], description:'Calculate area of a closed boundary.', workflow:'query', steps:[p('selection','Select closed boundary','selection')] },
  { id:'list', label:'List Properties', category:'query', aliases:['LI'], description:'List selected entity properties.', workflow:'query', steps:[p('selection','Select objects','selection')] },
]);

const aliasIndex = new Map<string, CadCommandDefinition>();
for (const command of AQUACAD_COMMANDS) {
  for (const alias of [command.id, command.label, ...command.aliases]) {
    const key = alias.trim().toUpperCase();
    const previous = aliasIndex.get(key);
    if (previous && previous.id !== command.id) throw new Error('Duplicate AquaCAD command alias: ' + key);
    aliasIndex.set(key, command);
  }
}

export function resolveAquaCadCommand(raw: string): CadCommandDefinition | null {
  const token = raw.trim().split(/\s+/, 1)[0]?.toUpperCase() ?? '';
  return aliasIndex.get(token) ?? null;
}

export type AquaCadCommandSession = Readonly<{
  command: CadCommandDefinition;
  stepIndex: number;
  values: Readonly<Record<string, CadCommandValue>>;
  prompt: string;
  complete: boolean;
}>;

export type AquaCadCommandAdvance =
  | Readonly<{ status:'prompt'; session:AquaCadCommandSession }>
  | Readonly<{ status:'complete'; commandId:string; values:Readonly<Record<string,CadCommandValue>> }>
  | Readonly<{ status:'cancelled' }>
  | Readonly<{ status:'error'; message:string }>;

export function beginAquaCadCommand(command: string | CadCommandDefinition): AquaCadCommandSession {
  const definition = typeof command === 'string' ? resolveAquaCadCommand(command) : command;
  if (!definition) throw new Error('Unknown AquaCAD command: ' + command);
  return { command:definition, stepIndex:0, values:{}, prompt:definition.steps[0]?.prompt ?? definition.description, complete:definition.steps.length===0 };
}

function parsePromptValue(step: CadPromptStep, raw: string, allowSignedRectangleSide=false): CadCommandValue | null {
  const value = raw.trim();
  if (!value) return step.optional ? '' : null;

  // CAD keywords are valid at point/distance prompts too (e.g. CIRCLE > Diameter).
  if (step.keywords?.length) {
    const key = value.toUpperCase();
    const found = step.keywords.find(item => item === key || item.startsWith(key));
    if (found) return found;
  }

  if (step.kind === 'point') {
    const polar = value.match(/^@([+-]?(?:\d+(?:\.\d*)?|\.\d+))<([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
    if (polar) {
      const distance = Number(polar[1]), angle = Number(polar[2]) * Math.PI / 180;
      if (Number.isFinite(distance) && distance > 0 && Number.isFinite(angle)) {
        return { x: distance * Math.cos(angle), y: distance * Math.sin(angle), relative: true };
      }
      return null;
    }
    const match = value.match(/^(@)?([+-]?(?:\d+(?:\.\d*)?|\.\d+)),([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
    if (!match) return null;
    const x = Number(match[2]), y = Number(match[3]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y, ...(match[1] ? { relative: true } : {}) } : null;
  }
  if (step.kind === 'distance' || step.kind === 'angle' || step.kind === 'integer') {
    const number = Number(value);
    const signedRectangleSide=allowSignedRectangleSide&&(step.key==='length'||step.key==='width');
    if (!Number.isFinite(number) || (step.kind === 'distance' && (signedRectangleSide?Math.abs(number)<=1e-9:number<=0)) || (step.kind === 'integer' && (!Number.isInteger(number) || number < 1))) return null;
    return number;
  }
  if (step.kind === 'keyword') return null;
  if (step.kind === 'selection') {
    const ids = value.split(/[ ,]+/).filter(Boolean);
    return ids.length ? ids : null;
  }
  return value;
}

function polylineArcBulge(start:{x:number;y:number}, through:{x:number;y:number}, end:{x:number;y:number}):number {
  const determinant=2*(start.x*(through.y-end.y)+through.x*(end.y-start.y)+end.x*(start.y-through.y));
  if(Math.abs(determinant)<1e-12) throw new Error('PLINE ARC points are collinear; choose a distinct point on the arc.');
  const aa=start.x*start.x+start.y*start.y,bb=through.x*through.x+through.y*through.y,cc=end.x*end.x+end.y*end.y;
  const center={x:(aa*(through.y-end.y)+bb*(end.y-start.y)+cc*(start.y-through.y))/determinant,y:(aa*(end.x-through.x)+bb*(start.x-end.x)+cc*(through.x-start.x))/determinant};
  const startAngle=Math.atan2(start.y-center.y,start.x-center.x),throughAngle=Math.atan2(through.y-center.y,through.x-center.x);
  let endAngle=Math.atan2(end.y-center.y,end.x-center.x);
  const ccw=((throughAngle-startAngle+Math.PI*2)%(Math.PI*2))<=((endAngle-startAngle+Math.PI*2)%(Math.PI*2));
  if(ccw){while(endAngle<=startAngle)endAngle+=Math.PI*2;}else{while(endAngle>=startAngle)endAngle-=Math.PI*2;}
  const sweep=endAngle-startAngle;
  if(Math.abs(sweep)<1e-12||Math.abs(sweep)>=Math.PI*2-1e-12) throw new Error('PLINE ARC requires a valid arc sweep.');
  return Math.tan(sweep/4);
}
function resolveRelativePoint(value:CadCommandValue, base:CadCommandValue|undefined):CadCommandValue {
  if(!value||typeof value!=='object'||Array.isArray(value)||!('x'in value)||!('y'in value)||!('relative'in value)||!value.relative)return value;
  if(base&&typeof base==='object'&&!Array.isArray(base)&&'x'in base&&'y'in base)return{x:base.x+value.x,y:base.y+value.y};
  return{x:value.x,y:value.y};
}

export function advanceAquaCadCommand(session:AquaCadCommandSession, raw:string):AquaCadCommandAdvance {
  const input=raw.trim();
  if (/^(ESC|CANCEL)$/i.test(input)) return {status:'cancelled'};
  if (!session.command.steps.length) return {status:'complete',commandId:session.command.id,values:session.values};
  const step=session.command.steps[session.stepIndex];
  if (!step) return {status:'complete',commandId:session.command.id,values:session.values};
  if(session.command.id==='copy'&&step.key==='target'&&/^(M|MULTIPLE)$/i.test(input)){
    return {status:'prompt',session:{...session,values:{...session.values,_copyMultiple:true},prompt:'Specify another destination point or press Enter to finish multiple copies'}};
  }
  if(session.command.id==='copy'&&step.key==='target'&&session.values._copyMultiple===true&&/^(ENTER|DONE|FINISH)$/i.test(input)){
    return {status:'complete',commandId:'copy',values:{...session.values,_finishMultiple:true}};
  }
  // AutoCAD-style CIRCLE construction methods: centre/radius, centre/diameter, 2P and 3P.
  if (session.command.id === 'circle' && step.key === 'center') {
    const mode = String(session.values._circleMode ?? '').toUpperCase();
    if (!mode && /^(2P|3P)$/i.test(input)) {
      const selected = input.toUpperCase();
      return {status:'prompt',session:{...session,values:{...session.values,_circleMode:selected,_circlePoints:[]},prompt:selected==='2P'?'Specify first endpoint of circle diameter':'Specify first point on circle'}};
    }
    if (mode) {
      const parsed = parsePromptValue(p('circlePoint','Specify circle construction point','point'),input);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {status:'error',message:'Enter a valid point as X,Y.'};
      const previous = Array.isArray(session.values._circlePoints) ? session.values._circlePoints as readonly CadCommandValue[] : [];
      // CIRCLE's 2P/3P points are stored under _circlePoints rather than the
      // ordinary prompt key. Resolve relative coordinates against the last
      // accepted construction point, just as repeated LINE/PLINE points do.
      let resolvedPoint: CadCommandValue = parsed;
      if ('relative' in parsed && parsed.relative) {
        const previousPoint = previous[previous.length - 1];
        if (previousPoint && typeof previousPoint === 'object' && !Array.isArray(previousPoint) && 'x' in previousPoint && 'y' in previousPoint) {
          resolvedPoint = { x: previousPoint.x + parsed.x, y: previousPoint.y + parsed.y };
        }
      }
      const circlePoints = [...previous, resolvedPoint];
      const required = mode === '2P' ? 2 : 3;
      if (circlePoints.length < required) {
        const prompt = mode === '2P' ? 'Specify second endpoint of circle diameter' : circlePoints.length===1 ? 'Specify second point on circle' : 'Specify third point on circle';
        return {status:'prompt',session:{...session,values:{...session.values,_circlePoints:circlePoints},prompt}};
      }
      if (mode === '3P') {
        // Third point completes the three-point circle; collinearity is rejected by the geometry executor.
        return {status:'complete',commandId:'circle',values:{...session.values,_circlePoints:circlePoints}};
      }
      return {status:'complete',commandId:'circle',values:{...session.values,_circlePoints:circlePoints}};
    }
  }
  // PLINE ARC stores a true circular segment as a bulge on the polyline edge.
  if(session.command.id==='polyline'&&step.key==='vertex'){
    const arcStage=Number(session.values._polylineArcStage??0);
    if(arcStage>0&&/^(U|UNDO)$/i.test(input)){
      const values={...session.values};
      delete (values as Record<string,CadCommandValue>)._polylineArcStage;
      delete (values as Record<string,CadCommandValue>)._polylineArcThrough;
      return{status:'prompt',session:{...session,values,prompt:step.prompt}};
    }
    if(arcStage===0&&/^(A|ARC)$/i.test(input)){
      return{status:'prompt',session:{...session,values:{...session.values,_polylineArcStage:1},prompt:'Specify point on polyline arc'}};
    }
    if(arcStage===1||arcStage===2){
      const parsed=parsePromptValue(p('arcPoint','Specify polyline arc point','point'),input);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return{status:'error',message:'Enter a valid PLINE arc point as X,Y.'};
      const vertices=Array.isArray(session.values.vertex)?session.values.vertex as readonly CadCommandValue[]:[];
      const startValue=vertices.length?vertices[vertices.length-1]:session.values.start;
      if(arcStage===1){
        const through=resolveRelativePoint(parsed,startValue);
        return{status:'prompt',session:{...session,values:{...session.values,_polylineArcStage:2,_polylineArcThrough:through},prompt:'Specify endpoint of polyline arc'}};
      }
      const startPoint=startValue as {x:number;y:number},throughPoint=session.values._polylineArcThrough as {x:number;y:number};
      const endPoint=resolveRelativePoint(parsed,session.values._polylineArcThrough) as {x:number;y:number};
      try{
        const bulge=polylineArcBulge(startPoint,throughPoint,endPoint);
        const bulges=Array.isArray(session.values._polylineBulges)?session.values._polylineBulges as readonly CadCommandValue[]:[];
        const values={...session.values,vertex:[...vertices,endPoint],_polylineBulges:[...bulges,bulge]};
        delete (values as Record<string,CadCommandValue>)._polylineArcStage;
        delete (values as Record<string,CadCommandValue>)._polylineArcThrough;
        return{status:'prompt',session:{...session,values,prompt:step.prompt}};
      }catch(error){return{status:'error',message:error instanceof Error?error.message:String(error)};}
    }
  }
  // CIRCLE supports the conventional Diameter option at its radius prompt.
  if (session.command.id === 'circle' && step.key === 'radius') {
    if (session.values._diameter === true) {
      const diameter = Number(input);
      if (!Number.isFinite(diameter) || diameter <= 0) return {status:'error',message:'Circle diameter must be greater than zero.'};
      const values = {...session.values, radius:diameter / 2};
      delete (values as Record<string, CadCommandValue>)._diameter;
      return {status:'complete',commandId:'circle',values};
    }
    if (/^(D|DI|DIA|DIAM|DIAMETER)$/i.test(input)) {
      return {status:'prompt',session:{...session,values:{...session.values,_diameter:true},prompt:'Specify circle diameter'}};
    }
  }
  if (step.repeat && /^(ENTER|DONE|FINISH|CLOSE)$/i.test(input)) {
    const values={...session.values};
    if (/^CLOSE$/i.test(input)) {
      values.closed=true;
      if(session.command.id==='polyline'){
        const bulges=Array.isArray(values._polylineBulges)?values._polylineBulges as readonly CadCommandValue[]:[];
        const vertices=Array.isArray(values.vertex)?values.vertex as readonly CadCommandValue[]:[];
        if(bulges.length<vertices.length)values._polylineBulges=[...bulges,...Array(vertices.length-bulges.length).fill(0)];
      }
    }
    const nextIndex=session.stepIndex+1;
    return nextIndex>=session.command.steps.length
      ? {status:'complete',commandId:session.command.id,values}
      : {status:'prompt',session:{...session,stepIndex:nextIndex,values,prompt:session.command.steps[nextIndex].prompt}};
  }
  if (step.repeat && /^(UNDO|U)$/i.test(input)) {
    const key=step.key;
    const previous=Array.isArray(session.values[key]) ? [...session.values[key] as readonly CadCommandValue[]] : [];
    previous.pop();
    const values={...session.values,[key]:previous};
    if(session.command.id==='polyline'&&Array.isArray(session.values._polylineBulges)){
      const bulges=[...session.values._polylineBulges as readonly CadCommandValue[]];
      bulges.pop();
      values._polylineBulges=bulges;
    }
    return {status:'prompt',session:{...session,values,prompt:step.prompt}};
  }
  if (/^(ENTER|DONE|FINISH)$/i.test(input) && step.optional) {
    const values={...session.values,[step.key]:''};
    const nextIndex=session.stepIndex+1;
    return nextIndex>=session.command.steps.length
      ? {status:'complete',commandId:session.command.id,values}
      : {status:'prompt',session:{...session,stepIndex:nextIndex,values,prompt:session.command.steps[nextIndex].prompt}};
  }
  let value=parsePromptValue(step,input,session.command.id==='rectangle');
  if (value===null) return {status:'error',message:'Invalid input for '+step.key+'. '+step.prompt};
  // Resolve abbreviated prompt keywords before treating them as point values.
  // For example, AutoCAD-style PLINE "C" must close the polyline, not append
  // the literal string "CLOSE" as a vertex.
  if (step.repeat && typeof value === 'string') {
    const option=value.toUpperCase();
    if (option === 'CLOSE') {
      const values={...session.values,closed:true};
      const nextIndex=session.stepIndex+1;
      return nextIndex>=session.command.steps.length
        ? {status:'complete',commandId:session.command.id,values}
        : {status:'prompt',session:{...session,stepIndex:nextIndex,values,prompt:session.command.steps[nextIndex].prompt}};
    }
    if (option === 'ARC') return {status:'prompt',session:{...session,values:{...session.values,_polylineArcStage:1},prompt:'Specify point on polyline arc'}};
    if (option === 'UNDO') {
      const previous=Array.isArray(session.values[step.key])?[...session.values[step.key] as readonly CadCommandValue[]]:[];
      previous.pop();
      return {status:'prompt',session:{...session,values:{...session.values,[step.key]:previous},prompt:step.prompt}};
    }
  }
  // Resolve relative coordinates against the previous accepted point, as CAD users expect.
  if (step.kind === 'point' && !Array.isArray(value) && typeof value === 'object' && 'relative' in value && value.relative) {
    const previousValues = session.values[step.key];
    const relativeBaseKey:Record<string,string>={target:'base',axisEnd:'axisStart',through:'start',end:'through',second:'first',location:'second',landing:'arrow'};
    const previousPoint = Array.isArray(previousValues) ? previousValues[previousValues.length - 1] : (session.values[relativeBaseKey[step.key]??'']??session.values.start);
    if (previousPoint && typeof previousPoint === 'object' && !Array.isArray(previousPoint) && 'x' in previousPoint && 'y' in previousPoint) {
      value = { x: previousPoint.x + value.x, y: previousPoint.y + value.y };
    }
  }
  const values={...session.values,[step.key]:step.repeat ? [...(Array.isArray(session.values[step.key]) ? session.values[step.key] as readonly CadCommandValue[] : []),value] : value};
  if(session.command.id==='polyline'&&step.key==='vertex'){
    const bulges=Array.isArray(session.values._polylineBulges)?session.values._polylineBulges as readonly CadCommandValue[]:[];
    values._polylineBulges=[...bulges,0];
  }
  if (step.repeat) return {status:'prompt',session:{...session,values,prompt:step.prompt}};
  const nextIndex=session.stepIndex+1;
  if (nextIndex>=session.command.steps.length) return {status:'complete',commandId:session.command.id,values};
  return {status:'prompt',session:{...session,stepIndex:nextIndex,values,prompt:session.command.steps[nextIndex].prompt}};
}

export function cancelAquaCadCommand():AquaCadCommandAdvance { return {status:'cancelled'}; }

export function listAquaCadCommands(category?:CadCommandDefinition['category']):readonly CadCommandDefinition[] {
  return category ? AQUACAD_COMMANDS.filter(command=>command.category===category) : AQUACAD_COMMANDS;
}
