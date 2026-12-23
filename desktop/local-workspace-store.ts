export type LocalProject = {
  id: string;
  title: string;
  location: string;
  projectType: string;
  client: string;
  status: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  accessRole?: 'owner' | 'editor' | 'viewer';
};

type StoredRecord<T = unknown> = { key: string; value: T; updatedAt: string };
export type PendingLocalMutation = { id?: number; userId: string; method: string; path: string; body?: unknown; createdAt: string };

// Rebuild the desktop binary after update-signing key configuration changes.
const DB_NAME = 'rayanaqua-local-workspace';
const DB_VERSION = 1;
const RECORDS = 'records';
const OUTBOX = 'outbox';

let persistenceRequested = false;

function requestPersistentStorage(): void {
  if (persistenceRequested || typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  persistenceRequested = true;
  void navigator.storage.persist().catch(() => false);
}

function openDatabase(): Promise<IDBDatabase> {
  requestPersistentStorage();
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Local browser storage is unavailable on this device.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(OUTBOX)) {
        const store = db.createObjectStore(OUTBOX, { keyPath: 'id', autoIncrement: true });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local workspace storage.'));
  });
}

async function withStore<T>(name: string, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = work(tx.objectStore(name));
    let result: T | undefined;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error ?? new Error('Local workspace storage operation failed.'));
    tx.oncomplete = () => {
      db.close();
      resolve(result as T);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Local workspace transaction failed.'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Local workspace transaction was aborted.'));
    };
  });
}

const keyFor = (userId: string, kind: string, id: string) => `${userId}:${kind}:${id}`;
const now = () => new Date().toISOString();

export async function readLocalRecord<T>(key: string): Promise<T | null> {
  const row = await withStore<StoredRecord<T> | undefined>(RECORDS, 'readonly', store => store.get(key));
  return row?.value ?? null;
}

export async function writeLocalRecord<T>(key: string, value: T): Promise<void> {
  await withStore<IDBValidKey>(RECORDS, 'readwrite', store => store.put({ key, value, updatedAt: now() } satisfies StoredRecord<T>));
}

export async function listLocalRecords<T>(prefix: string): Promise<T[]> {
  const rows = await withStore<StoredRecord[]>(RECORDS, 'readonly', store => store.getAll());
  return rows.filter(row => row.key.startsWith(prefix)).map(row => row.value as T);
}

export async function deleteLocalRecord(key: string): Promise<void> {
  await withStore<undefined>(RECORDS, 'readwrite', store => store.delete(key));
}

export async function queueLocalMutation(entry: Omit<PendingLocalMutation, 'id' | 'createdAt'>): Promise<void> {
  await withStore<IDBValidKey>(OUTBOX, 'readwrite', store => store.add({ ...entry, createdAt: now() }));
}

