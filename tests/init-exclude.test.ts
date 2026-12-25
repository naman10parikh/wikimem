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

describe('init --include and --exclude', () => {
  let base: string;
  let source: string;
  let vault: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-exclude-'));
    source = join(base, 'source');
    vault = join(base, 'vault');
    mkdirSync(source);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  it('keeps excluded files out of a vault made with --from-folder', async () => {
    mkdirSync(join(source, 'private'));
    writeFileSync(join(source, 'private', 'diary.md'), 'secret');
    writeFileSync(join(source, 'open.md'), 'open');

    await runInit(vault, '--from-folder', source, '--exclude', 'private/**');

    expect(existsSync(join(vault, 'raw', 'documents', 'open.md'))).toBe(true);
    expect(existsSync(join(vault, 'raw', 'documents', 'private', 'diary.md'))).toBe(false);
  });

  it('copies only included files with --from-folder', async () => {
    writeFileSync(join(source, 'a.md'), 'a');
    writeFileSync(join(source, 'b.txt'), 'b');

    await runInit(vault, '--from-folder', source, '--include', '*.md');

    expect(existsSync(join(vault, 'raw', 'documents', 'a.md'))).toBe(true);
    expect(existsSync(join(vault, 'raw', 'documents', 'b.txt'))).toBe(false);
  });

  it('keeps an excluded root file out of the --from-repo fallback', async () => {
    writeFileSync(join(source, 'NOTES.md'), 'secret');
    writeFileSync(join(source, 'main.ts'), 'export {};');

    await runInit(vault, '--from-repo', source, '--exclude', 'NOTES.md');

    expect(existsSync(join(vault, 'wiki', 'sources', 'repository-overview.md'))).toBe(true);
    expect(existsSync(join(vault, 'raw', 'documents', 'NOTES.md'))).toBe(false);
  });
});
