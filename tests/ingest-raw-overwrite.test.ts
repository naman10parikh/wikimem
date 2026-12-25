import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

describe('ingest keeps earlier raw sources', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-raw-'));
    for (const dir of ['vault/raw', 'vault/wiki', 'a', 'b']) mkdirSync(join(root, dir), { recursive: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('stores a different source with the same name beside the first one', async () => {
    const config = getVaultConfig(join(root, 'vault'));
    const first = join(root, 'a', 'notes.md');
    const second = join(root, 'b', 'notes.md');
    writeFileSync(first, 'Budget figures for the spring quarter.', 'utf-8');
    writeFileSync(second, 'Recipe ideas about lentils and rice.', 'utf-8');

    const one = await ingestSource(first, config, provider, { verbose: false });
    const two = await ingestSource(second, config, provider, { verbose: false });

    expect(one.rejected).toBeFalsy();
    expect(two.rejected).toBeFalsy();
    expect(readFileSync(one.rawPath, 'utf-8')).toBe('Budget figures for the spring quarter.');
    expect(readFileSync(two.rawPath, 'utf-8')).toBe('Recipe ideas about lentils and rice.');
  });

  it('stores two web pages with the same title in two files', async () => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.endsWith('/a') ? 'Budget figures for spring.' : 'Recipe ideas about lentils.';
      return new Response(`<html><head><title>Notes</title></head><body>${body}</body></html>`, { status: 200 });
    });
    const config = getVaultConfig(join(root, 'vault'));

    const one = await ingestSource('https://example.com/a', config, provider, { verbose: false });
    const two = await ingestSource('https://example.com/b', config, provider, { verbose: false });

    expect(one.rejected).toBeFalsy();
    expect(two.rejected).toBeFalsy();
    expect(readFileSync(one.rawPath, 'utf-8')).toContain('Budget figures for spring.');
    expect(readFileSync(two.rawPath, 'utf-8')).toContain('Recipe ideas about lentils.');
  });
});
