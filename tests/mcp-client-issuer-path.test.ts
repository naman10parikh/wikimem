import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetchAuthorizationServerMetadata } from '../src/core/mcp-client/metadata-discovery.js';

describe('authorization server metadata for an issuer with a path', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const issuer =
        req.url === '/.well-known/oauth-authorization-server/tenant' ? `${base}/tenant`
        : req.url === '/appended/.well-known/oauth-authorization-server' ? `${base}/appended`
        : null;
      res.writeHead(issuer ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(issuer
        ? { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token` }
        : { error: 'not_found' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('finds metadata at the RFC 8414 address', async () => {
    const asm = await fetchAuthorizationServerMetadata(`${base}/tenant`);
    expect(asm.issuer).toBe(`${base}/tenant`);
  });

  it('still finds metadata at the appended address', async () => {
    const asm = await fetchAuthorizationServerMetadata(`${base}/appended`);
    expect(asm.issuer).toBe(`${base}/appended`);
  });

  it('still fails when neither address answers', async () => {
    await expect(fetchAuthorizationServerMetadata(`${base}/missing`)).rejects.toThrow('ASM fetch failed: 404');
  });
});
