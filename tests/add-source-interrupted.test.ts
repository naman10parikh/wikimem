import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';
import { loadManifest } from '../src/core/source-manifest.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/providers/index.js')>()),
  createProviderFromUserConfig: () => ({ name: 'stub', chat, isAvailable: async () => true }),
}));

describe('add-source manifest during a run', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-add-stop-'));
    for (const dir of ['wiki', 'raw', 'notes']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Wiki Schema\n', 'utf-8');
    chat.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('has the first file on disk while the second is still being ingested', { timeout: 15000 }, async () => {
    writeFileSync(join(root, 'notes', 'a.md'), 'Alpha project: a parser for old maps.', 'utf-8');
    writeFileSync(join(root, 'notes', 'b.md'), 'Beta service, which sends weather reports by post.', 'utf-8');
    const savedAtCall: number[] = [];
    chat.mockImplementation(async () => {
      savedAtCall.push(Object.keys(loadManifest(root).entries).length);
      return {
        content: '```page\nTITLE: Tides\nCATEGORY: concepts\nTAGS: sea\nSUMMARY: How tides work\n---\nThe moon pulls the sea.\n```',
        model: 'stub',
        tokensUsed: { input: 0, output: 0 },
      };
    });

    const program = new Command();
    registerAddSourceCommand(program);
    await program.parseAsync(['node', 'wikimem', 'add-source', join(root, 'notes'), '-v', root]);

    expect(savedAtCall).toHaveLength(2);
    expect(savedAtCall[0]).toBe(0);
    expect(savedAtCall[1]).toBeGreaterThan(0);
  });
});
