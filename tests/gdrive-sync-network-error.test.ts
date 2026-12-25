import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGDrive } from '../src/core/sync/gdrive.js';

const doc = (id: string) => ({
  id,
  name: `Doc ${id}`,
  mimeType: 'application/vnd.google-apps.document',
  modifiedTime: '2026-12-01T00:00:00Z',
});

describe('syncGDrive when the network drops during one file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gdrive-network-'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('reports that file and still syncs the rest', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/files/d2/export')) throw new TypeError('fetch failed');
      if (url.includes('/export')) return new Response('body');
      return new Response(JSON.stringify({ files: [doc('d1'), doc('d2'), doc('d3')] }));
    });

    const result = await syncGDrive({ token: 'test', vaultRoot: root });

    expect(result.filesWritten).toBe(2);
    expect(readdirSync(join(root, 'wiki', 'sources'))).toHaveLength(2);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('d2');
    expect(result.errors[0]).toContain('fetch failed');
  });
});
