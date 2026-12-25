import { describe, it, expect, afterEach, vi } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpClient } from '../src/core/mcp-client/index.js';

const MCP_URL = 'https://mcp.example/mcp';
const PRM_URL = 'https://mcp.example/.well-known/oauth-protected-resource';
const ASM_URL = 'https://auth.example/.well-known/oauth-authorization-server';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

describe('McpClient authorize URL', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a query the authorization endpoint already has', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === MCP_URL) return json(401, {}, { 'WWW-Authenticate': `Bearer resource_metadata="${PRM_URL}"` });
      if (url === PRM_URL) return json(200, { resource: MCP_URL, authorization_servers: ['https://auth.example'] });
      if (url === ASM_URL) {
        return json(200, {
          issuer: 'https://auth.example',
          authorization_endpoint: 'https://auth.example/authorize?p=signin',
          token_endpoint: 'https://auth.example/token',
        });
      }
      return json(404, {});
    });

    const client = new McpClient({ vaultRoot: join(tmpdir(), 'wikimem-authorize-query-unused') });
    const prepared = await client.connect({
      mcpUrl: MCP_URL,
      redirectUri: 'http://localhost:3141/api/mcp-client/callback',
      staticClientId: 'client',
    });

    const params = new URL(prepared.authorizeUrl).searchParams;
    expect(params.get('p')).toBe('signin');
    expect(params.get('response_type')).toBe('code');
    expect(params.get('client_id')).toBe('client');
  });
});
