import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { McpClient, saveTokenEntry } from '../src/core/mcp-client/index.js';

const MCP_URL = 'https://mcp.example.test/mcp';
const TOKEN_URL = 'https://as.example.test/token';
let vaultRoot: string;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vaultRoot = mkdtempSync(join(tmpdir(), 'mcp-client-parallel-'));
  saveTokenEntry(vaultRoot, {
    mcp_url: MCP_URL,
    client_id: 'client',
    access_token: 'access-0',
    refresh_token: 'refresh-0',
    token_type: 'Bearer',
    expires_at: Date.now() - 1000,
    scope: 'read',
    token_endpoint: TOKEN_URL,
    issuer: 'https://as.example.test',
    created_at: 1,
    updated_at: 1,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(vaultRoot, { recursive: true, force: true });
});

describe('McpClient parallel calls on an expired token', () => {
  it('spends the one-time refresh token once and both calls succeed', async () => {
    let live = 'refresh-0';
    let refreshes = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url === TOKEN_URL) {
        const sent = new URLSearchParams(String(init.body)).get('refresh_token');
        if (sent !== live) return json(400, { error: 'invalid_grant' });
        refreshes += 1;
        live = `refresh-${refreshes}`;
        return json(200, {
          access_token: `access-${refreshes}`,
          refresh_token: live,
          token_type: 'Bearer',
          expires_in: 3600,
          scope: 'read',
        });
      }
      const { id } = JSON.parse(String(init.body)) as { id: number };
      return json(200, { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo' }] } });
    });

    const client = new McpClient({ vaultRoot });
    const [a, b] = await Promise.all([client.listTools(MCP_URL), client.listTools(MCP_URL)]);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(refreshes).toBe(1);
    expect(client._getEntry(MCP_URL)?.refresh_token).toBe('refresh-1');
  });
});
