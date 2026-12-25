import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getVaultConfig, readWikiPage, writeWikiPage } from '../src/core/vault.js';
import { handleImprove } from '../src/mcp-tools-extended.js';

describe('wikimem_improve with a page', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-improve-page-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    // Needs no key, and no action in this test calls the model
    writeFileSync(join(root, 'config.yaml'), 'provider: ollama\n', 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('changes only the page that was asked for', async () => {
    const config = getVaultConfig(root);
    const alpha = join(config.wikiDir, 'alpha-page.md');
    const beta = join(config.wikiDir, 'beta-page.md');
    writeWikiPage(alpha, 'Alpha explains the first idea well. Here are some more words to fill it.', { title: 'Alpha Page' });
    writeWikiPage(beta, 'Beta explains the second idea well. Here are some more words to fill it.', { title: 'Beta Page' });

    const result = await handleImprove(config, { page: 'Alpha Page', autoApply: true }) as {
      actions: Array<{ description: string }>;
    };

    expect(readWikiPage(beta).frontmatter['summary']).toBeUndefined();
    expect(readWikiPage(alpha).frontmatter['summary']).toBe('Alpha explains the first idea well');
    expect(result.actions.length).toBeGreaterThan(0);
    expect(result.actions.every((a) => a.description.includes('alpha-page.md'))).toBe(true);
  });
});
