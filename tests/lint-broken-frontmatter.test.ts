import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { improveWiki } from '../src/core/improve.js';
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

describe('lint on a page with broken frontmatter', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-lint-yaml-'));
    mkdirSync(join(root, 'wiki', 'entities'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reports it on every run, and improve neither rewrites nor duplicates the page', async () => {
    const config = getVaultConfig(root);
    const pagePath = join(config.wikiDir, 'entities', 'plan.md');
    const raw = '---\ntitle: Plan: part two\ntags: [work]\n---\n\nThis plan has more than ten words so that it is not called empty.\n';
    writeFileSync(pagePath, raw, 'utf-8');
    writeWikiPage(config.indexPath, 'The one page of this small wiki so far is the plan: [[plan]].', { title: 'Wiki Index' });

    for (let run = 0; run < 2; run++) {
      const result = await lintWiki(config, stubProvider, { fix: false });
      expect(result.issues.map((i) => i.message)).toEqual([`Failed to read page: ${pagePath}`]);
    }

    // A threshold above 100 makes improve act whatever the score is
    await improveWiki(config, stubProvider, { threshold: 101, dryRun: false });
    expect(readFileSync(pagePath, 'utf-8')).toBe(raw);
    expect(existsSync(join(config.wikiDir, 'concepts', 'plan.md'))).toBe(false);
  });
});
