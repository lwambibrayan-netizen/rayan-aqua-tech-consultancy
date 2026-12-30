export const PROJECT_DOCUMENT_MAX_BYTES = 900_000;

export function projectDocumentByteLength(data: unknown): number {
  return new TextEncoder().encode(JSON.stringify(data)).byteLength;
}

export function exceedsProjectDocumentLimit(data: unknown): boolean {
  return projectDocumentByteLength(data) > PROJECT_DOCUMENT_MAX_BYTES;
}
