type LocalMutation = { method: string; path: string; body?: unknown };

function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? String(value);
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + stableJson(record[key])).join(',') + '}';
}

/**
 * A desktop outbox retry can receive HTTP 409 when the original request actually
 * committed but its response was lost. Treat that as success only when the
 * authoritative server read is byte-for-byte equivalent at the data level.
 * A different remote value remains a real cross-device conflict.
 */
export function matchesAlreadyAppliedLocalMutation(mutation: LocalMutation, remotePayload: unknown): boolean {
  const method = mutation.method.toUpperCase();
  const path = mutation.path.split('?')[0].replace(/\/$/, '');
  const body = mutation.body && typeof mutation.body === 'object' ? mutation.body as Record<string, unknown> : {};

  if ((method === 'POST' || method === 'PUT') && /^\/api\/projects\/[^/]+\/docs\/[^/]+$/.test(path)) {
    if (body.data === undefined) return false;
    const document = (remotePayload as { document?: { data?: unknown } } | null)?.document;
    return !!document && stableJson(document.data) === stableJson(body.data);
  }

  if (method === 'PUT') {
    const match = path.match(/^\/api\/projects\/([^/]+)\/gis-drafts\/([^/]+)$/);
    if (!match || body.data === undefined) return false;
    const draftId = decodeURIComponent(match[2]);
    const drafts = (remotePayload as { drafts?: Array<{ id?: string; draftId?: string; name?: string; data?: unknown }> } | null)?.drafts;
    if (!Array.isArray(drafts)) return false;
    const draft = drafts.find(item => item.id === draftId || item.draftId === draftId);
    if (!draft || stableJson(draft.data) !== stableJson(body.data)) return false;
    return body.name === undefined || draft.name === body.name;
  }

  return false;
}
