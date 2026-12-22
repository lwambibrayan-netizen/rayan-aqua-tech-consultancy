import { cacheCloudWorkspaceResponse, handleLocalWorkspaceRequest, listPendingLocalMutations, removePendingLocalMutation } from './desktop/local-workspace-store';
import { createClient, type User as SupabaseUser } from '@supabase/supabase-js';

declare global {
  interface Window {
    __TAURI__?: {
      core?: {
        invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
      };
    };
  }
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase = url && anonKey
  ? createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export type WorkspaceUser = { userId: string; name?: string; email?: string; picture?: string; invitedProjectId?: string };
function asWorkspaceUser(user: SupabaseUser | null): WorkspaceUser | null {
  if (!user) return null;
  const metadata = user.user_metadata ?? {};
  return {
    userId: user.id,
    email: user.email ?? undefined,
    name: String(metadata.full_name ?? metadata.name ?? user.email ?? ''),
    picture: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : undefined,
    invitedProjectId: typeof metadata.invited_to_project === 'string' ? metadata.invited_to_project : undefined,
  };
}

function isInvalidRefreshToken(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const authError = error as { code?: unknown; message?: unknown };
  const code = typeof authError.code === 'string' ? authError.code.toLowerCase() : '';
  const message = typeof authError.message === 'string' ? authError.message.toLowerCase() : '';
  return code === 'refresh_token_not_found'
    || (message.includes('invalid refresh token') && message.includes('not found'));
}

export const auth = {
  async getUser(): Promise<WorkspaceUser | null> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const { data, error } = await supabase.auth.getUser();
    if (!error || error.name === 'AuthSessionMissingError') {
      return asWorkspaceUser(data.user);
    }
    if (isInvalidRefreshToken(error)) {
      // A revoked or rotated refresh token cannot restore this browser session.
      // Clear only this browser's stale local session; do not revoke other sessions.
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      return null;
    }
    throw error;
  },
  async signInWithPassword(email: string, password: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and publishable key.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  },
  async signUpWithPassword(email: string, password: string): Promise<boolean> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and publishable key.');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) throw error;
    return !data.session;
  },
  async setPassword(password: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and publishable key.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  },
  async signInWithGoogle(): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and publishable key.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
  },
  async signOut(): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },
};

type ApiResponse<T = any> = { data: T };
async function request<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const isDesktop = window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window;
  if (isDesktop && method === 'GET' && path === '/api/gis/status' && window.__TAURI__?.core?.invoke) {
    const report = await window.__TAURI__.core.invoke<string>('gis_runtime_health');
    const health = JSON.parse(report) as { available: boolean; error?: string; qgisVersion?: string; gdalVersion?: string };
    return { data: { connected: health.available, projectReady: health.available, local: true, ...health } as T };
  }
  if (!supabase) throw new Error('Backend is not configured. Set the Supabase public URL and anon key.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Your sign-in session has expired. Please sign in again.');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: anonKey!, 'x-supabase-url': url! };
  try {
    const response = await fetch(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : `Request failed (${response.status}).`);
    // Mirror successful reads into the device workspace so previously opened projects
    // and engineering documents remain available when the connection is lost.
    if (window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window) {
      await cacheCloudWorkspaceResponse(session.user.id, method, path, payload).catch(() => undefined);
    }
    return { data: payload as T };
  } catch (error) {
    const isNetworkFailure = error instanceof TypeError
      || (error instanceof Error && /network|fetch failed|failed to fetch|load failed/i.test(error.message));
    if (!isDesktop || !isNetworkFailure) throw error;
    return handleLocalWorkspaceRequest<T>(session.user.id, method, path, body);
  }
}

export async function syncPendingLocalChanges(): Promise<{ synced: number; pending: number; error?: string }> {
  const isDesktop = typeof window !== 'undefined'
    && (window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window);
  if (!isDesktop || !supabase) return { synced: 0, pending: 0 };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { synced: 0, pending: 0 };
  const pending = await listPendingLocalMutations(session.user.id);
  let synced = 0;
  let lastError: string | undefined;
  for (const mutation of pending) {
    if (mutation.id === undefined) continue;
    try {
      const response = await fetch(mutation.path, {
        method: mutation.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          apikey: anonKey!,
          'x-supabase-url': url!,
          'x-rayanaqua-mutation-id': String(mutation.id),
        },
        ...(mutation.body === undefined ? {} : { body: JSON.stringify(mutation.body) }),
      });
      if (!response.ok && !(mutation.method === 'DELETE' && response.status === 404)) {
        const payload = await response.json().catch(() => ({}));
        lastError = typeof payload.error === 'string' ? payload.error : `Sync stopped at HTTP ${response.status}.`;
        break;
      }
      await removePendingLocalMutation(mutation.id);
      synced += 1;
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'The connection was lost during synchronisation.';
      break;
    }
  }
  const remaining = await listPendingLocalMutations(session.user.id);
  return { synced, pending: remaining.length, ...(lastError ? { error: lastError } : {}) };
}

async function downloadFile(path: string): Promise<{ blob: Blob; filename: string }> {
  if (!supabase) throw new Error('Backend is not configured. Set the Supabase public URL and anon key.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Your sign-in session has expired. Please sign in again.');
  const response = await fetch(path, { headers: { Authorization: `Bearer ${session.access_token}`, apikey: anonKey!, 'x-supabase-url': url! } });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload.error === 'string' ? payload.error : `Download failed (${response.status}).`);
  }
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return { blob: await response.blob(), filename: match?.[1] || 'rayanaqua-terrain-output' };
}
export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T = any>(path: string, body?: unknown) => request<T>('PUT', path, body),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
  download: downloadFile,
};
