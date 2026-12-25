import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerImproveCommand } from '../src/cli/commands/improve.js';
import { writeWikiPage } from '../src/core/vault.js';

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/providers/index.js')>()),
  createProviderFromUserConfig: () => ({
    name: 'stub',
    chat: async () => {
      throw new Error('rate limited');
    },
    isAvailable: async () => true,
  }),
}));

describe('improve command', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-improve-cli-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Wiki Schema\n', 'utf-8');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('does not call a failed improvement applied', { timeout: 15000 }, async () => {
    writeWikiPage(join(root, 'wiki', 'notes.md'), 'We compared [[Vector Search]] with keywords.', {
      title: 'Notes',
      summary: 'Notes on search',
    });
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.join(' '));
    });

    const program = new Command();
    registerImproveCommand(program);
    // A threshold above 100 makes improve act whatever the score is
    await program.parseAsync(['node', 'wikimem', 'improve', '-v', root, '--threshold', '101']);

    const line = lines.find((l) => l.includes('Create missing page'));
    expect(line).toBeDefined();
    expect(line).toContain('[not applied]');
    expect(line).not.toContain('[applied]');
  });
});
