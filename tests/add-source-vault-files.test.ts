import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';

const { chat } = vi.hoisted(() => ({ chat: vi.fn() }));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/providers/index.js')>()),
  createProviderFromUserConfig: () => ({ name: 'stub', chat, isAvailable: async () => true }),
}));

describe('add-source on the folder that holds the vault', () => {
  let root: string;

  // A temporary folder outside this repository: ingest commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-add-own-'));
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

  async function addSource(): Promise<void> {
    const program = new Command();
    registerAddSourceCommand(program);
    await program.parseAsync(['node', 'wikimem', 'add-source', root, '-v', root]);
  }

  it('sends the notes once, and never config.yaml', { timeout: 15000 }, async () => {
    writeFileSync(join(root, 'config.yaml'), 'provider: claude\napi_key: fake-key-for-test\n', 'utf-8');
    writeFileSync(join(root, 'notes', 'tides.md'), 'Notes on spring and neap tides.', 'utf-8');

    await addSource();
    const sent = JSON.stringify(chat.mock.calls);
    expect(sent).toContain('spring and neap');
    expect(sent).not.toContain('fake-key-for-test');

    chat.mockClear();
    await addSource();
    expect(chat).not.toHaveBeenCalled();
  });
});
