import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';

describe('publishWiki frontmatter', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-frontmatter-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('publishes pages whose category is a list or whose summary is a number', () => {
    writeFileSync(join(root, 'wiki', 'a.md'), '---\ntitle: Listed\ncategory: [paper, nlp]\n---\n\nOne.\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'b.md'), '---\ntitle: Numbered\ntype: source\nsummary: 1984\n---\n\nTwo.\n', 'utf-8');

    const outDir = join(root, '_site');
    const result = publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html', 'rss', 'json-feed', 'digest'],
    });

    expect(result.pagesPublished).toBe(2);
    expect(existsSync(join(outDir, 'pages', 'a.html'))).toBe(true);
    expect(readFileSync(join(outDir, 'feed.xml'), 'utf-8')).toContain('<description>1984</description>');
  });
});
