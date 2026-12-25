import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProgram } from '../src/cli/index.js';

describe('wikimem improve --threshold', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-threshold-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n');
    writeFileSync(join(root, 'wiki', 'notes.md'), '---\ntitle: Notes\nsummary: Some notes\n---\n\nNo page links here.\n');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('stops on a value that is not a number and changes nothing', async () => {
    await expect(
      createProgram().parseAsync(['node', 'wikimem', 'improve', '--vault', root, '--threshold', 'high']),
    ).rejects.toThrow('process.exit');

    expect(process.exit).toHaveBeenCalledWith(1);
    expect(readFileSync(join(root, 'wiki', 'index.md'), 'utf-8')).toBe('# Wiki Index\n');
  });
});
