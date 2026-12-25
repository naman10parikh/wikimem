import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';

const cli = vi.hoisted(() => ({ output: '' }));

// Stand in for the CLI: print what `wikimem ingest` prints, then exit 0
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  const spawn = () => {
    const proc = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setTimeout(() => {
      proc.stdout.emit('data', Buffer.from(cli.output));
      proc.emit('close', 0);
    }, 0);
    return proc;
  };
  return { ...original, spawn, default: { ...original, spawn } };
});

import { runWikimemTool } from '../src/mcp-server.js';

async function ingest(output: string): Promise<{ success: boolean; message: string }> {
  cli.output = output;
  return await runWikimemTool('wikimem_ingest', { source: 'notes.md' }, process.cwd()) as { success: boolean; message: string };
}

describe('wikimem_ingest when the CLI adds nothing', () => {
  it('does not report success for a duplicate, an empty folder or a folder with nothing new', async () => {
    const outputs = [
      '- Ingesting notes.md...\n⚠ Duplicate detected: Exact duplicate of previously ingested source "notes.md"\n  Use --force to override.\n  Raw file kept at: raw/notes.md\n',
      'No ingestable files found in directory.\n',
      '\n--- Batch Summary ---\n  Ingested: 0\n  Skipped:  2 (already ingested)\n  Total:    2 files\n',
    ];
    for (const output of outputs) {
      const result = await ingest(output);
      expect(result.success).toBe(false);
      expect(result.message).toContain('Nothing was ingested');
    }
  });

  it('still reports success when pages were written', async () => {
    const result = await ingest('- Ingesting notes.md...\n✔ Ingested: Notes\n  Pages created/updated: 3\n');
    expect(result.success).toBe(true);
    expect(result.message).toContain('Successfully ingested');
  });
});
