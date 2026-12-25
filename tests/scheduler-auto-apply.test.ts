import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { runObserver } = vi.hoisted(() => ({
  runObserver: vi.fn(async (_config: unknown, _options: { autoImprove?: boolean }) => ({
    totalPages: 1,
    pagesReviewed: 1,
    averageScore: 5,
    orphans: [],
    gaps: [],
    contradictions: [],
    improvements: [],
  })),
}));
vi.mock('../src/core/observer.js', () => ({ runObserver }));

import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-auto-apply-'));
  runObserver.mockClear();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function autoImproveWith(configYaml: string): Promise<boolean | undefined> {
  writeFileSync(join(root, 'config.yaml'), configYaml, 'utf-8');
  const log = await new AutomationScheduler(getVaultConfig(root)).triggerRun('observer');
  expect(log.result).toBe('success');
  return runObserver.mock.calls[0]?.[1].autoImprove;
}

describe('scheduled observer and improve.auto_apply', () => {
  it('does not rewrite pages when auto_apply is false', async () => {
    expect(await autoImproveWith('improve:\n  enabled: true\n  auto_apply: false\n')).toBe(false);
  });

  it('does not rewrite pages when auto_apply is not set', async () => {
    expect(await autoImproveWith('provider: claude\n')).toBe(false);
  });

  it('does not rewrite pages when improve is disabled', async () => {
    expect(await autoImproveWith('improve:\n  enabled: false\n  auto_apply: true\n')).toBe(false);
  });

  it('still improves pages when auto_apply is true', async () => {
    expect(await autoImproveWith('improve:\n  enabled: true\n  auto_apply: true\n')).toBe(true);
  });
});
