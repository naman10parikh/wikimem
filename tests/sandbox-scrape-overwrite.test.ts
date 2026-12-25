import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeUrlInSandbox } from '../src/core/sandbox-scrape.js';
import { getVaultConfig } from '../src/core/vault.js';

const vm = vi.hoisted(() => ({ stdout: '' }));

vi.mock('e2b', () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: 'sbx-test',
      files: { write: async () => undefined },
      commands: { run: async () => ({ stdout: vm.stdout, stderr: '', exitCode: 0 }) },
      kill: async () => true,
    }),
  },
}));

describe('scrapeUrlInSandbox file names', () => {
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

  async function scrape(name: string, url: string, text: string): Promise<void> {
    vm.stdout = JSON.stringify([{ name, ok: true, status: 200, text }]);
    await scrapeUrlInSandbox(getVaultConfig(root), [{ name, url }]);
  }

  function rawTexts(): string[] {
    const raw = join(root, 'raw');
    return readdirSync(raw).flatMap((d) => readdirSync(join(raw, d)).map((f) => readFileSync(join(raw, d, f), 'utf-8')));
  }

  it('keeps both pages when two URLs share a host', async () => {
    await scrape('example.com', 'https://example.com/a', 'Text of page A');
    await scrape('example.com', 'https://example.com/b', 'Text of page B');

    const all = rawTexts().join('\n');
    expect(all).toContain('Text of page A');
    expect(all).toContain('Text of page B');
  });

  it('still refreshes the same file when the same URL is scraped again', async () => {
    await scrape('example.com', 'https://example.com/a', 'Old text');
    await scrape('example.com', 'https://example.com/a', 'New text');

    expect(rawTexts()).toHaveLength(1);
    expect(rawTexts()[0]).toContain('New text');
  });
});
