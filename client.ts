import { cacheCloudWorkspaceResponse, handleLocalWorkspaceRequest, listPendingLocalMutations, removePendingLocalMutation, assertLocalProjectWriteAccess, readLocalRecord } from './desktop/local-workspace-store';
import { matchesAlreadyAppliedLocalMutation } from './desktop/local-sync-reconciliation';
import { createClient, type Session, type User as SupabaseUser } from '@supabase/supabase-js';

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
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const authRedirectUrl = (import.meta.env.VITE_AUTH_REDIRECT_URL as string | undefined) || (typeof window !== 'undefined' ? window.location.origin : '');
const resolveApiUrl = (path: string) => /^https?:\/\//i.test(path) ? path : apiBaseUrl + path;

function getBrowserWindow(): Window | undefined {
  return (globalThis as typeof globalThis & { window?: Window }).window;
}

function getBrowserLocalStorage(): Storage | null {
  try {
    return getBrowserWindow()?.localStorage ?? null;
  } catch {
    return null;
  }
}

// Supabase initializes its auth storage as soon as the client is created.
// Tests and other non-browser runtimes have no window/localStorage, so use
// process-local memory there instead of allowing auth initialization to crash.
const memoryAuthStorage = new Map<string, string>();

const desktopSecureAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    if (isDesktopRuntime()) {
      const invoke = getBrowserWindow()?.__TAURI__?.core?.invoke;
      if (!invoke) throw new Error('The Windows secure credential service is unavailable.');
      const secureValue = await invoke<string | null>('read_auth_storage', { key });
      if (secureValue !== null) return secureValue;
      const browserStorage = getBrowserLocalStorage();
      const legacyValue = browserStorage?.getItem(key) ?? null;
      if (legacyValue !== null) {
        await invoke('save_auth_storage', { key, value: legacyValue });
        browserStorage?.removeItem(key);
        return legacyValue;
      }
      return null;
    }
    return getBrowserLocalStorage()?.getItem(key) ?? memoryAuthStorage.get(key) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (isDesktopRuntime()) {
      const invoke = getBrowserWindow()?.__TAURI__?.core?.invoke;
      if (!invoke) throw new Error('The Windows secure credential service is unavailable.');
      await invoke('save_auth_storage', { key, value });
      return;
    }
    const browserStorage = getBrowserLocalStorage();
    if (browserStorage) browserStorage.setItem(key, value);
    else memoryAuthStorage.set(key, value);
  },
  async removeItem(key: string): Promise<void> {
    if (isDesktopRuntime()) {
      const invoke = getBrowserWindow()?.__TAURI__?.core?.invoke;
      if (!invoke) throw new Error('The Windows secure credential service is unavailable.');
      await invoke('clear_auth_storage', { key });
      getBrowserLocalStorage()?.removeItem(key);
      return;
    }
    getBrowserLocalStorage()?.removeItem(key);
    memoryAuthStorage.delete(key);
  },
};

export const supabase = url && anonKey
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: desktopSecureAuthStorage,
      },
    })
  : null;

export type WorkspaceUser = { userId: string; name?: string; email?: string; picture?: string; invitedProjectId?: string; offlineMode?: boolean; lastOnlineValidation?: string };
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

function isDesktopRuntime(): boolean {
  return typeof window !== 'undefined'
    && (window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window);
}

type OfflineIdentity = WorkspaceUser & {
  version: 1;
  deviceId: string;
  lastOnlineValidation: string;
  offlineUntil: number | null;
};

async function assertDesktopDeviceNotRevoked(): Promise<void> {
  const reason = await readDeviceRevocation();
  if (reason) throw new Error(`This RayanAqua device has been revoked (${reason}). Contact the project owner or RayanAqua administrator.`);
}

async function readDeviceRevocation(): Promise<string | null> {
  if (!isDesktopRuntime() || !window.__TAURI__?.core?.invoke) return null;
  return window.__TAURI__.core.invoke<string | null>('read_device_revocation');
}

