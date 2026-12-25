import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig } from '../src/core/vault.js';

const llm = vi.hoisted(() => ({ reply: (): string => '' }));

vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: () => ({
    name: 'stub',
    chat: async () => ({ content: llm.reply(), model: 'stub', tokensUsed: { input: 0, output: 0 } }),
    isAvailable: async () => true,
  }),
}));

describe('observer improve while a person edits', () => {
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

  it('keeps an edit saved while the model was working', async () => {
    const config = getVaultConfig(root);
    const pagePath = join(config.wikiDir, 'notes.md');
    const original = '---\ntitle: Notes\n---\nOld text.\n';
    const edited = '---\ntitle: Notes\n---\nOld text. A line the person just added.\n';
    writeFileSync(pagePath, original, 'utf-8');
    llm.reply = () => {
      writeFileSync(pagePath, edited, 'utf-8');
      return `${original}\n## More\n\nText the model added to the old page.\n`;
    };

    const report = await runObserver(config, { autoImprove: true, maxImprovements: 1 });

    expect(report.improvements).toHaveLength(1);
    expect(readFileSync(pagePath, 'utf-8')).toBe(edited);
    expect(report.improvements[0]!.improved).toBe(false);
  });
});
