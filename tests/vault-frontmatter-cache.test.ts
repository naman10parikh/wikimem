import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWikiPage } from '../src/core/vault.js';

describe('readWikiPage frontmatter', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-frontmatter-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reads what is on disk after a caller has edited an earlier result', () => {
    const pagePath = join(root, 'rag.md');
    writeFileSync(pagePath, '---\ntitle: RAG\ntype: concepts\ntags: [search]\n---\n\nBody.\n', 'utf-8');

    const first = readWikiPage(pagePath);
    first.frontmatter['category'] = first.frontmatter['type'];
    delete first.frontmatter['type'];
    (first.frontmatter['tags'] as string[]).push('extra');

    expect(readWikiPage(pagePath).frontmatter).toEqual({ title: 'RAG', type: 'concepts', tags: ['search'] });
  });
});
