import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('ingest with an empty LLM reply', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-empty-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('fails, and the retry writes the page', { timeout: 15000 }, async () => {
    const replies = [
      '',
      '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
    ];
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        return { content: replies.shift() ?? '', model: 'stub', tokensUsed: { input: 0, output: 0 } };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const source = join(root, 'tides.md');
    writeFileSync(source, '# Tides\n\nNotes on spring and neap tides.', 'utf-8');

    await expect(ingestSource(source, config, provider, { verbose: false })).rejects.toThrow('empty reply');

    const retry = await ingestSource(source, config, provider, { verbose: false });
    expect(retry.rejected).toBeFalsy();
    expect(retry.pagesUpdated).toBe(1);
  });
});
