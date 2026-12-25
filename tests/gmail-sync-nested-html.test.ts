import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGmail } from '../src/core/sync/gmail.js';

const html = '<p>Meeting moved to Friday</p>';
const thread = {
  id: 't1',
  historyId: '1',
  messages: [{
    id: 'm1',
    threadId: 't1',
    internalDate: String(Date.parse('2026-12-01T00:00:00Z')),
    payload: {
      headers: [{ name: 'Subject', value: 'Meeting' }, { name: 'From', value: 'a@example.com' }],
      mimeType: 'multipart/mixed',
      body: { size: 0 },
      parts: [
        {
          mimeType: 'multipart/related',
          body: { size: 0 },
          parts: [
            { mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url'), size: html.length } },
          ],
        },
        { mimeType: 'application/pdf', body: { size: 1000 } },
      ],
    },
  }],
};

describe('syncGmail with a nested HTML body', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gmail-html-'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('saves the HTML body instead of reporting no content', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify(
        url.includes('/threads/t1?') ? thread : { threads: [{ id: 't1' }], resultSizeEstimate: 1 },
      )),
    );

    await syncGmail({ token: 'test', vaultRoot: root });

    const rawDir = join(root, 'raw');
    const files = readdirSync(rawDir, { recursive: true }).map(String).filter((f) => f.endsWith('.md'));
    expect(files).toHaveLength(1);
    const content = readFileSync(join(rawDir, files[0]!), 'utf-8');
    expect(content).toContain('Meeting moved to Friday');
    expect(content).not.toContain('(no body content)');
  });
});
