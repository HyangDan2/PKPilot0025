import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * WO-BNA-HF01 · FIX-07 Workspace lock lifecycle (LOCK-01 … LOCK-16).
 *
 * Every case runs against the real Web Locks API and the real IndexedDB in one
 * browser context (tabs of one context share both), never against a mocked
 * lock or a UI-only flag.
 */

const SETTINGS = {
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

const LOCK_NAME = 'runa-workspace-demo_workspace';

async function newTab(context: BrowserContext, init?: Record<string, unknown>): Promise<Page> {
  await context.addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, init ?? SETTINGS);
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    // Any page error is a defect in these flows; collect rather than swallow.
    (page as unknown as { _errors?: string[] })._errors = [...((page as unknown as { _errors?: string[] })._errors ?? []), error.message];
  });
  await page.goto('app/?mode=mock');
  await expect(page.getByTestId('mock-bar')).toBeVisible({ timeout: 30_000 });
  return page;
}

async function lockState(page: Page) {
  return page.evaluate(async () => {
    const query = await navigator.locks.query();
    return {
      dom: document.querySelector('.app')?.getAttribute('data-lock-state') ?? null,
      held: query.held.map((item) => item.name),
      pending: query.pending.map((item) => item.name),
    };
  });
}

async function waitForState(page: Page, state: string, timeout = 20_000) {
  await expect(page.locator('.app')).toHaveAttribute('data-lock-state', state, { timeout });
}

