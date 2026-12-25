import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

describe('scheduled runs that overlap', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), 'wikimem-overlap-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('a cron tick does not start a second run while one is going', { timeout: 15000 }, async () => {
    const scheduler = new AutomationScheduler(getVaultConfig(root));
    const finish: Array<() => void> = [];
    const observer = vi
      .spyOn(scheduler as unknown as { runObserver: () => Promise<Record<string, unknown>> }, 'runObserver')
      .mockImplementation(() => new Promise((done) => { finish.push(() => done({})); }));

    const manual = scheduler.triggerRun('observer');
    scheduler.update('observer', { schedule: '* * * * * *' }); // every second
    await new Promise((done) => setTimeout(done, 3000));
    scheduler.stopAll();
    const runs = observer.mock.calls.length;
    finish.forEach((end) => end());
    await manual;

    expect(runs).toBe(1);
  });
});
