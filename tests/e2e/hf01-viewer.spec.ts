import { test, expect, type Page } from '@playwright/test';

/**
 * WO-BNA-HF01 · Workspace file viewer QA (HF01-T10 … HF01-T15).
 *
 * The viewer is read-only: it must open every seeded demo file, the files the
 * mock tools generate, and hostile uploads — without executing content.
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

async function bootMock(page: Page) {
  await page.context().addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, MOCK_SETTINGS);
  await page.goto('app/?mode=mock');
  await expect(page.getByTestId('mock-banner')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 30_000 });
}

async function openFile(page: Page, name: string) {
  const row = page.getByTestId('file-row').filter({ hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByTestId('file-open').click();
  await expect(page.getByTestId('file-viewer')).toBeVisible();
}

async function upload(page: Page, name: string, mimeType: string, buffer: Buffer) {
  const input = page.locator('.files-section input[type="file"]');
  await input.setInputFiles({ name, mimeType, buffer });
  await expect(page.getByTestId('file-row').filter({ hasText: name }).first()).toBeVisible({ timeout: 20_000 });
}

test.describe('HF01 · Workspace file viewer', () => {
  test('HF01-T10 · CSV opens as a table and the chat tab keeps history and draft', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M02');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('composer-input').fill('draft that must survive');
    await openFile(page, 'sales-demo.csv');

    const table = page.getByTestId('file-viewer-table');
    await expect(table).toBeVisible();
    await expect(table.locator('thead th').first()).toHaveText('month');
    await expect(table.locator('tbody tr')).toHaveCount(12);
    await expect(page.getByTestId('file-viewer-path')).toHaveText('data/sales-demo.csv');
    await expect(page.getByTestId('file-viewer-rows')).toContainText('12');
    await expect(page.locator('.message-list')).not.toBeVisible();

    await page.getByTestId('tab-chat').click();
    await expect(page.getByTestId('composer-input')).toHaveValue('draft that must survive');
    await page.getByTestId('tab-file').click();
    await expect(page.getByTestId('file-viewer-table')).toBeVisible();
    await page.getByTestId('file-viewer-close').click();
    await expect(page.getByTestId('main-tabs')).toHaveCount(0);
    await expect(page.locator('.message-list')).toBeVisible();
  });

  test('HF01-T11 · JSON is formatted and Markdown is rendered', async ({ page }) => {
    await bootMock(page);
    await openFile(page, 'demo.json');
    const json = page.getByTestId('file-viewer-json');
    await expect(json).toContainText('"model"');
    await expect(json).toContainText('\n  "model": {');
    await page.getByTestId('tab-chat').click();

    await openFile(page, 'demo-brief.md');
    await expect(page.locator('.file-viewer-markdown h1')).toContainText('Aurora Sensor');
    await expect(page.locator('.file-viewer-markdown li').first()).toContainText('BLE variant');
  });

  test('HF01-T12 · a tool-generated chart (SVG + JSON) opens from the workspace', async ({ page }) => {
    await bootMock(page);
    await page.getByTestId('scenario-select').selectOption('M04');
    await page.getByTestId('use-sample-prompt').click();
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout: 90_000 });
    await expect(page.locator('.chart-card').first()).toBeVisible({ timeout: 30_000 });

    const svgRow = page.getByTestId('file-row').filter({ hasText: '.svg' }).first();
    await expect(svgRow).toBeVisible({ timeout: 20_000 });
    await svgRow.getByTestId('file-open').click();
    await expect(page.getByTestId('file-viewer-svg')).toBeVisible({ timeout: 20_000 });
    const src = await page.getByTestId('file-viewer-svg').getAttribute('src');
    expect(src).toMatch(/^blob:/);
  });

  test('HF01-T13 · images, empty files and unsupported binary files degrade clearly', async ({ page }) => {
    await bootMock(page);
    // 1×1 PNG
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await upload(page, 'pixel.png', 'image/png', png);
    await openFile(page, 'pixel.png');
    await expect(page.getByTestId('file-viewer-image')).toBeVisible();
    await page.getByTestId('file-viewer-close').click();

    await upload(page, 'empty.txt', 'text/plain', Buffer.from(''));
    await openFile(page, 'empty.txt');
    await expect(page.getByTestId('file-viewer-empty')).toBeVisible();
    await page.getByTestId('file-viewer-close').click();

    await upload(page, 'firmware.bin', 'application/octet-stream', Buffer.from([0x00, 0xff, 0x13, 0x37, 0x00, 0x42]));
    await openFile(page, 'firmware.bin');
    await expect(page.getByTestId('file-viewer-binary')).toBeVisible();
    await expect(page.getByTestId('file-viewer-download')).toBeVisible();
  });

  test('HF01-T14 · a malicious SVG is sanitized before display (no script execution)', async ({ page }) => {
    await bootMock(page);
    let executed = false;
    page.on('dialog', async (dialog) => {
      executed = true;
      await dialog.dismiss();
    });
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" onload="alert('xss')">
      <script>alert('xss')</script>
      <a xlink:href="javascript:alert('xss')"><rect width="100" height="100" fill="red"/></a>
      <image href="https://example.com/tracker.png"/>
    </svg>`;
    await upload(page, 'hostile.svg', 'image/svg+xml', Buffer.from(hostile));
    await openFile(page, 'hostile.svg');
    await expect(page.getByTestId('file-viewer-svg')).toBeVisible();
    expect(executed).toBe(false);
    const img = page.getByTestId('file-viewer-svg');
    const src = (await img.getAttribute('src')) ?? '';
    expect(src).toMatch(/^blob:/);
    // No script, event handler or external reference survives into the document.
    const html = await page.evaluate(() => document.body.innerHTML);
    expect(html).not.toContain('onload="alert');
    expect(html).not.toContain('example.com/tracker.png');
    await expect(page.locator('.file-viewer-note').first()).toContainText('Unsafe SVG');
  });

  test('HF01-T15 · a PDF opens in the browser preview with a download fallback', async ({ page }) => {
    await bootMock(page);
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
      'latin1',
    );
    await upload(page, 'spec.pdf', 'application/pdf', pdf);
    await openFile(page, 'spec.pdf');
    await expect(page.getByTestId('file-viewer-pdf')).toBeVisible();
    await expect(page.getByTestId('file-viewer-download')).toBeVisible();
  });
});
