import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

const PAGE = '```page\nTITLE: Harbour Notes\nCATEGORY: sources\nTAGS: ships\nSUMMARY: Notes about the harbour\n---\nLarge vessels dock at the northern pier.\n```';

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('pipeline watcher and an ingest that is already running', () => {
  let root: string;
  let scheduler: AutomationScheduler;

  beforeEach(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), 'wikimem-in-flight-'));
    mkdirSync(join(root, 'raw'), { recursive: true });
    mkdirSync(join(root, 'wiki'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '---\ntitle: Wiki Index\n---\n\n# Wiki Index\n\n## Sources\n', 'utf-8');
    chat.mockReset();
    // Slower than the time the watcher waits for a file to settle
    chat.mockImplementation(async () => {
      await sleep(4000);
      return { content: PAGE, model: 'mock', tokensUsed: { input: 1, output: 1 } };
    });
    scheduler = new AutomationScheduler(getVaultConfig(root));
  });

  afterEach(() => {
    scheduler.stopAll();
    rmSync(root, { recursive: true, force: true });
  });

  it('does not ingest the file a second time', { timeout: 20000 }, async () => {
    scheduler.update('pipeline-watcher', { enabled: true });
    await sleep(1000);

    // What POST /api/webhook/ingest does: write into raw/, then ingest that path
    const file = join(root, 'raw', 'hook-webhook.md');
    writeFileSync(file, 'Quarterly budget figures for the finance team.', 'utf-8');
    const provider: LLMProvider = { name: 'mock', chat, isAvailable: async () => true };
    await ingestSource(file, getVaultConfig(root), provider, { verbose: false, tags: ['finance'], addedBy: 'webhook' });

    expect(chat).toHaveBeenCalledTimes(1);
  });
});
