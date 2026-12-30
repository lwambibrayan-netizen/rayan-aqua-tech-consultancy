export type DrawingExtents = { minX: number; minY: number; maxX: number; maxY: number };
export type ScaleSuggestion = { scale: string; denominator: number; requiredDenominator: number; fits: boolean; availableWidthMm: number; availableHeightMm: number };

export const STANDARD_PLOT_SCALES = [20,25,50,75,100,150,200,250,500,750,1000,1500,2000,2500,5000] as const;

/**
 * Select the largest standard scale that contains the model extents inside a
 * printable sheet area. Extents are metres; sheet dimensions and margins are mm.
 */
export function suggestPlotScale(
  extents: DrawingExtents,
  sheet: { widthMm: number; heightMm: number },
  options: { marginMm?: number; titleBlockHeightMm?: number; scales?: readonly number[] } = {},
): ScaleSuggestion {
  const values = [extents.minX,extents.minY,extents.maxX,extents.maxY,sheet.widthMm,sheet.heightMm];
  if (!values.every(Number.isFinite)) throw new Error('Drawing extents and sheet dimensions must be finite.');
  const widthM = extents.maxX - extents.minX;
  const heightM = extents.maxY - extents.minY;
  if (widthM <= 0 || heightM <= 0) throw new Error('Drawing extents must have positive width and height.');
  if (sheet.widthMm <= 0 || sheet.heightMm <= 0) throw new Error('Sheet dimensions must be positive.');
  const margin = options.marginMm ?? 10;
  const titleBlock = options.titleBlockHeightMm ?? 42;
  if (![margin,titleBlock].every(Number.isFinite) || margin < 0 || titleBlock < 0) throw new Error('Printable margins must be non-negative.');
  const availableWidthMm = sheet.widthMm - margin * 2;
  const availableHeightMm = sheet.heightMm - margin * 2 - titleBlock;
  if (availableWidthMm <= 0 || availableHeightMm <= 0) throw new Error('Sheet has no usable drawing area.');
  const requiredDenominator = Math.max(widthM * 1000 / availableWidthMm, heightM * 1000 / availableHeightMm);
  const scales = [...(options.scales ?? STANDARD_PLOT_SCALES)].filter(value => Number.isFinite(value) && value > 0).sort((a,b)=>a-b);
  if (!scales.length) throw new Error('At least one positive standard scale denominator is required.');
  const denominator = scales.find(value => value >= requiredDenominator) ?? scales[scales.length-1];
  return { scale: '1:' + denominator, denominator, requiredDenominator, fits: denominator >= requiredDenominator, availableWidthMm, availableHeightMm };
}
