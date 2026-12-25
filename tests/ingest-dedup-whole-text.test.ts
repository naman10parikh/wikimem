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
      content: '```page\nTITLE: New Findings\nCATEGORY: concepts\nTAGS: new\nSUMMARY: The new part\n---\nBody of the page.\n```',
      model: 'mock-model',
      tokensUsed: { input: 1, output: 1 },
    };
  },
  async isAvailable() {
    return true;
  },
};

const words = (prefix: string, count: number): string =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`).join(' ');

describe('duplicate check on long sources', () => {
  const opening = words('shared', 120); // longer than 500 characters
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-dedup-'));
    mkdirSync(join(root, 'wiki', 'concepts'), { recursive: true });
    mkdirSync(join(root, 'raw'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'index.md'), '---\ntitle: Wiki Index\n---\n\n# Wiki Index\n\n## Concepts\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '---\ntitle: Wiki Log\n---\n\n# Wiki Log\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'concepts', 'existing.md'), `---\ntitle: Existing\n---\n\n${opening}\n`, 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('ingests a source that shares only its opening with a page', { timeout: 15000 }, async () => {
    const source = join(root, 'longer.txt');
    writeFileSync(source, `${opening} ${words('fresh', 400)}`, 'utf-8');

    const result = await ingestSource(source, getVaultConfig(root), provider, { verbose: false });
    expect(result.rejected).toBeFalsy();
    expect(result.pagesUpdated).toBe(1);
  });

  it('still rejects a source whose whole text matches a page', async () => {
    const source = join(root, 'same.txt');
    writeFileSync(source, `${opening} fresh0`, 'utf-8');

    const result = await ingestSource(source, getVaultConfig(root), provider, { verbose: false });
    expect(result.rejected).toBe(true);
  });
});
