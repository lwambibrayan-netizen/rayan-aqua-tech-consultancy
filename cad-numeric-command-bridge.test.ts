import { describe, expect, it } from 'vitest';
import {
  acceptNumericDrawingInput,
  beginNumericDrawing,
  finishNumericDrawing,
  parseCadLength,
} from './cad-numeric-command-bridge';

describe('AquaCAD numeric drawing command bridge', () => {
  it('converts unit-suffixed dimensions into the active drawing units', () => {
    expect(parseCadLength('10mm', 1)).toBeCloseTo(0.01);
    expect(parseCadLength('2cm', 1)).toBeCloseTo(0.02);
    expect(parseCadLength('1m', 0.001)).toBeCloseTo(1000);
    expect(parseCadLength('bad', 1)).toBeNull();
  });

  it('creates a line from a start point and relative polar length/angle', () => {
    let session = beginNumericDrawing('line');
    let result = acceptNumericDrawingInput(session, '10,10');
    session = result.session!;
    result = acceptNumericDrawingInput(session, '@5<90');
    expect(result.shape?.type).toBe('line');
    expect(result.shape?.points[0]).toEqual({ x: 10, y: 10 });
    expect(result.shape?.points[1].x).toBeCloseTo(10);
    expect(result.shape?.points[1].y).toBeCloseTo(15);
  });

  it('creates a rectangle from length followed by width', () => {
    let session = beginNumericDrawing('rectangle');
    session = acceptNumericDrawingInput(session, '0,0').session!;
    session = acceptNumericDrawingInput(session, '12').session!;
    const result = acceptNumericDrawingInput(session, '4');
    expect(result.shape?.type).toBe('rect');
    expect(result.shape?.points).toEqual([{ x: 0, y: 0 }, { x: 12, y: 4 }]);
  });

  it('creates a circle from centre then radius', () => {
    let session = beginNumericDrawing('circle');
    session = acceptNumericDrawingInput(session, '3,7').session!;
    const result = acceptNumericDrawingInput(session, '2.5');
    expect(result.shape?.type).toBe('circle');
    expect(result.shape?.points[0]).toEqual({ x: 3, y: 7 });
    expect(result.shape?.radius).toBe(2.5);
  });

  it('creates a circle using a numeric diameter when requested', () => {
    let session = beginNumericDrawing('circle', 'center-diameter');
    session = acceptNumericDrawingInput(session, '0,0').session!;
    const result = acceptNumericDrawingInput(session, '20');
    expect(result.shape?.radius).toBe(10);
  });

  it('builds ellipse and polygon geometry from numeric dimensions', () => {
    let ellipse = beginNumericDrawing('ellipse');
    ellipse = acceptNumericDrawingInput(ellipse, '0,0').session!;
    ellipse = acceptNumericDrawingInput(ellipse, '8').session!;
    const ellipseResult = acceptNumericDrawingInput(ellipse, '3');
    expect(ellipseResult.shape?.ellipse?.majorRadius).toBe(8);
    expect(ellipseResult.shape?.ellipse?.minorRadius).toBe(3);

    let polygon = beginNumericDrawing('polygon');
    polygon = acceptNumericDrawingInput(polygon, '5,5').session!;
    const polygonResult = acceptNumericDrawingInput(polygon, '4', 1, '0', 'poly-1', 8);
    expect(polygonResult.shape?.type).toBe('polyline');
    expect(polygonResult.shape?.closed).toBe(true);
    expect(polygonResult.shape?.points).toHaveLength(8);
  });

  it('finishes a multi-vertex polyline', () => {
    let session = beginNumericDrawing('polyline');
    session = acceptNumericDrawingInput(session, '0,0').session!;
    session = acceptNumericDrawingInput(session, '10,0').session!;
    const result = finishNumericDrawing(session, true);
    expect(result.shape?.type).toBe('polyline');
    expect(result.shape?.closed).toBe(true);
    expect(result.shape?.points).toHaveLength(2);
  });
});
