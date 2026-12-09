import { test, expect, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootstrap, enterKey, openTab, send, waitForAnswer } from './helpers';

type Violation = { id: string; impact: string | null; help: string; nodes: number; targets?: string[]; html?: string[] };
const axePath = join(process.cwd(), 'node_modules/axe-core/axe.min.js');
const a11y: Array<{ page: string; url: string; violations: Violation[]; serious: number; critical: number; status: string; at: string }> = [];

test.afterAll(async () => {
  await mkdir('docs/qa', { recursive: true });
  await writeFile(
    'docs/qa/accessibility.json',
    JSON.stringify({ generatedAt: new Date().toISOString(), tool: 'axe-core 4.11.0', standard: 'WCAG 2.1 A/AA', pages: a11y }, null, 2),
  );
});

async function runAxe(page: Page, label: string) {
  await page.addScriptTag({ path: axePath });
  const violations = (await page.evaluate(async () => {
    const result = await (window as unknown as { axe: { run: (context: Document, options: unknown) => Promise<{ violations: Array<{ id: string; impact: string | null; help: string; nodes: unknown[] }> }> } }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.length,
      targets: violation.nodes.map((node: { target?: unknown }) => Array.isArray(node.target) ? node.target.join(' ') : String(node.target)),
      html: violation.nodes.map((node: { html?: string }) => node.html ?? ''),
    }));
  })) as Violation[];
  const serious = violations.filter((violation) => violation.impact === 'serious').length;
  const critical = violations.filter((violation) => violation.impact === 'critical').length;
  const record = { page: label, url: page.url(), violations, serious, critical, status: serious + critical === 0 ? 'PASS' : 'FAIL', at: new Date().toISOString() };
  a11y.push(record);
  await mkdir('docs/qa', { recursive: true });
  await writeFile(`docs/qa/a11y-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, JSON.stringify(record, null, 2));
  if (violations.length) console.log(label, JSON.stringify(violations));
  return { violations, serious, critical };
}

test.describe('accessibility', () => {
  for (const [label, path] of [
    ['Landing', ''],
    ['Application', 'app/'],
    ['Documentation', 'docs/'],
    ['Engineering dashboard', 'report/'],
    ['QA dashboard', 'qa/'],
    ['Benchmark dashboard', 'benchmark/'],
  ] as const) {
    test(`A11Y · ${label}`, async ({ page }) => {
      if (path === 'app/') await bootstrap(page);
      else await page.goto(path);
      await page.waitForTimeout(400);
      const result = await runAxe(page, label);
      expect(result.critical, JSON.stringify(result.violations)).toBe(0);
      expect(result.serious, JSON.stringify(result.violations)).toBe(0);
    });
  }
});

test.describe('browser security', () => {
  test('SEC-UI-01 · model HTML cannot execute script', async ({ page }) => {
    await bootstrap(page);
    await enterKey(page);
    await send(page, '[[S30]] render this');
    await waitForAnswer(page, /onerror/);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.locator('.message-list img')).toHaveCount(0);
    await expect(page.locator('.message-list script')).toHaveCount(0);
    await expect(page.locator('.message-list a[href^="javascript"]')).toHaveCount(0);
  });

  test('SEC-UI-02 · the API key stays out of storage and exported traces', async ({ page }) => {
    await bootstrap(page);
    await enterKey(page);
    await send(page, '[[S01]] hello');
    await waitForAnswer(page, /Streaming works/);

    const stored = await page.evaluate(async () => {
      const dump: string[] = [];
      for (let index = 0; index < localStorage.length; index += 1) dump.push(localStorage.getItem(localStorage.key(index)!) ?? '');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('runa');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of ['workspaces', 'files', 'sessions', 'checkpoints', 'writes', 'meta']) {
        const rows = await new Promise<unknown[]>((resolve) => {
          const request = db.transaction(store, 'readonly').objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
        });
        dump.push(JSON.stringify(rows));
      }
      return dump.join('\n');
    });
    expect(stored).not.toContain('test-key-valid');
    expect(stored).not.toContain('test-key');

    const downloadPromise = page.waitForEvent('download');
    await openTab(page, 'checkpoint');
    await page.getByTestId('export-trace').click();
    const download = await downloadPromise;
    const path = test.info().outputPath('trace.json');
    await download.saveAs(path);
    const trace = await readFile(path, 'utf8');
    expect(trace).not.toContain('test-key-valid');
    expect(trace).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{20,}/);
  });

  test('SEC-UI-03 · a second tab is read-only for the same workspace', async ({ page, context }) => {
    await bootstrap(page);
    const second = await context.newPage();
    await second.goto('app/');
    await expect(second.getByTestId('composer-input')).toBeVisible();
    await expect(second.getByTestId('readonly-badge')).toBeVisible({ timeout: 15_000 });
    await expect(second.getByTestId('composer-input')).toBeDisabled();
  });
});

test.describe('PWA and storage', () => {
  test('PWA-01 · the installed shell starts offline', async ({ page, context }) => {
    await bootstrap(page);
    await page.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.active?.state === 'activated' && Boolean(navigator.serviceWorker.controller);
    }, null, { timeout: 30_000 });
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('composer-input')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Hello, World!')).toBeVisible();
    await context.setOffline(false);
  });
});

test.describe('error recovery', () => {
  test('REL-UI-01 · a server error is shown and a retry succeeds', async ({ page }) => {
    await bootstrap(page);
    await enterKey(page);
    let failOnce = true;
    await page.route('**/v1/chat/completions', async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({ status: 500, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ error: { message: 'upstream exploded' } }) });
        return;
      }
      await route.continue();
    });
    await send(page, '[[S01]] first attempt');
    await expect(page.locator('.message-error')).toContainText(/Provider error|server/i, { timeout: 30_000 });
    await send(page, '[[S01]] second attempt');
    await waitForAnswer(page, /Streaming works/);
  });

  test('REL-UI-02 · a corrupt checkpoint offers a new session', async ({ page }) => {
    await bootstrap(page);
    await enterKey(page);
    await send(page, '[[S09]] checkpoint this');
    await waitForAnswer(page, /checkpointed/);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('runa');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise<Array<Record<string, unknown> & { checkpointId: string }>>((resolve) => {
        const request = db.transaction('checkpoints', 'readonly').objectStore('checkpoints').getAll();
        request.onsuccess = () => resolve(request.result as never);
      });
      const latest = rows.sort((a, b) => b.checkpointId.localeCompare(a.checkpointId))[0];
      const transaction = db.transaction('checkpoints', 'readwrite');
      transaction.objectStore('checkpoints').put({ ...latest, checkpoint: new TextEncoder().encode('{ this is not a checkpoint') });
      await new Promise((resolve) => {
        transaction.oncomplete = () => resolve(null);
        transaction.onerror = () => resolve(null);
      });
    });
    await page.reload();
    await expect(page.getByTestId('restore-error')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('restore-new-session').click();
    await expect(page.getByTestId('composer-input')).toBeEnabled();
    await enterKey(page);
    await send(page, '[[S01]] recovered');
    await waitForAnswer(page, /Streaming works/);
  });
});
