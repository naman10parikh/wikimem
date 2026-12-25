import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

import { registerOAuthRoutes } from '../src/mcp/oauth-server.js';

const REDIRECT = 'http://127.0.0.1:65535/cb';
const savedAutoApprove = process.env['WIKIMEM_OAUTH_AUTO_APPROVE'];
let root: string;
let server: http.Server;
let port: number;

function request(method: string, path: string, body?: string, type?: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: body && type ? { 'Content-Type': type, 'Content-Length': String(Buffer.byteLength(body)) } : {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf-8') }));
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

beforeAll(async () => {
  delete process.env['WIKIMEM_OAUTH_AUTO_APPROVE'];
  root = mkdtempSync(join(tmpdir(), 'wikimem-oauth-scope-'));
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  registerOAuthRoutes(app, { vaultRoot: root, port: 0 });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
  if (savedAutoApprove !== undefined) process.env['WIKIMEM_OAUTH_AUTO_APPROVE'] = savedAutoApprove;
});

describe('OAuth session approval', () => {
  it('asks again when an approved client requests a wider scope', async () => {
    const reg = await request(
      'POST',
      '/oauth/register',
      JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Reader', scope: 'read:wiki' }),
      'application/json',
    );
    const { client_id: clientId } = JSON.parse(reg.text) as { client_id: string };
    const authorize = (scope: string) => {
      const qs = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: REDIRECT,
        code_challenge: 'x'.repeat(43),
        code_challenge_method: 'S256',
        scope,
      });
      return request('GET', `/oauth/authorize?${qs.toString()}`);
    };

    expect((await authorize('read:wiki')).status).toBe(200);

    const allow = await request(
      'POST',
      '/oauth/authorize',
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: REDIRECT,
        code_challenge: 'x'.repeat(43),
        scope: 'read:wiki',
        action: 'allow',
      }).toString(),
      'application/x-www-form-urlencoded',
    );
    expect(allow.status).toBe(302);

    // The access already allowed still skips the page
    expect((await authorize('read:wiki')).status).toBe(302);

    // Anything wider shows it again
    const wider = await authorize('read:wiki admin');
    expect(wider.status).toBe(200);
    expect(wider.text).toContain('Connect to WikiMem');
  });
});
