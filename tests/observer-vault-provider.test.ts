import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';

const seen = vi.hoisted(() => ({ providers: [] as Array<string | undefined> }));

vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: (userConfig: { provider?: string }) => {
    seen.providers.push(userConfig.provider);
    return {
      name: 'stub',
      chat: async () => ({ content: 'NO_CONTRADICTION', model: 'stub', tokensUsed: { input: 0, output: 0 } }),
      isAvailable: async () => true,
    };
  },
}));

describe('observer provider', () => {
  let root: string;

  // Outside this repository: the observer commits when its vault is inside a git repository
  beforeEach(() => {
    seen.providers.length = 0;
    root = mkdtempSync(join(tmpdir(), 'wikimem-observer-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('uses the provider from the vault config for both read-only LLM checks', async () => {
    const config = getVaultConfig(root);
    writeFileSync(config.configPath, 'provider: ollama\n', 'utf-8');
    for (const [name, tag] of [['one', 'alpha'], ['two', 'alpha'], ['three', 'beta'], ['four', 'beta']]) {
      writeWikiPage(join(config.wikiDir, `${name}.md`), `Text of ${name}.`, {
        title: name,
        summary: `Private summary of ${name}`,
        tags: [tag],
      });
    }

    await runObserver(config);

    // One provider for the contradiction check, one for the connection check
    expect(seen.providers).toEqual(['ollama', 'ollama']);
  });
});
