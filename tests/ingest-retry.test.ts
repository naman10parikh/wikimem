import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('ingest retry', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-retry-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('ingests a file on the retry after the LLM call failed', { timeout: 15000 }, async () => {
    let calls = 0;
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        calls++;
        if (calls === 1) throw new Error('rate limited');
        return {
          content: '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
          model: 'stub',
          tokensUsed: { input: 0, output: 0 },
        };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const source = join(root, 'tides.md');
    writeFileSync(source, '# Tides\n\nNotes on spring and neap tides.', 'utf-8');

    await expect(ingestSource(source, config, provider, { verbose: false })).rejects.toThrow('rate limited');

    const retry = await ingestSource(source, config, provider, { verbose: false });
    expect(retry.rejected).toBeFalsy();
    expect(retry.pagesUpdated).toBe(1);
  });

  it('keeps both originals when two files with one name are ingested at once', { timeout: 15000 }, async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        await new Promise((done) => setTimeout(done, 100));
        return {
          content: '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
          model: 'stub',
          tokensUsed: { input: 0, output: 0 },
        };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const texts = ['Alpha project: a parser for old maps.', 'Beta service, which sends weather reports by post.'];
    const sources = ['a', 'b'].map((dir, i) => {
      mkdirSync(join(root, dir));
      const file = join(root, dir, 'README.md');
      writeFileSync(file, texts[i] ?? '', 'utf-8');
      return file;
    });

    const results = await Promise.all(sources.map((file) => ingestSource(file, config, provider, { verbose: false })));

    expect(results.map((r) => readFileSync(r.rawPath, 'utf-8'))).toEqual(texts);
  });
});
