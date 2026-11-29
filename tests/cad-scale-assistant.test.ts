import { describe, expect, it } from 'vitest';
import { suggestPlotScale } from '../cad-scale-assistant';

describe('drawing scale assistant', () => {
  it('chooses the largest standard scale that fits the sheet', () => {
    const result = suggestPlotScale({minX:0,minY:0,maxX:20,maxY:10},{widthMm:420,heightMm:297});
    expect(result.scale).toBe('1:100');
    expect(result.fits).toBe(true);
  });

  it('reports when even the smallest available scale cannot fit', () => {
    const result = suggestPlotScale({minX:0,minY:0,maxX:100000,maxY:50000},{widthMm:297,heightMm:210});
    expect(result.fits).toBe(false);
    expect(result.denominator).toBe(5000);
  });

  it('rejects invalid extents and unusable printable areas', () => {
    expect(() => suggestPlotScale({minX:0,minY:0,maxX:0,maxY:1},{widthMm:297,heightMm:210})).toThrow(/positive width/);
    expect(() => suggestPlotScale({minX:0,minY:0,maxX:1,maxY:1},{widthMm:20,heightMm:20})).toThrow(/no usable/);
  });
});
