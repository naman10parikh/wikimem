import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGmail } from '../src/core/sync/gmail.js';

function thread(id: string, text: string): unknown {
  return {
    id,
    historyId: '1',
    messages: [{
      id: `m-${id}`,
      threadId: id,
      internalDate: String(Date.parse('2026-12-01T00:00:00Z')),
      payload: {
        headers: [{ name: 'Subject', value: 'Invoice' }, { name: 'From', value: 'a@example.com' }],
        mimeType: 'text/plain',
        body: { data: Buffer.from(text).toString('base64url'), size: text.length },
      },
    }],
  };
}

describe('syncGmail with repeated subjects', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gmail-subject-'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps every thread when two share a subject', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/threads/t1?')) return new Response(JSON.stringify(thread('t1', 'first body')));
      if (url.includes('/threads/t2?')) return new Response(JSON.stringify(thread('t2', 'second body')));
      return new Response(JSON.stringify({ threads: [{ id: 't1' }, { id: 't2' }], resultSizeEstimate: 2 }));
    });

    const result = await syncGmail({ token: 'test', vaultRoot: root });

    const rawDir = join(root, 'raw');
    const files = readdirSync(rawDir, { recursive: true }).map(String).filter((f) => f.endsWith('.md'));
    const all = files.map((f) => readFileSync(join(rawDir, f), 'utf-8')).join('\n');
    expect(result.errors).toEqual([]);
    expect(files).toHaveLength(result.filesWritten);
    expect(all).toContain('first body');
    expect(all).toContain('second body');
  });
});
