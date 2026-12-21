import { describe, expect, it } from 'vitest';
import { resolveOcctCadCommand } from './cad-occt-action-routing';

describe('OCCT CAD action routing', () => {
  it.each([
    ['draw-line','Line','LINE'],
    ['draw-circle','Circle','CIRCLE'],
    ['draw-circle','Circle: Tan Tan Radius','CIRCLE-TTR'],
    ['draw-circle','Circle: Tan Tan Tan','CIRCLE-TTT'],
    ['draw-polyline','Polyline','PLINE'],
    ['draw-polyline','Multiline','MLINE'],
    ['draw-polyline','Multiline','MLINE'],
    ['draw-rectangle','Slot','SLOT'],
    ['draw-polygon','Polygon','POL'],
    ['draw-spline','Spline','SPL'],
    ['draw-spline','Spline: Control Vertices','SPL-CV'],
    ['draw-rectangle','Rectangle','RECTANG'],
    ['draw-ellipse','Ellipse','ELLIPSE'],
    ['draw-ellipse','Ellipse: Center','ELLIPSE-CENTER'],
    ['draw-ellipse','Ellipse: Elliptical Arc','ELLIPSE-ARC'],
    ['draw-arc','Arc','ARC'],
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

    ['open-modify','Modify Tools'],
    ['open-insert','Write Block'],
    ['open-annotate','Table'],
    ['open-annotate','Text Style'],
    ['dimension','Quick Dimension'],
    ['open-output','Layer Isolate Express'],
  ])('does not invent an OCCT command for %s / %s', (action,label) => {
    expect(resolveOcctCadCommand(action,label)).toBeNull();
  });
});
