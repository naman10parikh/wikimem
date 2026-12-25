import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FSWatcher } from 'chokidar';
import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

// Spy on the class, not vi.mock('chokidar', factory): a factory mock does not
// hold when two import() calls overlap, which is the case under test here.
let open = 0;
let root: string;
let scheduler: AutomationScheduler;

/** Give the scheduler's lazy import of chokidar time to finish */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 300));
}

describe('pipeline watcher start and stop', () => {
  beforeEach(() => {
    open = 0;
    vi.spyOn(FSWatcher.prototype, 'add').mockImplementation(function (this: FSWatcher) {
      open++;
      return this;
    });
    vi.spyOn(FSWatcher.prototype, 'close').mockImplementation(async () => {
      open--;
    });
    root = mkdtempSync(join(tmpdir(), 'wikimem-watcher-'));
    scheduler = new AutomationScheduler(getVaultConfig(root));
  });
  afterEach(() => {
    scheduler.stopAll();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('opens one watcher when enabled and schedule arrive together', async () => {
    scheduler.update('pipeline-watcher', { enabled: true, schedule: '* * * * *' });
    await settle();
    expect(open).toBe(1);

    scheduler.stopAll();
    expect(open).toBe(0);
  });

  it('opens no watcher when it is turned off while still loading', async () => {
    scheduler.update('pipeline-watcher', { enabled: true });
    scheduler.update('pipeline-watcher', { enabled: false });
    await settle();
    expect(open).toBe(0);
  });
});
