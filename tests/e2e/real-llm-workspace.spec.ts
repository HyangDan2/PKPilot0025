import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assistantMessages, bootstrap, enterKey, openTab, send, waitForAnswer } from './helpers';

const ENDPOINT = 'https://text.pollinations.ai/openai';

test.describe('real provider · workspace tools', () => {
  test.skip(!process.env.REAL_LLM, 'Set REAL_LLM=1 to call the live endpoint');

  test('REAL-03 · live model writes and reads a workspace file', async ({ page }) => {
    test.setTimeout(280_000);
    await bootstrap(page);
    await enterKey(page, { baseUrl: ENDPOINT, modelId: process.env.REAL_LLM_MODEL ?? 'openai', key: 'anonymous' });
    const started = Date.now();
    await send(page, 'Create a file at notes/real.txt containing exactly "verified by a real model" using workspace_write_file, then read it back with workspace_read_file and confirm.');
    const outcome: Record<string, unknown> = { startedAt: new Date().toISOString() };
    try {
      await waitForAnswer(page, /verified by a real model/i, 220_000);
      await openTab(page, 'tools');
      const tools = await page.locator('.tool-trace li').allInnerTexts();
      const files = await page.getByTestId('file-row').allInnerTexts();
      outcome.status = tools.length >= 1 ? 'PASS' : 'FAIL';
      outcome.tools = tools.map((tool) => tool.slice(0, 160));
      outcome.files = files;
      outcome.answer = (await assistantMessages(page).last().innerText()).slice(0, 1200);
    } catch (error) {
      await openTab(page, 'tools').catch(() => undefined);
      outcome.status = 'FAIL';
      outcome.error = String(error).slice(0, 800);
      outcome.tools = await page.locator('.tool-trace li').allInnerTexts().catch(() => []);
      outcome.answer = await assistantMessages(page).last().innerText().catch(() => '');
    }
    outcome.durationMs = Date.now() - started;
    await mkdir('docs/qa', { recursive: true });
    await writeFile('docs/qa/real-llm-workspace.json', JSON.stringify({ generatedAt: new Date().toISOString(), provider: { baseUrl: ENDPOINT, model: process.env.REAL_LLM_MODEL ?? 'openai' }, task: 'REAL-03', result: outcome }, null, 2));
    expect(outcome.status).toBe('PASS');
  });
});
