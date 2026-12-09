import { z } from 'zod';
import { normalizePath, truncate, type ToolDefinition } from './types';

const listInput = z.object({
  path: z.string().optional().describe('Folder prefix to list. Defaults to the workspace root.'),
  recursive: z.boolean().optional().describe('Include nested files (default true).'),
});

const listOutput = z.object({
  path: z.string(),
  files: z.array(z.object({ path: z.string(), kind: z.string(), size: z.number(), mime: z.string(), updatedAt: z.number() })),
  count: z.number(),
});

export const workspaceListFilesTool: ToolDefinition<z.infer<typeof listInput>, z.infer<typeof listOutput>> = {
  name: 'workspace_list_files',
  title: 'List workspace files',
  description: 'List files in the current workspace, optionally under a folder path.',
  inputSchema: listInput,
  outputSchema: listOutput,
  permission: 'read',
  async execute(args, ctx) {
    const prefix = args.path ? normalizePath(args.path) : undefined;
    const files = await ctx.workspace.listFiles({ prefix, recursive: args.recursive ?? true });
    const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
    return {
      content: sorted.length
        ? sorted.map((file) => `${file.kind === 'folder' ? '[dir]' : file.size.toString().padStart(7)}  ${file.path}`).join('\n')
        : '(no files)',
      data: {
        path: prefix ?? '/',
        files: sorted.map((file) => ({ path: file.path, kind: file.kind, size: file.size, mime: file.mime, updatedAt: file.updatedAt })),
        count: sorted.length,
      },
    };
  },
};

const readInput = z.object({
  path: z.string().describe('Workspace file path.'),
});

const readOutput = z.object({
  path: z.string(),
  mime: z.string(),
  size: z.number(),
  truncated: z.boolean(),
  content: z.string(),
});

export const workspaceReadFileTool: ToolDefinition<z.infer<typeof readInput>, z.infer<typeof readOutput>> = {
  name: 'workspace_read_file',
  title: 'Read workspace file',
  description: 'Read a UTF-8 text file from the current workspace. Binary files are rejected.',
  inputSchema: readInput,
  outputSchema: readOutput,
  permission: 'read',
  async execute(args, ctx) {
    const path = normalizePath(args.path);
    const file = await ctx.workspace.readFile(path);
    const truncated = file.content.length > ctx.maxReadBytes;
    const content = truncated ? truncate(file.content, ctx.maxReadBytes) : file.content;
    return {
      content: `File: ${path} (${file.size} bytes)\n\n${content}`,
      data: { path, mime: file.mime, size: file.size, truncated, content: truncate(content, 20_000) },
    };
  },
};

const writeInput = z.object({
  path: z.string().describe('Workspace file path to create or replace.'),
  content: z.string().describe('Full UTF-8 content of the file.'),
  overwrite: z.boolean().optional().describe('Set true to replace an existing file (the user is asked to approve).'),
  mime: z.string().optional().describe('Optional MIME type. Defaults to text/plain or application/json for .json.'),
});

const writeOutput = z.object({
  path: z.string(),
  size: z.number(),
  created: z.boolean(),
});

export const workspaceWriteFileTool: ToolDefinition<z.infer<typeof writeInput>, z.infer<typeof writeOutput>> = {
  name: 'workspace_write_file',
  title: 'Write workspace file',
  description:
    'Create a text file in the workspace, or replace one when `overwrite` is true. Replacing an existing file always requires explicit user approval, which the runtime enforces before this tool runs.',
  inputSchema: writeInput,
  outputSchema: writeOutput,
  permission: 'write',
  approvalReason: async (args, ctx) => {
    const path = normalizePath(args.path);
    if (await ctx.workspace.fileExists(path)) {
      return `Overwrite existing file: ${path}`;
    }
    return null;
  },
  async execute(args, ctx) {
    const path = normalizePath(args.path);
    const exists = await ctx.workspace.fileExists(path);
    if (exists && args.overwrite !== true) {
      throw new Error(`File already exists: ${path}. Pass overwrite=true (the user will be asked to approve).`);
    }
    const mime = args.mime ?? (path.endsWith('.json') ? 'application/json' : path.endsWith('.md') ? 'text/markdown' : path.endsWith('.csv') ? 'text/csv' : 'text/plain');
    const result = await ctx.workspace.writeFile(path, args.content, { mime, overwrite: exists });
    return {
      content: `${result.created ? 'Created' : 'Updated'} ${path} (${result.size} bytes)`,
      data: { path, size: result.size, created: result.created },
    };
  },
};

const searchInput = z.object({
  query: z.string().min(1).describe('Literal text to search for (case-insensitive).'),
  maxResults: z.number().int().positive().max(50).optional().describe('Maximum matches (default 20).'),
});

const searchOutput = z.object({
  query: z.string(),
  matches: z.array(z.object({ path: z.string(), line: z.number().optional(), snippet: z.string() })),
  count: z.number(),
});

export const workspaceSearchTool: ToolDefinition<z.infer<typeof searchInput>, z.infer<typeof searchOutput>> = {
  name: 'workspace_search',
  title: 'Search workspace',
  description: 'Search text files in the workspace for a literal string and return matching lines.',
  inputSchema: searchInput,
  outputSchema: searchOutput,
  permission: 'read',
  async execute(args, ctx) {
    const matches = await ctx.workspace.searchFiles(args.query, { maxResults: args.maxResults ?? 20 });
    return {
      content: matches.length
        ? matches.map((match) => `${match.path}${match.line ? `:${match.line}` : ''}\n  ${match.snippet}`).join('\n')
        : `No matches for "${args.query}"`,
      data: { query: args.query, matches, count: matches.length },
    };
  },
};
