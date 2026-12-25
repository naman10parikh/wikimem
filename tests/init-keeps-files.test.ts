import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerInitCommand } from '../src/cli/commands/init.js';

async function runInit(...args: string[]): Promise<void> {
  const program = new Command();
  registerInitCommand(program);
  await program.parseAsync(['init', ...args], { from: 'user' });
}

describe('init in a folder that already has files', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-init-keep-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the existing .gitignore rules and adds its own once', async () => {
    const path = join(root, '.gitignore');
    writeFileSync(path, 'secrets.json\n', 'utf-8');

    await runInit(root);
    const first = readFileSync(path, 'utf-8');
    expect(first.split('\n')).toContain('secrets.json');
    expect(first.split('\n')).toContain('raw/');
    expect(first.split('\n')).toContain('config.yaml');

    await runInit(root, '--force');
    expect(readFileSync(path, 'utf-8')).toBe(first);
  });

  it('refuses to replace an existing config.yaml without --force', async () => {
    const path = join(root, 'config.yaml');
    writeFileSync(path, 'title: my own project\n', 'utf-8');

    await expect(runInit(root)).rejects.toThrow('exit 1');
    expect(readFileSync(path, 'utf-8')).toBe('title: my own project\n');
  });
});
