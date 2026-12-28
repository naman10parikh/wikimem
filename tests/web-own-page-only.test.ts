/** The local server answers its own page and scripts on this computer, and no other website. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-own-page-'));
let server: Server;
let port = 0;

beforeAll(async () => {
  for (const folder of ['raw', '.wikimem']) mkdirSync(join(root, folder));
  for (const file of ['photo.png', 'paper.pdf', 'drawing.svg']) writeFileSync(join(root, 'raw', file), file);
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

/** The status of the answer. It asks over node:http, since fetch sets the Host header itself */
async function ask(method: string, path: string, headers: Record<string, string> = {}): Promise<number> {
  return (await answerTo(method, path, headers)).statusCode ?? 0;
}

function answerTo(method: string, path: string, headers: Record<string, string> = {}): Promise<IncomingMessage> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path,
      headers: { host: `localhost:${port}`, 'content-type': 'application/json', connection: 'close', ...headers } },
    (res) => { res.resume(); done(res); });
    req.on('error', fail);
    req.end(method === 'POST' ? '{}' : undefined);
  });
}

describe('the local web server', () => {
  it('answers only under a name of this computer, so no website can point its own name at it', async () => {
    for (const host of ['evil.example', `evil.example:${port}`, `localhost.evil.example:${port}`, '127.0.0.1.evil.example', `10.0.0.5:${port}`]) {
      expect(await ask('GET', '/', { host }), host).toBe(403);
      expect(await ask('GET', '/api/pages', { host }), host).toBe(403);
      expect(await ask('POST', '/api/privacy/accept', { host, origin: `http://${host}` }), host).toBe(403);
    }
    for (const host of ['localhost', `LOCALHOST:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]) {
      expect(await ask('GET', '/api/pages', { host }), host).toBe(200);
    }
  });

  it('gives another website nothing and takes no change from it', async () => {
    const strangers = [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: `http://localhost:${port + 1}` },
      { origin: `https://localhost:${port}` }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }];
    for (const headers of strangers) {
      for (const [method, path] of [['GET', '/api/pages'], ['GET', '/API/pages'], ['OPTIONS', '/api/pages'], ['POST', '/api/privacy/accept'],
        ['DELETE', '/api/pages/x'], ['POST', '/other'], ['POST', '/api/webhook/ingest'], ['POST', '/api/agentdial/email']] as const) {
        expect(await ask(method, path, headers), `${method} ${path} ${JSON.stringify(headers)}`).toBe(403);
      }
    }
  });

  it('still answers its own page, a script, a typed address and a link from elsewhere', async () => {
    const own = { origin: `http://localhost:${port}`, 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'empty' };
    for (const headers of [{}, own, { 'sec-fetch-site': 'none', 'sec-fetch-dest': 'document' }]) {
      expect(await ask('GET', '/api/pages', headers)).toBe(200);
      expect(await ask('POST', '/api/privacy/accept', headers)).toBe(200);
    }
    expect(await ask('GET', '/', { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' })).toBe(200);
  });

  it('treats a request that a tunnel passed on as one from outside, whatever its host says', async () => {
    for (const name of ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'cf-connecting-ip', 'x-real-ip']) {
      const headers = { [name]: '203.0.113.7' };
      for (const [method, path] of [['GET', '/'], ['GET', '/api/pages'], ['GET', '/api/raw/file?path=photo.png'], ['POST', '/api/privacy/accept'],
        ['GET', '/api/auth/callback']] as const) {
        expect(await ask(method, path, headers), `${method} ${path} ${name}`).toBe(403);
      }
      expect(await ask('GET', '/.well-known/oauth-authorization-server', headers), name).toBe(200);
      expect([await ask('POST', '/mcp', headers), await ask('POST', '/api/webhook/ingest', headers)], name).toEqual([401, 401]);
    }
  });

  it('starts nothing for a link or a picture inside a wiki page, and still shows raw files', async () => {
    for (const dest of ['document', 'image', 'iframe', 'video']) {
      const headers = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': dest };
      expect(await ask('GET', '/api/pages', headers), dest).toBe(403);
      expect(await ask('GET', '/api/raw/file?path=photo.png', headers), dest).toBe(200);
    }
  });

  it('shows up in no frame of another website, and a raw file only in a frame of the app', async () => {
    const pages = ['/', '/index.html', '/page/x', '/api/pages', '/api/raw', '/oauth/authorize', '/.well-known/oauth-authorization-server', '/mcp'];
    for (const [path, host] of [...pages.map((path) => [path, 'localhost'] as const), ['/', 'evil.example'] as const]) {
      const { headers } = await answerTo('GET', path, { host });
      expect([headers['x-frame-options'], headers['content-security-policy']], path).toEqual(['DENY', "frame-ancestors 'none'"]);
    }
    for (const path of ['/api/raw/file?path=paper.pdf', '/api/raw/file?path=drawing.svg', '/api/raw/view/drawing.svg']) {
      const { headers, statusCode } = await answerTo('GET', path);
      const policy = `frame-ancestors 'self'${path.endsWith('svg') ? '; sandbox' : ''}`;
      expect([statusCode, headers['x-frame-options'], headers['content-security-policy']], path).toEqual([200, 'SAMEORIGIN', policy]);
    }
  });

  it('stays open where other machines and sign-in pages come in', async () => {
    const tunnel = { host: 'abc.tunnel.example' };
    expect(await ask('GET', '/.well-known/oauth-authorization-server', tunnel)).toBe(200);
    expect(await ask('POST', '/mcp', { ...tunnel, origin: 'https://claude.ai' })).toBe(401);
    expect(await ask('POST', '/api/webhook/ingest', tunnel)).toBe(401); // it asks for the key
    expect(await ask('POST', '/api/webhook/ingest', { ...tunnel, origin: 'http://abc.tunnel.example' })).toBe(403);
    const back = { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' };
    for (const path of ['/api/auth/callback', '/api/mcp-client/callback']) {
      expect(await ask('GET', path, back), path).not.toBe(403);
      expect(await ask('GET', path, tunnel), path).toBe(403);
    }
  });
});
