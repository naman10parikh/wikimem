import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

const PORT = 19901;
const BASE = `http://127.0.0.1:${PORT}`;
let root = '';

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${BASE}/api/status`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error('Server did not start');
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-callback-'));
  createServer(root, PORT);
  await waitForServer();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('MCP client callback page', () => {
  it('shows the error text without running it as HTML', async () => {
    const attack = '<script>alert(1)</script>';
    const res = await fetch(`${BASE}/api/mcp-client/callback?error=${encodeURIComponent(attack)}`);
    const html = await res.text();
    expect(res.status).toBe(400);
    expect(html).not.toContain(attack);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
