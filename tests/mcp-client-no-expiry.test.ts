import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { McpClient, isAccessTokenExpired, type ConnectPrepared } from '../src/core/mcp-client/index.js';

const MCP_URL = 'https://mcp.example.test/mcp';
let vaultRoot: string;

beforeEach(() => {
  vaultRoot = mkdtempSync(join(tmpdir(), 'mcp-client-expiry-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(vaultRoot, { recursive: true, force: true });
});

describe('McpClient token reply without expires_in', () => {
  it('stores the token and treats it as usable', async () => {
    vi.stubGlobal('fetch', async () => new Response(
      JSON.stringify({ access_token: 'access', token_type: 'Bearer', scope: 'read' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));
    const prepared = {
      codeVerifier: 'verifier',
      canonicalResource: MCP_URL,
      discovery: { asm: { issuer: 'https://as.example.test', token_endpoint: 'https://as.example.test/token' } },
      client: { client_id: 'client', token_endpoint_auth_method: 'none', redirect_uris: [] },
      scope: 'read',
      redirectUri: 'http://localhost:1/cb',
      label: 'example',
    } as unknown as ConnectPrepared;

    const client = new McpClient({ vaultRoot });
    await client.finalize(prepared, 'code');
    const stored = client._getEntry(MCP_URL);
    expect(stored?.access_token).toBe('access');
    expect(isAccessTokenExpired(stored!)).toBe(false);
  });
});
