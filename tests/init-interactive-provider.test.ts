import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';

const answers = vi.hoisted(() => ({ select: [] as string[], password: '' }));

vi.mock('@clack/prompts', () => ({
  intro: () => {},
  outro: () => {},
  log: { success: () => {} },
  isCancel: () => false,
  text: async () => '.',
  select: async () => answers.select.shift(),
  password: async () => answers.password,
}));

import { registerInitCommand } from '../src/cli/commands/init.js';
import { loadConfig } from '../src/core/config.js';

describe('init --interactive provider choice', () => {
  const previousTty = process.stdin.isTTY;
  const previousKey = process.env['OPENAI_API_KEY'];
  let base: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-provider-'));
    process.stdin.isTTY = true;
    delete process.env['OPENAI_API_KEY'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.stdin.isTTY = previousTty;
    if (previousKey === undefined) delete process.env['OPENAI_API_KEY'];
    else process.env['OPENAI_API_KEY'] = previousKey;
    rmSync(base, { recursive: true, force: true });
  });

  async function runInit(): Promise<string> {
    const vault = join(base, 'vault');
    const program = new Command();
    registerInitCommand(program);
    await program.parseAsync(['init', vault, '--interactive'], { from: 'user' });
    return join(vault, 'config.yaml');
  }

  it('writes the local provider the user picked', async () => {
    answers.select = ['personal', 'ollama'];
    expect(loadConfig(await runInit()).provider).toBe('ollama');
  });

  it('uses a typed key for this run and does not write it to disk', async () => {
    answers.select = ['personal', 'openai'];
    answers.password = 'fake-key-for-test';
    const configPath = await runInit();
    expect(loadConfig(configPath).provider).toBe('openai');
    expect(process.env['OPENAI_API_KEY']).toBe('fake-key-for-test');
    expect(readFileSync(configPath, 'utf-8')).not.toContain('fake-key-for-test');
  });
});
