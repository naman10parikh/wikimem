import { describe, it, expect, afterEach, vi } from 'vitest';
import { previewLinear } from '../src/core/sync/linear.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function sentAuthorization(token: string): Promise<string | undefined> {
  let sent: string | undefined;
  vi.stubGlobal('fetch', async (_url: string, init: { headers: Record<string, string> }) => {
    sent = init.headers['Authorization'];
    return new Response(JSON.stringify({ data: { issues: { nodes: [] }, projects: { nodes: [] } } }));
  });
  await previewLinear({ token, vaultRoot: '/unused' });
  return sent;
}

describe('Linear authorization header', () => {
  it('sends a personal API key without a prefix', async () => {
    expect(await sentAuthorization('lin_api_example')).toBe('lin_api_example');
  });

  it('sends an OAuth token as a Bearer token', async () => {
    expect(await sentAuthorization('oauth-example')).toBe('Bearer oauth-example');
  });
});
