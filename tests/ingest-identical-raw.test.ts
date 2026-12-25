import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const provider: LLMProvider = {
  name: 'mock',
  async chat() {
    return {
      content: '```page\nTITLE: Some Page\nCATEGORY: sources\nTAGS: test\nSUMMARY: A page\n---\nGenerated body.\n```',
      model: 'mock-model',
      tokensUsed: { input: 1, output: 1 },
    };
  },
  async isAvailable() {
    return true;
  },
};

describe('identical files already in raw/', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-twins-'));
    mkdirSync(join(root, 'raw', 'documents'), { recursive: true });
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('ingests exactly one of them', async () => {
    const config = getVaultConfig(root);
    const files = ['a.md', 'b.md', 'c.md'].map((name) => join(config.rawDir, 'documents', name));
    for (const file of files) writeFileSync(file, 'The same text in every file.', 'utf-8');

    let ingested = 0;
    for (const file of files) {
      const result = await ingestSource(file, config, provider, { verbose: false });
      if (!result.rejected) ingested++;
    }

    expect(ingested).toBe(1);
  });

  it('still rejects a copy of a source that was ingested and then sent again', async () => {
    const config = getVaultConfig(root);
    const outside = join(root, 'notes.md');
    const copy = join(config.rawDir, 'documents', 'copy.md');
    writeFileSync(outside, 'The same text in every file.', 'utf-8');

    expect((await ingestSource(outside, config, provider, { verbose: false })).rejected).toBeFalsy();
    expect((await ingestSource(outside, config, provider, { verbose: false })).rejected).toBe(true);
    expect((await ingestSource(outside, config, provider, { verbose: false })).rejected).toBe(true);

    writeFileSync(copy, 'The same text in every file.', 'utf-8');
    expect((await ingestSource(copy, config, provider, { verbose: false })).rejected).toBe(true);
  });
});
