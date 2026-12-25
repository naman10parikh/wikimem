import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeUrlInSandbox } from '../src/core/sandbox-scrape.js';
import { getVaultConfig } from '../src/core/vault.js';

const vm = vi.hoisted(() => ({ script: '' }));

vi.mock('e2b', () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: 'sbx-test',
      files: { write: async (_path: string, data: string) => { vm.script = data; } },
      commands: {
        run: async () => ({
          stdout: JSON.stringify([{ name: 'Feed', ok: true, status: 200, text: 'x' }]),
          stderr: '',
          exitCode: 0,
        }),
      },
      kill: async () => true,
    }),
  },
}));

describe('the in-sandbox scraper', () => {
  let root: string;

  beforeEach(() => {
    vi.stubEnv('E2B_API_KEY', 'test');
    root = mkdtempSync(join(tmpdir(), 'wikimem-sandbox-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps RSS text that is wrapped in CDATA', async () => {
    await scrapeUrlInSandbox(getVaultConfig(root), [{ name: 'Feed', url: 'https://example.com/rss' }]);
    const source = vm.script.slice(vm.script.indexOf('function stripHtml'), vm.script.indexOf('(async () =>'));
    const stripHtml = new Function(`${source}; return stripHtml;`)() as (html: string) => string;

    const text = stripHtml(
      '<item><title><![CDATA[Hello]]></title><description><![CDATA[<p>Body text</p>]]></description></item>',
    );

    expect(text).toContain('Hello');
    expect(text).toContain('Body text');
    expect(text).not.toContain('CDATA');
  });
});
