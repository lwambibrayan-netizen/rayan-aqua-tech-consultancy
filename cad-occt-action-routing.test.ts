import { describe, expect, it } from 'vitest';
import { isOcct2DCommandAction, OCCT_2D_COMMAND_ACTIONS, resolveOcctCadCommand } from './cad-occt-action-routing';
import { ALL_CAD_TOOL_REGISTRY } from './cad-tool-registry';
import { resolveAquaCadCommand } from './occt-cad-command-system';

describe('OCCT CAD action routing', () => {
  it('sends every registered 2D drafting/editing tool to the OCCT command interpreter', () => {
    expect(OCCT_2D_COMMAND_ACTIONS.length).toBeGreaterThanOrEqual(30);
    const unresolved=ALL_CAD_TOOL_REGISTRY
      .filter(tool=>isOcct2DCommandAction(tool.action,tool.label))
      .filter(tool=>{const command=resolveOcctCadCommand(tool.action,tool.label);return !command||!resolveAquaCadCommand(command);})
      .map(tool=>tool.action+' / '+tool.label);
    expect(unresolved).toEqual([]);
  });

  it.each([
    ['draw-line','Line','LINE'],
    ['draw-circle','Circle','CIRCLE'],
    ['draw-circle','Circle: Tan Tan Radius','CIRCLE-TTR'],
    ['draw-circle','Circle: Tan Tan Tan','CIRCLE-TTT'],
    ['draw-polyline','Polyline','POLYLINE'],
    ['draw-polyline','Multiline','MLINE'],
    ['draw-polyline','Multiline','MLINE'],
    ['draw-rectangle','Slot','SLOT'],
    ['draw-polygon','Polygon','POLYGON'],
    ['draw-spline','Spline','SPLINE'],
    ['draw-spline','Spline: Control Vertices','SPL-CV'],
    ['draw-rectangle','Rectangle','RECTANGLE'],
    ['draw-ellipse','Ellipse','ELLIPSE'],
    ['draw-ellipse','Ellipse: Center','ELLIPSE-CENTER'],
    ['draw-ellipse','Ellipse: Elliptical Arc','ELLIPSE-ARC'],
    ['draw-arc','Arc','ARC'],
    ['draw-arc','3 Point Arc','ARC'],
    ['draw-arc','Arc: 3 Point','ARC'],
    ['draw-arc','Arc: 3-Point','ARC'],
    ['draw-arc','Arc: Start Center End','ARC-SCE'],
    ['draw-arc','Arc: Start Center Angle','ARC-SCA'],
    ['draw-arc','Arc: Start Center Length','ARC-SCL'],
    ['draw-arc','Arc: Center Start End','ARC-CSE'],
    ['draw-arc','Arc: Center Start Angle','ARC-CSA'],
    ['draw-arc','Arc: Center Start Length','ARC-CSL'],
    ['draw-arc','Arc: Start End Angle','ARC-SEA'],
    ['draw-arc','Arc: Start End Radius','ARC-SER'],
    ['draw-arc','Arc: Start End Direction','ARC-SED'],
    ['draw-revision-cloud','Revision Cloud','REVCLOUD'],
    ['dimension','Aligned Dimension','DAL'],
    ['dimension','Angular Dimension','DAN'],
    ['dimension','Radius Dimension','DRA'],
    ['dimension','Diameter Dimension','DDI'],
    ['dimension','Dimension Style','DIMSTYLE'],
    ['dimension','Measure: Distance','MEASURE'],
    ['dimension','Measure: Area','AREA'],
    ['open-modify','Move','MOVE'],
    ['open-modify','Donut','DONUT'],
    ['open-modify','Rectangular Array','ARRAY'],
    ['open-modify','Polar Array','POLARARRAY'],
    ['open-modify','Path Array','PATHARRAY'],
    ['open-modify','Match Properties','MATCHPROP'],
    ['open-modify','Fence Select','FENCE'],
    ['open-manage','Layer Manager','LAYER'],
    ['open-manage','Layer States','LAYERSTATE'],
    ['open-manage','External References','XREF'],
    ['open-manage','Recovery Manager','RECOVERY'],
    ['open-manage','Units','UNITS'],
    ['open-manage','Properties','LIST'],
    ['open-insert','Define Attributes','ATTDEF'],
    ['open-insert','Edit Attributes','ATTEDIT'],
    ['open-insert','Attach: Xref','XREF'],
    ['open-insert','Insert Engineering Block','INSERT'],
    ['open-insert','Create Block','BLOCK'],
    ['open-output','Break Line','BREAK'],
    ['open-output','Super Hatch','HATCH'],
    ['open-output','Multiple Copy','COPY'],
    ['open-output','Layer Walk Express','LAYER'],
    ['toggle-osnap','Object Snap','OSNAP'],
    ['zoom-extents','Zoom Extents','ZE'],
  ])('routes %s / %s to %s', (action,label,expected) => {
    expect(resolveOcctCadCommand(action,label)).toBe(expected);
  });

  it.each([
    ['draw-line','Point','POINT'],
    ['draw-polyline','Donut','DONUT'],
    ['open-modify','Lengthen','LENGTHEN'],
    ['open-modify','Divide','DIVIDE'],
    ['open-modify','Break','BREAK'],
    ['open-modify','Explode','EXPLODE'],
    ['open-modify','Join','JOIN'],
    ['open-modify','Reverse','REVERSE'],
    ['open-modify','Align','ALIGN'],
    ['open-modify','Boundary','BOUNDARY'],
    ['open-modify','Region','REGION'],
    ['open-modify','Wipeout','WIPEOUT'],
    ['open-modify','Polyline Edit','PEDIT'],
    ['open-modify','Hatch','HATCH'],
    ['open-modify','Remove Hatch','UNHATCH'],
    ['open-annotate','Text','TEXT'],
    ['open-annotate','Text Style','TEXTSTYLE'],
    ['open-annotate','Leader','LEADER'],
    ['open-annotate','Table','TABLE'],
    ['open-annotate','Linear Dimension','DLI'],
    ['open-annotate','Aligned Dimension','DAL'],
    ['open-manage','User Coordinate System','UCS'],
    ['open-manage','Layer States','LAYERSTATE'],
    ['open-manage','Geometric Constraints','CONSTRAINT'],
    ['open-manage','Paper Space Layouts','LAYOUT'],
    ['open-manage','External References','XREF'],
    ['open-manage','Drawing Recovery','RECOVERY'],
    ['open-insert','Attribute Definition','ATTDEF'],
    ['open-insert','Edit Block Attributes','ATTEDIT'],
    ['open-insert','Block','BLOCK'],
    ['open-insert','Insert','INSERT'],
    ['open-insert','Write Block','BLOCK'],
    ['open-annotate','Table','TABLE'],
    ['open-output','Layer Isolate Express','LAYER'],
    ['dimension','Area','AREA'],
    ['dimension','Quick Dimension','QDIM'],
    ['dimension','List Properties','LIST'],
  ])('routes exact registered command %s / %s to %s', (action,label,expected) => {
    expect(resolveOcctCadCommand(action,label)).toBe(expected);
  });

  it.each([

    ['open-modify','Modify Tools'],


  ])('does not invent an OCCT command for %s / %s', (action,label) => {
    expect(resolveOcctCadCommand(action,label)).toBeNull();
  });
});
