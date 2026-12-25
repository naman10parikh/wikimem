import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeUrlInSandbox } from '../src/core/sandbox-scrape.js';
import { getVaultConfig } from '../src/core/vault.js';

const vm = vi.hoisted(() => ({ killed: 0 }));

vi.mock('e2b', () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: 'sbx-test',
      files: { write: async () => undefined },
      commands: {
        run: async () => ({
          stdout: JSON.stringify([{ name: 'example.com', ok: false, status: 404, text: 'Not found' }]),
          stderr: '',
          exitCode: 0,
        }),
      },
      kill: async () => { vm.killed += 1; },
    }),
  },
}));

describe('scrapeUrlInSandbox when the fetch fails', () => {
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

  it('fails with the reason instead of reporting success, and still stops the VM', async () => {
    await expect(
      scrapeUrlInSandbox(getVaultConfig(root), [{ name: 'example.com', url: 'https://example.com/missing' }]),
    ).rejects.toThrow('HTTP 404');
    expect(vm.killed).toBe(1);
  });
});
