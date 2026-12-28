/** The GitHub, Slack and AgentDial webhooks: open to scripts on this computer, and to others only with the key in the address. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-webhooks-'));
const ADDRESSES = ['/api/webhook/github', '/api/webhook/slack', '/api/agentdial/email', '/api/agentdial/slack'];
let server: Server;
let port = 0;

beforeAll(async () => {
  for (const folder of ['raw', '.wikimem']) mkdirSync(join(root, folder));
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** Asks over node:http, since fetch sets the Host header itself. The body is Slack's handshake, so no model is asked. */
function ask(method: string, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path,
      headers: { host: `localhost:${port}`, 'content-type': 'application/json', connection: 'close', ...headers } }, (res) => {
      let body = '';
      res.on('data', (part) => { body += part; });
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end(method === 'POST' ? JSON.stringify({ type: 'url_verification', challenge: 'abc123' }) : undefined);
  });
}

describe('the GitHub, Slack and AgentDial webhooks', () => {
  it('take nothing from outside without the key', async () => {
    for (const headers of [{ host: 'tunnel.example' }, { 'x-forwarded-for': '203.0.113.9' }]) {
      for (const path of ADDRESSES) {
        for (const address of [path, `${path}?key=`, `${path}?key=wrong`, `${path}/?key=wrong`, path.toUpperCase()]) {
          expect((await ask('POST', address, headers)).status, address).toBe(401);
        }
      }
    }
  });

  it('answer from outside with the key, and a script on this computer without it', async () => {
    const { url } = JSON.parse((await ask('GET', '/api/auth/webhook-url')).body) as { url: string };
    const key = new URL(url).search;
    for (const path of ADDRESSES) {
      expect((await ask('POST', path + key, { host: 'tunnel.example' })).status, path).not.toBe(401);
      expect((await ask('POST', path)).status, path).not.toBe(401);
    }
    expect((await ask('POST', '/api/agentdial/slack' + key, { host: 'tunnel.example' })).body).toContain('abc123');
  });
});
