import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../extension/webview/markdown.js';

describe('webview markdown renderer', () => {
  it('escapes raw HTML', () => {
    const html = renderMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('only linkifies http(s) urls and escapes attribute quotes', () => {
    const bad = renderMarkdown('[x](javascript:alert(1))');
    expect(bad).not.toContain('data-url');
    const good = renderMarkdown('[a](https://x.com/a?b="1")');
    expect(good).toContain('data-url="https://x.com/a?b=&quot;1&quot;"');
    expect(good).not.toMatch(/data-url="[^"]*"[^>]*"1"/);
  });

  it('renders headings, lists, quotes, tables', () => {
    const html = renderMarkdown('# T\n\n- a\n- b\n\n1. x\n\n> q\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h2>T</h2>');
    expect(html).toContain('<ul><li>a</li><li>b</li></ul>');
    expect(html).toContain('<ol><li>x</li></ol>');
    expect(html).toContain('<blockquote>q</blockquote>');
    expect(html).toContain('<th>a</th>');
    expect(html).toContain('<td>2</td>');
  });

  it('renders code blocks with copy button and tolerates unclosed fences (streaming)', () => {
    const closed = renderMarkdown('```ts\nconst a = "<b>";\n```');
    expect(closed).toContain('data-copy');
    expect(closed).toContain('&lt;b&gt;');
    const open = renderMarkdown('```py\nprint(1)');
    expect(open).toContain('print(1)');
  });

  it('makes file-like inline code clickable but not versions', () => {
    expect(renderMarkdown('`src/app.ts:12`')).toContain('data-path="src/app.ts"');
    expect(renderMarkdown('`1.2.3`')).not.toContain('data-path');
    expect(renderMarkdown('`npm install`')).not.toContain('data-path');
  });
});
