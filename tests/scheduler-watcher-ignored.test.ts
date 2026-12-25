import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: () => ({ name: 'mock', chat, isAvailable: async () => true }),
}));

const PAGE = '```page\nTITLE: Harbour Notes\nCATEGORY: sources\nTAGS: ships\nSUMMARY: Notes about the harbour\n---\nLarge vessels dock at the northern pier.\n```';

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('pipeline watcher ignore list', () => {
  let root: string;
  let scheduler: AutomationScheduler;

  beforeEach(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), 'wikimem-ignored-'));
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

  it('ingests a new source but not a rejection note', { timeout: 20000 }, async () => {
    scheduler.update('pipeline-watcher', { enabled: true });
    await sleep(1000);

    writeFileSync(join(root, 'raw', 'notes.md'), 'Quarterly budget figures for the finance team.', 'utf-8');
    writeFileSync(
      join(root, 'raw', 'copy.md.meta.json'),
      JSON.stringify({ title: 'copy', rejected: true, rejection_reason: 'Exact duplicate' }, null, 2),
      'utf-8',
    );
    await sleep(5000);

    const files = scheduler.getRunLogs('pipeline-watcher').map((log) => log.details?.['file']);
    expect(files).toEqual(['notes.md']);
    expect(chat).toHaveBeenCalledTimes(1);
  });
});
