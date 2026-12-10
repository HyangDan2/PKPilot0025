import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { OpenAIToolSchema } from './chatModel';
import { OpenAICompatibleChatModel } from './chatModel';
import { MockLLMAdapter, type MockModelFields } from './mockModel';
import type { ExecutionMode } from './executionMode';

export type RealModelInput = {
  baseUrl: string;
  modelId: string;
  /** Read lazily, at request time, and never stored. */
  getApiKey: () => string | undefined;
  tools: OpenAIToolSchema[];
  temperature?: number;
  requestTimeoutMs?: number;
};

export type ModelFactoryInput =
  | { mode: 'real'; real: RealModelInput }
  | { mode: 'mock'; mock: MockModelFields };

/**
 * The only place where Real Mode and Mock Mode diverge.
 *
 * Everything above this boundary — AgentRuntime, buildAgentGraph, AgentState,
 * ALL_TOOLS, IndexedDbCheckpointSaver, the event stream and the inspector —
 * receives a `BaseChatModel` and cannot tell the two modes apart. The mock
 * branch never receives the provider profile, so it cannot read a base URL or
 * an API key even by accident.
 */
export function createChatModel(input: ModelFactoryInput): BaseChatModel {
  if (input.mode === 'mock') {
    return new MockLLMAdapter(input.mock);
  }
  return new OpenAICompatibleChatModel({
    baseUrl: input.real.baseUrl,
    getApiKey: input.real.getApiKey,
    model: input.real.modelId,
    tools: input.real.tools,
    temperature: input.real.temperature ?? 0.2,
    requestTimeoutMs: input.real.requestTimeoutMs,
  });
}

export type ModelMode = ExecutionMode;
