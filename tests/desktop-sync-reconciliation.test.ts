import { describe, expect, it } from 'vitest';
import { matchesAlreadyAppliedLocalMutation } from '../desktop/local-sync-reconciliation';

describe('offline sync retry reconciliation', () => {
  it('recognises a document POST that committed before its response was lost', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'POST', path: '/api/projects/p1/docs/hydraulic', body: { data: { nodes: [{ id: 'J1' }], revision: 4 }, expectedVersion: 0 } },
      { document: { data: { revision: 4, nodes: [{ id: 'J1' }] }, version: 1 } },
    )).toBe(true);
  });

  it('recognises a GIS draft PUT that committed before its response was lost', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'PUT', path: '/api/projects/p1/gis-drafts/draft-1', body: { name: 'Survey A', data: { features: [{ id: 'P1' }] }, expectedVersion: 2 } },
      { drafts: [{ id: 'draft-1', draftId: 'draft-1', name: 'Survey A', data: { features: [{ id: 'P1' }] }, version: 3 }] },
    )).toBe(true);
  });

  it('compares JSON objects independent of property insertion order', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'POST', path: '/api/projects/p1/docs/gis', body: { data: { a: 1, b: { x: 2, y: 3 } } } },
      { document: { data: { b: { y: 3, x: 2 }, a: 1 } } },
    )).toBe(true);
  });

  it('does not discard a genuine cross-device document conflict', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'POST', path: '/api/projects/p1/docs/hydraulic', body: { data: { revision: 'offline' } } },
      { document: { data: { revision: 'other-engineer' }, version: 5 } },
    )).toBe(false);
  });

  it('does not discard a GIS draft conflict with different geometry or name', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'PUT', path: '/api/projects/p1/gis-drafts/draft-1', body: { name: 'Offline route', data: { features: ['offline'] } } },
      { drafts: [{ id: 'draft-1', name: 'Other route', data: { features: ['remote'] } }] },
    )).toBe(false);
  });

  it('does not treat unrelated 409 responses as successful synchronization', () => {
    expect(matchesAlreadyAppliedLocalMutation(
      { method: 'PUT', path: '/api/projects/p1', body: { title: 'Offline title' } },
      { project: { title: 'Offline title' } },
    )).toBe(false);
  });
});
