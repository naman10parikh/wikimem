import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerInitCommand } from '../src/cli/commands/init.js';

// No LLM call: these tests only look at which files reach raw/
vi.mock('../src/core/ingest.js', () => ({
  ingestSource: vi.fn(async () => ({ title: 't', pagesUpdated: 1, linksAdded: 0, rawPath: '' })),
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));

async function runInit(...args: string[]): Promise<void> {
  const program = new Command();
  registerInitCommand(program);
  await program.parseAsync(['init', ...args], { from: 'user' });
}

describe('init with a repeated --include or --exclude', () => {
  let base: string;
  let repo: string;
  let vault: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-globs-'));
    repo = join(base, 'repo');
    vault = join(base, 'vault');
    mkdirSync(join(repo, 'docs', 'private'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'guide.md'), 'guide');
    writeFileSync(join(repo, 'docs', 'draft.md'), 'draft');
    writeFileSync(join(repo, 'docs', 'private', 'x.md'), 'secret');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  it('obeys every --exclude, not only the last', async () => {
    await runInit(vault, '--from-repo', repo, '--exclude', 'docs/private/**', '--exclude', 'docs/draft.md');

    const docs = join(vault, 'raw', 'documents', 'docs');
    expect(existsSync(join(docs, 'guide.md'))).toBe(true);
    expect(existsSync(join(docs, 'draft.md'))).toBe(false);
    expect(existsSync(join(docs, 'private', 'x.md'))).toBe(false);
  });

  it('obeys every --include, not only the last', async () => {
    await runInit(vault, '--from-repo', repo, '--include', 'docs/guide.md', '--include', 'docs/draft.md');

    const docs = join(vault, 'raw', 'documents', 'docs');
    expect(existsSync(join(docs, 'guide.md'))).toBe(true);
    expect(existsSync(join(docs, 'draft.md'))).toBe(true);
    expect(existsSync(join(docs, 'private', 'x.md'))).toBe(false);
  });
});