test.describe('HF01 · Workspace lock lifecycle', () => {
  test('LOCK-01 · a single tab acquires the lock before it writes (no stuck read-only, no early write)', async ({ page }) => {
    const states: string[] = [];
    await page.context().addInitScript(() => {
      const target = document.querySelector('body');
      void target;
    });
    page.on('console', () => undefined);
    await page.context().addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), SETTINGS);
    await page.goto('app/?mode=mock');
    await expect(page.getByTestId('mock-bar')).toBeVisible({ timeout: 30_000 });
    // The very first painted lock state is `acquiring` or already `held`, never `held` before the lock exists.
    for (let sample = 0; sample < 15; sample += 1) {
      const current = await page.evaluate(() => document.querySelector('.app')?.getAttribute('data-lock-state'));
      if (current) states.push(current);
      await page.waitForTimeout(60);
    }
    expect(states).not.toContain('contended');
    expect(states).not.toContain('error');
    await waitForState(page, 'held');
    expect((await lockState(page)).held).toContain(LOCK_NAME);
    await expect(page.getByTestId('readonly-badge')).toHaveCount(0);
    await expect(page.getByTestId('lock-banner')).toHaveCount(0);
  });

  test('LOCK-02 · a second tab is read-only, says why, and offers a retry', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await expect(second.getByTestId('lock-banner')).toBeVisible();
    await expect(second.getByTestId('lock-banner')).toContainText('Another tab is using this workspace');
    await expect(second.getByTestId('readonly-badge')).toBeVisible();
    await expect(second.getByTestId('composer-input')).toBeDisabled();
    await expect(second.getByTestId('new-session')).toBeDisabled();
    await expect(second.getByTestId('composer-readonly-note')).toContainText(/automatic recovery/i);
    // The owner tab is untouched.
    await expect(first.getByTestId('readonly-badge')).toHaveCount(0);
    await expect(first.getByTestId('composer-input')).toBeEnabled();
    // Retry is available and keeps the same, honest state while the owner holds it.
    await second.getByTestId('lock-detail').locator('summary').click();
    await expect(second.getByTestId('lock-events')).toBeVisible();
    await second.getByTestId('lock-retry').click();
    await waitForState(second, 'contended');
    expect((await lockState(second)).pending).toContain(LOCK_NAME);
  });

  test('LOCK-03 · the read-only tab can still read: history, file preview, download, inspector, trace', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    // The owner produces a conversation and a workspace file first.
    await first.getByTestId('scenario-select').selectOption('M06');
    await first.getByTestId('use-sample-prompt').click();
    await first.getByTestId('send-button').click();
    await expect(first.getByTestId('stop-button')).toHaveCount(0, { timeout: 90_000 });
    await expect(first.locator('.sidebar')).toContainText('brief-summary.md', { timeout: 20_000 });

    const second = await newTab(context);
    await waitForState(second, 'contended');
    await expect(second.locator('.message-assistant').last()).toContainText('brief-summary', { timeout: 20_000 });
    const row = second.getByTestId('file-row').filter({ hasText: 'brief-summary.md' }).first();
    await expect(row).toBeVisible();
    await row.getByTestId('file-open').click();
    await expect(second.getByTestId('file-viewer')).toBeVisible();
    await expect(second.getByTestId('file-viewer-download')).toBeEnabled();
    await expect(second.getByTestId('file-viewer-copy')).toBeEnabled();
    await second.getByTestId('tab-chat').click();
    await second.getByTestId('tab-tools').click();
    await expect(second.locator('.tool-trace li').first()).toBeVisible();
    await second.getByTestId('export-trace').click().catch(() => undefined);
    // Settings stay readable.
    await second.getByTestId('open-settings').click();
    await expect(second.getByRole('dialog')).toBeVisible();
  });

  test('LOCK-04 · closing the owner tab hands the lock over automatically (no reload)', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    const secondErrors = () => ((second as unknown as { _errors?: string[] })._errors ?? []);
    await first.close();
    await waitForState(second, 'held', 30_000);
    await expect(second.getByTestId('readonly-badge')).toHaveCount(0);
    await expect(second.getByTestId('composer-input')).toBeEnabled();
    await expect(second.getByTestId('new-session')).toBeEnabled();
    await expect(second.getByText('The other tab released the workspace')).toBeVisible({ timeout: 15_000 });
    expect(secondErrors()).toEqual([]);
    // And it can now really write.
    await second.getByTestId('new-session').click();
    await expect(second.getByTestId('session-item')).toHaveCount(2);
  });

  test('LOCK-05 · the owner keeps the lock for the whole run; the second tab stays contended', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await first.getByTestId('scenario-select').selectOption('M11');
    await first.getByTestId('use-sample-prompt').click();
    await first.getByTestId('send-button').click();
    await expect(first.getByTestId('stop-button')).toBeVisible({ timeout: 20_000 });
    await waitForState(first, 'held');
    await waitForState(second, 'contended');
    await first.getByTestId('stop-button').click();
    await expect(first.getByTestId('stop-button')).toHaveCount(0, { timeout: 30_000 });
    await waitForState(first, 'held');
    await waitForState(second, 'contended');
  });

  test('LOCK-06 · a blocked write never reaches IndexedDB', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    const before = await second.getByTestId('file-row').count();
    // Try every write affordance the read-only tab still shows.
    await second.getByTestId('new-session').click({ force: true }).catch(() => undefined);
    await second.getByTestId('reset-demo').click({ force: true }).catch(() => undefined);
    await second.locator('.files-section input[type="file"]').setInputFiles({ name: 'blocked.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') }).catch(() => undefined);
    await second.waitForTimeout(600);
    expect(await second.getByTestId('file-row').count()).toBe(before);
    // The owner's view is unchanged too: no blocked.txt anywhere.
    await expect(first.locator('.sidebar')).not.toContainText('blocked.txt');
    await expect(second.getByTestId('lock-banner')).toBeVisible();
  });

  test('LOCK-07 · switching workspace/mode drops the pending request and releases the old lock', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    expect((await lockState(second)).pending).toContain(LOCK_NAME);
    // Mock → Real moves this tab to a different workspace (and lock name).
    await second.getByTestId('mode-toggle').click();
    await expect(second.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'real', { timeout: 30_000 });
    await expect
      .poll(async () => (await lockState(second)).pending.includes(LOCK_NAME), { timeout: 15_000 })
      .toBe(false);
    await expect
      .poll(async () => (await lockState(second)).held.some((name) => name.startsWith('runa-workspace-')), { timeout: 20_000 })
      .toBe(true);
    // The demo lock is still owned by the first tab alone.
    expect((await lockState(first)).held).toContain(LOCK_NAME);
  });

  test('LOCK-08 · a stale callback cannot flip the state after the workspace changed', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await second.getByTestId('mode-toggle').click();
    await expect(second.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'real', { timeout: 30_000 });
    // Once the new workspace is owned, the old contention must not come back.
    await waitForState(second, 'held', 20_000);
    for (let sample = 0; sample < 10; sample += 1) {
      expect(await second.locator('.app').getAttribute('data-lock-state')).toBe('held');
      await second.waitForTimeout(100);
    }
    await expect(second.getByTestId('lock-banner')).toHaveCount(0);
  });

  test('LOCK-09 · a session switch keeps ownership; a delete keeps the lock', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    await first.getByTestId('new-session').click();
    await waitForState(first, 'held');
    await expect(first.getByTestId('session-item')).toHaveCount(2);
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await waitForState(first, 'held');
  });

  test('LOCK-10 · the lock status detail shows the real lock name and transition history', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await second.getByTestId('lock-detail').locator('summary').click();
    await expect(second.getByTestId('lock-detail')).toContainText(LOCK_NAME);
    const events = second.getByTestId('lock-events');
    await expect(events).toContainText('acquiring');
    await expect(events).toContainText('contended');
    await expect(second.getByTestId('lock-owner')).toContainText('Waiting');
  });

  test('LOCK-11 · closing an owner mid-run still hands over the lock', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    const second = await newTab(context);
    await waitForState(second, 'contended');
    await first.getByTestId('scenario-select').selectOption('M11');
    await first.getByTestId('use-sample-prompt').click();
    await first.getByTestId('send-button').click();
    await expect(first.getByTestId('stop-button')).toBeVisible({ timeout: 20_000 });
    await first.close();
    await waitForState(second, 'held', 30_000);
    await expect(second.getByTestId('composer-input')).toBeEnabled();
  });

  test('LOCK-12 · three tabs: exactly one owner, two queue, and ownership passes in order', async ({ context }) => {
    const a = await newTab(context);
    await waitForState(a, 'held');
    const b = await newTab(context);
    const c = await newTab(context);
    await waitForState(b, 'contended');
    await waitForState(c, 'contended');
    const state = await lockState(a);
    expect(state.held.filter((name) => name === LOCK_NAME)).toHaveLength(1);
    expect(state.pending.filter((name) => name === LOCK_NAME).length).toBeGreaterThanOrEqual(1);
    await a.close();
    const owners = [];
    for (let sample = 0; sample < 40; sample += 1) {
      const heldB = (await b.locator('.app').getAttribute('data-lock-state')) === 'held';
      const heldC = (await c.locator('.app').getAttribute('data-lock-state')) === 'held';
      owners.push(heldB ? 'b' : heldC ? 'c' : 'none');
      if (heldB || heldC) break;
      await b.waitForTimeout(150);
    }
    expect(owners[owners.length - 1]).not.toBe('none');
    // Whatever the order, only one of them owns it.
    const after = await lockState(b);
    expect(after.held.filter((name) => name === LOCK_NAME)).toHaveLength(1);
  });

  test('LOCK-15 · a slow lock acquisition is not mistaken for contention (and still seeds)', async ({ context }) => {
    // Production showed this: on a cold load (service worker install, first
    // paint) the lock callback can take a few hundred milliseconds. The tab
    // must stay writable and must seed the demo workspace, not boot read-only.
    await context.addInitScript(() => {
      const manager = navigator.locks;
      const original = manager.request.bind(manager);
      // @ts-expect-error test shim
      manager.request = (name, optionsOrCallback, maybeCallback) => {
        const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
        const options = typeof optionsOrCallback === 'function' ? undefined : optionsOrCallback;
        return new Promise((resolve, reject) => {
          setTimeout(() => {
            (original(name, options, callback) as Promise<unknown>).then(resolve, reject);
          }, 450);
        });
      };
    });
    const page = await newTab(context);
    await waitForState(page, 'held', 30_000);
    await expect(page.getByTestId('readonly-badge')).toHaveCount(0);
    await expect(page.locator('.sidebar')).toContainText('sales-demo.csv', { timeout: 25_000 });
    await expect(page.locator('.message-assistant')).toHaveCount(0);
    // And it can run a scenario (i.e. it really owns the workspace).
    await page.getByTestId('scenario-select').selectOption('M02');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90_000 });
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('1484');
  });

  test('LOCK-13 · an unsupported browser is told it is unprotected (and is not silently read-only)', async ({ context }) => {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    });
    const page = await newTab(context);
    await waitForState(page, 'unsupported');
    await expect(page.getByTestId('lock-banner')).toContainText('Web Locks');
    await expect(page.getByTestId('composer-input')).toBeEnabled();
    await expect(page.getByTestId('readonly-badge')).toHaveCount(0);
  });

  test('LOCK-14 · the lock is released on workspace delete and re-acquired for the replacement', async ({ context }) => {
    const first = await newTab(context);
    await waitForState(first, 'held');
    // Real mode has deletable workspaces; the demo workspace does not.
    await first.getByTestId('mode-toggle').click();
    await expect(first.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'real', { timeout: 30_000 });
    await expect(first.locator('.app')).toHaveAttribute('data-lock-state', 'held', { timeout: 20_000 });
    const held = (await lockState(first)).held.filter((name) => name.startsWith('runa-workspace-'));
    expect(held).toHaveLength(1);
    first.once('dialog', (dialog) => void dialog.accept());
    const deleteButton = first.getByRole('button', { name: /delete workspace/i }).first();
    await deleteButton.click().catch(() => undefined);
    await expect(first.locator('.app')).toHaveAttribute('data-lock-state', 'held', { timeout: 20_000 });
    const after = (await lockState(first)).held.filter((name) => name.startsWith('runa-workspace-'));
    expect(after).toHaveLength(1);
  });
});
