import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

const PORT = 19905;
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
  root = mkdtempSync(join(tmpdir(), 'wikimem-rename-'));
  mkdirSync(join(root, 'wiki'), { recursive: true });
  writeFileSync(join(root, 'wiki', 'plan.md'), '---\ntitle: "Plan"\ntags: [work]\n---\n\nThe plan.\n', 'utf-8');
  createServer(root, PORT);
  await waitForServer();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function post(path: string, body: unknown): Promise<number> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.status;
}

describe('page titles with quotes', () => {
  it('keeps the page list readable after a rename and a create', async () => {
    expect(await post('/api/pages/Plan/rename', { newTitle: 'The "Big" Plan for $& more' })).toBe(200);
    expect(await post('/api/pages', { title: 'A "new" page', slug: 'a-new-page' })).toBe(200);

    const res = await fetch(`${BASE}/api/pages`);
    expect(res.status).toBe(200);
    const pages = (await res.json()) as Array<{ title: string; tags: string[] }>;
    expect(pages.map((p) => p.title).sort()).toEqual(['A "new" page', 'The "Big" Plan for $& more']);
    expect(pages.find((p) => p.title.includes('Plan'))?.tags).toEqual(['work']);
  });
});
