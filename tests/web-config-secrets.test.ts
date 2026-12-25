import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { createServer } from '../src/web/server.js';

const PORT = 19902;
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
  root = mkdtempSync(join(tmpdir(), 'wikimem-config-'));
  writeFileSync(
    join(root, 'config.yaml'),
    [
      'provider: claude',
      'query_api_key: placeholder-query-value',
      'ingest_api_key: placeholder-ingest-value',
      'slack_client_secret: placeholder-slack-value',
      'providers:',
      '  primary: claude',
      '  keys:',
      '    openai: placeholder-chain-value',
      '    ollama_url: http://localhost:11434',
      '',
    ].join('\n'),
    'utf-8',
  );
  createServer(root, PORT);
  await waitForServer();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('settings API secrets', () => {
  it('masks every key, and keeps the real ones when the masked config is edited and saved back', async () => {
    const text = await (await fetch(`${BASE}/api/config`)).text();
    expect(text).not.toContain('placeholder-query-value');
    expect(text).not.toContain('placeholder-ingest-value');
    expect(text).not.toContain('placeholder-slack-value');
    expect(text).not.toContain('placeholder-chain-value');

    const shown = JSON.parse(text) as Record<string, unknown> & { providers: Record<string, unknown> };
    const res = await fetch(`${BASE}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...shown,
        ingest_api_key: 'placeholder-new-value',
        providers: { ...shown.providers, primary: 'openai' },
      }),
    });
    expect(res.status).toBe(200);

    const saved = parse(readFileSync(join(root, 'config.yaml'), 'utf-8')) as Record<string, unknown>;
    expect(saved['ingest_api_key']).toBe('placeholder-new-value');
    expect(saved['query_api_key']).toBe('placeholder-query-value');
    expect(saved['slack_client_secret']).toBe('placeholder-slack-value');
    expect(saved['providers']).toEqual({
      primary: 'openai',
      keys: { openai: 'placeholder-chain-value', ollama_url: 'http://localhost:11434' },
    });
  });
});
