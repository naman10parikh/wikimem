import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig } from '../src/core/vault.js';

const llm = vi.hoisted(() => ({ content: '', output: 0, cutOff: undefined as boolean | undefined }));

vi.mock('../src/providers/index.js', () => ({
  createProviderFromUserConfig: () => ({
    name: 'stub',
    chat: async () => ({
      content: llm.content, model: 'stub', tokensUsed: { input: 0, output: llm.output }, cutOff: llm.cutOff,
    }),
    isAvailable: async () => true,
  }),
}));

describe('observer improve with a cut-off reply', () => {
  let root: string;

  // Outside this repository: the observer commits when its vault is inside a git repository
  beforeEach(() => {
    llm.cutOff = undefined;
    root = mkdtempSync(join(tmpdir(), 'wikimem-observer-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the original page when the reply stops at the output cap', async () => {
    const config = getVaultConfig(root);
    const pagePath = join(config.wikiDir, 'long.md');
    const original = `---\ntitle: Long\n---\n${'plain words in one long paragraph '.repeat(600)}THE LAST LINE\n`;
    writeFileSync(pagePath, original, 'utf-8');
    llm.content = original.slice(0, Math.floor(original.length * 0.8));
    llm.output = 4096;

    const report = await runObserver(config, { autoImprove: true, maxImprovements: 1 });

    expect(report.improvements).toHaveLength(1);
    expect(readFileSync(pagePath, 'utf-8')).toBe(original);
    expect(report.improvements[0]!.improved).toBe(false);
  });

  it('saves a whole rewrite even when the thinking before it passed the cap', async () => {
    const config = getVaultConfig(root);
    const pagePath = join(config.wikiDir, 'short.md');
    writeFileSync(pagePath, '---\ntitle: Short\n---\nA short page.\n', 'utf-8');
    llm.content = '---\ntitle: Short\nsummary: A short page\n---\nA short page, now with [[Links]].';
    llm.output = 5000; // the token count of a model that thinks includes the thinking
    llm.cutOff = false;

    const report = await runObserver(config, { autoImprove: true, maxImprovements: 1 });

    expect(report.improvements[0]!.improved).toBe(true);
    expect(readFileSync(pagePath, 'utf-8')).toBe(llm.content);
  });
});
