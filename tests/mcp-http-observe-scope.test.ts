import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  vault = mkdtempSync(join(tmpdir(), 'wikimem-mcp-observe-'));
  mkdirSync(join(vault, 'wiki'), { recursive: true });
  writeFileSync(join(vault, 'wiki', 'rag.md'), '---\ntitle: RAG\n---\n# RAG\n\nA page.\n', 'utf-8');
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

async function observe(args: Record<string, unknown>): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    iss: 'test', sub: 'local', aud: url, iat: now, exp: now + 60,
    scope: 'read:wiki', client_id: 'test', typ: 'access', jti: newJti(),
  }, getOrCreateOAuthSecret(vault));
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'wikimem_observe', arguments: args },
    }),
  });
  await res.text();
  return res.status;
}

describe('wikimem_observe scope', () => {
  it('lets a read-only token score one page but not start a full observer run', async () => {
    expect(await observe({})).toBe(403);
    expect(await observe({ page: '  ' })).toBe(403);
    expect(existsSync(join(vault, '.wikimem', 'observer-reports'))).toBe(false);
    expect(await observe({ page: 'RAG' })).toBe(200);
  });
});
