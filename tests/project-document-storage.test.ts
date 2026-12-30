import { describe, expect, it } from 'vitest';
import { exceedsProjectDocumentLimit, PROJECT_DOCUMENT_MAX_BYTES, projectDocumentByteLength } from '../project-document-storage';

describe('project document storage size policy', () => {
  it('accepts documents larger than the previous 220 KB ceiling', () => {
    const document = { payload: 'x'.repeat(300_000) };
    expect(projectDocumentByteLength(document)).toBeGreaterThan(220_000);
    expect(exceedsProjectDocumentLimit(document)).toBe(false);
  });

  it('rejects documents only when their UTF-8 serialized size exceeds 900 KB', () => {
    const accepted = { payload: 'x'.repeat(PROJECT_DOCUMENT_MAX_BYTES - 20) };
    const rejected = { payload: 'x'.repeat(PROJECT_DOCUMENT_MAX_BYTES + 20) };
    expect(projectDocumentByteLength(accepted)).toBeLessThanOrEqual(PROJECT_DOCUMENT_MAX_BYTES);
    expect(exceedsProjectDocumentLimit(accepted)).toBe(false);
    expect(exceedsProjectDocumentLimit(rejected)).toBe(true);
  });

  it('measures serialized UTF-8 bytes, including multi-byte characters', () => {
    const document = { payload: '🚰'.repeat(230_000) };
    expect(projectDocumentByteLength(document)).toBeGreaterThan(PROJECT_DOCUMENT_MAX_BYTES);
    expect(exceedsProjectDocumentLimit(document)).toBe(true);
  });
});
