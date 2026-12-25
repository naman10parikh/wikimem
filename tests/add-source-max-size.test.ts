import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';

describe('add-source --max-file-size on a folder', () => {
  let root: string;
  let lines: string[];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-add-size-'));
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Wiki Schema\n', 'utf-8');
    const big = join(root, 'docs', 'talk.txt');
    writeFileSync(big, 'x', 'utf-8');
    truncateSync(big, 51 * 1024 * 1024);
    lines = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.join(' '));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  async function dryRun(...flags: string[]): Promise<string> {
    const program = new Command();
    registerAddSourceCommand(program);
    await program.parseAsync(['node', 'wikimem', 'add-source', join(root, 'docs'), '-v', root, '--dry-run', ...flags]);
    return lines.join('\n');
  }

  it('takes a 51 MB file when the limit is 100', async () => {
    expect(await dryRun('--max-file-size', '100')).toContain('talk.txt');
  });

  it('says that a file was over the default limit', async () => {
    expect(await dryRun()).toContain('1 files exceeded --max-file-size');
  });
});
