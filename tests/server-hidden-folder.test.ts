import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

// Express refuses to send a file when any folder in its full path is hidden. A vault in ~/.notes showed no picture.
let home = '';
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

describe('a vault inside a hidden folder', () => {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), '.wikimem-hidden-'));
    const root = join(home, 'vault');
    for (const dir of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: { 'connector-sync': { enabled: false }, 'pipeline-watcher': { enabled: false }, observer: { enabled: false } },
    }), 'utf-8');
    writeFileSync(join(root, 'raw', 'picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf-8');
    writeFileSync(join(root, 'raw', '.secret.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf-8');
    const port = await freePort();
    base = 'http://127.0.0.1:' + port;
    createServer(root, port);
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base + '/api/status')).ok) return; } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('server did not start');
  });

  afterAll(() => rmSync(home, { recursive: true, force: true }));

  it('shows its files', async () => {
    for (const path of ['/api/raw/file?path=picture.svg', '/api/raw/view/picture.svg']) {
      const reply = await fetch(base + path);
      expect(reply.status, path).toBe(200);
      expect(await reply.text(), path).toContain('<svg');
    }
  });

  it('still refuses a hidden file inside the vault', async () => {
    expect((await fetch(base + '/api/raw/file?path=.secret.svg')).status).toBe(404);
  });

  it('opens the app on any page address', async () => {
    expect((await fetch(base + '/some/page')).status).toBe(200);
  });
});
