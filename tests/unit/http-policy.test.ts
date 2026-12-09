import { describe, it, expect, vi, afterEach } from 'vitest';
import { isPrivateHost, parseTargetUrl, httpRequestTool } from '../../src/tools/http';
import type { ToolContext } from '../../src/tools/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

const context: ToolContext = {
  workspace: {} as never,
  sessionId: 's',
  workspaceId: 'w',
  allowlist: ['api.example.com'],
  httpTimeoutMs: 1000,
  maxHttpBytes: 1000,
  maxReadBytes: 1000,
};

describe('external request policy', () => {
  it('recognises private, loopback and internal hosts', () => {
    for (const host of ['localhost', '127.0.0.1', '10.0.0.4', '192.168.1.2', '172.16.0.1', '172.31.255.255', '169.254.169.254', '::1', 'fc00::1', 'fe80::1', 'printer.local', 'db.internal', '2130706433']) {
      expect(isPrivateHost(host), host).toBe(true);
    }
    for (const host of ['example.com', 'api.openai.com', '172.32.0.1']) {
      expect(isPrivateHost(host), host).toBe(false);
    }
  });

  it('rejects unsafe URLs outright', () => {
    expect(() => parseTargetUrl('ftp://example.com')).toThrow(/Only http/);
    expect(() => parseTargetUrl('https://user:pass@example.com')).toThrow(/Credentials/);
    expect(() => parseTargetUrl('http://localhost:1234')).toThrow(/blocked/);
    expect(parseTargetUrl('https://example.com/a').hostname).toBe('example.com');
  });

  it('requires approval except for allowlisted GETs', () => {
    expect(httpRequestTool.approvalReason?.({ method: 'GET', url: 'https://api.example.com/data' }, context)).toBeNull();
    expect(httpRequestTool.approvalReason?.({ method: 'GET', url: 'https://other.example.com/data' }, context)).toContain('GET');
    expect(httpRequestTool.approvalReason?.({ method: 'POST', url: 'https://api.example.com/data' }, context)).toContain('POST');
    expect(() => httpRequestTool.approvalReason?.({ method: 'GET', url: 'http://127.0.0.1/' }, context)).toThrow();
  });

  it('blocks mixed content before fetching', async () => {
    vi.stubGlobal('location', { protocol: 'https:' });
    await expect(
      httpRequestTool.execute(
        { method: 'GET', url: 'http://example.com/', headers: {}, timeoutMs: 500 } as never,
        context,
      ),
    ).rejects.toMatchObject({ kind: 'mixed_content' });
  });
});
