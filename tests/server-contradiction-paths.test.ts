import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

let parent = '';
let base = '';
let pageA = '';
let pageB = '';
let outside = '';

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

function resolveConflict(pageAPath: string, pageBPath: string, resolution: string): Promise<Response> {
  return fetch(`${base}/api/contradictions/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pageAPath, pageBPath, resolution }),
  });
}

describe('POST /api/contradictions/resolve', () => {
  beforeAll(async () => {
    parent = mkdtempSync(join(tmpdir(), 'wikimem-resolve-'));
    const root = join(parent, 'vault');
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }), 'utf-8');
    pageA = join(root, 'wiki', 'a.md');
    pageB = join(root, 'wiki', 'b.md');
    outside = join(parent, 'outside.md');
    writeFileSync(pageA, '---\ntitle: A\n---\na text\n', 'utf-8');
    writeFileSync(pageB, '---\ntitle: B\n---\nb text\n', 'utf-8');
    writeFileSync(outside, 'not a wiki page\n', 'utf-8');
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    createServer(root, port);
    await waitUntilUp(`${base}/api/status`);
  });

  afterAll(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it('refuses a path outside the wiki folder and leaves that file alone', async () => {
    expect((await resolveConflict(outside, pageB, 'keep-a')).status).toBe(403);
    expect((await resolveConflict(pageA, outside, 'keep-b')).status).toBe(403);
    expect(readFileSync(outside, 'utf-8')).toBe('not a wiki page\n');
  });

  it('still resolves two wiki pages', async () => {
    expect((await resolveConflict(pageA, pageB, 'keep-a')).status).toBe(200);
    expect(readFileSync(pageA, 'utf-8')).toContain('conflicts_resolved');
  });
});
