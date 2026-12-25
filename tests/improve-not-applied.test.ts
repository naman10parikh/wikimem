import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { improveWiki } from '../src/core/improve.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('improve with nothing it can apply', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-improve-noop-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not report suggestions it left alone as applied', async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        return { content: '', model: 'stub', tokensUsed: { input: 0, output: 0 } };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    writeWikiPage(config.indexPath, '- [[Notes]]', { title: 'Wiki Index', type: 'index' });
    writeWikiPage(join(config.wikiDir, 'notes.md'), 'Too short.', {
      title: 'Notes',
      type: 'concepts',
      summary: 'Notes on search',
    });

    // A threshold above 100 makes improve act whatever the score is
    const result = await improveWiki(config, provider, { threshold: 101, dryRun: false });

    expect(result.actions.some((a) => a.description.includes('near-empty page'))).toBe(true);
    expect(result.actions.filter((a) => a.applied)).toEqual([]);
    expect(readFileSync(config.logPath, 'utf-8')).toContain('0 improvement(s) applied');
    expect(existsSync(join(root, '.wikimem', 'history', 'log.json'))).toBe(false);
  });
});
