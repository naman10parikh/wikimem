import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Express } from 'express';
import { registerMcpHttpRoutes } from '../src/mcp/http-server.js';
import { signJwt } from '../src/mcp/jwt.js';

// The gate is under test, not the tools, so nothing here calls a model or touches a vault
vi.mock('../src/mcp-server.js', () => ({
  dispatchJsonRpc: async () => ({ jsonrpc: '2.0', id: 1, result: 'ran' }),
}));

const SECRET = 'test-secret-' + 'x'.repeat(40);

type Handler = (req: unknown, res: unknown) => Promise<void>;

async function callAsk(scope: string, args: Record<string, unknown>): Promise<number> {
  let handler: Handler | undefined;
  const app = {
    get: () => undefined,
    post: (_path: string, h: Handler) => { handler = h; },
  };
  registerMcpHttpRoutes(app as unknown as Express, { vaultRoot: '/unused', port: 1 });

  const now = Math.floor(Date.now() / 1000);
  const token = signJwt({
    iss: 'http://wiki.test', sub: 'local', aud: 'http://wiki.test/mcp', iat: now, exp: now + 60,
    scope, client_id: 'c', typ: 'access', jti: 'j',
  }, SECRET);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, host: 'wiki.test' };
  const req = {
    protocol: 'http',
    get: (name: string) => headers[name.toLowerCase()],
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'wikimem_ask', arguments: args } },
  };
  let status = 0;
  const res = {
    setHeader: () => undefined,
    status: (code: number) => { status = code; return res; },
    json: () => res,
    end: () => res,
  };
  await handler!(req, res);
  return status;
}

describe('wikimem_ask scope over HTTP', () => {
  beforeEach(() => {
    vi.stubEnv('WIKIMEM_OAUTH_SECRET', SECRET);
    vi.stubEnv('WIKIMEM_PUBLIC_URL', 'http://wiki.test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('needs write:wiki to save the answer as a page', async () => {
    expect(await callAsk('read:wiki', { question: 'What is X' })).toBe(200);
    expect(await callAsk('read:wiki', { question: 'What is X', fileBack: true })).toBe(403);
    expect(await callAsk('write:wiki', { question: 'What is X', fileBack: true })).toBe(200);
  });
});
