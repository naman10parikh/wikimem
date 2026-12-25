import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const provider: LLMProvider = {
  name: 'stub',
  async chat() {
    return { content: 'A page about tides.', model: 'stub', tokensUsed: { input: 0, output: 0 } };
  },
  async isAvailable() {
    return true;
  },
};

describe('ingest of a relative path inside raw/', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-relative-raw-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not reject the file as a duplicate of itself, and cites its full path', async () => {
    const config = getVaultConfig(root);
    const file = join(config.rawDir, 'note.md');
    writeFileSync(file, 'Tides follow the moon.');

    const result = await ingestSource(relative(process.cwd(), file), config, provider, { verbose: false });

    expect(result.rejected).toBeFalsy();
    expect(result.pagesUpdated).toBe(1);
    expect(result.rawPath).toBe(file);
    expect(readdirSync(config.rawDir)).toEqual(['note.md']);
  });
});
