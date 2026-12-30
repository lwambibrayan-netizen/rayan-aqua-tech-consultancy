import { describe, expect, it } from 'vitest';
import { createDraftingDocument } from '../cad-drafting';
import { applyDrawingSheetTemplate, DRAWING_SHEET_TEMPLATES } from '../cad-sheet-templates';

describe('shipped engineering drawing sheet templates',()=>{
 it('provides water, civil, isometric and mechanical sheet templates',()=>{
  expect(DRAWING_SHEET_TEMPLATES.map(item=>item.id)).toEqual(['WATER_SITE_PLAN','WATER_PIPE_DETAIL','WATER_ISOMETRIC','CIVIL_SITE_PLAN','MECHANICAL_DETAIL']);
 });
 it('applies template defaults while preserving drawing identity and reviewer fields',()=>{
  const original={...createDraftingDocument().sheet,designer:'Engineer A',checker:'Engineer B',drawingNumber:'RA-TEST-007'};
  const result=applyDrawingSheetTemplate(original,'WATER_ISOMETRIC');
  expect(result.size).toBe('A3');
  expect(result.scale).toBe('1:20');
  expect(result.drawingNumber).toBe('RA-TEST-007');
  expect(result.designer).toBe('Engineer A');
  expect(result.showNorthArrow).toBe(false);
 });
});
