import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerInitCommand } from '../src/cli/commands/init.js';

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: vi.fn(async (source: string) => {
    if (source.endsWith('bad.md')) throw new Error('401 invalid key');
    return { title: 't', pagesUpdated: 1, linksAdded: 0, rawPath: source };
  }),
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));

describe('init --from-folder exit code', () => {
  let base: string;
  let source: string;
  let exitCodeBefore: typeof process.exitCode;

  beforeEach(() => {
    exitCodeBefore = process.exitCode;
    process.exitCode = undefined;
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-exit-'));
    source = join(base, 'source');
    mkdirSync(source);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = exitCodeBefore;
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  async function runInit(): Promise<void> {
    const program = new Command();
    registerInitCommand(program);
    await program.parseAsync(['init', join(base, 'vault'), '--from-folder', source], { from: 'user' });
  }

  it('is 1 when a file failed to ingest', async () => {
    writeFileSync(join(source, 'bad.md'), 'text');
    await runInit();
    expect(process.exitCode).toBe(1);
  });

  it('stays unset when every file was ingested', async () => {
    writeFileSync(join(source, 'good.md'), 'text');
    await runInit();
    expect(process.exitCode).toBeUndefined();
  });
});
