import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { improveWiki } from '../src/core/improve.js';
import { getVaultConfig, readWikiPage, writeWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('improve summaries', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-improve-summary-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('uses the first sentence of the text, not the heading', async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        return {
          content: '# Vector Search\n\nIt finds near neighbours. It is fast.',
          model: 'stub',
          tokensUsed: { input: 0, output: 0 },
        };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const notes = join(config.wikiDir, 'notes.md');
    const blank = join(config.wikiDir, 'blank.md');
    writeWikiPage(notes, '\n# Notes\n\nWe compared [[Vector Search]] with keywords. It won.\n', { title: 'Notes' });
    writeWikiPage(blank, '\n# Blank\n', { title: 'Blank' });

    // A threshold above 100 makes improve act whatever the score is
    const result = await improveWiki(config, provider, { threshold: 101, dryRun: false });

    expect(readWikiPage(notes).frontmatter['summary']).toBe('We compared [[Vector Search]] with keywords');
    const created = readWikiPage(join(config.wikiDir, 'concepts', 'vector-search.md'));
    expect(created.frontmatter['summary']).toBe('It finds near neighbours');
    const blankAction = result.actions.find((a) => a.description === `Add frontmatter summary to: ${blank}`);
    expect(blankAction?.applied).toBe(false);
  });
});
