import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AutomationScheduler } from '../src/core/scheduler.js';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: () => ({ name: 'mock', chat, isAvailable: async () => true }),
}));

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

describe('pipeline: a raw file reaches the model once', () => {
  let root: string;
  let scheduler: AutomationScheduler;

  beforeEach(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), 'wikimem-once-'));
    mkdirSync(join(root, 'raw'), { recursive: true });
    mkdirSync(join(root, 'wiki'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '---\ntitle: Wiki Index\n---\n\n# Wiki Index\n\n## Sources\n', 'utf-8');
    chat.mockReset();
    chat.mockImplementation(async () => ({ content: PAGE, model: 'mock', tokensUsed: { input: 1, output: 1 } }));
    scheduler = new AutomationScheduler(getVaultConfig(root));
  });

  afterEach(() => {
    scheduler.stopAll();
    rmSync(root, { recursive: true, force: true });
  });

  it('does not send an ingested file again on the second scan, but sends a changed one', { timeout: 20000 }, async () => {
    const file = join(root, 'raw', 'alpha.md');
    writeFileSync(file, 'Quarterly budget figures for the finance team.', 'utf-8');

    const first = await scheduler.triggerRun('pipeline-watcher');
    expect(first.details?.['ingested']).toBe(1);
    expect(chat).toHaveBeenCalledTimes(1);

    const second = await scheduler.triggerRun('pipeline-watcher');
    expect(second.result).toBe('success');
    expect(second.details?.['ingested']).toBe(0);
    expect(chat).toHaveBeenCalledTimes(1);

    writeFileSync(file, 'New budget figures replace the old quarterly table.', 'utf-8');
    const later = new Date(Date.now() + 60_000);
    utimesSync(file, later, later);
    await scheduler.triggerRun('pipeline-watcher');
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('tries a file again when the model gave no page for it', { timeout: 20000 }, async () => {
    const file = join(root, 'raw', 'alpha.md');
    writeFileSync(file, 'Quarterly budget figures for the finance team.', 'utf-8');
    const earlier = new Date(Date.now() - 3_600_000);
    utimesSync(file, earlier, earlier);
    chat.mockImplementationOnce(async () => ({ content: '', model: 'mock', tokensUsed: { input: 1, output: 0 } }));

    await scheduler.triggerRun('pipeline-watcher');
    await scheduler.triggerRun('pipeline-watcher');
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('the watcher skips a file that another ingest copied into raw/', { timeout: 20000 }, async () => {
    scheduler.update('pipeline-watcher', { enabled: true });
    await sleep(1000);

    const outside = join(root, 'outside.md');
    writeFileSync(outside, 'Quarterly budget figures for the finance team.', 'utf-8');
    const provider: LLMProvider = { name: 'mock', chat, isAvailable: async () => true };
    await ingestSource(outside, getVaultConfig(root), provider, { verbose: false });

    await sleep(4000);
    expect(chat).toHaveBeenCalledTimes(1);
  });
});
