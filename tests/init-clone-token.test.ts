import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';

// No network: both calls fail the way Node does, with the full command in the message.
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execSync: (cmd: string) => {
    throw new Error(`Command failed: ${cmd}`);
  },
  execFileSync: (file: string, args: string[]) => {
    throw new Error(`Command failed: ${[file, ...args].join(' ')}`);
  },
}));

import { registerInitCommand } from '../src/cli/commands/init.js';

describe('init --from-repo clone failure', () => {
  const previousToken = process.env['GITHUB_TOKEN'];
  let base: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-clone-'));
    process.env['GITHUB_TOKEN'] = 'fake-token-for-test';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (previousToken === undefined) delete process.env['GITHUB_TOKEN'];
    else process.env['GITHUB_TOKEN'] = previousToken;
    rmSync(base, { recursive: true, force: true });
  });

  it('does not print the GitHub token', async () => {
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => void printed.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args) => void printed.push(args.join(' ')));
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);

    const program = new Command();
    registerInitCommand(program);
    await expect(
      program.parseAsync(['init', join(base, 'v'), '--from-repo', 'https://github.com/me/typo'], { from: 'user' }),
    ).rejects.toThrow('exit 1');

    const output = printed.join('\n');
    expect(output).toContain('Failed to clone repository');
    expect(output).toContain('github.com/me/typo');
    expect(output).not.toContain('fake-token-for-test');
  });
});
