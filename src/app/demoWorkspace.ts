import {
  createSession,
  createWorkspace,
  deleteSession,
  deleteWorkspace,
  exportWorkspaceZip,
  getSession,
  getWorkspace,
  listSessions,
  listWorkspaces,
  writeFile,
  type SessionRecord,
  type Workspace,
} from '../storage/workspaceStore';
import { IndexedDbCheckpointSaver } from '../storage/checkpointSaver';
import { DEMO_ID_PREFIX, DEMO_THREAD_PREFIX, isDemoId } from '../agent/executionMode';

export const DEMO_WORKSPACE_ID = `${DEMO_ID_PREFIX}workspace`;
export const DEMO_SESSION_ID = `${DEMO_ID_PREFIX}session`;
export const DEMO_THREAD_ID = `${DEMO_THREAD_PREFIX}main`;
export const DEMO_WORKSPACE_NAME = 'Demo workspace (Mock Mode)';

export const DEMO_FILES: Array<{ path: string; content: string; mime: string }> = [
  {
    path: 'data/sales-demo.csv',
    mime: 'text/csv',
    content: [
      'month,units,unit_price,revenue,cost',
      '2026-01,120,24000,2880000,1728000',
      '2026-02,98,24000,2352000,1411200',
      '2026-03,143,24000,3432000,2059200',
      '2026-04,131,24000,3144000,1886400',
      '2026-05,167,24000,4008000,2404800',
      '2026-06,152,24000,3648000,2188800',
      '2026-07,188,24000,4512000,2707200',
      '2026-08,201,24000,4824000,2894400',
      '2026-09,176,24000,4224000,2534400',
      '2026-10,219,24000,5256000,3153600',
      '2026-11,244,24000,5856000,3513600',
      '2026-12,262,24000,6288000,3772800',
    ].join('\n'),
  },
  {
    path: 'notes/meeting-demo.txt',
    mime: 'text/plain',
    content: [
      'standup 2026-12-08',
      '- minji: crawler picks up duplicates when pagination repeats; fix dedupe by canonical url',
      '- jun: dashboard load is 4.2s on 3G; split the vendor bundle',
      '- ari: QA found 12 issues, 3 are P1 (login redirect, chart tooltip, csv export encoding)',
      '- next: freeze on thursday 18:00, release friday morning',
      '- decision: postpone the map view to the next sprint, keep csv export in this release',
      '- action: minji dedupe by wednesday; jun bundle split by thursday; ari re-test friday',
      '',
    ].join('\n'),
  },
  {
    path: 'docs/demo-brief.md',
    mime: 'text/markdown',
    content: [
      '# Aurora Sensor — Demo Brief (v0.3)',
      '',
      'Aurora is a battery-free temperature sensor for cold-chain logistics.',
      '',
      '## Decisions',
      '- Ship the BLE variant first; LoRa is deferred to v2.',
      '- Operating range: -30 °C to +60 °C, ±0.4 °C accuracy.',
      '- Export data as CSV by default; PDF reports are a paid add-on.',
      '- Certification target: CE and KC before the first pilot shipment.',
      '',
      '## Open risks',
      '- Adhesive performance below -25 °C is unverified.',
      '- The BLE gateway vendor has not committed to a firmware update window.',
      '- Unit cost is 8% above target at 1,000 units.',
      '',
      '## Next steps',
      '- Re-run the cold chamber test with the new enclosure.',
      "- Confirm the pilot customer's data retention requirement.",
      '',
    ].join('\n'),
  },
  {
    path: 'notes/policy.md',
    mime: 'text/markdown',
    content: '# Data policy\n\nKeep customer identifiers out of exports.\n',
  },
  {
    path: 'config/demo.json',
    mime: 'application/json',
    content: JSON.stringify(
      {
        model: { name: 'runa-demo', temperature: 0.2, simulated: true },
        limits: { maxIterations: 6, toolTimeoutMs: 20000 },
        features: ['workspace', 'charts', 'checkpoints'],
      },
      null,
      2,
    ),
  },
];

