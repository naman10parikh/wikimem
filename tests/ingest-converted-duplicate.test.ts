import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('duplicate check for converted formats', () => {
  let root: string;
  let calls: number;
  let provider: LLMProvider;

  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', ''); // no vision call: an image becomes a placeholder
    root = mkdtempSync(join(tmpdir(), 'wikimem-converted-'));
    mkdirSync(join(root, 'wiki', 'sources'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '# Wiki Log\n', 'utf-8');
    calls = 0;
    provider = {
      name: 'mock',
      async chat() {
        calls++;
        return {
          content: ['```page', 'TITLE: Data', 'CATEGORY: sources', 'TAGS: a', 'SUMMARY: Some data', '---', 'Page body.', '```'].join('\n'),
          model: 'mock-model',
          tokensUsed: { input: 1, output: 1 },
        };
      },
      async isAvailable() {
        return true;
      },
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['data.json', '{"city":"Lisbon","people":545000}'],
    ['data.html', '<html><body><p>Lisbon has seven hills.</p></body></html>'],
  ])('rejects the same %s the second time, without a second LLM call', async (name, text) => {
    const config = getVaultConfig(root);
    const source = join(root, name);
    writeFileSync(source, text, 'utf-8');

    const first = await ingestSource(source, config, provider, { verbose: false });
    const second = await ingestSource(source, config, provider, { verbose: false });

    expect(first.rejected).toBeFalsy();
    expect(second.rejected).toBe(true);
    expect(calls).toBe(1);
  });

  it('still accepts a changed file with the same name', async () => {
    const config = getVaultConfig(root);
    const source = join(root, 'data.json');
    writeFileSync(source, '{"a":1}', 'utf-8');
    await ingestSource(source, config, provider, { verbose: false });
    writeFileSync(source, '{"a":2}', 'utf-8');

    const second = await ingestSource(source, config, provider, { verbose: false });

    expect(second.rejected).toBeFalsy();
    expect(calls).toBe(2);
  });

  it('still takes an image again, because the first run may have had no key to describe it', async () => {
    const config = getVaultConfig(root);
    const source = join(root, 'photo.png');
    writeFileSync(source, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await ingestSource(source, config, provider, { verbose: false });

    const second = await ingestSource(source, config, provider, { verbose: false });

    expect(second.rejected).toBeFalsy();
    expect(calls).toBe(2);
  });
});
