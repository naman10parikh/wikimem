import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGmail } from '../src/core/sync/gmail.js';

function thread(id: string): Record<string, unknown> {
  return {
    id, historyId: '1',
    messages: [{
      id, threadId: id, internalDate: '1767225600000',
      payload: {
        headers: [{ name: 'Subject', value: `Subject ${id}` }, { name: 'From', value: 'a@example.com' }],
        mimeType: 'text/plain',
        body: { size: 5, data: Buffer.from('hello').toString('base64url') },
      },
    }],
  };
}

describe('Gmail sync when one request drops', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gmail-network-'));
    vi.stubGlobal('fetch', async (input: string) => {
      const path = new URL(input).pathname;
      if (path.endsWith('/threads')) {
        return new Response(JSON.stringify({ threads: [{ id: 't1' }, { id: 't2' }, { id: 't3' }], resultSizeEstimate: 3 }));
      }
      const id = path.split('/').pop()!;
      if (id === 't2') throw new TypeError('fetch failed');
      return new Response(JSON.stringify(thread(id)));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the other threads and reports the one that failed', async () => {
    const result = await syncGmail({ token: 'test', vaultRoot: root });
    expect(result.filesWritten).toBe(2);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('t2');
  });
});
