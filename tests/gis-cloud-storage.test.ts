import { describe, expect, it } from 'vitest';
import { GIS_DRAFT_CHUNK_BYTES, splitGisPayload, joinGisPayloadChunks } from '../gis-cloud-storage';

describe('GIS cloud payload chunking', () => {
  it('splits large JSON payloads into chunks within the UTF-8 byte limit', () => {
    const source = JSON.stringify({ features: Array.from({ length: 12000 }, (_, index) => ({ id: index, name: 'Pipeline ' + index, coordinates: [38.5 + index / 100000, -3.2] })) });
    const chunks = splitGisPayload(source);
    const encoder = new TextEncoder();
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(chunk => encoder.encode(chunk).length <= GIS_DRAFT_CHUNK_BYTES)).toBe(true);
    expect(joinGisPayloadChunks(chunks)).toBe(source);
    expect(JSON.parse(joinGisPayloadChunks(chunks)).features).toHaveLength(12000);
  });

  it('keeps multi-byte and supplementary Unicode characters intact', () => {
    const source = JSON.stringify({ labels: Array.from({ length: 5000 }, (_, index) => 'Maji 🚰 渠道 ' + index) });
    const chunks = splitGisPayload(source, 1024);
    expect(chunks.every(chunk => new TextEncoder().encode(chunk).length <= 1024)).toBe(true);
    expect(joinGisPayloadChunks(chunks)).toBe(source);
    expect(JSON.parse(joinGisPayloadChunks(chunks)).labels[4999]).toBe('Maji 🚰 渠道 4999');
  });

  it('rejects unsafe chunk sizes', () => {
    expect(() => splitGisPayload('{}', 0)).toThrow(/chunk size/i);
    expect(() => splitGisPayload('{}', 600000)).toThrow(/chunk size/i);
  });
});
