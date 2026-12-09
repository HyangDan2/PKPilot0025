/**
 * Real-model comparison: official LangGraph.js agent (measured in the browser,
 * results taken from the QA evidence) versus the same model called without
 * tools (pure LLM), both against the public Pollinations OpenAI-compatible
 * endpoint, anonymous tier. No credential is used or stored.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ENDPOINT = 'https://text.pollinations.ai/openai';
const MODEL = 'openai';

const prompts = [
  {
    id: 'REAL-01',
    prompt: 'Use the calculator tool to compute (1280 * 1.15) + sqrt(144). Then report the exact result.',
    expect: /1484/,
  },
  {
    id: 'REAL-02',
    prompt: 'Use the datetime tool to find the date exactly 45 days after 2026-12-10 (Asia/Seoul). Answer with the ISO date.',
    expect: /2027-01-24/,
  },
  {
    id: 'REAL-03',
    prompt: 'Create a file at notes/real.txt containing exactly "verified by a real model" using workspace_write_file, then read it back with workspace_read_file and confirm.',
    expect: /verified by a real model/i,
    requiresTools: true,
  },
];

async function call(prompt) {
  const started = Date.now();
  const response = await fetch(`${ENDPOINT}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      messages: [
        { role: 'system', content: 'Answer directly. You have no tools.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!response.ok) return { ok: false, status: response.status, body: (await response.text()).slice(0, 300), latencyMs: Date.now() - started };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let firstTokenMs = null;
  let usage = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      const line = part.split('\n').find((item) => item.startsWith('data: '));
      if (!line) continue;
      const data = line.slice(6);
      if (data === '[DONE]') continue;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        continue;
      }
      const delta = event.choices?.[0]?.delta?.content;
      if (delta) {
        if (firstTokenMs === null) firstTokenMs = Date.now() - started;
        text += delta;
      }
      if (event.usage) usage = event.usage;
    }
  }
  return { ok: true, text: text.slice(0, 1500), firstTokenMs, latencyMs: Date.now() - started, usage };
}

const pure = [];
for (const item of prompts) {
  try {
    const result = await call(item.prompt);
    pure.push({
      taskId: item.id,
      group: 'pure-llm',
      status: result.ok && item.expect.test((result.text ?? '').replace(/,(?=\d{3})/g, '')) && !item.requiresTools ? 'PASS' : 'FAIL',
      requiresTools: Boolean(item.requiresTools),
      ttftMs: result.firstTokenMs,
      latencyMs: result.latencyMs,
      tokens: result.usage?.total_tokens ?? null,
      answer: result.text ?? '',
      note: item.requiresTools ? 'No tools available: the task is a capability gap, not a reasoning failure.' : undefined,
    });
  } catch (error) {
    pure.push({ taskId: item.id, group: 'pure-llm', status: 'FAIL', requiresTools: Boolean(item.requiresTools), error: String(error).slice(0, 400) });
  }
  console.log(item.id, pure.at(-1).status, pure.at(-1).latencyMs);
}

const agentEvidence = JSON.parse(await readFile('docs/qa/real-llm.json', 'utf8'));
const workspaceEvidence = JSON.parse(await readFile('docs/qa/real-llm-workspace.json', 'utf8'));
const agentTasks = [
  ...agentEvidence.tasks.filter((task) => task.id !== 'REAL-03'),
  {
    id: 'REAL-03',
    prompt: 'Create a file at notes/real.txt containing exactly "verified by a real model" using workspace_write_file, then read it back with workspace_read_file and confirm.',
    status: workspaceEvidence.result.status,
    durationMs: workspaceEvidence.result.durationMs,
    answer: workspaceEvidence.result.answer,
    tools: workspaceEvidence.result.tools,
  },
].map((task) => ({
  taskId: task.id,
  group: 'langgraph-agent',
  status: task.status,
  requiresTools: true,
  latencyMs: task.durationMs,
  tokens: null,
  answer: (task.answer ?? '').slice(0, 1200),
  toolCount: Array.isArray(task.tools) ? task.tools.length : null,
}));

const merged = {
  generatedAt: new Date().toISOString(),
  provider: { baseUrl: ENDPOINT, model: MODEL, tier: 'anonymous free tier', credential: 'none' },
  disclaimer: 'Both groups use the same public endpoint and model. The pure group has no tools. Latency includes the shared anonymous queue and is not a controlled laboratory measurement.',
  groups: { 'langgraph-agent': agentTasks, 'pure-llm': pure },
  summary: {
    'langgraph-agent': { tasks: agentTasks.length, pass: agentTasks.filter((task) => task.status === 'PASS').length },
    'pure-llm': { tasks: pure.length, pass: pure.filter((task) => task.status === 'PASS').length },
    note: 'REAL-03 is a tool-required task; the pure LLM cannot pass it because it has no workspace access.',
  },
};

await mkdir('docs/benchmarks', { recursive: true });
await writeFile('docs/benchmarks/benchmark_real.json', JSON.stringify(merged, null, 2));

// Keep the QA evidence file consistent with all three real tasks.
const mergedEvidence = {
  ...agentEvidence,
  generatedAt: new Date().toISOString(),
  tasks: agentTasks.map((task) => ({ id: task.taskId, prompt: task.prompt, status: task.status, durationMs: task.latencyMs, answer: task.answer, tools: task.tools ?? [] })),
  status: agentTasks.every((task) => task.status === 'PASS') ? 'PASS' : 'FAIL',
  note: 'REAL-03 was re-run with a longer timeout on the same endpoint (see real-llm-workspace.json) because the anonymous queue exceeded the first run\'s 120 s wait.',
};
await writeFile('docs/qa/real-llm.json', JSON.stringify(mergedEvidence, null, 2));
console.log(JSON.stringify(merged.summary, null, 2));
