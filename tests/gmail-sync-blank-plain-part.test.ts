import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGmail } from '../src/core/sync/gmail.js';
import { collectFiles } from '../src/core/ingest.js';

function part(mimeType: string, text: string): Record<string, unknown> {
  return { mimeType, body: { size: text.length, data: Buffer.from(text).toString('base64url') } };
}

const ALTERNATIVE = [part('text/plain', '\r\n'), part('text/html', '<p>Your order shipped</p>')];

describe('Gmail sync with a blank plain-text part', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gmail-blank-'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  async function syncedText(parts: unknown[]): Promise<string> {
    vi.stubGlobal('fetch', async (input: string) => {
      if (new URL(input).pathname.endsWith('/threads')) {
        return new Response(JSON.stringify({ threads: [{ id: 't1' }], resultSizeEstimate: 1 }));
      }
      return new Response(JSON.stringify({
        id: 't1', historyId: '1',
        messages: [{
          id: 'm1', threadId: 't1', internalDate: '1767225600000',
          payload: {
            headers: [{ name: 'Subject', value: 'Order' }, { name: 'From', value: 'shop@example.com' }],
            mimeType: 'multipart/mixed', body: { size: 0 }, parts,
          },
        }],
      }));
    });
    await syncGmail({ token: 'test', vaultRoot: root });
    return readFileSync(collectFiles(join(root, 'raw'), true)[0]!, 'utf-8');
  }

  it('uses the HTML part', async () => {
    expect(await syncedText(ALTERNATIVE)).toContain('Your order shipped');
  });

  it('uses the HTML part when both are nested', async () => {
    const nested = [{ mimeType: 'multipart/alternative', body: { size: 0 }, parts: ALTERNATIVE }];
    expect(await syncedText(nested)).toContain('Your order shipped');
  });
});
