import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: async () => {
    throw new Error('provider rejected the call');
  },
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));
vi.mock('../src/core/sync/index.js', () => ({
  SyncScheduler: class {},
  syncProvider: async (provider: string) => ({
    provider,
    filesWritten: 0,
    errors: ['HTTP 401'],
    duration: 1,
  }),
}));

import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

let root: string;

describe('scheduler runs where every item failed', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-scheduler-failed-'));
    mkdirSync(join(root, 'raw'), { recursive: true });
    mkdirSync(join(root, '.wikimem'), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('records a pipeline scan as an error when its files fail to ingest', async () => {
    writeFileSync(join(root, 'raw', 'note.md'), '# Note\n\nText', 'utf-8');
    const scheduler = new AutomationScheduler(getVaultConfig(root));

    const log = await scheduler.triggerRun('pipeline-watcher');

    expect(log.result).toBe('error');
    expect(log.error).toContain('note.md');
    expect(scheduler.getOne('pipeline-watcher')?.totalErrors).toBe(1);
  });

  it('records a connector sync as an error when a provider fails and writes nothing', async () => {
    writeFileSync(
      join(root, '.wikimem', 'tokens.json'),
      JSON.stringify({ github: { access_token: 'placeholder' } }),
      'utf-8',
    );
    const scheduler = new AutomationScheduler(getVaultConfig(root));

    const log = await scheduler.triggerRun('connector-sync');

    expect(log.result).toBe('error');
    expect(log.error).toContain('github');
    expect(scheduler.getOne('connector-sync')?.lastRunResult).toBe('error');
  });
});
