/** A page whose details cannot be read (a colon in the title is enough) is still a page: it opens and is listed, also the first time. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-broken-page-'));
let server: Server;

beforeAll(async () => {
  for (const folder of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, folder));
  writeFileSync(join(root, 'raw', 'note.txt'), 'A note');
  writeFileSync(join(root, 'wiki', 'metals.md'), '---\ntitle: Metals\nsources: [raw/note.txt]\n---\nIron rusts in the rain.\n');
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('a page with a title that breaks the YAML', () => {
  it.each([
    ['/api/pages', 'Rust'],
    ['/api/graph', 'Rust'],
    ['/api/search?q=iron', 'Metals'],
    ['/api/pages/Metals/similar', 'Rust'],
    ['/api/pages/Rust', 'Iron oxide'],
    ['/api/pages/Rust/excerpt', 'Iron oxide'],
    ['/api/raw/meta?path=note.txt', 'metals'],
  ])('%s answers the first time', async (path, expected) => {
    // Each path gets a text that nothing has read before. The name comes first in the folder
    writeFileSync(join(root, 'wiki', 'Rust.md'), `---\ntitle: Rust: an intro\n---\nIron oxide in the rain, for ${path}\n`);
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Connection: 'close' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(expected);
  });
});
