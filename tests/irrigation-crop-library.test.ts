import { describe, expect, it } from 'vitest';
import { cropCoefficientAtDay, validateCropProfile, type CropProfile } from '../irrigation-crop-library';

const sample: CropProfile = {
  id: 'test-crop-profile',
  name: 'Synthetic test crop',
  region: 'Test region only',
  stages: [
    { day: 0, kc: 0.4, label: 'Initial' },
    { day: 20, kc: 0.8, label: 'Development' },
    { day: 60, kc: 1.1, label: 'Mid-season' },
    { day: 90, kc: 0.7, label: 'Late-season' },
  ],
  provenance: {
    source: 'Synthetic test fixture; not an agronomic recommendation',
    sourceVersion: '1',
    retrievedAt: '2026-12-22T00:00:00.000Z',
    status: 'provisional',
    confidence: 'low',
  },
};

describe('AquaIrrigation traceable crop library', () => {
  it('requires source and stage provenance before a crop profile is accepted', () => {
    expect(validateCropProfile(sample)).toEqual([]);
    expect(validateCropProfile({ ...sample, provenance: { ...sample.provenance, source: '' } })
      .some(issue => issue.field === 'provenance.source')).toBe(true);
  });

  it('rejects duplicate or descending stage days', () => {
    const invalid = { ...sample, stages: [sample.stages[0], { ...sample.stages[1], day: 0 }] };
    expect(validateCropProfile(invalid).some(issue => issue.field === 'stages[1].day')).toBe(true);
  });

  it('requires day-zero crop coverage and valid provenance classifications', () => {
    expect(validateCropProfile({ ...sample, stages: [{ ...sample.stages[0], day: 1 }, ...sample.stages.slice(1)] })
      .some(issue => issue.field === 'stages[0].day')).toBe(true);
    expect(validateCropProfile({ ...sample, provenance: { ...sample.provenance, status: 'unknown' as any } })
      .some(issue => issue.field === 'provenance.status')).toBe(true);
  });

  it('interpolates Kc linearly between source stage points', () => {
    const result = cropCoefficientAtDay(sample, 40);
    expect(result.kc).toBeCloseTo(0.95);
    expect(result.fromStage).toBe('Development');
    expect(result.toStage).toBe('Mid-season');
    expect(result.interpolated).toBe(true);
  });

  it('uses the nearest endpoint outside the tabulated period and identifies it', () => {
    expect(cropCoefficientAtDay(sample, 0)).toMatchObject({ kc: 0.4, interpolated: false });
    expect(cropCoefficientAtDay(sample, 120)).toMatchObject({ kc: 0.7, interpolated: false });
  });

  it('rejects invalid day inputs and invalid profiles before calculation', () => {
    expect(() => cropCoefficientAtDay(sample, -1)).toThrow(RangeError);
    expect(() => cropCoefficientAtDay({ ...sample, stages: [] }, 10)).toThrow('Invalid crop profile');
  });
});
