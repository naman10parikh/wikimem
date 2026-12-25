import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';

let cliOutput = '';

// Stands in for `wikimem ingest`, which exits with 0 for an accepted page and for a duplicate
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: () => {
    const proc = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setImmediate(() => {
      proc.stdout.emit('data', Buffer.from(cliOutput));
      proc.emit('close', 0);
    });
    return proc;
  },
}));

import { handleIngestUrl, handleScrape } from '../src/mcp-tools-extended.js';

interface Outcome { success: boolean; message: string }

describe.each([
  ['wikimem_ingest_url', handleIngestUrl],
  ['wikimem_scrape', handleScrape],
])('%s', (_name, handler) => {
  it('does not report a rejected duplicate as ingested', async () => {
    cliOutput = 'Duplicate detected: Exact duplicate of previously ingested source "a.md"\n  Use --force to override.\n  Raw file kept at: /vault/raw/a.md\n';
    const result = await handler('/vault', { url: 'https://example.com/a' }) as Outcome;
    expect(result.success).toBe(false);
    expect(result.message).toContain('duplicate');
  });

  it('still reports an accepted page as ingested', async () => {
    cliOutput = 'Ingested: A\n  Pages created/updated: 1\n';
    const result = await handler('/vault', { url: 'https://example.com/a' }) as Outcome;
    expect(result.success).toBe(true);
    expect(result.message).toContain('Successfully');
  });
});
