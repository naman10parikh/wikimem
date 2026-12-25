import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const provider: LLMProvider = {
  name: 'mock',
  async chat() {
    return {
      content: '```page\nTITLE: Retry Topic\nCATEGORY: concepts\nTAGS: retry\nSUMMARY: A page about retries\n---\nBody of the page.\n```',
      model: 'mock-model',
      tokensUsed: { input: 1, output: 1 },
    };
  },
  async isAvailable() {
    return true;
  },
};

describe('ingest retry after a failed page write', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-retry-'));
    mkdirSync(join(root, 'wiki'));
    mkdirSync(join(root, 'raw'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'index.md'), '---\ntitle: Wiki Index\n---\n\n# Wiki Index\n\n## Concepts\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '---\ntitle: Wiki Log\n---\n\n# Wiki Log\n', 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the page on the retry instead of calling the source a duplicate', { timeout: 15000 }, async () => {
    const config = getVaultConfig(root);
    const source = join(root, 'note.txt');
    writeFileSync(source, 'A short note about trying again after a failure.', 'utf-8');

    // A plain file where the category folder should be makes the page write fail
    const blocker = join(config.wikiDir, 'concepts');
    writeFileSync(blocker, 'in the way', 'utf-8');
    await expect(ingestSource(source, config, provider, { verbose: false })).rejects.toThrow();
    rmSync(blocker);

    const result = await ingestSource(source, config, provider, { verbose: false });
    expect(result.rejected).toBeFalsy();
    expect(result.pagesUpdated).toBe(1);
    expect(existsSync(join(config.wikiDir, 'concepts', 'retry-topic.md'))).toBe(true);
    expect(existsSync(result.rawPath)).toBe(true);
  });
});
