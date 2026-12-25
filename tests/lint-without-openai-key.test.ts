import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerLintCommand } from '../src/cli/commands/lint.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import { OpenAIProvider } from '../src/providers/openai.js';

let root = '';
let savedKey: string | undefined;

describe('lint without an OpenAI key', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-lint-nokey-'));
    savedKey = process.env['OPENAI_API_KEY'];
    delete process.env['OPENAI_API_KEY'];
  });

  afterEach(() => {
    if (savedKey !== undefined) process.env['OPENAI_API_KEY'] = savedKey;
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('still checks the wiki', async () => {
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    writeFileSync(join(root, 'config.yaml'), 'provider: openai\n');
    writeWikiPage(join(getVaultConfig(root).wikiDir, 'lonely.md'), 'Nothing links here.', { title: 'Lonely' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const program = new Command();
    registerLintCommand(program);
    await program.parseAsync(['lint', '--vault', root], { from: 'user' });

    expect(log.mock.calls.flat().join('\n')).toContain('Orphan page: "Lonely"');
  });

  it('names the missing key when a model is really needed', async () => {
    await expect(new OpenAIProvider().chat([{ role: 'user', content: 'hi' }])).rejects.toThrow('OpenAI API key not found');
  });
});
