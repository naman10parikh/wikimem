import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from '../src/web/server.js';

const PORT = 19904;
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

async function upload(content: string): Promise<string> {
  const res = await fetch(`${BASE}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'x-filename': 'notes.md', 'x-auto-ingest': 'false' },
    body: content,
  });
  return ((await res.json()) as { path: string }).path;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-upload-'));
  createServer(root, PORT);
  await waitForServer();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('POST /api/upload', () => {
  it('keeps both files when two different uploads share a name', async () => {
    const first = await upload('first notes');
    const second = await upload('second notes');
    expect(readFileSync(first, 'utf-8')).toBe('first notes');
    expect(readFileSync(second, 'utf-8')).toBe('second notes');

    // The same file again is not a new source
    expect(await upload('second notes')).toBe(second);
    expect(readdirSync(dirname(first))).toHaveLength(2);
  });
});
