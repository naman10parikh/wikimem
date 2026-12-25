import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ClaudeProvider } from '../src/providers/claude.js';
import { createServer } from '../src/web/server.js';

const PORT = 19903;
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
  root = mkdtempSync(join(tmpdir(), 'wikimem-attachment-'));
  vi.spyOn(ClaudeProvider.prototype, 'chat').mockResolvedValue({
    content: '```page\nTITLE: Fake Page\nCATEGORY: sources\nTAGS: test\nSUMMARY: A page\n---\nWritten by the fake model.\n```',
    model: 'fake',
    tokensUsed: { input: 0, output: 0 },
  });
  createServer(root, PORT);
  await waitForServer();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('AgentDial email attachments', () => {
  it('keeps an attachment inside raw/ whatever its name is', async () => {
    const res = await fetch(`${BASE}/api/agentdial/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'sender@example.com',
        attachments: [{ name: '../../escape', content: 'Quarterly numbers for the team.', contentType: 'text/plain' }],
      }),
    });
    expect(res.status, await res.text()).toBe(200);
    expect(readdirSync(root).filter((f) => f.startsWith('escape'))).toEqual([]);
    expect(readdirSync(join(root, 'raw', '_agentdial_tmp')).filter((f) => f.startsWith('escape-'))).toHaveLength(1);
  });
});
