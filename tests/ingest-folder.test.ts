import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerIngestCommand } from '../src/cli/commands/ingest.js';
import { isAlreadyIngested } from '../src/core/ingest.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/providers/index.js')>()),
  createProviderFromUserConfig: () => ({ name: 'stub', chat, isAvailable: async () => true }),
}));

describe('ingest of a folder', () => {
  let root: string;
  let docs: string;
  let logPath: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-folder-'));
    docs = join(root, 'docs');
    logPath = join(root, 'wiki', 'log.md');
    for (const dir of ['wiki', 'raw', 'docs']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Wiki Schema\n', 'utf-8');
    chat.mockReset();
    chat.mockResolvedValue({
      content: '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
      model: 'stub',
      tokensUsed: { input: 0, output: 0 },
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('does not take one file name for the end of another', () => {
    writeFileSync(logPath, `\nProcessed ${join(docs, 'meeting-notes.md')}. Created/updated 2 pages.\n`, 'utf-8');

    expect(isAlreadyIngested(logPath, join(docs, 'meeting-notes.md'))).toBe(true);
    expect(isAlreadyIngested(logPath, join(docs, 'notes.md'))).toBe(false);
  });

  it('ingests a file that is in the log when --force is given', { timeout: 15000 }, async () => {
    const file = join(docs, 'notes.md');
    writeFileSync(file, 'New text about neap tides.', 'utf-8');
    writeFileSync(logPath, `\nProcessed ${file}. Created/updated 1 pages.\n`, 'utf-8');

    const program = new Command();
    registerIngestCommand(program);
    await program.parseAsync(['node', 'wikimem', 'ingest', docs, '-v', root, '--force']);

    expect(chat).toHaveBeenCalledTimes(1);
  });
});
