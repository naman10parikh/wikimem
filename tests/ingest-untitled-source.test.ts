import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig, listWikiPages } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

function plainTextProvider(answer: string): LLMProvider {
  return {
    name: 'mock',
    async chat() {
      return { content: answer, model: 'mock-model', tokensUsed: { input: 1, output: 1 } };
    },
    async isAvailable() {
      return true;
    },
  };
}

describe('ingest of answers without page blocks', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-untitled-'));
    mkdirSync(join(root, 'wiki', 'sources'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '# Wiki Log\n', 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the page of the first source when a second one is ingested', async () => {
    const config = getVaultConfig(root);
    const alpha = join(root, 'raw', 'alpha.md');
    const beta = join(root, 'raw', 'beta.md');
    writeFileSync(alpha, 'Whales sleep upright in deep water.', 'utf-8');
    writeFileSync(beta, 'Copper turns green when exposed for decades.', 'utf-8');

    await ingestSource(alpha, config, plainTextProvider('Summary of the whale text.'), { verbose: false });
    await ingestSource(beta, config, plainTextProvider('Notes on metal and weather.'), { verbose: false });

    const pages = listWikiPages(join(config.wikiDir, 'sources')).map((p) => readFileSync(p, 'utf-8'));
    expect(pages).toHaveLength(2);
    expect(pages.some((text) => text.includes('Summary of the whale text.'))).toBe(true);
    expect(pages.some((text) => text.includes('Notes on metal and weather.'))).toBe(true);
  });
});
