import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

const PAGE = [
  '```page',
  'TITLE: Harbour Notes',
  'CATEGORY: sources',
  'TAGS: ships',
  'SUMMARY: Notes about the harbour',
  '---',
  'Large vessels dock at the northern pier every morning.',
  '```',
].join('\n');

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('wikimem watch beside wikimem ingest', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), 'wikimem-watch-once-'));
    for (const folder of ['raw', 'wiki']) mkdirSync(join(root, folder));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(async () => {
    await started.close();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('sends a file that the ingest copied into raw/ to the model once, and still takes in a new one', { timeout: 30000 }, async () => {
    const config = getVaultConfig(root);
    const chat = vi.fn(async () => ({ content: PAGE, model: 'mock', tokensUsed: { input: 1, output: 1 } }));
    const provider: LLMProvider = { name: 'mock', chat, isAvailable: async () => true };
    void watchRawDirectory(config, provider); // never resolves by design
    await started.ready;
    await sleep(300);

    writeFileSync(join(root, 'outside.md'), 'Quarterly budget figures for the finance team.', 'utf-8');
    await ingestSource(join(root, 'outside.md'), config, provider, { verbose: false });
    await sleep(4000);
    expect(chat).toHaveBeenCalledTimes(1);

    writeFileSync(join(root, 'raw', 'new.md'), 'The lighthouse was painted white in spring.', 'utf-8');
    await vi.waitFor(() => expect(chat).toHaveBeenCalledTimes(2), { timeout: 10000, interval: 100 });
  });
});
