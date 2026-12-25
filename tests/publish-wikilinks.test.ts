import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';
import { writeWikiPage } from '../src/core/vault.js';

describe('publishWiki wikilinks', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-wikilinks-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function publishNotes(content: string): string {
    const wiki = join(root, 'wiki');
    writeWikiPage(join(wiki, 'rag.md'), 'The target.', { title: 'Retrieval-Augmented Generation', type: 'concept' });
    writeWikiPage(join(wiki, 'guide.md'), 'A saved web page.', { title: 'Guide | Site', type: 'source' });
    writeWikiPage(join(wiki, 'notes.md'), content, { title: 'Notes', type: 'concept' });

    const outDir = join(root, '_site');
    publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html'],
    });
    return readFileSync(join(outDir, 'pages', 'notes.html'), 'utf-8');
  }

  it('links by alias, heading and file name, and still marks a missing page', () => {
    const html = publishNotes(
      'See [[Retrieval-Augmented Generation|the method]], [[Retrieval-Augmented Generation#Limits]], [[rag]] and [[Nowhere]].',
    );
    expect(html).toContain('<a href="rag.html" class="wiki-link">the method</a>');
    expect(html).toContain('<a href="rag.html" class="wiki-link">Retrieval-Augmented Generation#Limits</a>');
    expect(html).toContain('<a href="rag.html" class="wiki-link">rag</a>');
    expect(html).toContain('<a href="rag.html">the method</a>');
    expect(html.match(/wiki-link broken/g)).toHaveLength(1);
  });

  it('keeps the whole name of a page whose title holds a bar', () => {
    const html = publishNotes('See [[Guide | Site]].');
    expect(html).toContain('<a href="guide.html" class="wiki-link">Guide | Site</a>');
    expect(html).toContain('<a href="guide.html">Guide | Site</a>');
  });
});
