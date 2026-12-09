import { expect, type Page } from '@playwright/test';

export const MOCK_BASE = 'http://127.0.0.1:4280/v1';
export const NO_CORS_BASE = 'http://127.0.0.1:4281/v1';
export const TEST_KEY = 'test-key-valid';

export type BootstrapOptions = {
  locale?: 'en' | 'ko' | 'ja';
  theme?: 'dark' | 'light' | 'system';
  baseUrl?: string;
  modelId?: string;
  maxIterations?: number;
  viewport?: { width: number; height: number };
};

export function settingsFor(options: BootstrapOptions = {}) {
  return {
    version: 1,
    theme: options.theme ?? 'dark',
    locale: options.locale ?? 'en',
    onboardingDone: true,
    tutorialDone: true,
    providers: [
      {
        id: 'p_e2e',
        name: 'E2E provider',
        baseUrl: options.baseUrl ?? MOCK_BASE,
        modelId: options.modelId ?? 'mock-model-1',
        models: ['mock-model-1', 'timeout-model'],
        createdAt: 1,
      },
    ],
    activeProviderId: 'p_e2e',
    runtime: {
      maxIterations: options.maxIterations ?? 6,
      runTimeoutMs: 120_000,
      toolTimeoutMs: 15_000,
      autoApproveReads: true,
      allowlist: [],
    },
    ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
  };
}

export async function bootstrap(page: Page, options: BootstrapOptions = {}) {
  const settings = settingsFor(options);
  await page.context().addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, settings);
  await page.goto('app/');
  await expect(page.getByTestId('composer-input')).toBeVisible();
  await expect(page.getByTestId('readiness')).toBeAttached();
}

/** Enter the provider key through the real Settings UI (memory-only by design). */
export async function enterKey(page: Page, options: { baseUrl?: string; modelId?: string; key?: string } = {}) {
  await page.getByTestId('open-settings').click();
  await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
  if (options.baseUrl) await page.getByTestId('provider-baseurl').fill(options.baseUrl);
  if (options.modelId) await page.getByTestId('provider-model').fill(options.modelId);
  await page.getByTestId('provider-key').fill(options.key ?? TEST_KEY);
  await page.getByTestId('provider-save').click();
  await expect(page.getByText('Provider saved')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('composer-input')).toBeVisible();
}

export async function send(page: Page, text: string) {
  const input = page.getByTestId('composer-input');
  await input.fill(text);
  await expect(input).toHaveValue(text);
  await page.getByTestId('send-button').click();
}

export function assistantMessages(page: Page) {
  return page.locator('.message-assistant .markdown');
}

export async function waitForAnswer(page: Page, text: string | RegExp, timeout = 60_000) {
  await expect(assistantMessages(page).last()).toContainText(text, { timeout });
  // A run can still be streaming when the text matches; wait until it has
  // finished so the next step sees a completed checkpoint.
  await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout });
}

export async function openTab(page: Page, tab: 'graph' | 'timeline' | 'tools' | 'state' | 'checkpoint') {
  await page.getByTestId(`tab-${tab}`).click();
}

export async function openSettingsCategory(page: Page, label: string) {
  await page.getByTestId('open-settings').click();
  await page.getByRole('button', { name: label, exact: true }).click();
}

export async function openSample(page: Page, title: string) {
  await page.getByTestId('open-samples').click();
  await expect(page.getByRole('dialog', { name: 'Sample library' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(page.getByTestId('composer-input')).toBeVisible();
}

export async function resetMockLog(page: Page) {
  await page.request.delete('http://127.0.0.1:4280/__log');
}

export async function mockLog(page: Page): Promise<Array<{ at: number; model: string; messages: number; toolMessages: number; hasTools: boolean; auth: string }>> {
  const response = await page.request.get('http://127.0.0.1:4280/__log');
  const body = (await response.json()) as { entries: Array<{ at: number; model: string; messages: number; toolMessages: number; hasTools: boolean; auth: string }> };
  return body.entries;
}