export async function handleLocalWorkspaceRequest<T>(
  userId: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ data: T }> {
  const normalized = path.split('?')[0].replace(/\/$/, '');
  if (normalized === '/api/gis/ogc/features' && method === 'POST') {
    const input = (body ?? {}) as { projectId?: string; typeName?: string };
    const projectId = String(input.projectId ?? '');
    const typeName = String(input.typeName ?? '');
    if (!projectId || !typeName) throw new Error('A project and WFS layer are required for offline lookup.');
    const cached = await readLocalRecord<T>(keyFor(userId, `ogc:${projectId}`, typeName));
    if (!cached) throw new Error('This QGIS WFS layer has not been cached on this device. Connect once and import it before working offline.');
    return { data: cached };
  }
  const projectCollection = normalized === '/api/projects';
  if (projectCollection && method === 'GET') {
    const projects = await readLocalRecord<LocalProject[]>(keyFor(userId, 'projects', 'all')) ?? [];
    return { data: { projects } as T };
  }
  if (projectCollection && method === 'POST') {
    const input = (body ?? {}) as Partial<LocalProject>;
    const timestamp = now();
    const project: LocalProject = {
      id: crypto.randomUUID(),
      title: String(input.title ?? 'Untitled project'),
      location: String(input.location ?? ''),
      projectType: String(input.projectType ?? 'Water supply'),
      client: String(input.client ?? ''),
      status: String(input.status ?? 'Planning'),
      description: String(input.description ?? ''),
      createdAt: timestamp,
      updatedAt: timestamp,
      accessRole: 'owner',
    };
    const projects = await readLocalRecord<LocalProject[]>(keyFor(userId, 'projects', 'all')) ?? [];
    await writeLocalRecord(keyFor(userId, 'projects', 'all'), [project, ...projects]);
    await queueLocalMutation({ userId, method, path, body: { ...input, id: project.id } });
    return { data: { project } as T };
  }

  const projectMatch = normalized.match(/^\/api\/projects\/([^/]+)(?:\/(.*))?$/);
  if (projectMatch) {
    const [, projectId, suffix = ''] = projectMatch;
    const projectsKey = keyFor(userId, 'projects', 'all');
    const projects = await readLocalRecord<LocalProject[]>(projectsKey) ?? [];
    const project = projects.find(item => item.id === decodeURIComponent(projectId));
    if (!project && suffix !== 'gis/status') throw new Error('This project is not available in this device’s local workspace.');

    if (!suffix && method === 'PUT') {
      if (project!.accessRole === 'viewer') throw new Error('View-only project members cannot change project settings.');
      const updated = { ...project!, ...(body as Partial<LocalProject>), updatedAt: now() };
      await writeLocalRecord(projectsKey, projects.map(item => item.id === updated.id ? updated : item));
      await queueLocalMutation({ userId, method, path, body });
      return { data: { project: updated } as T };
    }
    if (!suffix && method === 'DELETE') {
      if (project!.accessRole !== 'owner') throw new Error('Only the project owner can delete this project.');
      await writeLocalRecord(projectsKey, projects.filter(item => item.id !== decodeURIComponent(projectId)));
      await queueLocalMutation({ userId, method, path });
      return { data: { success: true } as T };
    }

    const docsMatch = suffix.match(/^docs\/([^/]+)$/);
    if (docsMatch && method === 'GET') {
      const doc = await readLocalRecord<{ data: unknown; version: number }>(keyFor(userId, `doc:${projectId}`, docsMatch[1]));
      return { data: { document: doc } as T };
    }
    if (docsMatch && method === 'POST') {
      if (project!.accessRole === 'viewer') throw new Error('View-only project members cannot modify project documents.');
      const kind = docsMatch[1];
      const previous = await readLocalRecord<{ data: unknown; version: number }>(keyFor(userId, `doc:${projectId}`, kind));
      const expectedVersion = previous?.version ?? 0;
      const next = { data: (body as { data?: unknown } | undefined)?.data ?? body, version: expectedVersion + 1 };
      await writeLocalRecord(keyFor(userId, `doc:${projectId}`, kind), next);
      await queueLocalMutation({ userId, method, path, body: { ...(body as Record<string, unknown>), expectedVersion } });
      return { data: { document: next } as T };
    }
    if (suffix === 'gis-drafts' && method === 'GET') {
      const drafts = await readLocalRecord<unknown[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
      return { data: { drafts } as T };
    }
    if (suffix === 'gis-drafts' && method === 'POST') {
      if (project!.accessRole === 'viewer') throw new Error('View-only project members cannot create GIS drafts.');
      const input = (body ?? {}) as { id?: string; name?: string; data?: unknown };
      const draftId = input.id ?? crypto.randomUUID();
      const timestamp = now();
      const draft = {
        ...(input.data && typeof input.data === 'object' ? input.data as Record<string, unknown> : {}),
        id: draftId, draftId, ownerUserId: userId, projectId, kind: 'gis-draft',
        name: String(input.name ?? 'Untitled GIS draft'), version: 1,
        createdAt: timestamp, updatedAt: timestamp, data: input.data,
      };
      const drafts = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
      const next = [draft, ...drafts.filter(item => item.draftId !== draftId)];
      await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), next);
      await queueLocalMutation({ userId, method, path, body: { ...input, id: draftId } });
      return { data: { draft, drafts: next } as T };
    }
    const draftMatch = suffix.match(/^gis-drafts\/([^/]+)$/);
    if (draftMatch && method === 'DELETE') {
      if (project!.accessRole === 'viewer') throw new Error('View-only project members cannot delete GIS drafts.');
      const draftId = decodeURIComponent(draftMatch[1]);
      const drafts = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
      await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), drafts.filter(item => item.draftId !== draftId && item.id !== draftId));
      await queueLocalMutation({ userId, method, path });
      return { data: { deleted: true, draftId } as T };
    }
    if (draftMatch && method === 'PUT') {
      if (project!.accessRole === 'viewer') throw new Error('View-only project members cannot edit GIS drafts.');
      const draftId = decodeURIComponent(draftMatch[1]);
      const drafts = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
      const existingDraft = drafts.find(item => item.draftId === draftId || item.id === draftId);
      if (!existingDraft) throw new Error('This GIS draft is not cached on this device. Open it online once before editing offline.');
      const expectedVersion = Number(existingDraft.version ?? 0);
      const updated = drafts.map(item => item.draftId === draftId || item.id === draftId
        ? { ...item, ...(body as object), data: (body as { data?: unknown }).data ?? item.data, version: expectedVersion + 1, updatedAt: now() }
        : item);
      await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), updated);
      await queueLocalMutation({ userId, method, path, body: { ...(body as Record<string, unknown>), expectedVersion } });
      return { data: { draft: updated.find(item => item.draftId === draftId || item.id === draftId) } as T };
    }
  }

  throw new Error(`The ${method} ${normalized} operation is not yet supported by local desktop storage.`);
}