async function deviceControl(action: 'issue-ticket' | 'activate' | 'check', payload: Record<string, unknown>, accessToken?: string): Promise<any> {
  if (!url || !anonKey) throw new Error('Desktop account service is not configured for this release channel.');
  const response = await fetch(`${url.replace(/\/$/, '')}/functions/v1/desktop-device-control`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof result.error === 'string' ? result.error : `Device access check failed (${response.status}).`;
    if (response.status >= 500) throw Object.assign(new Error(message), { name: 'AuthRetryableFetchError' });
    throw new Error(message);
  }
  return result;
}

let deviceMonitorStarted = false;

async function validateOrActivateDesktopDevice(userId: string): Promise<void> {
  if (!isDesktopRuntime() || !window.__TAURI__?.core?.invoke || !supabase) return;
  const invoke = window.__TAURI__.core.invoke;
  const revoked = await readDeviceRevocation();
  const sessionResult = await supabase.auth.getSession();
  const session = sessionResult.data.session;
  if (!session?.access_token || session.user.id !== userId) throw new Error('A valid online account session is required to validate this device.');

  let credentials: { userId: string; deviceId: string; deviceSecret: string } | null =
    await invoke<{ userId: string; deviceId: string; deviceSecret: string } | null>('read_device_credentials');

  if (credentials && credentials.userId !== userId) {
    await invoke('clear_device_credentials');
    credentials = null;
  }

  if (revoked && credentials) {
    const recovery = await deviceControl('check', credentials);
    if (recovery.allowed === true && recovery.userId === userId) {
      await invoke('clear_device_revocation');
    } else {
      const reason = String(recovery.reason ?? revoked);
      throw new Error(`This RayanAqua device remains revoked (${reason}). Contact the project owner or RayanAqua administrator.`);
    }
  }

  if (!credentials) {
    const ticket = await deviceControl('issue-ticket', {}, session.access_token);
    const random = new Uint8Array(32);
    crypto.getRandomValues(random);
    const deviceSecret = Array.from(random, value => value.toString(16).padStart(2, '0')).join('');
    credentials = { userId, deviceId: crypto.randomUUID(), deviceSecret };
    await deviceControl('activate', { ticket: ticket.ticket, deviceId: credentials.deviceId, deviceSecret });
    await invoke('save_device_credentials', { credentials });
    if (revoked) await invoke('clear_device_revocation');
  } else {
    const result = await deviceControl('check', credentials);
    if (result.revoked === true || result.allowed !== true || result.userId !== userId) {
      const reason = String(result.reason ?? 'access_revoked');
      await invoke('mark_device_revoked', { reason });
      await clearOfflineIdentity();
      throw new Error(`This RayanAqua device has been revoked (${reason}). Contact the project owner or RayanAqua administrator.`);
    }
  }

  if (!deviceMonitorStarted) {
    await invoke('start_device_monitor', { serviceUrl: url, anonKey });
    deviceMonitorStarted = true;
  }
}

async function readOfflineIdentity(): Promise<WorkspaceUser | null> {
  if (!isDesktopRuntime() || !window.__TAURI__?.core?.invoke) return null;
  try {
    const revoked = await readDeviceRevocation();
    if (revoked) return null;
    const stored = await window.__TAURI__.core.invoke<string | null>('read_offline_grant');
    if (!stored) return null;
    const identity = JSON.parse(stored) as OfflineIdentity;
    if (identity.version !== 1 || !identity.userId || !identity.deviceId
      || (identity.offlineUntil !== null && (!Number.isFinite(identity.offlineUntil) || identity.offlineUntil <= Date.now()))) {
      await window.__TAURI__.core.invoke('clear_offline_grant').catch(() => undefined);
      return null;
    }
    return {
      userId: identity.userId,
      email: identity.email,
      name: identity.name,
      picture: identity.picture,
      invitedProjectId: identity.invitedProjectId,
      offlineMode: true,
      lastOnlineValidation: identity.lastOnlineValidation,
    };
  } catch {
    return null;
  }
}

