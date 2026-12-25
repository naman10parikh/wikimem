import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';
import { writeWikiPage } from '../src/core/vault.js';

describe('publishWiki urls', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-urls-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('encodes file names that hold URL or XML characters', () => {
    writeWikiPage(join(root, 'wiki', 'r&d.md'), 'Uses [[C Sharp]].', { title: 'Research', type: 'concept' });
    writeWikiPage(join(root, 'wiki', 'c#.md'), 'A language.', { title: 'C Sharp', type: 'concept' });

    const outDir = join(root, '_site');
    publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html', 'rss', 'json-feed'],
    });

    const rss = readFileSync(join(outDir, 'feed.xml'), 'utf-8');
    expect(rss).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    expect(rss).toContain('<link>https://example.com/pages/r%26d.html</link>');

    expect(existsSync(join(outDir, 'pages', 'c#.html'))).toBe(true);
    expect(readFileSync(join(outDir, 'index.html'), 'utf-8')).toContain('href="pages/c%23.html"');
    expect(readFileSync(join(outDir, 'pages', 'r&d.html'), 'utf-8')).toContain('href="c%23.html" class="wiki-link"');

    const feed = JSON.parse(readFileSync(join(outDir, 'feed.json'), 'utf-8')) as { items: Array<{ url: string }> };
    expect(feed.items.map((i) => i.url)).toContain('https://example.com/pages/c%23.html');
  });
});
