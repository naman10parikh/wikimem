/** An app outside this computer gets into the wiki only with the approval code that the owner reads in the terminal. */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const REDIRECT = 'https://client.example/cb';
const VERIFIER = 'v'.repeat(43);
const root = mkdtempSync(join(tmpdir(), 'wikimem-approval-'));
const printed: string[] = [];
let server: Server;
let port = 0;

beforeAll(async () => {
  mkdirSync(join(root, '.wikimem'));
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.stubEnv('WIKIMEM_OAUTH_AUTO_APPROVE', '1'); // for this computer only, so it must change nothing here
  vi.spyOn(console, 'log').mockImplementation((line: string) => { printed.push(line); });
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(printed.join()).toContain('Vault:'), { timeout: 10_000 });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

type Headers = Record<string, string>;
const TUNNEL: Headers = { host: 'abc.tunnel.example', origin: 'https://abc.tunnel.example', 'sec-fetch-site': 'same-origin' };

function send(method: string, path: string, headers: Headers = {}, body = ''): Promise<{ status: number; headers: Record<string, unknown>; text: string }> {
  return new Promise((done, fail) => {
    const type = body.startsWith('{') ? 'application/json' : 'application/x-www-form-urlencoded';
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, 'content-type': type, connection: 'close', ...headers } }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += String(chunk); });
      res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

const codes = (): string[] => printed.filter((line) => /approval code/i.test(line)).map((line) => /: (\w{8})\s*$/.exec(line)?.[1] ?? '');
const lastCode = (): string => codes().at(-1) ?? '';

const openPage = (app: Record<string, string>, headers: Headers) =>
  send('GET', `/oauth/authorize?${new URLSearchParams({ ...app, response_type: 'code' })}`, headers);

/** A new app that has registered itself, as anybody can */
async function newApp(): Promise<Record<string, string>> {
  const { text } = await send('POST', '/oauth/register', TUNNEL, JSON.stringify({ client_name: 'App', redirect_uris: [REDIRECT] }));
  return { client_id: (JSON.parse(text) as { client_id: string }).client_id, redirect_uri: REDIRECT, scope: 'read:wiki',
    code_challenge: createHash('sha256').update(VERIFIER).digest('base64url') };
}

const approve = (app: Record<string, string>, headers: Headers, typed?: string) => send('POST', '/oauth/authorize', headers,
  new URLSearchParams({ ...app, action: 'allow', ...(typed === undefined ? {} : { approval_code: typed }) }).toString());
const askForToken = (fields: Record<string, string>) => send('POST', '/oauth/token', TUNNEL,
  new URLSearchParams({ grant_type: 'authorization_code', redirect_uri: REDIRECT, code_verifier: VERIFIER, ...fields }).toString());
const codeIn = (answer: { headers: Record<string, unknown> }): string => new URL(String(answer.headers['location'])).searchParams.get('code') ?? '';

describe('the approval of an app outside this computer', () => {
  it('needs the code that the terminal shows once at the start, and gives nothing without it', async () => {
    expect(codes()).toHaveLength(1);
    expect(lastCode()).toMatch(/^[1-9A-HJKMNP-Z]{8}$/);
    const app = await newApp();
    const page = await openPage(app, TUNNEL);
    expect(page.status).toBe(200);
    expect(page.text).toContain('name="approval_code"');
    expect(page.text).not.toContain(lastCode());

    for (const typed of [undefined, '', 'WRONG234']) {
      const refused = await approve(app, TUNNEL, typed);
      expect([refused.status, refused.headers['location']], typed).toEqual([403, undefined]);
      expect(refused.text).toContain('name="approval_code"'); // the page again, to try once more
    }
    const allowed = await approve(app, TUNNEL, ` ${lastCode().toLowerCase()} `);
    expect(allowed.status).toBe(302);
    const { status, text } = await askForToken({ code: codeIn(allowed), client_id: app['client_id'] ?? '' });
    expect(status).toBe(200);
    const { access_token: token } = JSON.parse(text) as { access_token: string };
    const list = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect((await send('POST', '/mcp', { host: 'abc.tunnel.example', authorization: `Bearer ${token}` }, list)).status).toBe(200);
  });

  it('gets a new code after five wrong tries, so that nobody can guess it', async () => {
    const app = await newApp();
    const first = lastCode();
    for (let i = 0; i < 5 && lastCode() === first; i++) expect((await approve(app, TUNNEL, 'WRONG234')).status).toBe(403);
    expect(lastCode()).not.toBe(first);
    expect((await approve(app, TUNNEL, first)).status).toBe(403);
    expect((await approve(app, TUNNEL, lastCode())).status).toBe(302);
  });

  it('needs no code on this computer, but does when a tunnel or another website is behind the request', async () => {
    const app = await newApp();
    const own = { origin: `http://localhost:${port}`, 'sec-fetch-site': 'same-origin' };
    const page = await openPage(app, { 'sec-fetch-site': 'cross-site' });
    expect([page.status, page.text.includes('approval_code')]).toEqual([200, false]);
    for (const outside of [{ 'x-forwarded-for': '203.0.113.7' }, { 'x-forwarded-host': 'abc.tunnel.example' }, { forwarded: 'for=203.0.113.7' },
      { 'cf-connecting-ip': '203.0.113.7' }, { 'x-real-ip': '203.0.113.7' }, { origin: 'https://abc.tunnel.example' }, { 'sec-fetch-site': 'cross-site' }] as Headers[]) {
      const refused = await approve(app, { ...own, ...outside });
      expect([refused.status, refused.headers['location']], JSON.stringify(outside)).toEqual([403, undefined]);
    }
    expect((await approve(app, own)).status).toBe(302);
  });

  it('needs the code each time, since anybody can ask in the name of an app that was approved before', async () => {
    const app = await newApp();
    expect((await approve(app, TUNNEL, lastCode())).status).toBe(302);
    const again = await openPage(app, TUNNEL);
    expect([again.status, again.headers['location']]).toEqual([200, undefined]);
    expect(again.text).toContain('name="approval_code"');
    expect((await openPage(app, {})).status).toBe(302); // the owner's own browser skips the page, as before
  });

  it('shows where the access goes, and never inside the page of another website', async () => {
    const page = await openPage(await newApp(), TUNNEL);
    expect(page.text).toContain('<strong>client.example</strong>');
    expect(page.headers['content-security-policy']).toBe("frame-ancestors 'none'");
  });

  it('is good for one token, for this app, its own address and its own verifier only', async () => {
    const app = await newApp();
    const id = app['client_id'] ?? '';
    expect((await approve({ ...app, redirect_uri: `${REDIRECT}/other` }, TUNNEL, lastCode())).status).toBe(400);
    for (const wrong of [{ client_id: (await newApp())['client_id'] ?? '' }, { redirect_uri: `${REDIRECT}/other` }, { code_verifier: 'w'.repeat(43) }]) {
      const code = codeIn(await approve(app, TUNNEL, lastCode()));
      expect((await askForToken({ code, client_id: id, ...wrong })).status, JSON.stringify(wrong)).toBe(400);
    }
    const code = codeIn(await approve(app, TUNNEL, lastCode()));
    expect((await askForToken({ code, client_id: id })).status).toBe(200);
    expect((await askForToken({ code, client_id: id })).status).toBe(400);
  });
});
