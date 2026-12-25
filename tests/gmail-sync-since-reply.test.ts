import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewGmail, syncGmail } from '../src/core/sync/gmail.js';

function message(id: string, iso: string): unknown {
  return {
    id,
    threadId: 't1',
    internalDate: String(Date.parse(iso)),
    payload: {
      headers: [{ name: 'Subject', value: 'Plan' }, { name: 'From', value: 'a@example.com' }],
      mimeType: 'text/plain',
      body: { data: Buffer.from('hello').toString('base64url'), size: 5 },
    },
  };
}

describe('Gmail since filter', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gmail-since-'));
    const thread = {
      id: 't1',
      historyId: '1',
      messages: [message('m1', '2026-11-01T00:00:00Z'), message('m2', '2026-12-22T00:00:00Z')],
    };
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify(
        url.includes('/threads/t1?') ? thread : { threads: [{ id: 't1' }], resultSizeEstimate: 1 },
      )),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('includes an older thread that has a reply after the date', async () => {
    const filters = { since: '2026-12-20' };
    const preview = await previewGmail({ token: 'test', vaultRoot: root, filters });
    const result = await syncGmail({ token: 'test', vaultRoot: root, filters });
    expect(preview.items).toHaveLength(1);
    expect(result.filesWritten).toBe(1);
  });

  it('still skips a thread with no message after the date', async () => {
    const result = await syncGmail({ token: 'test', vaultRoot: root, filters: { since: '2026-12-23' } });
    expect(result.filesWritten).toBe(0);
  });
});
