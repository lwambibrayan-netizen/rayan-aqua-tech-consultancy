import {describe,it,expect} from 'vitest';
import {IRRIGATION_CROP_CATALOGUE,getIrrigationCropReference,getIrrigationCropReferenceByName} from '../irrigation-crop-catalogue';
describe('AquaIrrigation crop reference catalogue',()=>{
 it('provides selectable maize grain and sweet maize profiles',()=>{
  expect(getIrrigationCropReference('maize-grain')?.name).toBe('Maize — grain');
  expect(getIrrigationCropReferenceByName('Maize — sweet')?.kcMid).toBe(1.15);
 });
 it('keeps every reference coefficient finite and within the supported crop range',()=>{
  expect(IRRIGATION_CROP_CATALOGUE.length).toBeGreaterThan(15);
  for(const crop of IRRIGATION_CROP_CATALOGUE){
   expect(crop.id).toBeTruthy();expect(crop.source).toContain('FAO');
   expect(crop.sourceVersion).toContain('2007');
   for(const kc of [crop.kcInitial,crop.kcDevelopment,crop.kcMid,crop.kcLate])expect(Number.isFinite(kc)&&kc>=0&&kc<=4).toBe(true);
  }
 });
 it('does not invent a crop duration or Kenya-specific calibration',()=>{
  const maize=getIrrigationCropReference('maize-grain')!;
  expect(maize.notes).toContain('Confirm cultivar');
  expect((maize as any).durationDays).toBeUndefined();
 });
 it('returns undefined for an unknown crop ID',()=>expect(getIrrigationCropReference('not-a-crop')).toBeUndefined());
});
