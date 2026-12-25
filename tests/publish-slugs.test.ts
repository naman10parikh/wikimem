import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';
import { writeWikiPage } from '../src/core/vault.js';

describe('publishWiki slugs', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-slugs-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('publishes both pages when two folders hold the same file name', () => {
    const meta = { title: 'Acme', updated: '2026-04-01' };
    writeWikiPage(join(root, 'wiki', 'entities', 'acme.md'), 'The company itself.', { ...meta });
    writeWikiPage(join(root, 'wiki', 'sources', 'acme.md'), 'The source document.', { ...meta });

    const outDir = join(root, '_site');
    const result = publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html', 'json-feed'],
    });

    const files = readdirSync(join(outDir, 'pages'));
    expect(files).toHaveLength(result.pagesPublished);
    const all = files.map((f) => readFileSync(join(outDir, 'pages', f), 'utf-8')).join('\n');
    expect(all).toContain('The company itself.');
    expect(all).toContain('The source document.');

    const feed = JSON.parse(readFileSync(join(outDir, 'feed.json'), 'utf-8')) as { items: Array<{ id: string }> };
    expect(new Set(feed.items.map((i) => i.id)).size).toBe(2);
  });
});
