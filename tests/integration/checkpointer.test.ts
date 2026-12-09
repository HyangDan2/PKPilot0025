import { describe, it, expect } from 'vitest';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { emptyCheckpoint, type CheckpointMetadata } from '@langchain/langgraph-checkpoint';
import { IndexedDbCheckpointSaver } from '../../src/storage/checkpointSaver';
import { idbPut } from '../../src/storage/idb';
import { strToU8 } from 'fflate';

const thread = 'thread-test';

function checkpoint(id: string, messages: unknown[] = []) {
  const cp = emptyCheckpoint();
  cp.id = id;
  cp.ts = new Date().toISOString();
  cp.channel_values = { messages };
  cp.channel_versions = { messages: 1 };
  return cp;
}

const metadata = (step: number): CheckpointMetadata => ({ source: 'loop', step, parents: {} });

describe('IndexedDB checkpointer contract', () => {
  it('puts and reads a checkpoint with real message instances', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    const cp = checkpoint('cp-1', [new HumanMessage('hello')]);
    const saved = await saver.put(config, cp, metadata(0), { messages: 1 });
    expect(saved.configurable?.checkpoint_id).toBe('cp-1');
    const tuple = await saver.getTuple({ configurable: { thread_id: thread, checkpoint_id: 'cp-1' } });
    expect(tuple?.checkpoint.channel_values.messages).toHaveLength(1);
    expect((tuple?.checkpoint.channel_values.messages as unknown[])[0]).toBeInstanceOf(HumanMessage);
    expect(tuple?.metadata).toMatchObject({ step: 0 });
  });

  it('returns the latest checkpoint when none is specified', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    await saver.put(config, checkpoint('cp-1', [new HumanMessage('one')]), metadata(0), {});
    await saver.put({ configurable: { thread_id: thread, checkpoint_id: 'cp-1' } }, checkpoint('cp-2', [new HumanMessage('two')]), metadata(1), {});
    const tuple = await saver.getTuple(config);
    expect(tuple?.checkpoint.id).toBe('cp-2');
    expect(tuple?.parentConfig?.configurable?.checkpoint_id).toBe('cp-1');
  });

  it('lists newest first with limit, before and filter', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    for (const id of ['cp-1', 'cp-2', 'cp-3']) {
      await saver.put(config, checkpoint(id), metadata(Number(id.slice(-1))), {});
    }
    const all = [];
    for await (const item of saver.list(config)) all.push(item.checkpoint.id);
    expect(all).toEqual(['cp-3', 'cp-2', 'cp-1']);
    const limited = [];
    for await (const item of saver.list(config, { limit: 1 })) limited.push(item.checkpoint.id);
    expect(limited).toEqual(['cp-3']);
    const filtered = [];
    for await (const item of saver.list(config, { filter: { step: 2 } })) filtered.push(item.checkpoint.id);
    expect(filtered).toEqual(['cp-2']);
    const before = [];
    for await (const item of saver.list(config, { before: { configurable: { thread_id: thread, checkpoint_id: 'cp-3' } } })) before.push(item.checkpoint.id);
    expect(before).toEqual(['cp-2', 'cp-1']);
  });

  it('stores pending writes idempotently and in contract order', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    await saver.put(config, checkpoint('cp-1'), metadata(0), {});
    const writeConfig = { configurable: { thread_id: thread, checkpoint_id: 'cp-1' } };
    await saver.putWrites(writeConfig, [['messages', [new AIMessage('first')]]], 'task-b', 'path-b');
    await saver.putWrites(writeConfig, [['messages', [new AIMessage('second')]]], 'task-a', 'path-a');
    // Same task/index again must not duplicate.
    await saver.putWrites(writeConfig, [['messages', [new AIMessage('ignored')]]], 'task-b', 'path-b');
    const tuple = await saver.getTuple(writeConfig);
    expect(tuple?.pendingWrites).toHaveLength(2);
    expect(tuple?.pendingWrites?.map((write) => write[0])).toEqual(['task-a', 'task-b']);
    const first = tuple?.pendingWrites?.[0][2] as AIMessage[];
    expect(first[0]).toBeInstanceOf(AIMessage);
  });

  it('deletes a thread', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    await saver.put(config, checkpoint('cp-1'), metadata(0), {});
    await saver.putWrites({ configurable: { thread_id: thread, checkpoint_id: 'cp-1' } }, [['messages', []]], 't', 'p');
    await saver.deleteThread(thread);
    expect(await saver.getTuple(config)).toBeUndefined();
    expect(await saver.countCheckpoints(thread)).toBe(0);
  });

  it('reports a corrupt checkpoint distinctly', async () => {
    const saver = new IndexedDbCheckpointSaver();
    const config = { configurable: { thread_id: thread } };
    await saver.put(config, checkpoint('cp-1'), metadata(0), {});
    await idbPut('checkpoints', {
      threadId: thread,
      ns: '',
      checkpointId: 'cp-1',
      checkpointType: 'json',
      checkpoint: strToU8('{not json'),
      metadataType: 'json',
      metadata: strToU8('{}'),
      createdAt: Date.now(),
    });
    await expect(saver.getTuple(config)).rejects.toMatchObject({ kind: 'checkpoint_corrupt' });
  });
});
