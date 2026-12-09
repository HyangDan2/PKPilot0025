import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  compareWritesSortKeys,
  copyCheckpoint,
  getCheckpointId,
  writesSortKey,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type PendingWrite,
} from '@langchain/langgraph-checkpoint';
import type { RunnableConfig } from '@langchain/core/runnables';
import { AgentError } from '../agent/errors';
import { STORES, idbGet, idbGetAllByIndex, idbPut, withStore } from './idb';

export type CheckpointRow = {
  threadId: string;
  ns: string;
  checkpointId: string;
  parentId?: string;
  checkpointType: string;
  checkpoint: Uint8Array | string;
  metadataType: string;
  metadata: Uint8Array | string;
  createdAt: number;
};

export type WriteRow = {
  threadId: string;
  ns: string;
  checkpointId: string;
  writeKey: string;
  taskId: string;
  idx: number;
  channel: string;
  valueType: string;
  value: Uint8Array | string;
  taskPath: string;
};

export type CheckpointHookEvent = {
  phase: 'put' | 'putWrites' | 'restore';
  checkpointId?: string;
  durationMs: number;
  at: number;
};

/**
 * IndexedDB checkpointer implementing the official BaseCheckpointSaver
 * contract.
 *
 * Serialization goes through the saver's own `serde` (JsonPlusSerializer), the
 * same codec MemorySaver uses, so BaseMessage instances survive a reload as
 * real messages rather than plain objects. Writes are stored per task and are
 * replayed on resume, which is what stops a tool from running twice after a
 * tab is closed mid-run.
 */
export class IndexedDbCheckpointSaver extends BaseCheckpointSaver {
  private hook?: (event: CheckpointHookEvent) => void;

  constructor(hook?: (event: CheckpointHookEvent) => void) {
    super();
    this.hook = hook;
  }

  private requireThread(config: RunnableConfig): string {
    const threadId = config.configurable?.thread_id;
    if (typeof threadId !== 'string' || !threadId) {
      throw new Error('Checkpointer requires configurable.thread_id');
    }
    return threadId;
  }

