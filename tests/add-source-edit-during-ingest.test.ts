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

describe('add-source when a file is edited during its ingest', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-add-edit-'));
    for (const dir of ['wiki', 'raw', 'notes']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Wiki Schema\n', 'utf-8');
    chat.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('ingests the edit on the next run', { timeout: 15000 }, async () => {
    const file = join(root, 'notes', 'data.json');
    writeFileSync(file, '{"tide": "spring"}', 'utf-8');
    chat.mockImplementation(async () => {
      if (chat.mock.calls.length === 1) {
        const later = Date.now() / 1000 + 10;
        writeFileSync(file, '{"tide": "neap"}', 'utf-8');
        utimesSync(file, later, later);
      }
      return {
        content: '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
        model: 'stub',
        tokensUsed: { input: 0, output: 0 },
      };
    });

    for (let run = 0; run < 2; run++) {
      const program = new Command();
      registerAddSourceCommand(program);
      await program.parseAsync(['node', 'wikimem', 'add-source', file, '-v', root]);
    }

    expect(chat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(chat.mock.calls[1])).toContain('neap');
  });
});
