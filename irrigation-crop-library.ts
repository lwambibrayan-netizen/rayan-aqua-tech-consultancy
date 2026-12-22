/**
 * Traceable crop-coefficient profiles for AquaIrrigation.
 *
 * This module deliberately ships no unverified crop defaults. Crop values must
 * arrive with provenance (source, version/date, region and confidence) so a
 * design can distinguish published references from estimates and user data.
 */
export type CropDataStatus = 'verified' | 'provisional' | 'user-measured';

export type CropKcStage = {
  /** Days after planting/transplanting at the start of this stage. */
  day: number;
  /** Crop coefficient (dimensionless). */
  kc: number;
  label: string;
};

export type CropProfile = {
  id: string;
  name: string;
  scientificName?: string;
  region: string;
  stages: CropKcStage[];
  provenance: {
    source: string;
    sourceVersion: string;
    publishedDate?: string;
    retrievedAt: string;
    status: CropDataStatus;
    confidence: 'high' | 'medium' | 'low';
    notes?: string;
  };
};

export type CropProfileIssue = { field: string; message: string };

const finite = (value: number) => Number.isFinite(value);

export function validateCropProfile(profile: CropProfile): CropProfileIssue[] {
  const issues: CropProfileIssue[] = [];
  if (!profile || typeof profile !== 'object') return [{ field: 'profile', message: 'A crop profile object is required.' }];
  if (typeof profile.id !== 'string' || !profile.id.trim()) issues.push({ field: 'id', message: 'A stable crop profile ID is required.' });
  if (typeof profile.name !== 'string' || !profile.name.trim()) issues.push({ field: 'name', message: 'A crop name is required.' });
  if (typeof profile.region !== 'string' || !profile.region.trim()) issues.push({ field: 'region', message: 'A region or agroecological scope is required.' });
  if (!Array.isArray(profile.stages)) return [...issues, { field: 'stages', message: 'Crop Kc stages must be supplied as an array.' }];
  if (profile.stages.length < 2) issues.push({ field: 'stages', message: 'At least two Kc stages are required for interpolation.' });
  if (profile.stages.length && profile.stages[0].day !== 0) issues.push({ field: 'stages[0].day', message: 'The first crop-coefficient stage must begin at day zero; do not extrapolate an unrecorded establishment period.' });

  let previousDay = -Infinity;
  profile.stages.forEach((stage, index) => {
    if (!finite(stage.day) || stage.day < 0) {
      issues.push({ field: `stages[${index}].day`, message: 'Stage day must be a finite non-negative number.' });
    } else if (stage.day <= previousDay) {
      issues.push({ field: `stages[${index}].day`, message: 'Stage days must be strictly increasing.' });
    }
    if (!finite(stage.kc) || stage.kc < 0 || stage.kc > 4) {
      issues.push({ field: `stages[${index}].kc`, message: 'Kc must be finite and between 0 and 4; verify unusual values against the source.' });
    }
    if (typeof stage.label !== 'string' || !stage.label.trim()) issues.push({ field: `stages[${index}].label`, message: 'Every stage needs a descriptive label.' });
    if (finite(stage.day)) previousDay = stage.day;
  });

  if (!profile.provenance || typeof profile.provenance !== 'object') return [...issues, { field: 'provenance', message: 'Source provenance is mandatory.' }];
  if (typeof profile.provenance.source !== 'string' || !profile.provenance.source.trim()) issues.push({ field: 'provenance.source', message: 'A source is required; do not use an unattributed default.' });
  if (typeof profile.provenance.sourceVersion !== 'string' || !profile.provenance.sourceVersion.trim()) issues.push({ field: 'provenance.sourceVersion', message: 'Record the source edition, dataset version or revision.' });
  if (!['verified','provisional','user-measured'].includes(profile.provenance.status)) issues.push({ field: 'provenance.status', message: 'Crop data status must be verified, provisional or user-measured.' });
  if (!['high','medium','low'].includes(profile.provenance.confidence)) issues.push({ field: 'provenance.confidence', message: 'Crop data confidence must be high, medium or low.' });
  if (typeof profile.provenance.retrievedAt !== 'string' || !profile.provenance.retrievedAt.trim() || !finite(Date.parse(profile.provenance.retrievedAt))) {
    issues.push({ field: 'provenance.retrievedAt', message: 'A valid retrieval date is required.' });
  }
  if (profile.provenance.publishedDate && !finite(Date.parse(profile.provenance.publishedDate))) {
    issues.push({ field: 'provenance.publishedDate', message: 'Published date must be a valid date when supplied.' });
  }
  return issues;
}

/**
 * Piecewise-linear interpolation between source-provided stage points.
 * Values before/after the tabulated range use the nearest endpoint, and the
 * returned metadata makes that endpoint use explicit to callers.
 */
export function cropCoefficientAtDay(profile: CropProfile, dayAfterPlanting: number): {
  kc: number;
  fromStage: string;
  toStage: string;
  interpolated: boolean;
} {
  const issues = validateCropProfile(profile);
  if (issues.length) throw new Error(`Invalid crop profile: ${issues.map(issue => issue.message).join(' ')}`);
  if (!finite(dayAfterPlanting) || dayAfterPlanting < 0) {
    throw new RangeError('Days after planting must be a finite non-negative number.');
  }

  const stages = profile.stages;
  if (dayAfterPlanting <= stages[0].day) {
    return { kc: stages[0].kc, fromStage: stages[0].label, toStage: stages[0].label, interpolated: false };
  }
  const last = stages[stages.length - 1];
  if (dayAfterPlanting >= last.day) {
    return { kc: last.kc, fromStage: last.label, toStage: last.label, interpolated: false };
  }

  for (let index = 0; index < stages.length - 1; index += 1) {
    const start = stages[index];
    const end = stages[index + 1];
    if (dayAfterPlanting >= start.day && dayAfterPlanting <= end.day) {
      const fraction = (dayAfterPlanting - start.day) / (end.day - start.day);
      return {
        kc: start.kc + (end.kc - start.kc) * fraction,
        fromStage: start.label,
        toStage: end.label,
        interpolated: fraction > 0 && fraction < 1,
      };
    }
  }
  throw new Error('Unable to locate crop-coefficient stage interval.');
}
