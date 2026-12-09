import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderMarkdown } from '../../src/ui/Markdown';
import { buildSystemPrompt } from '../../src/agent/prompt';
import { loadSettings, saveSettings, setProviderKey, getProviderKey, DEFAULT_SETTINGS, hasProviderKey } from '../../src/app/settings';

describe('markdown / HTML XSS defence', () => {
  it('escapes raw HTML instead of rendering it', () => {
    const { html } = renderMarkdown('<img src=x onerror="alert(1)">');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('strips script and event handlers from fenced content', () => {
    const { html } = renderMarkdown('```html\n<script>alert(1)</script>\n```');
    expect(html).not.toContain('<script>');
  });

  it('neutralises javascript: links', () => {
    const { html } = renderMarkdown('[click](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
  });

  it('keeps normal markdown and allows safe links', () => {
    const { html } = renderMarkdown('**bold** [ok](https://example.com) `code`');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('https://example.com');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('sanitises a chart-like SVG payload', () => {
    const { html } = renderMarkdown('<svg onload="alert(1)"><script>alert(2)</script></svg>');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<script');
  });
});

describe('credential handling', () => {
  it('keeps the API key out of persisted settings', () => {
    const settings = { ...structuredClone(DEFAULT_SETTINGS), providers: [{ id: 'p1', name: 'P', baseUrl: 'https://x/v1', modelId: 'm', models: [], createdAt: 1 }], activeProviderId: 'p1' };
    saveSettings(settings);
    setProviderKey('p1', 'sk-super-secret-value');
    expect(getProviderKey('p1')).toBe('sk-super-secret-value');
    expect(hasProviderKey('p1')).toBe(true);
    const raw = localStorage.getItem('runa.settings.v1') ?? '';
    expect(raw).not.toContain('super-secret');
    expect(loadSettings().providers[0]).not.toHaveProperty('apiKey');
    setProviderKey('p1', '');
    expect(getProviderKey('p1')).toBeUndefined();
  });

  it('contains no eval / new Function in the runtime and tools', () => {
    const files = [
      'src/agent/graph.ts',
      'src/agent/chatModel.ts',
      'src/agent/provider.ts',
      'src/tools/calculator.ts',
      'src/tools/text.ts',
      'src/tools/json.ts',
      'src/tools/csv.ts',
      'src/tools/chart.ts',
      'src/tools/http.ts',
      'src/tools/workspace.ts',
    ];
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source, file).not.toMatch(/\beval\(/);
      expect(source, file).not.toMatch(/new\s+Function\(/);
    }
  });

  it('states the approval rule in the system prompt', () => {
    const prompt = buildSystemPrompt({ workspaceName: 'W', fileCount: 1, locale: 'en' });
    expect(prompt).toMatch(/Only the user can approve/i);
    expect(prompt).toMatch(/never approve anything/i);
    expect(prompt).toMatch(/API keys/i);
  });
});
