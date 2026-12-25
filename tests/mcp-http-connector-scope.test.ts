import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
  vault = mkdtempSync(join(tmpdir(), 'wikimem-mcp-connectors-'));
  mkdirSync(join(vault, 'wiki'), { recursive: true });
  const app = express();
  app.use(express.json());
  registerMcpHttpRoutes(app, { vaultRoot: vault, port: 0 });
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(vault, { recursive: true, force: true });
});

async function call(scope: string, name: string, args: Record<string, unknown>): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    iss: 'test', sub: 'local', aud: url, iat: now, exp: now + 60,
    scope, client_id: 'test', typ: 'access', jti: newJti(),
  }, getOrCreateOAuthSecret(vault));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  await res.text();
  return res.status;
}

describe('connector tools scope', () => {
  it('lets only admin manage connectors, as the consent page says', async () => {
    const add = { action: 'add', name: 'Notes', type: 'folder', path: join(vault, 'wiki') };
    const credentials = { provider: 'github', credentials: { access_token: 'not-a-real-token' } };

    expect(await call('read:wiki write:wiki', 'wikimem_connectors', add)).toBe(403);
    expect(await call('read:wiki write:wiki', 'wikimem_connect', credentials)).toBe(403);
    expect(existsSync(join(vault, '.wikimem-connectors.json'))).toBe(false);
    expect(existsSync(join(vault, '.wikimem', 'tokens.json'))).toBe(false);

    expect(await call('admin', 'wikimem_connectors', add)).toBe(200);
    expect(existsSync(join(vault, '.wikimem-connectors.json'))).toBe(true);
  });
});
