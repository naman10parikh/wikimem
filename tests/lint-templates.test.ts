import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lintWiki } from '../src/core/lint.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const stubProvider: LLMProvider = {
  name: 'stub',
  async chat() {
    return { content: '', model: 'stub', tokensUsed: { input: 0, output: 0 } };
  },
  async isAvailable() {
    return true;
  },
};

describe('lint and the page starters in wiki/_templates', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-lint-templates-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    const config = getVaultConfig(root);
    writeWikiPage(join(config.wikiDir, '_templates', 'sources', 'article.md'), '# Untitled Article', {
      title: 'Untitled Article',
      type: 'source',
      summary: 'One-line summary of the article.',
    });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not lint a blank starter as a page', async () => {
    const config = getVaultConfig(root);
    writeWikiPage(join(config.wikiDir, 'concepts', 'lonely.md'), 'Nothing links to this page.', {
      title: 'Lonely',
      type: 'concept',
      summary: 'A real page',
    });

    const result = await lintWiki(config, stubProvider, { fix: false });
    expect(result.issues.filter((i) => i.page?.includes('_templates'))).toHaveLength(0);
    expect(result.issues.filter((i) => i.category === 'orphan').map((i) => i.page)).toEqual([
      join(config.wikiDir, 'concepts', 'lonely.md'),
    ]);
  });

  it('does not call a link to a starter broken: earlier runs of improve added them to the index', async () => {
    const config = getVaultConfig(root);
    writeWikiPage(config.indexPath, '- [[Untitled Article]]', { title: 'Wiki Index', type: 'index' });

    const result = await lintWiki(config, stubProvider, { fix: false });
    expect(result.issues.filter((i) => i.category === 'missing-link')).toHaveLength(0);
  });
});
