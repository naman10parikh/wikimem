import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getObserverReportsDir, runObserver } from '../src/core/observer.js';
import { getVaultConfig } from '../src/core/vault.js';

// No test may reach a real LLM
vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: () => {
    throw new Error('no LLM in this test');
  },
}));

describe('observer with numbers in frontmatter', () => {
  let root: string;

  // Outside this repository: the observer commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-observer-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['tag', '---\ntitle: Plans\ntags: [2026]\n---\nPlans for the year.\n'],
    ['title', '---\ntitle: 2026\n---\nNotes for the year.\n'],
  ])('still writes a report when a %s is a number', async (_field, page) => {
    const config = getVaultConfig(root);
    writeFileSync(join(config.wikiDir, 'a.md'), page, 'utf-8');
    writeFileSync(join(config.wikiDir, 'b.md'), '---\ntitle: Other\n---\nAnother page.\n', 'utf-8');

    const report = await runObserver(config);

    expect(report.totalPages).toBe(2);
    expect(existsSync(join(getObserverReportsDir(root), `${report.date}.json`))).toBe(true);
  });
});
