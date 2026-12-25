import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/core/ingest.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/ingest.js')>()),
  ingestSource: vi.fn(async (source: string) => ({ title: source, pagesUpdated: 1, linksAdded: 0, rawPath: source })),
}));

import { ingestSource } from '../src/core/ingest.js';
import { deleteAllVaultData } from '../src/core/privacy.js';
import { createServer } from '../src/web/server.js';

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

async function post(path: string, body: unknown = {}): Promise<Record<string, unknown>> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as Record<string, unknown>;
}

describe('connector sync over more than 50 files', () => {
  let vault: string;
  let folder: string;
  let syncPath: string;

  beforeAll(async () => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-sync-cap-vault-'));
    folder = mkdtempSync(join(tmpdir(), 'wikimem-sync-cap-folder-'));
    writeFileSync(join(vault, 'config.yaml'), 'provider: ollama\n');
    // Automations off, so nothing else ingests or calls a model
    mkdirSync(join(vault, '.wikimem'));
    writeFileSync(join(vault, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }));
    for (let i = 0; i < 60; i++) writeFileSync(join(folder, `note-${i}.md`), `note ${i}`);
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    createServer(vault, port);
    await vi.waitFor(() => fetch(`${base}/api/status`), { timeout: 5000 });
    const { connector } = (await post('/api/connectors', { type: 'folder', path: folder })) as { connector: { id: string } };
    syncPath = `/api/connectors/${connector.id}/sync`;
  });

  afterAll(() => {
    rmSync(vault, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });

  it('reaches the files after the first 50 on the next sync', async () => {
    const first = await post(syncPath);
    const second = await post(syncPath);

    expect(first['filesIngested']).toBe(50);
    expect(second['filesIngested']).toBe(10);
    const seen = new Set(vi.mocked(ingestSource).mock.calls.map(([source]) => source));
    expect(seen.size).toBe(60);
  });

  it('takes the files in again after all vault data was deleted', async () => {
    await post(syncPath);
    deleteAllVaultData(vault);
    writeFileSync(join(vault, 'config.yaml'), 'provider: ollama\n');

    const again = await post(syncPath);

    expect(again['filesIngested']).toBe(50);
  });
});
