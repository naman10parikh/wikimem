import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';
import { writeWikiPage } from '../src/core/vault.js';

describe('publishWiki code', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-code-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function publishPage(content: string): string {
    writeWikiPage(join(root, 'wiki', 'page.md'), content, { title: 'Page', type: 'concept', summary: 'A page' });
    const outDir = join(root, '_site');
    publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html'],
    });
    return readFileSync(join(outDir, 'pages', 'page.html'), 'utf-8');
  }

  it('keeps a code block exactly as written', () => {
    const html = publishPage('Intro.\n\n```python\n# setup\ndef f():\n    return a < b\n- not a list\n```\n\nAfter.\n');
    expect(html).toContain(
      '<pre><code class="language-python"># setup\ndef f():\n    return a &lt; b\n- not a list</code></pre>',
    );
    expect(html).toContain('<p>After.</p>');
  });

  it('keeps inline code inside a wikilink', () => {
    expect(publishPage('See [[`x < y`]].\n')).toContain('<span class="wiki-link broken"><code>x &lt; y</code></span>');
  });

  it('escapes HTML in inline code', () => {
    const html = publishPage('Put it in a `<script>` tag, then **stop**.\n');
    expect(html).toContain('<p>Put it in a <code>&lt;script&gt;</code> tag, then <strong>stop</strong>.</p>');
    expect(html).not.toContain('<script>');
  });
});