  override async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const started = performance.now();
    const threadId = this.requireThread(config);
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? '';
    const explicitId = getCheckpointId(config);
    let row: CheckpointRow | undefined;
    if (explicitId) {
      row = await idbGet<CheckpointRow>(STORES.checkpoints, [threadId, ns, explicitId]);
    } else {
      const rows = await idbGetAllByIndex<CheckpointRow>(STORES.checkpoints, 'by_thread', threadId);
      row = rows.filter((item) => item.ns === ns).sort((a, b) => b.checkpointId.localeCompare(a.checkpointId))[0];
    }
    if (!row) return undefined;
    let checkpoint: Checkpoint;
    let metadata: CheckpointMetadata;
    try {
      checkpoint = await this.serde.loadsTyped(row.checkpointType, row.checkpoint);
      metadata = await this.serde.loadsTyped(row.metadataType, row.metadata);
    } catch (error) {
      throw new AgentError('checkpoint_corrupt', `Stored checkpoint could not be read: ${row.checkpointId}`, { cause: error });
    }
    const pendingWrites = await this.readWrites(threadId, ns, row.checkpointId);
    const tuple: CheckpointTuple = {
      config: { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: row.checkpointId } },
      checkpoint,
      metadata,
      pendingWrites,
    };
    if (row.parentId) {
      tuple.parentConfig = { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: row.parentId } };
    }
    this.hook?.({ phase: 'restore', checkpointId: row.checkpointId, durationMs: Math.round((performance.now() - started) * 100) / 100, at: Date.now() });
    return tuple;
  }

  private async readWrites(threadId: string, ns: string, checkpointId: string): Promise<Array<[string, string, unknown]>> {
    const rows = await withStore<WriteRow[]>(STORES.writes, 'readonly', (store) => {
      const range = IDBKeyRange.bound([threadId, ns, checkpointId], [threadId, ns, checkpointId, []]);
      return new Promise<WriteRow[]>((resolve, reject) => {
        const request = store.getAll(range);
        request.onsuccess = () => resolve(request.result as WriteRow[]);
        request.onerror = () => reject(request.error ?? new Error('Failed to read writes'));
      });
    });
    rows.sort((a, b) => compareWritesSortKeys(writesSortKey(a.taskPath ?? '', a.taskId, a.idx), writesSortKey(b.taskPath ?? '', b.taskId, b.idx)));
    return Promise.all(
      rows.map(async (row) => [row.taskId, row.channel, await this.serde.loadsTyped(row.valueType, row.value)] as [string, string, unknown]),
    );
  }

  override async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const nsFilter = config.configurable?.checkpoint_ns as string | undefined;
    const idFilter = config.configurable?.checkpoint_id as string | undefined;
    const beforeId = options?.before?.configurable?.checkpoint_id as string | undefined;
    let limit = options?.limit;
    let rows: CheckpointRow[];
    if (threadId) {
      rows = await idbGetAllByIndex<CheckpointRow>(STORES.checkpoints, 'by_thread', threadId);
    } else {
      const { idbGetAll } = await import('./idb');
      rows = await idbGetAll<CheckpointRow>(STORES.checkpoints);
    }
    rows = rows
      .filter((row) => (nsFilter === undefined ? true : row.ns === nsFilter))
      .filter((row) => (idFilter ? row.checkpointId === idFilter : true))
      .sort((a, b) => b.checkpointId.localeCompare(a.checkpointId));
    for (const row of rows) {
      if (beforeId && row.checkpointId >= beforeId) continue;
      if (options?.filter) {
        const metadata = await this.serde.loadsTyped(row.metadataType, row.metadata);
        if (!Object.entries(options.filter).every(([key, value]) => (metadata as Record<string, unknown>)[key] === value)) continue;
      }
      if (limit !== undefined) {
        if (limit <= 0) break;
        limit -= 1;
      }
      const checkpoint = await this.serde.loadsTyped(row.checkpointType, row.checkpoint);
      const metadata = await this.serde.loadsTyped(row.metadataType, row.metadata);
      const pendingWrites = await this.readWrites(row.threadId, row.ns, row.checkpointId);
      const tuple: CheckpointTuple = {
        config: { configurable: { thread_id: row.threadId, checkpoint_ns: row.ns, checkpoint_id: row.checkpointId } },
        checkpoint,
        metadata,
        pendingWrites,
      };
      if (row.parentId) {
        tuple.parentConfig = { configurable: { thread_id: row.threadId, checkpoint_ns: row.ns, checkpoint_id: row.parentId } };
      }
      yield tuple;
    }
  }

  override async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions,
  ): Promise<RunnableConfig> {
    const started = performance.now();
    const threadId = this.requireThread(config);
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? '';
    const prepared = copyCheckpoint(checkpoint);
    const [checkpointType, checkpointValue] = await this.serde.dumpsTyped(prepared);
    const [metadataType, metadataValue] = await this.serde.dumpsTyped(metadata);
    const row: CheckpointRow = {
      threadId,
      ns,
      checkpointId: checkpoint.id,
      parentId: config.configurable?.checkpoint_id as string | undefined,
      checkpointType,
      checkpoint: checkpointValue,
      metadataType,
      metadata: metadataValue,
      createdAt: Date.now(),
    };
    await idbPut(STORES.checkpoints, row);
    this.hook?.({ phase: 'put', checkpointId: checkpoint.id, durationMs: Math.round((performance.now() - started) * 100) / 100, at: Date.now() });
    return { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: checkpoint.id } };
  }

  override async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, taskPath?: string): Promise<void> {
    const started = performance.now();
    const threadId = this.requireThread(config);
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? '';
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    if (!checkpointId) throw new Error('putWrites requires configurable.checkpoint_id');
    for (let index = 0; index < writes.length; index += 1) {
      const [channel, value] = writes[index];
      const idx = WRITES_IDX_MAP[channel] ?? index;
      const writeKey = `${taskId},${idx}`;
      if (idx >= 0) {
        const existing = await idbGet<WriteRow>(STORES.writes, [threadId, ns, checkpointId, writeKey]);
        if (existing) continue; // idempotent: a resumed task must not duplicate writes
      }
      const [valueType, serialized] = await this.serde.dumpsTyped(value);
      const row: WriteRow = {
        threadId,
        ns,
        checkpointId,
        writeKey,
        taskId,
        idx,
        channel,
        valueType,
        value: serialized,
        taskPath: taskPath ?? '',
      };
      await idbPut(STORES.writes, row);
    }
    this.hook?.({ phase: 'putWrites', checkpointId, durationMs: Math.round((performance.now() - started) * 100) / 100, at: Date.now() });
  }

  override async deleteThread(threadId: string): Promise<void> {
    await withStore(STORES.checkpoints, 'readwrite', (store) => {
      return new Promise<void>((resolve, reject) => {
        const request = store.index('by_thread').openCursor(threadId);
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    });
    await withStore(STORES.writes, 'readwrite', (store) => {
      return new Promise<void>((resolve, reject) => {
        const request = store.index('by_thread').openCursor(threadId);
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    });
  }

  async latestCheckpointId(threadId: string): Promise<string | undefined> {
    const rows = await idbGetAllByIndex<CheckpointRow>(STORES.checkpoints, 'by_thread', threadId);
    return rows.sort((a, b) => b.checkpointId.localeCompare(a.checkpointId))[0]?.checkpointId;
  }

  async countCheckpoints(threadId: string): Promise<number> {
    const rows = await idbGetAllByIndex<CheckpointRow>(STORES.checkpoints, 'by_thread', threadId);
    return rows.length;
  }
}
