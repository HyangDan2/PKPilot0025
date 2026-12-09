# Workspace and persistence specification

## IndexedDB schema

Database `runa`, version 1.

| Store | keyPath | Index | Record |
| --- | --- | --- | --- |
| `workspaces` | `id` | — | `{id, name, createdAt, updatedAt}` |
| `files` | `[workspaceId, path]` | `by_workspace` | `{workspaceId, path, kind, mime, size, content, updatedAt}` |
| `sessions` | `id` | `by_workspace` | `{id, workspaceId, title, threadId, messageCount, status, createdAt, updatedAt}` |
| `checkpoints` | `[threadId, ns, checkpointId]` | `by_thread` | checkpoint + `parentId`, `checkpointType`, `metadataType`, `createdAt` |
| `writes` | `[threadId, ns, checkpointId, writeKey]` | `by_thread` | `{channel, taskId, taskPath, idx, value, valueType}` |
| `meta` | `key` | — | app metadata |

`openDatabase` caches one connection and maps `SecurityError`,
`InvalidStateError`, `NotAllowedError` to `storage_unavailable`, and
`QuotaExceededError` to `storage_quota`.

## Files

- Paths are normalised: trim, collapse `//`, remove `./`, reject `..` segments,
  absolute paths, backslashes, control characters and empty strings.
- Folders are implicit; listing derives parent folders.
- Writes to an existing path require `overwrite: true`, which the tool layer maps
  to an approval.
- Text MIME types are stored as strings; others as `Blob`.
- Upload limit: 5 MB per file.

## ZIP format

Workspace export:

```
manifest.json          { format: "runa-workspace", version: 1, workspace: {name}, files: [{path, mime, size}] }
files/<path>           raw bytes
```

Full data export adds `data-manifest.json`, `workspaces.json`, `sessions.json`,
`checkpoints/<thread>/<id>.json`, `writes/…`.

Import rules:

1. ZIP must decode; otherwise `zip_invalid`.
2. Manifest must exist and declare `format: runa-workspace`.
3. Every path is normalised; traversal or absolute path → `zip_traversal`.
4. Max 500 entries, 50 MB uncompressed → otherwise `zip_invalid`.
5. Files are written only after all checks pass (whole-archive rejection).
6. A new workspace is created; existing data is never overwritten.

## Checkpointer contract

`IndexedDbCheckpointSaver extends BaseCheckpointSaver`:

```ts
put(config, checkpoint, metadata, newVersions)
getTuple(config)
list(config, {limit, before, filter})
putWrites(config, writes, taskId, taskPath?)
deleteThread(threadId)
```

Details:

- Serialization via `this.serde.dumpsTyped` / `loadsTyped`; types stored so
  `JsonPlusSerializer` can restore `BaseMessage`.
- `getTuple` with no checkpoint id selects the newest by `checkpointId`, sets
  `config` and `parentConfig` (`checkpoint_id` from `parentId`).
- `pendingWrites` are returned as `[taskId, channel, value]` sorted by
  `(taskPath, taskId, idx)`.
- `putWrites` is idempotent per `(taskId, idx)`; replaying a superstep does not
  duplicate values.
- Corrupt bytes throw `checkpoint_corrupt` (not a generic storage error).
- `countCheckpoints(thread)` is a helper for diagnostics.

The integration suite runs the same operations against the saver and asserts
ordering, idempotence, message instances, parent links, list filters and deletion.

## Recovery matrix

| Event | State | Behaviour |
| --- | --- | --- |
| Reload after completion | `next` empty | Messages and channels restore; status completed |
| Reload mid-run | `next` non-empty | Status `interrupted`; Resume button; resume with `null` |
| Reload mid-tool | pending write exists | Tool result reused; no duplicate execution |
| Checkpoint corrupt | decode throws | `restore-error` card; new session; files untouched |
| Storage blocked | open rejects | `storage_unavailable` message; app still renders |
| Quota exceeded | put rejects | `storage_quota`; user instructed to export and clean |

## Eviction and durability

IndexedDB is origin storage. Browser storage pressure, "clear site data",
private-mode limits and profile deletion remove it. Rúna shows usage and provides
ZIP export; it does not request persistent storage automatically and does not
encrypt at rest (see security).

## Multi-tab

`useWorkspaceLock` requests `navigator.locks.request('runa-workspace-<id>',
{mode:'exclusive', ifAvailable:true})`. A tab that does not get the lock is
read-only: banner, disabled composer, disabled file actions. Without Web Locks
the state is `unsupported` and the limitation is visible.

## Testing storage

Vitest uses `fake-indexeddb` with a clean database before each test. A realm
quirk matters for ZIP: `fflate` checks `instanceof Uint8Array`, which fails for
arrays created in another realm; `toBytes()` copies into the caller's realm
before zipping. Without it, entries are written as a directory tree.
