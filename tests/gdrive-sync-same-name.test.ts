import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGDrive } from '../src/core/sync/gdrive.js';

const doc = (id: string) => ({
  id,
  name: 'Notes',
  mimeType: 'application/vnd.google-apps.document',
  modifiedTime: '2026-12-01T00:00:00Z',
});

describe('syncGDrive with repeated file names', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gdrive-name-'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps every file when two share a name', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/files/d1/export')) return new Response('first body');
      if (url.includes('/files/d2/export')) return new Response('second body');
      return new Response(JSON.stringify({ files: [doc('d1'), doc('d2')] }));
    });

    const result = await syncGDrive({ token: 'test', vaultRoot: root });

    const dir = join(root, 'wiki', 'sources');
    const files = readdirSync(dir);
    const all = files.map((f) => readFileSync(join(dir, f), 'utf-8')).join('\n');
    expect(result.errors).toEqual([]);
    expect(files).toHaveLength(result.filesWritten);
    expect(all).toContain('first body');
    expect(all).toContain('second body');
  });
});
