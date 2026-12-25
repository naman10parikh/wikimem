import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

function providerWithCategory(category: string): LLMProvider {
  return {
    name: 'mock',
    async chat() {
      return {
        content: ['```page', 'TITLE: Report', `CATEGORY: ${category}`, 'TAGS: a', 'SUMMARY: A report', '---', 'Page body.', '```'].join('\n'),
        model: 'mock-model',
        tokensUsed: { input: 1, output: 1 },
      };
    },
    async isAvailable() {
      return true;
    },
  };
}

describe('ingest category path', () => {
  let root: string;
  let source: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-category-'));
    mkdirSync(join(root, 'wiki', 'sources'), { recursive: true });
    mkdirSync(join(root, 'raw', 'old'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '# Wiki Log\n', 'utf-8');
    writeFileSync(join(root, 'raw', 'old', 'report.md'), 'The original report.', 'utf-8');
    source = join(root, 'raw', 'new.md');
    writeFileSync(source, 'A new source about bridges.', 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps a page inside wiki/ when the LLM names a folder outside it', async () => {
    await ingestSource(source, getVaultConfig(root), providerWithCategory('../raw/old'), { verbose: false });

    expect(readFileSync(join(root, 'raw', 'old', 'report.md'), 'utf-8')).toBe('The original report.');
    expect(existsSync(join(root, 'wiki', 'sources', 'report.md'))).toBe(true);
  });

  it('refuses a caller category outside wiki/', async () => {
    await expect(
      ingestSource(source, getVaultConfig(root), providerWithCategory('concepts'), { verbose: false, category: '../outside' }),
    ).rejects.toThrow('inside wiki/');
    expect(existsSync(join(root, 'outside'))).toBe(false);
  });
});