async function saveOfflineIdentity(user: WorkspaceUser): Promise<void> {
  if (!isDesktopRuntime() || !window.__TAURI__?.core?.invoke) return;
  let deviceId: string = crypto.randomUUID();
  try {
    const stored = await window.__TAURI__.core.invoke<string | null>('read_offline_grant');
    if (stored) {
      const previous = JSON.parse(stored) as Partial<OfflineIdentity>;
      if (typeof previous.deviceId === 'string' && previous.deviceId) deviceId = previous.deviceId;
    }
  } catch {
    // A fresh device identity is created if no previous protected record exists.
  }
  const identity: OfflineIdentity = {
    ...user,
    version: 1,
    deviceId,
    lastOnlineValidation: new Date().toISOString(),
    offlineUntil: null,
  };
  await window.__TAURI__.core.invoke('save_offline_grant', { grant: JSON.stringify(identity) });
}

async function clearOfflineIdentity(): Promise<void> {
  if (isDesktopRuntime() && window.__TAURI__?.core?.invoke) {
    await window.__TAURI__.core.invoke('clear_offline_grant').catch(() => undefined);
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(Object.assign(new Error(message), { name: 'AuthRetryableFetchError' })), timeoutMs);
    promise.then(
      value => { window.clearTimeout(timer); resolve(value); },
      error => { window.clearTimeout(timer); reject(error); },
    );
  });
}

function isNetworkFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== 'object') return false;
  const value = error as { name?: unknown; message?: unknown; code?: unknown };
  const name = typeof value.name === 'string' ? value.name.toLowerCase() : '';
  const message = typeof value.message === 'string' ? value.message.toLowerCase() : '';
  const code = typeof value.code === 'string' ? value.code.toLowerCase() : '';
  return name.includes('retryablefetch') || code === 'fetch_error'
    || /network|fetch failed|failed to fetch|load failed|offline/i.test(message);
}

