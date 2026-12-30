import { describe, expect, it, vi } from 'vitest';
import { loadProjectsWithoutBlockingSync } from '../desktop/auth-workspace';

describe('desktop login workspace handoff', () => {
  it('opens the project list without waiting for a stalled offline sync', async () => {
    const projects = [{ id: 'project-1', title: 'Water supply' }];
    const sync = vi.fn(() => new Promise<{ synced: number }>(() => undefined));

    const loaded = await Promise.race([
      loadProjectsWithoutBlockingSync(async () => projects, sync),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Dashboard load waited for background sync')), 250),
      ),
    ]);

    expect(loaded).toEqual(projects);
    expect(sync).toHaveBeenCalledOnce();
  });

  it('refreshes the project list after queued changes sync successfully', async () => {
    const initial = [{ id: 'project-1', title: 'Before sync' }];
    const refreshed = [{ id: 'project-1', title: 'After sync' }];
    const onRefresh = vi.fn();

    const loaded = await loadProjectsWithoutBlockingSync(
      async () => initial,
      async () => ({ synced: 1 }),
      async () => refreshed,
      onRefresh,
    );

    expect(loaded).toEqual(initial);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(onRefresh).toHaveBeenCalledWith(refreshed);
  });

  it('keeps the dashboard load successful when background sync fails', async () => {
    const projects = [{ id: 'project-1', title: 'Existing project' }];

    await expect(loadProjectsWithoutBlockingSync(
      async () => projects,
      async () => { throw new Error('network unavailable'); },
    )).resolves.toEqual(projects);
  });
});
