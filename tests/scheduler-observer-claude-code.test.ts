import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { runObserver } = vi.hoisted(() => ({
  runObserver: vi.fn(async () => ({
    totalPages: 7,
    pagesReviewed: 7,
    averageScore: 5,
    orphans: [],
    gaps: [],
    contradictions: [],
    improvements: [],
  })),
}));
vi.mock('../src/core/observer.js', () => ({ runObserver }));
vi.mock('../src/core/claude-code.js', () => ({
  isClaudeCodeAvailable: () => true,
  runWithClaudeCode: async () => 'I cannot read files.',
}));

import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig } from '../src/core/vault.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-observer-cc-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('observer automation in claude-code mode', () => {
  it('runs the real observer', async () => {
    writeFileSync(join(root, 'config.yaml'), 'llm_mode: claude-code\n', 'utf-8');

    const log = await new AutomationScheduler(getVaultConfig(root)).triggerRun('observer');

    expect(runObserver).toHaveBeenCalledTimes(1);
    expect(log.result).toBe('success');
    expect(log.details?.['totalPages']).toBe(7);
  });
});
