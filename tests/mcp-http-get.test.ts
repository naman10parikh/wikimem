import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { registerMcpHttpRoutes } from '../src/mcp/http-server.js';
import { getOrCreateOAuthSecret } from '../src/mcp/oauth-store.js';
import { newJti, signJwt } from '../src/mcp/jwt.js';

let vault: string;
let server: Server;
let url: string;

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), 'wikimem-mcp-get-'));
  const app = express();
  registerMcpHttpRoutes(app, { vaultRoot: vault, port: 0 });
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(vault, { recursive: true, force: true });
});

async function getStatus(expiresIn: number): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    iss: 'test', sub: 'local', aud: url, iat: now, exp: now + expiresIn,
    scope: 'read:wiki', client_id: 'test', typ: 'access', jti: newJti(),
  }, getOrCreateOAuthSecret(vault));
  const res = await fetch(url, {
    headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
  });
  await res.text();
  return res.status;
}

describe('GET /mcp', () => {
  it('answers 405, not 401, when the token is good', async () => {
    expect(await getStatus(60)).toBe(405);
    expect(await getStatus(-60)).toBe(401);
  });
});
