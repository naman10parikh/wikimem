/** The ingest webhook takes text only from a sender that knows the key in its address, and the token when one is set. */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-webhook-key-'));
let server: Server;
let base = '';

beforeAll(async () => {
  mkdirSync(join(root, '.wikimem'));
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** Sends no text, so that a sender who gets in is told what is missing (400) and no model is called */
async function send(query: string, headers: Record<string, string> = {}): Promise<number> {
  return (await fetch(`${base}/api/webhook/ingest${query}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' })).status;
}

describe('the ingest webhook', () => {
  it('takes nothing before anybody was given its address', async () => {
    expect(existsSync(join(root, '.wikimem', 'webhook-id.txt'))).toBe(false);
    expect([await send(''), await send('?key='), await send('?key=undefined')]).toEqual([401, 401, 401]);
  });

  it('takes text only with the key in its address, also when the file of the key was emptied', async () => {
    const address = async () => new URL(((await (await fetch(`${base}/api/auth/webhook-url`)).json()) as { url: string }).url).search;
    const query = await address();
    expect(query).toMatch(/^\?key=\w{32}$/);
    expect(await send(query)).toBe(400);
    for (const wrong of ['', '?key=', query.slice(0, -1), `${query}0`, query.toUpperCase()]) expect(await send(wrong), wrong).toBe(401);

    writeFileSync(join(root, '.wikimem', 'webhook-id.txt'), '\n');
    expect([await send(''), await send('?key='), await send(query)]).toEqual([401, 401, 401]);
    expect(await send(await address())).toBe(400);
  });

  it('asks for the token too, when Settings hold one', async () => {
    const { url } = (await (await fetch(`${base}/api/auth/webhook-url`)).json()) as { url: string };
    const query = new URL(url).search;
    await fetch(`${base}/api/automations/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ automation: 'webhook', key: 'token', value: 'my-token' }) });
    expect([await send(query), await send(query, { Authorization: 'Bearer other' }), await send('', { Authorization: 'Bearer my-token' })]).toEqual([401, 401, 401]);
    expect(await send(query, { Authorization: 'Bearer my-token' })).toBe(400);
  });
});
