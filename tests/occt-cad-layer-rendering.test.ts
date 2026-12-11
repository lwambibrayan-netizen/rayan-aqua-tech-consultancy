import {describe,it,expect} from 'vitest';
import {cadLayerDashPattern,cadLayerOpacity,cadLayerStrokeWidth} from '../occt-cad-layer-rendering';
describe('OCCT CAD layer display styles',()=>{
 it('renders the supported continuous, dashed, centre, hidden and phantom patterns',()=>{
  expect(cadLayerDashPattern('CONTINUOUS',48)).toEqual([]);
  expect(cadLayerDashPattern('DASHED',48)).toEqual([12,6]);
  expect(cadLayerDashPattern('CENTER',48)).toEqual([24,6,3.84,6]);
  expect(cadLayerDashPattern('HIDDEN',48)).toEqual([5.76,2.88]);
  expect(cadLayerDashPattern('PHANTOM',48)).toEqual([24,6,3.84,6,3.84,6]);
 });
 it('keeps physical lineweights within a readable screen range',()=>{
  expect(cadLayerStrokeWidth(0.18)).toBeCloseTo(0.6803,3);
  expect(cadLayerStrokeWidth(0)).toBe(0.75);
  expect(cadLayerStrokeWidth(9)).toBe(5);
 });
 it('maps layer transparency to bounded canvas opacity',()=>{
  expect(cadLayerOpacity(0)).toBe(1);
  expect(cadLayerOpacity(40)).toBe(0.6);
  expect(cadLayerOpacity(100)).toBe(0.1);
 });
});