export const auth = {
  async getUser(options: { skipDeviceValidation?: boolean } = {}): Promise<WorkspaceUser | null> {
    if (!supabase) {
      const offline = await readOfflineIdentity();
      if (offline) return offline;
      throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    }
    if (isDesktopRuntime() && !navigator.onLine) {
      const offline = await readOfflineIdentity();
      if (offline) return offline;
    }
    let onlineUserId: string | null = null;
    try {
      const onlineUserRequest = supabase.auth.getUser();
      const { data, error } = await (isDesktopRuntime()
        ? withTimeout(onlineUserRequest, 5000, 'The online identity check timed out.')
        : onlineUserRequest);
      onlineUserId = data.user?.id ?? null;
      if (!error || error.name === 'AuthSessionMissingError') {
        const user = asWorkspaceUser(data.user);
        if (user) {
          if (!options.skipDeviceValidation) {
            await validateOrActivateDesktopDevice(user.userId);
            await saveOfflineIdentity(user).catch(() => undefined);
          }
          return user;
        }
        if (isDesktopRuntime()) return await readOfflineIdentity();
        return null;
      }
      if (isInvalidRefreshToken(error)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        await clearOfflineIdentity();
        return null;
      }
      if (isDesktopRuntime() && isNetworkFailure(error)) {
        const offline = await readOfflineIdentity();
        if (offline && (!onlineUserId || offline.userId === onlineUserId)) return offline;
      }
      throw error;
    } catch (error) {
      if (isDesktopRuntime() && isNetworkFailure(error)) {
        const offline = await readOfflineIdentity();
        if (offline && (!onlineUserId || offline.userId === onlineUserId)) return offline;
      }
      throw error;
    }
  },
  async signInWithPassword(email: string, password: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const request = supabase.auth.signInWithPassword({ email, password });
    const { error } = await (isDesktopRuntime()
      ? withTimeout(request, 15000, 'Sign-in is taking too long. Check your internet connection and try again.')
      : request);
    if (error) throw error;
  },
  async signUpWithPassword(email: string, password: string, profile: { fullName: string; securityQuestionId: string; securityAnswer: string; company?: string; phone?: string }): Promise<boolean> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const request = supabase.functions.invoke('public-registration', {
      body: {
        email: email.trim(),
        password,
        fullName: profile.fullName.trim(),
        securityQuestionId: profile.securityQuestionId,
        securityAnswer: profile.securityAnswer.trim(),
        company: profile.company?.trim() || '',
        phone: profile.phone?.trim() || '',
      },
    });
    const { error: registrationError } = await withTimeout(
      request,
      20000,
      'Account creation is taking too long. Check your internet connection and try again.',
    );
    if (registrationError) {
      const registrationStatus = (registrationError as { context?: { status?: number } }).context?.status;
      if (registrationStatus === 409) {
        throw new Error("An account could not be created with those details. If you already registered, sign in instead.");
      }
      throw registrationError;
    }

    const signInRequest = supabase.auth.signInWithPassword({ email: email.trim(), password });
    const { error: signInError } = await withTimeout(
      signInRequest,
      15000,
      'Your account was created, but sign-in did not complete. Sign in with the email and password you just registered.',
    );
    if (signInError) throw signInError;
    return false;
  },
  async hasRecoverySession(): Promise<boolean> {
    if (!supabase) return false;
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return Boolean(data.session);
  },
  async requestSecurityQuestionRecovery(email: string, questionId: string, answer: string): Promise<string> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const { data, error } = await supabase.functions.invoke('password-recovery', {
      body: { email: email.trim(), questionId, answer: answer.trim() },
    });
    if (error) throw error;
    if (typeof data?.actionLink !== 'string' || !data.actionLink.startsWith('https://')) {
      throw new Error(data?.message || 'Those details could not be verified. Use email recovery instead.');
    }
    return data.actionLink;
  },
  async sendPasswordRecoveryEmail(email: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${authRedirectUrl.replace(/\/$/, '')}/?recovery=1`,
    });
    if (error) throw error;
  },
  async updateRecoveryPassword(password: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) throw new Error('Your recovery link is missing or has expired. Request a new recovery link.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    await supabase.auth.signOut({ scope: 'local' });
  },
  async setPassword(password: string): Promise<void> {
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const request = supabase.auth.updateUser({ password });
    const { error } = await (isDesktopRuntime()
      ? withTimeout(request, 15000, 'Password setup is taking too long. Check your internet connection and try again.')
      : request);
    if (error) throw error;
  },
  async signInWithGoogle(): Promise<void> {
    if (isDesktopRuntime()) throw new Error('For the Windows desktop app, sign in with the email and password you set after accepting your invitation. Google sign-in is currently available in the browser workspace.');
    if (!supabase) throw new Error('Authentication is not configured. Set the Supabase public URL and anon key.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
  },
  async signOut(): Promise<void> {
    await clearOfflineIdentity();
    if (!supabase) return;
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
  },
};

type ApiResponse<T = any> = { data: T };
async function request<T = any>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const isDesktop = window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window;
  const isInvitationActivation = isDesktop && /^\/api\/projects\/[^/]+\/members$/.test(path);
  if (isDesktop && !isInvitationActivation) await assertDesktopDeviceNotRevoked();
  const offlineIdentity = isDesktop ? await readOfflineIdentity() : null;
  const localGisPaths: Record<string, string> = {
    '/api/gis/import': '/gis/import',
    '/api/gis/export': '/gis/export',
    '/api/gis/crs/transform': '/crs/transform',
  };
  if (isDesktop && method === 'POST' && localGisPaths[path] && window.__TAURI__?.core?.invoke) {
    const sessionResult = supabase && navigator.onLine ? await withTimeout(supabase.auth.getSession(), 5000, 'The online session check timed out.').catch(() => null) : null;
    const userId = sessionResult?.data.session?.user.id ?? offlineIdentity?.userId;
    const projectId = String((body as { projectId?: unknown } | undefined)?.projectId ?? '');
    if (!userId) throw new Error('A valid offline desktop session is required for local GIS processing.');
    if (!projectId) throw new Error('Select a project before running local GIS processing.');
    await assertLocalProjectWriteAccess(userId, projectId);
    const localBody = { ...(body as Record<string, unknown>), userId };
    const result = await window.__TAURI__.core.invoke<string>('gis_runtime_request', {
      path: localGisPaths[path],
      method,
      body: JSON.stringify(localBody),
    });
    return { data: JSON.parse(result) as T };
  }
  if (isDesktop && method === 'GET' && path === '/api/gis/status' && window.__TAURI__?.core?.invoke) {
    const report = await window.__TAURI__.core.invoke<string>('gis_runtime_health');
    const health = JSON.parse(report) as { status?: string; available?: boolean; error?: string; qgisVersion?: string; gdalVersion?: string };
    const available = health.available === true || health.status === 'ok';
    return { data: { configured: available, connected: available, projectReady: available, local: true, wmsLayers: [], wfsLayers: [], message: available ? 'Local PyQGIS processing engine is ready.' : (health.error ?? 'Local PyQGIS runtime is unavailable.'), ...health, available } as T };
  }
  const terrainMatch = path.match(/^\/api\/projects\/([^/]+)\/gis-terrain\/(outputs|status|grid|least-cost|profile|compare|contours|slope|analyze)$/);
  if (isDesktop && terrainMatch && window.__TAURI__?.core?.invoke) {
    const sessionResult = supabase ? await supabase.auth.getSession().catch(() => null) : null;
    const userId = sessionResult?.data.session?.user.id ?? offlineIdentity?.userId;
    const projectId = decodeURIComponent(terrainMatch[1]);
    const operation = terrainMatch[2];
    if (!userId) throw new Error('A valid offline desktop session is required for local terrain processing.');
    if (method === 'POST' && operation !== 'status') await assertLocalProjectWriteAccess(userId, projectId);
    const localPath = method === 'GET'
      ? `/terrain/outputs?userId=${encodeURIComponent(userId)}&projectId=${encodeURIComponent(projectId)}`
      : `/terrain/${operation}`;
    const localBody = method === 'GET' ? '' : JSON.stringify({ ...(body as Record<string, unknown>), userId, projectId });
    const result = await window.__TAURI__.core.invoke<string>('gis_runtime_request', {
      path: localPath,
      method,
      body: localBody,
    });
    return { data: JSON.parse(result) as T };
  }
  if (!supabase) {
    if (offlineIdentity) return handleLocalWorkspaceRequest<T>(offlineIdentity.userId, method, path, body);
    throw new Error('Backend is not configured. Set the Supabase public URL and anon key.');
  }
  let session: Session | null = null;
  try {
    const sessionResult = isDesktop
      ? await withTimeout(supabase.auth.getSession(), 5000, 'The online session check timed out.')
      : await supabase.auth.getSession();
    session = sessionResult.data.session;
  } catch (error) {
    if (offlineIdentity && isDesktop && isNetworkFailure(error)) {
      return handleLocalWorkspaceRequest<T>(offlineIdentity.userId, method, path, body);
    }
    throw error;
  }
  if (!session?.access_token) {
    if (offlineIdentity) return handleLocalWorkspaceRequest<T>(offlineIdentity.userId, method, path, body);
    throw new Error('Your sign-in session has expired. Please sign in again.');
  }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: anonKey!, 'x-supabase-url': url! };
  let outgoingBody = body;
  if (isDesktop && body && typeof body === 'object' && method === 'POST') {
    const documentMatch = path.match(/^\/api\/projects\/([^/]+)\/docs\/([^/]+)$/);
    if (documentMatch) {
      const projectId = decodeURIComponent(documentMatch[1]);
      const kind = decodeURIComponent(documentMatch[2]);
      const cached = await readLocalRecord<{ data: unknown; version: number }>(`${session.user.id}:doc:${projectId}:${kind}`).catch(() => null);
      outgoingBody = { ...(body as Record<string, unknown>), expectedVersion: cached?.version ?? 0 };
    }
  }
  if (isDesktop && body && typeof body === 'object' && method === 'PUT') {
    const draftMatch = path.match(/^\/api\/projects\/([^/]+)\/gis-drafts\/([^/]+)$/);
    if (draftMatch) {
      const projectId = decodeURIComponent(draftMatch[1]);
      const draftId = decodeURIComponent(draftMatch[2]);
      const drafts = await readLocalRecord<any[]>(`${session.user.id}:gis-drafts:${projectId}:all`).catch(() => null) ?? [];
      const cachedDraft = drafts.find(item => item.draftId === draftId || item.id === draftId);
      if (!cachedDraft) throw new Error('This GIS draft is not cached on this device. Open it online once before editing.');
      outgoingBody = { ...(body as Record<string, unknown>), expectedVersion: Number(cachedDraft.version ?? 0) };
    }
  }
  const controller = isDesktop ? new AbortController() : null;
  const requestTimeout = controller ? window.setTimeout(() => controller.abort(), 10000) : undefined;
  try {
    const response = await fetch(resolveApiUrl(path), {
      method,
      headers,
      ...(outgoingBody === undefined ? {} : { body: JSON.stringify(outgoingBody) }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const conflictPath = /^\/api\/projects\/[^/]+\/docs\/[^/]+$/.test(path)
        || /^\/api\/projects\/[^/]+\/gis-drafts\/[^/]+$/.test(path);
      if (response.status === 409 && isDesktop && conflictPath) {
        await handleLocalWorkspaceRequest(session.user.id, method, path, body);
        const message = typeof payload.error === 'string' ? payload.error : 'The cloud record changed on another device.';
        throw new Error(`${message} Your edit has been preserved in this device’s local workspace and remains pending reconciliation.`);
      }
      throw new Error(typeof payload.error === 'string' ? payload.error : `Request failed (${response.status}).`);
    }
    // Mirror successful reads into the device workspace so previously opened projects
    // and engineering documents remain available when the connection is lost.
    if (window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window) {
      await cacheCloudWorkspaceResponse(session.user.id, method, path, payload, body).catch(() => undefined);
    }
    return { data: payload as T };
  } catch (error) {
    const isNetworkFailure = error instanceof TypeError
      || (error instanceof Error && (error.name === 'AbortError' || /network|fetch failed|failed to fetch|load failed/i.test(error.message)));
    if (!isDesktop || !isNetworkFailure) throw error;
    const userId = session.user.id || offlineIdentity?.userId;
    if (!userId) throw error;
    return handleLocalWorkspaceRequest<T>(userId, method, path, body);
  } finally {
    if (requestTimeout !== undefined) window.clearTimeout(requestTimeout);
  }
}

async function reconcileAlreadyAppliedMutation(
  mutation: Awaited<ReturnType<typeof listPendingLocalMutations>>[number],
  headers: Record<string, string>,
): Promise<boolean> {
  const path = mutation.path.split('?')[0];
  let readPath: string | null = null;
  if ((mutation.method === 'POST' || mutation.method === 'PUT') && /^\/api\/projects\/[^/]+\/docs\/[^/]+$/.test(path)) {
    readPath = path;
  } else if (mutation.method === 'PUT') {
    const match = path.match(/^\/api\/projects\/([^/]+)\/gis-drafts\/[^/]+$/);
    if (match) readPath = '/api/projects/' + match[1] + '/gis-drafts';
  }
  if (!readPath) return false;
  const response = await fetch(resolveApiUrl(readPath), { method: 'GET', headers });
  if (!response.ok) return false;
  const payload = await response.json().catch(() => null);
  return matchesAlreadyAppliedLocalMutation(mutation, payload);
}

async function performPendingLocalSync(): Promise<{ synced: number; pending: number; error?: string }> {
  const isDesktop = typeof window !== 'undefined'
    && (window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window);
  if (!isDesktop || !supabase) return { synced: 0, pending: 0 };
  await assertDesktopDeviceNotRevoked();
  const sessionResult = await withTimeout(
    supabase.auth.getSession(),
    5000,
    'The desktop session check timed out; pending changes remain safely stored on this device.',
  );
  const session = sessionResult.data.session;
  if (!session?.access_token) return { synced: 0, pending: 0 };
  const pending = await listPendingLocalMutations(session.user.id);
  let synced = 0;
  let lastError: string | undefined;
  for (const mutation of pending) {
    if (mutation.id === undefined) continue;
    try {
      const requestHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        apikey: anonKey!,
        'x-supabase-url': url!,
        'x-rayanaqua-mutation-id': String(mutation.id),
      };
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      let response: Response;
      try {
        response = await fetch(resolveApiUrl(mutation.path), {
          method: mutation.method,
          headers: requestHeaders,
          ...(mutation.body === undefined ? {} : { body: JSON.stringify(mutation.body) }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }
      if (!response.ok && !(mutation.method === 'DELETE' && response.status === 404)) {
        if (response.status === 409 && await reconcileAlreadyAppliedMutation(mutation, requestHeaders)) {
          await removePendingLocalMutation(mutation.id);
          synced += 1;
          continue;
        }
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

let pendingLocalSync: Promise<{ synced: number; pending: number; error?: string }> | null = null;

export function syncPendingLocalChanges(): Promise<{ synced: number; pending: number; error?: string }> {
  if (pendingLocalSync) return pendingLocalSync;
  pendingLocalSync = performPendingLocalSync().finally(() => { pendingLocalSync = null; });
  return pendingLocalSync;
}

async function downloadFile(path: string): Promise<{ blob: Blob; filename: string }> {
  const isDesktop = isDesktopRuntime();
  if (isDesktop) await assertDesktopDeviceNotRevoked();
  const outputMatch = path.match(/^\/api\/projects\/([^/]+)\/gis-terrain\/outputs\/([^/]+)$/);
  if (isDesktop && outputMatch && window.__TAURI__?.core?.invoke) {
    const sessionResult = supabase ? await supabase.auth.getSession().catch(() => null) : null;
    const userId = sessionResult?.data.session?.user.id ?? (await readOfflineIdentity())?.userId;
    if (!userId) throw new Error('A valid offline desktop session is required to download this terrain output.');
    const projectId = decodeURIComponent(outputMatch[1]);
    const outputId = decodeURIComponent(outputMatch[2]);
    const localPath = `/terrain/outputs/${outputId}?userId=${encodeURIComponent(userId)}&projectId=${encodeURIComponent(projectId)}`;
    const result = await window.__TAURI__.core.invoke<string>('gis_runtime_download', { path: localPath });
    const payload = JSON.parse(result) as { fileBase64: string; filename: string; mimeType: string };
    const binary = atob(payload.fileBase64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return { blob: new Blob([bytes], { type: payload.mimeType }), filename: payload.filename };
  }
  if (!supabase) throw new Error('Backend is not configured. Set the Supabase public URL and anon key.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Your sign-in session has expired. Please sign in again.');
  const response = await fetch(resolveApiUrl(path), { headers: { Authorization: `Bearer ${session.access_token}`, apikey: anonKey!, 'x-supabase-url': url! } });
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
