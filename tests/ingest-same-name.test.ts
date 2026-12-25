import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('ingest of files with the same name', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-same-name-'));
    for (const dir of ['wiki', 'raw', 'docs/a', 'docs/b']) mkdirSync(join(root, dir), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps both originals in raw/', { timeout: 15000 }, async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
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
    const sourceA = join(root, 'docs', 'a', 'README.md');
    const sourceB = join(root, 'docs', 'b', 'README.md');
    writeFileSync(sourceA, 'Alpha project: a parser for old maps.', 'utf-8');
    writeFileSync(sourceB, 'Beta service, which sends weather reports by post.', 'utf-8');

    const first = await ingestSource(sourceA, config, provider, { verbose: false });
    const second = await ingestSource(sourceB, config, provider, { verbose: false });

    expect(first.rejected).toBeFalsy();
    expect(second.rejected).toBeFalsy();
    expect(readFileSync(first.rawPath, 'utf-8')).toBe('Alpha project: a parser for old maps.');
    expect(readFileSync(second.rawPath, 'utf-8')).toBe('Beta service, which sends weather reports by post.');
  });
});
