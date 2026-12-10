import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseLanguageModelCallOptions } from '@langchain/core/language_models/base';
import { AIMessage, AIMessageChunk, HumanMessage, isToolMessage, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import type { Locale } from '../i18n';
import {
  MOCK_DEFAULT_STEP_DELAY_MS,
  MOCK_DEFAULT_STREAM_DELAY_MS,
  parseGroupedLines,
  renderTemplates,
  resolveMockScenario,
  scenarioTitle,
  unsupportedText,
  type MockResolution,
  type MockScenario,
  type MockStep,
} from './mockScenarios';

export type MockResolutionInfo = {
  scenarioId?: string;
  title?: string;
  unsupported: boolean;
  matchedKeywords: string[];
};

export type MockModelFields = {
  locale: Locale;
  /** Per-token delay used only to make streaming visible. Recorded as simulated. */
  streamDelayMs?: number;
  /** Delay before each simulated model response. Recorded as simulated. */
  stepDelayMs?: number;
  onSimulatedDelay?: (durationMs: number) => void;
  onResolution?: (info: MockResolutionInfo) => void;
};

type MockTurn =
  | { kind: 'text'; text: string; scenario?: MockScenario }
  | { kind: 'tool'; name: string; args: Record<string, unknown>; scenario?: MockScenario };

function abortError(): Error {
  const error = new Error('The run was cancelled');
  error.name = 'AbortError';
  return error;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) return Promise.reject(abortError());
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(abortError());
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function messageText(content: BaseMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''))
      .join('');
  }
  return '';
}

function lastHumanIndex(messages: BaseMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index] instanceof HumanMessage) return index;
  }
  return -1;
}

function preview(content: string, limit = 700): string {
  const text = content.trim();
  return text.length > limit ? `${text.slice(0, limit)}…[truncated]` : text;
}

function resultsSection(toolMessages: BaseMessage[]): string {
  if (!toolMessages.length) return '';
  const lines = toolMessages.map((message) => {
    const name = (message as { name?: string }).name ?? 'tool';
    const status = (message as { status?: string }).status === 'error' ? 'error' : 'ok';
    return `- \`${name}\` (${status}):\n\n\`\`\`\n${preview(messageText(message.content), 700)}\n\`\`\``;
  });
  return `\n\n---\n**Actual tool results** (executed by the real runtime, not simulated):\n\n${lines.join('\n')}`;
}

/**
 * Simulated chat model for Mock Mode.
 *
 * This sits exactly where OpenAICompatibleChatModel sits: it receives the same
 * message array from the same graph node and returns the same AIMessage /
 * AIMessageChunk shape, including `tool_calls`. It never performs I/O and has
 * no access to provider credentials, the workspace or the network. Tools run
 * afterwards in LangGraph's real tool node.
 *
 * LangChain's `FakeToolCallingModel` / `FakeStreamingChatModel` in
 * `@langchain/core/utils/testing` were evaluated first: they replay a fixed
 * list of responses and cannot resolve a scenario from the conversation or
 * derive tool arguments from earlier tool results, and they are test-only
 * utilities that should not ship in the application bundle. See
 * CODE_AUDIT_REPORT.md (AUD-024).
 */
export class MockLLMAdapter extends BaseChatModel<BaseLanguageModelCallOptions> {
  readonly locale: Locale;
  readonly streamDelayMs: number;
  readonly stepDelayMs: number;
  onSimulatedDelay?: (durationMs: number) => void;
  onResolution?: (info: MockResolutionInfo) => void;
  lastResolution: MockResolution | null = null;
  private callSeq = 0;
  simulatedDelayMs = 0;

  constructor(fields: MockModelFields) {
    super({});
    this.locale = fields.locale;
    this.streamDelayMs = fields.streamDelayMs ?? MOCK_DEFAULT_STREAM_DELAY_MS;
    this.stepDelayMs = fields.stepDelayMs ?? MOCK_DEFAULT_STEP_DELAY_MS;
    this.onSimulatedDelay = fields.onSimulatedDelay;
    this.onResolution = fields.onResolution;
  }

  _llmType(): string {
    return 'runa-mock';
  }

  /** Record artificial delay so the inspector can separate it from real runtime time. */
  private noteDelay(durationMs: number): void {
    if (durationMs <= 0) return;
    this.simulatedDelayMs += durationMs;
    this.onSimulatedDelay?.(this.simulatedDelayMs);
  }

  private resolve(messages: BaseMessage[]): MockResolution {
    const human = lastHumanIndex(messages);
    const prompt = human >= 0 ? messageText(messages[human].content) : '';
    const resolution = resolveMockScenario(prompt);
    if (resolution.kind === 'scenario') {
      if (this.lastResolution?.kind !== 'scenario' || this.lastResolution.scenario.id !== resolution.scenario.id) {
        this.onResolution?.({
          scenarioId: resolution.scenario.id,
          title: scenarioTitle(resolution.scenario, this.locale),
          unsupported: false,
          matchedKeywords: resolution.matched,
        });
      }
    } else if (this.lastResolution?.kind !== 'unsupported') {
      this.onResolution?.({ unsupported: true, matchedKeywords: [] });
    }
    this.lastResolution = resolution;
    return resolution;
  }

