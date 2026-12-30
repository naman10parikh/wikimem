import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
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

describe('init --exclude, however the pattern is written', () => {
  let base: string;
  let source: string;
  let vault: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-spellings-'));
    source = join(base, 'source');
    vault = join(base, 'vault');
    mkdirSync(join(source, 'private', '2026'), { recursive: true });
    writeFileSync(join(source, 'private', '2026', 'diary.md'), 'secret');
    writeFileSync(join(source, 'open.md'), 'open');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  const patterns: Array<[string, () => string]> = [
    ...['private', 'private/', './private/**', 'Private/**', 'private/*', 'diary.md', '*ary.md', '{plans,diary}.md'].map(
      (pattern): [string, () => string] => [pattern, () => pattern],
    ),
    ['a full path', () => join(source, 'private')],
    ['a path from where the person stands', () => relative(process.cwd(), join(source, 'private'))],
  ];
  for (const [name, pattern] of patterns) {
    it(`keeps private/2026/diary.md out with ${name}`, async () => {
      await runInit(vault, '--from-folder', source, '--exclude', pattern());

      expect(existsSync(join(vault, 'raw', 'documents', 'open.md'))).toBe(true);
      expect(existsSync(join(vault, 'raw', 'documents', 'private', '2026', 'diary.md'))).toBe(false);
    });
  }

  it('shuts out only what the pattern names', async () => {
    writeFileSync(join(source, 'private-notes.md'), 'shared');

    await runInit(vault, '--from-folder', source, '--exclude', 'private/2025/,private');

    expect(existsSync(join(vault, 'raw', 'documents', 'private-notes.md'))).toBe(true);
  });

  it('puts neither the text nor the name of an excluded file on the overview page', async () => {
    writeFileSync(join(source, 'README.md'), '# Plans\n\nWe buy Acme in May.\n');

    await runInit(vault, '--from-repo', source, '--exclude', 'README.md,private');

    const overview = readFileSync(join(vault, 'wiki', 'sources', 'repository-overview.md'), 'utf-8');
    expect(overview).toContain('open.md');
    expect(overview).not.toContain('We buy Acme');
    expect(overview).not.toContain('private');
  });

  it('names a pattern that matches no file, and only that one', async () => {
    await runInit(vault, '--from-folder', source, '--exclude', 'pivate,private');

    const said = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(said).toContain('--exclude pivate matches no file here');
    expect(said).not.toContain('--exclude private matches');
  });
});
