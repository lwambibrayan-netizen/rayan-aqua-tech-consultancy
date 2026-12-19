import { describe, expect, it } from 'vitest';
import { resolveOcctCadCommand } from './cad-occt-action-routing';

describe('OCCT CAD action routing', () => {
  it.each([
    ['draw-line','Line','LINE'],
    ['draw-circle','Circle','CIRCLE'],
    ['draw-polyline','Polyline','PLINE'],
    ['draw-polygon','Polygon','POLYGON'],
    ['dimension','Aligned Dimension','DAL'],
    ['dimension','Angular Dimension','DAN'],
    ['open-modify','Move','MOVE'],
    ['open-modify','Rectangular Array','ARRAY'],
    ['open-modify','Polar Array','POLARARRAY'],
    ['open-modify','Match Properties','MATCHPROP'],
    ['open-manage','Layer Manager','LAYER'],
    ['open-insert','Insert Engineering Block','INSERT'],
    ['toggle-osnap','Object Snap','OSNAP'],
    ['zoom-extents','Zoom Extents','ZE'],
  ])('routes %s / %s to %s', (action,label,expected) => {
    expect(resolveOcctCadCommand(action,label)).toBe(expected);
  });

  it('does not route unsupported legacy tools into the active OCCT viewport', () => {
    expect(resolveOcctCadCommand('draw-revision-cloud','Revision Cloud')).toBeNull();
    expect(resolveOcctCadCommand('open-modify','Modify Tools')).toBeNull();
  });
});
