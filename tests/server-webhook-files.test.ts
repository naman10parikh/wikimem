import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

let root = '';
let base = '';

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createNetServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });
}

async function waitUntilUp(url: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('server did not start');
}

async function send(path: string, body: unknown, headers: Record<string, string> = {}): Promise<void> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
}

/** Text of every raw file whose name starts with the prefix. */
function rawTexts(prefix: string): string[] {
  return readdirSync(join(root, 'raw'), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.md') && f.includes(prefix))
    .map((f) => readFileSync(join(root, 'raw', f), 'utf-8'));
}

describe('webhook deliveries are all kept', () => {
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-webhook-'));
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    // Automations off, so nothing tries to call a model
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }), 'utf-8');
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    createServer(root, port);
    await waitUntilUp(`${base}/api/status`);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps two Slack messages from one channel, and one copy of a redelivery', async () => {
    const message = (text: string, ts: string) => ({
      type: 'event_callback',
      event: { type: 'message', text, user: 'U1', channel: 'C1', ts },
    });
    await send('/api/webhook/slack', message('first message', '1.1'));
    await send('/api/webhook/slack', message('second message', '2.2'));
    await send('/api/webhook/slack', message('second message', '2.2'));
    const texts = rawTexts('slack-');
    expect(texts).toHaveLength(2);
    expect(texts.join('\n')).toContain('first message');
    expect(texts.join('\n')).toContain('second message');
  });

  it('keeps two GitHub pushes to one branch', async () => {
    const push = (id: string, message: string) => ({
      ref: 'refs/heads/main',
      repository: { full_name: 'org/repo' },
      commits: [{ id, message, author: { name: 'Dev' } }],
    });
    await send('/api/webhook/github', push('aaaaaaa1', 'first commit'), { 'X-GitHub-Event': 'push' });
    await send('/api/webhook/github', push('bbbbbbb2', 'second commit'), { 'X-GitHub-Event': 'push' });
    const texts = rawTexts('github-');
    expect(texts).toHaveLength(2);
    expect(texts.join('\n')).toContain('first commit');
    expect(texts.join('\n')).toContain('second commit');
  });
});
