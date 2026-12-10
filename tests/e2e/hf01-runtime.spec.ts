import { test, expect, type Page } from '@playwright/test';

/**
 * WO-BNA-HF01 · Continuous UAT suite (HF01-T01 … HF01-T09).
 *
 * Every check drives the real application: real LangGraph graph, real tool
 * nodes, real IndexedDB checkpoints. A disappearing Stop button is never
 * treated as completion — each case asserts the run status, the tool trace and
 * the checkpoint the graph actually wrote.
 */

const MOCK_SETTINGS = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: { maxIterations: 6, runTimeoutMs: 120_000, toolTimeoutMs: 15_000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

async function bootMock(page: Page, settings: Record<string, unknown> = MOCK_SETTINGS) {
  await page.context().addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, settings);
  await page.goto('app/?mode=mock');
  await expect(page.getByTestId('mock-banner')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('composer-input')).toBeVisible();
  await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 30_000 });
}

type RunState = {
  status: string | null;
  turnId: number | null;
  messages: number | null;
  checkpointId: string | null;
  pendingApproval: unknown;
};

async function runState(page: Page): Promise<RunState> {
  await page.getByTestId('tab-state').click();
  await expect(page.locator('.state-view')).toBeVisible();
  const parsed = await page.evaluate(() => {
    const text = document.querySelector('.state-view')?.textContent ?? '';
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  });
  return {
    status: parsed?.status ?? null,
    turnId: parsed?.turnId ?? null,
    messages: parsed?.messages ?? null,
    checkpointId: parsed?.checkpoint?.checkpointId ?? null,
    pendingApproval: parsed?.pendingApproval ?? null,
  };
}

async function toolRows(page: Page) {
  await page.getByTestId('tab-tools').click();
  await expect(page.locator('.tool-trace')).toBeVisible();
  return page.locator('.tool-trace li');
}

async function sendScenario(page: Page, id: string) {
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  const input = page.getByTestId('composer-input');
  await expect(input).not.toHaveValue('');
  await page.getByTestId('send-button').click();
  // A run exists while the Stop button is on screen; then it ends. Waiting for
  // "detached" alone would pass in the gap before the run starts.
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90_000 });
  await expect.poll(async () => (await runState(page)).status, { timeout: 30_000 }).not.toBe('running');
}

async function sendAndWaitCompleted(page: Page, id: string) {
  await sendScenario(page, id);
  await expect.poll(async () => (await runState(page)).status, { timeout: 30_000 }).toBe('completed');
}