  private buildTurn(messages: BaseMessage[]): MockTurn {
    const resolution = this.resolve(messages);
    if (resolution.kind === 'unsupported') {
      return { kind: 'text', text: unsupportedText(this.locale) };
    }
    const scenario = resolution.scenario;
    const human = lastHumanIndex(messages);
    const turnMessages = messages.slice(human + 1);
    const toolMessages = turnMessages.filter((message) => isToolMessage(message));
    const toolContents = toolMessages.map((message) => messageText(message.content));
    const failed = toolMessages.find((message) => (message as { status?: string }).status === 'error');

    const steps = scenario.steps;
    const position = Math.min(toolMessages.length, steps.length - 1);
    const step: MockStep = steps[position];

    if (failed && step.kind !== 'final') {
      const failedName = (failed as { name?: string }).name ?? 'tool';
      const reason = scenario.errorNote ?? 'A tool call did not succeed, so the run stopped instead of inventing a result.';
      return {
        kind: 'text',
        scenario,
        text: `${reason}\n\nThe \`${failedName}\` tool returned an error:\n\n\`\`\`\n${preview(messageText(failed.content), 500)}\n\`\`\`\n\nMock Mode does not retry with a fabricated success.`,
      };
    }

    if (step.kind === 'tool') {
      return { kind: 'tool', scenario, name: step.name, args: renderTemplates(step.args, toolContents) as Record<string, unknown> };
    }

    if (step.kind === 'chart') {
      const sourceContent = toolContents[step.from.step] ?? '';
      const { categories, values } = parseGroupedLines(sourceContent);
      if (!categories.length) {
        return {
          kind: 'text',
          scenario,
          text: 'The chart step needs an aggregated tool result to plot, and none was available, so no chart was drawn.',
        };
      }
      return {
        kind: 'tool',
        scenario,
        name: 'create_chart',
        args: {
          type: step.type,
          title: step.title,
          categories: categories.slice(0, 12),
          series: [{ name: step.yLabel ?? 'Value', values: values.slice(0, 12) }],
          ...(step.xLabel ? { xLabel: step.xLabel } : {}),
          ...(step.yLabel ? { yLabel: step.yLabel } : {}),
        },
      };
    }

    const text = step.includeResults ? `${step.text}${resultsSection(toolMessages)}` : step.text;
    return { kind: 'text', scenario, text };
  }

  private nextCallId(scenario: MockScenario | undefined): string {
    this.callSeq += 1;
    return `call_mock_${scenario?.id ?? 'x'}_${this.callSeq}`;
  }

  async _generate(messages: BaseMessage[], _options: BaseLanguageModelCallOptions): Promise<ChatResult> {
    const turn = this.buildTurn(messages);
    if (turn.kind === 'tool') {
      const id = this.nextCallId(turn.scenario);
      const message = new AIMessage({
        content: '',
        tool_calls: [{ id, name: turn.name, args: turn.args, type: 'tool_call' }],
        response_metadata: { model: 'runa-mock', simulated: true },
      });
      return { generations: [{ text: '', message }] };
    }
    const message = new AIMessage({ content: turn.text, response_metadata: { model: 'runa-mock', simulated: true } });
    return { generations: [{ text: turn.text, message }] };
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options: BaseLanguageModelCallOptions,
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const signal = options.signal ?? undefined;
    const turn = this.buildTurn(messages);
    const stepDelay = turn.scenario?.stepDelayMs ?? this.stepDelayMs;
    if (stepDelay > 0) {
      const started = Date.now();
      await sleep(stepDelay, signal);
      this.noteDelay(Date.now() - started);
    }

    if (turn.kind === 'tool') {
      const id = this.nextCallId(turn.scenario);
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          tool_calls: [{ id, name: turn.name, args: turn.args, type: 'tool_call' }],
          response_metadata: { model: 'runa-mock', simulated: true },
        }),
      });
      return;
    }

    const tokens = turn.text.match(/\S+\s*/g) ?? [turn.text];
    for (const token of tokens) {
      if (signal?.aborted) throw abortError();
      await runManager?.handleLLMNewToken(token);
      yield new ChatGenerationChunk({
        text: token,
        message: new AIMessageChunk({ content: token }),
      });
      if (this.streamDelayMs > 0) {
        const started = Date.now();
        await sleep(this.streamDelayMs, signal);
        this.noteDelay(Date.now() - started);
      }
    }
    yield new ChatGenerationChunk({
      text: '',
      message: new AIMessageChunk({ content: '', response_metadata: { model: 'runa-mock', simulated: true } }),
    });
  }
}

export function createMockModel(fields: MockModelFields): MockLLMAdapter {
  return new MockLLMAdapter(fields);
}
