import { describe, expect, it } from 'vitest';
import { parseCadPointInput } from '../cad-command-input';

describe('typed CAD point input', () => {
  it('parses absolute coordinates in drawing units', () => {
    expect(parseCadPointInput('125.5,-20')).toEqual({ ok: true, point: { x: 125.5, y: -20 } });
    expect(parseCadPointInput('#10,15')).toEqual({ ok: true, point: { x: 10, y: 15 } });
  });

  it('parses relative coordinates from the previous point', () => {
    expect(parseCadPointInput('@5,-2', { x: 10, y: 20 })).toEqual({ ok: true, point: { x: 15, y: 18 } });
    expect(parseCadPointInput('@5,2')).toMatchObject({ ok: false });
  });

  it('parses distance-angle input in degrees', () => {
    const result = parseCadPointInput('@10<90', { x: 2, y: 3 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.point.x).toBeCloseTo(2);
      expect(result.point.y).toBeCloseTo(13);
    }
  });

  it('converts explicit metric and imperial units only with a verified calibration', () => {
    expect(parseCadPointInput('1000mm,2m', undefined, 1)).toEqual({ ok: true, point: { x: 1, y: 2 } });
    const imperial = parseCadPointInput('1ft,12in', undefined, 0.5);
    expect(imperial.ok).toBe(true);
    if (imperial.ok) {
      expect(imperial.point.x).toBeCloseTo(0.6096);
      expect(imperial.point.y).toBeCloseTo(0.6096);
    }
    expect(parseCadPointInput('1000mm,2m')).toMatchObject({ ok: false });
  });

  it('rejects malformed, non-finite and incomplete values', () => {
    expect(parseCadPointInput('')).toMatchObject({ ok: false });
    expect(parseCadPointInput('NaN,2')).toMatchObject({ ok: false });
    expect(parseCadPointInput('1,2,3')).toMatchObject({ ok: false });
    expect(parseCadPointInput('@10<90')).toMatchObject({ ok: false });
  });
});
