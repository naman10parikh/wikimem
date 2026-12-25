import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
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

describe('OAuth credentials from config.yaml', () => {
  beforeAll(async () => {
    delete process.env['WIKIMEM_LINEAR_CLIENT_ID'];
    delete process.env['WIKIMEM_LINEAR_CLIENT_SECRET'];
    root = mkdtempSync(join(tmpdir(), 'wikimem-oauth-'));
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }), 'utf-8');
    writeFileSync(
      join(root, 'config.yaml'),
      'linear_client_id: example-id\nlinear_client_secret: example-value\n',
      'utf-8',
    );
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    createServer(root, port);
    await waitUntilUp(`${base}/api/status`);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('starts the flow with the saved client id', async () => {
    const res = await fetch(`${base}/api/auth/start/linear`);
    expect(res.status).toBe(200);
    const { url } = await res.json() as { url: string };
    expect(new URL(url).searchParams.get('client_id')).toBe('example-id');
  });
});
