import { test, expect, type Page } from '@playwright/test';

const MOCK_SETTINGS = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: {
    maxIterations: 6,
    runTimeoutMs: 120_000,
    toolTimeoutMs: 15_000,
    autoApproveReads: true,
    allowlist: [],
  },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

async function bootMock(page: Page) {
  await page.context().addInitScript((settings) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
  }, MOCK_SETTINGS);
  await page.goto('app/?mode=mock');
  await expect(page.getByTestId('mock-banner')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mock-bar')).toBeVisible();
  await expect(page.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'mock');
  await expect(page.getByTestId('composer-input')).toBeVisible();
}

function watchNetwork(page: Page) {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.includes('httpbin.org') || /\/v1\/chat\/completions/.test(url) || /\/v1\/models/.test(url)) {
      external.push(url);
    }
  });
  return external;
}

async function sendScenario(page: Page, id: string) {
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  const input = page.getByTestId('composer-input');
  await expect(input).not.toHaveValue('');
  await page.getByTestId('send-button').click();
  // The run is over when the Stop button turns back into Send.
  await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 90_000 });
}

async function openTab(page: Page, tab: string) {
  await page.getByTestId(`tab-${tab}`).click();
}

test.describe('Mock Mode — no API key, real runtime', () => {
  test('boots from ?mode=mock with the banner, demo workspace and simulated model', async ({ page }) => {
    const external = watchNetwork(page);
    await bootMock(page);

    await expect(page.getByTestId('mock-banner')).toContainText('MOCK MODE');
    await expect(page.getByTestId('mock-banner')).toContainText('Simulated model, real runtime');
    await expect(page.getByTestId('composer-mode')).toContainText('Mock Mode');
    await expect(page.locator('.workspace-picker select')).toContainText('Demo workspace');
    // Seeded demo datasets are in the real IndexedDB workspace.
    await expect(page.locator('.file-tree, .file-list, .sidebar').first()).toContainText('sales-demo.csv', { timeout: 20_000 });

    await openTab(page, 'graph');
    await expect(page.getByTestId('execution-mode')).toHaveAttribute('data-mode', 'mock');
    await expect(page.getByTestId('execution-mode')).toContainText('Mock Mode');
    expect(external).toEqual([]);
  });

  test('M01 · basic conversation, zero tool calls, simulated tokens', async ({ page }) => {
    const external = watchNetwork(page);
    await bootMock(page);
    await sendScenario(page, 'M01');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('Shared state');
    await openTab(page, 'tools');
    await expect(page.locator('.tool-trace li')).toHaveCount(0);
    await expect(page.locator('.inspector-metrics')).toContainText('SIMULATED');
    expect(external).toEqual([]);
  });

  test('M02 · calculator runs for real and the answer quotes it', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M02');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('1484');
    await openTab(page, 'tools');
    const trace = page.locator('.tool-trace li');
    await expect(trace).toHaveCount(1);
    await expect(trace.first()).toContainText('calculator');
    await expect(trace.first()).toContainText('1484');
  });

  test('M03 · CSV analysis executes csv_analyze on the demo file', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M03');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('6288000');
    await openTab(page, 'tools');
    const trace = page.locator('.tool-trace li');
    await expect(trace).toHaveCount(3);
    await expect(trace.nth(1)).toContainText('csv_analyze');
    await expect(trace.nth(1)).toContainText('Rows: 12');
  });

  test('M04 · chart artifact is rendered and saved in the workspace', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M04');
    await expect(page.locator('.chart-card').first()).toBeVisible({ timeout: 30_000 });
    await openTab(page, 'tools');
    await expect(page.locator('.tool-trace li').filter({ hasText: 'create_chart' })).toHaveCount(1);
  });

  test('M05 · JSON processing reads the config file', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M05');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('runa-demo');
    await openTab(page, 'tools');
    await expect(page.locator('.tool-trace li').filter({ hasText: 'json_process' })).toHaveCount(2);
  });

  test('M06 · document summary is written to the workspace', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M06');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('Created notes/brief-summary.md');
    await expect(page.locator('.sidebar')).toContainText('brief-summary.md', { timeout: 20_000 });
  });

  test('M07 · read → write → search chain runs three real tools', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M07');
    await openTab(page, 'tools');
    const trace = page.locator('.tool-trace li');
    await expect(trace).toHaveCount(3);
    await expect(trace.nth(0)).toContainText('workspace_read_file');
    await expect(trace.nth(1)).toContainText('workspace_write_file');
    await expect(trace.nth(2)).toContainText('workspace_search');
    await expect(page.locator('.sidebar')).toContainText('summary.md', { timeout: 20_000 });
  });

  test('M08 · approval gate pauses, then the approved overwrite runs', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M08');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('approval-approve')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.approval-reason').first()).toContainText('Overwrite existing file');
    await page.getByTestId('approval-approve').click();
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 60_000 });
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('Updated notes/policy.md');
    await openTab(page, 'tools');
    await expect(page.locator('.tool-trace li').filter({ hasText: 'workspace_write_file' })).toContainText('Updated');
  });

  test('M09 · external HTTP is blocked with no network request', async ({ page }) => {
    const external = watchNetwork(page);
    await bootMock(page);
    await sendScenario(page, 'M09');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('refuses at execution time');
    await openTab(page, 'tools');
    const trace = page.locator('.tool-trace li');
    await expect(trace).toHaveCount(1);
    await expect(trace.first()).toHaveClass(/is-error/);
    await expect(trace.first()).toContainText('Mock Mode blocks external HTTP');
    expect(external).toEqual([]);
  });

  test('M10 · checkpoints are written to IndexedDB', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M10');
    await expect(page.locator('.sidebar')).toContainText('checkpoint-demo.md', { timeout: 20_000 });
    await openTab(page, 'checkpoint');
    await expect(page.getByTestId('checkpoint-save-ms')).not.toHaveText('—');
    await expect(page.locator('.checkpoint-view')).toContainText('saved');
  });

  test('M12 · iteration limit stops the run and reports it', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M12');
    await expect(page.locator('.message-assistant .markdown').last()).toContainText('maximum number of iterations');
    await openTab(page, 'state');
    await expect(page.locator('.state-view')).toContainText('max_iterations');
  });
  test('M11 · Stop cancels the run', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M11');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('stop-button')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('stop-button').click();
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('.message-list')).toContainText('Execution cancelled');
  });

  test('mode switch during a run asks first and cancels on confirm', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M11');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('stop-button')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('confirm-mode-switch')).toBeVisible();
    await page.getByTestId('cancel-mode-switch').click();
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'mock');
    await page.getByTestId('mode-toggle').click();
    await page.getByTestId('confirm-mode-switch').click();
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('data-mode', 'real', { timeout: 30_000 });
    await expect(page.getByTestId('mock-banner')).toHaveCount(0);
  });

  test('reset demo workspace re-seeds it without touching data outside the demo', async ({ page }) => {
    await bootMock(page);
    await sendScenario(page, 'M06');
    await expect(page.locator('.sidebar')).toContainText('brief-summary.md', { timeout: 20_000 });
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByTestId('reset-demo').click();
    await expect(page.locator('.sidebar')).not.toContainText('brief-summary.md', { timeout: 30_000 });
    await expect(page.locator('.sidebar')).toContainText('sales-demo.csv');
    await expect(page.getByText('Demo workspace reset')).toBeVisible({ timeout: 20_000 });
  });

  test('landing page demo CTA routes to /app/?mode=mock', async ({ page }) => {
    await page.goto('./');
    const demo = page.getByTestId('hero-demo');
    await expect(demo).toBeVisible();
    await expect(demo).toContainText('Try Demo — No API Key Required');
    await expect(demo).toHaveAttribute('href', /\/app\/\?mode=mock$/);
    await demo.click();
    await expect(page).toHaveURL(/\/app\/\?mode=mock$/);
    await expect(page.getByTestId('mock-banner')).toBeVisible({ timeout: 30_000 });
  });
});
