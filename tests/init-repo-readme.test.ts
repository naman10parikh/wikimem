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

describe('init --from-repo picks the README and root markdown', () => {
  let base: string;
  let repo: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-readme-'));
    repo = join(base, 'repo');
    mkdirSync(repo);
    writeFileSync(join(repo, 'README.md'), '# Widget\n\nWhat it does.');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  it('takes README.md and CHANGELOG.md when the repository also has docs/', async () => {
    mkdirSync(join(repo, 'docs'));
    writeFileSync(join(repo, 'docs', 'guide.md'), 'guide');
    writeFileSync(join(repo, 'CHANGELOG.md'), 'changes');
    const vault = join(base, 'vault');

    await runInit(vault, '--from-repo', repo);

    const documents = join(vault, 'raw', 'documents');
    expect(existsSync(join(documents, 'docs', 'guide.md'))).toBe(true);
    expect(existsSync(join(documents, 'README.md'))).toBe(true);
    expect(existsSync(join(documents, 'CHANGELOG.md'))).toBe(true);
  });

  it('does not take the AGENTS.md it wrote when the vault is the repository', async () => {
    await runInit(repo, '--from-repo', repo);

    expect(existsSync(join(repo, 'AGENTS.md'))).toBe(true);
    expect(existsSync(join(repo, 'raw', 'documents', 'README.md'))).toBe(true);
    expect(existsSync(join(repo, 'raw', 'documents', 'AGENTS.md'))).toBe(false);

    // On a second run the file is there before the scan
    await runInit(repo, '--from-repo', repo, '--force');

    expect(existsSync(join(repo, 'raw', 'documents', 'AGENTS.md'))).toBe(false);
  });
});
