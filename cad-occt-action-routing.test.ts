import { describe, expect, it } from 'vitest';
import { resolveOcctCadCommand } from './cad-occt-action-routing';

describe('OCCT CAD action routing', () => {
  it.each([
    ['draw-line','Line','LINE'],
    ['draw-circle','Circle','CIRCLE'],
    ['draw-polyline','Polyline','PLINE'],
    ['draw-polygon','Polygon','POL'],
    ['draw-spline','Spline','SPL'],
    ['draw-rectangle','Rectangle','RECTANG'],
    ['draw-ellipse','Ellipse','EL'],
    ['draw-arc','Arc','ARC'],
    ['dimension','Aligned Dimension','DAL'],
    ['dimension','Angular Dimension','DAN'],
    ['dimension','Radius Dimension','DRA'],
    ['dimension','Diameter Dimension','DDI'],
    ['dimension','Dimension Style','DIMSTYLE'],
    ['dimension','Measure: Distance','MEASURE'],
    ['dimension','Measure: Area','AREA'],
    ['open-modify','Move','MOVE'],
    ['open-modify','Rectangular Array','ARRAY'],
    ['open-modify','Polar Array','POLARARRAY'],
    ['open-modify','Path Array','PATHARRAY'],
    ['open-modify','Match Properties','MATCHPROP'],
    ['open-modify','Fence Select','FENCE'],
    ['open-manage','Layer Manager','LAYER'],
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
    ['draw-revision-cloud','Revision Cloud'],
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
