import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

// wiki-private and raw-private sit beside wiki and raw, and their names start the same way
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

function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const q = encodeURIComponent;

describe('a folder beside wiki/ or raw/ whose name starts the same way', () => {
  beforeAll(async () => {
    root = join(mkdtempSync(join(tmpdir(), 'wikimem-neighbour-')), 'vault');
    for (const dir of ['wiki', 'wiki-private', 'raw', 'raw-private', '.wikimem']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }), 'utf-8');
    writeFileSync(join(root, 'wiki', 'open.md'), '---\ntitle: Open\n---\nopen text\n', 'utf-8');
    writeFileSync(join(root, 'wiki-private', 'diary.md'), 'private page\n', 'utf-8');
    writeFileSync(join(root, 'raw', 'note.txt'), 'open note\n', 'utf-8');
    writeFileSync(join(root, 'raw', 'picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 'utf-8');
    writeFileSync(join(root, 'raw-private', 'letter.txt'), 'private letter\n', 'utf-8');
    const port = await freePort();
    base = 'http://127.0.0.1:' + port;
    createServer(root, port);
    await waitUntilUp(base + '/api/status');
  });

  afterAll(() => {
    rmSync(join(root, '..'), { recursive: true, force: true });
  });

  it('cannot be read', async () => {
    const letter = '../raw-private/letter.txt';
    for (const path of [
      '/api/wiki/page/raw?path=' + q(join(root, 'wiki-private', 'diary.md')),
      '/api/raw/view/' + q(letter),
      '/api/raw/file?path=' + q(letter),
      '/api/raw/meta?path=' + q(letter),
    ]) expect((await send('GET', path)).status, path).toBe(403);
  });

  it('cannot be written, deleted, renamed or moved into', async () => {
    const page = { path: join(root, 'wiki-private', 'diary.md'), content: 'changed' };
    expect((await send('PUT', '/api/wiki/page', page)).status).toBe(403);
    expect((await send('DELETE', '/api/raw/file?path=' + q('../raw-private/letter.txt'))).status).toBe(403);
    expect((await send('POST', '/api/raw/rename', { oldPath: 'note.txt', newPath: '../raw-private/note.txt' })).status).toBe(403);
    expect((await send('POST', '/api/raw/move', { path: 'note.txt', targetDir: '../raw-private' })).status).toBe(403);
    expect((await send('POST', '/api/pages/Open/move', { targetCategory: '../wiki-private' })).status).toBe(403);
    expect((await send('POST', '/api/folders', { path: 'wiki-new' })).status).toBe(403);

    expect(readFileSync(join(root, 'wiki-private', 'diary.md'), 'utf-8')).toBe('private page\n');
    expect(readdirSync(join(root, 'wiki-private'))).toEqual(['diary.md']);
    expect(readdirSync(join(root, 'raw-private'))).toEqual(['letter.txt']);
    expect(existsSync(join(root, 'wiki-new'))).toBe(false);
  });

  it('leaves the real folders working', async () => {
    expect((await send('GET', '/api/wiki/page/raw?path=' + q(join(root, 'wiki', 'open.md')))).status).toBe(200);
    expect(await (await send('GET', '/api/raw/file?path=note.txt')).text()).toBe('open note\n');
    expect((await send('POST', '/api/folders', { path: 'wiki/new' })).status).toBe(200);
    expect(existsSync(join(root, 'wiki', 'new'))).toBe(true);
  });

  it('sends an SVG so that a script inside it cannot run', async () => {
    for (const path of ['/api/raw/file?path=picture.svg', '/api/raw/view/picture.svg']) {
      expect((await send('GET', path)).headers.get('content-security-policy'), path).toMatch(/(^|; )sandbox$/);
    }
  });
});
