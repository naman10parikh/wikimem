import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { queryWiki } from '../src/core/query.js';
import { registerAskCommand } from '../src/cli/commands/ask.js';

vi.mock('../src/core/query.js', () => ({ queryWiki: vi.fn() }));

describe('ask output', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-ask-'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  async function ask(answer: string): Promise<string> {
    vi.mocked(queryWiki).mockResolvedValue({ answer, sourcesConsulted: [] });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    registerAskCommand(program);
    await program.parseAsync(['ask', 'How?', '--vault', root, '-p', 'ollama'], { from: 'user' });
    return log.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
  }

  it('prints code blocks unchanged and still formats headings around them', async () => {
    const block = '```bash\n# install deps\npnpm install\n```';
    const output = await ask(`# Setup\n\n${block}\n\n## After\n\nDone.`);
    expect(output).toContain(block);
    expect(output).not.toContain('# Setup');
    expect(output).not.toContain('## After');
  });

  it('keeps the comments of a code block that was cut off', async () => {
    const output = await ask('Run this:\n\n```bash\n# install deps\npnpm install');
    expect(output).toContain('```bash\n# install deps\npnpm install');
  });
});
