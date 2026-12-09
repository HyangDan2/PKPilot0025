import type { ToolWorkspace } from '../tools/types';
import {
  fileExists as storeFileExists,
  listEntries,
  readFileText,
  searchFiles,
  writeFile as storeWriteFile,
} from '../storage/workspaceStore';

export function createToolWorkspace(workspaceId: string): ToolWorkspace {
  return {
    async listFiles(options) {
      const entries = await listEntries(workspaceId, options);
      return entries.map((entry) => ({
        path: entry.path,
        name: entry.name,
        kind: entry.kind,
        mime: entry.mime,
        size: entry.size,
        updatedAt: entry.updatedAt,
      }));
    },
    async readFile(path) {
      return readFileText(workspaceId, path);
    },
    async fileExists(path) {
      return storeFileExists(workspaceId, path);
    },
    async writeFile(path, content, options) {
      return storeWriteFile(workspaceId, path, content, options);
    },
    async searchFiles(query, options) {
      return searchFiles(workspaceId, query, options);
    },
  };
}
