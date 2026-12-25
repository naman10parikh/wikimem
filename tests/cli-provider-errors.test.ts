import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';
import { registerAskCommand } from '../src/cli/commands/ask.js';

describe('provider and config errors on the command line', () => {
  let root: string;
  let note: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-errors-'));
    mkdirSync(join(root, 'wiki'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
    note = join(root, 'note.txt');
    writeFileSync(note, 'A note', 'utf-8');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs a command that must fail, and returns what it printed and the exit code it asked for */
  async function runFailing(args: string[]): Promise<{ printed: string; code: unknown }> {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);
    const program = new Command();
    registerAskCommand(program);
    registerAddSourceCommand(program);
    await expect(program.parseAsync([...args, '--vault', root], { from: 'user' })).rejects.toThrow();
    return {
      printed: error.mock.calls.map((call) => String(call[0])).join('\n'),
      code: exit.mock.calls[0]?.[0],
    };
  }

  it('ask prints an unknown provider as a message and exits 1', async () => {
    const { printed, code } = await runFailing(['ask', 'What?', '-p', 'nosuch']);
    expect(printed).toContain('Unknown provider: "nosuch"');
    expect(code).toBe(1);
  });

  it('add-source prints an unknown provider as a message and exits 1', async () => {
    const { printed, code } = await runFailing(['add-source', note, '-p', 'nosuch']);
    expect(printed).toContain('Unknown provider: "nosuch"');
    expect(code).toBe(1);
  });

  it('both report a broken config.yaml and exit 1', async () => {
    writeFileSync(join(root, 'config.yaml'), 'provider: [claude\n', 'utf-8');
    const ask = await runFailing(['ask', 'What?']);
    expect(ask.printed).not.toBe('');
    expect(ask.code).toBe(1);
    vi.mocked(console.error).mockClear();
    vi.mocked(process.exit).mockClear();
    const add = await runFailing(['add-source', note]);
    expect(add.printed).not.toBe('');
    expect(add.code).toBe(1);
  });
});
