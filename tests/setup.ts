import 'fake-indexeddb/auto';
import { TextDecoder, TextEncoder } from 'node:util';

if (!(globalThis as { TextEncoder?: unknown }).TextEncoder) {
  (globalThis as { TextEncoder?: unknown }).TextEncoder = TextEncoder;
  (globalThis as { TextDecoder?: unknown }).TextDecoder = TextDecoder;
}
import { afterEach, beforeEach } from 'vitest';
import { resetDatabaseCache } from '../src/storage/idb';
import { clearSecrets } from '../src/agent/redact';

beforeEach(async () => {
  const databases = await indexedDB.databases?.();
  await Promise.all(
    (databases ?? []).map(
      (info) =>
        new Promise<void>((resolve) => {
          if (!info.name) return resolve();
          const request = indexedDB.deleteDatabase(info.name);
          request.onsuccess = () => resolve();
          request.onerror = () => resolve();
          request.onblocked = () => resolve();
        }),
    ),
  );
  resetDatabaseCache();
  clearSecrets();
  localStorage.clear();
  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    // jsdom has no service worker; nothing to clear.
  }
});

afterEach(() => {
  clearSecrets();
});
