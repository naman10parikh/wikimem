import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerSandboxRunCommand } from '../src/cli/commands/sandbox-run.js';
import { registerScrapeCommand } from '../src/cli/commands/scrape.js';

// What a run returns when the page answered 404
vi.mock('../src/core/sandbox-scrape.js', () => ({
  scrapeUrlInSandbox: async () => ({ sandboxId: 'test-sandbox', filesDeposited: 0, entries: [] }),
}));

let root = '';

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  registerSandboxRunCommand(program);
  registerScrapeCommand(program);
  await program.parseAsync([...args, '--vault', root], { from: 'user' });
}

describe('scrape exit codes', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-scrape-exit-'));
    mkdirSync(join(root, 'wiki'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    writeFileSync(join(root, 'config.yaml'), 'sources:\n  - name: HN Front Page\n    type: rss\n');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('sandbox-run fails when no file was saved', async () => {
    await expect(run('sandbox-run', '--url', 'https://example.com/gone')).rejects.toThrow('exit 1');
  });

  it('scrape fails when the named source does not exist', async () => {
    await expect(run('scrape', '--source', 'HN Frontpage')).rejects.toThrow('exit 1');
  });
});
