import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { McpClient, saveTokenEntry } from '../src/core/mcp-client/index.js';

const MCP_URL = 'https://mcp.example.test/mcp';
let vaultRoot: string;

beforeEach(() => {
  vaultRoot = mkdtempSync(join(tmpdir(), 'mcp-client-sse-'));
  saveTokenEntry(vaultRoot, {
    mcp_url: MCP_URL,
    client_id: 'client',
    access_token: 'access',
    token_type: 'Bearer',
    expires_at: Date.now() + 3_600_000,
    scope: 'read',
    token_endpoint: 'https://as.example.test/token',
    issuer: 'https://as.example.test',
    created_at: 1,
    updated_at: 1,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(vaultRoot, { recursive: true, force: true });
});

describe('McpClient against a Streamable HTTP server', () => {
  it('accepts an event stream and picks out the reply to its own request', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const accept = new Headers(init.headers).get('accept') ?? '';
      if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
        return new Response('Not Acceptable', { status: 406 });
      }
      const { id } = JSON.parse(String(init.body)) as { id: number };
      const note = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: {} });
      const reply = JSON.stringify({ jsonrpc: '2.0', id, result: { tools: [{ name: 'echo' }] } });
      return new Response(`event: message\ndata: ${note}\n\nevent: message\ndata: ${reply}\n\n`, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const tools = await new McpClient({ vaultRoot }).listTools(MCP_URL);
    expect(tools.map((t) => t.name)).toEqual(['echo']);
  });
});
