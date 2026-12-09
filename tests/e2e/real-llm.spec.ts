import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assistantMessages, bootstrap, enterKey, openTab, send, waitForAnswer } from './helpers';

/**
 * QA-05 / BNA-05 real-provider verification.
 *
 * This suite talks to a live, publicly reachable OpenAI-compatible endpoint
 * (Pollinations, anonymous tier, model "openai"). It is not the mock fixture:
 * the model decides the tool calls. It runs only with REAL_LLM=1 so an offline
 * CI does not fail on the third-party service; the generated evidence states
 * which endpoint and model were used.
 */
const ENDPOINT = 'https://text.pollinations.ai/openai';
const MODEL = process.env.REAL_LLM_MODEL ?? 'openai';

type TaskResult = {
  id: string;
  prompt: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  answer: string;
  tools: string[];
  error?: string;
};

const results: TaskResult[] = [];

test.describe('real provider verification', () => {
  test.skip(!process.env.REAL_LLM, 'Set REAL_LLM=1 to call the live endpoint');

  test('REAL-01 · live model selects and executes tools', async ({ page }) => {
    test.setTimeout(300_000);
    await bootstrap(page);
    await enterKey(page, { baseUrl: ENDPOINT, modelId: MODEL, key: 'anonymous' });

    const tasks = [
      {
        id: 'REAL-01',
        prompt: 'Use the calculator tool to compute (1280 * 1.15) + sqrt(144). Then report the exact result.',
        expect: /1484/,
        tool: 'calculator',
      },
      {
        id: 'REAL-02',
        prompt: 'Use the datetime tool to find the date exactly 45 days after 2026-12-10 (Asia/Seoul). Answer with the ISO date.',
        expect: /2027-01-24/,
        tool: 'datetime',
      },
      {
        id: 'REAL-03',
        prompt: 'Use the workspace tools to create a file at notes/real.txt with the content "verified by a real model", then read it back and confirm the content.',
        expect: /verified by a real model/,
        tool: 'workspace_write_file',
      },
    ];

    for (const task of tasks) {
      const started = Date.now();
      await send(page, task.prompt);
      try {
        await waitForAnswer(page, task.expect, 120_000);
        await expect(page.locator('.message-error')).toHaveCount(0);
        const answer = (await assistantMessages(page).last().innerText()).slice(0, 1200);
        await openTab(page, 'tools');
        const tools = await page.locator('.tool-trace li .tool-trace-name').allInnerTexts().catch(async () =>
          page.locator('.tool-trace li').evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').slice(0, 120))),
        );
        const used = await page.locator('.tool-trace li').count();
        results.push({ id: task.id, prompt: task.prompt, status: used > 0 ? 'PASS' : 'FAIL', durationMs: Date.now() - started, answer, tools: tools.length ? tools : [`${used} tool result(s)`] });
        await openTab(page, 'graph');
      } catch (error) {
        results.push({ id: task.id, prompt: task.prompt, status: 'FAIL', durationMs: Date.now() - started, answer: '', tools: [], error: String(error).slice(0, 800) });
      }
    }

    await mkdir('docs/qa', { recursive: true });
    await writeFile(
      'docs/qa/real-llm.json',
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          provider: { baseUrl: ENDPOINT, model: MODEL, tier: 'anonymous free tier', credential: 'none (anonymous)' },
          runtime: 'official @langchain/langgraph in Chromium, production build',
          tasks: results,
          status: results.every((task) => task.status === 'PASS') ? 'PASS' : 'FAIL',
        },
        null,
        2,
      ),
    );
    expect(results.filter((task) => task.status === 'PASS').length).toBeGreaterThanOrEqual(2);
  });
});
