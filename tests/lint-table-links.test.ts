import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lintWiki } from '../src/core/lint.js';
import { getVaultConfig, wikilinkTarget, writeWikiPage } from '../src/core/vault.js';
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

describe('wikilinks inside a Markdown table', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-lint-table-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('resolves a link whose alias bar is escaped', async () => {
    expect(wikilinkTarget('OpenAI\\|the lab')).toBe('OpenAI');
    expect(wikilinkTarget('OpenAI|the lab')).toBe('OpenAI');

    const config = getVaultConfig(root);
    writeWikiPage(join(config.wikiDir, 'notes.md'), '| Who | Founded |\n| --- | --- |\n| [[OpenAI\\|the lab]] | 2015 |', {
      title: 'Notes',
      summary: 'A page with a table',
    });
    writeWikiPage(join(config.wikiDir, 'entities', 'openai.md'), 'A company that trains models.', {
      title: 'OpenAI',
      summary: 'The target',
    });

    const result = await lintWiki(config, stubProvider, { fix: false });
    expect(result.issues.filter((i) => i.category === 'missing-link')).toHaveLength(0);
    expect(result.issues.filter((i) => i.category === 'orphan' && i.page?.endsWith('openai.md'))).toHaveLength(0);
  });
});
