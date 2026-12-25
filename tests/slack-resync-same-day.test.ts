import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncSlack } from '../src/core/sync/slack.js';

let root: string;
let history: Array<{ user: string; text: string; ts: string }>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-slack-'));
  vi.stubGlobal('fetch', async (url: string) => {
    const body: Record<string, unknown> = { ok: true };
    if (url.includes('users.list')) body['members'] = [{ id: 'U1', name: 'ada' }];
    if (url.includes('conversations.list')) body['channels'] = [{ id: 'C1', name: 'general' }];
    if (url.includes('conversations.history')) body['messages'] = history;
    return new Response(JSON.stringify(body), { status: 200 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

function savedChannel(): string {
  const file = readdirSync(join(root, 'raw'), { recursive: true }).find((f) => String(f).endsWith('slack-general.md'));
  return readFileSync(join(root, 'raw', String(file)), 'utf-8');
}

describe('syncSlack twice on one day', () => {
  it('keeps the messages the first sync saved', async () => {
    history = [
      { user: 'U1', text: 'second', ts: '1700000002.000000' },
      { user: 'U1', text: 'first\nwith two lines', ts: '1700000001.000000' },
    ];
    await syncSlack({ token: 't', vaultRoot: root });

    history = [
      { user: 'U1', text: 'third', ts: '1700000003.000000' },
      { user: 'U1', text: 'second, edited', ts: '1700000002.000000' },
    ];
    await syncSlack({ token: 't', vaultRoot: root });

    const quoted = savedChannel().split('\n').filter((l) => l.startsWith('> '));
    expect(quoted).toEqual(['> first', '> with two lines', '> second, edited', '> third']);
  });
});
