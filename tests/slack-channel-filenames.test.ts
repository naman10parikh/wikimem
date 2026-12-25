import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncSlack } from '../src/core/sync/slack.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-slack-'));
  vi.stubGlobal('fetch', async (url: string) => {
    const body: Record<string, unknown> = { ok: true };
    if (url.includes('conversations.list')) body['channels'] = [{ id: 'C1', name: '営業' }, { id: 'C2', name: '開発' }];
    if (url.includes('conversations.history')) {
      const channel = new URL(url).searchParams.get('channel');
      body['messages'] = [{ user: 'U1', text: `message in ${channel}`, ts: '1700000001.000000' }];
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

describe('syncSlack file names', () => {
  it('writes one file for each channel with a non-Latin name', async () => {
    const result = await syncSlack({ token: 't', vaultRoot: root });
    const files = readdirSync(join(root, 'raw'), { recursive: true }).map(String).filter((f) => f.endsWith('.md'));
    expect(files).toHaveLength(result.filesWritten);
    const all = files.map((f) => readFileSync(join(root, 'raw', f), 'utf-8')).join('\n');
    expect(all).toContain('message in C1');
    expect(all).toContain('message in C2');
  });
});
