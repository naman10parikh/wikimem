import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerSandboxRunCommand } from '../src/cli/commands/sandbox-run.js';

// A sandbox that answers every target with some page text, without a network call
vi.mock('e2b', () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: 'test-sandbox',
      files: { write: async () => undefined },
      commands: {
        run: async (cmd: string) => ({
          stdout: JSON.stringify([
            { name: /name\\?":\\?"([^"\\]+)/.exec(cmd)?.[1], ok: true, status: 200, text: 'page text' },
          ]),
          stderr: '',
        }),
      },
      kill: async () => undefined,
    }),
  },
}));

let root = '';

async function sandboxRun(url: string): Promise<void> {
  const program = new Command();
  registerSandboxRunCommand(program);
  await program.parseAsync(['sandbox-run', '--vault', root, '--url', url], { from: 'user' });
}

describe('sandbox-run file names', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-sandbox-names-'));
    mkdirSync(join(root, 'wiki'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    vi.stubEnv('E2B_API_KEY', 'test');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps two pages of the same site', async () => {
    await sandboxRun('https://example.com/a');
    await sandboxRun('https://example.com/b');

    const saved = readdirSync(join(root, 'raw'), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.md'))
      .map((f) => readFileSync(join(root, 'raw', f), 'utf-8'));
    expect(saved).toHaveLength(2);
    expect(saved.some((text) => text.includes('Source: https://example.com/a'))).toBe(true);
    expect(saved.some((text) => text.includes('Source: https://example.com/b'))).toBe(true);
  });
});
