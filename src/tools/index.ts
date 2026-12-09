import type { OpenAIToolSchema } from '../agent/chatModel';
import { calculatorTool } from './calculator';
import { datetimeTool } from './datetime';
import { textProcessTool } from './text';
import { jsonProcessTool } from './json';
import { csvAnalyzeTool } from './csv';
import {
  workspaceListFilesTool,
  workspaceReadFileTool,
  workspaceSearchTool,
  workspaceWriteFileTool,
} from './workspace';
import { httpRequestTool } from './http';
import { createChartTool } from './chart';
import { zodToJsonSchema } from './jsonSchema';
import type { ToolDefinition } from './types';

/** The 11 built-in tools required by BNA-04. */
export const ALL_TOOLS: ToolDefinition[] = [
  calculatorTool,
  datetimeTool,
  textProcessTool,
  jsonProcessTool,
  csvAnalyzeTool,
  workspaceListFilesTool,
  workspaceReadFileTool,
  workspaceWriteFileTool,
  workspaceSearchTool,
  httpRequestTool,
  createChartTool,
];

export const TOOL_NAMES = ALL_TOOLS.map((tool) => tool.name);

export function findTool(name: string, tools: ToolDefinition[] = ALL_TOOLS): ToolDefinition | undefined {
  return tools.find((tool) => tool.name === name);
}

export function openAIToolSchemas(tools: ToolDefinition[] = ALL_TOOLS): OpenAIToolSchema[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: zodToJsonSchema(tool.inputSchema),
    },
  }));
}