export function isDemoWorkspace(workspace: Workspace | undefined | null): boolean {
  return Boolean(workspace && isDemoId(workspace.id));
}

export function isDemoSession(session: SessionRecord | undefined | null): boolean {
  return Boolean(session && (session.id.startsWith(DEMO_ID_PREFIX) || session.threadId.startsWith(DEMO_THREAD_PREFIX)));
}

/**
 * Create (or repair) the isolated demo workspace. Ids are fixed and prefixed,
 * so demo files, sessions and checkpoints can never collide with the user's
 * real workspace, and Reset only ever deletes prefixed records.
 */
export async function ensureDemoWorkspace(options: { freshSession?: boolean; seed?: boolean } = {}): Promise<{ workspace: Workspace; session: SessionRecord }> {
  const seed = options.seed ?? true;
  let workspace = await getWorkspace(DEMO_WORKSPACE_ID);
  if (!workspace) {
    if (seed) {
      workspace = await createWorkspace(DEMO_WORKSPACE_NAME, { id: DEMO_WORKSPACE_ID });
    } else {
      // A read-only tab never writes: it shows the demo workspace the owner
      // tab has already seeded (or an empty shell if that tab has not yet).
      const now = Date.now();
      workspace = { id: DEMO_WORKSPACE_ID, name: DEMO_WORKSPACE_NAME, createdAt: now, updatedAt: now };
    }
  }
  if (seed) {
    for (const file of DEMO_FILES) {
      try {
        await writeFile(workspace.id, file.path, file.content, { mime: file.mime, overwrite: false });
      } catch (error) {
        // Existing seed files are left untouched; ensureDemoWorkspace is idempotent.
        if (!/already exists/i.test((error as Error).message)) throw error;
      }
    }
  }
  let session = await getSession(DEMO_SESSION_ID);
  if (options.freshSession || !session || session.workspaceId !== workspace.id) {
    if (session && seed) await deleteSession(session.id);
    if (seed) {
      const stamp = Date.now().toString(36);
      session = await createSession(workspace.id, 'Mock Mode demo', {
        id: options.freshSession ? `${DEMO_ID_PREFIX}session_${stamp}` : DEMO_SESSION_ID,
        threadId: options.freshSession ? `${DEMO_THREAD_PREFIX}main_${stamp}` : DEMO_THREAD_ID,
      });
    } else {
      const now = Date.now();
      session = {
        id: DEMO_SESSION_ID,
        workspaceId: workspace.id,
        title: 'Mock Mode demo',
        createdAt: now,
        updatedAt: now,
        threadId: DEMO_THREAD_ID,
        status: 'idle',
        messageCount: 0,
      };
    }
  }
  return { workspace, session };
}

export async function listDemoWorkspaces(): Promise<Workspace[]> {
  const all = await listWorkspaces();
  return all.filter(isDemoWorkspace);
}

export async function listDemoSessions(workspaceId: string): Promise<SessionRecord[]> {
  const all = await listSessions(workspaceId);
  return all.filter(isDemoSession);
}

/** Delete only demo records: demo sessions, their checkpoint threads, demo files. */
export async function resetDemoWorkspace(): Promise<{ workspace: Workspace; session: SessionRecord }> {
  const saver = new IndexedDbCheckpointSaver();
  for (const workspace of await listDemoWorkspaces()) {
    const sessions = await listSessions(workspace.id);
    for (const session of sessions) {
      if (session.threadId) await saver.deleteThread(session.threadId);
      await deleteSession(session.id);
    }
    await deleteWorkspace(workspace.id);
  }
  return ensureDemoWorkspace({ freshSession: true });
}

export async function exportDemoWorkspace(): Promise<{ zip: Uint8Array; files: number; bytes: number; name: string }> {
  const { workspace } = await ensureDemoWorkspace();
  const result = await exportWorkspaceZip(workspace.id);
  return { zip: result.zip as Uint8Array, files: result.files, bytes: result.bytes, name: workspace.name };
}
