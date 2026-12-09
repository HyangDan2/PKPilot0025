import { AgentError } from '../agent/errors';

export const DB_NAME = 'runa';
export const DB_VERSION = 1;

export const STORES = {
  workspaces: 'workspaces',
  files: 'files',
  sessions: 'sessions',
  checkpoints: 'checkpoints',
  writes: 'writes',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function wrapError(error: unknown): AgentError {
  if (error instanceof AgentError) return error;
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'QuotaExceededError') {
    return new AgentError('storage_quota', 'Browser storage quota exceeded', { cause: error });
  }
  if (name === 'InvalidStateError' || name === 'SecurityError' || name === 'NotAllowedError') {
    return new AgentError('storage_unavailable', 'IndexedDB is blocked in this browser context', { cause: error });
  }
  return new AgentError('storage_unavailable', `IndexedDB error: ${(error as Error)?.message ?? String(error)}`, { cause: error });
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new AgentError('storage_unavailable', 'IndexedDB is not available in this browser'));
  }
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(wrapError(error));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.workspaces)) {
        db.createObjectStore(STORES.workspaces, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.files)) {
        const files = db.createObjectStore(STORES.files, { keyPath: ['workspaceId', 'path'] });
        files.createIndex('by_workspace', 'workspaceId');
      }
      if (!db.objectStoreNames.contains(STORES.sessions)) {
        const sessions = db.createObjectStore(STORES.sessions, { keyPath: 'id' });
        sessions.createIndex('by_workspace', 'workspaceId');
      }
      if (!db.objectStoreNames.contains(STORES.checkpoints)) {
        const checkpoints = db.createObjectStore(STORES.checkpoints, { keyPath: ['threadId', 'ns', 'checkpointId'] });
        checkpoints.createIndex('by_thread', 'threadId');
      }
      if (!db.objectStoreNames.contains(STORES.writes)) {
        const writes = db.createObjectStore(STORES.writes, { keyPath: ['threadId', 'ns', 'checkpointId', 'writeKey'] });
        writes.createIndex('by_thread', 'threadId');
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(wrapError(request.error));
    request.onblocked = () =>
      reject(new AgentError('storage_unavailable', 'IndexedDB upgrade is blocked by another open tab'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

export async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T> | T,
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(store, mode);
    } catch (error) {
      reject(wrapError(error));
      return;
    }
    const objectStore = tx.objectStore(store);
    let result: T;
    let failed = false;
    Promise.resolve(run(objectStore)).then(
      (value) => {
        result = value;
      },
      (error) => {
        failed = true;
        try {
          tx.abort();
        } catch {
          /* already aborted */
        }
        reject(wrapError(error));
      },
    );
    tx.oncomplete = () => {
      if (!failed) resolve(result);
    };
    tx.onerror = () => {
      if (!failed) reject(wrapError(tx.error));
    };
    tx.onabort = () => {
      if (!failed) reject(wrapError(tx.error ?? new Error('Transaction aborted')));
    };
  });
}

export async function idbGet<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  return withStore(store, 'readonly', (objectStore) => requestToPromise(objectStore.get(key)) as Promise<T | undefined>);
}

export async function idbGetAll<T>(store: string): Promise<T[]> {
  return withStore(store, 'readonly', (objectStore) => requestToPromise(objectStore.getAll()) as Promise<T[]>);
}

export async function idbGetAllByIndex<T>(store: string, index: string, key: IDBValidKey): Promise<T[]> {
  return withStore(store, 'readonly', (objectStore) => requestToPromise(objectStore.index(index).getAll(key)) as Promise<T[]>);
}

export async function idbPut<T>(store: string, value: T): Promise<T> {
  await withStore(store, 'readwrite', (objectStore) => requestToPromise(objectStore.put(value as unknown as never)));
  return value;
}

export async function idbAdd<T>(store: string, value: T): Promise<T> {
  await withStore(store, 'readwrite', (objectStore) => requestToPromise(objectStore.add(value as unknown as never)));
  return value;
}

export async function idbDelete(store: string, key: IDBValidKey): Promise<void> {
  await withStore(store, 'readwrite', (objectStore) => requestToPromise(objectStore.delete(key)));
}

export async function idbClear(store: string): Promise<void> {
  await withStore(store, 'readwrite', (objectStore) => requestToPromise(objectStore.clear()));
}

export async function idbCount(store: string): Promise<number> {
  return withStore(store, 'readonly', (objectStore) => requestToPromise(objectStore.count()));
}

export async function estimateStorage(): Promise<{ usage: number; quota: number; percent: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const estimate = await navigator.storage.estimate();
    const usage = estimate.usage ?? 0;
    const quota = estimate.quota ?? 0;
    return { usage, quota, percent: quota ? Math.round((usage / quota) * 100) : 0 };
  } catch {
    return null;
  }
}

/** Test helper: drop the cached connection (used between jsdom test cases). */
export function resetDatabaseCache(): void {
  dbPromise = null;
}
