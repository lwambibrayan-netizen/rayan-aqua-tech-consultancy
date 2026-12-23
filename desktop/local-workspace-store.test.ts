import { describe, expect, it } from 'vitest';
import { assertBackupAccountScope } from './local-workspace-store';

describe('offline workspace backup account isolation', () => {
  it('accepts records and queued mutations scoped to the restoring account', () => {
    expect(() => assertBackupAccountScope(
      [{ key: 'user-a:projects:all' }, { key: 'user-a:doc:p1:hydraulic' }],
      [{ userId: 'user-a' }, { userId: 'user-a' }],
      'user-a',
    )).not.toThrow();
  });

  it('rejects records belonging to another account', () => {
    expect(() => assertBackupAccountScope(
      [{ key: 'user-a:projects:all' }, { key: 'user-b:projects:all' }],
      [],
      'user-a',
    )).toThrow(/different account/);
  });

  it('rejects queued mutations belonging to another account', () => {
    expect(() => assertBackupAccountScope(
      [{ key: 'user-a:projects:all' }],
      [{ userId: 'user-b' }],
      'user-a',
    )).toThrow(/different account/);
  });

  it('rejects a record whose payload claims a different account even when its key is scoped', () => {
    expect(() => assertBackupAccountScope(
      [{ key: 'user-a:gis-local-draft:p1:d1', value: { userId: 'user-b', draftId: 'd1' } }],
      [],
      'user-a',
    )).toThrow(/different account/);
  });

  it('rejects unscoped record keys instead of importing them into the workspace', () => {
    expect(() => assertBackupAccountScope(
      [{ key: 'projects:all' }],
      [],
      'user-a',
    )).toThrow(/different account/);
  });
});
