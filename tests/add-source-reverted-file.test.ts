import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/providers/index.js')>()),
  createProviderFromUserConfig: () => ({ name: 'stub', chat, isAvailable: async () => true }),
}));

describe('add-source on a file that goes back to an earlier text', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-add-revert-'));
    for (const dir of ['wiki', 'raw', 'notes']) mkdirSync(join(root, dir), { recursive: true });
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

  it('ingests it again', { timeout: 15000 }, async () => {
    const file = join(root, 'notes', 'tides.md');
    const start = Date.now() / 1000;
    const texts = ['Spring tides come at full moon.', 'Neap tides follow a quarter moon.', 'Spring tides come at full moon.'];

    for (const [n, text] of texts.entries()) {
      writeFileSync(file, text, 'utf-8');
      utimesSync(file, start + n * 10, start + n * 10);
      const program = new Command();
      registerAddSourceCommand(program);
      await program.parseAsync(['node', 'wikimem', 'add-source', file, '-v', root]);
    }

    expect(chat).toHaveBeenCalledTimes(3);
  });
});
