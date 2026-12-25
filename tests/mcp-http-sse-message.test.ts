import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';

const gate = vi.hoisted(() => ({ wait: Promise.resolve() as Promise<void> }));

// The real dispatcher, held back until the test opens the gate.
vi.mock('../src/mcp-server.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/mcp-server.js')>();
  return {
    ...real,
    dispatchJsonRpc: async (...args: Parameters<typeof real.dispatchJsonRpc>) => {
      await gate.wait;
      return real.dispatchJsonRpc(...args);
    },
  };
});

import { registerMcpHttpRoutes } from '../src/mcp/http-server.js';
import { getOrCreateOAuthSecret } from '../src/mcp/oauth-store.js';
import { newJti, signJwt } from '../src/mcp/jwt.js';

let vault: string;
let server: Server;
let url: string;

beforeAll(async () => {
  vault = mkdtempSync(join(tmpdir(), 'wikimem-mcp-sse-'));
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

function post(body: unknown): Promise<Response> {
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    iss: 'test', sub: 'local', aud: url, iat: now, exp: now + 60,
    scope: 'read:wiki', client_id: 'test', typ: 'access', jti: newJti(),
  }, getOrCreateOAuthSecret(vault));
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

/** The JSON-RPC messages a standard MCP client reads: unnamed or `message` events only. */
function readMessages(text: string): Array<{ id: number; result?: { tools?: unknown[] } }> {
  return text.split('\n\n').filter(Boolean).flatMap((block) => {
    const name = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
    const data = /^data: (.*)$/m.exec(block)?.[1];
    return name === 'message' && data ? [JSON.parse(data)] : [];
  });
}

describe('POST /mcp over SSE', () => {
  it('sends the reply as an event MCP clients read', async () => {
    const res = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const messages = readMessages(await res.text());
    expect(messages).toHaveLength(1);
    expect(messages[0]?.id).toBe(1);
    expect(messages[0]?.result?.tools?.length).toBeGreaterThan(0);
  });

  it('opens the stream before the tool has finished', async () => {
    let release = (): void => {};
    gate.wait = new Promise<void>((resolve) => { release = resolve; });
    const pending = post({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const early = await Promise.race([
      pending.then(() => true),
      new Promise<boolean>((resolve) => { setTimeout(() => resolve(false), 1000); }),
    ]);
    release();
    await (await pending).text();
    expect(early).toBe(true);
  });

  it('sends no reply to a notification', async () => {
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.status).toBe(204);
  });
});
