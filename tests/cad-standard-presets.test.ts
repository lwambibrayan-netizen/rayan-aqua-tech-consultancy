import {describe,it,expect} from 'vitest';
import {createDraftingDocument} from '../cad-drafting';
import {applyDraftingStandardPreset,DRAFTING_STANDARD_PRESETS} from '../cad-standard-presets';

describe('drawing standard manager presets',()=>{
 it('defines seven authored drafting profiles with complete line and sheet settings',()=>{
  for(const id of ['ISO','BS','ANSI','ASME','DIN','GB','JIS'] as const){
   const preset=DRAFTING_STANDARD_PRESETS[id];
   expect(preset.label).toBeTruthy();
   expect(preset.lineWeights.visible).toBeGreaterThan(preset.lineWeights.dimension);
   expect(preset.textHeightBySheetMm.A4).toBeGreaterThan(0);
  }
 });
 it('applies dimension, lineweight, layer and unit settings with a before/after report',()=>{
  const input=createDraftingDocument({layers:createDraftingDocument().layers.filter(layer=>layer.name!=='DIMENSIONS')});
  const result=applyDraftingStandardPreset(input,'ASME');
  expect(result.document.standard).toBe('ASME');
  expect(result.document.dimensionStyle?.name).toBe('ASME-Y14');
  expect(result.document.sheet.units).toBe('mm');
  expect(result.document.layers.some(layer=>layer.name==='DIMENSIONS')).toBe(true);
  expect(result.report).toContain('1 required annotation layers added');
 });
});
