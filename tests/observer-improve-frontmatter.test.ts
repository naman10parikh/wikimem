import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig, readWikiPage } from '../src/core/vault.js';

const ORIGINAL = '---\ntitle: My Notes\ntags:\n  - research\n---\n\nA short note.\n';

let root: string;
let pagePath: string;

function replyWith(content: string): void {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ message: { content }, model: 'stub', eval_count: 10 }),
  })));
}

describe('observe --improve keeps the frontmatter', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-frontmatter-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    writeFileSync(join(root, 'config.yaml'), 'provider: ollama\n', 'utf-8');
    pagePath = join(root, 'wiki', 'notes.md');
    writeFileSync(pagePath, ORIGINAL, 'utf-8');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('unwraps a reply that is inside a markdown fence', async () => {
    replyWith('```markdown\n' + ORIGINAL + '\nMore about it.\n```');
    const report = await runObserver(getVaultConfig(root), { autoImprove: true });

    expect(report.improvements[0]?.improved).toBe(true);
    const page = readWikiPage(pagePath);
    expect(page.title).toBe('My Notes');
    expect(page.frontmatter['tags']).toEqual(['research']);
    expect(page.content).toContain('More about it.');
    expect(page.content).not.toContain('```');
  });

  it('keeps the original page when the reply has no frontmatter', async () => {
    replyWith('# My Notes\n\nA short note.\n\n' + 'A longer explanation of the note. '.repeat(10));
    const report = await runObserver(getVaultConfig(root), { autoImprove: true });

    expect(report.improvements[0]?.improved).toBe(false);
    expect(readFileSync(pagePath, 'utf-8')).toBe(ORIGINAL);
  });
});