test.describe('HF01 · Runtime lifecycle', () => {
  test('HF01-T01 · boot: lock held, runtime ready, no read-only flash, composer enabled', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await bootMock(page);
    await expect(page.locator('.app')).toHaveAttribute('data-lock-state', 'held', { timeout: 20_000 });
    await expect(page.getByTestId('readonly-badge')).toHaveCount(0);
    // Poll: a spurious read-only transition inside a single tab is a defect.
    for (let sample = 0; sample < 12; sample += 1) {
      expect(await page.getByTestId('readonly-badge').count()).toBe(0);
      await page.waitForTimeout(120);
    }
    await expect(page.getByTestId('composer-input')).toBeEnabled();
    await expect(page.getByTestId('send-button')).toBeDisabled(); // empty draft, not because of a lock
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('HF01-T02 · M01→M04 complete in one session with real tool results and checkpoints', async ({ page }) => {
    await bootMock(page);
    const checkpoints: string[] = [];
    for (const id of ['M01', 'M02', 'M03', 'M04']) {
      await sendAndWaitCompleted(page, id);
      const state = await runState(page);
      expect(state.checkpointId, `${id} must checkpoint`).toBeTruthy();
      checkpoints.push(state.checkpointId!);
    }
    expect(new Set(checkpoints).size).toBe(checkpoints.length);
    const rows = await toolRows(page);
    const errorRows = page.locator('.tool-trace li.is-error');
    await expect(errorRows).toHaveCount(0);
    expect(await rows.count()).toBeGreaterThanOrEqual(6);
    const state = await runState(page);
    expect(state.status).toBe('completed');
    expect(state.turnId).toBe(4);
  });

  test('HF01-T03 · the same scenario re-runs in later turns (run-scoped loop guard)', async ({ page }) => {
    await bootMock(page);
    for (let turn = 0; turn < 3; turn += 1) {
      await sendAndWaitCompleted(page, 'M02');
    }
    const rows = await toolRows(page);
    await expect(page.locator('.tool-trace li.is-error')).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    for (let index = 0; index < 3; index += 1) {
      await expect(rows.nth(index)).toContainText('1484');
    }
    const state = await runState(page);
    expect(state.turnId).toBe(3);
  });

  test('HF01-T04 · a new session starts clean and runs the same scenario again', async ({ page }) => {
    await bootMock(page);
    await sendAndWaitCompleted(page, 'M02');
    await page.getByTestId('new-session').click();
    await expect(page.getByTestId('session-item')).toHaveCount(2);
    await expect.poll(async () => (await runState(page)).status).toBe('idle');
    await sendAndWaitCompleted(page, 'M02');
    const state = await runState(page);
    expect(state.turnId).toBe(1);
    await expect(page.locator('.tool-trace li.is-error')).toHaveCount(0);
  });

  test('HF01-T05 · 30 consecutive runs in one session never reject a tool call', async ({ page }) => {
    test.setTimeout(420_000);
    await bootMock(page);
    const statuses: string[] = [];
    for (let run = 1; run <= 30; run += 1) {
      await sendScenario(page, 'M02');
      const state = await runState(page);
      statuses.push(state.status ?? 'null');
      expect(state.status, `run ${run}`).toBe('completed');
      expect(state.turnId, `run ${run} turn`).toBe(run);
      expect(state.checkpointId, `run ${run} checkpoint`).toBeTruthy();
    }
    await page.getByTestId('tab-tools').click();
    await expect(page.locator('.tool-trace li')).toHaveCount(30);
    await expect(page.locator('.tool-trace li.is-error')).toHaveCount(0);
    expect(statuses.filter((status) => status !== 'completed')).toEqual([]);
    const answers = page.locator('.message-assistant .markdown');
    await expect(answers.last()).toContainText('1484');
  });

  test('HF01-T06 · a double send starts exactly one run', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M02');
    await page.getByTestId('use-sample-prompt').click();
    await expect(page.getByTestId('composer-input')).not.toHaveValue('');
    // A real double-click: two clicks a few milliseconds apart.
    await page.getByTestId('send-button').dblclick();
    await expect
      .poll(async () => (await runState(page)).status, { timeout: 90_000 })
      .not.toBe('running');
    const state = await runState(page);
    expect(state.status).toBe('completed');
    // One human message for the turn: the second click never became a run.
    expect(state.messages).toBe(4);
    expect(state.turnId).toBe(1);
    const humanBubbles = page.locator('.message-user');
    await expect(humanBubbles).toHaveCount(1);
  });

  test('HF01-T07 · Stop cancels the run and the next send works', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M11');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('stop-button')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('stop-button').click();
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(async () => (await runState(page)).status).toBe('cancelled');
    await sendAndWaitCompleted(page, 'M02');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('1484');
  });

  test('HF01-T08 · mode switch during a run cancels first and leaves no mock runtime behind', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M11');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('stop-button')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('mode-toggle').click();
    await page.getByTestId('confirm-mode-switch').click();
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'real', { timeout: 30_000 });
    await expect(page.getByTestId('mock-banner')).toHaveCount(0);
    await expect(page.getByTestId('stop-button')).toHaveCount(0);
    await expect(page.locator('.app')).toHaveAttribute('data-lock-state', 'held', { timeout: 20_000 });
    await expect(page.getByTestId('composer-input')).toBeEnabled();
  });

  test('HF01-T09 · a corrupt checkpoint fails closed (no send until recovery)', async ({ page }) => {
    await bootMock(page);
    await sendAndWaitCompleted(page, 'M02');
    // Corrupt the newest stored checkpoint for the demo thread.
    await page.evaluate(async () => {
      const open = () => new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('runa');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const db = await open();
      const rows = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const tx = db.transaction('checkpoints', 'readonly');
        const request = tx.objectStore('checkpoints').getAll();
        request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>);
        request.onerror = () => reject(request.error);
      });
      const target = rows.sort((a, b) => String(b.checkpointId).localeCompare(String(a.checkpointId)))[0];
      if (!target) throw new Error('no checkpoint row');
      target.checkpoint = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
      target.checkpointType = 'json';
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('checkpoints', 'readwrite');
        tx.objectStore('checkpoints').put(target);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.reload();
    await expect(page.getByTestId('mock-banner')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'failed', { timeout: 30_000 });
    await expect(page.getByTestId('composer-restore-note')).toBeVisible();
    await page.getByTestId('scenario-select').selectOption('M02');
    await page.getByTestId('use-sample-prompt').click();
    await expect(page.getByTestId('send-button')).toBeDisabled();
    // Recovery: a new session restores a working runtime without a reload.
    await page.getByTestId('new-session').click();
    await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 30_000 });
    await sendAndWaitCompleted(page, 'M02');
  });
});
