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

  it('creates two-point and three-point circles without a radius prompt', () => {
    let twoPoint = beginNumericDrawing('circle', 'two-point');
    twoPoint = acceptNumericDrawingInput(twoPoint, '0,0').session!;
    const twoPointResult = acceptNumericDrawingInput(twoPoint, '10,0');
    expect(twoPointResult.shape?.radius).toBe(5);
    expect(twoPointResult.shape?.points[0]).toEqual({ x: 5, y: 0 });

    let threePoint = beginNumericDrawing('circle', 'three-point');
    threePoint = acceptNumericDrawingInput(threePoint, '1,0').session!;
    threePoint = acceptNumericDrawingInput(threePoint, '0,1').session!;
    const threePointResult = acceptNumericDrawingInput(threePoint, '-1,0');
    expect(threePointResult.shape?.radius).toBeCloseTo(1);
    expect(threePointResult.shape?.points[0].x).toBeCloseTo(0);
    expect(threePointResult.shape?.points[0].y).toBeCloseTo(0);
  });

  it('builds ellipse and polygon geometry from numeric dimensions', () => {
    let ellipse = beginNumericDrawing('ellipse');
    ellipse = acceptNumericDrawingInput(ellipse, '0,0').session!;
    ellipse = acceptNumericDrawingInput(ellipse, '8').session!;
    const ellipseResult = acceptNumericDrawingInput(ellipse, '3');
    expect(ellipseResult.nativeEntity?.type).toBe('ELLIPSE');
    expect(ellipseResult.nativeEntity?.payload.ratio).toBeCloseTo(3 / 8);

    let polygon = beginNumericDrawing('polygon');
    polygon = acceptNumericDrawingInput(polygon, '5,5').session!;
    const polygonResult = acceptNumericDrawingInput(polygon, '4', 1, '0', 'poly-1', 8);
    expect(polygonResult.shape?.type).toBe('polyline');
    expect(polygonResult.shape?.closed).toBe(true);
    expect(polygonResult.shape?.points).toHaveLength(8);
  });

  it('creates native POINT, RAY and XLINE entities from typed coordinates', () => {
    let point = beginNumericDrawing('point');
    const pointResult = acceptNumericDrawingInput(point, '4,9');
    expect(pointResult.nativeEntity?.type).toBe('POINT');
    expect(pointResult.nativeEntity?.payload.position).toEqual([4, 9, 0]);

    let ray = beginNumericDrawing('ray');
    ray = acceptNumericDrawingInput(ray, '1,2').session!;
    const rayResult = acceptNumericDrawingInput(ray, '5,2');
    expect(rayResult.nativeEntity?.type).toBe('RAY');
    expect(rayResult.nativeEntity?.payload.direction).toEqual([4, 0, 0]);

    let xline = beginNumericDrawing('xline');
    xline = acceptNumericDrawingInput(xline, '2,3').session!;
    const xlineResult = acceptNumericDrawingInput(xline, '2,8');
    expect(xlineResult.nativeEntity?.type).toBe('XLINE');
    expect(xlineResult.nativeEntity?.payload.direction).toEqual([0, 5, 0]);
  });

  it('creates editable native TEXT and aligned DIMENSION entities', () => {
    let text = beginNumericDrawing('text');
    text = acceptNumericDrawingInput(text, '10,20').session!;
    text = acceptNumericDrawingInput(text, '2').session!;
    const textResult = acceptNumericDrawingInput(text, 'Pump chamber');
    expect(textResult.nativeEntity?.type).toBe('TEXT');
    expect(textResult.nativeEntity?.payload.text).toBe('Pump chamber');
    expect(textResult.nativeEntity?.payload.height).toBe(2);

    let dimension = beginNumericDrawing('dimension');
    dimension = acceptNumericDrawingInput(dimension, '0,0').session!;
    dimension = acceptNumericDrawingInput(dimension, '20,0').session!;
    const dimensionResult = acceptNumericDrawingInput(dimension, '10,5');
    expect(dimensionResult.nativeEntity?.type).toBe('DIMENSION');
    expect(dimensionResult.nativeEntity?.payload.dimensionType).toBe('ALIGNED');
    expect(dimensionResult.nativeEntity?.payload.definitionPoints).toEqual([[0, 0, 0], [20, 0, 0], [10, 5, 0]]);
  });

  it('creates native ARC and SPLINE geometry from numeric points', () => {
    let arc = beginNumericDrawing('arc');
    arc = acceptNumericDrawingInput(arc, '1,0').session!;
    arc = acceptNumericDrawingInput(arc, '0,1').session!;
    const arcResult = acceptNumericDrawingInput(arc, '-1,0');
    expect(arcResult.nativeEntity?.type).toBe('ARC');
    expect(arcResult.nativeEntity?.payload.radius).toBeCloseTo(1);

    let spline = beginNumericDrawing('spline');
    spline = acceptNumericDrawingInput(spline, '0,0').session!;
    spline = acceptNumericDrawingInput(spline, '5,8').session!;
    spline = acceptNumericDrawingInput(spline, '10,0').session!;
    const splineResult = finishNumericDrawing(spline, false);
    expect(splineResult.nativeEntity?.type).toBe('SPLINE');
    expect(splineResult.nativeEntity?.payload.fitPoints).toHaveLength(3);
  });

  it('creates an ANSI31 hatch from a closed numeric boundary', () => {
    let hatch = beginNumericDrawing('hatch');
    hatch = acceptNumericDrawingInput(hatch, '0,0').session!;
    hatch = acceptNumericDrawingInput(hatch, '10,0').session!;
    hatch = acceptNumericDrawingInput(hatch, '10,10').session!;
    const result = finishNumericDrawing(hatch, true);
    expect(result.nativeEntity?.type).toBe('HATCH');
    expect(result.nativeEntity?.payload.patternName).toBe('ANSI31');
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
