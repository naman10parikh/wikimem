import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import { watchRawDirectory } from '../src/core/watcher.js';
import type { LLMProvider } from '../src/providers/types.js';

const started = vi.hoisted(() => ({
  ready: Promise.resolve() as Promise<void>,
  close: async (): Promise<void> => {},
}));

// The real watcher, with a handle on it so the test can wait for it and close it
vi.mock('chokidar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('chokidar')>();
  return {
    ...actual,
    watch: (...args: Parameters<typeof actual.watch>) => {
      const watcher = actual.watch(...args);
      started.ready = new Promise<void>((resolve) => {
        watcher.on('ready', () => resolve());
      });
      started.close = () => watcher.close();
      return watcher;
    },
  };
});

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: vi.fn(async (path: string) => ({ title: 'Note', pagesUpdated: 1, linksAdded: 0, rawPath: path })),
}));

describe('watchRawDirectory', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-watch-'));
  });

  afterEach(async () => {
    await started.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('ingests a new file when the vault is under a dot folder, and still skips dotfiles', { timeout: 20000 }, async () => {
    const config = getVaultConfig(join(root, '.notes'));
    mkdirSync(config.rawDir, { recursive: true });

    void watchRawDirectory(config, {} as LLMProvider); // never resolves by design
    await started.ready;
    await new Promise((resolve) => setTimeout(resolve, 300));

    writeFileSync(join(config.rawDir, '.hidden.md'), 'hidden', 'utf-8');
    writeFileSync(join(config.rawDir, 'note.md'), 'a note', 'utf-8');

    await vi.waitFor(() => expect(ingestSource).toHaveBeenCalled(), { timeout: 10000, interval: 100 });
    expect(vi.mocked(ingestSource).mock.calls.map((call) => call[0])).toEqual([join(config.rawDir, 'note.md')]);
  });

  it('ingests a new file when raw/ is only made after the watch starts', { timeout: 20000 }, async () => {
    vi.mocked(ingestSource).mockClear();
    const config = getVaultConfig(join(root, 'vault'));
    mkdirSync(config.root, { recursive: true });

    void watchRawDirectory(config, {} as LLMProvider); // never resolves by design
    await started.ready;
    await new Promise((resolve) => setTimeout(resolve, 300));

    mkdirSync(config.rawDir);
    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(join(config.rawDir, 'late.md'), 'a note', 'utf-8');

    await vi.waitFor(() => expect(ingestSource).toHaveBeenCalled(), { timeout: 10000, interval: 100 });
    expect(vi.mocked(ingestSource).mock.calls[0]?.[0]).toBe(join(config.rawDir, 'late.md'));
  });
});
