export type BackgroundSyncResult = { synced?: number };

/**
 * Fetch the signed-in user's project list first. Pending offline writes are
 * replayed in the background so a slow connection cannot trap the login flow
 * on a loading screen. Refresh the list only if replay changed cloud data.
 */
export async function loadProjectsWithoutBlockingSync<T>(
  load: () => Promise<T[]>,
  sync: () => Promise<BackgroundSyncResult>,
  refresh?: () => Promise<T[]>,
  onRefresh?: (projects: T[]) => void,
): Promise<T[]> {
  const projects = await load();
  void sync()
    .then(async result => {
      if ((result.synced ?? 0) > 0 && refresh && onRefresh) {
        onRefresh(await refresh());
      }
    })
    .catch(() => {
      // Offline writes remain in the local outbox for a later retry.
    });
  return projects;
}