export async function cacheCloudWorkspaceResponse(userId: string, method: string, path: string, data: unknown, body?: unknown): Promise<void> {
  const normalized = path.split('?')[0].replace(/\/$/, '');
  if (normalized === '/api/gis/ogc/features' && method === 'POST' && data && typeof data === 'object') {
    const input = (body ?? {}) as { projectId?: string; typeName?: string };
    if (input.projectId && input.typeName) {
      await writeLocalRecord(keyFor(userId, `ogc:${input.projectId}`, input.typeName), data);
    }
    return;
  }
  const projectsKey = keyFor(userId, 'projects', 'all');
  if (normalized === '/api/projects') {
    const current = await readLocalRecord<LocalProject[]>(projectsKey) ?? [];
    if (method === 'GET' && data && typeof data === 'object' && Array.isArray((data as { projects?: unknown }).projects)) {
      await writeLocalRecord(projectsKey, (data as { projects: LocalProject[] }).projects);
    } else if (method === 'POST' && data && typeof data === 'object' && (data as { project?: LocalProject }).project) {
      const project = (data as { project: LocalProject }).project;
      await writeLocalRecord(projectsKey, [project, ...current.filter(item => item.id !== project.id)]);
    }
    return;
  }
  const match = normalized.match(/^\/api\/projects\/([^/]+)(?:\/(.*))?$/);
  if (!match) return;
  const [, rawProjectId, suffix = ''] = match;
  const projectId = decodeURIComponent(rawProjectId);
  if (!suffix && method === 'DELETE') {
    await writeLocalRecord(projectsKey, (await readLocalRecord<LocalProject[]>(projectsKey) ?? []).filter(item => item.id !== projectId));
    return;
  }
  if (!suffix && method === 'PUT' && data && typeof data === 'object' && (data as { project?: LocalProject }).project) {
    const project = (data as { project: LocalProject }).project;
    const projects = await readLocalRecord<LocalProject[]>(projectsKey) ?? [];
    await writeLocalRecord(projectsKey, projects.map(item => item.id === project.id ? project : item));
    return;
  }
  if (suffix === 'gis-drafts' && method === 'GET' && data && typeof data === 'object' && Array.isArray((data as { drafts?: unknown }).drafts)) {
    await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), (data as { drafts: unknown[] }).drafts);
    return;
  }
  if (suffix === 'gis-drafts' && method === 'POST' && data && typeof data === 'object' && (data as { draft?: unknown }).draft) {
    const current = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
    const draft = (data as { draft: any }).draft;
    await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), [draft, ...current.filter(item => item.draftId !== draft.draftId)]);
    return;
  }
  const draftMatch = suffix.match(/^gis-drafts\/([^/]+)$/);
  if (draftMatch && method === 'DELETE') {
    const draftId = decodeURIComponent(draftMatch[1]);
    const current = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
    await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), current.filter(item => item.draftId !== draftId && item.id !== draftId));
    return;
  }
  if (draftMatch && method === 'PUT' && data && typeof data === 'object' && (data as { draft?: any }).draft) {
    const current = await readLocalRecord<any[]>(keyFor(userId, `gis-drafts:${projectId}`, 'all')) ?? [];
    const draft = (data as { draft: any }).draft;
    await writeLocalRecord(keyFor(userId, `gis-drafts:${projectId}`, 'all'), current.map(item => item.draftId === draft.draftId ? draft : item));
    return;
  }
  const docMatch = suffix.match(/^docs\/([^/]+)$/);
  if (docMatch && (method === 'GET' || method === 'POST') && data && typeof data === 'object') {
    const document = (data as { document?: { data: unknown; version: number } | null }).document;
    if (document) await writeLocalRecord(keyFor(userId, `doc:${projectId}`, docMatch[1]), document);
  }
}

export type LocalWorkspaceBackup = {
  format: 'rayanaqua-local-workspace-backup';
  version: 1;
  userId: string;
  createdAt: string;
  records: StoredRecord[];
  pendingMutations: PendingLocalMutation[];
  checksum: string;
};

