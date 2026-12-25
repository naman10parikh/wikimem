import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerOAuthRoutes } from '../src/mcp/oauth-server.js';
import { saveClient } from '../src/mcp/oauth-store.js';

const REDIRECT = 'https://client.example/cb';
let root: string;
let server: http.Server;
let port: number;

function submitConsent(headers: Record<string, string>): Promise<{ status: number; location: string }> {
  const body = new URLSearchParams({
    client_id: 'client-1',
    redirect_uri: REDIRECT,
    code_challenge: 'x'.repeat(43),
    action: 'allow',
  }).toString();
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/oauth/authorize',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': String(Buffer.byteLength(body)),
          ...headers,
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? '' }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-consent-'));
  saveClient(root, {
    client_id: 'client-1',
    client_id_issued_at: 0,
    client_name: 'Test',
    redirect_uris: [REDIRECT],
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: 'read:wiki',
  });
  const app = express();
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
});

describe('OAuth consent form', () => {
  it('refuses an approval submitted by another site', async () => {
    const bySite = await submitConsent({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' });
    expect(bySite.status).toBe(403);
    expect(bySite.location).toBe('');

    const byOrigin = await submitConsent({ Origin: 'https://evil.example' });
    expect(byOrigin.status).toBe(403);
  });

  it('still accepts an approval from the consent page itself', async () => {
    const bySite = await submitConsent({ 'Sec-Fetch-Site': 'same-origin' });
    expect(bySite.status).toBe(302);
    expect(bySite.location).toContain('code=');

    const byOrigin = await submitConsent({ Origin: `http://127.0.0.1:${port}` });
    expect(byOrigin.status).toBe(302);
  });
});
