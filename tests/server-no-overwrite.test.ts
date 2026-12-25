import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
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

function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function put(path: string, text: string): string {
  const full = join(root, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, text, 'utf-8');
  return full;
}

describe('rename and move never replace another file', () => {
  beforeAll(async () => {
    // Outside the repository, so auto-commit has no git repository to touch
    root = mkdtempSync(join(tmpdir(), 'wikimem-overwrite-'));
    put('.wikimem/scheduler-state.json', JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }));
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    createServer(root, port);
    await waitUntilUp(`${base}/api/status`);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('refuses to rename a page onto another page', async () => {
    const alpha = put('wiki/alpha.md', '---\ntitle: Alpha\n---\nalpha text\n');
    const beta = put('wiki/beta.md', '---\ntitle: Beta\n---\nbeta text\n');
    const res = await post('/api/pages/alpha/rename', { newTitle: 'Beta' });
    expect(res.status).toBe(409);
    expect(readFileSync(alpha, 'utf-8')).toContain('alpha text');
    expect(readFileSync(beta, 'utf-8')).toContain('beta text');
  });

  it('refuses to move a page onto another page', async () => {
    const source = put('wiki/gamma.md', '---\ntitle: Gamma\n---\nfirst text\n');
    const target = put('wiki/zeta/gamma.md', '---\ntitle: Other\n---\nsecond text\n');
    const res = await post('/api/pages/gamma/move', { targetCategory: 'zeta' });
    expect(res.status).toBe(409);
    expect(readFileSync(source, 'utf-8')).toContain('first text');
    expect(readFileSync(target, 'utf-8')).toContain('second text');
  });

  it('refuses to rename or move a raw file onto another raw file', async () => {
    const source = put('raw/a/note.md', 'first');
    const target = put('raw/b/note.md', 'second');
    const moved = await post('/api/raw/move', { path: 'a/note.md', targetDir: 'b' });
    const renamed = await post('/api/raw/rename', { oldPath: 'a/note.md', newPath: 'b/note.md' });
    expect(moved.status).toBe(409);
    expect(renamed.status).toBe(409);
    expect(readFileSync(source, 'utf-8')).toBe('first');
    expect(readFileSync(target, 'utf-8')).toBe('second');
  });

  it('still renames to a free name', async () => {
    put('wiki/delta.md', '---\ntitle: Delta\n---\ndelta text\n');
    const res = await post('/api/pages/delta/rename', { newTitle: 'Epsilon' });
    expect(res.status).toBe(200);
    expect(readFileSync(join(root, 'wiki/epsilon.md'), 'utf-8')).toContain('delta text');
  });
});