export function assertBackupAccountScope(
  records: Array<{ key: string; value?: unknown }>,
  pendingMutations: Array<{ userId: string }>,
  expectedUserId: string,
): void {
  const prefix = `${expectedUserId}:`;
  if (records.some(record => {
    if (!record || typeof record.key !== 'string' || !record.key.startsWith(prefix)) return true;
    const value = record.value;
    return !!value && typeof value === 'object' && 'userId' in value
      && (value as { userId?: unknown }).userId !== expectedUserId;
  })) {
    throw new Error('The backup contains local records belonging to a different account. No local data was changed.');
  }
  if (pendingMutations.some(entry => !entry || entry.userId !== expectedUserId)) {
    throw new Error('The backup contains pending changes belonging to a different account. No local data was changed.');
  }
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function createLocalWorkspaceBackup(userId: string): Promise<string> {
  const [allRecords, allMutations] = await Promise.all([
    withStore<StoredRecord[]>(RECORDS, 'readonly', store => store.getAll()),
    withStore<PendingLocalMutation[]>(OUTBOX, 'readonly', store => store.getAll()),
  ]);
  const payload = {
    format: 'rayanaqua-local-workspace-backup' as const,
    version: 1 as const,
    userId,
    createdAt: now(),
    records: allRecords.filter(record => record.key.startsWith(`${userId}:`)),
    pendingMutations: allMutations.filter(entry => entry.userId === userId),
  };
  const checksum = await sha256(JSON.stringify(payload));
  return JSON.stringify({ ...payload, checksum }, null, 2);
}

export async function restoreLocalWorkspaceBackup(
  source: string,
  expectedUserId: string,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{ restoredRecords: number; restoredMutations: number }> {
  let backup: LocalWorkspaceBackup;
  try {
    backup = JSON.parse(source) as LocalWorkspaceBackup;
  } catch {
    throw new Error('The selected backup is not valid JSON.');
  }
  if (backup.format !== 'rayanaqua-local-workspace-backup' || backup.version !== 1) {
    throw new Error('This backup format or version is not supported by this desktop build.');
  }
  if (backup.userId !== expectedUserId) {
    throw new Error('This backup belongs to a different account. Sign in with the matching account before restoring it.');
  }
  const { checksum, ...payload } = backup;
  if (await sha256(JSON.stringify(payload)) !== checksum) {
    throw new Error('Backup integrity check failed. No local data was changed.');
  }
  if (!Array.isArray(backup.records) || !Array.isArray(backup.pendingMutations)) {
    throw new Error('The backup is missing required workspace data.');
  }
  assertBackupAccountScope(backup.records, backup.pendingMutations, expectedUserId);

  const [currentRecords, currentMutations] = await Promise.all([
    withStore<StoredRecord[]>(RECORDS, 'readonly', store => store.getAll()),
    withStore<PendingLocalMutation[]>(OUTBOX, 'readonly', store => store.getAll()),
  ]);
  const prefix = `${expectedUserId}:`;
  const existingKeys = new Set(currentRecords.filter(record => record.key.startsWith(prefix)).map(record => record.key));
  const recordsToWrite = mode === 'replace'
    ? backup.records
    : backup.records.filter(record => !existingKeys.has(record.key));
  const mutationsToWrite = mode === 'replace'
    ? backup.pendingMutations
    : backup.pendingMutations.filter(entry =>
      !currentMutations.some(current => current.userId === expectedUserId
        && current.method === entry.method && current.path === entry.path
        && current.createdAt === entry.createdAt)
    );

  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([RECORDS, OUTBOX], 'readwrite');
    const recordsStore = tx.objectStore(RECORDS);
    const outboxStore = tx.objectStore(OUTBOX);
    if (mode === 'replace') {
      for (const record of currentRecords) if (record.key.startsWith(prefix)) recordsStore.delete(record.key);
      for (const entry of currentMutations) if (entry.userId === expectedUserId && entry.id !== undefined) outboxStore.delete(entry.id);
    }
    for (const record of recordsToWrite) recordsStore.put(record);
    for (const entry of mutationsToWrite) {
      const { id: _oldId, ...withoutId } = entry;
      outboxStore.add(withoutId);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Backup restore transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Backup restore transaction was aborted.'));
  }).finally(() => db.close());

  return { restoredRecords: recordsToWrite.length, restoredMutations: mutationsToWrite.length };
}

export async function listPendingLocalMutations(userId: string): Promise<PendingLocalMutation[]> {
  const entries = await withStore<PendingLocalMutation[]>(OUTBOX, 'readonly', store => store.getAll());
  return entries.filter(entry => entry.userId === userId).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function removePendingLocalMutation(id: number): Promise<void> {
  await withStore<undefined>(OUTBOX, 'readwrite', store => store.delete(id));
}

export async function assertLocalProjectWriteAccess(userId: string, projectId: string): Promise<void> {
  const projects = await readLocalRecord<LocalProject[]>(keyFor(userId, 'projects', 'all')) ?? [];
  const project = projects.find(item => item.id === projectId);
  if (!project) throw new Error('Open this project online once before using its local GIS workspace.');
  if (project.accessRole === 'viewer') throw new Error('View-only project members cannot run GIS editing operations.');
}
