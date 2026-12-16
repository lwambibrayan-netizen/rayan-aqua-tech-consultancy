export const GIS_DRAFT_CHUNK_BYTES = 512 * 1024;
export const GIS_DRAFT_MAX_BYTES = 50 * 1024 * 1024;
export const GIS_ACCOUNT_MAX_BYTES = 120 * 1024 * 1024;

export function splitGisPayload(serialized: string, maxBytes = GIS_DRAFT_CHUNK_BYTES): string[] {
  if (!Number.isInteger(maxBytes) || maxBytes < 4 || maxBytes > 550000) {
    throw new Error('GIS chunk size must be between 4 bytes and 550,000 bytes.');
  }
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const character of serialized) {
    const point = character.codePointAt(0) || 0;
    const size = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    if (currentBytes + size > maxBytes && current) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
    }
    current += character;
    currentBytes += size;
  }
  if (current || !chunks.length) chunks.push(current);
  return chunks;
}

export function joinGisPayloadChunks(chunks: string[]): string {
  return chunks.join('');
}
