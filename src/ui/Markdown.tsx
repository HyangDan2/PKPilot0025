import { useEffect, useMemo, useRef, useState } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import sql from 'highlight.js/lib/languages/sql';
import markdownLang from 'highlight.js/lib/languages/markdown';

hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('python', python);
hljs.registerLanguage('py', python);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('md', markdownLang);

let codeIndex = 0;

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    code({ text, lang }) {
      codeIndex += 1;
      const language = (lang ?? '').split(/\s+/)[0]?.toLowerCase();
      let highlighted = '';
      let label = language || 'text';
      if (language && hljs.getLanguage(language)) {
        highlighted = hljs.highlight(text, { language, ignoreIllegals: true }).value;
      } else {
        highlighted = escapeHtml(text);
        label = 'text';
      }
      return `<div class="code-block" data-code-id="code-${codeIndex}"><div class="code-head"><span class="code-lang">${label}</span><button type="button" class="code-copy" data-copy-id="code-${codeIndex}">Copy</button></div><pre><code class="hljs">${highlighted}</code></pre></div>`;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safeHref = typeof href === 'string' && /^(https?:|mailto:|#|\/)/i.test(href) ? href : '#';
      const external = /^https?:/i.test(safeHref);
      return `<a href="${escapeAttribute(safeHref)}"${title ? ` title="${escapeAttribute(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${text}</a>`;
    },
    html({ text }) {
      // Raw HTML from a model or file is rendered as text, never as markup.
      return escapeHtml(text);
    },
  },
});

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

export function renderMarkdown(markdown: string): { html: string; code: Record<string, string> } {
  const codes: Record<string, string> = {};
  const source = markdown.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (match, info: string, body: string) => {
    const id = `pre-${Math.random().toString(36).slice(2, 9)}`;
    codes[id] = body;
    return match;
  });
  codeIndex = 0;
  const raw = marked.parse(source, { async: false }) as string;
  const html = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'textarea', 'button', 'object', 'embed', 'link', 'meta', 'base'],
    FORBID_ATTR: ['style', 'srcset', 'formaction'],
    ALLOW_DATA_ATTR: true,
  });
  return { html, code: codes };
}

/**
 * Renders model output as Markdown with:
 * - raw HTML escaped (a model cannot inject markup),
 * - DOMPurify as a second boundary,
 * - highlight.js for code, with a copy button wired in React.
 */
export function Markdown({ content, className }: { content: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const rendered = useMemo(() => renderMarkdown(content), [content]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const handler = async (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLButtonElement>('[data-copy-id]');
      if (!button) return;
      const id = button.dataset.copyId;
      const block = id ? root.querySelector(`[data-code-id="${id}"] pre code`) : null;
      if (!block) return;
      try {
        await navigator.clipboard.writeText(block.textContent ?? '');
        button.textContent = 'Copied';
        setCopied(id ?? null);
        setTimeout(() => {
          button.textContent = 'Copy';
          setCopied(null);
        }, 1500);
      } catch {
        button.textContent = 'Copy failed';
      }
    };
    root.addEventListener('click', handler);
    return () => root.removeEventListener('click', handler);
  }, [rendered.html]);

  return <div ref={ref} className={`markdown ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: rendered.html }} data-copied={copied ?? undefined} />;
}

export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
