type LocalGisDraft = {
  key: string;
  projectId: string;
  draftId: string;
  name: string;
  data: any;
  updatedAt: string;
  storageMode: 'local';
};

const DB_NAME = 'rayanaqua-gis-workspace';
const STORE_NAME = 'drafts';
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser does not support local GIS storage.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('projectId', 'projectId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local GIS storage.'));
    request.onblocked = () => reject(new Error('Local GIS storage is busy in another tab. Close the other AquaCAD tab and retry.'));
  });
}

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, resolve: (value: T) => void, reject: (reason: Error) => void) => void): Promise<T> {
  return openDatabase().then(db => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    let result: T | undefined;
    let hasResult = false;
    let failed = false;
    const capture = (value: T) => { result = value; hasResult = true; };
    tx.oncomplete = () => {
      db.close();
      if (!failed && hasResult) resolve(result as T);
      else if (!failed) reject(new Error('Local GIS storage completed without a result.'));
    };
    tx.onerror = () => { failed = true; db.close(); reject(tx.error || new Error('Local GIS storage transaction failed.')); };
    tx.onabort = () => { failed = true; db.close(); reject(tx.error || new Error('Local GIS storage transaction was aborted.')); };
    try { run(tx.objectStore(STORE_NAME), capture, error => { failed = true; reject(error); }); }
    catch (error) { failed = true; reject(error instanceof Error ? error : new Error('Local GIS storage transaction failed.')); }
  }));
}

export async function saveLocalGisDraft(projectId: string, draftId: string, name: string, data: any): Promise<LocalGisDraft> {
  const row: LocalGisDraft = {
    key: projectId + ':' + draftId,
    projectId,
    draftId,
    name,
    data,
    updatedAt: new Date().toISOString(),
    storageMode: 'local',
  };
  await transact<void>('readwrite', (store, resolve, reject) => {
    const request = store.put(row);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('Could not save the local GIS backup. Check available browser storage.'));
  });
  return row;
}

export function getLocalGisDraft(projectId: string, draftId: string): Promise<LocalGisDraft | null> {
  return transact<LocalGisDraft | null>('readonly', (store, resolve, reject) => {
    const request = store.get(projectId + ':' + draftId);
    request.onsuccess = () => resolve((request.result as LocalGisDraft | undefined) || null);
    request.onerror = () => reject(request.error || new Error('Could not read the local GIS backup.'));
  });
}

export function listLocalGisDrafts(projectId: string): Promise<LocalGisDraft[]> {
  return transact<LocalGisDraft[]>('readonly', (store, resolve, reject) => {
    const request = store.index('projectId').getAll(projectId);
    request.onsuccess = () => resolve(((request.result || []) as LocalGisDraft[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    request.onerror = () => reject(request.error || new Error('Could not list local GIS backups.'));
  });
}

export function deleteLocalGisDraft(projectId: string, draftId: string): Promise<void> {
  return transact<void>('readwrite', (store, resolve, reject) => {
    const request = store.delete(projectId + ':' + draftId);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('Could not delete the local GIS backup.'));
  });
}
